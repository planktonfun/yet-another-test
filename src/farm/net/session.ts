/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * FarmSession — client prediction and realm sync for the farm, modelled on the
 * template's PredictionEngine and riding the same MultiTabNetwork transport
 * (PeerJS WebRTC mesh + BroadcastChannel), with the farm's protobuf codec.
 *
 *  - The realm leader (the farm's host) runs the authoritative FarmAuthority:
 *    commands are validated, committed as seeded events and broadcast.
 *  - Every other farmer sends commands and predicts them at once on a copy of
 *    the confirmed state (pending queue). Confirmed events are folded into the
 *    replica; the prediction is rebuilt on top (reconciliation); a rejected
 *    command is dropped and the prediction rebuilt (rollback).
 *  - Movement is transient: each farmer broadcasts short path segments that
 *    others interpolate with the shared ECS movement system.
 *  - Joiners receive a state snapshot; the leader also broadcasts clock samples
 *    so every farmer sees the same time of day.
 */

import type { MultiTabNetwork, MultiTabPeer, MultiTabNetworkOptions } from '../../client/netcode/multiTabNetwork.ts';
import { COMPONENT_MASK, type Entity } from '../../shared/ecs/types.ts';
import { updateEntityMovement } from '../../shared/ecs/movementSystem.ts';
import { applyCommand, shouldEndDay, CMD } from '../sim/rules.js';
import { createFarmState, cloneState, serializeState, deserializeState, serializeForSave, ruleConfig, RULE_KEYS } from '../sim/state.js';
import { makeRng } from '../game/util.js';
import type { FarmCommand, FarmEvent } from './codec.ts';
import { FarmAuthority } from './authority.ts';
import type { ApplyResult, Fx } from './authority.ts';

export type SessionRole = 'host' | 'join' | 'offline';

/** The subset of MultiTabNetwork the session uses (lets tests plug in an in-memory hub). */
export type FarmNet = Pick<
  MultiTabNetwork<FarmCommand, FarmEvent>,
  | 'tabId' | 'localEntityId' | 'localName' | 'peers' | 'isLeader' | 'internetStatus' | 'roomId'
  | 'broadcastCommand' | 'rejectCommand' | 'broadcastEvent' | 'sendSyncSnapshot' | 'requestSync' | 'destroy'
  | 'leaderEntityId'
> & {
  onRemoteCommand?: (cmd: FarmCommand, peer: MultiTabPeer, requestId: string) => void;
  onRemoteEvent?: (evt: FarmEvent, peer: MultiTabPeer) => void;
  onCommandRejected?: (requestId: string, reason: string) => void;
  onPeerChange?: (count: number, peers: MultiTabPeer[]) => void;
  onSyncRequest?: (requesterTabId: string) => void;
  onSyncSnapshot?: (entities: Entity[], events: FarmEvent[], resourceNodes?: unknown, state?: unknown) => void;
  onHostUnavailable?: () => void;
  onInternetStatusChange?: (status: any) => void;
};

export interface SessionOptions {
  cfg: any;
  role: SessionRole;
  name: string;
  roomId?: string;
  farmerId?: number;
  /** Host / offline: the farm to start from (a loaded save or a fresh farm). */
  initialState?: any;
  /** Builds the transport (see transport.ts); tests pass an in-memory hub instead. */
  createNet?: (options: MultiTabNetworkOptions<FarmCommand, FarmEvent>) => FarmNet;
  /** Already-built transport (tests). */
  net?: FarmNet | null;
}

interface Pending {
  seq: number;
  cmd: FarmCommand;
  requestId: string;
  sentAt: number;
}

const TRANSIENT = new Set(['path', 'time']);
const predictedSeed = (seq: number) => (Math.imul(seq + 1, 2654435761) >>> 0) || 1;

export class FarmSession {
  public cfg: any;
  public readonly role: SessionRole;
  public readonly net: FarmNet | null;
  public readonly localId: number;
  public authority: FarmAuthority;
  public predicted: any;
  public pending: Pending[] = [];
  public ready: boolean;
  public clockOffset = 0;
  public rttMs = 0;
  public stats = { sent: 0, confirmed: 0, rejected: 0, rollbacks: 0, eventsApplied: 0 };
  /** Remote farmers as ECS entities (interpolated with the shared movement system). */
  public avatars = new Map<number, Entity & { face: number; name: string; lastPathAt: number }>();

  public onFx?: (fx: Fx[], byId: number) => void;
  public onRejected?: (reason: string, cmd: FarmCommand) => void;
  public onState?: () => void;
  public onPeers?: (peers: MultiTabPeer[]) => void;
  public onReady?: () => void;
  public onHostLost?: () => void;
  public onHostUnavailable?: () => void;
  public onStatus?: (status: string) => void;

  private seq = 0;
  private wasAuthority = false;
  private future = new Map<number, FarmEvent>();
  private gapSince = 0;
  private processedRequests = new Set<string>();
  private clockSamples: number[] = [];
  private lastTimeBroadcast = 0;
  private lastPathSent = 0;
  private lastSentPos = { x: NaN, z: NaN, face: NaN, moving: false };
  private motion = { x: NaN, z: NaN, face: 0, moving: false };
  private startedAt = Date.now();
  private leaderSeenAt = 0;
  private hostLostFired = false;
  private name: string;

  constructor(opts: SessionOptions) {
    this.cfg = opts.cfg;
    this.role = opts.role;
    this.name = opts.name;
    if (opts.role === 'offline') {
      this.net = null;
      this.localId = opts.farmerId ?? 1000;
    } else {
      const net = opts.net ?? opts.createNet?.({
        roomId: opts.roomId,
        name: opts.name,
        preferredEntityId: opts.farmerId,
        role: opts.role === 'join' ? 'join' : 'auto',
      });
      if (!net) throw new Error('FarmSession needs a transport for online play');
      this.net = net;
      this.localId = this.net.localEntityId;
    }
    const state = opts.initialState ?? createFarmState(this.cfg, Date.now());
    this.authority = new FarmAuthority(this.cfg, state);
    this.predicted = state;
    this.ready = opts.role !== 'join';
    this.wasAuthority = this.isAuthority;
    if (this.ready) this.authority.execute({ type: CMD.JOIN, entityId: this.localId, text: this.name }, this.now());
    if (this.net) this.wire(this.net);
  }

  // ---------- roles & time ----------
  public get isAuthority(): boolean {
    return this.role !== 'join' && (!this.net || this.net.isLeader);
  }

  /** Authority clock: the leader's Date.now(), estimated on followers. */
  public now(): number {
    return Date.now() + (this.isAuthority ? 0 : this.clockOffset);
  }

  public get confirmed(): any {
    return this.authority.state;
  }

  /** Farmers currently connected (this tab plus its peers). */
  public onlineIds(): number[] {
    const ids = [this.localId];
    if (this.net) for (const p of this.net.peers.values()) ids.push(p.entityId);
    return ids;
  }

  public peerList(): MultiTabPeer[] {
    return this.net ? Array.from(this.net.peers.values()) : [];
  }

  // ---------- commands ----------
  /** Send a command and return the local (predicted or authoritative) result for instant feedback. */
  public send(partial: Omit<FarmCommand, 'entityId'>): ApplyResult {
    if (!this.ready) return { ok: false, reason: 'Still connecting to the farm…' };
    const cmd: FarmCommand = { ...partial, entityId: this.localId, seq: ++this.seq, t: Date.now() } as FarmCommand;
    if (this.isAuthority) {
      const res = this.authority.execute(cmd, this.now());
      if (res.ok) {
        this.stats.sent++;
        this.stats.confirmed++;
        this.rebuildPrediction();
        this.onState?.();
      }
      return res;
    }
    const base = this.pending.length ? this.predicted : cloneState(this.authority.state);
    const res = applyCommand(base, cmd, { cfg: this.cfg, now: this.now(), rng: makeRng(predictedSeed(cmd.seq!)), authority: false }) as ApplyResult;
    if (!res.ok) return res;
    this.predicted = base;
    const requestId = `${this.net!.tabId}:${cmd.seq}`;
    this.pending.push({ seq: cmd.seq!, cmd, requestId, sentAt: Date.now() });
    this.stats.sent++;
    this.sendPath(true); // the host checks reach against where we really stand
    this.net!.broadcastCommand(cmd, requestId);
    this.onState?.();
    return res;
  }

  private rebuildPrediction() {
    if (!this.pending.length) {
      this.predicted = this.authority.state;
      return;
    }
    const s = cloneState(this.authority.state);
    for (const p of this.pending) {
      applyCommand(s, p.cmd, { cfg: this.cfg, now: this.now(), rng: makeRng(predictedSeed(p.seq)), authority: false });
    }
    this.predicted = s;
  }

  private rollback(p: Pending, reason: string) {
    this.pending = this.pending.filter((q) => q !== p);
    this.stats.rejected++;
    this.stats.rollbacks++;
    this.rebuildPrediction();
    this.onState?.();
    this.onRejected?.(reason, p.cmd);
  }

  // ---------- movement (transient) ----------
  /** Called every frame with the local farmer's predicted position. */
  public updateLocalMotion(x: number, z: number, face: number, moving: boolean) {
    this.motion = { x, z, face, moving };
    const me = this.authority.state.players[this.localId];
    if (me) { me.x = x; me.z = z; me.face = face; }
    if (this.predicted !== this.authority.state) {
      const pm = this.predicted.players[this.localId];
      if (pm) { pm.x = x; pm.z = z; pm.face = face; }
    }
    this.sendPath(false);
  }

  private sendPath(force: boolean) {
    if (!this.net || !this.ready) return;
    const { x, z, face, moving } = this.motion;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const now = Date.now();
    const last = this.lastSentPos;
    const moved = Math.hypot(x - last.x, z - last.z);
    const turned = Math.abs(face - last.face) > 0.2;
    if (force) {
      if (!(moved > 0.02) && !turned) return;
    } else {
      const due = now - this.lastPathSent >= (moving ? 100 : 400);
      if (!(moved > 0.02 || turned || moving !== last.moving || now - this.lastPathSent > 2000) || !due) return;
    }
    const evt: FarmEvent = {
      type: 'path', eventId: 0, entityId: this.localId, timestamp: now,
      sx: Number.isFinite(last.x) ? last.x : x, sz: Number.isFinite(last.z) ? last.z : z,
      px: x, pz: z, face, dur: Math.min(1000, now - this.lastPathSent), value: moving ? 1 : 0,
    };
    this.lastPathSent = now;
    this.lastSentPos = { x, z, face, moving };
    this.net.broadcastEvent(evt);
  }

  private applyPath(evt: FarmEvent, peer?: MultiTabPeer) {
    const id = evt.entityId;
    if (id === this.localId) return;
    let ent = this.avatars.get(id);
    const px = evt.px ?? 0, pz = evt.pz ?? 0;
    if (!ent) {
      ent = {
        id, mask: COMPONENT_MASK.POSITION | COMPONENT_MASK.APPEARANCE,
        position: { x: px, y: pz, targetX: px, targetY: pz, speed: 4, moving: false, dir: 'down' },
        appearance: { name: peer?.name || 'Farmer', classType: 'artisan', skinTone: 1, hairStyle: 1, hairColor: 1, outfitColor: id % 5 },
        face: evt.face ?? 0, name: peer?.name || 'Farmer', lastPathAt: Date.now(),
      };
      this.avatars.set(id, ent);
    }
    const pos = ent.position!;
    const dist = Math.hypot(px - pos.x, pz - pos.y);
    if (dist > 4) { pos.x = px; pos.y = pz; }
    pos.targetX = px;
    pos.targetY = pz;
    pos.speed = Math.max(1.5, Math.min(12, dist / Math.max(0.08, (evt.dur || 100) / 1000)));
    ent.face = evt.face ?? ent.face;
    ent.lastPathAt = Date.now();
    if (peer) { ent.name = peer.name; ent.appearance!.name = peer.name; }
    const p = this.authority.state.players[id];
    if (p) { p.x = px; p.z = pz; p.face = ent.face; }
  }

  // ---------- network wiring (the PredictionEngine pattern) ----------
  private wire(net: FarmNet) {
    this.authority.store.subscribe((event) => {
      if (this.isAuthority) net.broadcastEvent(event);
    });

    net.onRemoteCommand = (cmd, peer, requestId) => {
      if (!this.isAuthority) return;
      const key = `${peer.tabId}:${requestId}`;
      if (this.processedRequests.has(key)) return;
      this.processedRequests.add(key);
      if (this.processedRequests.size > 4096) {
        const oldest = this.processedRequests.values().next().value;
        if (oldest) this.processedRequests.delete(oldest);
      }
      if (cmd.entityId !== peer.entityId) {
        net.rejectCommand(peer.tabId, requestId, 'Command player identity does not match the sending tab');
        return;
      }
      if (cmd.type === CMD.END_DAY) {
        net.rejectCommand(peer.tabId, requestId, 'Only the host ends the day');
        return;
      }
      const res = this.authority.execute(cmd, this.now());
      if (!res.ok) {
        net.rejectCommand(peer.tabId, requestId, res.reason || 'The host rejected that action');
        return;
      }
      this.stats.eventsApplied++;
      this.rebuildPrediction();
      if (res.fx?.length) this.onFx?.(res.fx, cmd.entityId);
      this.onState?.();
    };

    net.onRemoteEvent = (evt, peer) => {
      if (evt.type === 'path') {
        if (evt.entityId === peer.entityId) this.applyPath(evt, peer);
        return;
      }
      if (peer.entityId !== net.leaderEntityId()) return;
      if (evt.type === 'time') {
        this.sampleClock(evt.timestamp);
        return;
      }
      if (TRANSIENT.has(evt.type) || this.isAuthority) return;
      this.sampleClock(evt.timestamp);
      this.receiveCommitted(evt);
    };

    net.onCommandRejected = (requestId, reason) => {
      const p = this.pending.find((q) => q.requestId === requestId);
      if (p) this.rollback(p, reason);
    };

    net.onPeerChange = (_count, peers) => {
      // a farmhand still waiting for the farm asks as soon as anyone who can lead shows up
      if (!this.ready && !this.isAuthority && peers.some((p) => p.canLead !== false)) net.requestSync();
      const live = new Set(peers.map((p) => p.entityId));
      for (const id of this.avatars.keys()) if (!live.has(id)) this.avatars.delete(id);
      for (const p of peers) {
        const a = this.avatars.get(p.entityId);
        if (a) { a.name = p.name; a.appearance!.name = p.name; }
      }
      this.onPeers?.(peers);
    };

    net.onSyncRequest = (requesterTabId) => {
      if (!this.isAuthority) return;
      const me = this.authority.state.players[this.localId];
      const entities: Entity[] = [];
      if (me) {
        entities.push({
          id: this.localId, mask: COMPONENT_MASK.POSITION,
          position: { x: me.x, y: me.z, targetX: me.x, targetY: me.z, speed: 4, moving: false, dir: 'down' },
        });
      }
      for (const a of this.avatars.values()) entities.push({ id: a.id, mask: a.mask, position: { ...a.position! } });
      net.sendSyncSnapshot(requesterTabId, entities, [], undefined, {
        farm: serializeState(this.authority.state),
        cfg: ruleConfig(this.cfg),
        now: Date.now(),
      });
    };

    net.onSyncSnapshot = (entities, _events, _nodes, state) => {
      if (this.isAuthority) return;
      const snap = state as { farm?: any; cfg?: any; now?: number } | undefined;
      if (!snap?.farm) return;
      if (typeof snap.now === 'number') this.sampleClock(snap.now, true);
      if (snap.cfg && typeof snap.cfg === 'object') this.adoptRules(snap.cfg);
      const loaded = deserializeState(this.cfg, snap.farm, this.now());
      this.authority.load(loaded);
      this.future.clear();
      this.pending = [];
      this.rebuildPrediction();
      for (const e of entities) {
        if (e.id === this.localId || !e.position) continue;
        this.applyPath({ type: 'path', eventId: 0, entityId: e.id, timestamp: Date.now(), px: e.position.x, pz: e.position.y, dur: 100 });
      }
      const wasReady = this.ready;
      this.ready = true;
      this.leaderSeenAt = Date.now();
      if (!this.authority.state.players[this.localId] || this.authority.state.players[this.localId].name !== this.name) {
        this.send({ type: CMD.JOIN, text: this.name });
      }
      this.onState?.();
      if (!wasReady) this.onReady?.();
    };

    net.onHostUnavailable = () => this.onHostUnavailable?.();
    net.onInternetStatusChange = (status) => this.onStatus?.(status);
  }

  private receiveCommitted(evt: FarmEvent) {
    const res = this.authority.apply(evt);
    if (res.status === 'duplicate') return;
    if (res.status === 'gap') {
      this.future.set(evt.eventId, evt);
      if (!this.gapSince) this.gapSince = Date.now();
      return;
    }
    if (res.status === 'diverged') console.warn('[farm] replica diverged:', res.reason);
    this.afterCommitted(evt, res.fx || []);
    // drain buffered events that are now in order
    let next = this.future.get(this.authority.state.lastEventId + 1);
    while (next) {
      this.future.delete(next.eventId);
      const r = this.authority.apply(next);
      if (r.status === 'applied' || r.status === 'diverged') this.afterCommitted(next, r.fx || []);
      next = this.future.get(this.authority.state.lastEventId + 1);
    }
    if (!this.future.size) this.gapSince = 0;
    this.rebuildPrediction();
    this.onState?.();
  }

  private afterCommitted(evt: FarmEvent, fx: Fx[]) {
    this.stats.eventsApplied++;
    if (evt.entityId === this.localId && evt.seq) {
      const p = this.pending.find((q) => q.seq === evt.seq);
      if (p) {
        this.pending = this.pending.filter((q) => q !== p);
        this.stats.confirmed++;
        const rtt = Date.now() - p.sentAt;
        this.rttMs = this.rttMs ? this.rttMs * 0.8 + rtt * 0.2 : rtt;
        // Own action: its feedback already played when it was predicted.
        return;
      }
    }
    if (fx.length) this.onFx?.(fx, evt.entityId);
  }

  private sampleClock(leaderNow: number, reset = false) {
    const sample = leaderNow - Date.now();
    if (reset) this.clockSamples = [];
    this.clockSamples.push(sample);
    if (this.clockSamples.length > 8) this.clockSamples.shift();
    this.clockOffset = Math.max(...this.clockSamples);
  }

  // ---------- per frame ----------
  public update(dt: number) {
    const now = Date.now();
    // remote farmers glide along their committed paths (shared ECS movement system)
    for (const a of this.avatars.values()) updateEntityMovement(a, dt);

    if (!this.net) {
      this.hostTick();
      return;
    }
    const authority = this.isAuthority;
    if (authority !== this.wasAuthority) {
      this.wasAuthority = authority;
      if (!authority) {
        // another tab leads this farm now: adopt its state
        this.net.requestSync();
      } else {
        this.pending = [];
        this.rebuildPrediction();
        this.onState?.();
      }
    }
    if (authority) {
      this.hostTick();
      return;
    }
    // follower housekeeping
    if (this.ready && this.gapSince && now - this.gapSince > 1500) {
      this.gapSince = 0;
      this.net.requestSync();
    }
    for (const p of this.pending) {
      if (now - p.sentAt > 6000) { this.rollback(p, 'The host did not answer'); break; }
    }
    const leader = this.net.leaderEntityId();
    if (leader !== null && leader !== this.localId) this.leaderSeenAt = now;
    if (!this.ready && now - this.startedAt > 12000 && !this.hostLostFired) {
      this.hostLostFired = true;
      this.onHostUnavailable?.();
    }
    if (this.ready && this.role === 'join' && now - this.leaderSeenAt > 9000 && !this.hostLostFired) {
      this.hostLostFired = true;
      this.onHostLost?.();
    }
    if (!this.ready && now - this.startedAt > 1500 && Math.floor(now / 2000) !== Math.floor((now - dt * 1000) / 2000)) {
      this.net.requestSync();
    }
  }

  private hostTick() {
    const now = this.now();
    if (this.net && now - this.lastTimeBroadcast > 2000) {
      this.lastTimeBroadcast = now;
      this.net.broadcastEvent({ type: 'time', eventId: 0, entityId: this.localId, timestamp: now });
    }
    const why = shouldEndDay(this.authority.state, this.cfg, now, this.onlineIds());
    if (why) {
      const res = this.authority.execute({
        type: CMD.END_DAY, entityId: this.localId, value: why === 'late' ? 1 : 0, text: this.onlineIds().join(','),
      }, now);
      if (res.ok) {
        this.authority.store.dropThrough(this.authority.state.lastEventId - 1);
        this.rebuildPrediction();
        if (res.fx?.length) this.onFx?.(res.fx, this.localId);
        this.onState?.();
      }
    }
  }

  /** Host / offline: replace the whole farm (a new farm, or the editor rebuilt the layout). */
  public replaceState(state: any) {
    this.authority.load(state);
    this.pending = [];
    this.future.clear();
    this.predicted = state;
    if (!state.players[this.localId]) this.authority.execute({ type: CMD.JOIN, entityId: this.localId, text: this.name }, this.now());
    this.onState?.();
  }

  /** Change this farmer's name (shown to everyone on the farm). */
  public rename(name: string): ApplyResult {
    this.name = String(name).slice(0, 16);
    if (this.net) (this.net as { localName: string }).localName = this.name;
    return this.send({ type: CMD.RENAME, text: this.name });
  }

  /** Host only, while nobody else is connected: freeze the clock (menus open). */
  public holdClock(ms: number) {
    if (!this.isAuthority || (this.net && this.net.peers.size > 0) || ms <= 0) return;
    this.authority.state.dayStartedAt += ms;
    if (this.predicted !== this.authority.state) this.predicted.dayStartedAt += ms;
  }

  /** The farm as a save: the time of day is stored, not the host's wall clock. */
  public serializeFarm() {
    return serializeForSave(this.authority.state, this.cfg, this.now());
  }

  /** Host: the creator changed a rule (parameter panel). Farmhands get it with their next sync. */
  public setRules(cfg: any) {
    if (this.role === 'join') return;
    this.adoptRules(cfg);
  }

  private adoptRules(rules: any) {
    const next = { ...this.cfg };
    for (const k of RULE_KEYS) if (rules[k] !== undefined) next[k] = rules[k];
    this.cfg = next;
    this.authority.cfg = next;
  }

  /** Everyone who farms here: who is online now, and farmhands who visited before. */
  public farmers(): Array<{ id: number; name: string; online: boolean; host: boolean; sleeping: boolean; me: boolean }> {
    const s = this.predicted;
    const online = new Map<number, MultiTabPeer | null>([[this.localId, null]]);
    for (const p of this.peerList()) online.set(p.entityId, p);
    const leader = this.net ? this.net.leaderEntityId() : this.localId;
    const out = [];
    for (const [id, peer] of online) {
      const p = s.players[id];
      out.push({ id, name: p?.name || peer?.name || 'Farmer', online: true, host: id === leader, sleeping: !!p?.sleeping, me: id === this.localId });
    }
    for (const [key, p] of Object.entries<any>(s.players)) {
      const id = +key;
      if (!online.has(id)) out.push({ id, name: p.name, online: false, host: false, sleeping: false, me: false });
    }
    return out;
  }

  public destroy() {
    this.net?.destroy();
  }
}

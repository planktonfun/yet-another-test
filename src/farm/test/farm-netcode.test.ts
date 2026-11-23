/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Farm netcode tests: wire codec round trips, deterministic rules, the host
 * authority, and FarmSession prediction / reconciliation / rollback between a
 * host and farmhands over an in-memory hub that mimics MultiTabNetwork.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeFarmCommand, decodeFarmCommand, encodeFarmEvent, decodeFarmEvent, type FarmCommand, type FarmEvent } from '../net/codec.ts';
import { FarmAuthority } from '../net/authority.ts';
import { FarmSession, type FarmNet } from '../net/session.ts';
import { createFarmState, serializeState, deserializeState, cloneState } from '../sim/state.js';
import { applyCommand, CMD } from '../sim/rules.js';
import { DEFAULTS } from '../game/config.js';
import { makeRng } from '../game/util.js';
import type { MultiTabPeer } from '../../client/netcode/multiTabNetwork.ts';

const cfg = JSON.parse(JSON.stringify(DEFAULTS));
const T0 = 1_800_000_000_000;

// ---------- in-memory transport ----------
class Hub {
  nets: FakeNet[] = [];
  queue: Array<() => void> = [];
  deliver(fn: () => void) { this.queue.push(fn); }
  flush(max = 10_000) {
    let n = 0;
    while (this.queue.length && n++ < max) this.queue.shift()!();
  }
  connectAll() {
    for (const a of this.nets) {
      a.peers.clear();
      for (const b of this.nets) if (a !== b) a.peers.set(b.tabId, b.asPeer());
      a.onPeerChange?.(a.peers.size, Array.from(a.peers.values()));
    }
  }
}

class FakeNet implements FarmNet {
  tabId: string;
  localEntityId: number;
  localName: string;
  roomId = 'test';
  internetStatus = 'online' as const;
  peers = new Map<string, MultiTabPeer>();
  onRemoteCommand?: FarmNet['onRemoteCommand'];
  onRemoteEvent?: FarmNet['onRemoteEvent'];
  onCommandRejected?: FarmNet['onCommandRejected'];
  onPeerChange?: FarmNet['onPeerChange'];
  onSyncRequest?: FarmNet['onSyncRequest'];
  onSyncSnapshot?: FarmNet['onSyncSnapshot'];
  onHostUnavailable?: FarmNet['onHostUnavailable'];
  onInternetStatusChange?: FarmNet['onInternetStatusChange'];
  private hub: Hub;
  private canLead: boolean;
  constructor(hub: Hub, id: number, name: string, canLead: boolean) {
    this.hub = hub;
    this.canLead = canLead;
    this.tabId = `tab_${id}`;
    this.localEntityId = id;
    this.localName = name;
    hub.nets.push(this);
  }
  asPeer(): MultiTabPeer {
    return { tabId: this.tabId, entityId: this.localEntityId, name: this.localName, classType: 'artisan', lastSeen: Date.now(), canLead: this.canLead };
  }
  get isLeader() {
    if (!this.canLead) return false;
    const ids = Array.from(this.peers.values()).filter((p) => p.canLead !== false).map((p) => p.entityId);
    return this.localEntityId <= Math.min(Infinity, ...ids);
  }
  leaderEntityId() {
    if (this.isLeader) return this.localEntityId;
    const ids = Array.from(this.peers.values()).filter((p) => p.canLead !== false).map((p) => p.entityId);
    return ids.length ? Math.min(...ids) : null;
  }
  private others() { return this.hub.nets.filter((n) => n !== this && n.peers.has(this.tabId)); }
  broadcastCommand(cmd: FarmCommand, requestId: string) {
    const bytes = encodeFarmCommand(cmd);
    for (const n of this.others()) this.hub.deliver(() => n.onRemoteCommand?.(decodeFarmCommand(bytes), n.peers.get(this.tabId)!, requestId));
  }
  rejectCommand(targetTabId: string, requestId: string, reason: string) {
    const t = this.hub.nets.find((n) => n.tabId === targetTabId);
    if (t) this.hub.deliver(() => t.onCommandRejected?.(requestId, reason));
  }
  broadcastEvent(evt: FarmEvent) {
    const bytes = encodeFarmEvent(evt);
    for (const n of this.others()) this.hub.deliver(() => n.onRemoteEvent?.(decodeFarmEvent(bytes), n.peers.get(this.tabId)!));
  }
  sendSyncSnapshot(targetTabId: string, entities: any[], events: FarmEvent[], _nodes?: unknown, state?: unknown) {
    const t = this.hub.nets.find((n) => n.tabId === targetTabId);
    const copy = JSON.parse(JSON.stringify(state));
    if (t) this.hub.deliver(() => t.onSyncSnapshot?.(entities, events, undefined, copy));
  }
  requestSync() {
    for (const n of this.others()) this.hub.deliver(() => n.onSyncRequest?.(this.tabId));
  }
  destroy() {}
}

function findTillable(state: any) {
  const W = state.world;
  for (let z = 4; z < W.H - 4; z++) for (let x = 4; x < W.W - 4; x++) if (W.isTillable(x, z)) return [x, z];
  throw new Error('no tillable tile');
}

function place(session: FarmSession, x: number, z: number) {
  session.updateLocalMotion(x + 0.5, z + 1.5, Math.PI, false);
}

// ---------- codec ----------
test('farm codec round-trips commands and events in protobuf wire format', () => {
  const cmd: FarmCommand = { type: 'hoe', entityId: 4321, seq: 99, x: -2, z: 17, dx: 0, dz: -1, item: 'turnip_seed', qty: 5, px: 3.5, pz: 8.25, face: 1.5, t: T0, key: 'can', text: 'Rosa', value: -7 };
  const back = decodeFarmCommand(encodeFarmCommand(cmd));
  // zero / empty fields are omitted on the wire (proto3 defaults); the rules read them as 0
  const { dx: _zero, ...nonZero } = cmd;
  assert.deepEqual(back, nonZero);
  const evt: FarmEvent = { ...nonZero, eventId: 12, timestamp: T0 + 5, seed: 0xdeadbeef, sx: 1.25, sz: 2.5, dur: 120, data: '{"a":1}' };
  delete (evt as any).t;
  assert.deepEqual(decodeFarmEvent(encodeFarmEvent(evt)), evt);
  assert.ok(encodeFarmCommand({ type: 'hoe', entityId: 1000, x: 5, z: 6 }).length < 16, 'compact binary');
});

// ---------- rules ----------
test('rules are deterministic: same commands + seeds give the same farm', () => {
  const a = createFarmState(cfg, T0);
  const b = createFarmState(cfg, T0);
  const [x, z] = findTillable(a);
  const cmds: FarmCommand[] = [
    { type: CMD.JOIN, entityId: 1001, text: 'Ada' },
    { type: CMD.HOE, entityId: 1001, x, z, dx: 0, dz: 1 },
    { type: CMD.PLANT, entityId: 1001, x, z, item: 'turnip_seed' },
    { type: CMD.WATER, entityId: 1001, x, z, dx: 0, dz: 1 },
    { type: CMD.END_DAY, entityId: 1001 },
  ];
  cmds.forEach((c, k) => {
    const ra = applyCommand(a, c, { cfg, now: T0 + k * 1000, rng: makeRng(k + 7), authority: false });
    const rb = applyCommand(b, c, { cfg, now: T0 + k * 1000, rng: makeRng(k + 7), authority: false });
    assert.equal(ra.ok, true, `${c.type}: ${(ra as any).reason}`);
    assert.equal(rb.ok, true);
  });
  assert.deepEqual(serializeState(a), serializeState(b));
  assert.equal(a.day, 2);
  assert.equal(a.world.crop[a.world.idx(x, z)].age, 1, 'watered crop grew overnight');
});

test('a rejected command leaves the state untouched', () => {
  const s = createFarmState(cfg, T0);
  applyCommand(s, { type: CMD.JOIN, entityId: 1001, text: 'Ada' }, { cfg, now: T0, rng: makeRng(1), authority: false });
  const before = JSON.stringify(serializeState(s));
  const [x, z] = findTillable(s);
  const res = applyCommand(s, { type: CMD.PLANT, entityId: 1001, x, z, item: 'turnip_seed' }, { cfg, now: T0, rng: makeRng(2), authority: false });
  assert.equal(res.ok, false);
  assert.equal(JSON.stringify(serializeState(s)), before);
});

test('state snapshots survive serialize → deserialize', () => {
  const s = createFarmState(cfg, T0);
  applyCommand(s, { type: CMD.JOIN, entityId: 1001, text: 'Ada' }, { cfg, now: T0, rng: makeRng(1), authority: false });
  const [x, z] = findTillable(s);
  applyCommand(s, { type: CMD.HOE, entityId: 1001, x, z, dx: 0, dz: 1 }, { cfg, now: T0, rng: makeRng(2), authority: false });
  const copy = deserializeState(cfg, JSON.parse(JSON.stringify(serializeState(s))), T0);
  assert.deepEqual(serializeState(copy), serializeState(s));
  const clone = cloneState(s);
  clone.world.tilled.fill(0);
  assert.equal(s.world.tilled[s.world.idx(x, z)], 1, 'clones do not share tile arrays');
});

// ---------- authority ----------
test('authority commits accepted commands as ordered, seeded events and replicas match', () => {
  const host = new FarmAuthority(cfg, createFarmState(cfg, T0));
  const replica = new FarmAuthority(cfg, createFarmState(cfg, T0));
  const events: FarmEvent[] = [];
  host.store.subscribe((e) => events.push(e));
  host.execute({ type: CMD.JOIN, entityId: 1001, text: 'Ada' }, T0);
  const [x, z] = findTillable(host.state);
  host.state.players[1001].x = x + 0.5;
  host.state.players[1001].z = z + 1.5;
  assert.equal(host.execute({ type: CMD.HOE, entityId: 1001, x, z, dx: 0, dz: 1 }, T0 + 10).ok, true);
  assert.equal(host.execute({ type: CMD.HOE, entityId: 1001, x: x + 9, z, dx: 0, dz: 1 }, T0 + 20).reason, 'Too far away');
  assert.deepEqual(events.map((e) => e.eventId), [1, 2]);
  for (const e of events) assert.equal(replica.apply(decodeFarmEvent(encodeFarmEvent(e))).status, 'applied');
  assert.equal(replica.apply(events[1]).status, 'duplicate');
  assert.equal(replica.state.world.tilled[replica.state.world.idx(x, z)], 1);
});

// ---------- sessions over the hub ----------
function makeRealm() {
  const hub = new Hub();
  const hostNet = new FakeNet(hub, 1000, 'Host', true);
  const host = new FarmSession({ cfg, role: 'host', name: 'Host', net: hostNet, initialState: createFarmState(cfg, Date.now()) });
  const joinNet = new FakeNet(hub, 2000, 'Guest', false);
  const guest = new FarmSession({ cfg, role: 'join', name: 'Guest', net: joinNet });
  hub.connectAll();
  joinNet.requestSync();
  hub.flush();
  return { hub, host, guest };
}

test('a farmhand syncs the host farm, joins it and appears in the host state', () => {
  const { hub, host, guest } = makeRealm();
  assert.equal(guest.ready, true);
  assert.ok(host.confirmed.players[2000], 'host registered the farmhand');
  hub.flush();
  assert.ok(guest.confirmed.players[2000], 'join confirmed on the farmhand');
  assert.equal(guest.pending.length, 0);
});

test('prediction applies instantly, the host confirms it and replicas converge', () => {
  const { hub, host, guest } = makeRealm();
  const [x, z] = findTillable(host.confirmed);
  place(guest, x, z);
  hub.flush();
  const res = guest.send({ type: CMD.HOE, x, z, dx: 0, dz: 1 });
  assert.equal(res.ok, true);
  const i = guest.predicted.world.idx(x, z);
  assert.equal(guest.predicted.world.tilled[i], 1, 'predicted at once');
  assert.equal(guest.confirmed.world.tilled[i], 0, 'not yet confirmed');
  assert.equal(guest.pending.length, 1);
  hub.flush();
  assert.equal(host.confirmed.world.tilled[i], 1, 'host committed it');
  assert.equal(guest.confirmed.world.tilled[i], 1, 'replica confirmed it');
  assert.equal(guest.pending.length, 0);
  assert.deepEqual(serializeState(guest.confirmed).world, serializeState(host.confirmed).world);
});

test('a command the host rejects is rolled back on the farmhand', () => {
  const { hub, host, guest } = makeRealm();
  const [x, z] = findTillable(host.confirmed);
  place(guest, x, z);
  place(host, x, z);
  hub.flush();
  // both race for the same tile: the host acts first, the farmhand's prediction loses
  assert.equal(guest.send({ type: CMD.HOE, x, z, dx: 0, dz: 1 }).ok, true);
  assert.equal(host.send({ type: CMD.HOE, x, z, dx: 0, dz: 1 }).ok, true);
  assert.equal(guest.send({ type: CMD.PLANT, x, z, item: 'turnip_seed' }).ok, true);
  const seedsBefore = guest.confirmed.players[2000].inv.turnip_seed;
  let rejected = '';
  guest.onRejected = (reason) => { rejected = reason; };
  hub.flush();
  assert.ok(rejected, 'the farmhand was told');
  const i = host.confirmed.world.idx(x, z);
  assert.equal(guest.pending.length, 0);
  assert.deepEqual(serializeState(guest.predicted).world, serializeState(host.confirmed).world, 'prediction rebuilt on the truth');
  assert.equal(host.confirmed.world.tilled[i], 1);
  assert.ok(guest.predicted.players[2000].inv.turnip_seed >= seedsBefore - 1);
});

test('the day ends only when every farmer is asleep, for everyone', () => {
  const { hub, host, guest } = makeRealm();
  assert.equal(host.send({ type: CMD.SLEEP }).ok, true);
  host.update(0.016);
  hub.flush();
  assert.equal(host.confirmed.day, 1, 'still waiting for the farmhand');
  let summary: any = null;
  guest.onFx = (fx) => { for (const f of fx) if (f.k === 'day_end') summary = f; };
  assert.equal(guest.send({ type: CMD.SLEEP }).ok, true);
  hub.flush();
  host.update(0.016);
  hub.flush();
  assert.equal(host.confirmed.day, 2);
  assert.equal(guest.confirmed.day, 2);
  assert.ok(summary, 'the farmhand got the day summary');
  assert.equal(guest.confirmed.players[2000].sleeping, false);
});

test('movement paths reach other farmers and the host uses them for reach checks', () => {
  const { hub, host, guest } = makeRealm();
  guest.updateLocalMotion(10.5, 12.5, 0, true);
  hub.flush();
  const avatar = host.avatars.get(2000);
  assert.ok(avatar, 'host sees the farmhand');
  assert.equal(avatar!.position!.targetX, 10.5);
  assert.equal(host.confirmed.players[2000].x, 10.5);
  for (let k = 0; k < 120; k++) host.update(1 / 60);
  assert.ok(Math.abs(avatar!.position!.x - 10.5) < 0.01, 'interpolated by the shared ECS movement system');
});

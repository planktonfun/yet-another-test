/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { type ClientCommand, type ServerEvent } from '../../shared/protocol/schema.ts';
import { type Entity, COMPONENT_MASK } from '../../shared/ecs/types.ts';
import { StatelessServerEngine } from '../../server/statelessEngine.ts';
import { inspectWireMetrics, type WireInspectionMetrics } from '../../shared/protocol/protobufCodec.ts';
import { MultiTabNetwork } from './multiTabNetwork.ts';
import { updateEntityMovement } from '../../shared/ecs/movementSystem.ts';
import { clone } from '../../shared/game/helpers.ts';
import type { Game, OptimisticAction, RealmMap, ServerGhostState } from '../../shared/game/types.ts';

export type { OptimisticAction, ServerGhostState } from '../../shared/game/types.ts';

export interface NetworkPacketRecord {
  id: number;
  direction: 'client_to_server' | 'server_to_client';
  type: string;
  timestamp: number;
  metrics: WireInspectionMetrics;
  payload: ClientCommand | ServerEvent;
}

/**
 * The client side of the realm: optimistic prediction, reconciliation with committed events,
 * and the realm leader's command execution. It drives the game's rules (predict / precheck /
 * apply) and never contains game rules itself.
 */
export class PredictionEngine<W = any, M extends RealmMap = any> {
  public readonly game: Game<W, M>;
  public server: StatelessServerEngine<W, M>;
  public multiTab: MultiTabNetwork;
  public localPlayerId: number;
  public localEntities: Map<number, Entity> = new Map();
  public pendingCommands: ClientCommand[] = [];
  public committedEvents: ServerEvent[] = [];
  public packetHistory: NetworkPacketRecord[] = [];
  public nextPacketId = 1;

  public pingMs: number;
  public simulatedJitter: number = 8;
  public isConnected: boolean = true;
  public onEventReceived?: (event: ServerEvent) => void;
  public onCommandRejected?: (reason: string) => void;
  public onOptimisticAction?: (action: OptimisticAction) => void;

  // Authoritative Server Shadow Ghost: Placed at the FINAL COMMITTED STATE
  public serverGhostPosition: ServerGhostState;

  // Bot autonomous wander timers
  private botWanderTimers: Map<number, number> = new Map();
  private remoteTabEntityIds: Set<number> = new Set();
  private processedRemoteRequests = new Set<string>();
  private nextBotIdOffset = 0;
  private pendingRequestCommands: Map<string, ClientCommand> = new Map();

  constructor(server: StatelessServerEngine<W, M>) {
    this.server = server;
    this.game = server.game;
    const config = this.game.config;
    this.pingMs = config.netcode.defaultPingMs;
    this.serverGhostPosition = {
      finalStateX: config.player.startX,
      finalStateY: config.player.startY,
      dir: 'down',
      moving: false,
      isCasting: false,
      pingMs: config.netcode.defaultPingMs,
    };
    // Every player joins the game's realm automatically (config.netcode.defaultRoom, or ?room=…)
    this.multiTab = new MultiTabNetwork({ netcode: config.netcode, codec: this.game.codec, classes: config.player.classes });
    this.localPlayerId = this.multiTab.localEntityId;
    this.server.setLocalPlayer(this.localPlayerId, this.multiTab.localName, this.multiTab.localClass);
    this.server.setPresence(
      (entityId) =>
        entityId === this.localPlayerId ||
        Array.from(this.multiTab.peers.values()).some((peer) => peer.entityId === entityId)
    );
    this.syncInitialState();

    this.server.eventStore.subscribe((event) => {
      this.handleServerEvent(event);
      if (this.multiTab.isLeader) this.multiTab.broadcastEvent(event);
    });

    this.multiTab.onRemoteCommand = (cmd, peer, requestId) => {
      if (!this.multiTab.isLeader) return;
      const requestKey = `${peer.tabId}:${requestId}`;
      if (this.processedRemoteRequests.has(requestKey)) return;
      this.processedRemoteRequests.add(requestKey);
      if (this.processedRemoteRequests.size > 2048) {
        const oldestRequest = this.processedRemoteRequests.values().next().value;
        if (oldestRequest) this.processedRemoteRequests.delete(oldestRequest);
      }
      if (cmd.entityId !== peer.entityId) {
        this.multiTab.rejectCommand(peer.tabId, requestId, 'Command player identity does not match the sending tab');
        return;
      }
      this.executeCommand({ ...cmd, entityId: peer.entityId }, requestId, peer.tabId);
    };

    this.multiTab.onRemoteEvent = (evt, peer) => {
      // only the realm's authority commits events
      if (!this.multiTab.isAuthority(peer)) return;
      if (this.server.eventStore.import(evt)) this.handleServerEvent(evt);
    };

    this.multiTab.onCommandRejected = (requestId, reason) => {
      const cmd = this.pendingRequestCommands.get(requestId);
      if (!cmd) return;
      this.pendingRequestCommands.delete(requestId);
      this.rollbackPrediction(cmd, reason);
    };

    this.multiTab.onPeerChange = (count, peers) => {
      const connectedPeerIds = new Set(peers.map((peer) => peer.entityId));
      for (const entityId of this.remoteTabEntityIds) {
        if (!connectedPeerIds.has(entityId)) {
          this.remoteTabEntityIds.delete(entityId);
          this.server.unregisterPlayer(entityId);
          this.localEntities.delete(entityId);
        }
      }
      for (const peer of peers) {
        this.remoteTabEntityIds.add(peer.entityId);
        const registered = this.server.registerPlayer(peer.entityId, peer.name, peer.classType);
        if (!this.localEntities.has(peer.entityId)) {
          this.localEntities.set(peer.entityId, JSON.parse(JSON.stringify(registered)));
        }
      }
    };

    this.multiTab.onSyncRequest = (requesterTabId) => {
      if (this.multiTab.isLeader) {
        const state = this.server.getCurrentState(Date.now());
        // the realm's base entities + its whole history: the newcomer projects them exactly as we do
        // (projected entities plus the history would apply every event twice)
        const entities = this.server.initialEntities;
        const events = this.server.eventStore.getAllEvents();
        const resourceNodes = Array.from(state.resourceNodes.entries()).map(([id, s]) => ({
          id,
          lastHarvestTimestamp: s.lastHarvestTimestamp,
          nextRespawnTimestamp: s.nextRespawnTimestamp,
        }));
        this.multiTab.sendSyncSnapshot(requesterTabId, entities, events, resourceNodes);
      }
    };

    this.multiTab.onSyncSnapshot = (entities, events, resourceNodes) => {
      for (const entity of entities) {
        if (entity.id === this.localPlayerId) continue;
        this.server.registerEntity(entity);
        this.localEntities.set(entity.id, JSON.parse(JSON.stringify(entity)) as Entity);
        if (entity.id >= 1000) this.remoteTabEntityIds.add(entity.id);
        else this.multiTab.bots.set(entity.id, entity);
      }
      for (const event of this.server.eventStore.importMany(events)) {
        this.handleServerEvent(event);
      }
      // live entities start from the realm's projection (not from a replay of their history)
      const projected = this.server.getCurrentState(Date.now());
      for (const entity of entities) {
        if (entity.id === this.localPlayerId) continue;
        const current = projected.entities.get(entity.id);
        if (current) this.localEntities.set(entity.id, clone(current));
      }
      if (resourceNodes) {
        for (const rn of resourceNodes) {
          const node = this.server.mapData.resourceNodes.find((n) => n.id === rn.id);
          if (node) {
            node.lastHarvestTimestamp = rn.lastHarvestTimestamp;
            node.respawnTimeMs = rn.nextRespawnTimestamp - rn.lastHarvestTimestamp;
          }
        }
      }
    };

    this.multiTab.onBotSpawn = (entity) => {
      this.server.registerEntity(entity);
      this.localEntities.set(entity.id, JSON.parse(JSON.stringify(entity)) as Entity);
      this.botWanderTimers.set(entity.id, Date.now());
    };

    this.multiTab.requestSync();
  }

  public setSimulatedPing(ms: number) {
    this.pingMs = Math.max(0, ms);
    this.serverGhostPosition.pingMs = this.pingMs;
  }

  public syncInitialState() {
    const entities = this.server.getCurrentState(Date.now()).entities.values();
    this.localEntities.clear();
    for (const ent of entities) {
      this.localEntities.set(ent.id, ent);
    }

    const p = this.localEntities.get(this.localPlayerId);
    if (p && p.position) {
      this.serverGhostPosition = {
        finalStateX: p.position.targetX ?? p.position.x,
        finalStateY: p.position.targetY ?? p.position.y,
        dir: p.position.dir,
        moving: false,
        isCasting: !!p.spellbook?.activeCast,
        pingMs: this.pingMs,
      };
    }
  }

  /**
   * Sends a client command over the simulated binary Protobuf network link
   */
  public sendCommand(cmd: ClientCommand): { success: boolean; reason?: string } {
    if (!this.isConnected) {
      return { success: false, reason: 'Disconnected from server' };
    }

    // Client-side pre-validation: never send or optimistically animate commands that cannot succeed
    const rule = this.game.commands[cmd.type];
    if (rule?.precheck) {
      const reason = rule.precheck(cmd, {
        entity: this.localEntities.get(cmd.entityId),
        pendingCommands: this.pendingCommands,
        now: cmd.clientTimestamp || Date.now(),
      });
      if (reason) return { success: false, reason };
    }

    // 1. Encode to binary Protobuf
    const binary = this.game.codec.encodeCommand(cmd);
    const decodedCmd = this.game.codec.decodeCommand(binary);
    const metrics = inspectWireMetrics(cmd, binary);

    // Record in packet history
    this.packetHistory.unshift({
      id: this.nextPacketId++,
      direction: 'client_to_server',
      type: cmd.type,
      timestamp: Date.now(),
      metrics,
      payload: decodedCmd,
    });
    if (this.packetHistory.length > 50) this.packetHistory.pop();

    this.pendingCommands.push(cmd);
    this.applyOptimisticCommand(cmd, true);

    const requestId = `${this.multiTab.tabId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
    this.pendingRequestCommands.set(requestId, cmd);
    if (!this.multiTab.isLeader) {
      this.multiTab.broadcastCommand(cmd, requestId);
      return { success: true };
    }

    const rtt = this.pingMs + (Math.random() * 2 - 1) * this.simulatedJitter;
    setTimeout(() => {
      if (this.multiTab.isLeader) this.executeCommand(decodedCmd, requestId, this.multiTab.tabId);
      else this.multiTab.broadcastCommand(decodedCmd, requestId);
    }, Math.max(5, rtt / 2));

    return { success: true };
  }

  private executeCommand(cmd: ClientCommand, requestId: string, sourceTabId: string) {
    const localCommand = sourceTabId === this.multiTab.tabId
      ? this.pendingRequestCommands.get(requestId) ?? cmd
      : cmd;
    const result = this.server.processCommand(cmd);
    if (!result.success) {
      this.pendingRequestCommands.delete(requestId);
      if (sourceTabId === this.multiTab.tabId) this.rollbackPrediction(localCommand, result.reason || 'Server rejected command');
      else this.multiTab.rejectCommand(sourceTabId, requestId, result.reason || 'Server rejected command');
    }
  }

  private applyOptimisticCommand(cmd: ClientCommand, emitFx = false) {
    const ent = this.localEntities.get(cmd.entityId);
    if (!ent) return;
    this.game.commands[cmd.type]?.predict?.(cmd, {
      now: Date.now(),
      entity: ent,
      entities: this.localEntities,
      map: this.server.mapData,
      isLocalPlayer: cmd.entityId === this.localPlayerId,
      ghost: this.serverGhostPosition,
      emitFx,
      fx: (action: OptimisticAction) => this.onOptimisticAction?.(action),
    });
  }

  private rollbackPrediction(cmd: ClientCommand, reason: string) {
    this.pendingCommands = this.pendingCommands.filter((c) => c !== cmd);
    const authorState = this.server.getCurrentState(Date.now());
    const authorPlayer = authorState.entities.get(cmd.entityId);
    if (authorPlayer) {
      const restoredPlayer = JSON.parse(JSON.stringify(authorPlayer)) as Entity;
      this.localEntities.set(cmd.entityId, restoredPlayer);

      if (cmd.entityId === this.localPlayerId && restoredPlayer.position) {
        this.serverGhostPosition.finalStateX = restoredPlayer.position.targetX ?? restoredPlayer.position.x;
        this.serverGhostPosition.finalStateY = restoredPlayer.position.targetY ?? restoredPlayer.position.y;
        this.serverGhostPosition.dir = restoredPlayer.position.dir;
        this.serverGhostPosition.moving = restoredPlayer.position.moving;
        this.serverGhostPosition.isCasting = !!restoredPlayer.spellbook?.activeCast;
        this.serverGhostPosition.castSpellId = restoredPlayer.spellbook?.activeCast?.spellId;
        this.serverGhostPosition.castTargetX = restoredPlayer.spellbook?.activeCast?.targetX;
        this.serverGhostPosition.castTargetY = restoredPlayer.spellbook?.activeCast?.targetY;
      }

      for (const pendingCommand of this.pendingCommands) {
        if (pendingCommand.entityId === cmd.entityId) this.applyOptimisticCommand(pendingCommand, false);
      }
    }
    console.warn(`[Netcode] Rollback executed for command ${cmd.type}: ${reason}`);
    this.onCommandRejected?.(reason);
  }

  private handleServerEvent(event: ServerEvent) {
    const binary = this.game.codec.encodeEvent(event);
    const decodedEvent = this.game.codec.decodeEvent(binary);
    const metrics = inspectWireMetrics(event, binary);

    this.packetHistory.unshift({
      id: this.nextPacketId++,
      direction: 'server_to_client',
      type: event.type,
      timestamp: Date.now(),
      metrics,
      payload: decodedEvent,
    });
    if (this.packetHistory.length > 50) this.packetHistory.pop();

    this.committedEvents.push(decodedEvent);

    // The committed event confirms our oldest pending command of the matching type
    const expectedCmdType = this.game.confirmations[event.type];
    if (expectedCmdType && event.entityId === this.localPlayerId && this.pendingCommands.length > 0) {
      const idx = this.pendingCommands.findIndex((c) => c.type === expectedCmdType);
      if (idx !== -1) {
        const [completedCommand] = this.pendingCommands.splice(idx, 1);
        for (const [requestId, pendingCommand] of this.pendingRequestCommands) {
          if (pendingCommand === completedCommand) {
            this.pendingRequestCommands.delete(requestId);
            break;
          }
        }
      }
    }

    let entity = this.localEntities.get(event.entityId);
    if (!entity) {
      const serverEnt = this.server.getCurrentState(Date.now()).entities.get(event.entityId);
      if (serverEnt) {
        entity = clone(serverEnt);
        this.localEntities.set(event.entityId, entity);
      }
    }

    // The game's rule shows the event on the live entities right away (smoothing, animations, ghost)
    this.game.events[event.type]?.apply?.(event, {
      entity,
      entities: this.localEntities,
      map: this.server.mapData,
      isLocalPlayer: event.entityId === this.localPlayerId,
      ghost: this.serverGhostPosition,
    });

    this.onEventReceived?.(decodedEvent);
  }

  /**
   * Continuous deterministic simulation step:
   * - Advances autonomous NPC & bot wander AI without teleporting
   * - Updates continuous delta-time position for EVERY entity smoothly
   * - Keeps ghost updated at the committed destination
   */
  public updateSimulation(dt: number, now: number) {
    // The realm authority alone chooses NPC and peer-bot paths; every tab
    // applies those committed paths and advances the same actors locally.
    if (this.multiTab.isLeader) {
      this.server.tick(now);
      for (const ent of this.localEntities.values()) {
        if (
          !ent.position ||
          ent.id === this.localPlayerId ||
          ent.combat?.isEnemy ||
          this.remoteTabEntityIds.has(ent.id) ||
          (ent.health && ent.health.current <= 0)
        ) continue;

        const lastWander = this.botWanderTimers.get(ent.id) || 0;
        if (now - lastWander > 3000 + (ent.id % 5) * 600 && !ent.position.moving) {
          this.botWanderTimers.set(ent.id, now);
          // Choose an adjacent walkable tile around entity's current location
          const dirs = [
            { dx: 1, dy: 0 },
            { dx: -1, dy: 0 },
            { dx: 0, dy: 1 },
            { dx: 0, dy: -1 },
            { dx: 2, dy: 0 },
            { dx: -2, dy: 0 },
            { dx: 0, dy: 2 },
            { dx: 0, dy: -2 },
          ];
          const choice = dirs[Math.floor(Math.random() * dirs.length)];
          const nx = Math.round(ent.position.x + choice.dx);
          const ny = Math.round(ent.position.y + choice.dy);

          if (this.server.isWalkable(nx, ny)) {
            const durationMs = Math.round((Math.hypot(nx - ent.position.x, ny - ent.position.y) / (ent.position.speed || 3.5)) * 1000);
            this.server.eventStore.append({
              type: 'path_committed',
              entityId: ent.id,
              startX: ent.position.x,
              startY: ent.position.y,
              targetX: nx,
              targetY: ny,
              startedAt: now,
              durationMs,
            });
          }
        }
      }
    }

    // 2. Smooth delta-time movement interpolation for ALL entities (zero teleportation)
    for (const ent of this.localEntities.values()) {
      if (ent.health && ent.health.current <= 0) {
        if (ent.position) {
          ent.position.moving = false;
          ent.position.targetX = ent.position.x;
          ent.position.targetY = ent.position.y;
        }
        continue;
      }
      updateEntityMovement(ent, dt);
      // Clean up completed gathering animations
      if (ent.activeGather && now >= ent.activeGather.startedAt + ent.activeGather.durationMs) {
        ent.activeGather = null;
      }
      if (ent.activeAction && now >= ent.activeAction.startedAt + ent.activeAction.durationMs) {
        ent.activeAction = null;
      }
    }

    // 3. Update ghost status: when player reaches the destination, set moving to false
    const player = this.localEntities.get(this.localPlayerId);
    if (player && player.position) {
      const distToGhost = Math.hypot(
        player.position.x - this.serverGhostPosition.finalStateX,
        player.position.y - this.serverGhostPosition.finalStateY
      );
      if (distToGhost <= 0.05) {
        this.serverGhostPosition.moving = false;
      }
    }
  }

  /**
   * Spawns an interactive simulated peer player that wanders, harvests, and casts spells
   * to verify multiplayer interactions directly within a single tab
   */
  public spawnSimulatedPeer(): number {
    let peerId = 200 + ((this.localPlayerId - 1000 + this.nextBotIdOffset) % 800);
    this.nextBotIdOffset = (this.nextBotIdOffset + 1) % 800;
    while (this.server.initialEntities.some((entity) => entity.id === peerId)) {
      peerId = 200 + ((peerId - 199) % 800);
    }
    const peerName = `Traveler #${peerId % 100}`;
    const ent = this.game.createBot ? this.game.createBot(peerId, peerName) : this.defaultBot(peerId, peerName);
    this.multiTab.requestBotSpawn(ent);
    return peerId;
  }

  /** A wandering simulated player near the spawn, for games that don't define `createBot`. */
  private defaultBot(id: number, name: string): Entity {
    const { player } = this.game.config;
    const classes = player.classes?.length ? player.classes : ['player'];
    const startX = player.startX + (Math.random() * 4 - 2);
    const startY = player.startY + (Math.random() * 4 - 2);
    return {
      id,
      mask: COMPONENT_MASK.POSITION | COMPONENT_MASK.APPEARANCE,
      position: { x: startX, y: startY, targetX: startX, targetY: startY, speed: 2.8, moving: false, dir: 'down' },
      appearance: { name, classType: classes[id % classes.length], skinTone: 2, hairStyle: 2, hairColor: 3, outfitColor: 2 },
    };
  }

  /**
   * Simulates sudden logout and instant reconnect to verify pure timestamp state recovery
   */
  public logoutAndReconnect(): { durationMs: number; snapshotBytes: number } {
    const t0 = performance.now();
    this.isConnected = false;
    this.localEntities.clear();
    this.pendingCommands = [];
    this.pendingRequestCommands.clear();

    const binarySnapshot = this.server.getBinarySnapshot();
    for (const ent of this.server.getCurrentState(Date.now()).entities.values()) this.localEntities.set(ent.id, ent);
    this.isConnected = true;
    const durationMs = Math.round((performance.now() - t0) * 100) / 100;

    const p = this.localEntities.get(this.localPlayerId);
    if (p && p.position) {
      this.serverGhostPosition.finalStateX = p.position.targetX ?? p.position.x;
      this.serverGhostPosition.finalStateY = p.position.targetY ?? p.position.y;
      this.serverGhostPosition.moving = false;
    }

    return {
      durationMs,
      snapshotBytes: binarySnapshot.byteLength,
    };
  }
}

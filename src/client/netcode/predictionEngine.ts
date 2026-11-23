/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { type ClientCommand, type ServerEvent } from '../../shared/protocol/schema.ts';
import { type Entity, type Direction, COMPONENT_MASK } from '../../shared/ecs/types.ts';
import { StatelessServerEngine } from '../../server/statelessEngine.ts';
import { encodeCommand, decodeCommand, encodeEvent, decodeEvent, inspectWireMetrics, type WireInspectionMetrics } from '../../shared/protocol/protobufCodec.ts';
import { MultiTabNetwork } from './multiTabNetwork.ts';
import { updateEntityMovement } from '../../shared/ecs/movementSystem.ts';
import { isTileWalkable, RESOURCE_GATHER_RANGE } from '../../shared/domain/map.ts';
import { type OptimisticAction } from '../canvas/latencyMasks.ts';
import { computeProjectedSpellState, validateSpellCommand } from './spellValidation.ts';
import { GAME_CONFIG } from '../../config/game.config.ts';
import { FARM_ACTIONS, type FarmActionKind } from '../../shared/domain/farming.ts';

const FARM_EVENT_KIND: Record<string, FarmActionKind | undefined> = {
  till_committed: 'till',
  water_committed: 'water',
  plant_committed: 'plant',
  harvest_committed: 'harvest',
};

export interface NetworkPacketRecord {
  id: number;
  direction: 'client_to_server' | 'server_to_client';
  type: string;
  timestamp: number;
  metrics: WireInspectionMetrics;
  payload: ClientCommand | ServerEvent;
}

export interface ServerGhostState {
  finalStateX: number;
  finalStateY: number;
  dir: Direction;
  moving: boolean;
  isCasting: boolean;
  castSpellId?: string;
  castTargetX?: number;
  castTargetY?: number;
  pingMs: number;
}

export class PredictionEngine {
  public server: StatelessServerEngine;
  public multiTab: MultiTabNetwork;
  public localPlayerId: number;
  public localEntities: Map<number, Entity> = new Map();
  public pendingCommands: ClientCommand[] = [];
  public committedEvents: ServerEvent[] = [];
  public packetHistory: NetworkPacketRecord[] = [];
  public nextPacketId = 1;

  public pingMs: number = GAME_CONFIG.netcode.defaultPingMs;
  public simulatedJitter: number = 8;
  public isConnected: boolean = true;
  public onEventReceived?: (event: ServerEvent) => void;
  public onCommandRejected?: (reason: string) => void;
  public onOptimisticAction?: (action: OptimisticAction) => void;

  // Authoritative Server Shadow Ghost: Placed at the FINAL COMMITTED STATE
  public serverGhostPosition: ServerGhostState = {
    finalStateX: 15,
    finalStateY: 12,
    dir: 'down',
    moving: false,
    isCasting: false,
    pingMs: GAME_CONFIG.netcode.defaultPingMs,
  };

  // Bot autonomous wander timers
  private botWanderTimers: Map<number, number> = new Map();
  private remoteTabEntityIds: Set<number> = new Set();
  private processedRemoteRequests = new Set<string>();
  private nextBotIdOffset = 0;
  private pendingRequestCommands: Map<string, ClientCommand> = new Map();

  constructor(server: StatelessServerEngine) {
    this.server = server;
    this.multiTab = new MultiTabNetwork();
    this.localPlayerId = this.multiTab.localEntityId;
    this.server.setLocalPlayer(this.localPlayerId, this.multiTab.localName, this.multiTab.localClass);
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
      const hasHost = Array.from(this.multiTab.peers.values()).some((p) => p.isHost);
      const isAuthority = hasHost
        ? peer.isHost
        : peer.entityId <= Math.min(this.localPlayerId, ...Array.from(this.multiTab.peers.values(), (c) => c.entityId));
      if (!isAuthority) return;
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
        const entities = Array.from(state.entities.values());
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
   * Computes effective spellbook & mana including unacknowledged optimistic casts
   */
  public getProjectedSpellState(entityId: number, now = Date.now()) {
    return computeProjectedSpellState(this.localEntities.get(entityId), this.pendingCommands, now);
  }

  /**
   * Sends a client command over the simulated binary Protobuf network link
   */
  public sendCommand(cmd: ClientCommand): { success: boolean; reason?: string } {
    if (!this.isConnected) {
      return { success: false, reason: 'Disconnected from server' };
    }

    // Client-side pre-validation: never send or optimistically animate spells that cannot be cast
    if (cmd.type === 'cast_spell') {
      const checkNow = cmd.clientTimestamp || Date.now();
      const check = validateSpellCommand(
        this.localEntities.get(cmd.entityId),
        cmd,
        this.pendingCommands,
        checkNow
      );
      if (!check.canCast) {
        return { success: false, reason: check.reason };
      }
    }

    // 1. Encode to binary Protobuf
    const binary = encodeCommand(cmd);
    const decodedCmd = decodeCommand(binary);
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
    if (
      cmd.type === 'trade' &&
      cmd.tradeTargetId !== this.localPlayerId &&
      !Array.from(this.multiTab.peers.values()).some((peer) => peer.entityId === cmd.tradeTargetId)
    ) {
      const reason = 'Trade partner is no longer online';
      this.pendingRequestCommands.delete(requestId);
      if (sourceTabId === this.multiTab.tabId) this.rollbackPrediction(localCommand, reason);
      else this.multiTab.rejectCommand(sourceTabId, requestId, reason);
      return;
    }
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

    if (cmd.type === 'move' && ent.position) {
      if (ent.activeGather) {
        ent.activeGather = null;
      }
      const tx = cmd.targetX ?? ent.position.x;
      const ty = cmd.targetY ?? ent.position.y;
      ent.position.targetX = tx;
      ent.position.targetY = ty;
      ent.position.moving = true;

      const dx = tx - ent.position.x;
      const dy = ty - ent.position.y;
      let moveDir: Direction = ent.position.dir;
      if (Math.abs(dx) > Math.abs(dy)) {
        moveDir = dx > 0 ? 'right' : 'left';
      } else if (Math.abs(dy) > 0.01) {
        moveDir = dy > 0 ? 'down' : 'up';
      }

      if (emitFx) {
        this.onOptimisticAction?.({
          type: 'move',
          entityId: cmd.entityId,
          x: ent.position.x,
          y: ent.position.y,
          targetX: tx,
          targetY: ty,
          dir: moveDir,
        });
      }

      // The GHOST is immediately placed at the FINAL COMMITTED STATE!
      if (cmd.entityId === this.localPlayerId) {
        this.serverGhostPosition.finalStateX = tx;
        this.serverGhostPosition.finalStateY = ty;
        this.serverGhostPosition.moving = true;
        this.serverGhostPosition.dir = moveDir;
      }
    } else if (cmd.type === 'cast_spell' && cmd.entityId === this.localPlayerId) {
      if (ent.activeGather) {
        ent.activeGather = null;
      }
      if (emitFx && ent.position && cmd.spellId) {
        this.onOptimisticAction?.({
          type: 'cast_spell',
          entityId: cmd.entityId,
          x: ent.position.x,
          y: ent.position.y,
          targetX: cmd.targetX ?? ent.position.x,
          targetY: cmd.targetY ?? ent.position.y,
          spellId: cmd.spellId,
        });
      }
      this.serverGhostPosition.isCasting = true;
      this.serverGhostPosition.castSpellId = cmd.spellId;
      this.serverGhostPosition.castTargetX = cmd.targetX;
      this.serverGhostPosition.castTargetY = cmd.targetY;
    } else if (cmd.type === 'till' || cmd.type === 'water' || cmd.type === 'plant' || cmd.type === 'harvest') {
      if (!ent.position || cmd.targetX === undefined || cmd.targetY === undefined) return;
      const dx = cmd.targetX - ent.position.x;
      const dy = cmd.targetY - ent.position.y;
      if (Math.abs(dx) > Math.abs(dy)) ent.position.dir = dx > 0 ? 'right' : 'left';
      else if (Math.abs(dy) > 0.01) ent.position.dir = dy > 0 ? 'down' : 'up';
      ent.activeAction = {
        kind: cmd.type,
        targetX: cmd.targetX,
        targetY: cmd.targetY,
        startedAt: Date.now(),
        durationMs: FARM_ACTIONS[cmd.type].durationMs,
        itemId: cmd.itemId,
      };
      if (emitFx) {
        this.onOptimisticAction?.({
          type: cmd.type,
          entityId: cmd.entityId,
          x: ent.position.x,
          y: ent.position.y,
          targetX: cmd.targetX,
          targetY: cmd.targetY,
          dir: ent.position.dir,
        });
      }
    } else if (cmd.type === 'gather') {
      const node = this.server.mapData.resourceNodes.find((n) => n.id === cmd.nodeId);
      if (node && ent.position) {
        // Strict adjacency range and moving validation: never predict if out of range or walking
        const dist = Math.hypot(node.x - ent.position.x, node.y - ent.position.y);
        if (dist > RESOURCE_GATHER_RANGE || ent.position.moving) {
          return;
        }

        // Face toward node
        const dx = node.x - ent.position.x;
        const dy = node.y - ent.position.y;
        if (Math.abs(dx) > Math.abs(dy)) {
          ent.position.dir = dx > 0 ? 'right' : 'left';
        } else if (Math.abs(dy) > 0.01) {
          ent.position.dir = dy > 0 ? 'down' : 'up';
        }
        ent.position.moving = false;

        ent.activeGather = {
          nodeId: node.id,
          nodeType: node.type,
          targetX: node.x,
          targetY: node.y,
          startedAt: Date.now(),
          durationMs: 1200,
          yieldItemId: node.yieldItemId,
          yieldQuantity: node.yieldQuantity,
        };

        if (emitFx) {
          this.onOptimisticAction?.({
            type: 'gather',
            entityId: cmd.entityId,
            x: ent.position.x,
            y: ent.position.y,
            targetX: node.x,
            targetY: node.y,
          });
        }

        if (cmd.entityId === this.localPlayerId) {
          this.serverGhostPosition.finalStateX = node.x;
          this.serverGhostPosition.finalStateY = node.y;
        }
      }
    }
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
    const binary = encodeEvent(event);
    const decodedEvent = decodeEvent(binary);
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

    const eventToCommandType: Record<string, ClientCommand['type'] | undefined> = {
      spell_committed: 'cast_spell',
      path_committed: 'move',
      gather_committed: 'gather',
      craft_committed: 'craft',
      trade_committed: 'trade',
      item_used: 'use_item',
      till_committed: 'till',
      water_committed: 'water',
      plant_committed: 'plant',
      harvest_committed: 'harvest',
      ship_committed: 'ship',
      buy_committed: 'buy',
    };
    const expectedCmdType = eventToCommandType[event.type];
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
        entity = JSON.parse(JSON.stringify(serverEnt)) as Entity;
        this.localEntities.set(event.entityId, entity);
      }
    }

    if (event.type === 'path_committed' && entity?.position && event.targetX !== undefined && event.targetY !== undefined) {
      if ((event.durationMs ?? 500) <= 50) {
        entity.position.x = event.targetX;
        entity.position.y = event.targetY;
        entity.position.targetX = event.targetX;
        entity.position.targetY = event.targetY;
        entity.position.moving = false;
      } else if (event.entityId !== this.localPlayerId) {
        // Remote entity: update target and let updateEntityMovement smoothly integrate
        if (event.startX !== undefined && event.startY !== undefined) {
          const drift = Math.hypot(entity.position.x - event.startX, entity.position.y - event.startY);
          if (drift > 1.2 || !entity.position.moving) {
            entity.position.x = event.startX;
            entity.position.y = event.startY;
          }
        }
        entity.position.targetX = event.targetX;
        entity.position.targetY = event.targetY;
        entity.position.moving = true;
      } else {
        // Local entity: already predicted; ensure target is aligned
        entity.position.targetX = event.targetX;
        entity.position.targetY = event.targetY;
        entity.position.moving = true;
      }
    } else if (event.type === 'entity_died' && entity?.position) {
      entity.position.moving = false;
      entity.position.targetX = entity.position.x;
      entity.position.targetY = entity.position.y;
    } else if (
      event.type === 'entity_respawned' &&
      entity?.position &&
      event.targetX !== undefined &&
      event.targetY !== undefined
    ) {
      entity.position.x = event.targetX;
      entity.position.y = event.targetY;
      entity.position.targetX = event.targetX;
      entity.position.targetY = event.targetY;
      entity.position.moving = false;
    } else if (event.type === 'gather_committed' && entity?.position && event.nodeId) {
      const node = this.server.mapData.resourceNodes.find((resource) => resource.id === event.nodeId);
      if (node) {
        const dx = node.x - entity.position.x;
        const dy = node.y - entity.position.y;
        if (Math.abs(dx) > Math.abs(dy)) entity.position.dir = dx > 0 ? 'right' : 'left';
        else if (Math.abs(dy) > 0.01) entity.position.dir = dy > 0 ? 'down' : 'up';
        entity.position.moving = false;
        entity.activeGather = {
          nodeId: node.id,
          nodeType: node.type,
          targetX: node.x,
          targetY: node.y,
          startedAt: event.startedAt || event.timestamp,
          durationMs: event.durationMs || 1200,
          yieldItemId: event.itemId || node.yieldItemId,
          yieldQuantity: event.quantity || node.yieldQuantity,
        };
      }
    }

    const farmKind = FARM_EVENT_KIND[event.type];
    if (farmKind && entity?.position && event.targetX !== undefined && event.targetY !== undefined) {
      const dx = event.targetX - entity.position.x;
      const dy = event.targetY - entity.position.y;
      if (Math.abs(dx) > Math.abs(dy)) entity.position.dir = dx > 0 ? 'right' : 'left';
      else if (Math.abs(dy) > 0.01) entity.position.dir = dy > 0 ? 'down' : 'up';
      const startedAt = event.startedAt || event.timestamp;
      const durationMs = event.durationMs || FARM_ACTIONS[farmKind].durationMs;
      // the local farmer's swing already started optimistically
      if (event.entityId !== this.localPlayerId || !entity.activeAction) {
        entity.activeAction = {
          kind: farmKind,
          targetX: event.targetX,
          targetY: event.targetY,
          startedAt,
          durationMs,
          itemId: event.itemId || undefined,
        };
      }
    }

    if (event.entityId === this.localPlayerId) {
      if (event.type === 'path_committed' && event.targetX !== undefined && event.targetY !== undefined) {
        this.serverGhostPosition.finalStateX = event.targetX;
        this.serverGhostPosition.finalStateY = event.targetY;
        this.serverGhostPosition.moving = true;
      } else if (event.type === 'spell_committed') {
        this.serverGhostPosition.isCasting = (event.durationMs || 0) > 0;
        this.serverGhostPosition.castSpellId = event.spellId;
        this.serverGhostPosition.castTargetX = event.targetX;
        this.serverGhostPosition.castTargetY = event.targetY;
      } else if (event.type === 'spell_interrupted' || event.type === 'spell_impact') {
        this.serverGhostPosition.isCasting = false;
      } else if (event.type === 'gather_committed' && event.targetX !== undefined && event.targetY !== undefined) {
        this.serverGhostPosition.finalStateX = event.targetX;
        this.serverGhostPosition.finalStateY = event.targetY;
      }
    }

    this.onEventReceived?.(decodedEvent);
  }

  /**
   * Continuous deterministic simulation step:
   * - Advances autonomous NPC & bot wander AI without teleporting
   * - Updates continuous delta-time position for EVERY entity smoothly
   * - Keeps ghost updated at the committed destination
   */
  public updateSimulation(dt: number, now: number) {
    const tiles = this.server.mapData.tiles;

    // The realm authority alone chooses NPC and peer-bot paths; every tab
    // applies those committed paths and advances the same actors locally.
    if (this.multiTab.isLeader) {
      this.server.processCombat(now);
      for (const ent of this.localEntities.values()) {
        if (
          !ent.position ||
          ent.id === this.localPlayerId ||
          ent.combat?.isEnemy ||
          ent.id === 10 ||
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

          if (isTileWalkable(nx, ny, tiles)) {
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
    const classes: ('mage' | 'knight' | 'ranger' | 'artisan')[] = ['knight', 'ranger', 'artisan', 'mage'];
    const chosenClass = classes[peerId % classes.length];

    const startX = 14 + (Math.random() * 4 - 2);
    const startY = 11 + (Math.random() * 4 - 2);

    const ent: Entity = {
      id: peerId,
      mask: COMPONENT_MASK.POSITION | COMPONENT_MASK.HEALTH | COMPONENT_MASK.APPEARANCE,
      position: {
        x: startX,
        y: startY,
        targetX: startX,
        targetY: startY,
        speed: 2.8,
        moving: false,
        dir: 'down',
      },
      health: {
        current: 100,
        max: 100,
      },
      appearance: {
        name: peerName,
        classType: chosenClass,
        skinTone: 2,
        hairStyle: 2,
        hairColor: 3,
        outfitColor: 2,
      },
    };

    this.multiTab.requestBotSpawn(ent);
    return peerId;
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

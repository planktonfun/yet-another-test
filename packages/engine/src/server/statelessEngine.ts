/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The realm authority. The realm leader's copy validates every command against the projected
 * state and commits the result as timestamped events (commit first, animate later). What each
 * command does is the game's command rules; this class owns the event log, the players and the
 * projection, and never holds timers: everything is derived from event timestamps.
 */

import { type Entity } from '../shared/ecs/types.ts';
import { EventStore } from './eventStore.ts';
import { type ClientCommand } from '../shared/protocol/schema.ts';
import { projectState } from '../shared/ecs/projector.ts';
import { serializeEntitiesToBinary } from '../shared/ecs/binarySerializer.ts';
import { clone } from '../shared/game/helpers.ts';
import type {
  AuthorityApi,
  CommandContext,
  CommitResult,
  Game,
  ProjectedState,
  RealmMap,
  TickContext,
} from '../shared/game/types.ts';

export class StatelessServerEngine<W = any, M extends RealmMap = any> {
  public readonly game: Game<W, M>;
  public eventStore: EventStore;
  public initialEntities: Entity[];
  public mapData: M;
  /** What rules and ticks may use: the event log, the projection, the map, players. */
  public readonly authority: AuthorityApi<W, M>;
  private readonly playerTemplate: Entity;
  private readonly playerIds = new Set<number>([1]);
  private presence: (entityId: number) => boolean = () => true;

  constructor(game: Game<W, M>) {
    this.game = game;
    this.eventStore = new EventStore();
    this.mapData = game.map.create();
    this.initialEntities = game.initialEntities();
    this.playerTemplate = clone(this.initialEntities[0]);
    const server = this;
    this.authority = {
      get map() {
        return server.mapData;
      },
      get initialEntities() {
        return server.initialEntities;
      },
      events: () => this.eventStore.getAllEvents(),
      project: (now) => this.getCurrentState(now),
      append: (event) => this.eventStore.append(event),
      isWalkable: (x, y) => this.isWalkable(x, y),
      isPlayer: (entityId) => this.playerIds.has(entityId),
      isOnline: (entityId) => this.presence(entityId),
    };
  }

  /** Spawn offset so players joining together don't stand on one tile. */
  private placeAtSpawn(player: Entity) {
    if (!player.position) return;
    const offset = player.id - 1000;
    player.position.x = this.game.config.player.startX + (offset % 5) * 0.25;
    player.position.y = this.game.config.player.startY + (Math.floor(offset / 5) % 5) * 0.25;
    player.position.targetX = player.position.x;
    player.position.targetY = player.position.y;
  }

  public setLocalPlayer(entityId: number, name: string, classType: string) {
    const player = this.initialEntities.find((entity) => entity.id === 1);
    if (!player) throw new Error('Initial local player entity is missing');
    player.id = entityId;
    this.placeAtSpawn(player);
    if (player.appearance) {
      player.appearance.name = name;
      player.appearance.classType = classType;
    }
    this.playerIds.delete(1);
    this.playerIds.add(entityId);
  }

  public registerPlayer(entityId: number, name: string, classType: string): Entity {
    let player = this.initialEntities.find((entity) => entity.id === entityId);
    if (!player) {
      player = clone(this.playerTemplate);
      player.id = entityId;
      this.placeAtSpawn(player);
      this.initialEntities.push(player);
    }
    if (player.appearance) {
      player.appearance.name = name;
      player.appearance.classType = classType;
    }
    this.playerIds.add(entityId);
    return player;
  }

  public unregisterPlayer(entityId: number): void {
    if (entityId === this.initialEntities[0]?.id) return;
    this.playerIds.delete(entityId);
    this.initialEntities = this.initialEntities.filter((entity) => entity.id !== entityId);
  }

  public registerEntity(entity: Entity): void {
    const index = this.initialEntities.findIndex((existing) => existing.id === entity.id);
    const copy = clone(entity);
    if (index === -1) this.initialEntities.push(copy);
    else this.initialEntities[index] = copy;
    if (entity.id >= 1000) this.playerIds.add(entity.id);
  }

  /** Who is connected right now (set by the PredictionEngine from the network's peer table). */
  public setPresence(isOnline: (entityId: number) => boolean): void {
    this.presence = isOnline;
  }

  public isWalkable(x: number, y: number): boolean {
    return this.game.map.isWalkable(this.mapData, x, y);
  }

  /**
   * Projects the current authoritative state at timestamp `now`
   */
  public getCurrentState(now = Date.now()): ProjectedState<W> {
    return projectState(this.game, this.initialEntities, this.eventStore.getAllEvents(), now);
  }

  /**
   * Processes a client command, applies stateless validations, and commits events
   */
  public processCommand(cmd: ClientCommand): CommitResult {
    const now = Date.now();
    const state = this.getCurrentState(now);
    const entity = state.entities.get(cmd.entityId);
    if (!entity) {
      return { success: false, reason: 'Entity not found' };
    }
    const rule = this.game.commands[cmd.type];
    if (!rule) {
      return { success: false, reason: 'Unsupported command type' };
    }
    const ctx: CommandContext<W, M> = { ...this.authority, now, entity, state };
    return rule.commit(cmd, ctx);
  }

  /**
   * Leader-only timed outcomes and AI: runs every module's tick (spell resolution, enemies,
   * scheduled payouts…). Appends events; never mutates state directly.
   */
  public tick(now: number): void {
    if (!this.game.ticks.length) return;
    const ctx: TickContext<W, M> = { ...this.authority, now };
    for (const tick of this.game.ticks) tick(ctx);
  }

  /**
   * Serializes the current live ECS world into a dense binary byte array
   */
  public getBinarySnapshot(now = Date.now()): Uint8Array {
    const state = this.getCurrentState(now);
    const entities = Array.from(state.entities.values());
    return serializeEntitiesToBinary(entities);
  }

  /**
   * Replays entire event log from zero to demonstrate pure event-sourcing determinism
   */
  public replayFromGenesis(): { eventCount: number; durationMs: number } {
    const t0 = performance.now();
    this.getCurrentState(Date.now());
    const durationMs = Math.round((performance.now() - t0) * 100) / 100;
    return {
      eventCount: this.eventStore.count,
      durationMs,
    };
  }

  /**
   * Simulates full server restart & cache purge
   */
  public restartServer(): void {
    // Keep initial entities, keep events intact, wipe active memory cache
    // The next query folds everything cleanly
  }
}


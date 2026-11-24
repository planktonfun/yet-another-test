/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The engine's plug-in surface. A game is a GameDefinition: its config, map, starting entities,
 * world state and rule modules. The engine (authority, projection, prediction, network) runs any
 * game through these interfaces; a game never edits the engine.
 *
 * The life of an action:
 *   client: rule.precheck → rule.predict (optimistic) → sendCommand
 *   realm leader: rule.commit validates against the projected state and appends event(s)
 *   everyone: event rule .project folds the event into state (pure, timestamps only);
 *             event rule .apply updates the client's live entities (smoothing, ghost)
 */

import type { Direction, Entity } from '../ecs/types.ts';
import type { ClientCommand, EventDraft, ProtocolExtension, ServerEvent } from '../protocol/schema.ts';
import type { Codec } from '../protocol/protobufCodec.ts';

// ---------------------------------------------------------------- config

export interface PeerServerConfig {
  host: string;
  port: number;
  path: string;
  secure: boolean;
}

export interface NetcodeConfig {
  /** Everyone joins this realm automatically (override per URL with ?room=…). */
  defaultRoom: string;
  /** Prefix for BroadcastChannel / localStorage keys. Unique per game so games never cross-talk. */
  channelPrefix: string;
  /** Simulated latency the PredictionEngine starts with (ms). */
  defaultPingMs: number;
  /** PeerJS signaling server; null uses the public PeerJS cloud. */
  peerServer: PeerServerConfig | null;
}

export interface VoiceConfig {
  enabledByDefault: boolean;
  /** Players farther than this (tiles) can't hear each other. */
  proximityRadius: number;
  /** Within this distance (tiles) a voice plays at full volume. */
  fullVolumeRadius: number;
  spatialPanning: boolean;
}

/** The parts of a game's config the engine reads. Games add their own keys freely. */
export interface RealmConfig {
  game: { name: string; slug: string };
  netcode: NetcodeConfig;
  player: {
    /** Spawn tile (players are spread a little around it). */
    startX: number;
    startY: number;
    /** Classes / roles the network picks from for a new player's `appearance.classType`. */
    classes?: readonly string[];
  };
  voice: VoiceConfig;
}

// ---------------------------------------------------------------- map & state

/** A gatherable node on the map (trees, rocks, ore…), used by the built-in gathering module. */
export interface ResourceNode {
  id: string;
  type: string;
  x: number;
  y: number;
  yieldItemId: string;
  yieldQuantity: number;
  respawnTimeMs: number;
  lastHarvestTimestamp: number;
}

/** What the engine needs from a game's map object. The game's map may hold anything else. */
export interface RealmMap {
  resourceNodes: ResourceNode[];
}

export interface MapDefinition<M extends RealmMap> {
  create(): M;
  isWalkable(map: M, x: number, y: number): boolean;
}

export interface ResourceNodeState {
  lastHarvestTimestamp: number;
  nextRespawnTimestamp: number;
}

/** The authoritative state at a moment: every client folds the same events into the same state. */
export interface ProjectedState<W = unknown> {
  entities: Map<number, Entity>;
  resourceNodes: Map<string, ResourceNodeState>;
  /** Game state beyond entities (e.g. farm plots), from `GameDefinition.world`. */
  world: W;
  lastEventId: number;
}

export interface WorldDefinition<W> {
  /** A fresh, empty world; the projection folds events into it. */
  init(): W;
}

// ---------------------------------------------------------------- client-side shapes

/** The local player's last committed destination / activity (the "server ghost"). */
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

/** A visual the client can start at once for a command still in flight. */
export interface OptimisticAction {
  /** The command type (e.g. 'move', 'gather', 'till'). */
  type: string;
  entityId: number;
  x: number;
  y: number;
  targetX?: number;
  targetY?: number;
  dir?: Direction;
  spellId?: string;
}

// ---------------------------------------------------------------- rule contexts

/** What the realm authority offers rules (the leader's StatelessServerEngine). */
export interface AuthorityApi<W = unknown, M extends RealmMap = RealmMap> {
  map: M;
  initialEntities: Entity[];
  events(): ServerEvent[];
  project(now: number): ProjectedState<W>;
  append(event: EventDraft): ServerEvent;
  isWalkable(x: number, y: number): boolean;
  /** A player entity (as opposed to an NPC or enemy). */
  isPlayer(entityId: number): boolean;
  /** Connected to the realm right now (the local player or a live peer). */
  isOnline(entityId: number): boolean;
}

export interface CommandContext<W = unknown, M extends RealmMap = RealmMap> extends AuthorityApi<W, M> {
  now: number;
  /** The commanding entity, projected at `now`. */
  entity: Entity;
  /** The projected state at `now`. */
  state: ProjectedState<W>;
}

export interface TickContext<W = unknown, M extends RealmMap = RealmMap> extends AuthorityApi<W, M> {
  now: number;
}

export interface ProjectionContext<W = unknown> {
  now: number;
  /** `entities.get(event.entityId)`. */
  entity: Entity | undefined;
  entities: Map<number, Entity>;
  resourceNodes: Map<string, ResourceNodeState>;
  world: W;
}

export interface PredictContext<M extends RealmMap = RealmMap> {
  now: number;
  /** The commanding entity as the client currently shows it. */
  entity: Entity;
  entities: Map<number, Entity>;
  map: M;
  isLocalPlayer: boolean;
  ghost: ServerGhostState;
  /** Start a visual for the action (only when `emitFx`; replays after a rollback do not). */
  fx(action: OptimisticAction): void;
  emitFx: boolean;
}

export interface ClientEventContext<M extends RealmMap = RealmMap> {
  /** The event's entity as the client currently shows it. */
  entity: Entity | undefined;
  entities: Map<number, Entity>;
  map: M;
  isLocalPlayer: boolean;
  ghost: ServerGhostState;
}

export interface PrecheckContext {
  entity: Entity | undefined;
  pendingCommands: readonly ClientCommand[];
  now: number;
}

// ---------------------------------------------------------------- rules

export interface CommitResult {
  success: boolean;
  event?: ServerEvent;
  reason?: string;
}

export interface CommandRule<W = any, M extends RealmMap = any> {
  /** Realm leader: validate against the projected state, append the event(s), return the main one. */
  commit(cmd: ClientCommand, ctx: CommandContext<W, M>): CommitResult;
  /** Client: optimistic change while the command is in flight (rolled back if the realm rejects it). */
  predict?(cmd: ClientCommand, ctx: PredictContext<M>): void;
  /** Client: refuse to send (return a reason) when the command cannot succeed, e.g. on cooldown. */
  precheck?(cmd: ClientCommand, ctx: PrecheckContext): string | null;
  /** The event type that confirms this command for its sender (clears the pending prediction). */
  confirmedBy?: string;
  /** Event types this command can commit (each needs an event rule). */
  emits?: string[];
}

export interface EventRule<W = any, M extends RealmMap = any> {
  /** Pure projection: fold the event into state. Timestamps only, no timers, no randomness. */
  project?(evt: ServerEvent, ctx: ProjectionContext<W>): void;
  /** Client: update the live entities right away (smooth movement, start animations, ghost). */
  apply?(evt: ServerEvent, ctx: ClientEventContext<M>): void;
}

/** A group of rules. The engine's built-ins (movement, gathering, crafting, trading) are modules too. */
export interface GameModule<W = any, M extends RealmMap = any> {
  name: string;
  commands?: Record<string, CommandRule<W, M>>;
  events?: Record<string, EventRule<W, M>>;
  /** Continuous projection for every entity at `now`, after all events are folded. */
  finalize?(entity: Entity, now: number): void;
  /** Realm leader only, every simulation frame: timed outcomes and AI (appends events). */
  tick?(ctx: TickContext<W, M>): void;
  /** Commands / events this module deliberately replaces from an earlier module. */
  overrides?: string[];
}

/** What the realm check (scripts/realm-check.mjs) does to prove other players see an action. */
export interface RealmCheck {
  /** Build a command for player A from A's projected entity and the map, or null if none fits. */
  command(me: Entity, map: unknown): Omit<ClientCommand, 'entityId' | 'clientTimestamp'> | null;
  /** The committed event type player B must receive and project. */
  expectEvent: string;
}

export interface GameDefinition<W = any, M extends RealmMap = any> {
  config: RealmConfig;
  map: MapDefinition<M>;
  /** The entities the realm starts with. The first one (id 1) is the template every player is copied from. */
  initialEntities(): Entity[];
  world?: WorldDefinition<W>;
  /** Extra wire fields (numbered from 100). */
  protocol?: ProtocolExtension;
  /** Rule modules, in order. A later module may replace an earlier rule only if it lists it in `overrides`. */
  modules: GameModule<W, M>[];
  /** A simulated peer for single-tab testing (PredictionEngine.spawnSimulatedPeer). */
  createBot?(id: number, name: string): Entity;
  realmCheck?: RealmCheck;
}

/** A game ready to run: its definition plus the merged rule tables and its codec. */
export interface Game<W = any, M extends RealmMap = any> extends GameDefinition<W, M> {
  commands: Record<string, CommandRule<W, M>>;
  events: Record<string, EventRule<W, M>>;
  finalizers: Array<(entity: Entity, now: number) => void>;
  ticks: Array<(ctx: TickContext<W, M>) => void>;
  /** Event type → the command type it confirms. */
  confirmations: Record<string, string>;
  codec: Codec;
}

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * micro-mmo-engine — the shared, browser-and-Node-safe part of the engine: the game plug-in API
 * (defineGame), the built-in rule modules, the ECS, the projection and the wire protocol.
 *
 *   micro-mmo-engine          this file
 *   micro-mmo-engine/server   the realm authority (StatelessServerEngine, EventStore)
 *   micro-mmo-engine/client   prediction and the network (PredictionEngine, MultiTabNetwork)
 *   micro-mmo-engine/voice    proximity voice chat (browser)
 *   micro-mmo-engine/relay    the WebSocket relay (Node)
 */

// ---- the game plug-in API
export { defineGame, validateGame } from './shared/game/defineGame.ts';
export type {
  AuthorityApi,
  ClientEventContext,
  CommandContext,
  CommandRule,
  CommitResult,
  EventRule,
  Game,
  GameDefinition,
  GameModule,
  MapDefinition,
  NetcodeConfig,
  OptimisticAction,
  PeerServerConfig,
  PredictContext,
  PrecheckContext,
  ProjectedState,
  ProjectionContext,
  RealmCheck,
  RealmConfig,
  RealmMap,
  ResourceNode,
  ResourceNodeState,
  ServerGhostState,
  TickContext,
  VoiceConfig,
  WorldDefinition,
} from './shared/game/types.ts';
export {
  addInventoryItem,
  clone,
  countItem,
  directionToward,
  faceToward,
  hasRoomFor,
  projectCraftingProgress,
  projectMana,
  projectRemainingCooldown,
  removeInventoryItem,
  spendMana,
} from './shared/game/helpers.ts';

// ---- built-in rule modules
export { core } from './shared/rules/core.ts';
export { movement, type MovementOptions } from './shared/rules/movement.ts';
export { gathering, DEFAULT_GATHER_MS, DEFAULT_GATHER_RANGE, type GatheringOptions } from './shared/rules/gathering.ts';
export { crafting, type CraftingIngredient, type CraftingOptions, type CraftingRecipeLike } from './shared/rules/crafting.ts';
export { trading } from './shared/rules/trading.ts';

// ---- ECS and projection
export * from './shared/ecs/types.ts';
export { projectState } from './shared/ecs/projector.ts';
export { updateEntityMovement } from './shared/ecs/movementSystem.ts';
export { serializeEntitiesToBinary, deserializeEntitiesFromBinary } from './shared/ecs/binarySerializer.ts';

// ---- wire protocol
export {
  buildProtocol,
  CORE_COMMAND_FIELDS,
  CORE_EVENT_FIELDS,
  GAME_FIELD_MAX,
  GAME_FIELD_MIN,
  protocolExtensionProblems,
  type ClientCommand,
  type EventDraft,
  type FieldSpec,
  type FieldType,
  type Protocol,
  type ProtocolExtension,
  type ServerEvent,
} from './shared/protocol/schema.ts';
export {
  createCodec,
  decodeCommand,
  decodeEvent,
  encodeCommand,
  encodeEvent,
  inspectWireMetrics,
  type Codec,
  type WireInspectionMetrics,
} from './shared/protocol/protobufCodec.ts';

// ---- proximity voice math (no browser APIs)
export { isWithinVoiceRange, voiceGainForDistance, voicePanForOffset } from './shared/voice.ts';

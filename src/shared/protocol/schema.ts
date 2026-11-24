/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The wire protocol: Protocol Buffers envelopes for commands (client → realm leader) and
 * events (realm leader → everyone).
 *
 * Fields 1–13 (commands) and 1–22 (events) are the core envelope every game shares; their
 * numbers never change. A game adds its own fields through `GameDefinition.protocol`, numbered
 * from GAME_FIELD_MIN up. A property that is not declared here or by the game does not travel.
 */

import protobuf from 'protobufjs';

export type FieldType = 'string' | 'bool' | 'float' | 'double' | 'int32' | 'uint32' | 'int64' | 'uint64';

/** A game-defined wire field. `id` must be ≥ GAME_FIELD_MIN and unique within its message. */
export interface FieldSpec {
  id: number;
  type: FieldType;
}

/** Extra fields a game adds to the command and event envelopes. */
export interface ProtocolExtension {
  command?: Record<string, FieldSpec>;
  event?: Record<string, FieldSpec>;
}

/** Game fields are numbered from here; lower numbers belong to the core envelope. */
export const GAME_FIELD_MIN = 100;
/** protobuf reserves 19000–19999; game fields stay well below that. */
export const GAME_FIELD_MAX = 9999;

/** The core command envelope: [name, field number, type]. */
export const CORE_COMMAND_FIELDS: ReadonlyArray<readonly [string, number, FieldType]> = [
  ['type', 1, 'string'],
  ['entityId', 2, 'uint32'],
  ['spellId', 3, 'string'],
  ['targetX', 4, 'float'],
  ['targetY', 5, 'float'],
  ['nodeId', 6, 'string'],
  ['recipeId', 7, 'string'],
  ['batchSize', 8, 'uint32'],
  ['tradeTargetId', 9, 'uint32'],
  ['tradeItemId', 10, 'string'],
  ['tradeQuantity', 11, 'uint32'],
  ['clientTimestamp', 12, 'uint64'],
  ['itemId', 13, 'string'],
];

/** The core event envelope: [name, field number, type]. */
export const CORE_EVENT_FIELDS: ReadonlyArray<readonly [string, number, FieldType]> = [
  ['eventId', 1, 'uint32'],
  ['type', 2, 'string'],
  ['entityId', 3, 'uint32'],
  ['spellId', 4, 'string'],
  ['targetX', 5, 'float'],
  ['targetY', 6, 'float'],
  ['startX', 7, 'float'],
  ['startY', 8, 'float'],
  ['startedAt', 9, 'uint64'],
  ['durationMs', 10, 'uint32'],
  ['cooldownMs', 11, 'uint32'],
  ['manaCost', 12, 'uint32'],
  ['nodeId', 13, 'string'],
  ['itemId', 14, 'string'],
  ['quantity', 15, 'uint32'],
  ['batchSize', 16, 'uint32'],
  ['durationPerUnitMs', 17, 'uint32'],
  ['timestamp', 18, 'uint64'],
  ['reason', 19, 'string'],
  ['value', 20, 'int32'],
  ['recipeId', 21, 'string'],
  ['targetEntityId', 22, 'uint32'],
];

/** Problems with a game's protocol extension (empty when it is valid). */
export function protocolExtensionProblems(extension: ProtocolExtension = {}): string[] {
  const problems: string[] = [];
  const check = (kind: 'command' | 'event', core: typeof CORE_COMMAND_FIELDS, fields: Record<string, FieldSpec> = {}) => {
    const coreNames = new Set(core.map(([name]) => name));
    const ids = new Map<number, string>();
    for (const [name, spec] of Object.entries(fields)) {
      if (coreNames.has(name)) problems.push(`${kind} field "${name}" is a core field`);
      if (!Number.isInteger(spec.id) || spec.id < GAME_FIELD_MIN || spec.id > GAME_FIELD_MAX) {
        problems.push(`${kind} field "${name}" has number ${spec.id}; game fields use ${GAME_FIELD_MIN}–${GAME_FIELD_MAX}`);
      }
      const other = ids.get(spec.id);
      if (other) problems.push(`${kind} fields "${other}" and "${name}" share number ${spec.id}`);
      ids.set(spec.id, name);
    }
  };
  check('command', CORE_COMMAND_FIELDS, extension.command);
  check('event', CORE_EVENT_FIELDS, extension.event);
  return problems;
}

/** Builds the protobuf message types: the core envelope plus a game's extension fields. */
export function buildProtocol(extension: ProtocolExtension = {}) {
  const problems = protocolExtensionProblems(extension);
  if (problems.length) throw new Error(`Invalid protocol extension:\n  ${problems.join('\n  ')}`);

  const root = new protobuf.Root();
  const CommandMessage = new protobuf.Type('CommandMessage');
  for (const [name, id, type] of CORE_COMMAND_FIELDS) CommandMessage.add(new protobuf.Field(name, id, type));
  for (const [name, spec] of Object.entries(extension.command ?? {})) CommandMessage.add(new protobuf.Field(name, spec.id, spec.type));

  const EventMessage = new protobuf.Type('EventMessage');
  for (const [name, id, type] of CORE_EVENT_FIELDS) EventMessage.add(new protobuf.Field(name, id, type));
  for (const [name, spec] of Object.entries(extension.event ?? {})) EventMessage.add(new protobuf.Field(name, spec.id, spec.type));

  root.add(CommandMessage);
  root.add(EventMessage);
  return { root, CommandMessage, EventMessage };
}

export type Protocol = ReturnType<typeof buildProtocol>;

/** The core protocol (no game fields). */
const core = buildProtocol();
export const root = core.root;
export const CommandMessage = core.CommandMessage;
export const EventMessage = core.EventMessage;

/**
 * A command a client sends to the realm leader. `type` names a command rule of the game
 * (e.g. 'move', 'gather', 'till'). Games that declare extension fields read them by casting
 * to their own interface that extends this one.
 */
export interface ClientCommand {
  type: string;
  entityId: number;
  spellId?: string;
  targetX?: number;
  targetY?: number;
  nodeId?: string;
  recipeId?: string;
  batchSize?: number;
  tradeTargetId?: number;
  tradeItemId?: string;
  tradeQuantity?: number;
  itemId?: string;
  clientTimestamp: number;
}

/**
 * A committed, timestamped fact. `type` names an event rule of the game
 * (e.g. 'path_committed', 'gather_committed', 'till_committed').
 */
export interface ServerEvent {
  eventId: number;
  type: string;
  entityId: number;
  spellId?: string;
  targetX?: number;
  targetY?: number;
  startX?: number;
  startY?: number;
  startedAt?: number;
  durationMs?: number;
  cooldownMs?: number;
  manaCost?: number;
  nodeId?: string;
  itemId?: string;
  quantity?: number;
  batchSize?: number;
  durationPerUnitMs?: number;
  timestamp: number;
  reason?: string;
  value?: number;
  recipeId?: string;
  targetEntityId?: number;
}

/** An event before the event store stamps its id and time. */
export type EventDraft = Omit<ServerEvent, 'eventId' | 'timestamp'> & { timestamp?: number };

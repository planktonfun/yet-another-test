/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import protobuf from 'protobufjs';

// Construct the authoritative Protocol Buffers Root for the game
const root = new protobuf.Root();

// Command Envelope
export const CommandMessage = new protobuf.Type('CommandMessage')
  .add(new protobuf.Field('type', 1, 'string'))
  .add(new protobuf.Field('entityId', 2, 'uint32'))
  .add(new protobuf.Field('spellId', 3, 'string'))
  .add(new protobuf.Field('targetX', 4, 'float'))
  .add(new protobuf.Field('targetY', 5, 'float'))
  .add(new protobuf.Field('nodeId', 6, 'string'))
  .add(new protobuf.Field('recipeId', 7, 'string'))
  .add(new protobuf.Field('batchSize', 8, 'uint32'))
  .add(new protobuf.Field('tradeTargetId', 9, 'uint32'))
  .add(new protobuf.Field('tradeItemId', 10, 'string'))
  .add(new protobuf.Field('tradeQuantity', 11, 'uint32'))
  .add(new protobuf.Field('clientTimestamp', 12, 'uint64'))
  .add(new protobuf.Field('itemId', 13, 'string'));

// Event Envelope
export const EventMessage = new protobuf.Type('EventMessage')
  .add(new protobuf.Field('eventId', 1, 'uint32'))
  .add(new protobuf.Field('type', 2, 'string'))
  .add(new protobuf.Field('entityId', 3, 'uint32'))
  .add(new protobuf.Field('spellId', 4, 'string'))
  .add(new protobuf.Field('targetX', 5, 'float'))
  .add(new protobuf.Field('targetY', 6, 'float'))
  .add(new protobuf.Field('startX', 7, 'float'))
  .add(new protobuf.Field('startY', 8, 'float'))
  .add(new protobuf.Field('startedAt', 9, 'uint64'))
  .add(new protobuf.Field('durationMs', 10, 'uint32'))
  .add(new protobuf.Field('cooldownMs', 11, 'uint32'))
  .add(new protobuf.Field('manaCost', 12, 'uint32'))
  .add(new protobuf.Field('nodeId', 13, 'string'))
  .add(new protobuf.Field('itemId', 14, 'string'))
  .add(new protobuf.Field('quantity', 15, 'uint32'))
  .add(new protobuf.Field('batchSize', 16, 'uint32'))
  .add(new protobuf.Field('durationPerUnitMs', 17, 'uint32'))
  .add(new protobuf.Field('timestamp', 18, 'uint64'))
  .add(new protobuf.Field('reason', 19, 'string'))
  .add(new protobuf.Field('value', 20, 'int32'))
  .add(new protobuf.Field('recipeId', 21, 'string'))
  .add(new protobuf.Field('targetEntityId', 22, 'uint32'));

root.add(CommandMessage);
root.add(EventMessage);

export { root };

export interface ClientCommand {
  type:
    | 'cast_spell'
    | 'move'
    | 'gather'
    | 'craft'
    | 'trade'
    | 'use_item'
    // farming (targetX/targetY = the tile; itemId = seed / item; batchSize = quantity)
    | 'till'
    | 'water'
    | 'plant'
    | 'harvest'
    | 'ship'
    | 'buy';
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

export interface ServerEvent {
  eventId: number;
  type:
    | 'attack_started'
    | 'attack_hit'
    | 'entity_died'
    | 'entity_respawned'
    | 'spell_committed'
    | 'spell_resolved'
    | 'burning_applied'
    | 'damage_tick'
    | 'spell_interrupted'
    | 'spell_impact'
    | 'path_committed'
    | 'gather_committed'
    | 'craft_committed'
    | 'trade_committed'
    | 'item_used'
    // farming: timed actions on a tile (startedAt + durationMs, like gather_committed)
    | 'till_committed'
    | 'water_committed'
    | 'plant_committed'
    | 'harvest_committed'
    // market: items leave at once; shipped goods pay `value` gold at the next dawn
    | 'ship_committed'
    | 'buy_committed';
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

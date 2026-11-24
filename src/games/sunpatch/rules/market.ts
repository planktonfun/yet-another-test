/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sunpatch Acres: the shipping bin and Juniper's seed stall. Shipped goods leave at once and pay
 * `value` gold at the next dawn (projected from the event's timestamp, no timers).
 */

import type { Entity } from '../../../shared/ecs/types.ts';
import type { GameModule } from '../../../shared/game/types.ts';
import { addInventoryItem, countItem, hasRoomFor, removeInventoryItem } from '../../../shared/game/helpers.ts';
import { WORKSTATION_RANGE, type FarmMap, type WorkstationType } from '../../../shared/domain/map.ts';
import { dayIndex, isShippable, isShopOpen, nextDawn, seedPrice, seedsForSale, shippingValue } from '../../../shared/domain/farming.ts';
import { standingTile, type FarmWorld } from './farming.ts';

function isNearWorkstation(map: FarmMap, entity: Entity, type: WorkstationType): boolean {
  const at = standingTile(entity);
  const station = map.workstations.find((w) => w.type === type);
  return !!at && !!station && Math.hypot(station.x - at.x, station.y - at.y) <= WORKSTATION_RANGE;
}

export function market(): GameModule<FarmWorld, FarmMap> {
  return {
    name: 'market',
    commands: {
      ship: {
        confirmedBy: 'ship_committed',
        emits: ['ship_committed'],
        commit(cmd, ctx) {
          const { entity, now } = ctx;
          const itemId = cmd.itemId || '';
          const have = countItem(entity, itemId);
          const quantity = Math.min(have, Math.max(1, Math.floor(cmd.batchSize || 1)));
          if (!isShippable(itemId) || quantity < 1) return { success: false, reason: 'Nothing to ship' };
          if (!isNearWorkstation(ctx.map, entity, 'shipping_bin')) return { success: false, reason: 'Walk up to the shipping bin first' };
          const event = ctx.append({
            type: 'ship_committed',
            entityId: cmd.entityId,
            itemId,
            quantity,
            value: shippingValue(itemId, quantity),
            startedAt: now,
          });
          return { success: true, event };
        },
      },
      buy: {
        confirmedBy: 'buy_committed',
        emits: ['buy_committed'],
        commit(cmd, ctx) {
          const { entity, now } = ctx;
          const itemId = cmd.itemId || '';
          const quantity = Math.min(99, Math.max(1, Math.floor(cmd.batchSize || 1)));
          if (!seedsForSale(dayIndex(now)).includes(itemId)) return { success: false, reason: 'Juniper does not sell that this season' };
          if (!isShopOpen(now)) return { success: false, reason: 'The stall is closed (open 6 AM – 10 PM)' };
          if (!isNearWorkstation(ctx.map, entity, 'market_stall')) return { success: false, reason: "Walk up to Juniper's stall first" };
          const cost = seedPrice(itemId) * quantity;
          if (countItem(entity, 'gold') < cost) return { success: false, reason: 'Not enough gold' };
          if (!hasRoomFor(entity, itemId)) return { success: false, reason: 'Your backpack is full' };
          const event = ctx.append({
            type: 'buy_committed',
            entityId: cmd.entityId,
            itemId,
            quantity,
            value: cost,
            startedAt: now,
          });
          return { success: true, event };
        },
      },
    },
    events: {
      ship_committed: {
        project(evt, ctx) {
          const ent = ctx.entity;
          if (!ent || !evt.itemId) return;
          const startedAt = evt.startedAt || evt.timestamp;
          removeInventoryItem(ent, evt.itemId, evt.quantity || 0);
          // the shipping bin pays out at the next dawn
          if (ctx.now >= nextDawn(startedAt) && evt.value) addInventoryItem(ent, 'gold', evt.value);
        },
      },
      buy_committed: {
        project(evt, ctx) {
          const ent = ctx.entity;
          if (!ent || !evt.itemId) return;
          removeInventoryItem(ent, 'gold', evt.value || 0);
          addInventoryItem(ent, evt.itemId, evt.quantity || 1);
        },
      },
    },
  };
}

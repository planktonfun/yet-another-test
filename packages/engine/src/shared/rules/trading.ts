/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Built-in module: giving items to another player. `trade` → `trade_committed`
 * (`value` carries the receiving player's entity id).
 */

import type { GameModule, RealmMap } from '../game/types.ts';
import { addInventoryItem } from '../game/helpers.ts';

export function trading(): GameModule<any, RealmMap> {
  return {
    name: 'trading',
    commands: {
      trade: {
        confirmedBy: 'trade_committed',
        emits: ['trade_committed'],
        commit(cmd, ctx) {
          const { entity, state } = ctx;
          const targetId = cmd.tradeTargetId;
          if (targetId !== undefined && !ctx.isOnline(targetId)) {
            return { success: false, reason: 'Trade partner is no longer online' };
          }
          if (entity.health && entity.health.current <= 0) {
            return { success: false, reason: 'Cannot trade while defeated' };
          }
          const targetEnt = targetId === undefined ? undefined : state.entities.get(targetId);
          if (
            targetId === undefined ||
            targetId === cmd.entityId ||
            !ctx.isPlayer(cmd.entityId) ||
            !ctx.isPlayer(targetId) ||
            !targetEnt ||
            !entity.inventory ||
            !targetEnt.inventory
          ) {
            return { success: false, reason: 'Invalid trade partner' };
          }

          const itemId = cmd.tradeItemId || '';
          const qty = cmd.tradeQuantity || 0;
          const slot = entity.inventory.slots.find((s) => s.itemId === itemId);
          if (!itemId || qty < 1 || !slot || slot.quantity < qty) {
            return { success: false, reason: 'Insufficient trade items' };
          }
          const targetSlot = targetEnt.inventory.slots.find((s) => s.itemId === itemId);
          if (!targetSlot && targetEnt.inventory.slots.length >= targetEnt.inventory.maxSlots) {
            return { success: false, reason: 'Trade partner inventory is full' };
          }

          const event = ctx.append({
            type: 'trade_committed',
            entityId: cmd.entityId,
            itemId,
            quantity: qty,
            value: targetId,
          });
          return { success: true, event };
        },
      },
    },
    events: {
      trade_committed: {
        project(evt, ctx) {
          const ent = ctx.entity;
          const target = evt.value === undefined ? undefined : ctx.entities.get(evt.value);
          if (!ent?.inventory || !target?.inventory || !evt.itemId || !evt.quantity) return;
          const slot = ent.inventory.slots.find((item) => item.itemId === evt.itemId);
          if (!slot || slot.quantity < evt.quantity) return;
          slot.quantity -= evt.quantity;
          ent.inventory.slots = ent.inventory.slots.filter((item) => item.quantity > 0);
          addInventoryItem(target, evt.itemId, evt.quantity);
        },
      },
    },
  };
}

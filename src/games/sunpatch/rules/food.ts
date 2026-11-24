/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sunpatch Acres: eating. `use_item` on food (an item with `effect.energy`) → `item_used`,
 * which restores that much energy at the moment it was eaten.
 */

import type { GameModule } from '../../../shared/game/types.ts';
import { projectMana } from '../../../shared/game/helpers.ts';
import { type FarmMap } from '../../../shared/domain/map.ts';
import { ITEMS } from '../../../shared/domain/items.ts';
import { type FarmWorld } from './farming.ts';

export function food(): GameModule<FarmWorld, FarmMap> {
  return {
    name: 'food',
    commands: {
      use_item: {
        confirmedBy: 'item_used',
        emits: ['item_used'],
        commit(cmd, ctx) {
          const { entity, now } = ctx;
          const itemId = cmd.itemId || '';
          const slot = entity.inventory?.slots.find((item) => item.itemId === itemId);
          const effect = ITEMS[itemId]?.effect;
          if (!slot || slot.quantity < 1 || !effect?.energy) {
            return { success: false, reason: 'That cannot be eaten' };
          }
          if (!entity.mana || entity.mana.current >= entity.mana.max) {
            return { success: false, reason: 'Already full of energy' };
          }
          const event = ctx.append({
            type: 'item_used',
            entityId: cmd.entityId,
            itemId,
            quantity: 1,
            startedAt: now,
          });
          return { success: true, event };
        },
      },
    },
    events: {
      item_used: {
        project(evt, ctx) {
          const ent = ctx.entity;
          if (!ent?.inventory || !evt.itemId) return;
          const slot = ent.inventory.slots.find((item) => item.itemId === evt.itemId);
          if (!slot || slot.quantity < 1) return;
          slot.quantity--;
          ent.inventory.slots = ent.inventory.slots.filter((item) => item.quantity > 0);
          const effect = ITEMS[evt.itemId]?.effect;
          if (effect?.energy && ent.mana) {
            const at = evt.startedAt || evt.timestamp;
            ent.mana.current = Math.min(ent.mana.max, projectMana(ent.mana, at) + effect.energy);
            ent.mana.lastRegenTimestamp = at;
          }
        },
      },
    },
  };
}

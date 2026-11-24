/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Aetheria: potions. A Health Elixir restores 50 health (and brings a defeated hero back);
 * a Mana Potion restores 50 mana.
 */

import type { GameModule } from '../../../shared/game/types.ts';

export function potions(): GameModule<any, any> {
  return {
    name: 'potions',
    commands: {
      use_item: {
        confirmedBy: 'item_used',
        emits: ['item_used', 'entity_respawned'],
        commit(cmd, ctx) {
          const { entity } = ctx;
          const itemId = cmd.itemId || '';
          const slot = entity.inventory?.slots.find((item) => item.itemId === itemId);
          const canUse = itemId === 'health_elixir'
            ? !!entity.health && entity.health.current < entity.health.max
            : itemId === 'mana_potion'
              ? !!entity.mana && entity.mana.current < entity.mana.max
              : false;
          if (!slot || slot.quantity < 1 || !canUse) {
            return { success: false, reason: 'Item cannot be used right now' };
          }
          const event = ctx.append({
            type: 'item_used',
            entityId: cmd.entityId,
            itemId,
            quantity: 1,
          });
          if (itemId === 'health_elixir' && entity.health?.current === 0 && entity.health.max > 0) {
            ctx.append({
              type: 'entity_respawned',
              entityId: cmd.entityId,
              value: Math.min(50, entity.health.max),
            });
          }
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
          if (evt.itemId === 'health_elixir' && ent.health) {
            ent.health.current = Math.min(ent.health.max, ent.health.current + 50);
          } else if (evt.itemId === 'mana_potion' && ent.mana) {
            ent.mana.current = Math.min(ent.mana.max, ent.mana.current + 50);
          }
        },
      },
    },
  };
}

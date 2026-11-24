/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Built-in module: batch crafting. `craft` → `craft_committed`: ingredients leave at once,
 * the output arrives when the whole batch is done; progress is projected from timestamps.
 */

import type { GameModule, RealmMap } from '../game/types.ts';
import { addInventoryItem, projectCraftingProgress } from '../game/helpers.ts';

export interface CraftingIngredient {
  itemId: string;
  quantity: number;
}

/** The fields of a recipe the engine uses; a game's recipes may carry more. */
export interface CraftingRecipeLike {
  id: string;
  ingredients: CraftingIngredient[];
  outputItemId: string;
  outputQuantity: number;
  durationPerUnitMs: number;
}

export interface CraftingOptions {
  recipes: Record<string, CraftingRecipeLike>;
  /** Largest batch one command may start. */
  maxBatch?: number;
}

export function crafting(options: CraftingOptions): GameModule<any, RealmMap> {
  const { recipes } = options;
  const maxBatch = options.maxBatch ?? 100;

  return {
    name: 'crafting',
    commands: {
      craft: {
        confirmedBy: 'craft_committed',
        emits: ['craft_committed'],
        commit(cmd, ctx) {
          const { entity, now } = ctx;
          if (entity.health && entity.health.current <= 0) {
            return { success: false, reason: 'Cannot craft while defeated' };
          }
          const recipeId = cmd.recipeId || '';
          const recipe = recipes[recipeId];
          if (!recipe) return { success: false, reason: 'Unknown crafting recipe' };

          const batchSize = Math.max(1, Math.min(maxBatch, cmd.batchSize || 1));

          // Check ingredients in inventory
          if (!entity.inventory) return { success: false, reason: 'No inventory' };
          for (const ing of recipe.ingredients) {
            const totalNeeded = ing.quantity * batchSize;
            const slot = entity.inventory.slots.find((s) => s.itemId === ing.itemId);
            if (!slot || slot.quantity < totalNeeded) {
              return {
                success: false,
                reason: `Missing ingredients: Need ${totalNeeded}x ${ing.itemId} (Have ${slot?.quantity || 0})`,
              };
            }
          }

          const event = ctx.append({
            type: 'craft_committed',
            entityId: cmd.entityId,
            recipeId: recipe.id,
            batchSize,
            durationPerUnitMs: recipe.durationPerUnitMs,
            startedAt: now,
            itemId: recipe.outputItemId,
            quantity: recipe.outputQuantity * batchSize,
          });
          return { success: true, event };
        },
      },
    },
    events: {
      craft_committed: {
        project(evt, ctx) {
          const ent = ctx.entity;
          if (!ent || !ent.crafting) return;
          const recipe = evt.recipeId ? recipes[evt.recipeId] : undefined;
          if (ent.inventory && recipe) {
            for (const ingredient of recipe.ingredients) {
              const slot = ent.inventory.slots.find((item) => item.itemId === ingredient.itemId);
              if (slot) slot.quantity -= ingredient.quantity * (evt.batchSize || 1);
            }
            ent.inventory.slots = ent.inventory.slots.filter((item) => item.quantity > 0);
          }
          const startedAt = evt.startedAt || evt.timestamp;
          const durationPerUnitMs = evt.durationPerUnitMs || 1000;
          const completedAt = startedAt + (evt.batchSize || 1) * durationPerUnitMs;
          if (ctx.now >= completedAt && evt.itemId && evt.quantity) {
            addInventoryItem(ent, evt.itemId, evt.quantity);
          }
          ent.crafting.activeJob = {
            recipeId: evt.recipeId || '',
            batchSize: evt.batchSize || 1,
            startedAt,
            durationPerUnitMs,
            completedUnits: Math.min(evt.batchSize || 1, Math.floor(Math.max(0, ctx.now - startedAt) / durationPerUnitMs)),
          };
        },
      },
    },
    finalize(ent, now) {
      if (ent.crafting && ent.crafting.activeJob) {
        ent.crafting.activeJob.completedUnits = projectCraftingProgress(ent.crafting.activeJob, now).completedUnits;
      }
    },
  };
}

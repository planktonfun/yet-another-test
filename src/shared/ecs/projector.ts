/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { COMPONENT_MASK, type Direction, type Entity } from './types.ts';
import { type ServerEvent } from '../protocol/schema.ts';
import { GLOBAL_SPELL_COOLDOWN_MS, SPELLS } from '../domain/spells.ts';
import { RECIPES } from '../domain/recipes.ts';
import { ITEMS } from '../domain/items.ts';
import { CROPS } from '../domain/crops.ts';
import {
  FARM_ACTIONS,
  dayIndex,
  emptyPlot,
  nextDawn,
  plotKey,
  type FarmActionKind,
  type PlotState,
} from '../domain/farming.ts';

function addInventoryItem(ent: Entity, itemId: string, quantity: number) {
  if (!ent.inventory || quantity <= 0) return;
  const slot = ent.inventory.slots.find((item) => item.itemId === itemId);
  if (slot) {
    slot.quantity += quantity;
  } else if (ent.inventory.slots.length < ent.inventory.maxSlots) {
    ent.inventory.slots.push({ itemId, quantity });
  }
}

function removeInventoryItem(ent: Entity, itemId: string, quantity: number) {
  if (!ent.inventory || quantity <= 0) return;
  const slot = ent.inventory.slots.find((item) => item.itemId === itemId);
  if (!slot) return;
  slot.quantity -= quantity;
  ent.inventory.slots = ent.inventory.slots.filter((item) => item.quantity > 0);
}

/** Spend energy (mana) at `at`, projecting regeneration up to that moment first. */
function spendMana(ent: Entity, amount: number, at: number) {
  if (!ent.mana || amount <= 0) return;
  const current = projectMana(ent.mana, at);
  ent.mana.current = Math.max(0, current - amount);
  ent.mana.lastRegenTimestamp = at;
}

const FARM_EVENT_KINDS: Record<string, FarmActionKind> = {
  till_committed: 'till',
  water_committed: 'water',
  plant_committed: 'plant',
  harvest_committed: 'harvest',
};

export interface ProjectedState {
  entities: Map<number, Entity>;
  resourceNodes: Map<string, { lastHarvestTimestamp: number; nextRespawnTimestamp: number }>;
  /** Farmland, keyed by plotKey(x, y): tilled soil, watering, crops. */
  plots: Map<number, PlotState>;
  lastEventId: number;
}

/**
 * Calculates projected mana at timestamp `now` without running continuous ticks
 */
export function projectMana(mana: {
  current: number;
  max: number;
  regenRatePerSec: number;
  lastRegenTimestamp: number;
}, now: number): number {
  if (now <= mana.lastRegenTimestamp) return mana.current;
  const elapsedSeconds = (now - mana.lastRegenTimestamp) / 1000;
  const regenerated = elapsedSeconds * mana.regenRatePerSec;
  return Math.min(mana.max, Math.round((mana.current + regenerated) * 10) / 10);
}

/**
 * Calculates remaining spell cooldown at timestamp `now` without server timers
 */
export function projectRemainingCooldown(lastCastTimestamp: number | undefined, cooldownMs: number, now: number): number {
  if (!lastCastTimestamp) return 0;
  const remaining = (lastCastTimestamp + cooldownMs) - now;
  return Math.max(0, remaining);
}

/**
 * Checks if spell is off cooldown and caster has sufficient mana
 */
export function canCastSpell(
  spellId: string,
  spellbook: { lastCastTimestamps: Record<string, number>; lastGlobalCastTimestamp?: number; activeCast: any },
  mana: { current: number; max: number; regenRatePerSec: number; lastRegenTimestamp: number },
  now: number
): { canCast: boolean; reason?: string } {
  const def = SPELLS[spellId];
  if (!def) return { canCast: false, reason: 'Unknown spell' };

  if (spellbook.activeCast) {
    return { canCast: false, reason: 'Already casting a spell' };
  }

  const remainingGlobalCd = projectRemainingCooldown(
    spellbook.lastGlobalCastTimestamp,
    GLOBAL_SPELL_COOLDOWN_MS,
    now
  );
  if (remainingGlobalCd > 0) {
    return { canCast: false, reason: `Global cooldown (${(remainingGlobalCd / 1000).toFixed(1)}s)` };
  }

  const remainingCd = projectRemainingCooldown(spellbook.lastCastTimestamps[spellId], def.cooldownMs, now);
  if (remainingCd > 0) {
    return { canCast: false, reason: `Spell on cooldown (${(remainingCd / 1000).toFixed(1)}s)` };
  }

  const currentMana = projectMana(mana, now);
  if (currentMana < def.manaCost) {
    return { canCast: false, reason: `Insufficient aether mana (${Math.floor(currentMana)}/${def.manaCost})` };
  }

  return { canCast: true };
}

/**
 * Calculates current completed items in a crafting batch at timestamp `now`
 */
export function projectCraftingProgress(
  job: {
    batchSize: number;
    startedAt: number;
    durationPerUnitMs: number;
  } | null,
  now: number
): { completedUnits: number; isComplete: boolean; progressRatio: number } {
  if (!job) return { completedUnits: 0, isComplete: true, progressRatio: 0 };
  const elapsed = Math.max(0, now - job.startedAt);
  const totalDuration = job.batchSize * job.durationPerUnitMs;
  const completedUnits = Math.min(job.batchSize, Math.floor(elapsed / job.durationPerUnitMs));
  const isComplete = elapsed >= totalDuration;
  const progressRatio = Math.min(1, elapsed / totalDuration);
  return { completedUnits, isComplete, progressRatio };
}

/**
 * Pure State Projector: folds an initial state and a stream of events up to timestamp `now`
 */
export function projectState(
  initialEntities: Entity[],
  events: ServerEvent[],
  now: number
): ProjectedState {
  const entities = new Map<number, Entity>();
  for (const ent of initialEntities) {
    // Deep clone basic properties
    entities.set(ent.id, JSON.parse(JSON.stringify(ent)));
  }

  const resourceNodes = new Map<string, { lastHarvestTimestamp: number; nextRespawnTimestamp: number }>();
  const plots = new Map<number, PlotState>();
  let lastEventId = 0;

  for (const evt of events) {
    if (evt.timestamp > now) break; // Event is in the future
    lastEventId = Math.max(lastEventId, evt.eventId);
    const ent = entities.get(evt.entityId);

    switch (evt.type) {
      case 'spell_committed': {
        if (!ent || !ent.spellbook || !ent.mana) break;
        // Deduct mana
        const currentMana = projectMana(ent.mana, evt.startedAt || evt.timestamp);
        ent.mana.current = Math.max(0, currentMana - (evt.manaCost || 0));
        ent.mana.lastRegenTimestamp = evt.startedAt || evt.timestamp;

        // Set cooldown & active cast
        if (evt.spellId) {
          ent.spellbook.lastCastTimestamps[evt.spellId] = evt.startedAt || evt.timestamp;
          ent.spellbook.lastGlobalCastTimestamp = evt.startedAt || evt.timestamp;
          if ((evt.durationMs || 0) > 0) {
            ent.spellbook.activeCast = {
              spellId: evt.spellId,
              targetX: evt.targetX || 0,
              targetY: evt.targetY || 0,
              startedAt: evt.startedAt || evt.timestamp,
              castDurationMs: evt.durationMs || 0,
              cooldownMs: evt.cooldownMs || 0,
            };
          }
        }
        break;
      }

      case 'spell_interrupted': {
        if (!ent || !ent.spellbook) break;
        // Spell was canceled/interrupted before finish
        ent.spellbook.activeCast = null;
        break;
      }

      case 'spell_impact': {
        if (ent && ent.spellbook) {
          ent.spellbook.activeCast = null;
        }
        // If it damaged an entity
        if (evt.value && ent && ent.health) {
          if (evt.value < 0) {
            // Damage
            ent.health.current = Math.max(0, ent.health.current + evt.value);
          } else {
            // Heal
            ent.health.current = Math.min(ent.health.max, ent.health.current + evt.value);
          }
        }
        break;
      }

      case 'entity_died': {
        if (ent?.health) ent.health.current = 0;
        if (ent?.position) {
          ent.position.moving = false;
          ent.position.targetX = ent.position.x;
          ent.position.targetY = ent.position.y;
        }
        break;
      }

      case 'attack_started': {
        if (ent?.combat) ent.combat.lastAttackTimestamp = evt.startedAt ?? evt.timestamp;
        break;
      }

      case 'attack_hit': {
        const target = evt.targetEntityId === undefined ? undefined : entities.get(evt.targetEntityId);
        if (target?.health && evt.value !== undefined) {
          target.health.current = Math.max(0, target.health.current - evt.value);
        }
        break;
      }

      case 'burning_applied': {
        break;
      }

      case 'damage_tick': {
        if (ent?.health && evt.value !== undefined && (evt.startedAt ?? evt.timestamp) <= now) {
          ent.health.current = Math.max(0, ent.health.current - evt.value);
        }
        break;
      }

      case 'entity_respawned': {
        if (ent?.health) {
          ent.health.current = Math.min(ent.health.max, Math.max(1, evt.value ?? ent.health.max));
        }
        if (ent?.position && evt.targetX !== undefined && evt.targetY !== undefined) {
          ent.position.x = evt.targetX;
          ent.position.y = evt.targetY;
          ent.position.targetX = evt.targetX;
          ent.position.targetY = evt.targetY;
          ent.position.moving = false;
        }
        break;
      }

      case 'path_committed': {
        if (!ent || !ent.position) break;
        if (ent.health && ent.health.current <= 0) break;
        // If player was casting a stationary spell or gathering, moving interrupts it
        if (ent.spellbook && ent.spellbook.activeCast) {
          const castDef = SPELLS[ent.spellbook.activeCast.spellId];
          if (castDef && castDef.castDurationMs > 0) {
            ent.spellbook.activeCast = null;
          }
        }
        if (ent.activeGather) {
          ent.activeGather = null;
        }

        const elapsed = Math.max(0, now - (evt.startedAt || evt.timestamp));
        const duration = evt.durationMs || 500;
        const progress = Math.min(1, elapsed / duration);
        const startX = evt.startX ?? ent.position.x;
        const startY = evt.startY ?? ent.position.y;
        const targetX = evt.targetX ?? ent.position.targetX;
        const targetY = evt.targetY ?? ent.position.targetY;

        ent.position.x = startX + (targetX - startX) * progress;
        ent.position.y = startY + (targetY - startY) * progress;
        ent.position.targetX = targetX;
        ent.position.targetY = targetY;
        ent.position.moving = progress < 1;

        // Direction
        const dx = targetX - startX;
        const dy = targetY - startY;
        let dir: Direction = ent.position.dir;
        if (Math.abs(dx) > Math.abs(dy)) {
          dir = dx > 0 ? 'right' : 'left';
        } else if (Math.abs(dy) > 0.01) {
          dir = dy > 0 ? 'down' : 'up';
        }
        ent.position.dir = dir;
        break;
      }

      case 'gather_committed': {
        const gatherDuration = evt.durationMs || 1200;
        const startedAt = evt.startedAt || evt.timestamp;
        const finishTimestamp = startedAt + gatherDuration;
        const respawnCooldown = evt.cooldownMs || 6000;
        if (evt.nodeId) {
          resourceNodes.set(evt.nodeId, {
            lastHarvestTimestamp: startedAt,
            nextRespawnTimestamp: finishTimestamp + respawnCooldown,
          });
        }

        // Turn character to face the node
        if (ent && ent.position && evt.targetX !== undefined && evt.targetY !== undefined) {
          const dx = evt.targetX - ent.position.x;
          const dy = evt.targetY - ent.position.y;
          if (Math.abs(dx) > Math.abs(dy)) {
            ent.position.dir = dx > 0 ? 'right' : 'left';
          } else if (Math.abs(dy) > 0.01) {
            ent.position.dir = dy > 0 ? 'down' : 'up';
          }
          ent.position.moving = false;
        }

        if (now < finishTimestamp) {
          // Action is currently animating (Animate Later)!
          if (ent) {
            ent.activeGather = {
              nodeId: evt.nodeId || '',
              nodeType: (evt.nodeId || 'tree').split('_')[0] as NonNullable<Entity['activeGather']>['nodeType'],
              targetX: evt.targetX ?? 0,
              targetY: evt.targetY ?? 0,
              startedAt,
              durationMs: gatherDuration,
              yieldItemId: evt.itemId || '',
              yieldQuantity: evt.quantity || 1,
            };
          }
        } else {
          // Action has completed: node is depleted and inventory receives yield
          if (ent && ent.inventory && evt.itemId && evt.quantity) {
            const existing = ent.inventory.slots.find((s) => s.itemId === evt.itemId);
            if (existing) {
              existing.quantity += evt.quantity;
            } else {
              ent.inventory.slots.push({ itemId: evt.itemId, quantity: evt.quantity });
            }
          }
          if (ent) {
            ent.activeGather = null;
          }
        }
        break;
      }

      case 'craft_committed': {
        if (!ent || !ent.crafting) break;
        const recipe = evt.recipeId ? RECIPES[evt.recipeId] : undefined;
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
        if (now >= completedAt && evt.itemId && evt.quantity) {
          addInventoryItem(ent, evt.itemId, evt.quantity);
        }
        ent.crafting.activeJob = {
          recipeId: evt.recipeId || '',
          batchSize: evt.batchSize || 1,
          startedAt,
          durationPerUnitMs,
          completedUnits: Math.min(evt.batchSize || 1, Math.floor(Math.max(0, now - startedAt) / durationPerUnitMs)),
        };
        break;
      }

      case 'trade_committed': {
        const target = evt.value === undefined ? undefined : entities.get(evt.value);
        if (!ent?.inventory || !target?.inventory || !evt.itemId || !evt.quantity) break;
        const slot = ent.inventory.slots.find((item) => item.itemId === evt.itemId);
        if (!slot || slot.quantity < evt.quantity) break;
        slot.quantity -= evt.quantity;
        ent.inventory.slots = ent.inventory.slots.filter((item) => item.quantity > 0);
        addInventoryItem(target, evt.itemId, evt.quantity);
        break;
      }

      case 'item_used': {
        if (!ent?.inventory || !evt.itemId) break;
        const slot = ent.inventory.slots.find((item) => item.itemId === evt.itemId);
        if (!slot || slot.quantity < 1) break;
        slot.quantity--;
        ent.inventory.slots = ent.inventory.slots.filter((item) => item.quantity > 0);
        const effect = ITEMS[evt.itemId]?.effect;
        if (effect?.energy && ent.mana) {
          const at = evt.startedAt || evt.timestamp;
          ent.mana.current = Math.min(ent.mana.max, projectMana(ent.mana, at) + effect.energy);
          ent.mana.lastRegenTimestamp = at;
        }
        break;
      }
      case 'till_committed':
      case 'water_committed':
      case 'plant_committed':
      case 'harvest_committed': {
        const kind = FARM_EVENT_KINDS[evt.type];
        const startedAt = evt.startedAt || evt.timestamp;
        const durationMs = evt.durationMs || FARM_ACTIONS[kind].durationMs;
        const impactAt = startedAt + Math.min(durationMs, FARM_ACTIONS[kind].impactMs);
        const x = Math.round(evt.targetX ?? 0);
        const y = Math.round(evt.targetY ?? 0);
        const key = plotKey(x, y);
        let plot = plots.get(key);
        if (!plot) {
          plot = emptyPlot(x, y);
          plots.set(key, plot);
        }
        plot.busyUntil = Math.max(plot.busyUntil, startedAt + durationMs);
        if (ent) {
          spendMana(ent, evt.manaCost || 0, startedAt);
          if (kind === 'plant' && evt.itemId) removeInventoryItem(ent, evt.itemId, 1);
          if (ent.position) {
            const dx = x - ent.position.x;
            const dy = y - ent.position.y;
            if (Math.abs(dx) > Math.abs(dy)) ent.position.dir = dx > 0 ? 'right' : 'left';
            else if (Math.abs(dy) > 0.01) ent.position.dir = dy > 0 ? 'down' : 'up';
          }
          // the swing is visible to everyone while it lasts (Animate Later)
          ent.activeAction = now < startedAt + durationMs
            ? { kind, targetX: x, targetY: y, startedAt, durationMs, itemId: evt.itemId || undefined }
            : null;
        }
        if (now < impactAt) break;
        const day = dayIndex(impactAt);
        if (kind === 'till') {
          plot.tilled = true;
        } else if (kind === 'water') {
          if (!plot.wateredDays.includes(day)) plot.wateredDays.push(day);
          if (plot.wateredDays.length > 40) plot.wateredDays = plot.wateredDays.slice(-40);
        } else if (kind === 'plant') {
          const cropId = ITEMS[evt.itemId || '']?.cropId;
          if (cropId) {
            plot.tilled = true;
            plot.crop = { cropId, startDay: day, baseAge: 0 };
            plot.wateredDays = plot.wateredDays.filter((d) => d >= day);
          }
        } else if (kind === 'harvest' && plot.crop) {
          const def = CROPS[plot.crop.cropId];
          if (ent && evt.itemId) addInventoryItem(ent, evt.itemId, evt.quantity || 1);
          if (def && def.regrow > 0) {
            plot.crop = { cropId: plot.crop.cropId, startDay: day, baseAge: def.days - def.regrow };
            plot.wateredDays = plot.wateredDays.filter((d) => d >= day);
          } else {
            plot.crop = null;
          }
        }
        break;
      }
      case 'ship_committed': {
        if (!ent || !evt.itemId) break;
        const startedAt = evt.startedAt || evt.timestamp;
        removeInventoryItem(ent, evt.itemId, evt.quantity || 0);
        // the shipping bin pays out at the next dawn
        if (now >= nextDawn(startedAt) && evt.value) addInventoryItem(ent, 'gold', evt.value);
        break;
      }
      case 'buy_committed': {
        if (!ent || !evt.itemId) break;
        removeInventoryItem(ent, 'gold', evt.value || 0);
        addInventoryItem(ent, evt.itemId, evt.quantity || 1);
        break;
      }
    }
  }

  // Final pass for continuous projections at timestamp `now`
  for (const ent of entities.values()) {
    if (ent.mana) {
      ent.mana.current = projectMana(ent.mana, now);
      ent.mana.lastRegenTimestamp = now;
    }
    if (ent.spellbook && ent.spellbook.activeCast) {
      const cast = ent.spellbook.activeCast;
      if (now >= cast.startedAt + cast.castDurationMs) {
        // Cast animation finished
        ent.spellbook.activeCast = null;
      }
    }
    if (ent.crafting && ent.crafting.activeJob) {
      const prog = projectCraftingProgress(ent.crafting.activeJob, now);
      ent.crafting.activeJob.completedUnits = prog.completedUnits;
    }
    if (ent.activeGather && now >= ent.activeGather.startedAt + ent.activeGather.durationMs) {
      ent.activeGather = null;
    }
    if (ent.activeAction && now >= ent.activeAction.startedAt + ent.activeAction.durationMs) {
      ent.activeAction = null;
    }
  }

  return { entities, resourceNodes, plots, lastEventId };
}

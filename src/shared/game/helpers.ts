/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Small helpers rules share: inventory, facing, energy. Pure functions over entities.
 */

import type { Direction, Entity } from '../ecs/types.ts';

/** Deep copy of plain data (entities, worlds). */
export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** The direction from (fromX, fromY) toward (toX, toY); keeps `current` when they coincide. */
export function directionToward(fromX: number, fromY: number, toX: number, toY: number, current: Direction): Direction {
  const dx = toX - fromX;
  const dy = toY - fromY;
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  if (Math.abs(dy) > 0.01) return dy > 0 ? 'down' : 'up';
  return current;
}

/** Turn an entity to face a tile. */
export function faceToward(entity: Entity, x: number, y: number): void {
  if (entity.position) entity.position.dir = directionToward(entity.position.x, entity.position.y, x, y, entity.position.dir);
}

export function countItem(entity: Entity, itemId: string): number {
  return entity.inventory?.slots.find((slot) => slot.itemId === itemId)?.quantity ?? 0;
}

/** Room for one more of `itemId`: it already has a slot, or a slot is free. */
export function hasRoomFor(entity: Entity, itemId: string): boolean {
  const inv = entity.inventory;
  return !!inv && (inv.slots.some((slot) => slot.itemId === itemId) || inv.slots.length < inv.maxSlots);
}

export function addInventoryItem(entity: Entity, itemId: string, quantity: number): void {
  if (!entity.inventory || quantity <= 0) return;
  const slot = entity.inventory.slots.find((item) => item.itemId === itemId);
  if (slot) {
    slot.quantity += quantity;
  } else if (entity.inventory.slots.length < entity.inventory.maxSlots) {
    entity.inventory.slots.push({ itemId, quantity });
  }
}

export function removeInventoryItem(entity: Entity, itemId: string, quantity: number): void {
  if (!entity.inventory || quantity <= 0) return;
  const slot = entity.inventory.slots.find((item) => item.itemId === itemId);
  if (!slot) return;
  slot.quantity -= quantity;
  entity.inventory.slots = entity.inventory.slots.filter((item) => item.quantity > 0);
}

/**
 * Projected energy (the mana component) at `now`, from timestamps alone: no timers.
 */
export function projectMana(
  mana: { current: number; max: number; regenRatePerSec: number; lastRegenTimestamp: number },
  now: number,
): number {
  if (now <= mana.lastRegenTimestamp) return mana.current;
  const elapsedSeconds = (now - mana.lastRegenTimestamp) / 1000;
  const regenerated = elapsedSeconds * mana.regenRatePerSec;
  return Math.min(mana.max, Math.round((mana.current + regenerated) * 10) / 10);
}

/** Spend energy at `at`, projecting regeneration up to that moment first. */
export function spendMana(entity: Entity, amount: number, at: number): void {
  if (!entity.mana || amount <= 0) return;
  const current = projectMana(entity.mana, at);
  entity.mana.current = Math.max(0, current - amount);
  entity.mana.lastRegenTimestamp = at;
}

/** Remaining cooldown at `now` (0 when ready), from the last use timestamp. */
export function projectRemainingCooldown(lastCastTimestamp: number | undefined, cooldownMs: number, now: number): number {
  if (!lastCastTimestamp) return 0;
  const remaining = lastCastTimestamp + cooldownMs - now;
  return Math.max(0, remaining);
}

/** Units of a crafting batch completed at `now`. */
export function projectCraftingProgress(
  job: { batchSize: number; startedAt: number; durationPerUnitMs: number } | null,
  now: number,
): { completedUnits: number; isComplete: boolean; progressRatio: number } {
  if (!job) return { completedUnits: 0, isComplete: true, progressRatio: 0 };
  const elapsed = Math.max(0, now - job.startedAt);
  const totalDuration = job.batchSize * job.durationPerUnitMs;
  const completedUnits = Math.min(job.batchSize, Math.floor(elapsed / job.durationPerUnitMs));
  const isComplete = elapsed >= totalDuration;
  const progressRatio = Math.min(1, elapsed / totalDuration);
  return { completedUnits, isComplete, progressRatio };
}

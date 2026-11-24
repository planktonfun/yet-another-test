/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sunpatch Acres: the farm field. Till / water / plant / harvest are timed actions on a tile:
 * the realm commits `<kind>_committed` with startedAt + durationMs, every client animates the
 * farmer's swing from it (activeAction) and changes the soil at impact (startedAt + impactMs).
 * The field itself is world state: `world.plots`.
 */

import type { ClientCommand, ServerEvent } from '../../../shared/protocol/schema.ts';
import type { Entity } from '../../../shared/ecs/types.ts';
import type { CommandContext, CommandRule, EventRule, GameModule } from '../../../shared/game/types.ts';
import { addInventoryItem, countItem, faceToward, hasRoomFor, removeInventoryItem, spendMana } from '../../../shared/game/helpers.ts';
import { isTillable, RESOURCE_GATHER_RANGE, type FarmMap } from '../../../shared/domain/map.ts';
import { ITEMS } from '../../../shared/domain/items.ts';
import { CROPS } from '../../../shared/domain/crops.ts';
import {
  FARM_ACTIONS,
  FARM_ACTION_KINDS,
  cropAge,
  dayIndex,
  emptyPlot,
  plotKey,
  weatherOf,
  type FarmActionKind,
  type PlotState,
} from '../../../shared/domain/farming.ts';

/** The farm's world state: farmland keyed by plotKey(x, y). */
export interface FarmWorld {
  plots: Map<number, PlotState>;
}

type FarmContext = CommandContext<FarmWorld, FarmMap>;

/** Farmers act from where they stand, or where their committed step ends. */
export function standingTile(entity: Entity): { x: number; y: number } | null {
  if (!entity.position) return null;
  return { x: entity.position.targetX ?? entity.position.x, y: entity.position.targetY ?? entity.position.y };
}

/**
 * Validate a farm action against the projected farm, then commit its timed event.
 */
function commitFarmAction(kind: FarmActionKind, cmd: ClientCommand, ctx: FarmContext) {
  const { entity, now } = ctx;
  const x = Math.round(cmd.targetX ?? NaN);
  const y = Math.round(cmd.targetY ?? NaN);
  const at = standingTile(entity);
  if (!at || !Number.isFinite(x) || !Number.isFinite(y)) return { success: false, reason: 'No tile to work' };
  if (Math.hypot(x - at.x, y - at.y) > RESOURCE_GATHER_RANGE) return { success: false, reason: 'Too far away (stand next to the tile)' };
  if (entity.activeAction || entity.activeGather) return { success: false, reason: 'Still busy with the last action' };
  const def = FARM_ACTIONS[kind];
  if ((entity.mana?.current ?? 0) < def.energy) return { success: false, reason: 'Too tired… eat something to restore energy' };
  const plot = ctx.state.world.plots.get(plotKey(x, y));
  if (plot && now < plot.busyUntil) return { success: false, reason: 'Another farmer is working that soil' };
  let itemId: string | undefined;
  let quantity: number | undefined;
  switch (kind) {
    case 'till':
      if (!isTillable(x, y, ctx.map)) return { success: false, reason: 'That ground cannot be tilled' };
      if (plot?.tilled) return { success: false, reason: 'Already tilled' };
      break;
    case 'water': {
      if (!plot?.tilled) return { success: false, reason: 'Till the soil first' };
      const today = dayIndex(now);
      if (weatherOf(today) === 'rain') return { success: false, reason: 'The rain is watering the farm today' };
      if (plot.wateredDays.includes(today)) return { success: false, reason: 'Already watered today' };
      break;
    }
    case 'plant': {
      itemId = cmd.itemId || '';
      const cropId = ITEMS[itemId]?.cropId;
      if (!cropId || countItem(entity, itemId) < 1) return { success: false, reason: 'No seeds of that kind' };
      if (!plot?.tilled) return { success: false, reason: 'Till the soil first' };
      if (plot.crop) return { success: false, reason: 'Something is already growing there' };
      break;
    }
    case 'harvest': {
      if (!plot?.crop) return { success: false, reason: 'Nothing to harvest' };
      const crop = CROPS[plot.crop.cropId];
      if (!crop || cropAge(plot, now) < crop.days) return { success: false, reason: 'Not ripe yet' };
      if (!hasRoomFor(entity, crop.id)) return { success: false, reason: 'Your backpack is full' };
      itemId = crop.id;
      quantity = crop.regrow > 0 && Math.random() < 0.25 ? 2 : 1;
      break;
    }
  }
  const event = ctx.append({
    type: `${kind}_committed`,
    entityId: cmd.entityId,
    targetX: x,
    targetY: y,
    startedAt: now,
    durationMs: def.durationMs,
    manaCost: def.energy,
    itemId,
    quantity,
  });
  return { success: true, event };
}

/** Fold a committed farm action into the field and the farmer. */
function projectFarmAction(kind: FarmActionKind, evt: ServerEvent, ent: Entity | undefined, world: FarmWorld, now: number) {
  const startedAt = evt.startedAt || evt.timestamp;
  const durationMs = evt.durationMs || FARM_ACTIONS[kind].durationMs;
  const impactAt = startedAt + Math.min(durationMs, FARM_ACTIONS[kind].impactMs);
  const x = Math.round(evt.targetX ?? 0);
  const y = Math.round(evt.targetY ?? 0);
  const key = plotKey(x, y);
  let plot = world.plots.get(key);
  if (!plot) {
    plot = emptyPlot(x, y);
    world.plots.set(key, plot);
  }
  plot.busyUntil = Math.max(plot.busyUntil, startedAt + durationMs);
  if (ent) {
    spendMana(ent, evt.manaCost || 0, startedAt);
    if (kind === 'plant' && evt.itemId) removeInventoryItem(ent, evt.itemId, 1);
    faceToward(ent, x, y);
    // the swing is visible to everyone while it lasts (Animate Later)
    ent.activeAction = now < startedAt + durationMs
      ? { kind, targetX: x, targetY: y, startedAt, durationMs, itemId: evt.itemId || undefined }
      : null;
  }
  if (now < impactAt) return;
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
}

export function farming(): GameModule<FarmWorld, FarmMap> {
  const commands: Record<string, CommandRule<FarmWorld, FarmMap>> = {};
  const events: Record<string, EventRule<FarmWorld, FarmMap>> = {};

  for (const kind of FARM_ACTION_KINDS) {
    commands[kind] = {
      confirmedBy: `${kind}_committed`,
      emits: [`${kind}_committed`],
      commit: (cmd, ctx) => commitFarmAction(kind, cmd, ctx),
      // the swing starts at once on our screen; the soil changes when the realm commits it
      predict(cmd, ctx) {
        const ent = ctx.entity;
        if (!ent.position || cmd.targetX === undefined || cmd.targetY === undefined) return;
        faceToward(ent, cmd.targetX, cmd.targetY);
        ent.activeAction = {
          kind,
          targetX: cmd.targetX,
          targetY: cmd.targetY,
          startedAt: Date.now(),
          durationMs: FARM_ACTIONS[kind].durationMs,
          itemId: cmd.itemId,
        };
        if (ctx.emitFx) {
          ctx.fx({ type: kind, entityId: cmd.entityId, x: ent.position.x, y: ent.position.y, targetX: cmd.targetX, targetY: cmd.targetY, dir: ent.position.dir });
        }
      },
    };
    events[`${kind}_committed`] = {
      project: (evt, ctx) => projectFarmAction(kind, evt, ctx.entity, ctx.world, ctx.now),
      // every client starts the farmer's swing as soon as the event arrives
      apply(evt, ctx) {
        const entity = ctx.entity;
        if (!entity?.position || evt.targetX === undefined || evt.targetY === undefined) return;
        faceToward(entity, evt.targetX, evt.targetY);
        const startedAt = evt.startedAt || evt.timestamp;
        const durationMs = evt.durationMs || FARM_ACTIONS[kind].durationMs;
        // the local farmer's swing already started optimistically
        if (!ctx.isLocalPlayer || !entity.activeAction) {
          entity.activeAction = { kind, targetX: evt.targetX, targetY: evt.targetY, startedAt, durationMs, itemId: evt.itemId || undefined };
        }
      },
    };
  }

  return { name: 'farming', commands, events };
}

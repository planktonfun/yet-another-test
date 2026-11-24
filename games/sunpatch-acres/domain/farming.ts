/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Farming rules for the shared realm, all pure functions of timestamps (no
 * timers), in the spirit of the projector:
 *
 *  - The realm clock: every client derives the same day, time of day, season
 *    and weather from Date.now(). A day starts at 6:00 AM; crops grow at dawn.
 *  - Farm actions (till / water / plant / harvest) are committed as timed
 *    events: the farmer's swing lasts `durationMs` and the soil changes at
 *    `impactMs`, so every client sees the swing land when the soil changes.
 *  - A crop gains a day of growth for every day its soil was watered (or it
 *    rained) since it was planted.
 */

import { CROPS, CROP_IDS, type Season } from './crops.ts';
import { ITEMS } from './items.ts';
import { MAP_WIDTH } from './map.ts';

/** Origin of the realm calendar. */
export const REALM_EPOCH = Date.UTC(2026, 0, 1);
/** One in-game day (24 hours) in real milliseconds. */
export const DAY_LENGTH_MS = 8 * 60_000;
export const SEASON_DAYS = 7;
export const RAIN_CHANCE = 0.2;
export const SHOP_OPEN_MINUTES = 6 * 60;
export const SHOP_CLOSE_MINUTES = 22 * 60;
export const SEASON_NAMES = ['Spring', 'Summer', 'Fall', 'Winter'] as const;

export const dayIndex = (t: number): number => Math.floor((t - REALM_EPOCH) / DAY_LENGTH_MS);

/** Minutes since midnight (0–1439); each realm day begins at 6:00 AM. */
export function minutesOfDay(t: number): number {
  const into = ((t - REALM_EPOCH) % DAY_LENGTH_MS + DAY_LENGTH_MS) % DAY_LENGTH_MS;
  return (360 + (into / DAY_LENGTH_MS) * 1440) % 1440;
}

/** Timestamp of the next 6:00 AM. */
export const nextDawn = (t: number): number => REALM_EPOCH + (dayIndex(t) + 1) * DAY_LENGTH_MS;

export const seasonOf = (day: number): Season => ((((Math.floor(day / SEASON_DAYS)) % 4) + 4) % 4) as Season;
export const dayOfSeason = (day: number): number => (((day % SEASON_DAYS) + SEASON_DAYS) % SEASON_DAYS) + 1;
export const yearOf = (day: number): number => Math.floor(day / (SEASON_DAYS * 4)) + 1;

function hashDay(day: number): number {
  let h = Math.imul(day | 0, 2654435761) ^ 0x5bd1e995;
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

export type Weather = 'sun' | 'rain' | 'snow';
export function weatherOf(day: number): Weather {
  if (hashDay(day) >= RAIN_CHANCE) return 'sun';
  return seasonOf(day) === 3 ? 'snow' : 'rain';
}

export const isShopOpen = (t: number): boolean => {
  const m = minutesOfDay(t);
  return m >= SHOP_OPEN_MINUTES && m < SHOP_CLOSE_MINUTES;
};

// ---------- farm actions ----------
export type FarmActionKind = 'till' | 'water' | 'plant' | 'harvest';
export const FARM_ACTION_KINDS: FarmActionKind[] = ['till', 'water', 'plant', 'harvest'];

export const FARM_ACTIONS: Record<FarmActionKind, { durationMs: number; impactMs: number; energy: number }> = {
  till: { durationMs: 420, impactMs: 220, energy: 2 },
  water: { durationMs: 520, impactMs: 260, energy: 1 },
  plant: { durationMs: 280, impactMs: 120, energy: 0 },
  harvest: { durationMs: 340, impactMs: 140, energy: 0 },
};

// ---------- plots (farmland, projected from events) ----------
export interface PlotCrop {
  cropId: string;
  /** Day the current growth started (planting, or the last harvest of a regrowing crop). */
  startDay: number;
  /** Growth days already banked at startDay (0, or days - regrow after a harvest). */
  baseAge: number;
}

export interface PlotState {
  x: number;
  y: number;
  tilled: boolean;
  /** Days on which this soil was watered (recent ones only). */
  wateredDays: number[];
  crop: PlotCrop | null;
  /** A farmer's action on this tile is in progress until this timestamp. */
  busyUntil: number;
}

export const plotKey = (x: number, y: number): number => y * MAP_WIDTH + x;

export function emptyPlot(x: number, y: number): PlotState {
  return { x, y, tilled: false, wateredDays: [], crop: null, busyUntil: 0 };
}

export function isWatered(plot: PlotState, day: number): boolean {
  return plot.wateredDays.includes(day) || weatherOf(day) === 'rain';
}

/** Watered growth days at time `now` (capped at the crop's maturity). */
export function cropAge(plot: PlotState, now: number): number {
  if (!plot.crop) return 0;
  const def = CROPS[plot.crop.cropId];
  if (!def) return 0;
  const today = dayIndex(now);
  let age = plot.crop.baseAge;
  // a crop needs at most `days` watered days; look no further back than that would take
  const until = Math.min(today, plot.crop.startDay + 4 * def.days + 28);
  for (let d = plot.crop.startDay; d < until && age < def.days; d++) {
    if (isWatered(plot, d)) age++;
  }
  return Math.min(def.days, age);
}

export function isRipe(plot: PlotState, now: number): boolean {
  return !!plot.crop && cropAge(plot, now) >= (CROPS[plot.crop.cropId]?.days ?? Infinity);
}

// ---------- market ----------
export const seedItemId = (cropId: string) => `${cropId}_seed`;

/** Seeds Juniper sells on a given day (the season's crops). */
export function seedsForSale(day: number): string[] {
  const season = seasonOf(day);
  return CROP_IDS.filter((id) => CROPS[id].season === season).map(seedItemId);
}

export function seedPrice(itemId: string): number {
  const cropId = ITEMS[itemId]?.cropId;
  return cropId ? CROPS[cropId].seedPrice : 0;
}

/** Gold paid at the next dawn for shipping `quantity` of an item. */
export function shippingValue(itemId: string, quantity: number): number {
  return Math.max(0, (ITEMS[itemId]?.value ?? 0) * quantity);
}

export const isShippable = (itemId: string): boolean => (ITEMS[itemId]?.value ?? 0) > 0;

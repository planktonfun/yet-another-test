/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Crops: what Juniper sells each season, how many watered days they need,
 * whether they regrow after harvest, and how they look.
 */

export type Season = 0 | 1 | 2 | 3; // spring, summer, fall, winter

export interface CropLook {
  kind: 'bulb' | 'root' | 'berry' | 'vine' | 'stalk' | 'melon' | 'pumpkin' | 'hang' | 'flower' | 'leafy' | 'leek';
  color: string;
  top: string;
  leaf: string;
}

export interface CropDefinition {
  id: string;
  name: string;
  season: Season;
  /** Seed packet price at the stall. */
  seedPrice: number;
  /** Shipping price per crop. */
  sellPrice: number;
  /** Watered days from seed to ripe. */
  days: number;
  /** Watered days until a harvested plant fruits again (0 = single harvest). */
  regrow: number;
  /** Energy restored by eating one. */
  energy: number;
  glyph: string;
  look: CropLook;
}

export const CROPS: Record<string, CropDefinition> = {
  turnip: { id: 'turnip', name: 'Turnip', season: 0, seedPrice: 20, sellPrice: 45, days: 3, regrow: 0, energy: 12, glyph: '🥔', look: { kind: 'bulb', color: '#f4eef6', top: '#b56fc2', leaf: '#5aa846' } },
  carrot: { id: 'carrot', name: 'Carrot', season: 0, seedPrice: 30, sellPrice: 70, days: 4, regrow: 0, energy: 15, glyph: '🥕', look: { kind: 'root', color: '#f28a2e', top: '#f28a2e', leaf: '#4f9e3a' } },
  strawberry: { id: 'strawberry', name: 'Strawberry', season: 0, seedPrice: 80, sellPrice: 60, days: 6, regrow: 2, energy: 10, glyph: '🍓', look: { kind: 'berry', color: '#e63946', top: '#e63946', leaf: '#3f8f3a' } },
  tomato: { id: 'tomato', name: 'Tomato', season: 1, seedPrice: 50, sellPrice: 55, days: 5, regrow: 2, energy: 12, glyph: '🍅', look: { kind: 'vine', color: '#e5383b', top: '#e5383b', leaf: '#3d8b37' } },
  corn: { id: 'corn', name: 'Corn', season: 1, seedPrice: 60, sellPrice: 70, days: 6, regrow: 3, energy: 15, glyph: '🌽', look: { kind: 'stalk', color: '#f6d55c', top: '#f6d55c', leaf: '#7fb53d' } },
  melon: { id: 'melon', name: 'Melon', season: 1, seedPrice: 100, sellPrice: 280, days: 7, regrow: 0, energy: 40, glyph: '🍈', look: { kind: 'melon', color: '#79c04f', top: '#3e7f2b', leaf: '#4a9a3a' } },
  pumpkin: { id: 'pumpkin', name: 'Pumpkin', season: 2, seedPrice: 120, sellPrice: 360, days: 8, regrow: 0, energy: 45, glyph: '🎃', look: { kind: 'pumpkin', color: '#f08a24', top: '#5a8a2b', leaf: '#4b8f33' } },
  eggplant: { id: 'eggplant', name: 'Eggplant', season: 2, seedPrice: 40, sellPrice: 60, days: 4, regrow: 2, energy: 12, glyph: '🍆', look: { kind: 'hang', color: '#6a2f93', top: '#4e7f2e', leaf: '#3e7d36' } },
  sunflower: { id: 'sunflower', name: 'Sunflower', season: 2, seedPrice: 60, sellPrice: 150, days: 5, regrow: 0, energy: 15, glyph: '🌻', look: { kind: 'flower', color: '#ffd23f', top: '#6b3e1e', leaf: '#4c9a3a' } },
  kale: { id: 'kale', name: 'Kale', season: 3, seedPrice: 40, sellPrice: 95, days: 4, regrow: 0, energy: 20, glyph: '🥬', look: { kind: 'leafy', color: '#3f8a73', top: '#2f6b57', leaf: '#3f8a73' } },
  leek: { id: 'leek', name: 'Leek', season: 3, seedPrice: 50, sellPrice: 120, days: 5, regrow: 0, energy: 20, glyph: '🧅', look: { kind: 'leek', color: '#eef5e1', top: '#4f9a4a', leaf: '#4f9a4a' } },
  radish: { id: 'radish', name: 'Snow Radish', season: 3, seedPrice: 30, sellPrice: 70, days: 3, regrow: 0, energy: 14, glyph: '🫜', look: { kind: 'bulb', color: '#f7f3f0', top: '#e86a92', leaf: '#5aa846' } },
};

export const CROP_IDS = Object.keys(CROPS);

/** Growth stage for drawing: 0 seed, 1 sprout, 2 growing, 3 ripe. */
export function cropStage(cropId: string, age: number): 0 | 1 | 2 | 3 {
  const d = CROPS[cropId]?.days ?? 1;
  if (age >= d) return 3;
  const f = age / d;
  return f >= 0.6 ? 2 : f >= 0.25 ? 1 : 0;
}

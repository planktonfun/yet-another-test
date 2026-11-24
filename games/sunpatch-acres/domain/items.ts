/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Every item a farmer can carry. Seeds and crops are generated from CROPS;
 * `effect.energy` makes an item edible (use_item restores that much energy).
 */

import { CROPS } from './crops.ts';

export interface ItemDefinition {
  id: string;
  name: string;
  category: 'currency' | 'seed' | 'crop' | 'resource' | 'artisan';
  description: string;
  iconBg: string;
  rarity: 'common' | 'uncommon' | 'rare' | 'epic';
  value: number; // gold value when shipped (0 = cannot be shipped)
  pixelGlyph: string;
  /** Consumable effect for use_item. */
  effect?: { energy?: number };
  /** For seeds: the crop they grow. */
  cropId?: string;
}

export const ITEMS: Record<string, ItemDefinition> = {
  gold: {
    id: 'gold',
    name: 'Gold',
    category: 'currency',
    description: 'Coins earned by shipping produce. Spend them at Juniper\'s stall.',
    iconBg: '#f6c443',
    rarity: 'common',
    value: 0,
    pixelGlyph: '🪙',
  },
  wood: {
    id: 'wood',
    name: 'Wood',
    category: 'resource',
    description: 'Chopped from trees and fallen branches.',
    iconBg: '#8d6e63',
    rarity: 'common',
    value: 3,
    pixelGlyph: '🪵',
  },
  stone: {
    id: 'stone',
    name: 'Stone',
    category: 'resource',
    description: 'Broken from rocks and boulders.',
    iconBg: '#90a4ae',
    rarity: 'common',
    value: 3,
    pixelGlyph: '🪨',
  },
  fiber: {
    id: 'fiber',
    name: 'Fiber',
    category: 'resource',
    description: 'Pulled from weeds. Good for twine.',
    iconBg: '#7cb342',
    rarity: 'common',
    value: 1,
    pixelGlyph: '🌿',
  },
  garden_salad: {
    id: 'garden_salad',
    name: 'Garden Salad',
    category: 'artisan',
    description: 'Crisp and filling. Restores a lot of energy.',
    iconBg: '#9ccc65',
    rarity: 'uncommon',
    value: 140,
    pixelGlyph: '🥗',
    effect: { energy: 45 },
  },
  strawberry_jam: {
    id: 'strawberry_jam',
    name: 'Strawberry Jam',
    category: 'artisan',
    description: 'Sweet preserves that ship for a fine price.',
    iconBg: '#e57373',
    rarity: 'uncommon',
    value: 230,
    pixelGlyph: '🍯',
    effect: { energy: 20 },
  },
  corn_chowder: {
    id: 'corn_chowder',
    name: 'Corn Chowder',
    category: 'artisan',
    description: 'A hearty summer bowl.',
    iconBg: '#ffd54f',
    rarity: 'uncommon',
    value: 220,
    pixelGlyph: '🍲',
    effect: { energy: 60 },
  },
  pumpkin_pie: {
    id: 'pumpkin_pie',
    name: 'Pumpkin Pie',
    category: 'artisan',
    description: 'The pride of the autumn market.',
    iconBg: '#ffb74d',
    rarity: 'rare',
    value: 520,
    pixelGlyph: '🥧',
    effect: { energy: 70 },
  },
  winter_stew: {
    id: 'winter_stew',
    name: 'Winter Stew',
    category: 'artisan',
    description: 'Kale and leek, simmered slowly.',
    iconBg: '#80cbc4',
    rarity: 'uncommon',
    value: 300,
    pixelGlyph: '🥘',
    effect: { energy: 65 },
  },
  twine: {
    id: 'twine',
    name: 'Twine',
    category: 'resource',
    description: 'Fiber twisted into twine — the market pays a little for it.',
    iconBg: '#aed581',
    rarity: 'common',
    value: 8,
    pixelGlyph: '🧶',
  },
};

for (const crop of Object.values(CROPS)) {
  ITEMS[crop.id] = {
    id: crop.id,
    name: crop.name,
    category: 'crop',
    description: `Fresh ${crop.name.toLowerCase()}. Ship it, cook it, or eat it for energy.`,
    iconBg: crop.look.color,
    rarity: crop.sellPrice >= 200 ? 'rare' : crop.sellPrice >= 90 ? 'uncommon' : 'common',
    value: crop.sellPrice,
    pixelGlyph: crop.glyph,
    effect: { energy: crop.energy },
  };
  ITEMS[`${crop.id}_seed`] = {
    id: `${crop.id}_seed`,
    name: `${crop.name} Seeds`,
    category: 'seed',
    description: `Plant on tilled soil and water daily. Ripe after ${crop.days} watered days${crop.regrow ? `, then regrows every ${crop.regrow}` : ''}.`,
    iconBg: '#c9a66b',
    rarity: 'common',
    value: Math.floor(crop.seedPrice / 2),
    pixelGlyph: '🌱',
    cropId: crop.id,
  };
}

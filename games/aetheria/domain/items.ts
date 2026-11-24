/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ItemDefinition {
  id: string;
  name: string;
  category: 'resource' | 'material' | 'equipment' | 'consumable';
  description: string;
  iconBg: string;
  rarity: 'common' | 'uncommon' | 'rare' | 'epic';
  value: number; // gold value
  pixelGlyph: string;
}

export const ITEMS: Record<string, ItemDefinition> = {
  iron_ore: {
    id: 'iron_ore',
    name: 'Iron Ore',
    category: 'resource',
    description: 'Raw hematite mined from mountain crags, vital for blacksmithing.',
    iconBg: '#78909c',
    rarity: 'common',
    value: 4,
    pixelGlyph: '⛏',
  },
  oak_wood: {
    id: 'oak_wood',
    name: 'Ancient Oak',
    category: 'resource',
    description: 'Dense timber harvested from the whispering grove.',
    iconBg: '#8d6e63',
    rarity: 'common',
    value: 3,
    pixelGlyph: '🪓',
  },
  moonstone: {
    id: 'moonstone',
    name: 'Moonstone Shard',
    category: 'resource',
    description: 'Phosphorescent crystal pulsating with raw planar aether.',
    iconBg: '#29b6f6',
    rarity: 'uncommon',
    value: 12,
    pixelGlyph: '💎',
  },
  iron_ingot: {
    id: 'iron_ingot',
    name: 'Iron Ingot',
    category: 'material',
    description: 'Refined iron bar forged in high heat, ready for shaping.',
    iconBg: '#b0bec5',
    rarity: 'common',
    value: 10,
    pixelGlyph: '🧱',
  },
  steel_sword: {
    id: 'steel_sword',
    name: 'Runed Broadsword',
    category: 'equipment',
    description: 'Keen steel blade engraved with defensive protective ward glyphs.',
    iconBg: '#eceff1',
    rarity: 'uncommon',
    value: 45,
    pixelGlyph: '⚔',
  },
  health_elixir: {
    id: 'health_elixir',
    name: 'Health Elixir',
    category: 'consumable',
    description: 'Flask of crimson vitae that restores 50 health on consumption.',
    iconBg: '#e53935',
    rarity: 'common',
    value: 15,
    pixelGlyph: '🧪',
  },
  mana_potion: {
    id: 'mana_potion',
    name: 'Mana Draught',
    category: 'consumable',
    description: 'Cerulean potion that restores 50 mana instantaneously.',
    iconBg: '#1e88e5',
    rarity: 'common',
    value: 18,
    pixelGlyph: '🍶',
  },
  aether_blade: {
    id: 'aether_blade',
    name: 'Aetherial Greatsword',
    category: 'equipment',
    description: 'Legendary weapon forged from iron and pristine moonstone.',
    iconBg: '#ab47bc',
    rarity: 'rare',
    value: 120,
    pixelGlyph: '🗡',
  },
};

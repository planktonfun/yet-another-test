/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface CraftingIngredient {
  itemId: string;
  quantity: number;
}

export interface CraftingRecipe {
  id: string;
  name: string;
  outputItemId: string;
  outputQuantity: number;
  durationPerUnitMs: number;
  ingredients: CraftingIngredient[];
  requiredWorkstation: 'forge' | 'alchemy' | 'workbench';
  description: string;
}

export const RECIPES: Record<string, CraftingRecipe> = {
  iron_ingot: {
    id: 'iron_ingot',
    name: 'Smelt Iron Ingot',
    outputItemId: 'iron_ingot',
    outputQuantity: 1,
    durationPerUnitMs: 1500,
    ingredients: [{ itemId: 'iron_ore', quantity: 2 }],
    requiredWorkstation: 'forge',
    description: 'Smelt 2 raw iron ores into 1 pure iron ingot at the grand forge.',
  },
  steel_sword: {
    id: 'steel_sword',
    name: 'Forge Runed Broadsword',
    outputItemId: 'steel_sword',
    outputQuantity: 1,
    durationPerUnitMs: 3000,
    ingredients: [
      { itemId: 'iron_ingot', quantity: 3 },
      { itemId: 'oak_wood', quantity: 1 },
    ],
    requiredWorkstation: 'forge',
    description: 'Forge a sturdy combat broadsword from 3 iron ingots and seasoned oak.',
  },
  health_elixir: {
    id: 'health_elixir',
    name: 'Brew Health Elixir',
    outputItemId: 'health_elixir',
    outputQuantity: 1,
    durationPerUnitMs: 1200,
    ingredients: [
      { itemId: 'oak_wood', quantity: 1 },
      { itemId: 'moonstone', quantity: 1 },
    ],
    requiredWorkstation: 'alchemy',
    description: 'Distill ancient oak sap and moonstone into restorative health draught.',
  },
  mana_potion: {
    id: 'mana_potion',
    name: 'Synthesize Mana Draught',
    outputItemId: 'mana_potion',
    outputQuantity: 1,
    durationPerUnitMs: 1200,
    ingredients: [{ itemId: 'moonstone', quantity: 2 }],
    requiredWorkstation: 'alchemy',
    description: 'Condense dual moonstone crystals into concentrated celestial mana.',
  },
  aether_blade: {
    id: 'aether_blade',
    name: 'Infuse Aetherial Greatsword',
    outputItemId: 'aether_blade',
    outputQuantity: 1,
    durationPerUnitMs: 5000,
    ingredients: [
      { itemId: 'steel_sword', quantity: 1 },
      { itemId: 'moonstone', quantity: 3 },
    ],
    requiredWorkstation: 'forge',
    description: 'Infuse a steel broadsword with three moonstone shards to forge the legendary Aetherial Blade.',
  },
};

export const RECIPE_LIST = Object.values(RECIPES);

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Kitchen and workbench recipes, crafted at the farm's workbench.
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
  requiredWorkstation: 'workbench';
  description: string;
}

export const RECIPES: Record<string, CraftingRecipe> = {
  twine: {
    id: 'twine',
    name: 'Twist Twine',
    outputItemId: 'twine',
    outputQuantity: 1,
    durationPerUnitMs: 1200,
    ingredients: [{ itemId: 'fiber', quantity: 3 }],
    requiredWorkstation: 'workbench',
    description: 'Twist 3 fiber into a length of twine.',
  },
  garden_salad: {
    id: 'garden_salad',
    name: 'Toss Garden Salad',
    outputItemId: 'garden_salad',
    outputQuantity: 1,
    durationPerUnitMs: 2000,
    ingredients: [
      { itemId: 'turnip', quantity: 1 },
      { itemId: 'carrot', quantity: 1 },
    ],
    requiredWorkstation: 'workbench',
    description: 'A turnip and a carrot, chopped together.',
  },
  strawberry_jam: {
    id: 'strawberry_jam',
    name: 'Cook Strawberry Jam',
    outputItemId: 'strawberry_jam',
    outputQuantity: 1,
    durationPerUnitMs: 3000,
    ingredients: [{ itemId: 'strawberry', quantity: 3 }],
    requiredWorkstation: 'workbench',
    description: 'Three strawberries, slowly cooked down.',
  },
  corn_chowder: {
    id: 'corn_chowder',
    name: 'Simmer Corn Chowder',
    outputItemId: 'corn_chowder',
    outputQuantity: 1,
    durationPerUnitMs: 3000,
    ingredients: [
      { itemId: 'corn', quantity: 2 },
      { itemId: 'tomato', quantity: 1 },
    ],
    requiredWorkstation: 'workbench',
    description: 'Two ears of corn and a tomato.',
  },
  pumpkin_pie: {
    id: 'pumpkin_pie',
    name: 'Bake Pumpkin Pie',
    outputItemId: 'pumpkin_pie',
    outputQuantity: 1,
    durationPerUnitMs: 4000,
    ingredients: [{ itemId: 'pumpkin', quantity: 1 }, { itemId: 'wood', quantity: 2 }],
    requiredWorkstation: 'workbench',
    description: 'A pumpkin baked over a wood fire.',
  },
  winter_stew: {
    id: 'winter_stew',
    name: 'Stew Winter Greens',
    outputItemId: 'winter_stew',
    outputQuantity: 1,
    durationPerUnitMs: 3000,
    ingredients: [
      { itemId: 'kale', quantity: 1 },
      { itemId: 'leek', quantity: 1 },
    ],
    requiredWorkstation: 'workbench',
    description: 'Kale and leek for a cold night.',
  },
};

export const RECIPE_LIST = Object.values(RECIPES);

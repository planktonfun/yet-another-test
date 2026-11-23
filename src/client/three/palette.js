// ============================================================
// palette.js — what the three.js client needs to draw the farm:
// season palettes, the toolbar and how each resource node looks.
// Gameplay data (crops, items, recipes, the map) lives in
// src/shared/domain and is shared with the engine.
// ============================================================
export { MAP_WIDTH as MAP_W, MAP_HEIGHT as MAP_H } from '../../shared/domain/map.ts';
export { CROPS, CROP_IDS } from '../../shared/domain/crops.ts';
export { ITEMS } from '../../shared/domain/items.ts';
export { RECIPES, RECIPE_LIST } from '../../shared/domain/recipes.ts';

export const SEASONS = [
  { id: 'spring', name: 'Spring', grass: '#7cc35b', grassDark: '#68ad4a', tuft: '#5d9f3f', leaf: '#6cbf4a', leaf2: '#8fd16a', blossom: '#f7b6cf' },
  { id: 'summer', name: 'Summer', grass: '#5fb548', grassDark: '#4f9f3c', tuft: '#3f8f33', leaf: '#3f9a3a', leaf2: '#5bb348', blossom: '#ffe08a' },
  { id: 'fall',   name: 'Fall',   grass: '#b9a24f', grassDark: '#a58c40', tuft: '#9a7d36', leaf: '#e0782f', leaf2: '#f2a93b', blossom: '#d9462f' },
  { id: 'winter', name: 'Winter', grass: '#eef3f6', grassDark: '#dde7ee', tuft: '#c9d6df', leaf: '#f4f8fb', leaf2: '#e2ecf2', blossom: '#ffffff' },
];

// The toolbar. Gathering (axe, pickaxe) works on the template's resource nodes.
export const TOOLS = ['hoe', 'can', 'axe', 'pick', 'seeds'];
export const TOOL_NAMES = { hoe: 'Hoe', can: 'Watering Can', axe: 'Axe', pick: 'Pickaxe', seeds: 'Seeds' };

// Resource node kinds as drawn on a tile. A felled tree leaves a stump until it regrows.
export const OBJ = {
  tree:    { block: true,  tool: 'axe' },
  pine:    { block: true,  tool: 'axe' },
  stump:   { block: true,  tool: 'axe' },
  branch:  { block: false, tool: 'axe' },
  rock:    { block: true,  tool: 'pick' },
  boulder: { block: true,  tool: 'pick' },
  weed:    { block: false, tool: 'any' },
};
export const OBJ_KINDS = Object.keys(OBJ);

export const MERCHANT_LINES = [
  'Fresh seeds, fair prices!',
  'Lovely weather for planting.',
  'Water daily and they grow fast!',
  'Rainy days water the whole farm.',
  'Cook at the workbench — jam sells well.',
  'Everyone shares the same fields here.',
];

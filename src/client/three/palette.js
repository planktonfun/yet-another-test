// ============================================================
// data.js — every static table of the game: crops, items, fish,
// recipes, shop stock, upgrades and goals. Pure data, no logic.
// ============================================================

export const MAP_W = 32;
export const MAP_H = 32;

export const SEASONS = [
  { id: 'spring', name: 'Spring', grass: '#7cc35b', grassDark: '#68ad4a', tuft: '#5d9f3f', leaf: '#6cbf4a', leaf2: '#8fd16a', blossom: '#f7b6cf' },
  { id: 'summer', name: 'Summer', grass: '#5fb548', grassDark: '#4f9f3c', tuft: '#3f8f33', leaf: '#3f9a3a', leaf2: '#5bb348', blossom: '#ffe08a' },
  { id: 'fall',   name: 'Fall',   grass: '#b9a24f', grassDark: '#a58c40', tuft: '#9a7d36', leaf: '#e0782f', leaf2: '#f2a93b', blossom: '#d9462f' },
  { id: 'winter', name: 'Winter', grass: '#eef3f6', grassDark: '#dde7ee', tuft: '#c9d6df', leaf: '#f4f8fb', leaf2: '#e2ecf2', blossom: '#ffffff' },
];

// look.kind picks the 3D model and icon shape. days = days of watering to ripen,
// regrow = days until a harvested plant fruits again (0 = single harvest).
export const CROPS = {
  turnip:     { name: 'Turnip',     season: 0, seed: 20,  sell: 45,  days: 3, regrow: 0, energy: 12, look: { kind: 'bulb',    color: '#f4eef6', top: '#b56fc2', leaf: '#5aa846' } },
  carrot:     { name: 'Carrot',     season: 0, seed: 30,  sell: 70,  days: 4, regrow: 0, energy: 15, look: { kind: 'root',    color: '#f28a2e', top: '#f28a2e', leaf: '#4f9e3a' } },
  strawberry: { name: 'Strawberry', season: 0, seed: 80,  sell: 60,  days: 6, regrow: 2, energy: 10, look: { kind: 'berry',   color: '#e63946', top: '#e63946', leaf: '#3f8f3a' } },
  tomato:     { name: 'Tomato',     season: 1, seed: 50,  sell: 55,  days: 5, regrow: 2, energy: 12, look: { kind: 'vine',    color: '#e5383b', top: '#e5383b', leaf: '#3d8b37' } },
  corn:       { name: 'Corn',       season: 1, seed: 60,  sell: 70,  days: 6, regrow: 3, energy: 15, look: { kind: 'stalk',   color: '#f6d55c', top: '#f6d55c', leaf: '#7fb53d' } },
  melon:      { name: 'Melon',      season: 1, seed: 100, sell: 280, days: 7, regrow: 0, energy: 40, look: { kind: 'melon',   color: '#79c04f', top: '#3e7f2b', leaf: '#4a9a3a' } },
  pumpkin:    { name: 'Pumpkin',    season: 2, seed: 120, sell: 360, days: 8, regrow: 0, energy: 45, look: { kind: 'pumpkin', color: '#f08a24', top: '#5a8a2b', leaf: '#4b8f33' } },
  eggplant:   { name: 'Eggplant',   season: 2, seed: 40,  sell: 60,  days: 4, regrow: 2, energy: 12, look: { kind: 'hang',    color: '#6a2f93', top: '#4e7f2e', leaf: '#3e7d36' } },
  sunflower:  { name: 'Sunflower',  season: 2, seed: 60,  sell: 150, days: 5, regrow: 0, energy: 15, look: { kind: 'flower',  color: '#ffd23f', top: '#6b3e1e', leaf: '#4c9a3a' } },
  kale:       { name: 'Kale',       season: 3, seed: 40,  sell: 95,  days: 4, regrow: 0, energy: 20, look: { kind: 'leafy',   color: '#3f8a73', top: '#2f6b57', leaf: '#3f8a73' } },
  leek:       { name: 'Leek',       season: 3, seed: 50,  sell: 120, days: 5, regrow: 0, energy: 20, look: { kind: 'leek',    color: '#eef5e1', top: '#4f9a4a', leaf: '#4f9a4a' } },
  radish:     { name: 'Snow Radish',season: 3, seed: 30,  sell: 70,  days: 3, regrow: 0, energy: 14, look: { kind: 'bulb',    color: '#f7f3f0', top: '#e86a92', leaf: '#5aa846' } },
};
export const CROP_IDS = Object.keys(CROPS);

export const FISH = [
  { id: 'minnow', weight: 40, diff: 1 },
  { id: 'perch',  weight: 26, diff: 2 },
  { id: 'carp',   weight: 18, diff: 2 },
  { id: 'trout',  weight: 11, diff: 3, seasons: [0, 1], day: true },
  { id: 'eel',    weight: 9,  diff: 4, night: true },
  { id: 'koi',    weight: 3,  diff: 5 },
];

export const ITEMS = {};
for (const [id, c] of Object.entries(CROPS)) {
  ITEMS[id] = { name: c.name, sell: c.sell, energy: c.energy, cat: 'crop' };
  ITEMS[id + '_seed'] = { name: c.name + ' Seeds', sell: Math.floor(c.seed / 2), cat: 'seed', crop: id };
}
Object.assign(ITEMS, {
  wood:    { name: 'Wood',   sell: 3,   cat: 'res' },
  stone:   { name: 'Stone',  sell: 3,   cat: 'res' },
  fiber:   { name: 'Fiber',  sell: 1,   cat: 'res' },
  amber:   { name: 'Amber',  sell: 150, cat: 'res' },
  egg:     { name: 'Egg',       sell: 50,  energy: 20, cat: 'animal' },
  big_egg: { name: 'Large Egg', sell: 90,  energy: 30, cat: 'animal' },
  honey:   { name: 'Honey',     sell: 160, energy: 30, cat: 'animal' },
  minnow:  { name: 'Minnow',        sell: 25,  energy: 8,  cat: 'fish', color: '#9fb7c9' },
  perch:   { name: 'Sun Perch',     sell: 45,  energy: 12, cat: 'fish', color: '#e9b84a' },
  carp:    { name: 'Pond Carp',     sell: 75,  energy: 15, cat: 'fish', color: '#8c7a5a' },
  trout:   { name: 'Rainbow Trout', sell: 120, energy: 18, cat: 'fish', color: '#d98bb5' },
  eel:     { name: 'Moon Eel',      sell: 190, energy: 22, cat: 'fish', color: '#5d6fb3' },
  koi:     { name: 'Golden Koi',    sell: 450, energy: 30, cat: 'fish', color: '#f4a52b' },
  sprinkler: { name: 'Sprinkler',        sell: 30, cat: 'place', desc: 'Waters 4 tiles each morning' },
  deluxe:    { name: 'Deluxe Sprinkler', sell: 90, cat: 'place', desc: 'Waters 8 tiles each morning' },
  beehive:   { name: 'Bee Hive',         sell: 60, cat: 'place', desc: 'Makes honey every 3 days' },
});

export const PLACEABLES = ['sprinkler', 'deluxe', 'beehive'];

export const RECIPES = [
  { id: 'sprinkler', cost: { stone: 8, wood: 4 } },
  { id: 'deluxe',    cost: { stone: 15, wood: 10, amber: 1 } },
  { id: 'beehive',   cost: { wood: 20, fiber: 10 } },
];

// Tool levels start at 1. Each entry is the price of reaching that level.
export const UPGRADES = {
  can:  { name: 'Watering Can', levels: [null, { gold: 600, stone: 15 }, { gold: 2200, stone: 40 }], perk: ['1 tile · 20 water', '3 tiles · 40 water', '3×3 tiles · 80 water'] },
  hoe:  { name: 'Hoe',          levels: [null, { gold: 500, stone: 10 }, { gold: 2000, stone: 30 }], perk: ['1 tile', '3 tiles', '3×3 tiles'] },
  axe:  { name: 'Axe',          levels: [null, { gold: 700, stone: 20 }], perk: ['Normal', 'Double damage'] },
  pick: { name: 'Pickaxe',      levels: [null, { gold: 700, wood: 20 }], perk: ['Normal', 'Double damage'] },
  bed:  { name: 'Cozy Bed',     levels: [null, { gold: 1500, wood: 40 }], perk: ['', '+40 max energy'] },
};
export const CAN_CAPACITY = [0, 20, 40, 80];

export const BUILD = {
  coop:    { name: 'Chicken Coop', gold: 1000, wood: 30, stone: 20 },
  chicken: { name: 'Chicken', gold: 300, max: 6 },
  sprinkler: { name: 'Sprinkler', gold: 180 },
  beehive:   { name: 'Bee Hive', gold: 400 },
};

export const GOALS = [
  { id: 'plant',   name: 'First Sprouts',  stat: 'planted',   target: 10,    reward: 60 },
  { id: 'harvest', name: 'Fresh Harvest',  stat: 'harvested', target: 5,     reward: 100 },
  { id: 'clear',   name: 'Tidy Fields',    stat: 'cleared',   target: 30,    reward: 150 },
  { id: 'ship',    name: 'Market Day',     stat: 'shipped',   target: 50,    reward: 300 },
  { id: 'craft',   name: 'Tinkerer',       stat: 'crafted',   target: 1,     reward: 200 },
  { id: 'fish',    name: 'Angler',         stat: 'fish',      target: 5,     reward: 250 },
  { id: 'coop',    name: 'Coop Keeper',    stat: 'chickens',  target: 2,     reward: 400 },
  { id: 'rich',    name: 'Golden Acres',   stat: 'earned',    target: 10000, reward: 1000 },
];

export const TOOLS = ['hoe', 'can', 'axe', 'pick', 'rod', 'seeds', 'place'];
export const TOOL_NAMES = { hoe: 'Hoe', can: 'Watering Can', axe: 'Axe', pick: 'Pickaxe', rod: 'Fishing Rod', seeds: 'Seeds', place: 'Items' };
export const ENERGY_COST = { hoe: 2, can: 1, axe: 3, pick: 3, rod: 3, weed: 1 };

// Object kinds that can sit on a tile. block = stops the player.
export const OBJ = {
  tree:   { block: true,  hp: 5, tool: 'axe' },
  pine:   { block: true,  hp: 5, tool: 'axe' },
  stump:  { block: true,  hp: 3, tool: 'axe' },
  branch: { block: false, hp: 1, tool: 'axe' },
  rock:   { block: true,  hp: 2, tool: 'pick' },
  boulder:{ block: true,  hp: 5, tool: 'pick' },
  weed:   { block: false, hp: 1, tool: 'any' },
  sprinkler: { block: true, hp: 1, tool: 'pick', item: 'sprinkler' },
  deluxe:    { block: true, hp: 1, tool: 'pick', item: 'deluxe' },
  beehive:   { block: true, hp: 1, tool: 'pick', item: 'beehive' },
};
export const OBJ_KINDS = Object.keys(OBJ);

export const MERCHANT_LINES = [
  'Fresh seeds, fair prices!',
  'Lovely weather for planting.',
  'Water daily and they grow fast!',
  'Sprinklers save so much time.',
  'The pond has a golden koi, they say.',
  'Happy hens lay big eggs.',
];

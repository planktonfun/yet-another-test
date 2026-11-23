// ============================================================
// config.js — the creator-tunable values. game_config.json seeds
// window.gameConfig; anything missing or malformed falls back to
// DEFAULTS so a half-edited config never breaks the farm.
// ============================================================
import { MAP_W, MAP_H } from './data.js';

export const DEFAULTS = {
  dayLengthMinutes: 8,
  startingGold: 300,
  growthSpeed: 1,
  rainChance: 0.2,
  maxEnergy: 120,
  walkSpeed: 4,
  debrisDensity: 0.55,
  worldSeed: 7,
  seasonLength: 7,
  priceMultiplier: 1,
  colors: { shirt: '#e8574a', overalls: '#3d6fb6', hat: '#f0c75e', roof: '#c8553d' },
  layout: {
    house: { x: 4, z: 3 },
    bin:   { x: 10, z: 6 },
    well:  { x: 11, z: 10 },
    stall: { x: 23, z: 4 },
    pond:  { x: 7, z: 24 },
    coop:  { x: 21, z: 19 },
  },
};

// Footprint (in tiles) of everything the editor can move.
export const FOOTPRINT = {
  house: { w: 5, d: 4 },
  bin:   { w: 1, d: 1 },
  well:  { w: 1, d: 1 },
  stall: { w: 3, d: 2 },
  pond:  { w: 8, d: 6, center: true },
  coop:  { w: 6, d: 7 },
};

const num = (v, d, a, b) => {
  const n = typeof v === 'number' ? v : parseFloat(v);
  if (!isFinite(n)) return d;
  return Math.min(b, Math.max(a, n));
};
const col = (v, d) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d);

export function clampLayoutPos(key, x, z) {
  const f = FOOTPRINT[key];
  if (f.center) {
    const hx = Math.ceil(f.w / 2), hz = Math.ceil(f.d / 2);
    return { x: Math.round(Math.min(MAP_W - 2 - hx, Math.max(2 + hx, x))), z: Math.round(Math.min(MAP_H - 2 - hz, Math.max(2 + hz, z))) };
  }
  return { x: Math.round(Math.min(MAP_W - 2 - f.w, Math.max(2, x))), z: Math.round(Math.min(MAP_H - 3 - f.d, Math.max(2, z))) };
}

export function readConfig() {
  const g = (typeof window !== 'undefined' && window.gameConfig) || {};
  const D = DEFAULTS;
  const c = {
    dayLengthMinutes: num(g.dayLengthMinutes, D.dayLengthMinutes, 2, 30),
    startingGold: Math.round(num(g.startingGold, D.startingGold, 0, 100000)),
    growthSpeed: num(g.growthSpeed, D.growthSpeed, 0.25, 5),
    rainChance: num(g.rainChance, D.rainChance, 0, 1),
    maxEnergy: Math.round(num(g.maxEnergy, D.maxEnergy, 20, 999)),
    walkSpeed: num(g.walkSpeed, D.walkSpeed, 1, 10),
    debrisDensity: num(g.debrisDensity, D.debrisDensity, 0, 1),
    worldSeed: Math.round(num(g.worldSeed, D.worldSeed, 0, 999999)),
    seasonLength: Math.round(num(g.seasonLength, D.seasonLength, 2, 60)),
    priceMultiplier: num(g.priceMultiplier, D.priceMultiplier, 0.1, 10),
    colors: {},
    layout: {},
  };
  const gc = g.colors || {};
  for (const k of Object.keys(D.colors)) c.colors[k] = col(gc[k], D.colors[k]);
  const gl = g.layout || {};
  for (const k of Object.keys(D.layout)) {
    const p = gl[k] && typeof gl[k] === 'object' ? gl[k] : D.layout[k];
    c.layout[k] = clampLayoutPos(k, num(p.x, D.layout[k].x, -99, 99), num(p.z, D.layout[k].z, -99, 99));
  }
  return c;
}

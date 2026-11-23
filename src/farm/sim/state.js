// ============================================================
// sim/state.js — the shared farm state that every peer replicates.
// Plain data plus a World (tile grid). The host is the authority;
// everyone else rebuilds the same state by applying the host's
// committed events in order (see rules.js / net/authority.ts).
// ============================================================
import { World, G } from '../game/world.js';
import { CAN_CAPACITY, ITEMS, GOALS, UPGRADES } from '../game/data.js';

export const STAT_KEYS = ['planted', 'harvested', 'cleared', 'shipped', 'crafted', 'fish', 'tilled', 'watered'];
export const DAY_START = 6 * 60;
export const DAY_END = 26 * 60;
/** Real-time grace after a new day starts, so everyone can read the summary. */
export const MORNING_GRACE_MS = 6000;

export function createFarmState(cfg, now) {
  const world = new World(cfg);
  world.newFarm(cfg.worldSeed, cfg.debrisDensity);
  return {
    v: 2,
    day: 1,
    weather: 'sun',
    dayStartedAt: now,
    minutesAtStart: DAY_START,
    gold: cfg.startingGold,
    earned: 0,
    hearts: 0,
    request: null,
    tools: { can: 1, hoe: 1, axe: 1, pick: 1, bed: 1 },
    stats: Object.fromEntries(STAT_KEYS.map((k) => [k, 0])),
    goals: {},
    chickens: [],
    eggs: [],
    bin: {},
    spraySpots: [],
    players: {},
    world,
    lastEventId: 0,
  };
}

/** Game minutes per real millisecond. */
export function minuteRate(cfg) {
  return 1200 / (cfg.dayLengthMinutes * 60 * 1000);
}

/** Time of day (minutes since midnight, may pass 24h) at authority time `now`. */
export function minutesAt(state, cfg, now) {
  const m = state.minutesAtStart + Math.max(0, now - state.dayStartedAt) * minuteRate(cfg);
  return Math.min(DAY_END, Math.max(state.minutesAtStart, m));
}

export function newPlayer(state, cfg, name) {
  return {
    name: String(name || 'Farmer').slice(0, 16),
    inv: { turnip_seed: 10, carrot_seed: 5 },
    energy: maxEnergy(state, cfg),
    water: CAN_CAPACITY[state.tools.can],
    sleeping: false,
    x: 0, z: 0, face: 0,
  };
}

export function maxEnergy(state, cfg) {
  return cfg.maxEnergy + (state.tools.bed >= 2 ? 40 : 0);
}

export function cloneWorld(w) {
  const c = Object.create(Object.getPrototypeOf(w));
  Object.assign(c, w);
  c.ground = w.ground.slice();
  c.tilled = w.tilled.slice();
  c.wet = w.wet.slice();
  c.crop = w.crop.map((x) => (x ? { ...x } : null));
  c.obj = w.obj.map((o) => (o ? { ...o } : null));
  return c;
}

export function cloneState(s) {
  const players = {};
  for (const [id, p] of Object.entries(s.players)) players[id] = { ...p, inv: { ...p.inv } };
  return {
    ...s,
    request: s.request ? { ...s.request } : null,
    tools: { ...s.tools },
    stats: { ...s.stats },
    goals: { ...s.goals },
    chickens: s.chickens.map((h) => ({ ...h })),
    eggs: s.eggs.map((e) => ({ ...e })),
    bin: { ...s.bin },
    spraySpots: s.spraySpots.slice(),
    players,
    world: cloneWorld(s.world),
  };
}

// ---------- persistence / sync snapshots ----------
export function serializeState(s) {
  const players = {};
  for (const [id, p] of Object.entries(s.players)) {
    players[id] = { name: p.name, inv: p.inv, energy: Math.round(p.energy), water: p.water, sleeping: !!p.sleeping, x: p.x, z: p.z, face: p.face };
  }
  return {
    v: 2,
    day: s.day, weather: s.weather, dayStartedAt: s.dayStartedAt, minutesAtStart: s.minutesAtStart,
    gold: s.gold, earned: s.earned, hearts: s.hearts, request: s.request, tools: s.tools,
    stats: s.stats, goals: s.goals, chickens: s.chickens.slice(0, 6), eggs: s.eggs.slice(0, 12),
    bin: s.bin, players, world: s.world.serialize(), lastEventId: s.lastEventId,
  };
}

/** The config values the rules depend on. The host sends them to farmhands so every replica plays by the same rules. */
export const RULE_KEYS = ['dayLengthMinutes', 'startingGold', 'growthSpeed', 'rainChance', 'maxEnergy', 'debrisDensity', 'worldSeed', 'seasonLength', 'priceMultiplier', 'layout'];

export function ruleConfig(cfg) {
  const out = {};
  for (const k of RULE_KEYS) out[k] = k === 'layout' ? JSON.parse(JSON.stringify(cfg.layout)) : cfg[k];
  return out;
}

/** A save stores the time of day itself; the clock restarts from it when the farm is loaded. */
export function serializeForSave(s, cfg, now) {
  const d = serializeState(s);
  d.minutesAtStart = Math.round(minutesAt(s, cfg, now));
  d.dayStartedAt = 0;
  for (const p of Object.values(d.players)) p.sleeping = false;
  return d;
}

export function loadSave(cfg, d, now) {
  const s = deserializeState(cfg, d, now);
  s.dayStartedAt = now;
  return s;
}

/** Converts a save from the single-player version of the game into a farm this farmer owns. */
export function fromSinglePlayerSave(d, farmerId, name) {
  if (!d || d.v !== 1) return null;
  return {
    v: 2, day: d.day, weather: d.weather, dayStartedAt: 0, minutesAtStart: d.time,
    gold: d.gold, earned: d.earned, hearts: d.hearts, request: d.request, tools: d.tools,
    stats: d.stats, goals: d.goals, chickens: d.chickens, eggs: d.eggs, bin: d.bin,
    players: { [farmerId]: { name, inv: d.inv, energy: d.energy, water: d.water, sleeping: false, x: 0, z: 0, face: 0 } },
    world: d.world, lastEventId: 0,
  };
}

export function deserializeState(cfg, d, now) {
  const s = createFarmState(cfg, now);
  if (!d || d.v !== 2) return s;
  const num = (v, def) => (typeof v === 'number' && isFinite(v) ? v : def);
  s.day = Math.max(1, Math.floor(num(d.day, 1)));
  s.weather = ['sun', 'rain', 'snow'].includes(d.weather) ? d.weather : 'sun';
  s.dayStartedAt = num(d.dayStartedAt, now);
  s.minutesAtStart = Math.min(DAY_END - 30, Math.max(DAY_START, num(d.minutesAtStart, DAY_START)));
  s.gold = Math.max(0, num(d.gold, cfg.startingGold));
  s.earned = Math.max(0, num(d.earned, 0));
  s.hearts = Math.min(10, Math.max(0, Math.floor(num(d.hearts, 0))));
  const r = d.request;
  s.request = r && ITEMS[r.id] ? { id: r.id, qty: Math.max(1, num(r.qty, 3)), reward: num(r.reward, 100), done: !!r.done } : null;
  for (const k of Object.keys(s.tools)) s.tools[k] = Math.min(UPGRADES[k].levels.length, Math.max(1, Math.floor(num(d.tools?.[k], 1))));
  for (const k of STAT_KEYS) s.stats[k] = Math.max(0, num(d.stats?.[k], 0));
  for (const g of GOALS) if (d.goals && d.goals[g.id]) s.goals[g.id] = 1;
  s.chickens = Array.isArray(d.chickens) ? d.chickens.slice(0, 6).map((h) => ({ happy: num(h?.happy, 0), petted: num(h?.petted, 0) })) : [];
  s.bin = {};
  for (const [k, v] of Object.entries(d.bin || {})) if (ITEMS[k] && v > 0) s.bin[k] = Math.floor(v);
  s.world.deserialize(d.world || {});
  s.eggs = Array.isArray(d.eggs) ? d.eggs.filter((e) => e && s.world.ground[e.i] === G.YARD).map((e) => ({ i: e.i, big: !!e.big, ox: num(e.ox, 0), oz: num(e.oz, 0) })) : [];
  if (!s.world.coopBuilt) s.chickens = [];
  s.players = {};
  for (const [id, p] of Object.entries(d.players || {})) {
    if (!/^\d+$/.test(id) || !p) continue;
    const inv = {};
    for (const [k, v] of Object.entries(p.inv || {})) if (ITEMS[k] && v > 0) inv[k] = Math.floor(v);
    s.players[id] = {
      name: String(p.name || 'Farmer').slice(0, 16), inv,
      energy: Math.min(maxEnergy(s, cfg), Math.max(0, num(p.energy, maxEnergy(s, cfg)))),
      water: Math.min(CAN_CAPACITY[s.tools.can], Math.max(0, num(p.water, CAN_CAPACITY[s.tools.can]))),
      sleeping: !!p.sleeping, x: num(p.x, 0), z: num(p.z, 0), face: num(p.face, 0),
    };
  }
  s.lastEventId = Math.max(0, Math.floor(num(d.lastEventId, 0)));
  return s;
}

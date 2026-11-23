// ============================================================
// sim/rules.js — the farm's rules as one deterministic function:
//
//   applyCommand(state, cmd, ctx) → { ok, reason } | { ok, fx }
//
// Every handler validates first and only then mutates, so a
// rejected command leaves the state untouched. Randomness comes
// only from ctx.rng, seeded by the host per event, so the host and
// every replica reach exactly the same state from the same events.
// fx describes what happened (for sounds, particles and toasts).
// ============================================================
import {
  CROPS, ITEMS, RECIPES, UPGRADES, BUILD, GOALS, ENERGY_COST, OBJ, CAN_CAPACITY, PLACEABLES, CROP_IDS, FISH,
} from '../game/data.js';
import { G, cropStage } from '../game/world.js';
import { DAY_START, DAY_END, MORNING_GRACE_MS, minutesAt, maxEnergy, newPlayer } from './state.js';

export const CMD = {
  HOE: 'hoe', WATER: 'water', REFILL: 'refill', AXE: 'axe', PICK: 'pick', PLANT: 'plant', PLACE: 'place',
  HARVEST: 'harvest', HONEY: 'honey', PET: 'pet', EGG: 'egg', EAT: 'eat', SHIP: 'ship', BUY_SEED: 'buy_seed',
  UPGRADE: 'upgrade', BUY: 'buy', CRAFT: 'craft', DELIVER: 'deliver', CAST: 'cast', CATCH: 'catch',
  SLEEP: 'sleep', WAKE: 'wake', JOIN: 'join', END_DAY: 'end_day', RENAME: 'rename',
};

// ---------- derived helpers (shared with the client UI) ----------
export const season = (s, cfg) => Math.floor((s.day - 1) / cfg.seasonLength) % 4;
export const dayOfSeason = (s, cfg) => ((s.day - 1) % cfg.seasonLength) + 1;
export const canCap = (s) => CAN_CAPACITY[s.tools.can];
export const discount = (s) => Math.min(0.2, s.hearts * 0.02);
export const price = (s, base) => Math.max(1, Math.round(base * (1 - discount(s))));
export const sellPrice = (cfg, id) => Math.max(1, Math.round((ITEMS[id]?.sell || 0) * cfg.priceMultiplier));
export const merchantOpen = (minutes) => minutes >= 6 * 60 && minutes < 22 * 60;
export const count = (p, id) => (p && p.inv[id]) || 0;

export function binValue(s, cfg) {
  let v = 0;
  for (const [id, n] of Object.entries(s.bin)) v += sellPrice(cfg, id) * n;
  return v;
}

export function upgradeCost(s, key) {
  const next = UPGRADES[key]?.levels[s.tools[key]];
  if (!next) return null;
  return { ...next, gold: price(s, next.gold) };
}

export function buildCost(s, key) {
  const b = BUILD[key];
  return { gold: price(s, b.gold), wood: b.wood || 0, stone: b.stone || 0 };
}

export function canAfford(s, p, cost) {
  if ((cost.gold || 0) > s.gold) return false;
  for (const [k, v] of Object.entries(cost)) if (k !== 'gold' && count(p, k) < v) return false;
  return true;
}

export function statValue(s, stat) {
  if (stat === 'earned') return s.earned;
  if (stat === 'chickens') return s.chickens.length;
  return s.stats[stat] || 0;
}

export function areaFor(s, tool, fx, fz, dx, dz) {
  const lvl = s.tools[tool] || 1;
  if (lvl <= 1) return [[fx, fz]];
  if (lvl === 2) return [[fx, fz], [fx + dx, fz + dz], [fx + dx * 2, fz + dz * 2]];
  const out = [];
  for (let z = -1; z <= 1; z++) for (let x = -1; x <= 1; x++) out.push([fx + dx + x, fz + dz + z]);
  return out;
}

// ---------- internals ----------
const fail = (reason) => ({ ok: false, reason });
const done = (fx = []) => ({ ok: true, fx });

function add(p, id, n) {
  p.inv[id] = (p.inv[id] || 0) + n;
  if (p.inv[id] <= 0) delete p.inv[id];
}

function pay(s, p, cost) {
  s.gold -= cost.gold || 0;
  for (const [k, v] of Object.entries(cost)) if (k !== 'gold') add(p, k, -v);
}

function dir4(cmd) {
  let dx = Math.sign(cmd.dx || 0), dz = Math.sign(cmd.dz || 0);
  if (dx && dz) dz = 0;
  if (!dx && !dz) dz = 1;
  return [dx, dz];
}

function checkGoals(s, fx) {
  for (const g of GOALS) {
    if (s.goals[g.id]) continue;
    if (statValue(s, g.stat) >= g.target) {
      s.goals[g.id] = 1;
      s.gold += g.reward;
      fx.push({ k: 'goal', name: g.name, reward: g.reward });
    }
  }
}

export function newRequest(s, cfg, rng) {
  const se = season(s, cfg);
  const pool = CROP_IDS.filter((id) => CROPS[id].season === se);
  let id = pool[Math.floor(rng() * pool.length)];
  if (s.chickens.length && rng() < 0.25) id = 'egg';
  else if (s.stats.fish > 0 && rng() < 0.2) id = 'perch';
  const sell = ITEMS[id].sell;
  const qty = Math.min(8, Math.max(2, Math.round(260 / sell)));
  s.request = { id, qty, reward: Math.round((qty * sell * 2) / 10) * 10, done: false };
}

function clearWeed(s, p, i, x, z, rng, fx) {
  s.world.obj[i] = null;
  s.stats.cleared++;
  p.energy = Math.max(0, p.energy - ENERGY_COST.weed);
  fx.push({ k: 'weed', x, z });
  if (rng() < 0.55) { add(p, 'fiber', 1); fx.push({ k: 'drop', x, z, item: 'fiber', n: 1 }); }
}

function hitObject(s, p, i, x, z, dmg, cost, rng, fx) {
  const W = s.world;
  const o = W.obj[i];
  if (o.k === 'weed') { clearWeed(s, p, i, x, z, rng, fx); return; }
  p.energy = Math.max(0, p.energy - cost);
  const wood = ['tree', 'pine', 'stump', 'branch'].includes(o.k);
  fx.push({ k: 'hit', x, z, wood, kind: o.k });
  o.hp -= dmg;
  if (o.hp > 0) { fx.push({ k: 'shake', x, z }); return; }
  s.stats.cleared++;
  let drop = null, n = 0;
  if (o.k === 'tree' || o.k === 'pine') {
    fx.push({ k: 'fell', x, z, kind: o.k });
    W.obj[i] = { k: 'stump', hp: OBJ.stump.hp, d: 0 };
    drop = 'wood'; n = 4 + Math.floor(rng() * 3);
  } else if (o.k === 'stump') { W.obj[i] = null; drop = 'wood'; n = 2; }
  else if (o.k === 'branch') { W.obj[i] = null; drop = 'wood'; n = 1; }
  else if (o.k === 'rock') { W.obj[i] = null; drop = 'stone'; n = 1 + (rng() < 0.4 ? 1 : 0); }
  else if (o.k === 'boulder') {
    W.obj[i] = null; drop = 'stone'; n = 4 + Math.floor(rng() * 3);
    fx.push({ k: 'boulder', x, z });
    if (rng() < 0.35) { add(p, 'amber', 1); fx.push({ k: 'drop', x, z, item: 'amber', n: 1 }, { k: 'toast', text: 'Found Amber!', icon: 'amber' }); }
  }
  if (drop) { add(p, drop, n); fx.push({ k: 'drop', x, z, item: drop, n }); }
}

// ---------- the night ----------
// `online` lists the farmers connected when the day ended (null = everyone).
// Farmers who were away rested at home; only those still up collapse.
function endDay(s, cfg, rng, now, fx, online) {
  const W = s.world;
  const lines = [];
  let income = 0;
  for (const [id, n] of Object.entries(s.bin)) {
    const v = sellPrice(cfg, id) * n;
    income += v;
    lines.push({ id, n, v });
    s.stats.shipped += n;
  }
  s.bin = {};
  s.gold += income;
  s.earned += income;
  const here = (id) => !online || online.has(+id);
  const passedOut = [];
  for (const [id, p] of Object.entries(s.players)) if (!p.sleeping && here(id)) passedOut.push(+id);
  const prevSeason = season(s, cfg);
  const report = { day: s.day, season: prevSeason, dayOfSeason: dayOfSeason(s, cfg), lines, income, passedOut };

  const n = W.W * W.H;
  let grew = 0;
  for (let i = 0; i < n; i++) {
    const c = W.crop[i];
    if (c && W.wet[i]) {
      const d = CROPS[c.id].days;
      if (c.age < d) { c.age = Math.min(d, c.age + cfg.growthSpeed); grew++; }
    }
  }
  W.wet.fill(0);
  for (let i = 0; i < n; i++) { const o = W.obj[i]; if (o && o.k === 'beehive') o.d = Math.min(3, (o.d || 0) + 1); }
  if (W.coopBuilt && s.chickens.length) {
    const t = W.coopTiles();
    const spots = t.yard.filter(([, z]) => z > W.structures.coop.z + 2).map(([x, z]) => W.idx(x, z));
    for (const h of s.chickens) {
      if (s.eggs.length >= s.chickens.length * 2) break;
      const big = h.petted === s.day && rng() < 0.35 + (h.happy || 0) * 0.05;
      const free = spots.filter((i) => !s.eggs.some((e) => e.i === i));
      if (!free.length) break;
      s.eggs.push({ i: free[Math.floor(rng() * free.length)], big, ox: (rng() - 0.5) * 0.4, oz: (rng() - 0.5) * 0.4 });
    }
  }
  W.spawnDebris(rng, 2 + Math.floor(rng() * 4));

  s.day++;
  s.minutesAtStart = DAY_START;
  s.dayStartedAt = now + MORNING_GRACE_MS;
  const se = season(s, cfg);
  const wet = rng() < cfg.rainChance;
  s.weather = wet ? (se === 3 ? 'snow' : 'rain') : 'sun';
  if (s.weather === 'rain') for (let i = 0; i < n; i++) if (W.tilled[i]) W.wet[i] = 1;
  // sprinklers
  const spray = [];
  for (let i = 0; i < n; i++) {
    const o = W.obj[i];
    if (!o || (o.k !== 'sprinkler' && o.k !== 'deluxe')) continue;
    const x = i % W.W, z = Math.floor(i / W.W);
    const r = o.k === 'deluxe' ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] : [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dz] of r) if (W.inb(x + dx, z + dz) && W.tilled[W.idx(x + dx, z + dz)]) W.wet[W.idx(x + dx, z + dz)] = 1;
    spray.push([x, z, o.k === 'deluxe']);
  }
  s.spraySpots = spray;
  const max = maxEnergy(s, cfg);
  for (const [id, p] of Object.entries(s.players)) {
    p.energy = p.sleeping || !here(id) ? max : Math.round(max * 0.5);
    p.sleeping = false;
  }
  newRequest(s, cfg, rng);
  report.newSeason = se !== prevSeason ? se : -1;
  report.weather = s.weather;
  report.grew = grew;
  fx.push({ k: 'day_end', report });
  checkGoals(s, fx);
}

// ---------- the command handlers ----------
export function applyCommand(s, cmd, ctx) {
  const { cfg, rng, now } = ctx;
  const W = s.world;
  const id = cmd.entityId;
  const fx = [];

  if (cmd.type === CMD.JOIN) {
    if (!s.players[id]) s.players[id] = newPlayer(s, cfg, cmd.text);
    else if (cmd.text) s.players[id].name = String(cmd.text).slice(0, 16);
    if (!s.request) newRequest(s, cfg, rng);
    return done([{ k: 'join', name: s.players[id].name }]);
  }
  if (cmd.type === CMD.END_DAY) {
    const online = cmd.text ? new Set(String(cmd.text).split(',').map(Number).filter((n) => n > 0)) : null;
    endDay(s, cfg, rng, now, fx, online);
    return done(fx);
  }

  const p = s.players[id];
  if (!p) return fail('Unknown farmer');
  const x = cmd.x | 0, z = cmd.z | 0;
  const i = W.inb(x, z) ? W.idx(x, z) : -1;
  const tileCmd = [CMD.HOE, CMD.WATER, CMD.AXE, CMD.PICK, CMD.PLANT, CMD.PLACE, CMD.HARVEST, CMD.HONEY].includes(cmd.type);
  if (tileCmd && i < 0) return fail('Out of bounds');
  if (tileCmd && ctx.authority && ctx.checkReach && Math.hypot(x + 0.5 - p.x, z + 0.5 - p.z) > 3.2) return fail('Too far away');
  if (p.sleeping && cmd.type !== CMD.WAKE && cmd.type !== CMD.SLEEP && cmd.type !== CMD.RENAME) return fail('Sleeping');
  const minutes = minutesAt(s, cfg, now);

  switch (cmd.type) {
    case CMD.HOE: {
      if (p.energy < ENERGY_COST.hoe) return fail('Too tired… eat something or sleep');
      const [dx, dz] = dir4(cmd);
      const area = areaFor(s, 'hoe', x, z, dx, dz).filter(([tx, tz]) => W.inb(tx, tz) && ((W.obj[W.idx(tx, tz)]?.k === 'weed') || W.isTillable(tx, tz)));
      if (!area.length) return fail('Nothing to hoe');
      for (const [tx, tz] of area) {
        const j = W.idx(tx, tz);
        if (W.obj[j]?.k === 'weed') { clearWeed(s, p, j, tx, tz, rng, fx); continue; }
        W.tilled[j] = 1;
        if (s.weather === 'rain') W.wet[j] = 1;
        s.stats.tilled++;
        fx.push({ k: 'till', x: tx, z: tz });
      }
      p.energy = Math.max(0, p.energy - ENERGY_COST.hoe);
      checkGoals(s, fx);
      return done(fx);
    }
    case CMD.WATER: {
      if (W.isWater(x, z)) { p.water = canCap(s); return done([{ k: 'refill', x, z }]); }
      if (p.water <= 0) return fail('The watering can is empty — refill at the well or pond');
      if (p.energy < ENERGY_COST.can) return fail('Too tired… eat something or sleep');
      const [dx, dz] = dir4(cmd);
      const area = areaFor(s, 'can', x, z, dx, dz).filter(([tx, tz]) => W.inb(tx, tz) && W.tilled[W.idx(tx, tz)] && !W.wet[W.idx(tx, tz)]);
      if (!area.length) return fail('Nothing to water');
      for (const [tx, tz] of area) { W.wet[W.idx(tx, tz)] = 1; s.stats.watered++; }
      p.water = Math.max(0, p.water - 1);
      p.energy = Math.max(0, p.energy - ENERGY_COST.can);
      return done([{ k: 'water', x, z, tiles: area }]);
    }
    case CMD.REFILL: {
      p.water = canCap(s);
      return done([{ k: 'refill', x, z }]);
    }
    case CMD.AXE: {
      const o = W.obj[i];
      if (!o || !['tree', 'pine', 'stump', 'branch', 'weed'].includes(o.k)) return fail('Nothing to chop');
      const cost = o.k === 'branch' || o.k === 'weed' ? 1 : ENERGY_COST.axe;
      if (p.energy < cost) return fail('Too tired… eat something or sleep');
      hitObject(s, p, i, x, z, s.tools.axe >= 2 ? 2 : 1, cost, rng, fx);
      checkGoals(s, fx);
      return done(fx);
    }
    case CMD.PICK: {
      const o = W.obj[i];
      if (o && (o.k === 'rock' || o.k === 'boulder')) {
        if (p.energy < ENERGY_COST.pick) return fail('Too tired… eat something or sleep');
        hitObject(s, p, i, x, z, s.tools.pick >= 2 ? 2 : 1, ENERGY_COST.pick, rng, fx);
        checkGoals(s, fx);
        return done(fx);
      }
      if (o && PLACEABLES.includes(o.k)) {
        W.obj[i] = null;
        add(p, OBJ[o.k].item, 1);
        return done([{ k: 'pickup', x, z, item: OBJ[o.k].item }]);
      }
      if (W.tilled[i] && !W.crop[i]) {
        W.tilled[i] = 0; W.wet[i] = 0;
        return done([{ k: 'untill', x, z }]);
      }
      return fail('Nothing to break');
    }
    case CMD.PLANT: {
      const seed = cmd.item;
      if (!ITEMS[seed] || ITEMS[seed].cat !== 'seed' || count(p, seed) <= 0) return fail('No seeds of that kind');
      if (!W.tilled[i] || W.crop[i] || W.obj[i]) return fail('Plant on empty tilled soil');
      W.crop[i] = { id: ITEMS[seed].crop, age: 0, h: false };
      add(p, seed, -1);
      s.stats.planted++;
      fx.push({ k: 'plant', x, z });
      checkGoals(s, fx);
      return done(fx);
    }
    case CMD.PLACE: {
      const item = cmd.item;
      if (!PLACEABLES.includes(item) || count(p, item) <= 0) return fail('Nothing to place');
      if (!W.canPlace(x, z) || W.isBorder(x, z)) return fail("Can't place that here");
      W.obj[i] = { k: item, hp: 1, d: 0 };
      W.tilled[i] = 0; W.wet[i] = 0;
      add(p, item, -1);
      return done([{ k: 'place', x, z, item }]);
    }
    case CMD.HARVEST: {
      const c = W.crop[i];
      if (!c || cropStage(c) !== 3) return fail('Nothing ripe here');
      const def = CROPS[c.id];
      const n = def.regrow && rng() < 0.25 ? 2 : 1;
      add(p, c.id, n);
      s.stats.harvested += n;
      if (def.regrow) { c.age = def.days - def.regrow; c.h = true; }
      else W.crop[i] = null;
      fx.push({ k: 'harvest', x, z, item: c.id, n, big: def.sell >= 200 });
      checkGoals(s, fx);
      return done(fx);
    }
    case CMD.HONEY: {
      const o = W.obj[i];
      if (!o || o.k !== 'beehive' || o.d < 3) return fail('No honey yet');
      o.d = 0;
      add(p, 'honey', 1);
      return done([{ k: 'drop', x, z, item: 'honey', n: 1 }, { k: 'honey', x, z }]);
    }
    case CMD.PET: {
      const h = s.chickens[cmd.value | 0];
      if (!h) return fail('No chicken there');
      if (h.petted !== s.day) { h.petted = s.day; h.happy = Math.min(10, (h.happy || 0) + 1); }
      return done([{ k: 'pet', hen: cmd.value | 0 }]);
    }
    case CMD.EGG: {
      const k = s.eggs.findIndex((e) => e.i === (cmd.value | 0));
      if (k < 0) return fail('Egg already collected');
      const e = s.eggs[k];
      s.eggs.splice(k, 1);
      const item = e.big ? 'big_egg' : 'egg';
      add(p, item, 1);
      return done([{ k: 'egg', x: (e.i % W.W) + 0.5 + e.ox, z: Math.floor(e.i / W.W) + 0.5 + e.oz, item }]);
    }
    case CMD.EAT: {
      const it = ITEMS[cmd.item];
      if (!it || !it.energy || count(p, cmd.item) <= 0) return fail("Can't eat that");
      const max = maxEnergy(s, cfg);
      if (p.energy >= max) return fail('Already full of energy');
      add(p, cmd.item, -1);
      p.energy = Math.min(max, p.energy + it.energy);
      return done([{ k: 'eat', item: cmd.item, energy: it.energy }]);
    }
    case CMD.SHIP: {
      const n = Math.min(Math.max(1, cmd.qty | 0), count(p, cmd.item));
      if (n <= 0 || !ITEMS[cmd.item] || !ITEMS[cmd.item].sell) return fail('Nothing to ship');
      add(p, cmd.item, -n);
      s.bin[cmd.item] = (s.bin[cmd.item] || 0) + n;
      return done([{ k: 'ship', item: cmd.item, n }]);
    }
    case CMD.BUY_SEED: {
      const crop = CROPS[String(cmd.item || '').replace('_seed', '')];
      const n = Math.max(1, Math.min(99, cmd.qty | 0));
      if (!crop || !ITEMS[cmd.item]) return fail('Unknown seeds');
      if (!merchantOpen(minutes)) return fail('The stall is closed');
      const cost = price(s, crop.seed) * n;
      if (cost > s.gold) return fail('Not enough gold');
      s.gold -= cost;
      add(p, cmd.item, n);
      return done([{ k: 'buy', item: cmd.item, n }]);
    }
    case CMD.UPGRADE: {
      const cost = upgradeCost(s, cmd.key);
      if (!cost || !canAfford(s, p, cost)) return fail('Need more materials or gold');
      pay(s, p, cost);
      s.tools[cmd.key]++;
      if (cmd.key === 'can') p.water = canCap(s);
      if (cmd.key === 'bed') p.energy = maxEnergy(s, cfg);
      return done([{ k: 'upgrade', key: cmd.key, name: UPGRADES[cmd.key].name }]);
    }
    case CMD.BUY: {
      const key = cmd.key;
      if (!BUILD[key]) return fail('Unknown item');
      const cost = buildCost(s, key);
      if (key === 'coop' && W.coopBuilt) return fail('The coop is already built');
      if (key === 'chicken' && (!W.coopBuilt || s.chickens.length >= BUILD.chicken.max)) return fail('No room for another chicken');
      if (!canAfford(s, p, cost)) return fail('Need more materials or gold');
      pay(s, p, cost);
      if (key === 'coop') { W.applyCoop(true); fx.push({ k: 'coop' }); }
      else if (key === 'chicken') { s.chickens.push({ happy: 0, petted: 0 }); fx.push({ k: 'chicken' }); checkGoals(s, fx); }
      else { add(p, key, 1); fx.push({ k: 'buy', item: key, n: 1 }); }
      return done(fx);
    }
    case CMD.CRAFT: {
      const r = RECIPES.find((q) => q.id === cmd.key);
      if (!r || !canAfford(s, p, r.cost)) return fail('Missing materials');
      pay(s, p, r.cost);
      add(p, r.id, 1);
      s.stats.crafted++;
      fx.push({ k: 'craft', item: r.id });
      checkGoals(s, fx);
      return done(fx);
    }
    case CMD.DELIVER: {
      const r = s.request;
      if (!r || r.done || count(p, r.id) < r.qty) return fail('Not enough for the order');
      add(p, r.id, -r.qty);
      s.gold += r.reward;
      s.earned += r.reward;
      r.done = true;
      s.hearts = Math.min(10, s.hearts + 1);
      fx.push({ k: 'deliver', reward: r.reward });
      checkGoals(s, fx);
      return done(fx);
    }
    case CMD.CAST: {
      if (p.energy < ENERGY_COST.rod) return fail('Too tired… eat something or sleep');
      p.energy = Math.max(0, p.energy - ENERGY_COST.rod);
      return done([{ k: 'cast' }]);
    }
    case CMD.CATCH: {
      if (!FISH.some((f) => f.id === cmd.item)) return fail('Unknown fish');
      add(p, cmd.item, 1);
      s.stats.fish++;
      fx.push({ k: 'catch', item: cmd.item });
      checkGoals(s, fx);
      return done(fx);
    }
    case CMD.SLEEP: {
      if (p.sleeping) return fail('Already in bed');
      p.sleeping = true;
      return done([{ k: 'sleep' }]);
    }
    case CMD.WAKE: {
      if (!p.sleeping) return fail('Already awake');
      p.sleeping = false;
      return done([{ k: 'wake' }]);
    }
    case CMD.RENAME: {
      p.name = String(cmd.text || p.name).slice(0, 16);
      return done([]);
    }
  }
  return fail('Unknown command');
}

/** Whether the host should end the day now: everyone online is in bed, or it is 2 AM. */
export function shouldEndDay(s, cfg, now, onlineIds) {
  if (minutesAt(s, cfg, now) >= DAY_END) return 'late';
  const ids = onlineIds.filter((id) => s.players[id]);
  if (ids.length && ids.every((id) => s.players[id].sleeping)) return 'sleep';
  return null;
}

export { G };

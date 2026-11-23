// ============================================================
// farm.js — the rules of the farm: the clock, energy, every tool's
// effect on a tile, harvesting, shipping, the shop, crafting,
// chickens, goals and what happens overnight. It talks to the rest
// of the app (view, sound, particles, UI) through `this.app`.
// ============================================================
import {
  CROPS, ITEMS, SEASONS, RECIPES, UPGRADES, BUILD, GOALS, TOOLS, ENERGY_COST, OBJ, CAN_CAPACITY,
  PLACEABLES, CROP_IDS, MERCHANT_LINES,
} from './data.js';
import { G, cropStage } from './world.js';
import { makeRng, clamp, formatGold } from './util.js';

const DAY_START = 6 * 60, DAY_END = 26 * 60;
const STAT_KEYS = ['planted', 'harvested', 'cleared', 'shipped', 'crafted', 'fish', 'tilled', 'watered'];

export class Farm {
  constructor(app) {
    this.app = app;
    this.cfg = app.cfg;
    this.reset();
  }

  reset() {
    const c = this.cfg;
    this.day = 1;
    this.time = DAY_START;
    this.gold = c.startingGold;
    this.earned = 0;
    this.inv = { turnip_seed: 10, carrot_seed: 5 };
    this.tools = { can: 1, hoe: 1, axe: 1, pick: 1, bed: 1 };
    this.water = CAN_CAPACITY[1];
    this.energy = this.maxEnergy();
    this.sel = 0;
    this.seedSel = 'turnip_seed';
    this.placeSel = 'sprinkler';
    this.stats = Object.fromEntries(STAT_KEYS.map((k) => [k, 0]));
    this.goals = {};
    this.chickens = [];
    this.eggs = [];
    this.hearts = 0;
    this.bin = {};
    this.weather = 'sun';
    this.request = null;
    this.lateWarned = false;
    this.ending = false;
    this.dirtySave = true;
    this.rng = makeRng((Date.now() & 0xffff) + 1);
    this.newRequest();
  }

  // ---------- derived ----------
  maxEnergy() { return this.cfg.maxEnergy + (this.tools.bed >= 2 ? 40 : 0); }
  season() { return Math.floor((this.day - 1) / this.cfg.seasonLength) % 4; }
  dayOfSeason() { return ((this.day - 1) % this.cfg.seasonLength) + 1; }
  year() { return Math.floor((this.day - 1) / (this.cfg.seasonLength * 4)) + 1; }
  hour() { return this.time / 60; }
  tool() { return TOOLS[this.sel]; }
  canCap() { return CAN_CAPACITY[this.tools.can]; }
  discount() { return Math.min(0.2, this.hearts * 0.02); }
  price(base) { return Math.max(1, Math.round(base * (1 - this.discount()))); }
  sellPrice(id) { return Math.max(1, Math.round((ITEMS[id]?.sell || 0) * this.cfg.priceMultiplier)); }
  count(id) { return this.inv[id] || 0; }
  merchantOpen() { return this.time >= 6 * 60 && this.time < 22 * 60; }

  add(id, n = 1) {
    this.inv[id] = (this.inv[id] || 0) + n;
    if (this.inv[id] <= 0) delete this.inv[id];
    this.dirtySave = true;
  }

  spendEnergy(n) {
    this.energy = Math.max(0, this.energy - n);
  }

  // ---------- clock ----------
  tick(dt) {
    if (this.ending) return;
    const rate = 1200 / (this.cfg.dayLengthMinutes * 60);
    this.time += dt * rate;
    if (this.time >= 24 * 60 && !this.lateWarned) {
      this.lateWarned = true;
      this.app.ui.toast("It's getting late…", 'bed');
      this.app.haptic('warning');
    }
    if (this.time >= DAY_END) {
      this.time = DAY_END;
      this.app.ui.toast('You collapsed from exhaustion…', 'energy');
      this.app.sleep(true);
    }
  }

  // ---------- targeting ----------
  areaFor(tool, fx, fz) {
    const lvl = this.tools[tool] || 1;
    const [dx, dz] = this.app.player.dir4;
    if (lvl <= 1 || this.app.tapTarget) return [[fx, fz]];
    if (lvl === 2) return [[fx, fz], [fx + dx, fz + dz], [fx + dx * 2, fz + dz * 2]];
    const out = [];
    const cx = fx + dx, cz = fz + dz;
    for (let z = -1; z <= 1; z++) for (let x = -1; x <= 1; x++) out.push([cx + x, cz + z]);
    return out;
  }

  // What pressing the action button would do right now (for the button icon).
  preview() {
    const app = this.app, W = app.world, p = app.player;
    if (app.fishing.active) return 'rod';
    const inter = this.interaction();
    if (inter) return inter.icon;
    const [fx, fz] = p.front();
    if (W.inb(fx, fz)) {
      const c = W.crop[W.idx(fx, fz)];
      if (c && cropStage(c) === 3) return 'hand';
    }
    const t = this.tool();
    if (t === 'seeds') return this.count(this.seedSel) > 0 ? this.seedSel : 'seeds';
    if (t === 'place') return this.count(this.placeSel) > 0 ? this.placeSel : 'place';
    return t;
  }

  interaction() {
    const app = this.app, W = app.world, p = app.player, S = W.structures;
    const px = p.pos.x, pz = p.pos.z;
    const fwd = [Math.sin(p.face), Math.cos(p.face)];
    const facing = (x, z, r) => {
      const dx = x - px, dz = z - pz, d = Math.hypot(dx, dz);
      return d < r && (d < 0.35 || (dx * fwd[0] + dz * fwd[1]) / d > 0.35);
    };
    if (facing(S.house.door.x, S.house.door.z, 1.35)) return { icon: 'bed', run: () => app.ui.confirmSleep() };
    if (facing(S.bin.point.x, S.bin.point.z, 1.45)) return { icon: 'ship', run: () => app.openShip() };
    if (facing(S.stall.point.x, S.stall.point.z, 1.7) && this.merchantOpen()) return { icon: 'shop', run: () => app.openShop() };
    if (this.tool() === 'can' && facing(S.well.point.x, S.well.point.z, 1.45)) return { icon: 'water', run: () => this.refill(S.well.point.x, S.well.point.z) };
    const [fx, fz] = p.front();
    if (W.inb(fx, fz)) {
      const o = W.obj[W.idx(fx, fz)];
      if (o && o.k === 'beehive' && o.d >= 3) return { icon: 'honey', run: () => this.collectHoney(W.idx(fx, fz)) };
    }
    const hen = app.flock.nearest(px + fwd[0] * 0.6, pz + fwd[1] * 0.6, 0.75);
    if (hen) return { icon: 'pet', run: () => this.pet(hen) };
    return null;
  }

  // ---------- the action button ----------
  primary(tile) {
    const app = this.app, p = app.player, W = app.world;
    if (app.fishing.active) { app.fishing.press(); return; }
    if (p.busy()) return;
    if (!tile) {
      const inter = this.interaction();
      if (inter) { inter.run(); return; }
    }
    const [fx, fz] = tile || p.front();
    if (!W.inb(fx, fz)) return;
    const i = W.idx(fx, fz);
    const c = W.crop[i];
    if (c && cropStage(c) === 3) { this.harvest(fx, fz); return; }
    if (tile) {
      const o = W.obj[i];
      if (o && o.k === 'beehive' && o.d >= 3) { this.collectHoney(i); return; }
    }
    this.useTool(fx, fz);
  }

  needEnergy(n) {
    if (this.energy >= n) return true;
    this.app.ui.toast('Too tired… eat something or sleep', 'energy');
    this.app.player.startAction('bump');
    this.app.haptic('error');
    return false;
  }

  useTool(fx, fz) {
    const app = this.app, W = app.world, p = app.player;
    const t = this.tool();
    const i = W.idx(fx, fz);
    const o = W.obj[i];
    switch (t) {
      case 'hoe': {
        if (!this.needEnergy(ENERGY_COST.hoe)) return;
        p.startAction('hoe', () => {
          let did = 0;
          for (const [x, z] of this.areaFor('hoe', fx, fz)) {
            if (!W.inb(x, z)) continue;
            const j = W.idx(x, z);
            const ob = W.obj[j];
            if (ob && ob.k === 'weed') { this.clearDebris(j, x, z); did++; continue; }
            if (W.isTillable(x, z)) {
              W.tilled[j] = 1;
              if (this.weather === 'rain') W.wet[j] = 1;
              this.stats.tilled++;
              app.fx.emit(x + 0.5, 0.1, z + 0.5, { n: 7, colors: ['#8a5a35', '#a8733f', '#6b4426'], speed: 1.4, up: 2.4, life: 0.5, size: 0.11 });
              did++;
            }
          }
          if (did) {
            this.spendEnergy(ENERGY_COST.hoe);
            app.sound.play('hoe');
            app.haptic('tap');
            app.view.dirty = true;
            this.dirtySave = true;
          }
        });
        return;
      }
      case 'can': {
        if (W.isWater(fx, fz)) { p.faceToward(fx, fz); this.refill(fx + 0.5, fz + 0.5); return; }
        if (this.water <= 0) {
          app.ui.toast('The watering can is empty — refill at the well or pond', 'water');
          p.startAction('bump');
          return;
        }
        if (!this.needEnergy(ENERGY_COST.can)) return;
        p.startAction('can', () => {
          let did = 0;
          for (const [x, z] of this.areaFor('can', fx, fz)) {
            if (!W.inb(x, z)) continue;
            const j = W.idx(x, z);
            if (W.tilled[j]) {
              if (!W.wet[j]) { W.wet[j] = 1; did++; this.stats.watered++; }
              app.fx.emit(x + 0.5, 0.35, z + 0.5, { n: 6, colors: ['#9fd3f2', '#5aa0c8', '#ffffff'], speed: 0.8, up: 0.6, life: 0.45, size: 0.09, gravity: 7 });
            }
          }
          app.fx.emit(fx + 0.5, 0.5, fz + 0.5, { n: 8, colors: ['#9fd3f2', '#ffffff'], speed: 0.5, up: -0.5, life: 0.4, size: 0.07, gravity: 8 });
          app.sound.play('water');
          if (did) {
            this.water = Math.max(0, this.water - 1);
            this.spendEnergy(ENERGY_COST.can);
            app.view.dirty = true;
            app.haptic({ intensity: 0.3, sharpness: 0.2 });
            this.dirtySave = true;
          }
        });
        return;
      }
      case 'axe': {
        if (!o || !['tree', 'pine', 'stump', 'branch', 'weed'].includes(o.k)) { p.startAction('axe', () => app.sound.play('chop', { vol: 0.35 })); return; }
        const cost = o.k === 'branch' || o.k === 'weed' ? 1 : ENERGY_COST.axe;
        if (!this.needEnergy(cost)) return;
        p.startAction('axe', () => this.hitObject(i, fx, fz, this.tools.axe >= 2 ? 2 : 1, cost));
        return;
      }
      case 'pick': {
        if (o && ['rock', 'boulder'].includes(o.k)) {
          if (!this.needEnergy(ENERGY_COST.pick)) return;
          p.startAction('pick', () => this.hitObject(i, fx, fz, this.tools.pick >= 2 ? 2 : 1, ENERGY_COST.pick));
          return;
        }
        if (o && PLACEABLES.includes(o.k)) {
          p.startAction('pick', () => {
            W.obj[i] = null;
            this.add(OBJ[o.k].item, 1);
            app.view.dirty = true;
            app.sound.play('pick', { vol: 0.5 });
            app.ui.float(fx + 0.5, 0.6, fz + 0.5, OBJ[o.k].item, '+1');
            app.ui.refreshToolbar();
          });
          return;
        }
        if (W.tilled[i] && !W.crop[i]) {
          p.startAction('pick', () => {
            W.tilled[i] = 0; W.wet[i] = 0;
            app.view.dirty = true;
            app.sound.play('hoe', { vol: 0.6 });
            app.fx.emit(fx + 0.5, 0.1, fz + 0.5, { n: 5, colors: ['#8a5a35', '#7cc35b'], speed: 1, up: 2, life: 0.4, size: 0.1 });
          });
          return;
        }
        p.startAction('pick', () => app.sound.play('pick', { vol: 0.3 }));
        return;
      }
      case 'rod': {
        app.fishing.tryCast();
        return;
      }
      case 'seeds': {
        const id = this.seedSel;
        if (this.count(id) <= 0) {
          const any = Object.keys(this.inv).find((k) => ITEMS[k]?.cat === 'seed');
          if (any) { this.seedSel = any; app.ui.refreshToolbar(); }
          else { app.ui.toast('No seeds — buy some at the stall', 'seeds'); return; }
        }
        if (!W.tilled[i] || W.crop[i] || W.obj[i]) {
          if (!W.tilled[i] && W.isTillable(fx, fz)) app.ui.toast('Till the soil with the hoe first', 'hoe');
          p.startAction('bump');
          return;
        }
        const sid = this.seedSel;
        p.startAction('seeds', () => {
          if (this.count(sid) <= 0 || W.crop[i]) return;
          W.crop[i] = { id: ITEMS[sid].crop, age: 0, h: false };
          this.add(sid, -1);
          this.stats.planted++;
          app.view.dirty = true;
          app.sound.play('tap', { vol: 0.8, rate: 0.8 });
          app.fx.emit(fx + 0.5, 0.15, fz + 0.5, { n: 5, colors: ['#c9a66b', '#8a5a33'], speed: 0.5, up: 1.2, life: 0.35, size: 0.07 });
          app.haptic('tick');
          this.checkGoals();
          app.ui.refreshToolbar();
        });
        return;
      }
      case 'place': {
        const id = this.placeSel;
        if (this.count(id) <= 0) {
          const any = PLACEABLES.find((k) => this.count(k) > 0);
          if (any) { this.placeSel = any; app.ui.refreshToolbar(); }
          else { app.ui.toast('Craft sprinklers and hives in the backpack', 'craft'); return; }
        }
        if (!W.canPlace(fx, fz) || W.isBorder(fx, fz)) { p.startAction('bump'); return; }
        const pid = this.placeSel;
        p.startAction('place', () => {
          if (this.count(pid) <= 0 || !W.canPlace(fx, fz)) return;
          W.obj[i] = { k: pid, hp: 1, d: 0 };
          W.tilled[i] = 0; W.wet[i] = 0;
          this.add(pid, -1);
          app.view.dirty = true;
          app.sound.play('pick', { vol: 0.4, rate: 1.4 });
          app.haptic('tap');
          app.player.unstick(W);
          app.ui.refreshToolbar();
        });
      }
    }
  }

  refill(x, z) {
    const app = this.app;
    app.player.startAction('can', () => {
      this.water = this.canCap();
      app.sound.play('splash');
      app.fx.emit(x, 0.2, z, { n: 12, colors: ['#9fd3f2', '#ffffff', '#5aa0c8'], speed: 1.2, up: 2.4, life: 0.6, size: 0.1 });
      app.ui.toast('Watering can refilled', 'water');
      app.haptic('tap');
      app.ui.refreshToolbar();
    });
  }

  clearDebris(i, x, z) {
    const app = this.app, W = app.world;
    const o = W.obj[i];
    W.obj[i] = null;
    this.stats.cleared++;
    if (o && o.k === 'weed') {
      app.fx.emit(x + 0.5, 0.25, z + 0.5, { n: 8, colors: [SEASONS[this.season()].tuft, '#7fbf4a'], speed: 1.2, up: 2, life: 0.5, size: 0.1 });
      if (this.rng() < 0.55) { this.add('fiber', 1); app.ui.float(x + 0.5, 0.5, z + 0.5, 'fiber', '+1'); }
      app.sound.play('hoe', { vol: 0.5, rate: 1.3 });
    }
    this.spendEnergy(ENERGY_COST.weed);
    app.view.dirty = true;
    this.checkGoals();
  }

  hitObject(i, x, z, dmg, cost) {
    const app = this.app, W = app.world;
    const o = W.obj[i];
    if (!o) return;
    this.spendEnergy(cost);
    const cx = x + 0.5, cz = z + 0.5;
    const wood = ['tree', 'pine', 'stump', 'branch'].includes(o.k);
    if (o.k === 'weed') { this.clearDebris(i, x, z); return; }
    app.sound.play(wood ? 'chop' : 'pick');
    app.haptic(wood ? 'tap' : { intensity: 0.75, sharpness: 0.9 });
    app.fx.emit(cx, wood && o.k !== 'branch' ? 0.6 : 0.25, cz, wood
      ? { n: 6, colors: ['#c99a5e', '#8a5a33', '#e0b77a'], speed: 1.6, up: 2.2, life: 0.5, size: 0.08 }
      : { n: 7, colors: ['#a3aab1', '#c4ccd4', '#7d858c'], speed: 1.8, up: 2.4, life: 0.5, size: 0.09 });
    o.hp -= dmg;
    if (o.k === 'tree' || o.k === 'pine') {
      app.fx.emit(cx, 1.3, cz, { n: 5, colors: [SEASONS[this.season()].leaf, SEASONS[this.season()].leaf2], speed: 0.8, up: 0.5, life: 1.1, size: 0.1, gravity: 2, drag: 1.5, jitter: 0.8 });
    }
    if (o.hp > 0) { app.view.shake(i); this.dirtySave = true; return; }
    this.stats.cleared++;
    let drop = null, n = 0;
    if (o.k === 'tree' || o.k === 'pine') {
      app.view.fell(i, o.k, app.player.pos.x <= cx ? 1 : -1);
      app.sound.play('fall');
      app.haptic('thud');
      W.obj[i] = { k: 'stump', hp: OBJ.stump.hp, d: 0 };
      drop = 'wood'; n = 4 + Math.floor(this.rng() * 3);
    } else if (o.k === 'stump') { W.obj[i] = null; drop = 'wood'; n = 2; }
    else if (o.k === 'branch') { W.obj[i] = null; drop = 'wood'; n = 1; }
    else if (o.k === 'rock') { W.obj[i] = null; drop = 'stone'; n = 1 + (this.rng() < 0.4 ? 1 : 0); }
    else if (o.k === 'boulder') {
      W.obj[i] = null; drop = 'stone'; n = 4 + Math.floor(this.rng() * 3);
      app.haptic('thud');
      app.stage.shake = 0.18;
      if (this.rng() < 0.35) { this.add('amber', 1); app.ui.float(cx, 1.0, cz, 'amber', '+1'); app.ui.toast('Found Amber!', 'amber'); }
    }
    if (drop) {
      this.add(drop, n);
      app.ui.float(cx, 0.7, cz, drop, '+' + n);
    }
    app.view.dirty = true;
    this.checkGoals();
  }

  harvest(x, z) {
    const app = this.app, W = app.world;
    const i = W.idx(x, z);
    const c = W.crop[i];
    if (!c) return;
    app.player.faceToward(x, z);
    app.player.startAction('harvest', () => {
      const cr = W.crop[i];
      if (!cr || cropStage(cr) !== 3) return;
      const def = CROPS[cr.id];
      let n = 1;
      if (def.regrow && this.rng() < 0.25) n = 2;
      this.add(cr.id, n);
      this.stats.harvested += n;
      if (def.regrow) { cr.age = def.days - def.regrow; cr.h = true; }
      else W.crop[i] = null;
      app.view.dirty = true;
      app.sound.play('harvest');
      app.haptic(def.sell >= 200 ? 'success' : 'tap');
      app.fx.emit(x + 0.5, 0.4, z + 0.5, { n: 10, colors: ['#fff6b0', '#ffffff', def.look.color], speed: 1.2, up: 2.5, life: 0.6, size: 0.12, gravity: 4 });
      app.ui.float(x + 0.5, 0.8, z + 0.5, cr.id, '+' + n);
      this.checkGoals();
      app.ui.refreshToolbar();
    });
  }

  collectHoney(i) {
    const app = this.app, W = app.world;
    const o = W.obj[i];
    if (!o || o.d < 3) return;
    const x = i % W.W, z = Math.floor(i / W.W);
    app.player.faceToward(x, z);
    app.player.startAction('harvest', () => {
      o.d = 0;
      this.add('honey', 1);
      app.sound.play('harvest', { rate: 0.9 });
      app.haptic('tap');
      app.ui.float(x + 0.5, 1.0, z + 0.5, 'honey', '+1');
    });
  }

  pet(hen) {
    const app = this.app;
    const h = hen.data;
    app.player.faceToward(Math.floor(hen.x), Math.floor(hen.z));
    app.player.startAction('pet', () => {
      if (h.petted !== this.day) { h.petted = this.day; h.happy = Math.min(10, (h.happy || 0) + 1); this.dirtySave = true; }
      hen.heart = 1.0;
      hen.state = 'idle'; hen.t = 1.5;
      app.sound.play('cluck', { rate: 1.15 });
      app.haptic('tick');
    });
  }

  pickupEggs() {
    const app = this.app, p = app.player, W = app.world;
    for (let k = this.eggs.length - 1; k >= 0; k--) {
      const e = this.eggs[k];
      const x = (e.i % W.W) + 0.5 + e.ox, z = Math.floor(e.i / W.W) + 0.5 + e.oz;
      if ((p.pos.x - x) ** 2 + (p.pos.z - z) ** 2 < 0.36) {
        this.eggs.splice(k, 1);
        const id = e.big ? 'big_egg' : 'egg';
        this.add(id, 1);
        app.sound.play('harvest', { rate: 1.2, vol: 0.7 });
        app.haptic('tick');
        app.ui.float(x, 0.5, z, id, '+1');
        app.view.setEggs(this.eggs);
      }
    }
  }

  eat(id) {
    const it = ITEMS[id];
    if (!it || !it.energy || this.count(id) <= 0) return false;
    if (this.energy >= this.maxEnergy()) { this.app.ui.toast('Already full of energy', 'energy'); return false; }
    this.add(id, -1);
    this.energy = Math.min(this.maxEnergy(), this.energy + it.energy);
    this.app.player.startAction('eat');
    this.app.sound.play('harvest', { rate: 0.7, vol: 0.6 });
    this.app.ui.float(this.app.player.pos.x, 1.3, this.app.player.pos.z, 'energy', '+' + it.energy);
    return true;
  }

  // ---------- shipping & shop ----------
  ship(id, n) {
    n = Math.min(n, this.count(id));
    if (n <= 0 || !ITEMS[id] || !ITEMS[id].sell) return 0;
    this.add(id, -n);
    this.bin[id] = (this.bin[id] || 0) + n;
    this.app.sound.play('coin', { vol: 0.6 });
    this.app.haptic('tick');
    this.app.view.binOpen = true;
    clearTimeout(this._lidT);
    this._lidT = setTimeout(() => { this.app.view.binOpen = false; }, 700);
    return n;
  }

  binValue() {
    let v = 0;
    for (const [id, n] of Object.entries(this.bin)) v += this.sellPrice(id) * n;
    return v;
  }

  canAfford(cost) {
    if ((cost.gold || 0) > this.gold) return false;
    for (const [k, v] of Object.entries(cost)) if (k !== 'gold' && this.count(k) < v) return false;
    return true;
  }

  pay(cost) {
    this.gold -= cost.gold || 0;
    for (const [k, v] of Object.entries(cost)) if (k !== 'gold') this.add(k, -v);
  }

  buySeed(id, n) {
    const crop = CROPS[id.replace('_seed', '')];
    if (!crop) return false;
    const cost = this.price(crop.seed) * n;
    if (cost > this.gold) { this.app.ui.toast('Not enough gold', 'coin'); this.app.haptic('error'); return false; }
    this.gold -= cost;
    this.add(id, n);
    if (this.count(this.seedSel) <= 0) this.seedSel = id;
    this.app.sound.play('coin');
    this.app.haptic('tap');
    return true;
  }

  upgradeCost(key) {
    const lv = this.tools[key];
    const next = UPGRADES[key].levels[lv];
    if (!next) return null;
    const c = { ...next };
    c.gold = this.price(c.gold);
    return c;
  }

  buyUpgrade(key) {
    const cost = this.upgradeCost(key);
    if (!cost || !this.canAfford(cost)) { this.app.ui.toast('Need more materials or gold', 'coin'); this.app.haptic('error'); return false; }
    this.pay(cost);
    this.tools[key]++;
    if (key === 'can') this.water = this.canCap();
    if (key === 'bed') this.energy = this.maxEnergy();
    this.app.sound.play('coin');
    this.app.haptic('success');
    this.app.ui.toast(UPGRADES[key].name + ' upgraded!', 'star');
    this.dirtySave = true;
    return true;
  }

  buildCost(key) {
    const b = BUILD[key];
    return { gold: this.price(b.gold), wood: b.wood || 0, stone: b.stone || 0 };
  }

  buy(key) {
    const app = this.app;
    const cost = this.buildCost(key);
    if (key === 'coop' && app.world.coopBuilt) return false;
    if (key === 'chicken' && (!app.world.coopBuilt || this.chickens.length >= BUILD.chicken.max)) return false;
    if (!this.canAfford(cost)) { app.ui.toast('Need more materials or gold', 'coin'); app.haptic('error'); return false; }
    this.pay(cost);
    if (key === 'coop') {
      app.world.applyCoop(true);
      app.rebuildLayout();
      app.ui.toast('The chicken coop is built!', 'coop');
      app.haptic('success');
    } else if (key === 'chicken') {
      this.chickens.push({ happy: 0, petted: 0 });
      app.flock.sync(this.chickens);
      app.ui.toast('A new chicken joined the farm', 'chicken');
      app.sound.play('cluck');
      this.checkGoals();
    } else {
      this.add(key, 1);
      if (PLACEABLES.includes(key)) this.placeSel = key;
    }
    app.sound.play('coin');
    this.dirtySave = true;
    return true;
  }

  craft(id) {
    const r = RECIPES.find((q) => q.id === id);
    if (!r || !this.canAfford(r.cost)) { this.app.ui.toast('Missing materials', 'craft'); this.app.haptic('error'); return false; }
    this.pay(r.cost);
    this.add(id, 1);
    this.placeSel = id;
    this.stats.crafted++;
    this.app.sound.play('coin', { rate: 1.2 });
    this.app.haptic('success');
    this.app.ui.toast(ITEMS[id].name + ' crafted!', id);
    this.checkGoals();
    return true;
  }

  newRequest() {
    const s = this.season();
    const pool = CROP_IDS.filter((id) => CROPS[id].season === s);
    let id = pool[Math.floor(this.rng() * pool.length)];
    if (this.chickens && this.chickens.length && this.rng() < 0.25) id = 'egg';
    else if (this.stats && this.stats.fish > 0 && this.rng() < 0.2) id = 'perch';
    const sell = ITEMS[id].sell;
    const qty = clamp(Math.round(260 / sell), 2, 8);
    const reward = Math.round((qty * sell * 2) / 10) * 10;
    this.request = { id, qty, reward, done: false };
  }

  deliver() {
    const r = this.request;
    if (!r || r.done || this.count(r.id) < r.qty) return false;
    this.add(r.id, -r.qty);
    this.gold += r.reward;
    this.earned += r.reward;
    r.done = true;
    this.hearts = Math.min(10, this.hearts + 1);
    this.app.sound.play('coin');
    this.app.haptic('success');
    this.app.ui.toast(`Juniper is delighted! +${formatGold(r.reward)}g`, 'heart');
    this.checkGoals();
    return true;
  }

  merchantLine() { return MERCHANT_LINES[(this.day + this.hearts) % MERCHANT_LINES.length]; }

  // ---------- goals ----------
  statValue(stat) {
    if (stat === 'earned') return this.earned;
    if (stat === 'chickens') return this.chickens.length;
    return this.stats[stat] || 0;
  }

  checkGoals() {
    for (const g of GOALS) {
      if (this.goals[g.id]) continue;
      if (this.statValue(g.stat) >= g.target) {
        this.goals[g.id] = 1;
        this.gold += g.reward;
        this.app.ui.toast(`Goal: ${g.name}! +${formatGold(g.reward)}g`, 'star', 3.2);
        this.app.sound.play('coin', { rate: 1.1 });
        this.app.haptic('success');
        this.dirtySave = true;
      }
    }
  }

  // ---------- overnight ----------
  endDay(passedOut) {
    const app = this.app, W = app.world;
    const lines = [];
    let income = 0;
    for (const [id, n] of Object.entries(this.bin)) {
      const v = this.sellPrice(id) * n;
      income += v;
      lines.push({ id, n, v });
      this.stats.shipped += n;
    }
    this.bin = {};
    this.gold += income;
    this.earned += income;
    const report = { day: this.day, season: this.season(), dayOfSeason: this.dayOfSeason(), lines, income, passedOut };

    // crops grow where watered
    const n = W.W * W.H;
    let grew = 0;
    for (let i = 0; i < n; i++) {
      const c = W.crop[i];
      if (c && W.wet[i]) {
        const d = CROPS[c.id].days;
        if (c.age < d) { c.age = Math.min(d, c.age + this.cfg.growthSpeed); grew++; }
      }
    }
    W.wet.fill(0);
    // hives
    for (let i = 0; i < n; i++) { const o = W.obj[i]; if (o && o.k === 'beehive') o.d = Math.min(3, (o.d || 0) + 1); }
    // chickens lay
    if (W.coopBuilt && this.chickens.length) {
      const t = W.coopTiles();
      const spots = t.yard.filter(([x, z]) => z > W.structures.coop.z + 2).map(([x, z]) => W.idx(x, z));
      for (const h of this.chickens) {
        if (this.eggs.length >= this.chickens.length * 2) break;
        const big = h.petted === this.day && this.rng() < 0.35 + (h.happy || 0) * 0.05;
        const free = spots.filter((i) => !this.eggs.some((e) => e.i === i));
        if (!free.length) break;
        this.eggs.push({ i: free[Math.floor(this.rng() * free.length)], big, ox: (this.rng() - 0.5) * 0.4, oz: (this.rng() - 0.5) * 0.4 });
      }
    }
    // the wild creeps back a little
    W.spawnDebris(this.rng, 2 + Math.floor(this.rng() * 4));

    // the new day
    const prevSeason = this.season();
    this.day++;
    this.time = DAY_START;
    this.lateWarned = false;
    const s = this.season();
    const wet = this.rng() < this.cfg.rainChance;
    this.weather = wet ? (s === 3 ? 'snow' : 'rain') : 'sun';
    if (this.weather === 'rain') for (let i = 0; i < n; i++) if (W.tilled[i]) W.wet[i] = 1;
    this.sprinklers();
    this.energy = passedOut ? Math.round(this.maxEnergy() * 0.5) : this.maxEnergy();
    this.newRequest();
    report.newSeason = s !== prevSeason ? s : -1;
    report.weather = this.weather;
    report.grew = grew;
    this.dirtySave = true;
    this.checkGoals();
    return report;
  }

  sprinklers() {
    const app = this.app, W = app.world;
    const n = W.W * W.H;
    const spray = [];
    for (let i = 0; i < n; i++) {
      const o = W.obj[i];
      if (!o || (o.k !== 'sprinkler' && o.k !== 'deluxe')) continue;
      const x = i % W.W, z = Math.floor(i / W.W);
      const r = o.k === 'deluxe' ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] : [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [dx, dz] of r) if (W.inb(x + dx, z + dz) && W.tilled[W.idx(x + dx, z + dz)]) W.wet[W.idx(x + dx, z + dz)] = 1;
      spray.push([x, z, o.k === 'deluxe']);
    }
    this.spraySpots = spray;
  }

  // ---------- save ----------
  serialize() {
    return {
      v: 1,
      day: this.day, time: Math.round(this.time), gold: this.gold, earned: this.earned,
      energy: Math.round(this.energy), inv: this.inv, tools: this.tools, water: this.water,
      sel: this.sel, seedSel: this.seedSel, placeSel: this.placeSel,
      stats: this.stats, goals: this.goals, chickens: this.chickens.slice(0, 6),
      eggs: this.eggs.slice(0, 12), hearts: this.hearts, bin: this.bin, weather: this.weather,
      request: this.request, world: this.app.world.serialize(),
    };
  }

  deserialize(s) {
    const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
    this.day = Math.max(1, Math.floor(num(s.day, 1)));
    this.time = clamp(num(s.time, DAY_START), DAY_START, DAY_END - 30);
    this.gold = Math.max(0, num(s.gold, this.cfg.startingGold));
    this.earned = Math.max(0, num(s.earned, 0));
    this.inv = {};
    for (const [k, v] of Object.entries(s.inv || {})) if (ITEMS[k] && v > 0) this.inv[k] = Math.floor(v);
    this.tools = { can: 1, hoe: 1, axe: 1, pick: 1, bed: 1 };
    for (const k of Object.keys(this.tools)) {
      const max = UPGRADES[k].levels.length;
      this.tools[k] = clamp(Math.floor(num(s.tools?.[k], 1)), 1, max);
    }
    this.water = clamp(num(s.water, this.canCap()), 0, this.canCap());
    this.energy = clamp(num(s.energy, this.maxEnergy()), 0, this.maxEnergy());
    this.sel = clamp(Math.floor(num(s.sel, 0)), 0, TOOLS.length - 1);
    this.seedSel = ITEMS[s.seedSel] ? s.seedSel : 'turnip_seed';
    this.placeSel = PLACEABLES.includes(s.placeSel) ? s.placeSel : 'sprinkler';
    this.stats = Object.fromEntries(STAT_KEYS.map((k) => [k, Math.max(0, num(s.stats?.[k], 0))]));
    this.goals = {};
    for (const g of GOALS) if (s.goals && s.goals[g.id]) this.goals[g.id] = 1;
    this.chickens = Array.isArray(s.chickens) ? s.chickens.slice(0, 6).map((h) => ({ happy: num(h?.happy, 0), petted: num(h?.petted, 0) })) : [];
    this.hearts = clamp(Math.floor(num(s.hearts, 0)), 0, 10);
    this.bin = {};
    for (const [k, v] of Object.entries(s.bin || {})) if (ITEMS[k] && v > 0) this.bin[k] = Math.floor(v);
    this.weather = ['sun', 'rain', 'snow'].includes(s.weather) ? s.weather : 'sun';
    const r = s.request;
    this.request = r && ITEMS[r.id] ? { id: r.id, qty: Math.max(1, num(r.qty, 3)), reward: num(r.reward, 100), done: !!r.done } : null;
    if (!this.request) this.newRequest();
    this.app.world.deserialize(s.world || {});
    const W = this.app.world;
    this.eggs = Array.isArray(s.eggs) ? s.eggs.filter((e) => e && W.ground[e.i] === G.YARD).map((e) => ({ i: e.i, big: !!e.big, ox: num(e.ox, 0), oz: num(e.oz, 0) })) : [];
    if (!W.coopBuilt) this.chickens = [];
    this.lateWarned = this.time >= 24 * 60;
    this.ending = false;
  }
}

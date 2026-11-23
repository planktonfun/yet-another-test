// ============================================================
// client.js — the farm as this farmer sees and plays it.
//
// Reads the predicted shared farm (session.predicted) and turns the
// action button, taps and menu buttons into commands for the
// FarmSession. A command is checked and applied at once on this
// device (client prediction) and then confirmed — or rolled back —
// by the farm's host. Every command returns a list of effects (fx);
// playFx turns them into sound, particles and toasts, for this
// farmer's own actions and for the other farmers' alike.
// ============================================================
import { CROPS, ITEMS, SEASONS, TOOLS, ENERGY_COST, OBJ, PLACEABLES, MERCHANT_LINES } from './data.js';
import { cropStage } from './world.js';
import { formatGold } from './util.js';
import {
  CMD, season, dayOfSeason, canCap, discount, price, sellPrice, merchantOpen, count, binValue, upgradeCost,
  buildCost, canAfford, statValue,
} from '../sim/rules.js';
import { minutesAt, maxEnergy } from '../sim/state.js';

/** Failures that need no message: the swing simply hits nothing. */
const QUIET = new Set(['Nothing to hoe', 'Nothing to water', 'Nothing to chop', 'Nothing to break', 'Nothing ripe here', 'Sleeping', 'Already awake', 'Already in bed']);
const TILE_CMDS = new Set([CMD.HOE, CMD.WATER, CMD.AXE, CMD.PICK, CMD.PLANT, CMD.PLACE, CMD.HARVEST, CMD.HONEY, CMD.EGG, CMD.PET]);
const NOBODY = { name: '', inv: {}, energy: 0, water: 0, sleeping: false, x: 0, z: 0, face: 0 };

/** The swing a farmer makes for an effect (used to animate the other farmers). */
const ACTION_FOR = {
  till: 'hoe', weed: 'hoe', water: 'can', refill: 'can', pickup: 'pick', untill: 'pick', plant: 'seeds',
  place: 'place', harvest: 'harvest', honey: 'harvest', pet: 'pet', eat: 'eat', cast: 'rod',
};

function reasonIcon(reason) {
  const r = reason.toLowerCase();
  if (r.includes('tired') || r.includes('energy')) return 'energy';
  if (r.includes('water')) return 'water';
  if (r.includes('gold')) return 'coin';
  if (r.includes('seed')) return 'seeds';
  if (r.includes('material') || r.includes('place')) return 'craft';
  if (r.includes('chicken') || r.includes('coop')) return 'coop';
  if (r.includes('egg')) return 'egg';
  if (r.includes('host') || r.includes('farm') || r.includes('connect')) return 'people';
  return null;
}

export class FarmClient {
  constructor(app) {
    this.app = app;
    this.sel = 0;
    this.seedSel = 'turnip_seed';
    this.placeSel = 'sprinkler';
    this.lateWarned = false;
    this.warnedDay = 0;
  }

  // ---------- the shared farm (predicted) ----------
  get session() { return this.app.session; }
  get cfg() { return this.session.cfg; }
  get s() { return this.session.predicted; }
  get me() { return this.s.players[this.session.localId] || NOBODY; }
  get day() { return this.s.day; }
  get time() { return minutesAt(this.s, this.cfg, this.session.now()); }
  get weather() { return this.s.weather; }
  get gold() { return this.s.gold; }
  get earned() { return this.s.earned; }
  get hearts() { return this.s.hearts; }
  get request() { return this.s.request; }
  get tools() { return this.s.tools; }
  get stats() { return this.s.stats; }
  get goals() { return this.s.goals; }
  get chickens() { return this.s.chickens; }
  get eggs() { return this.s.eggs; }
  get bin() { return this.s.bin; }
  get spraySpots() { return this.s.spraySpots; }
  // ---------- this farmer ----------
  get inv() { return this.me.inv; }
  get energy() { return this.me.energy; }
  get water() { return this.me.water; }
  get sleeping() { return !!this.me.sleeping; }

  maxEnergy() { return maxEnergy(this.s, this.cfg); }
  season() { return season(this.s, this.cfg); }
  dayOfSeason() { return dayOfSeason(this.s, this.cfg); }
  year() { return Math.floor((this.s.day - 1) / (this.cfg.seasonLength * 4)) + 1; }
  hour() { return this.time / 60; }
  tool() { return TOOLS[this.sel]; }
  canCap() { return canCap(this.s); }
  discount() { return discount(this.s); }
  price(base) { return price(this.s, base); }
  sellPrice(id) { return sellPrice(this.cfg, id); }
  count(id) { return count(this.me, id); }
  merchantOpen() { return merchantOpen(this.time); }
  binValue() { return binValue(this.s, this.cfg); }
  canAfford(cost) { return canAfford(this.s, this.me, cost); }
  upgradeCost(key) { return upgradeCost(this.s, key); }
  buildCost(key) { return buildCost(this.s, key); }
  statValue(stat) { return statValue(this.s, stat); }
  merchantLine() { return MERCHANT_LINES[(this.s.day + this.s.hearts) % MERCHANT_LINES.length]; }

  // ---------- sending ----------
  /** Send a command; on success its effects play at once (prediction), otherwise say why. */
  act(cmd, opts = {}) {
    const res = this.session.send(cmd);
    if (res.ok) this.app.playFx(res.fx || [], this.session.localId, true);
    else if (!opts.quiet) this.fail(res.reason || 'That did not work');
    return res;
  }

  fail(reason, bump = false) {
    if (QUIET.has(reason)) return;
    this.app.ui.toast(reason, reasonIcon(reason));
    this.app.haptic('error');
    if (bump) this.app.player.startAction('bump');
  }

  /** The host turned one of our predicted commands down: the farm has already been corrected. */
  rejected(reason, cmd) {
    if (cmd.type === CMD.JOIN) return;
    if (QUIET.has(reason) || reason === 'Egg already collected' || reason === 'No honey yet' || reason === 'Plant on empty tilled soil') {
      if (TILE_CMDS.has(cmd.type)) this.app.ui.toast('Another farmer got there first', 'people');
      return;
    }
    this.app.ui.toast(reason, reasonIcon(reason));
  }

  // ---------- clock ----------
  tick() {
    if (this.warnedDay !== this.s.day) { this.warnedDay = this.s.day; this.lateWarned = false; }
    if (!this.lateWarned && this.time >= 24 * 60) {
      this.lateWarned = true;
      this.app.ui.toast("It's getting late… farmers still up at 2 AM collapse", 'bed', 3);
      this.app.haptic('warning');
    }
  }

  // ---------- targeting ----------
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
    const [dx, dz] = p.dir4;
    switch (t) {
      case 'hoe': {
        if (!this.needEnergy(ENERGY_COST.hoe)) return;
        p.startAction('hoe', () => this.act({ type: CMD.HOE, x: fx, z: fz, dx, dz }));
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
          const res = this.act({ type: CMD.WATER, x: fx, z: fz, dx, dz });
          if (!res.ok) this.pour(fx, fz, []); // nothing dry here: just the splash
        });
        return;
      }
      case 'axe': {
        if (!o || !['tree', 'pine', 'stump', 'branch', 'weed'].includes(o.k)) { p.startAction('axe', () => app.sound.play('chop', { vol: 0.35 })); return; }
        const cost = o.k === 'branch' || o.k === 'weed' ? 1 : ENERGY_COST.axe;
        if (!this.needEnergy(cost)) return;
        p.startAction('axe', () => this.act({ type: CMD.AXE, x: fx, z: fz }));
        return;
      }
      case 'pick': {
        if (o && ['rock', 'boulder'].includes(o.k)) {
          if (!this.needEnergy(ENERGY_COST.pick)) return;
          p.startAction('pick', () => this.act({ type: CMD.PICK, x: fx, z: fz }));
          return;
        }
        if ((o && PLACEABLES.includes(o.k)) || (W.tilled[i] && !W.crop[i])) {
          p.startAction('pick', () => this.act({ type: CMD.PICK, x: fx, z: fz }));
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
        if (this.count(this.seedSel) <= 0) {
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
          if (this.count(sid) <= 0) return;
          this.act({ type: CMD.PLANT, x: fx, z: fz, item: sid }, { quiet: true });
          app.ui.refreshToolbar();
        });
        return;
      }
      case 'place': {
        if (this.count(this.placeSel) <= 0) {
          const any = PLACEABLES.find((k) => this.count(k) > 0);
          if (any) { this.placeSel = any; app.ui.refreshToolbar(); }
          else { app.ui.toast('Craft sprinklers and hives in the backpack', 'craft'); return; }
        }
        if (!W.canPlace(fx, fz) || W.isBorder(fx, fz)) { p.startAction('bump'); return; }
        const pid = this.placeSel;
        p.startAction('place', () => {
          if (this.count(pid) <= 0) return;
          this.act({ type: CMD.PLACE, x: fx, z: fz, item: pid }, { quiet: true });
          app.ui.refreshToolbar();
        });
      }
    }
  }

  refill(x, z) {
    this.app.player.startAction('can', () => this.act({ type: CMD.REFILL, x: Math.floor(x), z: Math.floor(z) }));
  }

  harvest(x, z) {
    const p = this.app.player;
    p.faceToward(x, z);
    p.startAction('harvest', () => { this.act({ type: CMD.HARVEST, x, z }, { quiet: true }); this.app.ui.refreshToolbar(); });
  }

  collectHoney(i) {
    const W = this.app.world;
    const x = i % W.W, z = Math.floor(i / W.W);
    this.app.player.faceToward(x, z);
    this.app.player.startAction('harvest', () => this.act({ type: CMD.HONEY, x, z }, { quiet: true }));
  }

  pet(hen) {
    const app = this.app;
    const k = app.flock.hens.indexOf(hen);
    if (k < 0) return;
    app.player.faceToward(Math.floor(hen.x), Math.floor(hen.z));
    app.player.startAction('pet', () => this.act({ type: CMD.PET, value: k }, { quiet: true }));
  }

  pickupEggs() {
    const p = this.app.player, W = this.app.world;
    for (const e of this.eggs.slice()) {
      const x = (e.i % W.W) + 0.5 + e.ox, z = Math.floor(e.i / W.W) + 0.5 + e.oz;
      if ((p.pos.x - x) ** 2 + (p.pos.z - z) ** 2 < 0.36) this.act({ type: CMD.EGG, value: e.i }, { quiet: true });
    }
  }

  eat(id) {
    const it = ITEMS[id];
    if (!it || !it.energy || this.count(id) <= 0) return false;
    return this.act({ type: CMD.EAT, item: id }).ok;
  }

  // ---------- shipping & shop ----------
  ship(id, n) {
    const res = this.act({ type: CMD.SHIP, item: id, qty: Math.min(999, n) }, { quiet: true });
    return res.ok ? res.fx.find((f) => f.k === 'ship')?.n || 0 : 0;
  }

  buySeed(id, n) {
    const ok = this.act({ type: CMD.BUY_SEED, item: id, qty: n }).ok;
    if (ok && this.count(this.seedSel) <= 0) this.seedSel = id;
    return ok;
  }

  buyUpgrade(key) { return this.act({ type: CMD.UPGRADE, key }).ok; }

  buy(key) {
    const ok = this.act({ type: CMD.BUY, key }).ok;
    if (ok && PLACEABLES.includes(key)) this.placeSel = key;
    return ok;
  }

  craft(id) {
    const ok = this.act({ type: CMD.CRAFT, key: id }).ok;
    if (ok) this.placeSel = id;
    return ok;
  }

  deliver() { return this.act({ type: CMD.DELIVER }).ok; }

  // ---------- effects ----------
  /** Particles for watering (tiles that got wet, plus the splash in front). */
  pour(x, z, tiles) {
    const fx = this.app.fx;
    for (const [tx, tz] of tiles) fx.emit(tx + 0.5, 0.35, tz + 0.5, { n: 6, colors: ['#9fd3f2', '#5aa0c8', '#ffffff'], speed: 0.8, up: 0.6, life: 0.45, size: 0.09, gravity: 7 });
    fx.emit(x + 0.5, 0.5, z + 0.5, { n: 8, colors: ['#9fd3f2', '#ffffff'], speed: 0.5, up: -0.5, life: 0.4, size: 0.07, gravity: 8 });
    this.app.sound.play('water');
  }

  /**
   * Play what a command did. `local` is true for this farmer's own actions (full feedback);
   * the other farmers' actions show particles and sounds near them, and their rig swings.
   */
  play(list, byId, local, actor) {
    const app = this.app, W = app.world;
    const near = (x, z) => {
      const d = Math.hypot(x + 0.5 - app.player.pos.x, z + 0.5 - app.player.pos.z);
      return local ? 1 : Math.max(0, 1 - d / 16);
    };
    const sound = (name, opts = {}, x, z) => {
      const v = x === undefined ? (local ? 1 : 0.6) : near(x, z);
      if (v > 0.03) app.sound.play(name, { ...opts, vol: (opts.vol ?? 1) * v });
    };
    const haptic = (h) => { if (local) app.haptic(h); };
    const seasonNow = SEASONS[this.season()];
    let swung = false;
    let tilled = 0;
    for (const f of list) {
      if (actor && !swung) {
        const kind = f.k === 'hit' ? (f.wood ? 'axe' : 'pick') : ACTION_FOR[f.k];
        if (kind) { swung = true; actor.swing(kind); }
      }
      switch (f.k) {
        case 'till':
          app.fx.emit(f.x + 0.5, 0.1, f.z + 0.5, { n: 7, colors: ['#8a5a35', '#a8733f', '#6b4426'], speed: 1.4, up: 2.4, life: 0.5, size: 0.11 });
          if (!tilled++) { sound('hoe', {}, f.x, f.z); haptic('tap'); }
          break;
        case 'weed':
          app.fx.emit(f.x + 0.5, 0.25, f.z + 0.5, { n: 8, colors: [seasonNow.tuft, '#7fbf4a'], speed: 1.2, up: 2, life: 0.5, size: 0.1 });
          sound('hoe', { vol: 0.5, rate: 1.3 }, f.x, f.z);
          break;
        case 'water':
          this.pourAt(f, local);
          if (local) haptic({ intensity: 0.3, sharpness: 0.2 });
          break;
        case 'refill':
          sound('splash', {}, f.x, f.z);
          app.fx.emit(f.x + 0.5, 0.2, f.z + 0.5, { n: 12, colors: ['#9fd3f2', '#ffffff', '#5aa0c8'], speed: 1.2, up: 2.4, life: 0.6, size: 0.1 });
          if (local) { app.ui.toast('Watering can refilled', 'water'); haptic('tap'); }
          break;
        case 'hit': {
          const cx = f.x + 0.5, cz = f.z + 0.5;
          sound(f.wood ? 'chop' : 'pick', {}, f.x, f.z);
          haptic(f.wood ? 'tap' : { intensity: 0.75, sharpness: 0.9 });
          app.fx.emit(cx, f.wood && f.kind !== 'branch' ? 0.6 : 0.25, cz, f.wood
            ? { n: 6, colors: ['#c99a5e', '#8a5a33', '#e0b77a'], speed: 1.6, up: 2.2, life: 0.5, size: 0.08 }
            : { n: 7, colors: ['#a3aab1', '#c4ccd4', '#7d858c'], speed: 1.8, up: 2.4, life: 0.5, size: 0.09 });
          if (f.kind === 'tree' || f.kind === 'pine') {
            app.fx.emit(cx, 1.3, cz, { n: 5, colors: [seasonNow.leaf, seasonNow.leaf2], speed: 0.8, up: 0.5, life: 1.1, size: 0.1, gravity: 2, drag: 1.5, jitter: 0.8 });
          }
          break;
        }
        case 'shake': app.view.shake(W.idx(f.x, f.z)); break;
        case 'fell': {
          const ax = local ? app.player.pos.x : actor ? actor.pos.x : f.x;
          app.view.fell(W.idx(f.x, f.z), f.kind, ax <= f.x + 0.5 ? 1 : -1);
          sound('fall', {}, f.x, f.z);
          haptic('thud');
          break;
        }
        case 'boulder':
          haptic('thud');
          if (local) app.stage.shake = 0.18;
          break;
        case 'drop':
          if (local) app.ui.float(f.x + 0.5, 0.7, f.z + 0.5, f.item, '+' + f.n);
          break;
        case 'toast':
          if (local) app.ui.toast(f.text, f.icon);
          break;
        case 'untill':
          sound('hoe', { vol: 0.6 }, f.x, f.z);
          app.fx.emit(f.x + 0.5, 0.1, f.z + 0.5, { n: 5, colors: ['#8a5a35', '#7cc35b'], speed: 1, up: 2, life: 0.4, size: 0.1 });
          break;
        case 'pickup':
          sound('pick', { vol: 0.5 }, f.x, f.z);
          if (local) app.ui.float(f.x + 0.5, 0.6, f.z + 0.5, f.item, '+1');
          break;
        case 'plant':
          sound('tap', { vol: 0.8, rate: 0.8 }, f.x, f.z);
          app.fx.emit(f.x + 0.5, 0.15, f.z + 0.5, { n: 5, colors: ['#c9a66b', '#8a5a33'], speed: 0.5, up: 1.2, life: 0.35, size: 0.07 });
          haptic('tick');
          break;
        case 'place':
          sound('pick', { vol: 0.4, rate: 1.4 }, f.x, f.z);
          haptic('tap');
          if (local) app.player.unstick(W);
          break;
        case 'harvest': {
          const def = CROPS[f.item];
          sound('harvest', {}, f.x, f.z);
          haptic(f.big ? 'success' : 'tap');
          app.fx.emit(f.x + 0.5, 0.4, f.z + 0.5, { n: 10, colors: ['#fff6b0', '#ffffff', def.look.color], speed: 1.2, up: 2.5, life: 0.6, size: 0.12, gravity: 4 });
          if (local) app.ui.float(f.x + 0.5, 0.8, f.z + 0.5, f.item, '+' + f.n);
          break;
        }
        case 'honey':
          sound('harvest', { rate: 0.9 }, f.x, f.z);
          haptic('tap');
          break;
        case 'pet': {
          const hen = app.flock.hens[f.hen];
          if (hen) {
            hen.heart = 1.0;
            hen.state = 'idle'; hen.t = 1.5;
            sound('cluck', { rate: 1.15 }, Math.floor(hen.x), Math.floor(hen.z));
          }
          haptic('tick');
          break;
        }
        case 'egg':
          sound('harvest', { rate: 1.2, vol: 0.7 }, Math.floor(f.x), Math.floor(f.z));
          haptic('tick');
          if (local) app.ui.float(f.x, 0.5, f.z, f.item, '+1');
          break;
        case 'eat':
          if (local) {
            app.player.startAction('eat');
            app.sound.play('harvest', { rate: 0.7, vol: 0.6 });
            app.ui.float(app.player.pos.x, 1.3, app.player.pos.z, 'energy', '+' + f.energy);
          }
          break;
        case 'ship':
          if (local) {
            app.sound.play('coin', { vol: 0.6 });
            haptic('tick');
          }
          app.view.binOpen = true;
          clearTimeout(this._lidT);
          this._lidT = setTimeout(() => { app.view.binOpen = false; }, 700);
          break;
        case 'buy':
          if (local) { app.sound.play('coin'); haptic('tap'); }
          break;
        case 'upgrade':
          if (local) { app.sound.play('coin'); haptic('success'); app.ui.toast(f.name + ' upgraded!', 'star'); }
          else app.ui.toast(`${this.nameOf(byId)} upgraded the ${f.name}`, 'star');
          break;
        case 'coop':
          app.ui.toast(local ? 'The chicken coop is built!' : `${this.nameOf(byId)} built the chicken coop!`, 'coop');
          if (local) { app.sound.play('coin'); haptic('success'); }
          break;
        case 'chicken':
          app.ui.toast(local ? 'A new chicken joined the farm' : `${this.nameOf(byId)} bought a chicken`, 'chicken');
          app.sound.play('cluck', { vol: local ? 1 : 0.6 });
          if (local) app.sound.play('coin');
          break;
        case 'craft':
          if (local) { app.sound.play('coin', { rate: 1.2 }); haptic('success'); app.ui.toast(ITEMS[f.item].name + ' crafted!', f.item); }
          break;
        case 'deliver':
          if (local) { app.sound.play('coin'); haptic('success'); }
          app.ui.toast(local ? `Juniper is delighted! +${formatGold(f.reward)}g` : `${this.nameOf(byId)} filled Juniper's order! +${formatGold(f.reward)}g`, 'heart');
          break;
        case 'goal':
          app.ui.toast(`Goal: ${f.name}! +${formatGold(f.reward)}g`, 'star', 3.2);
          app.sound.play('coin', { rate: 1.1, vol: local ? 1 : 0.7 });
          haptic('success');
          break;
        case 'catch':
          if (!local && actor) {
            app.ui.float(actor.pos.x, 1.6, actor.pos.z, f.item, ITEMS[f.item].name);
            sound('catch', { vol: 0.7 }, Math.floor(actor.pos.x), Math.floor(actor.pos.z));
          }
          break;
        case 'join':
          if (!local) app.ui.toast(`${f.name} joined the farm`, 'people');
          break;
        case 'sleep':
          if (!local) app.ui.toast(`${this.nameOf(byId)} went to bed`, 'bed');
          break;
        case 'day_end':
          app.onDayEnd(f.report);
          break;
      }
    }
  }

  pourAt(f, local) {
    const tiles = f.tiles || [];
    this.pour(f.x, f.z, tiles);
    if (!local) this.app.sound.play('water', { vol: 0.4 });
  }

  nameOf(id) {
    return this.s.players[id]?.name || 'A farmer';
  }
}

export { OBJ };

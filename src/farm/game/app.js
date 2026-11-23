// ============================================================
// app.js — boots the game and runs the frame loop. Wires the
// renderer, world, view, characters, input, UI, audio and the farm
// rules together, and owns the screen flow: loading → title → play
// (with the nightly sleep → summary → morning cycle) or edit mode.
// ============================================================
import { readConfig } from './config.js';
import { TOOLS, ITEMS, CROPS, PLACEABLES } from './data.js';
import { World, cropStage, G } from './world.js';
import { Stage, VIEW_W, VIEW_H } from './stage.js';
import { FarmView } from './view.js';
import { Particles, Weather } from './particles.js';
import { Player } from './player.js';
import { Merchant, Flock } from './npc.js';
import { Sound } from './audio.js';
import { UI } from './ui.js';
import { Input } from './input.js';
import { Farm } from './farm.js';
import { Fishing } from './fishing.js';
import { Editor } from './editor.js';
import { SHARED, buildCursor } from './models.js';
import { clamp, el } from './util.js';

export class App {
  constructor(mode) {
    this.mode = mode === 'edit' ? 'edit' : 'play';
    this.cfg = readConfig();
    this.touch = safe(() => window.lib.shouldUseTouchControls(), false);
    this.settings = { music: 0.7, sfx: 0.9, haptics: true, quality: 'high' };
    this.listeners = [];

    // the 720×1280 frame, scaled to fit whatever window we are given
    const host = document.getElementById('game') || document.body;
    this.el = el('div', 'app');
    host.append(this.el);
    this.fit = () => {
      const s = Math.min(window.innerWidth / VIEW_W, window.innerHeight / VIEW_H) || 1;
      const x = (window.innerWidth - VIEW_W * s) / 2, y = (window.innerHeight - VIEW_H * s) / 2;
      this.el.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
    };
    this.fit();
    this.on(window, 'resize', this.fit);

    this.stage = new Stage(this.el, this.settings.quality);
    this.world = new World(this.cfg);
    this.world.newFarm(this.cfg.worldSeed, this.cfg.debrisDensity);
    this.view = new FarmView(this.stage, this.world, this.cfg, 0);
    this.fx = new Particles(this.stage.scene);
    this.weather = new Weather(this.stage.scene, this.fx);
    this.player = new Player(this.stage.scene, this.cfg.colors);
    this.merchant = new Merchant(this.stage.scene);
    this.merchant.setStall(this.world.structures.stall);
    this.flock = new Flock(this.stage.scene, this.fx);
    this.sound = new Sound(this.settings);
    this.ui = new UI(this, this.el, this.touch);
    this.farm = new Farm(this);
    this.fishing = new Fishing(this);
    this.cursor = buildCursor();
    this.stage.scene.add(this.cursor);
    this.input = new Input(this.el, this.ui.touchLayer, {
      touch: this.touch,
      onAction: (d) => this.actionDown(d, true),
      onKey: (c, e) => this.onKey(c, e),
      onTap: (x, y) => this.onTap(x, y),
      onJoy: (j) => this.ui.setJoy(j),
      onWheel: (dy) => this.onWheel(dy),
      onPinch: (k) => this.zoomBy(k),
      onAnyPointer: () => this.sound.unlock(),
    });
    this.ui.setJoy(this.input.joy);

    this.state = 'loading';
    this.time = 0;
    this.actionHeld = false;
    this.walkTarget = null;
    this.saveTimer = 0;
    this.hudTimer = 0;
    this.sparkTimer = 0;
    this.smokeTimer = 0;
    this.frameAvg = 16;
    this.adaptCooldown = 3;
    this.placePlayerAtDoor();
    this.applyDay();
    this.view.sync();
    this.stage.setFocus(this.player.pos.x, this.player.pos.z, true);

    this.registerParameters();
    this.on(document, 'visibilitychange', () => {
      const hidden = document.visibilityState === 'hidden';
      this.sound.suspend(hidden);
      if (hidden && this.state === 'play') this.save();
    });
    this.on(window, 'pagehide', () => { if (this.state === 'play') this.save(); });

    this.last = performance.now();
    this.loopFn = (t) => this.loop(t);
    this.raf = requestAnimationFrame(this.loopFn);

    if (this.mode === 'edit') this.startEdit();
    else this.boot();
  }

  on(t, ev, fn) { t.addEventListener(ev, fn); this.listeners.push([t, ev, fn]); }

  haptic(p) {
    if (!this.settings.haptics) return;
    try { lib.haptics.play(p); } catch (e) { /* no haptics here */ }
  }

  // ---------- boot / title ----------
  async boot() {
    let state = null;
    try {
      const res = await Promise.race([window.lib.getUserGameState(), new Promise((r) => setTimeout(() => r(null), 5000))]);
      state = res && res.state && res.state.v ? res.state : null;
    } catch (e) { state = null; }
    this.savedState = state;
    if (state) {
      try {
        if (state.settings) Object.assign(this.settings, pickSettings(state.settings));
        if (this.settings.quality !== this.stage.quality) this.stage.setQuality(this.settings.quality);
        this.farm.deserialize(state);
        this.rebuildLayout();
        this.flock.sync(this.farm.chickens);
      } catch (e) {
        safe(() => window.lib.log('save load failed: ' + e.message));
        this.savedState = null;
        this.farm.reset();
        this.world.newFarm(this.cfg.worldSeed, this.cfg.debrisDensity);
        this.rebuildLayout();
      }
    }
    this.applyDay();
    this.placePlayerAtDoor();
    this.view.sync();
    this.state = 'title';
    this.stage.camMode = 'orbit';
    this.ui.showTitle(!!this.savedState);
  }

  startPlay(fresh) {
    if (this.state === 'play') return;
    this.sound.unlock();
    if (fresh || !this.savedState) {
      this.farm.reset();
      this.world.applyCoop(false);
      this.world.newFarm(this.cfg.worldSeed, this.cfg.debrisDensity);
      this.rebuildLayout();
      this.flock.sync([]);
      this.view.setEggs([]);
      safe(() => window.lib.deleteUserGameState().catch(() => {}));
      this.applyDay();
      setTimeout(() => this.ui.toast('Welcome to Sunpatch Acres!', 'sun', 3), 600);
      setTimeout(() => this.ui.toast('Till, plant and water — tap ⓘ in the menu for help', 'hoe', 3.4), 1400);
    }
    this.savedState = this.savedState || {};
    this.placePlayerAtDoor();
    this.ui.hideTitle();
    this.ui.showHud(true);
    this.state = 'play';
    this.stage.camMode = 'follow';
    this.stage.setFocus(this.player.pos.x, this.player.pos.z, true);
    this.ui.refreshToolbar();
    this.ui.update(this.farm, true);
    this.updateMusic();
    this.farm.dirtySave = true;
    this.save();
  }

  async quitToTitle() {
    this.ui.close(true);
    this.fishing.end('reel');
    await this.save();
    this.savedState = this.farm.serialize();
    this.state = 'title';
    this.stage.camMode = 'orbit';
    this.ui.showHud(false);
    this.cursor.visible = false;
    this.ui.showTitle(true);
  }

  startEdit() {
    this.state = 'edit';
    this.stage.camMode = 'overview';
    this.input.enabled = false;
    this.editor = new Editor(this);
    this.ui.showHud(true);
    this.ui.hideTitle();
    this.el.classList.add('editing');
    this.ui.showEditPill(true, '');
    this.cursor.visible = false;
  }

  // ---------- config ----------
  registerParameters() {
    const set = (path, v) => {
      const g = window.gameConfig || (window.gameConfig = {});
      const parts = path.split('.');
      if (parts.length === 1) g[path] = v;
      else g[parts[0]] = { ...(g[parts[0]] || {}), [parts[1]]: v };
      this.onConfigChanged(path);
    };
    const p = (key, type, extra = {}) => ({ key, type, ...extra, onChange: (v) => set(key, v) });
    safe(() => window.lib.showGameParameters({
      name: 'Farm Settings',
      params: {
        'Day length (minutes)': p('dayLengthMinutes', 'slider', { min: 3, max: 20, step: 1 }),
        'Starting gold': p('startingGold', 'slider', { min: 0, max: 5000, step: 50 }),
        'Crop growth speed': p('growthSpeed', 'slider', { min: 0.5, max: 3, step: 0.25 }),
        'Sell price multiplier': p('priceMultiplier', 'slider', { min: 0.5, max: 3, step: 0.1 }),
        'Rain chance': p('rainChance', 'slider', { min: 0, max: 0.8, step: 0.05 }),
        'Max energy': p('maxEnergy', 'slider', { min: 50, max: 300, step: 10 }),
        'Walk speed': p('walkSpeed', 'slider', { min: 2, max: 7, step: 0.5 }),
        'Days per season': p('seasonLength', 'slider', { min: 3, max: 28, step: 1 }),
        'Wild debris amount': p('debrisDensity', 'slider', { min: 0, max: 1, step: 0.05 }),
        'World seed': p('worldSeed', 'number'),
        'Shirt color': p('colors.shirt', 'color'),
        'Overalls color': p('colors.overalls', 'color'),
        'Hat color': p('colors.hat', 'color'),
        'Roof color': p('colors.roof', 'color'),
      },
    }));
  }

  onConfigChanged(path) {
    const old = this.cfg;
    this.cfg = readConfig();
    this.farm.cfg = this.cfg;
    this.world.cfg = this.cfg;
    this.view.cfg = this.cfg;
    if (path.startsWith('colors.')) {
      this.player.setColors(this.cfg.colors);
      if (path === 'colors.roof') this.view.buildStructures();
      return;
    }
    if (this.state === 'edit' && (path === 'worldSeed' || path === 'debrisDensity' || path === 'seasonLength')) {
      this.rebuildWorldFromLayout();
    }
    if (path === 'maxEnergy' && this.state !== 'play') this.farm.energy = this.farm.maxEnergy();
    void old;
  }

  rebuildWorldFromLayout() {
    this.world.cfg = this.cfg;
    const keepCoop = this.world.coopBuilt;
    this.world.buildTerrain();
    this.world.newFarm(this.cfg.worldSeed, this.cfg.debrisDensity);
    this.world.applyCoop(keepCoop);
    this.rebuildLayout();
  }

  // After terrain or buildings change: redraw ground, buildings, NPC spots.
  rebuildLayout() {
    this.view.buildStructures();
    this.view.drawGround();
    this.view.buildDecor();
    this.view.dirty = true;
    this.merchant.setStall(this.world.structures.stall);
    this.flock.setYard(this.world);
    this.view.setEggs(this.farm.eggs);
    this.player.unstick(this.world);
  }

  applyDay() {
    this.view.setSeason(this.farm.season());
    this.weather.set(this.farm.weather);
    this.sound.setRain(this.farm.weather === 'rain');
    this.view.dirty = true;
  }

  placePlayerAtDoor() {
    const f = this.world.structures.house.front;
    this.player.place(f[0] + 0.5, f[1] + 0.55, true);
    this.player.unstick(this.world);
  }

  // ---------- saving ----------
  async save() {
    if (this.mode !== 'play' || this.state !== 'play') return;
    const state = this.farm.serialize();
    state.settings = { ...this.settings };
    try {
      await window.lib.saveUserGameState(state);
      this.farm.dirtySave = false;
    } catch (e) { safe(() => window.lib.log('save failed: ' + (e && e.message))); }
  }

  postScore() {
    const score = Math.floor(this.farm.earned);
    if (score <= 0) return;
    try { window.lib.addPlayerScoreToLeaderboard(score, 10).catch(() => {}); } catch (e) { /* not signed in */ }
  }

  // ---------- sleeping ----------
  sleep(passedOut) {
    if (this.sleeping || this.state !== 'play') return;
    this.sleeping = true;
    this.farm.ending = true;
    this.actionHeld = false;
    this.walkTarget = null;
    if (this.fishing.active) this.fishing.end('reel');
    this.ui.close(true);
    this.ui.closeConfirm();
    this.ui.fade(true, true);
    this.sound.play('sleep');
    this.sound.setMusic(null);
    this.haptic('success');
    setTimeout(() => {
      if (this.destroyed) return;
      const report = this.farm.endDay(passedOut);
      this.applyDay();
      this.placePlayerAtDoor();
      this.flock.sync(this.farm.chickens);
      this.view.setEggs(this.farm.eggs);
      this.view.sync();
      this.stage.setFocus(this.player.pos.x, this.player.pos.z, true);
      this.save();
      this.postScore();
      this.ui.open('summary', { report });
      this.ui.update(this.farm, true);
      this.ui.refreshToolbar();
      this.ui.fade(false, true);
    }, 1500);
  }

  wakeUp() {
    this.sleeping = false;
    this.farm.ending = false;
    this.sound.play('rooster');
    this.updateMusic(true);
    for (const [x, z, deluxe] of this.farm.spraySpots || []) {
      for (let a = 0; a < (deluxe ? 8 : 4); a++) {
        const ang = (a / (deluxe ? 8 : 4)) * Math.PI * 2;
        this.fx.emit(x + 0.5, 0.45, z + 0.5, { n: 4, colors: ['#9fd3f2', '#ffffff'], speed: 0.2, up: 2, vx: Math.cos(ang) * 2, vz: Math.sin(ang) * 2, life: 0.7, size: 0.08, gravity: 6, drag: 0.5 });
      }
    }
  }

  // ---------- panels ----------
  onPanel(open, name) {
    this.actionHeld = false;
    this.ui.actionBtn.classList.remove('down');
    if (!open && name === 'summary') this.wakeUp();
    if (!open) this.ui.refreshToolbar();
  }

  openShip() { this.view.binOpen = true; this.ui.open('ship'); setTimeout(() => { this.view.binOpen = false; }, 600); }
  openShop() { this.ui.open('shop'); }
  openBag() { if (this.ui.panel && this.ui.panel.name === 'bag') this.ui.close(); else this.ui.open('bag'); }
  openMenu() { this.ui.open('menu'); }

  // ---------- controls ----------
  selectTool(i, fromUI = false) {
    if (this.state !== 'play') return;
    const farm = this.farm;
    const t = TOOLS[i];
    if (fromUI && i === farm.sel && (t === 'seeds' || t === 'place')) {
      if (this.ui.picker.classList.contains('hidden')) this.ui.showPicker(t);
      else this.ui.hidePicker();
      return;
    }
    if (i !== farm.sel && this.fishing.active) this.fishing.end('reel');
    farm.sel = i;
    this.ui.hidePicker();
    this.ui.refreshToolbar();
    this.sound.play('tap', { vol: 0.6 });
    this.haptic('tick');
    if (fromUI && (t === 'seeds' || t === 'place') && farm.count(t === 'seeds' ? farm.seedSel : farm.placeSel) <= 0) this.ui.showPicker(t);
  }

  pickItem(id) {
    const farm = this.farm;
    if (ITEMS[id].cat === 'seed') { farm.seedSel = id; farm.sel = TOOLS.indexOf('seeds'); }
    else if (PLACEABLES.includes(id)) { farm.placeSel = id; farm.sel = TOOLS.indexOf('place'); }
    this.ui.refreshToolbar();
  }

  actionDown(down, fromKey = false) {
    if (this.state === 'title' && down && fromKey) { this.startPlay(false); return; }
    if (this.state !== 'play') return;
    if (down && !this.actionHeld) {
      this.actionHeld = true;
      this.repeatDelay = 0.35;
      if (!this.ui.isOpen() && !this.sleeping) { this.walkTarget = null; this.farm.primary(); }
    } else if (!down) {
      this.actionHeld = false;
    }
  }

  onKey(code, e) {
    if (this.ui.confirmBox) { if (code === 'Escape') this.ui.closeConfirm(); return; }
    if (this.ui.panel) {
      if (code === 'Escape' || (code === 'KeyI' && this.ui.panel.name === 'bag') || (code === 'KeyM' && this.ui.panel.name === 'menu')) {
        if (this.ui.panel.name !== 'summary') this.ui.close();
      }
      if ((code === 'Enter' || code === 'Space') && this.ui.panel.name === 'summary') this.ui.close();
      return;
    }
    if (this.state !== 'play' || this.sleeping) return;
    if (code.startsWith('Digit')) {
      const i = +code.slice(5) - 1;
      if (i >= 0 && i < TOOLS.length) this.selectTool(i, true);
    } else if (code === 'KeyI' || code === 'KeyB' || code === 'Tab') this.openBag();
    else if (code === 'Escape' || code === 'KeyM') this.openMenu();
    else if (code === 'Minus' || code === 'NumpadSubtract') this.zoomBy(1.12);
    else if (code === 'Equal' || code === 'NumpadAdd') this.zoomBy(1 / 1.12);
    else if (code === 'KeyQ') this.selectTool((this.farm.sel + TOOLS.length - 1) % TOOLS.length);
    else if (code === 'KeyR') this.selectTool((this.farm.sel + 1) % TOOLS.length);
    void e;
  }

  onWheel(dy) {
    if (this.state !== 'play' || this.ui.isOpen()) return;
    this.zoomBy(dy > 0 ? 1.08 : 1 / 1.08);
  }

  zoomBy(k) { this.stage.zoom = clamp(this.stage.zoom * k, 13, 30); }

  onTap(sx, sy) {
    if (this.state !== 'play' || this.ui.isOpen() || this.sleeping) return;
    this.ui.hidePicker();
    if (this.fishing.active) { this.fishing.press(); return; }
    const g = this.stage.pickGround(sx, sy);
    if (!g) return;
    const W = this.world, S = W.structures, p = this.player;
    const tx = Math.floor(g.x), tz = Math.floor(g.z);
    if (!W.inb(tx, tz)) return;
    // tapped a building → walk over and use it
    const inRect = (s) => tx >= s.x && tx < s.x + s.w && tz >= s.z && tz < s.z + s.d;
    let goal = null;
    if (inRect(S.house)) goal = { x: S.house.door.x, z: S.house.door.z + 0.5, run: () => this.ui.confirmSleep() };
    else if (inRect(S.bin)) goal = { x: S.bin.point.x, z: S.bin.point.z + 0.95, run: () => this.openShip() };
    else if (inRect(S.stall) && this.farm.merchantOpen()) goal = { x: S.stall.point.x, z: S.stall.point.z + 0.5, run: () => this.openShop() };
    else if (inRect(S.well) && this.farm.tool() === 'can') goal = { x: S.well.point.x, z: S.well.point.z + 0.95, run: () => this.farm.refill(S.well.point.x, S.well.point.z) };
    if (goal) { this.walkTarget = { ...goal, reach: 0.45, t: 0, stuck: 0 }; return; }
    const d = Math.hypot(tx + 0.5 - p.pos.x, tz + 0.5 - p.pos.z);
    const [ptx, ptz] = p.tile();
    const adjacent = Math.abs(tx - ptx) <= 1 && Math.abs(tz - ptz) <= 1 && !(tx === ptx && tz === ptz);
    if (adjacent && d < 1.75) {
      p.faceToward(tx, tz);
      if (W.isWater(tx, tz) && this.farm.tool() === 'rod') { this.fishing.tryCast(); return; }
      this.farm.primary([tx, tz]);
      return;
    }
    const act = this.tileUseful(tx, tz);
    this.walkTarget = { x: tx + 0.5, z: tz + 0.5, tile: [tx, tz], act, reach: act ? 1.15 : 0.15, t: 0, stuck: 0 };
  }

  // Would the current tool (or a harvest) do something on this tile?
  tileUseful(x, z) {
    const W = this.world, farm = this.farm, i = W.idx(x, z);
    const c = W.crop[i], o = W.obj[i], t = farm.tool();
    if (c && cropStage(c) === 3) return true;
    if (o && o.k === 'beehive' && o.d >= 3) return true;
    switch (t) {
      case 'hoe': return W.isTillable(x, z) || (o && o.k === 'weed');
      case 'can': return W.isWater(x, z) || (W.tilled[i] && !W.wet[i]);
      case 'axe': return !!(o && ['tree', 'pine', 'stump', 'branch', 'weed'].includes(o.k));
      case 'pick': return !!(o && ['rock', 'boulder', ...PLACEABLES].includes(o.k));
      case 'seeds': return W.tilled[i] && !c && !o && farm.count(farm.seedSel) > 0;
      case 'place': return W.canPlace(x, z) && farm.count(farm.placeSel) > 0;
      case 'rod': return W.isWater(x, z);
    }
    return false;
  }

  updateWalkTarget(dt) {
    const wt = this.walkTarget, p = this.player;
    if (!wt) return null;
    wt.t += dt;
    const dx = wt.x - p.pos.x, dz = wt.z - p.pos.z;
    const d = Math.hypot(dx, dz);
    let arrived = d <= wt.reach;
    if (wt.tile && wt.act) {
      const [ptx, ptz] = p.tile();
      const [tx, tz] = wt.tile;
      const adj = Math.abs(tx - ptx) + Math.abs(tz - ptz) === 1;
      if (adj) arrived = true;
    }
    if (arrived || wt.t > 8) {
      this.walkTarget = null;
      if (!arrived) return null;
      if (wt.run) { wt.run(); return null; }
      if (wt.act) {
        p.faceToward(wt.tile[0], wt.tile[1]);
        if (this.world.isWater(wt.tile[0], wt.tile[1]) && this.farm.tool() === 'rod') this.fishing.tryCast();
        else this.farm.primary(wt.tile);
      }
      return null;
    }
    return { x: dx / d, z: dz / d };
  }

  // ---------- frame loop ----------
  loop(now) {
    this.raf = requestAnimationFrame(this.loopFn);
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (!(dt > 0)) dt = 0.016;
    this.frameAvg += (Math.min(dt, 0.25) * 1000 - this.frameAvg) * 0.05;
    dt = Math.min(dt, 0.11);
    this.time += dt;
    SHARED.uTime.value = this.time;
    this.adaptCooldown -= dt;
    if (this.adaptCooldown <= 0) {
      this.adaptCooldown = 2;
      this.stage.adapt(this.frameAvg);
    }
    this.fx.setScale(this.stage.renderer.getPixelRatio(), this.stage.camera.fov);

    const farm = this.farm, p = this.player;
    if (this.state === 'play') this.updatePlay(dt);
    else if (this.state === 'edit' && this.editor) this.editor.update(this.time);
    else p.update(dt);

    const hour = farm.hour();
    if (this.state !== 'play') this.stage.focus.set(this.world.W / 2, 0, this.world.H / 2);
    this.stage.setTime(this.state === 'title' ? 9.5 : this.state === 'edit' ? 11 : hour, farm.weather);
    this.view.setNight(this.stage.night);
    this.stage.lantern.position.set(p.pos.x, 1.6, p.pos.z + 0.4);
    if (this.state === 'play') this.stage.setFocus(p.pos.x, p.pos.z);
    this.stage.updateCamera(dt);
    this.merchant.update(dt, p, farm.merchantOpen());
    this.flock.update(dt, this.state === 'play' ? this.stage.night : 0, (h) => {
      if ((h.x - p.pos.x) ** 2 + (h.z - p.pos.z) ** 2 < 64) this.sound.play('cluck', { vol: 0.45, gap: 1500 });
    });
    this.view.update(dt, this.time, this.hives || []);
    this.weather.update(dt, this.time, this.stage.focus, farm.season(), this.stage.night, this.treeSpots || []);
    this.ambient(dt);
    this.view.sync();
    this.fx.update(dt, this.time);
    this.ui.frame(dt);
    this.sound.update(dt);
    this.stage.render();
  }

  updatePlay(dt) {
    const farm = this.farm, p = this.player, ui = this.ui;
    const paused = ui.isOpen() || this.sleeping;
    let moving = false;
    if (!paused) {
      farm.tick(dt);
      let v = this.input.vector();
      if (v.x || v.z) this.walkTarget = null;
      const auto = this.updateWalkTarget(dt);
      if (auto) v = auto;
      const tired = farm.energy <= 0;
      const speed = this.cfg.walkSpeed * (this.input.running() ? 1.45 : 1) * (tired ? 0.65 : 1);
      const blocked = p.move(dt, v.x, v.z, this.world, speed);
      moving = Math.hypot(v.x, v.z) > 0.05;
      if (this.walkTarget && blocked) {
        this.walkTarget.stuck += dt;
        if (this.walkTarget.stuck > 0.35) this.walkTarget = null;
      }
      this.fishing.update(dt, moving && !auto);
      farm.pickupEggs();
      // hold to keep working
      if (this.actionHeld && !p.busy() && !this.fishing.active) {
        this.repeatDelay -= dt;
        if (this.repeatDelay <= 0 && !farm.interaction()) { this.repeatDelay = 0.05; farm.primary(); }
      }
    } else {
      p.move(dt, 0, 0, this.world, 0);
    }
    p.update(dt);
    // tile cursor
    const [fx, fz] = p.front();
    this.cursor.visible = !paused && !this.fishing.active && this.world.inb(fx, fz);
    this.cursor.position.set(fx + 0.5, 0, fz + 0.5);
    this.cursor.userData.mat.opacity = 0.55 + Math.sin(this.time * 5) * 0.25;
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.1;
      ui.update(farm);
      ui.setActionIcon(farm.preview());
      this.updateMusic();
    }
    this.saveTimer += dt;
    if (this.saveTimer > 45 && !paused) { this.saveTimer = 0; this.save(); }
  }

  updateMusic(force = false) {
    const h = this.farm.hour();
    const want = this.state === 'title' ? 'day' : h >= 19.5 || h < 6 ? 'night' : 'day';
    if (force || this.sound.want !== want) { if (!this.sleeping) this.sound.setMusic(want); }
  }

  // sparkles on ripe crops, chimney smoke, trees for falling leaves
  ambient(dt) {
    const W = this.world, p = this.player;
    this.sparkTimer -= dt;
    if (this.sparkTimer <= 0) {
      this.sparkTimer = 0.5;
      const cx = Math.floor(p.pos.x), cz = Math.floor(p.pos.z);
      const ripe = [], hives = [], trees = [];
      for (let z = Math.max(2, cz - 9); z < Math.min(W.H - 2, cz + 9); z++) for (let x = Math.max(2, cx - 7); x < Math.min(W.W - 2, cx + 8); x++) {
        const i = W.idx(x, z);
        const c = W.crop[i];
        if (c && cropStage(c) === 3) ripe.push([x, z]);
        const o = W.obj[i];
        if (o && (o.k === 'tree') && trees.length < 30) trees.push({ x: x + 0.5, z: z + 0.5 });
      }
      for (let i = 0; i < W.W * W.H; i++) { const o = W.obj[i]; if (o && o.k === 'beehive' && o.d >= 3) hives.push(i); }
      this.hives = hives;
      for (let z = 0; z < W.H; z += 3) for (let x = 0; x < W.W; x += 3) if (W.ground[W.idx(x, z)] === G.FOREST && Math.abs(x - cx) < 9 && Math.abs(z - cz) < 10 && trees.length < 40) trees.push({ x: x + 0.5, z: z + 0.5 });
      this.treeSpots = trees;
      if (ripe.length) {
        const [x, z] = ripe[Math.floor(Math.random() * ripe.length)];
        this.fx.emit(x + 0.5, 0.5, z + 0.5, { n: 2, colors: ['#fff6b0', '#ffffff'], speed: 0.2, up: 0.8, life: 0.8, size: 0.12, size1: 0.02, gravity: 0, drag: 2, jitter: 0.5 });
      }
    }
    this.smokeTimer -= dt;
    if (this.smokeTimer <= 0 && this.view.house) {
      this.smokeTimer = 0.35;
      const h = this.view.house, c = h.userData.chimney;
      this.fx.emit(h.position.x + c.x, c.y, h.position.z + c.z, { n: 1, colors: ['#e9e4dc', '#d6d0c6'], speed: 0.15, up: 0.7, life: 2.6, size: 0.25, size1: 0.75, gravity: -0.05, drag: 0.4, alpha: 0.55, wobble: 0.4 });
    }
  }

  // ---------- settings ----------
  setSetting(k, v) {
    this.settings[k] = v;
    if (k === 'sfx' && Math.random() < 0.3) this.sound.play('tap');
    this.farm.dirtySave = true;
  }

  toggleSetting(k) {
    if (k === 'haptics') this.settings.haptics = !this.settings.haptics;
    if (k === 'quality') {
      this.settings.quality = this.settings.quality === 'high' ? 'low' : 'high';
      this.stage.setQuality(this.settings.quality);
    }
    this.farm.dirtySave = true;
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    for (const [t, ev, fn] of this.listeners) t.removeEventListener(ev, fn);
    this.input.dispose();
    if (this.editor) this.editor.dispose();
    this.sound.dispose();
    this.view.dispose();
    this.fx.dispose();
    this.weather.dispose();
    this.stage.dispose();
    this.el.remove();
  }
}

function safe(fn, fallback) {
  try { return fn(); } catch (e) { return fallback; }
}

function pickSettings(s) {
  const o = {};
  if (typeof s.music === 'number') o.music = clamp(s.music, 0, 1);
  if (typeof s.sfx === 'number') o.sfx = clamp(s.sfx, 0, 1);
  if (typeof s.haptics === 'boolean') o.haptics = s.haptics;
  if (s.quality === 'high' || s.quality === 'low') o.quality = s.quality;
  return o;
}

void CROPS;

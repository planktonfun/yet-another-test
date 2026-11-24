// ============================================================
// app.js — Sunpatch Acres, the three.js client of the template.
//
// It drives the template's netcode the way the template's own
// GameView does:
//   - a StatelessServerEngine and a PredictionEngine, which joins
//     the realm through MultiTabNetwork (everyone who opens the game
//     lands in GAME_CONFIG.netcode.defaultRoom, or ?room=…);
//   - input becomes ClientCommands sent with prediction.sendCommand
//     (tile-step moves, farm actions, gathering, crafting, trading);
//   - prediction.updateSimulation advances movement every frame and
//     server.getCurrentState(now) is the authoritative projection;
//   - every committed event — yours or another farmer's — arrives in
//     prediction.onEventReceived and becomes animation, particles and
//     sound, so other farmers' actions play out on every screen.
// ============================================================
import * as THREE from 'three';
import { StatelessServerEngine } from 'micro-mmo-engine/server';
import { PredictionEngine } from 'micro-mmo-engine/client';
import { ProximityVoice } from 'micro-mmo-engine/voice';
import { GAME_CONFIG } from '../game.config.ts';
import { SUNPATCH } from '../game.ts';
import {
  generateInitialMap, isTileWalkable, isTillable, RESOURCE_GATHER_RANGE, WORKSTATION_RANGE,
} from '../domain/map.ts';
import { ITEMS } from '../domain/items.ts';
import { CROPS } from '../domain/crops.ts';
import { RECIPES } from '../domain/recipes.ts';
import {
  FARM_ACTIONS, dayIndex, minutesOfDay, seasonOf, dayOfSeason, weatherOf, isShopOpen, plotKey, cropAge,
  isWatered, seedsForSale, seedPrice, isShippable, nextDawn, emptyPlot,
} from '../domain/farming.ts';
import { readConfig } from './config.js';
import { TOOLS, SEASONS } from './palette.js';
import { FarmScene, G } from './scene.js';
import { Stage, VIEW_W, VIEW_H } from './stage.js';
import { FarmView } from './view.js';
import { Particles, Weather } from './particles.js';
import { Player } from './player.js';
import { Merchant } from './npc.js';
import { Sound } from './audio.js';
import { UI } from './ui.js';
import { Input } from './input.js';
import { Rigs, outfitFor } from './rigs.js';
import { Editor } from './editor.js';
import { SHARED, buildCursor } from './models.js';
import { clamp, el } from './util.js';

const NAMES = ['Fern', 'Clover', 'Maple', 'Rowan', 'Hazel', 'Wren', 'Sage', 'Basil', 'Poppy', 'Alder', 'Birch', 'Daisy', 'Ivy', 'Moss', 'Olive', 'Pip', 'Reed', 'Thyme', 'Willow', 'Yarrow'];
const DIRS = { down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] };
const GATHER_MS = 1200; // the engine's gathering time (shared/rules/gathering.ts)
const VOICE_PROXIMITY_RADIUS = GAME_CONFIG.voice.proximityRadius;
const WOOD = new Set(['tree', 'pine', 'branch']);
const STONE = new Set(['rock', 'boulder']);
const FARM_CMDS = new Set(['till', 'water', 'plant', 'harvest']);

// Astrocade's rules forbid sending microphone audio to other players, so its build turns voice off.
/* global __ASTROCADE__ */
const VOICE_ALLOWED = typeof __ASTROCADE__ === 'undefined' || !__ASTROCADE__;

const cleanName = (s) => String(s || '').replace(/[<>&"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);

export class App {
  constructor(mode) {
    this.mode = mode === 'edit' ? 'edit' : 'play';
    this.cfg = readConfig();
    this.touch = safe(() => window.lib.shouldUseTouchControls(), false);
    this.settings = { music: 0.7, sfx: 0.9, haptics: true, quality: 'high' };
    this.profile = { name: NAMES[Math.floor(Math.random() * NAMES.length)] };
    this.sel = 0;
    this.seedSel = 'turnip_seed';
    this.listeners = [];
    this.server = null;
    this.prediction = null;
    this.localId = 0;
    this.ownActions = []; // this farmer's farm commands, kept until the projection shows them
    this.voice = null; // the template's ProximityVoice, on the realm's MultiTabNetwork
    this.voiceAllowed = VOICE_ALLOWED;
    this.speaking = new Set();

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
    this.map = generateInitialMap(this.cfg.layout);
    this.scene = new FarmScene(this.map);
    this.scene.update(new Map(), new Map(), Date.now());
    this.view = new FarmView(this.stage, this.scene, this.cfg, seasonOf(dayIndex(Date.now())));
    this.fx = new Particles(this.stage.scene);
    this.weather = new Weather(this.stage.scene, this.fx);
    this.player = new Player(this.stage.scene, this.cfg.colors);
    this.merchant = new Merchant(this.stage.scene);
    this.merchant.setStall(this.scene.structures.stall);
    this.sound = new Sound(this.settings);
    this.ui = new UI(this, this.el, this.touch);
    this.rigs = new Rigs(this);
    this.cursor = buildCursor();
    this.stage.scene.add(this.cursor);
    // how far your voice carries (GAME_CONFIG.voice.proximityRadius tiles)
    this.voiceRing = new THREE.Mesh(
      new THREE.RingGeometry(VOICE_PROXIMITY_RADIUS - 0.07, VOICE_PROXIMITY_RADIUS, 96),
      new THREE.MeshBasicMaterial({ color: '#8fe3b0', transparent: true, opacity: 0.32, depthWrite: false }),
    );
    this.voiceRing.rotation.x = -Math.PI / 2;
    this.voiceRing.visible = false;
    this.stage.scene.add(this.voiceRing);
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
    this.walkPath = null;
    this.pendingGather = null;
    this.hudTimer = 0;
    this.projTimer = 0;
    this.sparkTimer = 0;
    this.smokeTimer = 0;
    this.frameAvg = 16;
    this.adaptCooldown = 3;
    this.projected = { entities: new Map(), resourceNodes: new Map(), world: { plots: new Map() } };
    const f = this.scene.structures.house.front;
    this.player.place(f[0] + 0.5, f[1] + 1.5, true);
    this.applyDay(true);
    this.view.sync();
    this.stage.setFocus(this.player.pos.x, this.player.pos.z, true);

    this.registerParameters();
    this.on(document, 'visibilitychange', () => {
      const hidden = document.visibilityState === 'hidden';
      this.sound.suspend(hidden);
      if (hidden) this.save();
    });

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
    let save = null;
    try {
      const res = await Promise.race([window.lib.getUserGameState(), new Promise((r) => setTimeout(() => r(null), 5000))]);
      save = res && res.state ? res.state : null;
    } catch (e) { save = null; }
    if (save) {
      if (save.settings) Object.assign(this.settings, pickSettings(save.settings));
      if (this.settings.quality !== this.stage.quality) this.stage.setQuality(this.settings.quality);
      if (cleanName(save.name)) this.profile.name = cleanName(save.name);
      if (ITEMS[save.seedSel]?.category === 'seed') this.seedSel = save.seedSel;
    }
    this.state = 'title';
    this.stage.camMode = 'orbit';
    this.ui.showTitle();
    // ?autostart=1 skips the title (embeds, tests and the realm check)
    if (new URLSearchParams(location.search).get('autostart') === '1') this.startPlay();
  }

  /** Join the realm: the template's engine + prediction, exactly as GameView creates them. */
  startPlay() {
    if (this.state === 'play') return;
    this.sound.unlock();
    this.server = new StatelessServerEngine(SUNPATCH);
    this.prediction = new PredictionEngine(this.server);
    // dev builds only: the realm check (scripts/realm-check.mjs) drives the game through this handle
    if (import.meta.env?.DEV) window.__realm = { server: this.server, prediction: this.prediction, game: SUNPATCH };
    this.localId = this.prediction.localPlayerId;
    const net = this.prediction.multiTab;
    // our farmer's name, before the first hello goes out
    net.localName = this.profile.name;
    for (const ent of [this.server.initialEntities.find((e) => e.id === this.localId), this.prediction.localEntities.get(this.localId)]) {
      if (ent?.appearance) ent.appearance.name = this.profile.name;
    }
    this.map = this.server.mapData;
    this.scene.setMap(this.map);
    this.view.world = this.scene;
    this.rebuildLayout();

    this.prediction.onEventReceived = (evt) => this.onEvent(evt);
    this.prediction.onOptimisticAction = (action) => this.onOptimistic(action);
    this.prediction.onCommandRejected = (reason) => this.onRejected(reason);
    net.onOnlinePlayerCountChange = () => this.ui.update();
    net.onInternetStatusChange = () => this.ui.update();
    // proximity voice rides on the same PeerJS mesh as the game state (as in the template's GameView)
    if (VOICE_ALLOWED) {
      this.voice = new ProximityVoice(net, GAME_CONFIG.voice);
      this.voice.onStatusChange = (status, error) => this.onVoiceStatus(status, error);
      this.ui.showVoice(true);
      if (GAME_CONFIG.voice.enabledByDefault) void this.voice.enable();
    }

    this.ui.hideTitle();
    this.ui.showHud(true);
    this.state = 'play';
    this.stage.camMode = 'follow';
    this.syncProjection(Date.now());
    const me = this.me();
    if (me?.position) this.player.place(me.position.x + 0.5, me.position.y + 0.5, true);
    this.stage.setFocus(this.player.pos.x, this.player.pos.z, true);
    this.ui.refreshToolbar();
    this.ui.update(true);
    this.updateMusic(true);
    setTimeout(() => this.ui.toast(`Welcome to ${GAME_CONFIG.game.name}, ${this.profile.name}!`, 'sun', 3), 500);
    setTimeout(() => this.ui.toast('Everyone who plays farms this same field', 'people', 3.2), 1600);
    this.save();
  }

  /** Leave the realm (GameView tears down the same way). */
  leave() {
    this.ui.close(true);
    this.save();
    if (this.voice) { safe(() => this.voice.destroy()); this.voice = null; }
    this.ui.showVoice(false);
    this.voiceRing.visible = false;
    this.speaking = new Set();
    if (this.prediction) safe(() => this.prediction.multiTab.destroy());
    this.prediction = null;
    this.server = null;
    this.rigs.clear();
    this.ownActions = [];
    this.walkPath = null;
    this.pendingGather = null;
    this.state = 'title';
    this.stage.camMode = 'orbit';
    this.ui.showHud(false);
    this.cursor.visible = false;
    this.scene.update(new Map(), new Map(), Date.now());
    this.view.dirty = true;
    this.ui.showTitle();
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

  // ---------- creator parameters ----------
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
      name: 'Farm Look',
      params: {
        'Shirt color': p('colors.shirt', 'color'),
        'Overalls color': p('colors.overalls', 'color'),
        'Hat color': p('colors.hat', 'color'),
        'Roof color': p('colors.roof', 'color'),
      },
    }));
  }

  onConfigChanged(path) {
    this.cfg = readConfig();
    this.view.cfg = this.cfg;
    if (path.startsWith('colors.')) {
      this.player.setColors(this.cfg.colors);
      if (path === 'colors.roof') this.view.buildStructures();
    }
  }

  /** Edit mode: the creator moved a building; rebuild the map from the new layout. */
  rebuildWorldFromLayout() {
    this.map = generateInitialMap(this.cfg.layout);
    this.scene.setMap(this.map);
    this.scene.update(new Map(), new Map(), Date.now());
    this.rebuildLayout();
  }

  rebuildLayout() {
    this.view.world = this.scene;
    this.view.buildStructures();
    this.view.drawGround();
    this.view.buildDecor();
    this.view.dirty = true;
    this.merchant.setStall(this.scene.structures.stall);
  }

  // ---------- the realm, as this farmer sees it ----------
  me() { return this.prediction?.localEntities.get(this.localId) || null; }

  clock() {
    const now = Date.now();
    const day = dayIndex(now);
    return { now, day, minutes: minutesOfDay(now), season: seasonOf(day), dayOfSeason: dayOfSeason(day), weather: weatherOf(day) };
  }

  /** Inventory as projected by the engine, adjusted for commands still on their way to the realm. */
  inventory() {
    const me = this.me();
    const counts = new Map((me?.inventory?.slots || []).map((s) => [s.itemId, s.quantity]));
    const add = (id, n) => counts.set(id, (counts.get(id) || 0) + n);
    for (const cmd of this.prediction?.pendingCommands || []) {
      if (cmd.entityId !== this.localId) continue;
      if (cmd.type === 'plant' && cmd.itemId) add(cmd.itemId, -1);
      else if (cmd.type === 'ship' && cmd.itemId) add(cmd.itemId, -(cmd.batchSize || 1));
      else if (cmd.type === 'buy' && cmd.itemId) { add(cmd.itemId, cmd.batchSize || 1); add('gold', -seedPrice(cmd.itemId) * (cmd.batchSize || 1)); }
      else if (cmd.type === 'use_item' && cmd.itemId) add(cmd.itemId, -1);
      else if (cmd.type === 'trade' && cmd.tradeItemId) add(cmd.tradeItemId, -(cmd.tradeQuantity || 1));
      else if (cmd.type === 'craft' && cmd.recipeId) for (const ing of RECIPES[cmd.recipeId]?.ingredients || []) add(ing.itemId, -ing.quantity * (cmd.batchSize || 1));
    }
    return [...counts].filter(([, n]) => n > 0).map(([itemId, quantity]) => ({ itemId, quantity }));
  }

  count(id) { return this.inventory().find((s) => s.itemId === id)?.quantity || 0; }

  energy() {
    const me = this.me();
    if (!me?.mana) return 0;
    let e = me.mana.current;
    for (const cmd of this.prediction?.pendingCommands || []) if (FARM_CMDS.has(cmd.type)) e -= FARM_ACTIONS[cmd.type].energy;
    return Math.max(0, e);
  }

  maxEnergy() { return this.me()?.mana?.max || GAME_CONFIG.player.maxMp; }
  onlineCount() { return this.prediction ? this.prediction.multiTab.onlinePlayerCount : 1; }
  netStatus() { return this.prediction ? this.prediction.multiTab.internetStatus : 'offline'; }
  shopOpen() { return isShopOpen(Date.now()); }
  seedsForSale() { return seedsForSale(dayIndex(Date.now())); }

  /** Gold from today's shipments, paid at the next dawn (from this farmer's committed events). */
  pendingPayout() {
    if (!this.server) return 0;
    const now = Date.now();
    let total = 0;
    for (const evt of this.server.eventStore.getAllEvents()) {
      if (evt.type === 'ship_committed' && evt.entityId === this.localId && now < nextDawn(evt.startedAt || evt.timestamp)) total += evt.value || 0;
    }
    return total;
  }

  craftJob() {
    const job = this.me()?.crafting?.activeJob;
    if (!job) return null;
    const total = job.batchSize * job.durationPerUnitMs;
    const left = job.startedAt + total - Date.now();
    if (left <= 0) return null;
    const out = ITEMS[RECIPES[job.recipeId]?.outputItemId];
    return { text: `${out?.name || 'Something'} is cooking… ${Math.ceil(left / 1000)}s`, left };
  }

  farmers() {
    if (!this.prediction) return [];
    const leader = this.prediction.multiTab.isLeader ? this.localId : this.leaderId();
    const out = [];
    for (const ent of this.prediction.localEntities.values()) {
      if (!ent.appearance || ent.combat?.isEnemy) continue;
      out.push({
        id: ent.id, name: ent.appearance.name, me: ent.id === this.localId, leader: ent.id === leader,
        color: ent.id === this.localId ? this.cfg.colors.shirt : outfitFor(ent.id).shirt,
      });
    }
    return out.sort((a, b) => Number(b.me) - Number(a.me) || a.name.localeCompare(b.name));
  }

  leaderId() {
    const net = this.prediction.multiTab;
    const peers = Array.from(net.peers.values());
    const host = peers.find((p) => p.isHost);
    if (host) return host.entityId;
    return Math.min(this.localId, ...peers.map((p) => p.entityId));
  }

  nearbyFarmers() {
    const me = this.me();
    if (!me?.position) return [];
    return this.farmers().filter((f) => {
      if (f.me) return false;
      const e = this.prediction.localEntities.get(f.id);
      return e?.position && Math.hypot(e.position.x - me.position.x, e.position.y - me.position.y) <= 2.5;
    });
  }

  // ---------- commands (all through the template's PredictionEngine) ----------
  send(cmd) {
    if (!this.prediction) return false;
    const full = { entityId: this.localId, clientTimestamp: Date.now(), ...cmd };
    const res = this.prediction.sendCommand(full);
    if (!res.success && res.reason) this.ui.toast(res.reason, 'people');
    return res.success ? full : null;
  }

  buy(itemId, n) {
    const cost = seedPrice(itemId) * n;
    if (!this.shopOpen()) { this.ui.toast('The stall is closed (6 AM – 10 PM)', 'shop'); return; }
    if (this.count('gold') < cost) { this.ui.toast('Not enough gold', 'coin'); this.haptic('error'); return; }
    if (this.send({ type: 'buy', itemId, batchSize: n })) { this.sound.play('coin'); this.haptic('tap'); }
  }

  ship(itemId, n) {
    const have = this.count(itemId);
    if (!have || !isShippable(itemId)) return;
    if (this.send({ type: 'ship', itemId, batchSize: Math.min(have, n) })) {
      this.sound.play('coin', { vol: 0.6 });
      this.haptic('tick');
      this.view.binOpen = true;
      clearTimeout(this._lidT);
      this._lidT = setTimeout(() => { this.view.binOpen = false; }, 700);
    }
  }

  craft(recipeId, n) {
    const r = RECIPES[recipeId];
    if (!r || !r.ingredients.every((ing) => this.count(ing.itemId) >= ing.quantity * n)) { this.ui.toast('Missing ingredients', 'craft'); return; }
    if (this.send({ type: 'craft', recipeId, batchSize: n })) { this.sound.play('tap', { rate: 1.2 }); this.haptic('tap'); }
  }

  eat(itemId) {
    const it = ITEMS[itemId];
    if (!it?.effect?.energy || this.count(itemId) < 1) return false;
    if (this.energy() >= this.maxEnergy()) { this.ui.toast('Already full of energy', 'energy'); return false; }
    return !!this.send({ type: 'use_item', itemId });
  }

  give(targetId, itemId, n) {
    const have = this.count(itemId);
    if (!have) return;
    if (this.send({ type: 'trade', tradeTargetId: targetId, tradeItemId: itemId, tradeQuantity: Math.min(have, n) })) {
      this.sound.play('coin', { rate: 1.2, vol: 0.6 });
    }
  }

  rename(name) {
    const nm = cleanName(name);
    if (!nm) return;
    this.profile.name = nm;
    if (this.prediction) {
      this.prediction.multiTab.localName = nm;
      const ent = this.me();
      if (ent?.appearance) ent.appearance.name = nm;
      const base = this.server.initialEntities.find((e) => e.id === this.localId);
      if (base?.appearance) base.appearance.name = nm;
    }
    this.ui.toast(`You are now ${nm}`, 'people');
    this.save();
  }

  // ---------- proximity voice ----------
  toggleVoice() {
    if (!this.voice) {
      if (!VOICE_ALLOWED) this.ui.toast('Voice chat is off on this platform', 'micOff');
      return;
    }
    void this.voice.toggle();
  }

  onVoiceStatus(status, error) {
    this.ui.setVoice(status, error);
    this.voiceRing.visible = status === 'on';
    if (status !== 'on') this.speaking = new Set();
  }

  /** Every UI tick: distances to the other farmers set each voice's volume and pan. */
  updateVoice() {
    const voice = this.voice;
    if (!voice?.enabled) return;
    const entities = this.prediction.localEntities;
    voice.update(entities.get(this.localId)?.position, (id) => entities.get(id)?.position);
    this.speaking = voice.getSpeakingEntityIds(this.localId);
    this.ui.updateVoice(voice.getPeerStates(), voice.isSelfSpeaking, this.netStatus() === 'online');
  }

  // ---------- events from the realm (every farmer's) ----------
  onOptimistic(action) {
    if (action.entityId !== this.localId || !FARM_CMDS.has(action.type)) return;
    // your own swing: the soil reacts at impact, before the realm confirms it
    const def = FARM_ACTIONS[action.type];
    setTimeout(() => this.farmFx(action.type, action.targetX, action.targetY, true), def.impactMs);
  }

  onRejected(reason) {
    // the template rolled the farmer back; drop our own predicted soil changes that never made it
    const pending = new Set(this.prediction?.pendingCommands || []);
    this.ownActions = this.ownActions.filter((a) => a.event || pending.has(a.cmd));
    const quiet = /moving|busy/i.test(reason);
    if (!quiet) { this.ui.toast(reason, /energy|tired/i.test(reason) ? 'energy' : /gold/i.test(reason) ? 'coin' : 'people'); this.haptic('error'); }
    this.ui.refreshToolbar();
  }

  onEvent(evt) {
    const own = evt.entityId === this.localId;
    const ent = this.prediction?.localEntities.get(evt.entityId);
    const name = ent?.appearance?.name || 'A farmer';
    this.projTimer = 0; // refresh the projection next frame
    switch (evt.type) {
      case 'till_committed':
      case 'water_committed':
      case 'plant_committed':
      case 'harvest_committed': {
        const kind = evt.type.replace('_committed', '');
        if (own) {
          const a = this.ownActions.find((o) => !o.event && o.cmd.type === kind && o.cmd.targetX === evt.targetX && o.cmd.targetY === evt.targetY);
          if (a) a.event = evt;
          if (kind === 'harvest') setTimeout(() => this.ui.float(evt.targetX + 0.5, 0.8, evt.targetY + 0.5, evt.itemId, '+' + (evt.quantity || 1)), FARM_ACTIONS.harvest.impactMs);
        } else {
          setTimeout(() => this.farmFx(kind, evt.targetX, evt.targetY, false), FARM_ACTIONS[kind].impactMs);
        }
        break;
      }
      case 'gather_committed': {
        const node = this.map.resourceNodes.find((n) => n.id === evt.nodeId);
        if (!node) break;
        const i = this.scene.idx(node.x, node.y);
        const dur = evt.durationMs || GATHER_MS;
        for (const t of [0.22, 0.55, 0.88]) setTimeout(() => this.hitFx(node, own), dur * t);
        setTimeout(() => {
          if (node.type === 'tree' || node.type === 'pine') {
            const rig = this.rigs.get(evt.entityId);
            this.view.fell(i, node.type, rig && rig.p.pos.x <= node.x + 0.5 ? 1 : -1);
            this.sound.play('fall', { vol: this.vol(node.x, node.y, own) });
            if (own) this.haptic('thud');
          } else if (node.type === 'boulder' && own) {
            this.stage.shake = 0.18;
            this.haptic('thud');
          }
          if (own) this.ui.float(node.x + 0.5, 0.8, node.y + 0.5, evt.itemId || node.yieldItemId, '+' + (evt.quantity || node.yieldQuantity));
          this.projTimer = 0;
        }, dur);
        break;
      }
      case 'craft_committed': {
        const bench = this.scene.structures.bench;
        const total = (evt.durationPerUnitMs || 1000) * (evt.batchSize || 1);
        this.fx.emit(bench.x + 0.5, 0.9, bench.z + 0.5, { n: 10, colors: ['#ffe08a', '#ffffff'], speed: 0.6, up: 1.4, life: 0.7, size: 0.1 });
        if (own) {
          this.sound.play('tap', { rate: 1.3 });
          setTimeout(() => {
            const item = ITEMS[evt.itemId];
            this.ui.toast(`${item?.name || 'Your dish'} is ready!`, evt.itemId);
            this.sound.play('coin', { rate: 1.2 });
            this.haptic('success');
            this.ui.refreshToolbar();
          }, total);
        }
        break;
      }
      case 'item_used':
        this.rigs.swing(evt.entityId, 'eat');
        if (own && ent?.position) {
          const energy = ITEMS[evt.itemId]?.effect?.energy || 0;
          this.ui.float(ent.position.x + 0.5, 1.3, ent.position.y + 0.5, 'energy', '+' + energy);
          this.sound.play('harvest', { rate: 0.7, vol: 0.6 });
        }
        break;
      case 'trade_committed':
        if (evt.value === this.localId) {
          this.ui.toast(`${name} gave you ${evt.quantity} ${ITEMS[evt.itemId]?.name || evt.itemId}`, evt.itemId, 3);
          this.sound.play('coin', { rate: 1.2 });
          this.haptic('success');
        } else if (own) {
          const to = this.prediction.localEntities.get(evt.value)?.appearance?.name || 'them';
          this.ui.toast(`Gave ${evt.quantity} ${ITEMS[evt.itemId]?.name || evt.itemId} to ${to}`, evt.itemId);
        }
        break;
      case 'ship_committed':
        if (!own && ent?.position) {
          this.view.binOpen = true;
          clearTimeout(this._lidT);
          this._lidT = setTimeout(() => { this.view.binOpen = false; }, 700);
        }
        break;
    }
    if (own) this.ui.refreshSoon();
  }

  vol(x, y, own) {
    if (own) return 1;
    const d = Math.hypot(x + 0.5 - this.player.pos.x, y + 0.5 - this.player.pos.z);
    return Math.max(0, 1 - d / 16) * 0.8;
  }

  farmFx(kind, x, y, own) {
    const v = this.vol(x, y, own);
    const fx = this.fx;
    if (kind === 'till') {
      fx.emit(x + 0.5, 0.1, y + 0.5, { n: 7, colors: ['#8a5a35', '#a8733f', '#6b4426'], speed: 1.4, up: 2.4, life: 0.5, size: 0.11 });
      if (v > 0.03) this.sound.play('hoe', { vol: v });
      if (own) this.haptic('tap');
    } else if (kind === 'water') {
      fx.emit(x + 0.5, 0.35, y + 0.5, { n: 8, colors: ['#9fd3f2', '#5aa0c8', '#ffffff'], speed: 0.8, up: 0.6, life: 0.45, size: 0.09, gravity: 7 });
      if (v > 0.03) this.sound.play('water', { vol: v });
      if (own) this.haptic({ intensity: 0.3, sharpness: 0.2 });
    } else if (kind === 'plant') {
      fx.emit(x + 0.5, 0.15, y + 0.5, { n: 5, colors: ['#c9a66b', '#8a5a33'], speed: 0.5, up: 1.2, life: 0.35, size: 0.07 });
      if (v > 0.03) this.sound.play('tap', { vol: 0.8 * v, rate: 0.8 });
      if (own) this.haptic('tick');
    } else if (kind === 'harvest') {
      fx.emit(x + 0.5, 0.4, y + 0.5, { n: 10, colors: ['#fff6b0', '#ffffff', '#7fbf4a'], speed: 1.2, up: 2.5, life: 0.6, size: 0.12, gravity: 4 });
      if (v > 0.03) this.sound.play('harvest', { vol: v });
      if (own) this.haptic('tap');
    }
  }

  hitFx(node, own) {
    const v = this.vol(node.x, node.y, own);
    const cx = node.x + 0.5, cz = node.y + 0.5;
    const i = this.scene.idx(node.x, node.y);
    if (WOOD.has(node.type)) {
      this.fx.emit(cx, node.type === 'branch' ? 0.25 : 0.6, cz, { n: 6, colors: ['#c99a5e', '#8a5a33', '#e0b77a'], speed: 1.6, up: 2.2, life: 0.5, size: 0.08 });
      if (node.type !== 'branch') {
        const S = SEASONS[seasonOf(dayIndex(Date.now()))];
        this.fx.emit(cx, 1.3, cz, { n: 4, colors: [S.leaf, S.leaf2], speed: 0.8, up: 0.5, life: 1.1, size: 0.1, gravity: 2, drag: 1.5, jitter: 0.8 });
      }
      if (v > 0.03) this.sound.play('chop', { vol: v });
    } else if (STONE.has(node.type)) {
      this.fx.emit(cx, 0.25, cz, { n: 7, colors: ['#a3aab1', '#c4ccd4', '#7d858c'], speed: 1.8, up: 2.4, life: 0.5, size: 0.09 });
      if (v > 0.03) this.sound.play('pick', { vol: v });
    } else {
      this.fx.emit(cx, 0.25, cz, { n: 6, colors: ['#5d9f3f', '#7fbf4a'], speed: 1.2, up: 2, life: 0.5, size: 0.1 });
      if (v > 0.03) this.sound.play('hoe', { vol: 0.5 * v, rate: 1.3 });
    }
    this.view.shake(i);
    if (own) this.haptic(STONE.has(node.type) ? { intensity: 0.75, sharpness: 0.9 } : 'tap');
  }

  // ---------- the projection ----------
  /** Authoritative state at `now`, folded into the local entities like GameView does, plus our predicted soil. */
  syncProjection(now) {
    if (!this.server) return;
    // A farmer's name can change after their first message (renames, or the template's default
    // name on the initial sync request): keep the realm's registered players in step with the
    // network's live peer table, through the engine's own registerPlayer.
    for (const peer of this.prediction.multiTab.peers.values()) {
      const base = this.server.initialEntities.find((e) => e.id === peer.entityId);
      if (base?.appearance && peer.name && base.appearance.name !== peer.name) {
        this.server.registerPlayer(peer.entityId, peer.name, peer.classType);
      }
    }
    const projected = this.server.getCurrentState(now);
    this.projected = projected;
    for (const [id, authorEnt] of projected.entities) {
      const localEnt = this.prediction.localEntities.get(id);
      if (localEnt) {
        if (authorEnt.mana) localEnt.mana = authorEnt.mana;
        if (authorEnt.inventory) localEnt.inventory = authorEnt.inventory;
        if (authorEnt.crafting) localEnt.crafting = authorEnt.crafting;
        if (authorEnt.appearance && id !== this.localId) localEnt.appearance = authorEnt.appearance;
      } else {
        this.prediction.localEntities.set(id, JSON.parse(JSON.stringify(authorEnt)));
      }
    }
    if (this.scene.update(projected.resourceNodes, this.predictedPlots(projected.world.plots, now), now)) this.view.dirty = true;
  }

  /**
   * Our own farm commands change the soil the moment the swing lands (client prediction), and
   * stay applied until the realm's projection shows the same change — or the command is rejected.
   */
  predictedPlots(plots, now) {
    if (!this.ownActions.length) return plots;
    const out = new Map(plots);
    const pending = new Set(this.prediction.pendingCommands);
    const today = dayIndex(now);
    this.ownActions = this.ownActions.filter((a) => {
      if (now - a.at > 8000) return false;
      if (!a.event && !pending.has(a.cmd)) return false; // rejected
      return true;
    });
    for (const a of this.ownActions) {
      const { type, targetX: x, targetY: y } = a.cmd;
      if (now < a.at + FARM_ACTIONS[type].impactMs) continue;
      const key = plotKey(x, y);
      const real = plots.get(key);
      const shown = (p) => p && (type === 'till' ? p.tilled : type === 'water' ? p.wateredDays.includes(today) : type === 'plant' ? !!p.crop : !p.crop || p.crop.baseAge > 0);
      if (a.event && shown(real)) { a.done = true; continue; }
      const p = out.get(key) ? { ...out.get(key), wateredDays: [...out.get(key).wateredDays] } : emptyPlot(x, y);
      if (type === 'till') p.tilled = true;
      else if (type === 'water') { if (!p.wateredDays.includes(today)) p.wateredDays.push(today); }
      else if (type === 'plant') { const cropId = ITEMS[a.cmd.itemId]?.cropId; if (cropId) p.crop = { cropId, startDay: today, baseAge: 0 }; p.tilled = true; }
      else if (type === 'harvest' && p.crop) {
        const def = CROPS[p.crop.cropId];
        p.crop = def?.regrow ? { cropId: p.crop.cropId, startDay: today, baseAge: def.days - def.regrow } : null;
      }
      out.set(key, p);
    }
    this.ownActions = this.ownActions.filter((a) => !a.done);
    return out;
  }

  plotAt(x, y) {
    return this.predictedPlots(this.projected.world.plots, Date.now()).get(plotKey(x, y)) || null;
  }

  // ---------- controls ----------
  selectTool(i, fromUI = false) {
    if (this.state !== 'play') return;
    const t = TOOLS[i];
    if (fromUI && i === this.sel && t === 'seeds') {
      if (this.ui.picker.classList.contains('hidden')) this.ui.showPicker();
      else this.ui.hidePicker();
      return;
    }
    this.sel = i;
    this.ui.hidePicker();
    this.ui.refreshToolbar();
    this.sound.play('tap', { vol: 0.6 });
    this.haptic('tick');
    if (fromUI && t === 'seeds' && this.count(this.seedSel) <= 0) this.ui.showPicker();
  }

  pickSeed(id) {
    this.seedSel = id;
    this.sel = TOOLS.indexOf('seeds');
    this.ui.refreshToolbar();
  }

  tool() { return TOOLS[this.sel]; }

  standingTile() {
    const me = this.me();
    if (!me?.position) return null;
    return [Math.round(me.position.targetX ?? me.position.x), Math.round(me.position.targetY ?? me.position.y)];
  }

  frontTile() {
    const me = this.me();
    const at = this.standingTile();
    if (!me || !at) return null;
    const [dx, dy] = DIRS[me.position.dir] || [0, 1];
    return [at[0] + dx, at[1] + dy];
  }

  isBusy() {
    const me = this.me();
    const now = Date.now();
    return !!me && ((me.activeAction && now < me.activeAction.startedAt + me.activeAction.durationMs) ||
      (me.activeGather && now < me.activeGather.startedAt + me.activeGather.durationMs));
  }

  liveNodeAt(x, y) {
    const o = this.scene.obj[this.scene.idx(x, y)];
    return o && o.k !== 'stump' ? o.node : null;
  }

  workstationAt(x, y) {
    return this.map.workstations.find((w) => {
      const s = { farmhouse: 'house', shipping_bin: 'bin', market_stall: 'stall', well: 'well', workbench: 'bench' }[w.type];
      const r = this.scene.structures[s];
      return r && x >= r.x && x < r.x + r.w && y >= r.z && y < r.z + r.d;
    }) || null;
  }

  /** What the action button would do now (for its icon). */
  preview() {
    const f = this.frontTile();
    if (!f) return this.tool();
    const ws = this.workstationAt(f[0], f[1]);
    if (ws) return { shipping_bin: 'ship', market_stall: 'shop', workbench: 'craft', farmhouse: 'bed', well: 'water' }[ws.type];
    const node = this.liveNodeAt(f[0], f[1]);
    if (node) return WOOD.has(node.type) ? 'axe' : STONE.has(node.type) ? 'pick' : 'hand';
    const plot = this.plotAt(f[0], f[1]);
    if (plot?.crop && cropAge(plot, Date.now()) >= CROPS[plot.crop.cropId].days) return 'hand';
    const t = this.tool();
    if (t === 'seeds') return this.count(this.seedSel) > 0 ? this.seedSel : 'seeds';
    return t;
  }

  useWorkstation(ws) {
    if (ws.type === 'shipping_bin') { this.view.binOpen = true; this.ui.open('ship'); setTimeout(() => { this.view.binOpen = false; }, 600); }
    else if (ws.type === 'market_stall') this.ui.open('shop');
    else if (ws.type === 'workbench') this.ui.open('craft');
    else if (ws.type === 'farmhouse') this.ui.toast('Home sweet home. Eat something from your backpack to restore energy.', 'bed', 3);
    else if (ws.type === 'well') this.ui.toast('Fresh water — your can never runs dry here.', 'water');
  }

  /** The action button: use a building, gather a node, harvest, or work the soil with the tool. */
  primary(tile) {
    if (!this.prediction || this.isBusy()) return;
    const f = tile || this.frontTile();
    if (!f) return;
    const [x, y] = f;
    const ws = this.workstationAt(x, y);
    if (ws) { this.useWorkstation(ws); return; }
    const node = this.liveNodeAt(x, y);
    if (node) { this.gather(node); return; }
    const plot = this.plotAt(x, y);
    const now = Date.now();
    if (plot?.crop && cropAge(plot, now) >= CROPS[plot.crop.cropId].days) { this.farm('harvest', x, y); return; }
    switch (this.tool()) {
      case 'hoe':
        if (plot?.tilled) { this.player.startAction('bump'); return; }
        if (!isTillable(x, y, this.map)) { this.player.startAction('bump'); return; }
        this.farm('till', x, y);
        return;
      case 'can':
        if (!plot?.tilled) { this.ui.toast('Water tilled soil — till it with the hoe first', 'can'); return; }
        if (isWatered(plot, dayIndex(now))) { this.ui.toast(weatherOf(dayIndex(now)) === 'rain' ? 'The rain is watering the farm today' : 'Already watered today', 'water'); return; }
        this.farm('water', x, y);
        return;
      case 'seeds': {
        if (this.count(this.seedSel) <= 0) {
          const any = this.inventory().find((s) => ITEMS[s.itemId]?.category === 'seed');
          if (any) { this.seedSel = any.itemId; this.ui.refreshToolbar(); }
          else { this.ui.toast('No seeds — buy some at Juniper’s stall', 'seeds'); return; }
        }
        if (!plot?.tilled || plot.crop) {
          if (!plot?.tilled && isTillable(x, y, this.map)) this.ui.toast('Till the soil with the hoe first', 'hoe');
          this.player.startAction('bump');
          return;
        }
        this.farm('plant', x, y, this.seedSel);
        return;
      }
      default:
        this.player.startAction(this.tool() === 'pick' ? 'pick' : 'axe');
    }
  }

  farm(type, x, y, itemId) {
    const cost = FARM_ACTIONS[type].energy;
    if (this.energy() < cost) { this.ui.toast('Too tired… eat something to restore energy', 'energy'); this.haptic('error'); return; }
    const cmd = this.send({ type, targetX: x, targetY: y, itemId });
    if (cmd) {
      this.ownActions.push({ cmd, at: Date.now(), event: null });
      this.ui.refreshToolbar();
    }
  }

  gather(node) {
    const t = this.tool();
    if (WOOD.has(node.type) && t !== 'axe' && node.type !== 'branch') { this.ui.toast('Chop trees with the axe', 'axe'); return; }
    if (STONE.has(node.type) && t !== 'pick') { this.ui.toast('Break rocks with the pickaxe', 'pick'); return; }
    const me = this.me();
    if (!me?.position) return;
    if (Math.hypot(node.x - me.position.x, node.y - me.position.y) > RESOURCE_GATHER_RANGE + 0.01) return;
    // the realm only lets a farmer gather standing still (statelessEngine 'gather')
    this.pendingGather = { node, at: Date.now() };
  }

  actionDown(down, fromKey = false) {
    if (this.state === 'title' && down && fromKey && !this.ui.isOpen()) { this.startPlay(); return; }
    if (this.state !== 'play') return;
    if (down && !this.actionHeld) {
      this.actionHeld = true;
      this.repeatDelay = 0.4;
      if (!this.ui.isOpen()) { this.walkPath = null; this.primary(); }
    } else if (!down) {
      this.actionHeld = false;
    }
  }

  onKey(code) {
    if (this.ui.confirmBox) { if (code === 'Escape') this.ui.closeConfirm(); return; }
    if (this.ui.panel) {
      if (code === 'Escape' || (code === 'KeyI' && this.ui.panel.name === 'bag') || (code === 'KeyM' && this.ui.panel.name === 'menu')) this.ui.close();
      return;
    }
    if (this.state !== 'play') return;
    if (code.startsWith('Digit')) {
      const i = +code.slice(5) - 1;
      if (i >= 0 && i < TOOLS.length) this.selectTool(i, true);
    } else if (code === 'KeyI' || code === 'KeyB' || code === 'Tab') this.openBag();
    else if (code === 'Escape' || code === 'KeyM') this.ui.open('menu');
    else if (code === 'KeyF') this.ui.open('farmers');
    else if (code === 'KeyV') this.toggleVoice();
    else if (code === 'Minus' || code === 'NumpadSubtract') this.zoomBy(1.12);
    else if (code === 'Equal' || code === 'NumpadAdd') this.zoomBy(1 / 1.12);
    else if (code === 'KeyQ') this.selectTool((this.sel + TOOLS.length - 1) % TOOLS.length);
    else if (code === 'KeyR') this.selectTool((this.sel + 1) % TOOLS.length);
  }

  openBag() { if (this.ui.panel?.name === 'bag') this.ui.close(); else this.ui.open('bag'); }

  onWheel(dy) {
    if (this.state !== 'play' || this.ui.isOpen()) return;
    this.zoomBy(dy > 0 ? 1.08 : 1 / 1.08);
  }

  zoomBy(k) { this.stage.zoom = clamp(this.stage.zoom * k, 13, 30); }

  onPanel(open, name) {
    this.actionHeld = false;
    this.ui.actionBtn.classList.remove('down');
    if (!open) this.ui.refreshToolbar();
    void name;
  }

  /** Tap a tile: walk there (along walkable tiles) and work it, or use the building you tapped. */
  onTap(sx, sy) {
    if (this.state !== 'play' || this.ui.isOpen() || !this.prediction) return;
    this.ui.hidePicker();
    const g = this.stage.pickGround(sx, sy);
    if (!g) return;
    const tx = Math.floor(g.x), ty = Math.floor(g.z);
    if (!this.scene.inb(tx, ty)) return;
    const at = this.standingTile();
    if (!at) return;
    const ws = this.workstationAt(tx, ty);
    const goal = ws ? [ws.x, ws.y] : [tx, ty];
    const adjacent = Math.max(Math.abs(goal[0] - at[0]), Math.abs(goal[1] - at[1])) <= 1 && !(goal[0] === at[0] && goal[1] === at[1]);
    if (adjacent && (ws || this.liveNodeAt(tx, ty) || !isTileWalkable(tx, ty, this.map.tiles) || this.tileUseful(tx, ty))) {
      this.face(goal[0] - at[0], goal[1] - at[1]);
      if (ws) this.useWorkstation(ws);
      else this.primary(goal);
      return;
    }
    const act = !!ws || !!this.liveNodeAt(tx, ty) || this.tileUseful(tx, ty);
    const path = this.findPath(at, goal, act || !isTileWalkable(tx, ty, this.map.tiles));
    if (!path) return;
    this.walkPath = { steps: path, goal, act, ws };
  }

  tileUseful(x, y) {
    const plot = this.plotAt(x, y);
    const now = Date.now();
    if (plot?.crop && cropAge(plot, now) >= CROPS[plot.crop.cropId].days) return true;
    switch (this.tool()) {
      case 'hoe': return !plot?.tilled && isTillable(x, y, this.map);
      case 'can': return !!plot?.tilled && !isWatered(plot, dayIndex(now));
      case 'seeds': return !!plot?.tilled && !plot.crop && this.count(this.seedSel) > 0;
    }
    return false;
  }

  /** Breadth-first path over walkable tiles; `nextTo` stops beside the goal instead of on it. */
  findPath(from, goal, nextTo) {
    const W = this.scene.W, H = this.scene.H;
    const key = (x, y) => y * W + x;
    const prev = new Map([[key(from[0], from[1]), -1]]);
    const queue = [from];
    const done = (x, y) => (nextTo ? Math.abs(x - goal[0]) + Math.abs(y - goal[1]) === 1 : x === goal[0] && y === goal[1]);
    let end = null;
    if (done(from[0], from[1])) return [];
    while (queue.length) {
      const [x, y] = queue.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || prev.has(key(nx, ny))) continue;
        if (!isTileWalkable(nx, ny, this.map.tiles)) continue;
        prev.set(key(nx, ny), key(x, y));
        if (done(nx, ny)) { end = key(nx, ny); queue.length = 0; break; }
        queue.push([nx, ny]);
      }
      if (prev.size > W * H) break;
    }
    if (end === null) return null;
    const steps = [];
    for (let k = end; k !== key(from[0], from[1]); k = prev.get(k)) steps.unshift([k % W, Math.floor(k / W)]);
    return steps;
  }

  face(dx, dy) {
    const me = this.me();
    if (!me?.position || (!dx && !dy)) return;
    me.position.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
  }

  /** Keyboard / thumb-stick: step to the next tile the way GameView does (one move command per tile). */
  updateMovement(now) {
    const me = this.me();
    if (!me?.position || this.isBusy()) return false;
    const v = this.input.vector();
    let mx = Math.abs(v.x) > 0.35 ? Math.sign(v.x) : 0;
    let my = Math.abs(v.z) > 0.35 ? Math.sign(v.z) : 0;
    if (!mx && !my) return false;
    this.walkPath = null;
    this.pendingGather = null;
    const pos = me.position;
    const cx = Math.round(pos.x), cy = Math.round(pos.y);
    const ok = (x, y) => isTileWalkable(x, y, this.map.tiles);
    let tx = Math.round(pos.x + mx), ty = Math.round(pos.y + my);
    if (mx && my && (!ok(tx, ty) || !ok(cx + mx, cy) || !ok(cx, cy + my))) {
      // slide along walls instead of stopping
      if (ok(Math.round(pos.x + mx), cy)) { ty = cy; my = 0; }
      else if (ok(cx, Math.round(pos.y + my))) { tx = cx; mx = 0; }
    }
    if (!ok(tx, ty)) { this.face(mx, my); return true; }
    if (tx !== pos.targetX || ty !== pos.targetY) this.send({ type: 'move', targetX: tx, targetY: ty, clientTimestamp: now });
    return true;
  }

  updateWalkPath(now) {
    const wp = this.walkPath, me = this.me();
    if (!wp || !me?.position) return;
    const pos = me.position;
    const near = Math.hypot(pos.x - pos.targetX, pos.y - pos.targetY) < 0.35;
    if (!near && pos.moving) return;
    if (wp.steps.length) {
      const [nx, ny] = wp.steps.shift();
      this.send({ type: 'move', targetX: nx, targetY: ny, clientTimestamp: now });
      return;
    }
    if (pos.moving && Math.hypot(pos.x - pos.targetX, pos.y - pos.targetY) > 0.02) return;
    this.walkPath = null;
    const at = this.standingTile();
    if (!at) return;
    const [gx, gy] = wp.goal;
    if (gx !== at[0] || gy !== at[1]) this.face(gx - at[0], gy - at[1]);
    if (wp.ws) this.useWorkstation(wp.ws);
    else if (wp.act) this.primary([gx, gy]);
  }

  updateGather(now) {
    const g = this.pendingGather, me = this.me();
    if (!g || !me?.position) return;
    if (now - g.at > 4000) { this.pendingGather = null; return; }
    // wait until our last step has landed everywhere before gathering
    if (me.position.moving || now - (this.lastMoveAt || 0) < 160) return;
    this.pendingGather = null;
    this.face(g.node.x - me.position.x, g.node.y - me.position.y);
    this.send({ type: 'gather', nodeId: g.node.id, clientTimestamp: now });
  }

  // ---------- frame loop ----------
  loop(t) {
    this.raf = requestAnimationFrame(this.loopFn);
    let dt = (t - this.last) / 1000;
    this.last = t;
    if (!(dt > 0)) dt = 0.016;
    this.frameAvg += (Math.min(dt, 0.25) * 1000 - this.frameAvg) * 0.05;
    dt = Math.min(dt, 0.05);
    this.time += dt;
    SHARED.uTime.value = this.time;
    this.adaptCooldown -= dt;
    if (this.adaptCooldown <= 0) { this.adaptCooldown = 2; this.stage.adapt(this.frameAvg); }
    this.fx.setScale(this.stage.renderer.getPixelRatio(), this.stage.camera.fov);
    const now = Date.now();

    if (this.state === 'play' && this.prediction) this.updatePlay(dt, now);
    else if (this.state === 'edit' && this.editor) this.editor.update(this.time);
    else this.player.update(dt);

    const c = this.clock();
    const hour = c.minutes / 60;
    if (this.state !== 'play') this.stage.focus.set(this.scene.W / 2, 0, this.scene.H / 2);
    this.stage.setTime(this.state === 'title' ? 9.5 : this.state === 'edit' ? 11 : hour, c.weather);
    this.view.setNight(this.stage.night);
    this.stage.lantern.position.set(this.player.pos.x, 1.6, this.player.pos.z + 0.4);
    if (this.state === 'play') this.stage.setFocus(this.player.pos.x, this.player.pos.z);
    this.stage.updateCamera(dt);
    this.merchant.update(dt, this.player, this.shopOpen());
    this.view.update(dt, this.time);
    this.weather.update(dt, this.time, this.stage.focus, c.season, this.stage.night, this.treeSpots || []);
    this.ambient(dt);
    this.view.sync();
    this.fx.update(dt, this.time);
    this.ui.frame(dt);
    this.sound.update(dt);
    this.stage.render();
  }

  updatePlay(dt, now) {
    const paused = this.ui.isOpen();
    if (!paused) {
      if (this.updateMovement(now)) this.lastMoveAt = now;
      this.updateWalkPath(now);
      this.updateGather(now);
      if (this.actionHeld && !this.isBusy()) {
        this.repeatDelay -= dt;
        if (this.repeatDelay <= 0) { this.repeatDelay = 0.12; this.primary(); }
      }
    }
    if (this.me()?.position?.moving) this.lastMoveAt = now;
    // the template's per-frame simulation step (movement for every entity, leader-side upkeep)
    this.prediction.updateSimulation(dt, now);
    this.projTimer -= dt;
    if (this.projTimer <= 0) {
      this.projTimer = 0.12;
      this.syncProjection(now);
    }
    this.rigs.update(dt, this.prediction.localEntities.values(), now, this.speaking);
    if (this.voiceRing.visible) this.voiceRing.position.set(this.player.pos.x, 0.03, this.player.pos.z);
    // tile cursor in front of the farmer
    const f = this.frontTile();
    this.cursor.visible = !paused && !!f && this.scene.inb(f[0], f[1]);
    if (f) this.cursor.position.set(f[0] + 0.5, 0, f[1] + 0.5);
    this.cursor.userData.mat.opacity = 0.55 + Math.sin(this.time * 5) * 0.25;
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.1;
      this.updateVoice();
      this.ui.update();
      this.ui.setActionIcon(this.preview());
      this.applyDay();
      this.updateMusic();
      if (this.ui.panel) this.ui.refreshSoon();
    }
  }

  applyDay(force = false) {
    const c = this.clock();
    const key = `${c.season}:${c.weather}`;
    if (!force && key === this.dayKey) return;
    this.dayKey = key;
    this.view.setSeason(c.season);
    this.weather.set(c.weather);
    this.sound.setRain(c.weather === 'rain');
    this.view.dirty = true;
  }

  updateMusic(force = false) {
    const h = this.clock().minutes / 60;
    const want = this.state === 'title' ? 'day' : h >= 19.5 || h < 6 ? 'night' : 'day';
    if (force || this.sound.want !== want) this.sound.setMusic(want);
  }

  // sparkles on ripe crops, chimney smoke, trees for falling leaves
  ambient(dt) {
    const W = this.scene, p = this.player;
    this.sparkTimer -= dt;
    if (this.sparkTimer <= 0) {
      this.sparkTimer = 0.5;
      const cx = Math.floor(p.pos.x), cz = Math.floor(p.pos.z);
      const ripe = [], trees = [];
      for (let z = Math.max(2, cz - 9); z < Math.min(W.H - 2, cz + 9); z++) for (let x = Math.max(2, cx - 7); x < Math.min(W.W - 2, cx + 8); x++) {
        const i = W.idx(x, z);
        const c = W.crop[i];
        if (c && c.age >= CROPS[c.id].days) ripe.push([x, z]);
        const o = W.obj[i];
        if (o && o.k === 'tree' && trees.length < 30) trees.push({ x: x + 0.5, z: z + 0.5 });
      }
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

  // ---------- settings & saving (the farm itself lives in the realm) ----------
  setSetting(k, v) {
    this.settings[k] = v;
    if (k === 'sfx' && Math.random() < 0.3) this.sound.play('tap');
  }

  toggleSetting(k) {
    if (k === 'haptics') this.settings.haptics = !this.settings.haptics;
    if (k === 'quality') {
      this.settings.quality = this.settings.quality === 'high' ? 'low' : 'high';
      this.stage.setQuality(this.settings.quality);
    }
    this.save();
  }

  save() {
    if (this.mode !== 'play') return;
    const data = { v: 3, name: this.profile.name, seedSel: this.seedSel, settings: { ...this.settings } };
    try { window.lib.saveUserGameState(data).catch(() => {}); } catch (e) { /* no saves here */ }
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    for (const [t, ev, fn] of this.listeners) t.removeEventListener(ev, fn);
    if (this.voice) safe(() => this.voice.destroy());
    if (this.prediction) safe(() => this.prediction.multiTab.destroy());
    this.input.dispose();
    if (this.editor) this.editor.dispose();
    this.rigs.clear();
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

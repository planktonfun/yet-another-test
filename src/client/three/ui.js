// ============================================================
// ui.js — all DOM UI in the 720×1280 frame: title screen, HUD
// (realm clock, energy, gold, farmers online), toolbar, thumb-stick
// and action button, toasts, floating pickups and the panels
// (Juniper's stall, shipping bin, workbench, backpack, farmers,
// settings, help). Every button that changes the farm sends a
// template command through the app (app.buy, app.ship, ...).
// ============================================================
import { icon } from './icons.js';
import { CROPS, ITEMS, SEASONS, TOOLS, RECIPE_LIST, MERCHANT_LINES } from './palette.js';
import { el, formatGold, formatClock } from './util.js';
import { GAME_CONFIG } from '../../config/game.config.ts';
import { seedPrice, isShippable, SEASON_NAMES } from '../../shared/domain/farming.ts';
import { VOICE_PROXIMITY_RADIUS } from '../../shared/domain/voice.ts';

const TOOL_ICON = { hoe: 'hoe', can: 'can', axe: 'axe', pick: 'pick', seeds: 'seeds' };
const W_ICON = { sun: 'sun', rain: 'rain', snow: 'snow' };
const LIVE_PANELS = new Set(['shop', 'ship', 'bag', 'craft', 'farmers']);

export class UI {
  constructor(app, root, touch) {
    this.app = app;
    this.root = root;
    this.touch = touch;
    this.floats = [];
    this.panel = null;
    this.confirmBox = null;
    this.lastHud = {};
    root.classList.toggle('touch', touch);

    this.touchLayer = el('div', 'touch-layer');
    this.worldLayer = el('div', 'world-ui');
    root.append(this.touchLayer, this.worldLayer);

    // ---- HUD ----
    const hud = (this.hud = el('div', 'hud hidden'));
    hud.innerHTML = `
      <div class="clock-card">
        <div class="cc-row"><span class="cc-season"></span><span class="cc-day"></span><span class="cc-weather"></span></div>
        <div class="cc-time"></div>
        <div class="energy"><span class="en-icon">${icon('energy')}</span><div class="en-bar"><i></i></div></div>
      </div>
      <div class="voice-box hidden">
        <button class="rbtn voice-btn" aria-label="Proximity voice chat [V]">${icon('micOff')}</button>
        <div class="voice-panel hidden"></div>
      </div>
      <div class="top-right">
        <button class="rbtn bag-btn" aria-label="Backpack">${icon('bag')}</button>
        <button class="rbtn menu-btn" aria-label="Menu">${icon('menu')}</button>
        <div class="gold-pill"><span>${icon('coin')}</span><b class="gold-val">0</b></div>
        <button class="farm-pill" aria-label="Farmers in the realm"><span>${icon('people')}</span><b class="farm-count">1</b></button>
      </div>
      <div class="toasts"></div>
      <div class="joy"><div class="joy-knob"></div></div>
      <button class="action-btn" aria-label="Use"><span class="ab-icon"></span></button>
      <div class="picker hidden"></div>
      <div class="toolbar"></div>
      <div class="edit-pill hidden"><span class="ep-text">Drag a building to move it</span><span class="ep-sel"></span></div>
    `;
    root.append(hud);
    this.q = (s) => hud.querySelector(s);
    this.joyEl = this.q('.joy');
    this.knob = this.q('.joy-knob');
    this.actionBtn = this.q('.action-btn');
    this.toolbar = this.q('.toolbar');
    this.picker = this.q('.picker');
    for (let i = 0; i < TOOLS.length; i++) {
      const s = el('button', 'slot');
      s.dataset.i = i;
      s.innerHTML = `<span class="s-icon"></span><span class="s-count"></span><span class="s-key">${i + 1}</span>`;
      this.toolbar.append(s);
    }
    this.toolbar.addEventListener('click', (e) => {
      const b = e.target.closest('.slot');
      if (b) this.app.selectTool(+b.dataset.i, true);
    });
    this.q('.bag-btn').addEventListener('click', () => { this.tap(); this.app.openBag(); });
    this.q('.menu-btn').addEventListener('click', () => { this.tap(); this.open('menu'); });
    this.q('.farm-pill').addEventListener('click', () => { this.tap(); this.open('farmers'); });
    this.q('.voice-btn').addEventListener('click', () => { this.tap(); this.app.toggleVoice(); });
    const ab = this.actionBtn;
    ab.addEventListener('pointerdown', (e) => { e.preventDefault(); ab.classList.add('down'); this.app.actionDown(true); });
    const up = () => { ab.classList.remove('down'); this.app.actionDown(false); };
    ab.addEventListener('pointerup', up);
    ab.addEventListener('pointercancel', up);
    ab.addEventListener('pointerleave', up);
    this.picker.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick]');
      if (b) { this.tap(); this.app.pickSeed(b.dataset.pick); }
      this.hidePicker();
    });

    // ---- panels, title, fade ----
    this.panels = el('div', 'panels');
    root.append(this.panels);
    this.panels.addEventListener('click', (e) => this.onPanelClick(e));
    this.titleEl = el('div', 'title hidden');
    root.append(this.titleEl);
    this.fadeEl = el('div', 'fade');
    root.append(this.fadeEl);
    this.loadingEl = el('div', 'loading', `<div class="logo">${logo()}</div><div class="spinner"></div>`);
    root.append(this.loadingEl);
  }

  tap() { this.app.sound.play('tap'); this.app.haptic('tick'); }

  // ---------- title ----------
  showTitle() {
    this.loadingEl.classList.add('gone');
    this.titleEl.classList.remove('hidden');
    this.titleEl.innerHTML = `
      <div class="logo big">${logo()}</div>
      <div class="title-buttons">
        <button class="btn big green" data-t="play">${icon('play')}<span>Enter the Farm</span></button>
        <div class="title-code">${icon('people')}<span>Realm <b>${escapeHtml(GAME_CONFIG.game.realmName)}</b> · everyone farms together</span></div>
      </div>
      <div class="title-corner">
        <button class="rbtn" data-t="settings">${icon('gear')}</button>
        <button class="rbtn" data-t="help">${icon('info')}</button>
      </div>`;
    this.titleEl.onclick = (e) => {
      const b = e.target.closest('[data-t]');
      if (!b) return;
      this.app.sound.unlock();
      this.tap();
      const t = b.dataset.t;
      if (t === 'play') this.app.startPlay();
      else this.open(t);
    };
  }

  hideTitle() { this.titleEl.classList.add('hidden'); this.loadingEl.classList.add('gone'); }
  showHud(on) { this.hud.classList.toggle('hidden', !on); }

  fade(on, slow = false) {
    this.fadeEl.classList.toggle('slow', slow);
    this.fadeEl.classList.toggle('on', on);
  }

  // ---------- HUD ----------
  update(force = false) {
    const app = this.app;
    const L = this.lastHud;
    const set = (key, val, fn) => { if (force || L[key] !== val) { L[key] = val; fn(val); } };
    const c = app.clock();
    set('season', c.season, (v) => { this.q('.cc-season').innerHTML = icon(SEASONS[v].id); });
    set('day', `${SEASONS[c.season].name} ${c.dayOfSeason}`, (v) => { this.q('.cc-day').textContent = v; });
    set('weather', c.weather, (v) => { this.q('.cc-weather').innerHTML = icon(W_ICON[v]); });
    set('time', formatClock(c.minutes), (v) => {
      const t = this.q('.cc-time');
      t.textContent = v;
      t.classList.toggle('late', c.minutes >= 22 * 60 || c.minutes < 5 * 60);
    });
    set('gold', app.count('gold'), (v) => { this.q('.gold-val').textContent = formatGold(v); });
    const ef = Math.round((app.energy() / app.maxEnergy()) * 100);
    set('energy', ef, (v) => {
      const bar = this.q('.en-bar i');
      bar.style.transform = `scaleX(${v / 100})`;
      bar.classList.toggle('low', v < 25);
    });
    set('online', app.onlineCount(), (v) => { this.q('.farm-count').textContent = String(v); });
    set('net', app.netStatus(), (v) => { this.q('.farm-pill').classList.toggle('offline', v !== 'online'); });
  }

  refreshToolbar() {
    const app = this.app;
    TOOLS.forEach((t, i) => {
      const s = this.toolbar.children[i];
      s.classList.toggle('sel', app.sel === i);
      let ic = TOOL_ICON[t], count = '';
      if (t === 'seeds') { const n = app.count(app.seedSel); if (n > 0) ic = app.seedSel; count = n > 0 ? n : ''; }
      if (s.dataset.icon !== ic) { s.dataset.icon = ic; s.querySelector('.s-icon').innerHTML = icon(ic); }
      s.querySelector('.s-count').textContent = count;
      s.classList.toggle('empty', t === 'seeds' && count === '');
    });
    this.update();
  }

  setActionIcon(id) {
    if (this._actIcon === id) return;
    this._actIcon = id;
    this.q('.ab-icon').innerHTML = icon(id);
  }

  setJoy(j) {
    if (!this.touch) return;
    this.joyEl.style.transform = `translate(${j.bx - 85}px, ${j.by - 85}px)`;
    this.joyEl.classList.toggle('active', j.active);
    this.knob.style.transform = `translate(${j.x * 72}px, ${j.y * 72}px)`;
  }

  showPicker() {
    const app = this.app;
    const ids = app.inventory().map((s) => s.itemId).filter((k) => ITEMS[k]?.category === 'seed');
    if (!ids.length) { this.toast('No seeds — buy some at Juniper’s stall', 'seeds'); return; }
    this.picker.innerHTML = ids.map((id) => `<button class="pick ${id === app.seedSel ? 'sel' : ''}" data-pick="${id}">${icon(id)}<b>${app.count(id)}</b></button>`).join('');
    this.picker.classList.remove('hidden');
  }

  hidePicker() { this.picker.classList.add('hidden'); }

  toast(text, ic = null, dur = 2.4) {
    const box = this.q('.toasts');
    while (box.children.length >= 3) box.firstChild.remove();
    const t = el('div', 'toast', `${ic ? `<span class="t-icon">${icon(ic)}</span>` : ''}<span>${escapeHtml(text)}</span>`);
    box.append(t);
    setTimeout(() => t.classList.add('out'), dur * 1000);
    setTimeout(() => t.remove(), dur * 1000 + 400);
  }

  float(x, y, z, ic, text) {
    const f = el('div', 'floater', `<span class="f-icon">${icon(ic)}</span><b>${escapeHtml(text)}</b>`);
    this.worldLayer.append(f);
    this.floats.push({ el: f, x, y, z, t: 0 });
  }

  frame(dt) {
    const st = this.app.stage;
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.t += dt;
      const p = st.project(f.x, f.y + f.t * 0.9, f.z);
      f.el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) scale(${Math.min(1, f.t * 6)})`;
      f.el.style.opacity = f.t > 0.8 ? Math.max(0, 1 - (f.t - 0.8) / 0.4) : 1;
      if (f.t > 1.2) { f.el.remove(); this.floats.splice(i, 1); }
    }
  }

  // ---------- proximity voice (the template's ProximityVoice) ----------
  showVoice(on) {
    this.q('.voice-box').classList.toggle('hidden', !on);
    if (!on) this.setVoice('off', null);
  }

  setVoice(status, error) {
    const b = this.q('.voice-btn');
    b.classList.toggle('on', status === 'on');
    b.classList.toggle('wait', status === 'requesting-mic');
    b.classList.toggle('error', status === 'error');
    b.innerHTML = icon(status === 'on' ? 'mic' : 'micOff');
    b.setAttribute('aria-pressed', String(status === 'on'));
    const panel = this.q('.voice-panel');
    if (status === 'requesting-mic') {
      panel.classList.remove('hidden');
      panel.innerHTML = `<div class="vp-note">Waiting for microphone permission…</div>`;
    } else if (status !== 'on') {
      panel.classList.add('hidden');
      b.classList.remove('speaking');
    }
    if (status === 'on') this.toast(`Voice on — farmers within ${VOICE_PROXIMITY_RADIUS} tiles can hear you`, 'mic', 2.6);
    if (status === 'error' && error) this.toast(error, 'micOff', 4);
  }

  /** Who is in earshot, how loud, and who is talking (from ProximityVoice.getPeerStates). */
  updateVoice(peers, selfSpeaking, online) {
    this.q('.voice-btn').classList.toggle('speaking', selfSpeaking);
    const panel = this.q('.voice-panel');
    const inRange = peers.filter((p) => p.volume > 0).sort((a, b) => b.volume - a.volume);
    const far = peers.length - inRange.length;
    let h = online ? '' : `<div class="vp-note warn">P2P is offline — voice reconnects when it's back.</div>`;
    if (!inRange.length) {
      h += `<div class="vp-note">No one in earshot (${VOICE_PROXIMITY_RADIUS} tiles).${far ? ` ${far} in voice farther away.` : ''}</div>`;
    } else {
      h += inRange.slice(0, 5).map((p) => `<div class="vp-row"><span class="vp-dot ${p.speaking ? 'on' : p.connected ? '' : 'wait'}"></span><span class="vp-name">${escapeHtml(p.name)}</span><span class="vp-vol"><i style="width:${Math.round(p.volume * 100)}%"></i></span></div>`).join('');
      if (far) h += `<div class="vp-note">+${far} farther away</div>`;
    }
    if (panel.dataset.h !== h) { panel.dataset.h = h; panel.innerHTML = h; }
    panel.classList.remove('hidden');
  }

  // ---------- edit mode ----------
  showEditPill(on, label = '') {
    this.q('.edit-pill').classList.toggle('hidden', !on);
    this.q('.ep-sel').textContent = label;
  }

  // ---------- panels ----------
  isOpen() { return !!this.panel || !!this.confirmBox; }

  open(name, opts = {}) {
    this.close(true);
    this.hidePicker();
    this.panel = { name, tab: opts.tab || null, sel: null, opts };
    this.render();
    this.app.onPanel(true);
  }

  close(silent = false) {
    if (!this.panel) return;
    const name = this.panel.name;
    this.panel = null;
    this.panels.innerHTML = '';
    if (!silent) this.app.onPanel(false, name);
  }

  /** The farm changed under an open panel (a confirmed command, another farmer): re-render soon. */
  refreshSoon() {
    if (!this.panel || !LIVE_PANELS.has(this.panel.name) || this._refreshT) return;
    this._refreshT = setTimeout(() => {
      this._refreshT = null;
      if (!this.panel || this.panels.querySelector('input:focus')) return;
      const sig = this.panelSig();
      if (sig !== this.lastSig) this.rerender();
    }, 200);
  }

  panelSig() {
    const app = this.app;
    return JSON.stringify([app.inventory(), app.clock().day, app.shopOpen(), app.craftJob(), app.pendingPayout(), this.panel?.name === 'farmers' ? app.farmers() : 0]);
  }

  render() {
    const P = this.panel;
    if (!P) return;
    const app = this.app;
    let title = '', ic = 'bag', tabs = null, body = '', foot = '';
    switch (P.name) {
      case 'shop': {
        title = "Juniper's Stall"; ic = 'shop';
        const line = MERCHANT_LINES[app.clock().day % MERCHANT_LINES.length];
        body = `<div class="say">${icon('heart')}<span>“${line}”</span></div>` + this.shopBody();
        break;
      }
      case 'ship': {
        title = 'Shipping Bin'; ic = 'ship';
        body = this.shipBody();
        foot = `<div class="foot-total">Paid at dawn <b>${icon('coin')} ${formatGold(app.pendingPayout())}g</b></div>`;
        break;
      }
      case 'craft': {
        title = 'Workbench'; ic = 'craft';
        body = this.craftBody();
        break;
      }
      case 'bag': {
        title = 'Backpack'; ic = 'bag';
        body = this.bagBody();
        break;
      }
      case 'menu': {
        title = 'Menu'; ic = 'menu';
        body = `<div class="menu-list">
          <button class="btn big green" data-a="close">${icon('play')}<span>Resume</span></button>
          <button class="btn big" data-a="goto" data-v="farmers">${icon('people')}<span>Farmers</span></button>
          <button class="btn big" data-a="goto" data-v="settings">${icon('gear')}<span>Settings</span></button>
          <button class="btn big" data-a="goto" data-v="help">${icon('info')}<span>How to Play</span></button>
          <button class="btn big brown" data-a="leave">${icon('leave')}<span>Leave the Farm</span></button>
        </div>`;
        break;
      }
      case 'farmers': {
        title = 'Farmers'; ic = 'people';
        body = this.farmersBody();
        break;
      }
      case 'settings': {
        const st = app.settings;
        title = 'Settings'; ic = 'gear';
        body = `
          <div class="set-row">${icon('music')}<span>Music</span><input type="range" min="0" max="1" step="0.05" value="${st.music}" data-set="music"></div>
          <div class="set-row">${icon('speaker')}<span>Sounds</span><input type="range" min="0" max="1" step="0.05" value="${st.sfx}" data-set="sfx"></div>
          <div class="set-row">${icon('vibrate')}<span>Vibration</span><button class="toggle ${st.haptics ? 'on' : ''}" data-a="toggle" data-v="haptics"><i></i></button></div>
          <div class="set-row">${icon('eye')}<span>High detail</span><button class="toggle ${st.quality === 'high' ? 'on' : ''}" data-a="toggle" data-v="quality"><i></i></button></div>
          <div class="set-row">${icon('zoomIn')}<span>Camera</span><button class="btn small" data-a="zoom" data-v="-1">${icon('zoomIn')}</button><button class="btn small" data-a="zoom" data-v="1">${icon('zoomOut')}</button></div>`;
        break;
      }
      case 'help': {
        title = 'How to Play'; ic = 'info';
        body = `<div class="help">
          <p><b>${icon('people')} One farm for everyone.</b> Every player who opens Sunpatch Acres farms the same fields — you see each other work in real time.</p>
          <p><b>${icon('hoe')} Till</b> grass in the field, <b>${icon('seeds')} plant</b> seeds and <b>${icon('can')} water</b> them each day. A crop grows one day for every day it was watered (rain counts).</p>
          <p><b>${icon('hand')} Harvest</b> ripe crops and drop them in the <b>${icon('ship')} shipping bin</b> — the gold arrives at dawn.</p>
          <p><b>${icon('axe')} Chop</b> trees and branches, <b>${icon('pick')} break</b> rocks; they grow back after a while. Cook and craft at the <b>${icon('craft')} workbench</b>.</p>
          <p><b>${icon('energy')} Energy</b> drops as you work and slowly comes back; eat crops or dishes from the backpack to recover faster. You can give items to farmers standing near you.</p>
          ${this.app.voiceAllowed ? `<p><b>${icon('mic')} Proximity voice:</b> tap the microphone (or press V) to talk — farmers hear you louder the closer you stand, and not at all beyond ${VOICE_PROXIMITY_RADIUS} tiles.</p>` : ''}
          <p class="keys">${this.touch ? 'Drag on the left to walk · big button to work · tap a tile to walk there and work it · pinch to zoom' : 'WASD / arrows walk · Space or E work · 1–5 tools · I backpack · F farmers · V voice · Esc menu · wheel zoom · click a tile to walk there and work it'}</p>
        </div>`;
        break;
      }
    }
    const noClose = false;
    const tabHtml = tabs ? `<div class="tabs">${tabs.map(([k, l]) => `<button class="tab ${P.tab === k ? 'on' : ''}" data-a="tab" data-v="${k}">${l}</button>`).join('')}</div>` : '';
    this.panels.innerHTML = `<div class="panel-wrap" data-a="${noClose ? '' : 'backdrop'}">
      <div class="panel">
        <div class="ph"><span class="ph-icon">${icon(ic)}</span><span class="ph-title">${title}</span><button class="x" data-a="close">${icon('close')}</button></div>
        ${tabHtml}
        <div class="pb">${body}</div>
        ${foot ? `<div class="pf">${foot}</div>` : ''}
      </div></div>`;
    const pb = this.panels.querySelector('.pb');
    if (pb && P.scroll) pb.scrollTop = P.scroll;
    this.panels.querySelectorAll('input[type=range]').forEach((inp) => {
      inp.addEventListener('input', () => this.app.setSetting(inp.dataset.set, parseFloat(inp.value)));
    });
    this.lastSig = this.panelSig();
  }

  rerender() {
    if (!this.panel) return;
    const pb = this.panels.querySelector('.pb');
    this.panel.scroll = pb ? pb.scrollTop : 0;
    this.render();
  }

  shopBody() {
    const app = this.app;
    if (!app.shopOpen()) return `<div class="empty-note">The stall is closed. Juniper opens at 6 AM and closes at 10 PM.</div>`;
    const c = app.clock();
    const gold = app.count('gold');
    return app.seedsForSale().map((seedId) => {
      const crop = CROPS[ITEMS[seedId].cropId];
      const p = seedPrice(seedId);
      return `<div class="row"><span class="r-icon">${icon(seedId)}</span>
        <div class="r-main"><b>${crop.name}</b><small>${crop.days} watered days${crop.regrow ? ' · regrows' : ''} · sells ${formatGold(crop.sellPrice)}g</small><small class="own">Have ${app.count(seedId)}</small></div>
        <div class="r-buy"><span class="chip ${gold >= p ? '' : 'bad'}">${icon('coin')}${p}</span>
        <div class="r-btns"><button class="btn small" data-a="buy" data-v="${seedId}" data-n="1">+1</button><button class="btn small green" data-a="buy" data-v="${seedId}" data-n="5">+5</button></div></div></div>`;
    }).join('') + `<div class="empty-note">${SEASONS[c.season].name} seeds. New seeds arrive every ${SEASON_NAMES.length === 4 ? 'season' : 'week'}.</div>`;
  }

  shipBody() {
    const app = this.app;
    const ids = app.inventory().map((s) => s.itemId).filter((k) => isShippable(k)).sort((a, b) => catOrder(a) - catOrder(b));
    const produce = ids.filter((k) => ['crop', 'artisan'].includes(ITEMS[k].category));
    let h = produce.length ? `<button class="btn big green wide" data-a="shipall">${icon('ship')}<span>Ship all produce</span></button>` : '';
    if (!ids.length) h += `<div class="empty-note">Nothing to ship yet — harvest some crops!</div>`;
    h += ids.map((id) => `<div class="row slim"><span class="r-icon">${icon(id)}</span>
      <div class="r-main"><b>${ITEMS[id].name}</b><small>× ${app.count(id)} · ${formatGold(ITEMS[id].value)}g each</small></div>
      <div class="r-btns"><button class="btn small" data-a="ship" data-v="${id}" data-n="1">1</button><button class="btn small green" data-a="ship" data-v="${id}" data-n="999">All</button></div></div>`).join('');
    return h;
  }

  craftBody() {
    const app = this.app;
    const job = app.craftJob();
    let h = job
      ? `<div class="say">${icon('craft')}<span>${escapeHtml(job.text)}</span></div>`
      : '';
    h += RECIPE_LIST.map((r) => {
      const can = r.ingredients.every((ing) => app.count(ing.itemId) >= ing.quantity);
      const chips = r.ingredients.map((ing) => `<span class="chip ${app.count(ing.itemId) >= ing.quantity ? '' : 'bad'}">${icon(ing.itemId)}${ing.quantity}</span>`).join('');
      const out = ITEMS[r.outputItemId];
      return `<div class="row"><span class="r-icon">${icon(r.outputItemId)}</span>
        <div class="r-main"><b>${out.name}</b><small>${escapeHtml(r.description)} · ${(r.durationPerUnitMs / 1000).toFixed(1)}s${out.effect?.energy ? ` · ${icon('energy')} +${out.effect.energy}` : ''} · ${formatGold(out.value)}g</small><div class="chips">${chips}</div></div>
        <div class="r-buy"><button class="btn green" data-a="craft" data-v="${r.id}" ${can && !job ? '' : 'disabled'}>Craft</button></div></div>`;
    }).join('');
    return h;
  }

  bagBody() {
    const app = this.app;
    const ids = app.inventory().map((s) => s.itemId).sort((a, b) => catOrder(a) - catOrder(b));
    if (!ids.length) return `<div class="empty-note">Your backpack is empty.</div>`;
    const sel = this.panel.sel && app.count(this.panel.sel) > 0 ? this.panel.sel : null;
    let h = `<div class="grid">${ids.map((id) => `<button class="cell ${id === sel ? 'sel' : ''}" data-a="item" data-v="${id}">${icon(id)}<b>${formatGold(app.count(id))}</b></button>`).join('')}</div>`;
    if (sel) {
      const it = ITEMS[sel];
      const near = app.nearbyFarmers();
      h += `<div class="detail"><span class="r-icon">${icon(sel)}</span><div class="r-main"><b>${it.name}</b><small>${it.value ? `Ships for ${formatGold(it.value)}g` : ''}${it.effect?.energy ? ` · ${icon('energy')} +${it.effect.energy}` : ''}${it.description ? ' · ' + escapeHtml(it.description) : ''}</small></div>
        ${it.effect?.energy ? `<button class="btn green" data-a="eat" data-v="${sel}">Eat</button>` : ''}
        ${it.category === 'seed' ? `<button class="btn green" data-a="useseed" data-v="${sel}">Plant</button>` : ''}</div>`;
      if (near.length) {
        h += near.map((f) => `<div class="row slim"><span class="r-icon">${icon('people')}</span><div class="r-main"><b>Give to ${escapeHtml(f.name)}</b></div>
          <div class="r-btns"><button class="btn small" data-a="give" data-v="${sel}" data-t="${f.id}" data-n="1">1</button><button class="btn small green" data-a="give" data-v="${sel}" data-t="${f.id}" data-n="999">All</button></div></div>`).join('');
      } else {
        h += `<div class="empty-note">Stand next to another farmer to give them items.</div>`;
      }
    } else {
      h += `<div class="empty-note">Tap an item for details.</div>`;
    }
    return h;
  }

  farmersBody() {
    const app = this.app;
    const status = app.netStatus();
    const list = app.farmers();
    let h = `<div class="code-card"><small>Realm</small><b class="big-code" style="font-size:44px;letter-spacing:3px">${escapeHtml(GAME_CONFIG.game.realmName)}</b><span>${list.length} farmer${list.length === 1 ? '' : 's'} here · everyone who opens the game joins this farm</span></div>`;
    if (status !== 'online') h += `<div class="say warn">${icon('people')}<span>${status === 'connecting' ? 'Connecting to the realm…' : "Can't reach the realm right now — farmers on other devices will appear once it reconnects."}</span></div>`;
    h += list.map((f) => `<div class="row slim farmer" style="border-left: 12px solid ${f.color}"><span class="r-icon">${icon('people')}</span>
      <div class="r-main"><b>${escapeHtml(f.name)}${f.me ? ' <em>(you)</em>' : ''}</b><small>${f.leader ? 'Keeping the realm in sync' : 'Farming'}</small></div>
      ${f.leader ? `<span class="chip gold">${icon('star')}Host</span>` : ''}</div>`).join('');
    h += `<div class="set-row name-row"><span>Name</span><input class="in-name" type="text" maxlength="14" autocomplete="off" spellcheck="false" value="${escapeHtml(app.profile.name)}"><button class="btn small green" data-a="rename">Save</button></div>`;
    return h;
  }

  onPanelClick(e) {
    const t = e.target.closest('[data-a]');
    if (!t) return;
    const a = t.dataset.a, v = t.dataset.v, n = +t.dataset.n || 1;
    if (a === 'backdrop' && e.target !== t) return;
    if (t.disabled || !a) return;
    const app = this.app;
    if (this.confirmBox && t.closest('.confirm')) return;
    this.tap();
    switch (a) {
      case 'backdrop': case 'close': this.close(); return;
      case 'tab': this.panel.tab = v; this.panel.scroll = 0; this.render(); return;
      case 'goto': this.open(v); return;
      case 'leave': this.confirm('Leave the farm?', 'You can come back any time — the farm keeps growing.', () => app.leave(), 'Leave'); return;
      case 'buy': app.buy(v, n); break;
      case 'ship': app.ship(v, n); break;
      case 'shipall': for (const s of app.inventory()) if (['crop', 'artisan'].includes(ITEMS[s.itemId]?.category)) app.ship(s.itemId, s.quantity); break;
      case 'craft': app.craft(v, 1); break;
      case 'item': this.panel.sel = v; break;
      case 'eat': if (app.eat(v)) { this.close(); return; } break;
      case 'useseed': app.pickSeed(v); this.close(); return;
      case 'give': app.give(+t.dataset.t, v, n); break;
      case 'rename': { const inp = this.panels.querySelector('.in-name'); if (inp) app.rename(inp.value); break; }
      case 'toggle': app.toggleSetting(v); break;
      case 'zoom': app.zoomBy(n > 0 ? 1.15 : 1 / 1.15); return;
    }
    this.refreshToolbar();
    this.rerender();
  }

  confirm(title, msg, yes, yesLabel = 'Yes') {
    this.closeConfirm();
    const box = el('div', 'confirm-wrap', `<div class="confirm"><b>${title}</b>${msg ? `<p>${msg}</p>` : ''}
      <div class="c-btns"><button class="btn mid" data-c="no">Not yet</button><button class="btn mid green" data-c="yes">${yesLabel}</button></div></div>`);
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-c]');
      if (!b && e.target !== box) return;
      this.tap();
      const ok = b && b.dataset.c === 'yes';
      this.closeConfirm();
      if (ok) yes();
    });
    this.root.append(box);
    this.confirmBox = box;
    this.app.onPanel(true);
  }

  closeConfirm() {
    if (!this.confirmBox) return;
    this.confirmBox.remove();
    this.confirmBox = null;
    if (!this.panel) this.app.onPanel(false, 'confirm');
  }

  dispose() {
    this.root.innerHTML = '';
  }
}

function catOrder(id) {
  const c = ITEMS[id]?.category;
  return ({ currency: 0, crop: 1, artisan: 2, seed: 3, resource: 4 }[c] ?? 9) * 1000 + id.length;
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function logo() {
  return `<div class="logo-sun">${icon('sun')}</div><div class="logo-text"><span>Sunpatch</span><span>Acres</span></div>`;
}

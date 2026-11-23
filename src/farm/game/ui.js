// ============================================================
// ui.js — all DOM UI in the 720×1280 frame: title screen, HUD
// (clock, energy, gold), toolbar, thumb-stick and action button,
// toasts, floating pickups, the fishing dial and every panel (stall,
// shipping bin, backpack, menu, goals, settings, day summary).
// ============================================================
import { icon } from './icons.js';
import { CROPS, ITEMS, SEASONS, TOOLS, TOOL_NAMES, UPGRADES, BUILD, RECIPES, GOALS, PLACEABLES, CROP_IDS } from './data.js';
import { el, formatGold, formatClock } from './util.js';
import { outfitFor } from './farmers.js';

const TOOL_ICON = { hoe: 'hoe', can: 'can', axe: 'axe', pick: 'pick', rod: 'rod', seeds: 'seeds', place: 'place' };
const W_ICON = { sun: 'sun', rain: 'rain', snow: 'snow' };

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
      <div class="top-right">
        <button class="rbtn bag-btn" aria-label="Backpack">${icon('bag')}</button>
        <button class="rbtn menu-btn" aria-label="Menu">${icon('menu')}</button>
        <div class="gold-pill"><span>${icon('coin')}</span><b class="gold-val">0</b></div>
        <button class="farm-pill hidden" aria-label="Farm and friends"><span>${icon('people')}</span><b class="farm-count">1</b></button>
      </div>
      <div class="toasts"></div>
      <div class="bite hidden">!</div>
      <div class="dial hidden"><svg viewBox="0 0 400 230"><path class="d-track" d="M40 200 A160 160 0 0 1 360 200" /><path class="d-zone" d="" /><line class="d-needle" x1="200" y1="200" x2="200" y2="60"/><circle cx="200" cy="200" r="16" class="d-hub"/></svg><div class="d-pips"></div></div>
      <div class="catch-card hidden"></div>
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
      s.innerHTML = `<span class="s-icon"></span><span class="s-count"></span><span class="s-key">${i + 1}</span><span class="s-water"><i></i></span>`;
      this.toolbar.append(s);
    }
    this.toolbar.addEventListener('click', (e) => {
      const b = e.target.closest('.slot');
      if (!b) return;
      this.app.selectTool(+b.dataset.i, true);
    });
    this.q('.bag-btn').addEventListener('click', () => { this.tap(); this.app.openBag(); });
    this.q('.menu-btn').addEventListener('click', () => { this.tap(); this.app.openMenu(); });
    this.q('.farm-pill').addEventListener('click', () => { this.tap(); this.open('farm'); });
    const ab = this.actionBtn;
    ab.addEventListener('pointerdown', (e) => { e.preventDefault(); ab.classList.add('down'); this.app.actionDown(true); });
    const up = () => { ab.classList.remove('down'); this.app.actionDown(false); };
    ab.addEventListener('pointerup', up);
    ab.addEventListener('pointercancel', up);
    ab.addEventListener('pointerleave', up);
    this.picker.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick]');
      if (b) { this.tap(); this.app.pickItem(b.dataset.pick); }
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
    this.sleepEl = el('div', 'sleep-wait hidden');
    root.append(this.sleepEl);
    this.sleepEl.addEventListener('click', (e) => {
      if (e.target.closest('[data-s="up"]')) { this.tap(); this.app.getUp(); }
    });
  }

  tap() { this.app.sound.play('tap'); this.app.haptic('tick'); }

  // ---------- title ----------
  showTitle(hasSave) {
    this.loadingEl.classList.add('gone');
    this.titleEl.classList.remove('hidden');
    this.titleEl.innerHTML = `
      <div class="logo big">${logo()}</div>
      <div class="title-buttons">
        <button class="btn big green" data-t="play">${icon('play')}<span>${hasSave ? 'Continue' : 'Start Farming'}</span></button>
        <div class="title-row">
          ${hasSave ? `<button class="btn mid" data-t="new"><span>New Farm</span></button>` : ''}
          <button class="btn mid" data-t="join">${icon('people')}<span>Join a Friend</span></button>
        </div>
        <div class="title-code">${icon('link')}<span>Your farm code <b>${this.app.profile.farmCode}</b></span></div>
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
      if (t === 'play') this.app.startPlay(false);
      else if (t === 'new') this.confirm('Start a new farm?', 'Your current farm will be replaced.', () => this.app.startPlay(true), 'New Farm');
      else if (t === 'join') this.open('join');
      else if (t === 'settings') this.open('settings');
      else if (t === 'help') this.open('help');
    };
  }

  hideTitle() { this.titleEl.classList.add('hidden'); this.loadingEl.classList.add('gone'); }
  showHud(on) { this.hud.classList.toggle('hidden', !on); }

  fade(on, slow = false) {
    this.fadeEl.classList.toggle('slow', slow);
    this.fadeEl.classList.toggle('on', on);
  }

  // ---------- HUD ----------
  update(farm, force = false) {
    const L = this.lastHud;
    const set = (key, val, fn) => { if (force || L[key] !== val) { L[key] = val; fn(val); } };
    const s = farm.season();
    set('season', s, (v) => { this.q('.cc-season').innerHTML = icon(SEASONS[v].id); });
    set('day', `${SEASONS[s].name} ${farm.dayOfSeason()}`, (v) => { this.q('.cc-day').textContent = v; });
    set('weather', farm.weather, (v) => { this.q('.cc-weather').innerHTML = icon(W_ICON[v]); });
    set('time', formatClock(farm.time), (v) => {
      const t = this.q('.cc-time');
      t.textContent = v;
      t.classList.toggle('late', farm.time >= 24 * 60);
    });
    set('gold', Math.floor(farm.gold), (v) => { this.q('.gold-val').textContent = formatGold(v); });
    const ef = Math.round((farm.energy / farm.maxEnergy()) * 100);
    set('energy', ef, (v) => {
      const bar = this.q('.en-bar i');
      bar.style.transform = `scaleX(${v / 100})`;
      bar.classList.toggle('low', v < 25);
    });
    set('water', farm.water + '/' + farm.canCap(), () => {
      const w = this.toolbar.children[1].querySelector('.s-water i');
      w.style.transform = `scaleX(${farm.water / farm.canCap()})`;
    });
  }

  refreshToolbar() {
    const farm = this.app.farm;
    TOOLS.forEach((t, i) => {
      const s = this.toolbar.children[i];
      s.classList.toggle('sel', farm.sel === i);
      let ic = TOOL_ICON[t], count = '';
      if (t === 'seeds') { const n = farm.count(farm.seedSel); if (n > 0) ic = farm.seedSel; count = n > 0 ? n : ''; }
      if (t === 'place') { const n = farm.count(farm.placeSel); if (n > 0) ic = farm.placeSel; count = n > 0 ? n : ''; }
      if (s.dataset.icon !== ic) { s.dataset.icon = ic; s.querySelector('.s-icon').innerHTML = icon(ic); }
      s.querySelector('.s-count').textContent = count;
      s.classList.toggle('empty', (t === 'seeds' || t === 'place') && count === '');
    });
    this.lastHud.water = null;
    this.update(farm);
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

  showPicker(kind) {
    const farm = this.app.farm;
    const ids = kind === 'seeds'
      ? Object.keys(farm.inv).filter((k) => ITEMS[k].cat === 'seed').sort((a, b) => CROP_IDS.indexOf(ITEMS[a].crop) - CROP_IDS.indexOf(ITEMS[b].crop))
      : PLACEABLES.filter((k) => farm.count(k) > 0);
    if (!ids.length) {
      this.toast(kind === 'seeds' ? 'No seeds — buy some at the stall' : 'Craft sprinklers and hives in the backpack', kind === 'seeds' ? 'seeds' : 'craft');
      return;
    }
    const cur = kind === 'seeds' ? farm.seedSel : farm.placeSel;
    this.picker.innerHTML = ids.map((id) => `<button class="pick ${id === cur ? 'sel' : ''}" data-pick="${id}">${icon(id)}<b>${farm.count(id)}</b></button>`).join('');
    this.picker.classList.remove('hidden');
    this.picker.dataset.kind = kind;
  }

  hidePicker() { this.picker.classList.add('hidden'); }

  toast(text, ic = null, dur = 2.4) {
    const box = this.q('.toasts');
    while (box.children.length >= 3) box.firstChild.remove();
    const t = el('div', 'toast', `${ic ? `<span class="t-icon">${icon(ic)}</span>` : ''}<span>${text}</span>`);
    box.append(t);
    setTimeout(() => t.classList.add('out'), dur * 1000);
    setTimeout(() => t.remove(), dur * 1000 + 400);
  }

  float(x, y, z, ic, text) {
    const f = el('div', 'floater', `<span class="f-icon">${icon(ic)}</span><b>${text}</b>`);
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
    if (this.biteOn) {
      const p = this.app.player.pos;
      const s = st.project(p.x, 1.7, p.z);
      this.q('.bite').style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -100%)`;
    }
  }

  // ---------- fishing ----------
  showBite(on) { this.biteOn = on; this.q('.bite').classList.toggle('hidden', !on); }

  showDial(on) {
    this.q('.dial').classList.toggle('hidden', !on);
    if (on) this.showBite(false);
  }

  updateDial(f) {
    const ang = (v) => Math.PI * (1 - (v + 1) / 2); // -1 → left (π), +1 → right (0)
    const pt = (a, r) => [200 + Math.cos(a) * r, 200 - Math.sin(a) * r];
    const a0 = ang(f.zone - f.zoneW / 2), a1 = ang(f.zone + f.zoneW / 2);
    const [x0, y0] = pt(a0, 160), [x1, y1] = pt(a1, 160);
    this.q('.d-zone').setAttribute('d', `M${x0} ${y0} A160 160 0 0 1 ${x1} ${y1}`);
    const [nx, ny] = pt(ang(f.needle), 150);
    const n = this.q('.d-needle');
    n.setAttribute('x2', nx); n.setAttribute('y2', ny);
    const pips = this.q('.d-pips');
    const want = `${f.got}/${f.need}/${f.miss}`;
    if (pips.dataset.v !== want) {
      pips.dataset.v = want;
      let h = '';
      for (let i = 0; i < f.need; i++) h += `<i class="${i < f.got ? 'on' : ''}"></i>`;
      h += '<em></em>';
      for (let i = 0; i < 3; i++) h += `<u class="${i < f.miss ? 'on' : ''}"></u>`;
      pips.innerHTML = h;
    }
  }

  dialMiss() {
    const d = this.q('.dial');
    d.classList.remove('miss');
    void d.offsetWidth;
    d.classList.add('miss');
  }

  catchCard(id) {
    const c = this.q('.catch-card');
    c.innerHTML = `<div class="cc-big">${icon(id)}</div><b>${ITEMS[id].name}</b><span>${formatGold(this.app.farm.sellPrice(id))}g</span>`;
    c.classList.remove('hidden');
    c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop');
    clearTimeout(this._cc);
    this._cc = setTimeout(() => c.classList.add('hidden'), 1800);
  }

  // ---------- edit mode ----------
  showEditPill(on, label = '') {
    const p = this.q('.edit-pill');
    p.classList.toggle('hidden', !on);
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

  render() {
    const P = this.panel;
    if (!P) return;
    const farm = this.app.farm;
    let title = '', ic = 'bag', tabs = null, body = '', foot = '';
    switch (P.name) {
      case 'shop': {
        title = "Juniper's Stall"; ic = 'shop';
        tabs = [['seeds', 'Seeds'], ['tools', 'Tools'], ['build', 'Build'], ['order', 'Order']];
        P.tab = P.tab || 'seeds';
        body = `<div class="say">${icon('heart')}<span>“${farm.merchantLine()}”</span></div>` + this.shopBody(P.tab);
        break;
      }
      case 'ship': {
        title = 'Shipping Bin'; ic = 'ship';
        body = this.shipBody();
        foot = `<div class="foot-total">Paid overnight <b>${icon('coin')} ${formatGold(farm.binValue())}g</b></div>`;
        break;
      }
      case 'bag': {
        title = 'Backpack'; ic = 'bag';
        tabs = [['items', 'Items'], ['craft', 'Craft']];
        P.tab = P.tab || 'items';
        body = P.tab === 'items' ? this.bagBody() : this.craftBody();
        break;
      }
      case 'menu': {
        title = 'Menu'; ic = 'menu';
        body = `<div class="menu-list">
          <button class="btn big green" data-a="close">${icon('play')}<span>Resume</span></button>
          <button class="btn big" data-a="goto" data-v="farm">${icon('people')}<span>Farm &amp; Friends</span></button>
          <button class="btn big" data-a="goto" data-v="goals">${icon('star')}<span>Goals</span></button>
          <button class="btn big" data-a="goto" data-v="board">${icon('trophy')}<span>Top Farms</span></button>
          <button class="btn big" data-a="goto" data-v="settings">${icon('gear')}<span>Settings</span></button>
          <button class="btn big" data-a="goto" data-v="help">${icon('info')}<span>How to Play</span></button>
          ${this.app.visiting
            ? `<button class="btn big brown" data-a="leave">${icon('leave')}<span>Leave Farm</span></button>`
            : `<button class="btn big brown" data-a="quit">${icon('bed')}<span>Save &amp; Quit</span></button>`}
        </div>`;
        break;
      }
      case 'farm': {
        title = 'Farm & Friends'; ic = 'people';
        body = this.farmBody();
        break;
      }
      case 'join': {
        title = 'Join a Friend'; ic = 'people';
        const prof = this.app.profile;
        body = `<div class="say">${icon('link')}<span>Ask your friend for their farm code (Menu → Farm &amp; Friends) and keep their game open.</span></div>
          <label class="field"><span>Farm code</span><input class="in-code" type="text" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABC234" value="${escapeHtml(P.opts.code || '')}"></label>
          <label class="field"><span>Your name</span><input class="in-name" type="text" maxlength="14" autocomplete="off" spellcheck="false" value="${escapeHtml(prof.name)}"></label>
          <div class="empty-note">Your own farm stays saved while you visit.</div>`;
        foot = `<button class="btn big green wide" data-a="join">${icon('people')}<span>Join Farm</span></button>`;
        break;
      }
      case 'goals': {
        title = 'Goals'; ic = 'star';
        body = GOALS.map((g) => {
          const v = Math.min(g.target, farm.statValue(g.stat));
          const done = !!farm.goals[g.id];
          return `<div class="row goal ${done ? 'done' : ''}"><span class="r-icon">${icon(done ? 'check' : 'star')}</span>
            <div class="r-main"><b>${g.name}</b><div class="prog"><i style="transform:scaleX(${v / g.target})"></i></div><small>${formatGold(v)} / ${formatGold(g.target)}</small></div>
            <span class="chip gold">${icon('coin')}${formatGold(g.reward)}</span></div>`;
        }).join('');
        break;
      }
      case 'board': {
        title = 'Top Farms'; ic = 'trophy';
        body = P.board ? P.board : `<div class="empty-note">Loading…</div>`;
        if (!P.loading && !P.board) { P.loading = true; this.loadBoard(); }
        break;
      }
      case 'settings': {
        const st = this.app.settings;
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
          <p><b>${icon('hoe')} Till</b> grass with the hoe, <b>${icon('seeds')} plant</b> seeds, then <b>${icon('can')} water</b> every day. Crops grow overnight when watered.</p>
          <p><b>${icon('hand')} Harvest</b> ripe crops and drop them in the <b>${icon('ship')} shipping bin</b> — you're paid while you sleep.</p>
          <p><b>${icon('shop')} Juniper's stall</b> sells seeds for the season, tool upgrades and a chicken coop. Fill her daily order for a big bonus.</p>
          <p><b>${icon('axe')} Chop</b> trees and <b>${icon('pick')} break</b> rocks for wood and stone to craft sprinklers and bee hives.</p>
          <p><b>${icon('rod')} Fish</b> at the pond: wait for the <b>!</b>, tap, then tap again each time the needle crosses the green zone.</p>
          <p><b>${icon('energy')} Energy</b> drops as you work — eat produce from the backpack or <b>${icon('bed')} sleep</b> at your door. Stay up past 2 AM and you'll collapse!</p>
          <p class="keys">${this.touch ? 'Drag on the left to walk · big button to use · tap a nearby tile to work it · pinch to zoom' : 'WASD / arrows walk · Space or E use · 1–7 tools · Shift run · I backpack · Esc menu · wheel zoom · click a tile to walk or work it'}</p>
        </div>`;
        break;
      }
      case 'summary': {
        const r = P.opts.report;
        title = `${SEASONS[r.season].name} ${r.dayOfSeason} complete`; ic = 'bed';
        const lines = r.lines.length
          ? r.lines.map((l) => `<div class="row slim"><span class="r-icon">${icon(l.id)}</span><div class="r-main"><b>${ITEMS[l.id].name}</b><small>× ${l.n}</small></div><span class="chip gold">${icon('coin')}${formatGold(l.v)}</span></div>`).join('')
          : `<div class="empty-note">Nothing shipped today.</div>`;
        body = `${r.passedOut ? `<div class="say warn">${icon('energy')}<span>You collapsed late at night…</span></div>` : ''}
          ${lines}
          <div class="sum-total"><span>Earned</span><b>${icon('coin')} ${formatGold(r.income)}g</b></div>
          ${r.newSeason >= 0 ? `<div class="say season">${icon(SEASONS[r.newSeason].id)}<span>${SEASONS[r.newSeason].name} has arrived! New seeds at the stall.</span></div>` : ''}
          <div class="say">${icon(W_ICON[r.weather])}<span>${r.weather === 'rain' ? 'Rain today — your crops are watered.' : r.weather === 'snow' ? 'Snow is falling today.' : 'A sunny day ahead.'}</span></div>`;
        foot = `<button class="btn big green wide" data-a="close">${icon('sun')}<span>Good morning!</span></button>`;
        break;
      }
    }
    const tabHtml = tabs ? `<div class="tabs">${tabs.map(([k, l]) => `<button class="tab ${P.tab === k ? 'on' : ''}" data-a="tab" data-v="${k}">${l}</button>`).join('')}</div>` : '';
    const noClose = P.name === 'summary';
    this.panels.innerHTML = `<div class="panel-wrap ${noClose ? 'locked' : ''}" data-a="${noClose ? '' : 'backdrop'}">
      <div class="panel">
        <div class="ph"><span class="ph-icon">${icon(ic)}</span><span class="ph-title">${title}</span>${noClose ? '' : `<button class="x" data-a="close">${icon('close')}</button>`}</div>
        ${tabHtml}
        <div class="pb">${body}</div>
        ${foot ? `<div class="pf">${foot}</div>` : ''}
      </div></div>`;
    const pb = this.panels.querySelector('.pb');
    if (pb && P.scroll) pb.scrollTop = P.scroll;
    this.panels.querySelectorAll('input[type=range]').forEach((inp) => {
      inp.addEventListener('input', () => this.app.setSetting(inp.dataset.set, parseFloat(inp.value)));
    });
    const code = this.panels.querySelector('.in-code');
    if (code) code.addEventListener('input', () => { const v = code.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (v !== code.value) code.value = v; });
    this.lastSig = this.panelSig();
  }

  // A friend's action changed something this open panel shows: re-render it (debounced).
  refreshSoon() {
    if (!this.panel || this._refreshT) return;
    this._refreshT = setTimeout(() => {
      this._refreshT = null;
      if (!this.panel || this.panels.querySelector('input:focus')) return;
      if (this.panelSig() !== this.lastSig) this.rerender();
    }, 250);
  }

  panelSig() {
    const f = this.app.farm, s = this.app.session;
    if (!s) return '';
    const r = f.request;
    return [f.gold, f.hearts, f.chickens.length, this.app.world.coopBuilt, r && r.done, f.binValue(), JSON.stringify(f.inv), JSON.stringify(f.tools), JSON.stringify(f.goals),
      this.panel && this.panel.name === 'farm' ? JSON.stringify(s.farmers()) + s.net?.internetStatus : ''].join('|');
  }

  farmBody() {
    const app = this.app, s = app.session;
    const list = s.farmers();
    const host = list.find((f) => f.host && f.online);
    const status = s.net ? s.net.internetStatus : 'offline';
    let h = '';
    if (app.visiting) {
      h += `<div class="code-card"><small>Visiting</small><b>${escapeHtml(host ? host.name : 'a friend')}'s farm</b><span class="chip">${icon('link')}${app.visiting}</span></div>`;
    } else {
      h += `<div class="code-card"><small>Your farm code</small><b class="big-code">${app.profile.farmCode}</b><span>Friends pick <em>Join a Friend</em> on the title screen and enter this code.</span></div>`;
      if (status !== 'online') h += `<div class="say warn">${icon('people')}<span>${status === 'connecting' ? 'Connecting to the co-op service…' : "Can't reach the co-op service right now — friends on other devices can join once it reconnects."}</span></div>`;
    }
    const hostId = s.net ? s.net.leaderEntityId() : s.localId;
    const shirt = (id) => (id === hostId ? app.cfg.colors : outfitFor(id)).shirt;
    h += list.map((f) => `<div class="row slim farmer ${f.online ? '' : 'away'}" style="border-left: 12px solid ${shirt(f.id)}"><span class="r-icon">${icon('people')}</span>
      <div class="r-main"><b>${escapeHtml(f.name)}${f.me ? ' <em>(you)</em>' : ''}</b><small>${f.online ? (f.sleeping ? 'In bed' : 'Farming now') : 'Away'}</small></div>
      ${f.host ? `<span class="chip gold">${icon('star')}Host</span>` : ''}</div>`).join('');
    h += `<div class="set-row name-row"><span>Name</span><input class="in-name" type="text" maxlength="14" autocomplete="off" spellcheck="false" value="${escapeHtml(app.profile.name)}"><button class="btn small green" data-a="rename">Save</button></div>`;
    if (app.visiting) h += `<button class="btn big brown wide" data-a="leave">${icon('leave')}<span>Leave Farm</span></button>`;
    return h;
  }

  submitJoin() {
    const code = this.panels.querySelector('.in-code');
    const name = this.panels.querySelector('.in-name');
    if (!code) return;
    const v = code.value;
    this.close(true);
    this.app.joinFarm(v, name ? name.value : '');
  }

  /** HUD pill: how many farmers are here (shown once co-op is running). */
  updatePeers() {
    const s = this.app.session;
    const pill = this.q('.farm-pill');
    const on = !!(s && s.net) && this.app.state === 'play';
    pill.classList.toggle('hidden', !on);
    if (on) {
      const n = 1 + s.net.peers.size;
      pill.querySelector('.farm-count').textContent = String(n);
      pill.classList.toggle('offline', s.net.internetStatus !== 'online' && n === 1);
    }
    if (this.panel && this.panel.name === 'farm') this.refreshSoon();
  }

  alert(title, msg) {
    this.closeConfirm();
    const box = el('div', 'confirm-wrap', `<div class="confirm"><b>${title}</b>${msg ? `<p>${msg}</p>` : ''}
      <div class="c-btns"><button class="btn mid green" data-c="ok">OK</button></div></div>`);
    box.addEventListener('click', (e) => {
      if (!e.target.closest('[data-c]') && e.target !== box) return;
      this.tap();
      this.closeConfirm();
    });
    this.root.append(box);
    this.confirmBox = box;
    this.app.onPanel(true);
  }

  showConnecting(code) {
    this.hideConnecting();
    const box = el('div', 'confirm-wrap connecting', `<div class="confirm"><div class="spinner small"></div><b>Joining farm ${code}…</b><p>Looking for your friend's farm.</p>
      <div class="c-btns"><button class="btn mid" data-c="cancel">Cancel</button></div></div>`);
    box.addEventListener('click', (e) => {
      if (!e.target.closest('[data-c]')) return;
      this.tap();
      this.app.cancelJoin();
    });
    this.root.append(box);
    this.connectingEl = box;
  }

  hideConnecting() {
    if (this.connectingEl) { this.connectingEl.remove(); this.connectingEl = null; }
  }

  /** While you sleep and others are still up: who the night is waiting for. */
  showSleepWait(names) {
    if (!names) {
      if (!this.sleepEl.classList.contains('hidden')) this.sleepEl.classList.add('hidden');
      this._sleepKey = '';
      return;
    }
    const key = names.join(',');
    if (this._sleepKey === key) return;
    this._sleepKey = key;
    const who = names.length > 2 ? `${names.slice(0, 2).map(escapeHtml).join(', ')} and ${names.length - 2} more` : names.map(escapeHtml).join(' and ');
    this.sleepEl.innerHTML = `<div class="sw-card"><span class="sw-icon">${icon('bed')}</span><b>Zzz… sweet dreams</b>
      <p>The night begins when everyone is in bed. Waiting for <em>${who}</em>.</p>
      <button class="btn mid" data-s="up">${icon('sun')}<span>Get up</span></button></div>`;
    this.sleepEl.classList.remove('hidden');
  }

  rerender() {
    if (!this.panel) return;
    const pb = this.panels.querySelector('.pb');
    this.panel.scroll = pb ? pb.scrollTop : 0;
    this.render();
  }

  cost(c) {
    const farm = this.app.farm;
    return Object.entries(c).filter(([, v]) => v > 0).map(([k, v]) => {
      const ok = k === 'gold' ? farm.gold >= v : farm.count(k) >= v;
      return `<span class="chip ${ok ? '' : 'bad'}">${icon(k === 'gold' ? 'coin' : k)}${formatGold(v)}</span>`;
    }).join('');
  }

  shopBody(tab) {
    const farm = this.app.farm, app = this.app;
    if (tab === 'seeds') {
      const s = farm.season();
      return CROP_IDS.filter((id) => CROPS[id].season === s).map((id) => {
        const c = CROPS[id];
        const p = farm.price(c.seed);
        return `<div class="row"><span class="r-icon">${icon(id + '_seed')}</span>
          <div class="r-main"><b>${c.name}</b><small>${c.days} days${c.regrow ? ' · regrows' : ''} · sells ${formatGold(farm.sellPrice(id))}g</small><small class="own">Have ${farm.count(id + '_seed')}</small></div>
          <div class="r-buy"><span class="chip ${farm.gold >= p ? '' : 'bad'}">${icon('coin')}${p}</span>
          <div class="r-btns"><button class="btn small" data-a="seed" data-v="${id}_seed" data-n="1">+1</button><button class="btn small green" data-a="seed" data-v="${id}_seed" data-n="5">+5</button></div></div></div>`;
      }).join('') + `<div class="empty-note">New seeds arrive each season.</div>`;
    }
    if (tab === 'tools') {
      return Object.entries(UPGRADES).map(([k, u]) => {
        const lv = farm.tools[k];
        const c = farm.upgradeCost(k);
        const ic = k === 'bed' ? 'bed' : k;
        return `<div class="row"><span class="r-icon">${icon(ic)}</span>
          <div class="r-main"><b>${u.name}${c ? ` <em>Lv ${lv} → ${lv + 1}</em>` : ''}</b><small>${c ? u.perk[lv] : u.perk[lv - 1] || 'Fully upgraded'}</small>${c ? `<div class="chips">${this.cost(c)}</div>` : ''}</div>
          <div class="r-buy">${c ? `<button class="btn green" data-a="upgrade" data-v="${k}" ${farm.canAfford(c) ? '' : 'disabled'}>Buy</button>` : `<span class="chip ok">${icon('check')}MAX</span>`}</div></div>`;
      }).join('');
    }
    if (tab === 'build') {
      const built = app.world.coopBuilt;
      const rows = [];
      const coopC = farm.buildCost('coop');
      rows.push(`<div class="row"><span class="r-icon">${icon('coop')}</span><div class="r-main"><b>Chicken Coop</b><small>A fenced yard for up to 6 hens</small>${built ? '' : `<div class="chips">${this.cost(coopC)}</div>`}</div>
        <div class="r-buy">${built ? `<span class="chip ok">${icon('check')}Built</span>` : `<button class="btn green" data-a="build" data-v="coop" ${farm.canAfford(coopC) ? '' : 'disabled'}>Build</button>`}</div></div>`);
      const chC = farm.buildCost('chicken');
      const full = farm.chickens.length >= BUILD.chicken.max;
      rows.push(`<div class="row ${built ? '' : 'locked'}"><span class="r-icon">${icon('chicken')}</span><div class="r-main"><b>Chicken <em>${farm.chickens.length}/${BUILD.chicken.max}</em></b><small>${built ? 'Lays an egg every morning' : 'Needs a coop'}</small><div class="chips">${this.cost(chC)}</div></div>
        <div class="r-buy"><button class="btn green" data-a="build" data-v="chicken" ${built && !full && farm.canAfford(chC) ? '' : 'disabled'}>${full ? 'Full' : 'Buy'}</button></div></div>`);
      for (const k of ['sprinkler', 'beehive']) {
        const c = farm.buildCost(k);
        rows.push(`<div class="row"><span class="r-icon">${icon(k)}</span><div class="r-main"><b>${ITEMS[k].name}</b><small>${ITEMS[k].desc} · Have ${farm.count(k)}</small><div class="chips">${this.cost(c)}</div></div>
          <div class="r-buy"><button class="btn green" data-a="build" data-v="${k}" ${farm.canAfford(c) ? '' : 'disabled'}>Buy</button></div></div>`);
      }
      return rows.join('');
    }
    // order
    const r = farm.request;
    let hearts = '';
    for (let i = 0; i < 10; i++) hearts += `<span class="hrt">${icon(i < farm.hearts ? 'heart' : 'heartEmpty')}</span>`;
    const have = farm.count(r.id);
    return `<div class="order ${r.done ? 'done' : ''}">
        <div class="o-icon">${icon(r.id)}</div>
        <div class="o-main"><b>${r.qty} × ${ITEMS[r.id].name}</b><small>Have ${have}</small></div>
        <span class="chip gold">${icon('coin')}${formatGold(r.reward)}</span>
      </div>
      ${r.done ? `<div class="empty-note">Order filled — a new one tomorrow!</div>` : `<button class="btn big green wide" data-a="deliver" ${have >= r.qty ? '' : 'disabled'}>${icon('heart')}<span>Deliver</span></button>`}
      <div class="hearts">${hearts}</div>
      <div class="empty-note">Each order filled earns a heart. Hearts give ${Math.round(farm.discount() * 100)}% off.</div>`;
  }

  shipBody() {
    const farm = this.app.farm;
    const ids = Object.keys(farm.inv).filter((k) => ITEMS[k] && ITEMS[k].sell > 0 && ITEMS[k].cat !== 'place').sort((a, b) => catOrder(a) - catOrder(b));
    const produce = ids.filter((k) => ['crop', 'animal', 'fish'].includes(ITEMS[k].cat));
    let h = produce.length ? `<button class="btn big green wide" data-a="shipall">${icon('ship')}<span>Ship all produce</span></button>` : '';
    if (!ids.length) h += `<div class="empty-note">Nothing to ship yet — harvest some crops!</div>`;
    h += ids.map((id) => `<div class="row slim"><span class="r-icon">${icon(id)}</span>
      <div class="r-main"><b>${ITEMS[id].name}</b><small>× ${farm.count(id)} · ${formatGold(farm.sellPrice(id))}g each</small></div>
      <div class="r-btns"><button class="btn small" data-a="ship" data-v="${id}" data-n="1">1</button><button class="btn small green" data-a="ship" data-v="${id}" data-n="999">All</button></div></div>`).join('');
    return h;
  }

  bagBody() {
    const farm = this.app.farm;
    const ids = Object.keys(farm.inv).sort((a, b) => catOrder(a) - catOrder(b));
    if (!ids.length) return `<div class="empty-note">Your backpack is empty.</div>`;
    const sel = this.panel.sel && farm.count(this.panel.sel) > 0 ? this.panel.sel : null;
    let h = `<div class="grid">${ids.map((id) => `<button class="cell ${id === sel ? 'sel' : ''}" data-a="item" data-v="${id}">${icon(id)}<b>${farm.count(id)}</b></button>`).join('')}</div>`;
    if (sel) {
      const it = ITEMS[sel];
      h += `<div class="detail"><span class="r-icon">${icon(sel)}</span><div class="r-main"><b>${it.name}</b><small>${it.sell ? `Sells ${formatGold(farm.sellPrice(sel))}g` : ''}${it.energy ? ` · ${icon('energy')} +${it.energy}` : ''}${it.desc ? ' · ' + it.desc : ''}</small></div>
        ${it.energy ? `<button class="btn green" data-a="eat" data-v="${sel}">Eat</button>` : ''}
        ${it.cat === 'seed' ? `<button class="btn green" data-a="useseed" data-v="${sel}">Plant</button>` : ''}
        ${it.cat === 'place' ? `<button class="btn green" data-a="useplace" data-v="${sel}">Place</button>` : ''}</div>`;
    } else {
      h += `<div class="empty-note">Tap an item for details.</div>`;
    }
    return h;
  }

  craftBody() {
    const farm = this.app.farm;
    return RECIPES.map((r) => `<div class="row"><span class="r-icon">${icon(r.id)}</span>
      <div class="r-main"><b>${ITEMS[r.id].name}</b><small>${ITEMS[r.id].desc} · Have ${farm.count(r.id)}</small><div class="chips">${this.cost(r.cost)}</div></div>
      <div class="r-buy"><button class="btn green" data-a="craft" data-v="${r.id}" ${farm.canAfford(r.cost) ? '' : 'disabled'}>Craft</button></div></div>`).join('');
  }

  async loadBoard() {
    let html = `<div class="empty-note">Leaderboard unavailable right now.</div>`;
    try {
      const res = await window.lib.getTopNEntriesFromLeaderboard(10);
      const rows = (res && res.entries) || [];
      if (rows.length) {
        html = rows.map((e, i) => `<div class="row slim board"><span class="rank">${i + 1}</span>
          ${e.profilePicture ? `<img class="avatar" src="${e.profilePicture}" alt="">` : `<span class="avatar">${icon('chicken')}</span>`}
          <div class="r-main"><b>${escapeHtml(e.username || 'Farmer')}</b></div><span class="chip gold">${icon('coin')}${formatGold(e.score)}</span></div>`).join('');
        if (res.userRank) html += `<div class="empty-note">Your rank: #${res.userRank}</div>`;
      } else {
        html = `<div class="empty-note">No farms yet — be the first! Your total earnings are posted each night.</div>`;
      }
    } catch (e) { /* keep fallback text */ }
    if (this.panel && this.panel.name === 'board') { this.panel.board = html; this.rerender(); }
  }

  onPanelClick(e) {
    const t = e.target.closest('[data-a]');
    if (!t) return;
    const a = t.dataset.a, v = t.dataset.v, n = +t.dataset.n || 1;
    if (a === 'backdrop' && e.target !== t) return;
    if (t.disabled) return;
    if (!a) return;
    const app = this.app, farm = app.farm;
    if (this.confirmBox && t.closest('.confirm')) return;
    this.tap();
    switch (a) {
      case 'backdrop': case 'close': this.close(); return;
      case 'tab': this.panel.tab = v; this.panel.scroll = 0; this.render(); return;
      case 'goto': this.open(v); return;
      case 'quit': app.quitToTitle(); return;
      case 'leave': this.confirm('Leave this farm?', 'You will go back to your own farm. Your things here stay on this farm for next time.', () => app.leaveFarm(), 'Leave'); return;
      case 'join': this.submitJoin(); return;
      case 'rename': { const inp = this.panels.querySelector('.in-name'); if (inp) app.rename(inp.value); this.rerender(); return; }
      case 'seed': farm.buySeed(v, n); break;
      case 'upgrade': farm.buyUpgrade(v); break;
      case 'build': farm.buy(v); break;
      case 'deliver': farm.deliver(); break;
      case 'ship': farm.ship(v, n); break;
      case 'shipall': for (const id of Object.keys(farm.inv)) if (['crop', 'animal', 'fish'].includes(ITEMS[id]?.cat)) farm.ship(id, 999); break;
      case 'item': this.panel.sel = v; break;
      case 'eat': if (farm.eat(v)) { this.close(); return; } break;
      case 'useseed': farm.seedSel = v; app.selectTool(TOOLS.indexOf('seeds')); this.close(); return;
      case 'useplace': farm.placeSel = v; app.selectTool(TOOLS.indexOf('place')); this.close(); return;
      case 'craft': farm.craft(v); break;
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

  confirmSleep() {
    this.confirm('Go to sleep?', 'Crops grow overnight and shipped goods get paid.', () => this.app.sleep(false), 'Sleep');
  }

  dispose() {
    this.root.innerHTML = '';
  }
}

function catOrder(id) {
  const c = ITEMS[id]?.cat;
  return ({ crop: 0, animal: 1, fish: 2, seed: 3, res: 4, place: 5 }[c] ?? 9) * 1000 + (CROP_IDS.indexOf(id.replace('_seed', '')) + 1);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function logo() {
  return `<div class="logo-sun">${icon('sun')}</div><div class="logo-text"><span>Sunpatch</span><span>Acres</span></div>`;
}

export { TOOL_NAMES };

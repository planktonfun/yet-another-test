// ============================================================
// editor.js — edit mode. The farm is shown from above; the creator
// taps a building (house, shipping bin, well, stall, pond or coop
// lot) and drags it to a new spot. Every drop is written back to
// window.gameConfig.layout so the platform can save and undo it.
// ============================================================
import * as THREE from 'three';
import { FOOTPRINT, clampLayoutPos } from './config.js';
import { POND_RX, POND_RZ } from '../../shared/domain/map.ts';

const ORDER = ['bin', 'well', 'bench', 'stall', 'house', 'pond'];
const NAMES = { house: 'Farmhouse', bin: 'Shipping Bin', well: 'Well', stall: 'Market Stall', bench: 'Workbench', pond: 'Pond' };

export class Editor {
  constructor(app) {
    this.app = app;
    this.sel = null;
    this.drag = null;
    this.mat = new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0.35, depthWrite: false });
    this.edgeMat = new THREE.LineBasicMaterial({ color: '#fff4b0' });
    this.box = new THREE.Group();
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.mat);
    plane.rotation.x = -Math.PI / 2;
    this.box.add(plane);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1)), this.edgeMat);
    edges.rotation.x = -Math.PI / 2;
    this.box.add(edges);
    this.box.position.y = 0.08;
    this.box.visible = false;
    app.stage.scene.add(this.box);
    this.handlers = [];
    const layer = app.ui.touchLayer;
    const on = (t, ev, fn) => { t.addEventListener(ev, fn); this.handlers.push([t, ev, fn]); };
    on(layer, 'pointerdown', (e) => this.down(e));
    on(window, 'pointermove', (e) => this.move(e));
    on(window, 'pointerup', () => this.up());
  }

  local(e) {
    const r = this.app.el.getBoundingClientRect();
    const s = r.width / 720;
    return { x: (e.clientX - r.left) / s, y: (e.clientY - r.top) / s };
  }

  rect(key) {
    const L = this.app.cfg.layout[key];
    const f = FOOTPRINT[key];
    if (key === 'pond') return { x0: L.x - POND_RX, z0: L.z - POND_RZ, x1: L.x + POND_RX, z1: L.z + POND_RZ };
    return { x0: L.x, z0: L.z, x1: L.x + f.w, z1: L.z + f.d };
  }

  hit(px, pz) {
    for (const k of ORDER) {
      const r = this.rect(k);
      if (px >= r.x0 && px <= r.x1 && pz >= r.z0 && pz <= r.z1) return k;
    }
    return null;
  }

  down(e) {
    const p = this.local(e);
    const g = this.app.stage.pickGround(p.x, p.y);
    if (!g) return;
    const k = this.hit(g.x, g.z);
    this.select(k);
    if (k) {
      const L = this.app.cfg.layout[k];
      this.drag = { key: k, ox: g.x - L.x, oz: g.z - L.z, moved: false };
      this.app.sound.play('tap');
    }
  }

  move(e) {
    if (!this.drag) return;
    const p = this.local(e);
    const g = this.app.stage.pickGround(p.x, p.y);
    if (!g) return;
    const d = this.drag;
    const np = clampLayoutPos(d.key, Math.round(g.x - d.ox), Math.round(g.z - d.oz));
    const L = this.app.cfg.layout[d.key];
    if (np.x === L.x && np.z === L.z) return;
    this.app.cfg.layout[d.key] = np;
    d.moved = true;
    this.app.rebuildWorldFromLayout();
    this.select(d.key);
  }

  up() {
    if (!this.drag) return;
    const d = this.drag;
    this.drag = null;
    if (!d.moved) return;
    // write the whole layout back so the platform records one change
    const layout = {};
    for (const [k, v] of Object.entries(this.app.cfg.layout)) layout[k] = { x: v.x, z: v.z };
    if (window.gameConfig) window.gameConfig.layout = layout;
    this.app.sound.play('tap', { rate: 1.3 });
  }

  select(k) {
    this.sel = k;
    this.box.visible = !!k;
    if (k) {
      const r = this.rect(k);
      this.box.scale.set(r.x1 - r.x0, 1, r.z1 - r.z0);
      this.box.position.set((r.x0 + r.x1) / 2, 0.08, (r.z0 + r.z1) / 2);
    }
    this.app.ui.showEditPill(true, k ? NAMES[k] : '');
  }

  update(time) {
    this.mat.opacity = 0.25 + Math.sin(time * 4) * 0.1;
  }

  dispose() {
    for (const [t, ev, fn] of this.handlers) t.removeEventListener(ev, fn);
    this.app.stage.scene.remove(this.box);
  }
}

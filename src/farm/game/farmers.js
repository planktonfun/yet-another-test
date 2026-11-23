// ============================================================
// farmers.js — the other farmers on this farm. Each one gets the
// same rig as the local farmer: it walks along the path its owner
// broadcasts (the session interpolates it with the template's ECS
// movement system), swings the right tool when their actions arrive,
// slips out of sight while they sleep and wears a name tag.
// ============================================================
import { Player } from './player.js';
import { el } from './util.js';

const OUTFITS = [
  { shirt: '#5aa0c8', overalls: '#6b4f3a', hat: '#e8574a' },
  { shirt: '#f2a541', overalls: '#3f7d4e', hat: '#fbefd5' },
  { shirt: '#9b6bd1', overalls: '#3d4f7a', hat: '#f6c443' },
  { shirt: '#ef8fb0', overalls: '#5b4636', hat: '#7fb069' },
  { shirt: '#7fb069', overalls: '#8b5a2b', hat: '#c8553d' },
  { shirt: '#f4e3c1', overalls: '#c8553d', hat: '#3d6fb6' },
];

export function outfitFor(id) {
  return OUTFITS[Math.abs(id * 2654435761 >>> 0) % OUTFITS.length];
}

export class Farmers {
  constructor(app) {
    this.app = app;
    this.rigs = new Map();
  }

  get(id) { return this.rigs.get(id) || null; }

  add(id) {
    const app = this.app;
    // the farm's owner wears the creator's outfit; farmhands wear one picked from their id
    const host = app.session.net ? app.session.net.leaderEntityId() : null;
    const p = new Player(app.stage.scene, id === host ? app.cfg.colors : outfitFor(id));
    const tag = el('div', 'name-tag');
    app.ui.worldLayer.append(tag);
    const rig = {
      id, p, tag, name: '', speed: 0, seen: false,
      get pos() { return p.pos; },
      swing: (kind) => { if (!p.busy()) p.startAction(kind); },
    };
    this.rigs.set(id, rig);
    return rig;
  }

  remove(id) {
    const r = this.rigs.get(id);
    if (!r) return;
    r.p.dispose(this.app.stage.scene);
    r.tag.remove();
    this.rigs.delete(id);
  }

  update(dt) {
    const app = this.app, session = app.session;
    const live = new Set();
    if (session && session.net && app.state === 'play') {
      const players = session.predicted.players;
      for (const [id, a] of session.avatars) {
        if (id === session.localId || !a.position) continue;
        live.add(id);
        const r = this.rigs.get(id) || this.add(id);
        const p = r.p;
        const nx = a.position.x, nz = a.position.y;
        if (!r.seen) { p.place(nx, nz, false); r.seen = true; }
        const dx = nx - p.pos.x, dz = nz - p.pos.z;
        const d = Math.hypot(dx, dz);
        // smoothed speed drives the walk cycle without stutter between path updates
        const raw = dt > 0 ? Math.min(12, d / dt) : 0;
        r.speed += (raw - r.speed) * Math.min(1, dt * 10);
        p.speed = r.speed > 0.25 ? r.speed : 0;
        p.faceTarget = d > 0.004 ? Math.atan2(dx, dz) : a.face;
        p.pos.set(nx, 0, nz);
        p.update(dt);
        const st = players[id];
        const asleep = !!(st && st.sleeping);
        p.root.visible = !asleep;
        p.blob.visible = !asleep;
        const name = (st && st.name) || a.name || 'Farmer';
        if (r.name !== name) { r.name = name; r.tag.textContent = name; }
        const s = app.stage.project(nx, 2.25, nz);
        const show = !asleep && s.x > -60 && s.x < 780 && s.y > -40 && s.y < 1320;
        r.tag.style.display = show ? '' : 'none';
        if (show) r.tag.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -100%)`;
      }
    }
    for (const id of Array.from(this.rigs.keys())) if (!live.has(id)) this.remove(id);
  }

  clear() {
    for (const id of Array.from(this.rigs.keys())) this.remove(id);
  }
}

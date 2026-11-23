// ============================================================
// rigs.js — every farmer in the realm, drawn from the engine's
// entities (prediction.localEntities): position and facing come
// from the committed paths the template's movement system
// interpolates, and the swing a farmer is making comes from the
// entity itself — activeAction (till / water / plant / harvest) or
// activeGather (chop / mine / pull weeds). Your own farmer and the
// others go through exactly the same code, so what you see another
// farmer do is what they did.
// ============================================================
import * as THREE from 'three';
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
  return OUTFITS[(Math.imul(id, 2654435761) >>> 0) % OUTFITS.length];
}

const FACE = { down: 0, up: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 };
const ACTION_SWING = { till: 'hoe', water: 'can', plant: 'seeds', harvest: 'harvest' };
const GATHER_SWING = { tree: 'axe', pine: 'axe', branch: 'axe', rock: 'pick', boulder: 'pick', weed: 'harvest' };

export class Rigs {
  constructor(app) {
    this.app = app;
    this.rigs = new Map();
  }

  get(id) { return this.rigs.get(id) || null; }

  add(id, ent) {
    const app = this.app;
    const local = id === app.localId;
    const p = local ? app.player : new Player(app.stage.scene, outfitFor(id));
    const tag = local ? null : el('div', 'name-tag');
    if (tag) app.ui.worldLayer.append(tag);
    const rig = { id, p, tag, local, name: '', speed: 0, actionKey: '', gatherKey: '', lastSwing: 0 };
    if (ent.position) p.place(ent.position.x + 0.5, ent.position.y + 0.5, false);
    this.rigs.set(id, rig);
    return rig;
  }

  remove(id) {
    const r = this.rigs.get(id);
    if (!r) return;
    if (r.ring) { this.app.stage.scene.remove(r.ring); r.ring.geometry.dispose(); r.ring.material.dispose(); }
    if (!r.local) r.p.dispose(this.app.stage.scene);
    if (r.tag) r.tag.remove();
    this.rigs.delete(id);
  }

  /** Swing now (used for eating and other one-off moves). */
  swing(id, kind) {
    const r = this.rigs.get(id);
    if (r && !r.p.busy()) r.p.startAction(kind);
  }

  /** A pulsing ring at the feet of a farmer who is talking (proximity voice). */
  speakRing(r, on, t) {
    if (!on && !r.ring) return;
    if (!r.ring) {
      r.ring = new THREE.Mesh(
        new THREE.RingGeometry(0.42, 0.55, 40),
        new THREE.MeshBasicMaterial({ color: '#4fdc8f', transparent: true, opacity: 0.85, depthWrite: false }),
      );
      r.ring.rotation.x = -Math.PI / 2;
      this.app.stage.scene.add(r.ring);
    }
    r.ring.visible = on;
    if (on) {
      r.ring.position.set(r.p.pos.x, 0.04, r.p.pos.z);
      r.ring.scale.setScalar(1 + Math.sin(t * 9) * 0.12);
    }
  }

  update(dt, entities, now, speaking = new Set()) {
    const app = this.app;
    const live = new Set();
    for (const ent of entities) {
      if (!ent.position || !ent.appearance || ent.combat?.isEnemy) continue;
      live.add(ent.id);
      const r = this.rigs.get(ent.id) || this.add(ent.id, ent);
      const p = r.p;
      const nx = ent.position.x + 0.5, nz = ent.position.y + 0.5;
      const dx = nx - p.pos.x, dz = nz - p.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 3) { p.pos.set(nx, 0, nz); }
      // smoothed speed drives the walk cycle
      const raw = dt > 0 ? Math.min(12, d / dt) : 0;
      r.speed += (raw - r.speed) * Math.min(1, dt * 12);
      p.speed = ent.position.moving || r.speed > 0.4 ? Math.max(r.speed, ent.position.moving ? ent.position.speed : 0) : 0;
      if (d > 0.004 && ent.position.moving) p.faceTarget = Math.atan2(dx, dz);
      else p.faceTarget = FACE[ent.position.dir] ?? p.faceTarget;
      p.pos.set(nx, 0, nz);

      // the farmer's committed (or predicted) action
      const act = ent.activeAction;
      if (act && now < act.startedAt + act.durationMs) {
        const key = `${act.kind}:${act.startedAt}:${act.targetX},${act.targetY}`;
        if (key !== r.actionKey) {
          r.actionKey = key;
          p.faceToward(act.targetX, act.targetY);
          p.action = null;
          p.startAction(ACTION_SWING[act.kind] || 'bump');
        }
      }
      const g = ent.activeGather;
      if (g && now < g.startedAt + g.durationMs) {
        const key = `${g.nodeId}:${g.startedAt}`;
        if (key !== r.gatherKey) { r.gatherKey = key; r.lastSwing = 0; p.faceToward(g.targetX, g.targetY); }
        if (!p.busy() && now - r.lastSwing > 80) {
          r.lastSwing = now;
          p.faceToward(g.targetX, g.targetY);
          p.startAction(GATHER_SWING[g.nodeType] || 'axe');
        }
      }
      p.dir4 = [Math.round(Math.sin(p.faceTarget)), Math.round(Math.cos(p.faceTarget))];
      p.update(dt);

      this.speakRing(r, speaking.has(ent.id), now / 1000);
      if (r.tag) {
        r.tag.classList.toggle('speaking', speaking.has(ent.id));
        const name = ent.appearance.name || 'Farmer';
        if (r.name !== name) { r.name = name; r.tag.textContent = name; }
        const s = app.stage.project(nx, 2.25, nz);
        const show = app.state === 'play' && s.x > -60 && s.x < 780 && s.y > -40 && s.y < 1320;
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

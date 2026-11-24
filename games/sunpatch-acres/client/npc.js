// ============================================================
// npc.js — the stall keeper (Juniper) and the coop's chickens.
// Chickens wander inside the fenced yard, peck, cluck now and then
// and show a heart when petted.
// ============================================================
import * as THREE from 'three';
import { buildHumanoid, buildChicken, buildShadowBlob } from './models.js';

export class Merchant {
  constructor(scene) {
    this.rig = buildHumanoid({
      skin: '#e8b48c', shirt: '#7fb069', pants: '#5b4636', boots: '#3d2b1f', hair: '#c9653a',
      apron: '#f4e3c1', bun: true, glasses: true,
    });
    this.root = this.rig.root;
    scene.add(this.root);
    this.home = new THREE.Vector3();
    this.t = Math.random() * 10;
    this.wave = 0;
    this.present = true;
  }

  setStall(stall) {
    this.home.set(stall.x + 1.5, 0, stall.z + 1.05);
    this.root.position.copy(this.home);
    this.root.rotation.y = 0;
  }

  update(dt, player, open) {
    this.t += dt;
    this.present = open;
    this.root.visible = open;
    if (!open) return;
    const R = this.rig;
    const dx = player.pos.x - this.home.x, dz = player.pos.z - this.home.z;
    const near = dx * dx + dz * dz < 9;
    if (near && this.wave <= 0 && !this.waved) { this.wave = 1.2; this.waved = true; }
    if (!near) this.waved = false;
    const look = near ? Math.atan2(dx, dz) : Math.sin(this.t * 0.4) * 0.5;
    R.head.rotation.y += (Math.max(-0.9, Math.min(0.9, look)) - R.head.rotation.y) * Math.min(1, dt * 4);
    R.body.position.y = Math.sin(this.t * 2) * 0.008;
    if (this.wave > 0) {
      this.wave -= dt;
      R.arms[1].rotation.x = -2.7;
      R.arms[1].rotation.z = Math.sin(this.t * 14) * 0.35;
    } else {
      R.arms[1].rotation.x += (-0.25 - R.arms[1].rotation.x) * Math.min(1, dt * 6);
      R.arms[1].rotation.z *= 0.9;
      R.arms[0].rotation.x = -0.35 + Math.sin(this.t * 1.3) * 0.05;
    }
  }

  dispose(scene) { scene.remove(this.root); }
}

const HEN_COLORS = ['#ffffff', '#f3e1c4', '#c98b4a', '#ffffff', '#e9d2a8', '#8a5a36'];

export class Flock {
  constructor(scene, fx) {
    this.scene = scene;
    this.fx = fx;
    this.hens = [];
    this.bounds = null;
  }

  setYard(world) {
    if (!world.coopBuilt) { this.bounds = null; return; }
    const c = world.structures.coop;
    // interior of the fence (see World.coopTiles)
    this.bounds = { x0: c.x + 1.25, x1: c.x + 4.75, z0: c.z + 2.3, z1: c.z + 5.75 };
    for (const h of this.hens) this.clampHen(h);
  }

  sync(list) {
    // list = [{ happy }] from the save; rebuild meshes to match
    while (this.hens.length > list.length) { const h = this.hens.pop(); this.scene.remove(h.rig.root); this.scene.remove(h.blob); }
    while (this.hens.length < list.length) this.add();
    this.hens.forEach((h, i) => { h.data = list[i]; });
  }

  add() {
    const i = this.hens.length;
    const rig = buildChicken(HEN_COLORS[i % HEN_COLORS.length]);
    this.scene.add(rig.root);
    const blob = buildShadowBlob(0.16);
    this.scene.add(blob);
    const b = this.bounds;
    const h = {
      rig, blob, data: null,
      x: b ? b.x0 + Math.random() * (b.x1 - b.x0) : 0,
      z: b ? b.z0 + Math.random() * (b.z1 - b.z0) : 0,
      tx: 0, tz: 0, face: Math.random() * 6, state: 'idle', t: Math.random() * 2, peck: 0, step: 0, heart: 0,
    };
    h.tx = h.x; h.tz = h.z;
    this.hens.push(h);
    return h;
  }

  clampHen(h) {
    const b = this.bounds;
    if (!b) return;
    h.x = Math.min(b.x1, Math.max(b.x0, h.x));
    h.z = Math.min(b.z1, Math.max(b.z0, h.z));
    h.tx = h.x; h.tz = h.z;
  }

  nearest(x, z, maxD = 1.1) {
    let best = null, bd = maxD * maxD;
    for (const h of this.hens) {
      const d = (h.x - x) ** 2 + (h.z - z) ** 2;
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }

  update(dt, night, onCluck) {
    const b = this.bounds;
    for (const h of this.hens) {
      const R = h.rig;
      R.root.visible = !!b;
      h.blob.visible = !!b;
      if (!b) continue;
      h.t -= dt;
      if (night > 0.8) {
        // roost by the coop door at night
        h.tx = (b.x0 + b.x1) / 2 + (this.hens.indexOf(h) - 2.5) * 0.35;
        h.tz = b.z0 + 0.1;
        h.state = 'walk';
      } else if (h.t <= 0) {
        const r = Math.random();
        if (r < 0.45) {
          h.state = 'walk';
          h.tx = b.x0 + Math.random() * (b.x1 - b.x0);
          h.tz = b.z0 + Math.random() * (b.z1 - b.z0);
          h.t = 3 + Math.random() * 2;
        } else if (r < 0.8) {
          h.state = 'peck'; h.t = 1 + Math.random() * 1.5;
        } else {
          h.state = 'idle'; h.t = 1 + Math.random() * 2;
          if (Math.random() < 0.35 && onCluck) onCluck(h);
        }
      }
      let moving = false;
      if (h.state === 'walk') {
        const dx = h.tx - h.x, dz = h.tz - h.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.05) {
          const sp = Math.min(d, dt * 0.9);
          h.x += (dx / d) * sp; h.z += (dz / d) * sp;
          const want = Math.atan2(dx, dz);
          let df = want - h.face;
          while (df > Math.PI) df -= Math.PI * 2;
          while (df < -Math.PI) df += Math.PI * 2;
          h.face += df * Math.min(1, dt * 8);
          moving = true;
        } else if (night <= 0.8) {
          h.state = 'idle';
        }
      }
      h.step += moving ? dt * 14 : 0;
      R.legs[0].rotation.x = moving ? Math.sin(h.step) * 0.6 : 0;
      R.legs[1].rotation.x = moving ? -Math.sin(h.step) * 0.6 : 0;
      R.body.position.y = moving ? Math.abs(Math.sin(h.step)) * 0.025 : 0;
      const peck = h.state === 'peck' ? Math.max(0, Math.sin(h.t * 9)) : 0;
      R.body.rotation.x = peck * 0.55;
      R.head.rotation.x = peck * 0.4;
      R.root.position.set(h.x, 0, h.z);
      R.root.rotation.y = h.face;
      h.blob.position.set(h.x, 0.013, h.z);
      if (h.heart > 0) {
        h.heart -= dt;
        if (Math.random() < dt * 6) this.fx.emit(h.x, 0.7, h.z, { n: 1, colors: ['#ff6b8a'], speed: 0.1, up: 0.8, life: 0.7, size: 0.16, size1: 0.2, gravity: -0.4, drag: 2 });
      }
    }
  }

  dispose() {
    for (const h of this.hens) { this.scene.remove(h.rig.root); this.scene.remove(h.blob); }
    this.hens = [];
  }
}

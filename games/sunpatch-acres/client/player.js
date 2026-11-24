// ============================================================
// player.js — the farmer: rig, walking with tile collision, and
// tool-swing animations. Game effects are applied by a callback at
// the swing's impact frame so sound, particles and the tile change
// all land together.
// ============================================================
import * as THREE from 'three';
import { buildHumanoid, buildTools, buildShadowBlob } from './models.js';
import { OBJ } from './palette.js';
import { G } from './scene.js';
import { clamp } from './util.js';

const ACTIONS = {
  hoe: { dur: 0.42, hit: 0.22 },
  axe: { dur: 0.44, hit: 0.24 },
  pick: { dur: 0.44, hit: 0.24 },
  can: { dur: 0.52, hit: 0.2 },
  seeds: { dur: 0.28, hit: 0.12 },
  harvest: { dur: 0.34, hit: 0.14 },
  place: { dur: 0.3, hit: 0.15 },
  rod: { dur: 0.5, hit: 0.3 },
  pet: { dur: 0.55, hit: 0.2 },
  eat: { dur: 0.7, hit: 0.35 },
  bump: { dur: 0.25, hit: 0.1 },
};

const angDiff = (a, b) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

export class Player {
  constructor(scene, colors) {
    this.rig = buildHumanoid({
      skin: '#f2c79f', shirt: colors.shirt, pants: colors.overalls, boots: '#5a3a24', hair: '#7a4528',
      hat: colors.hat, band: '#c0392b', straps: true,
    });
    this.root = this.rig.root;
    scene.add(this.root);
    this.tools = buildTools();
    for (const t of Object.values(this.tools)) this.rig.hand.add(t);
    this.blob = buildShadowBlob(0.3);
    scene.add(this.blob);
    this.pos = new THREE.Vector3(8, 0, 8);
    this.face = 0;
    this.faceTarget = 0;
    this.dir4 = [0, 1];
    this.walk = 0;
    this.speed = 0;
    this.action = null;
    this.holdRod = false;
    this.time = 0;
    this.radius = 0.25;
  }

  setColors(c) {
    const set = (mesh, hex) => mesh.material.color.set(hex);
    // overalls = legs + torso, shirt = chest + arms
    this.rig.legs.forEach((l) => set(l.children[0], c.overalls));
    set(this.rig.torso, c.overalls);
    this.rig.arms.forEach((a) => set(a.children[0], c.shirt));
    this.rig.hat.forEach((m) => set(m, c.hat));
  }

  place(x, z, faceSouth = true) {
    this.pos.set(x, 0, z);
    if (faceSouth) { this.face = 0; this.faceTarget = 0; this.dir4 = [0, 1]; }
    this.syncRoot();
  }

  tile() { return [Math.floor(this.pos.x), Math.floor(this.pos.z)]; }
  front() { const [x, z] = this.tile(); return [x + this.dir4[0], z + this.dir4[1]]; }

  faceToward(tx, tz) {
    const dx = tx + 0.5 - this.pos.x, dz = tz + 0.5 - this.pos.z;
    if (Math.abs(dx) < 0.01 && Math.abs(dz) < 0.01) return;
    this.faceTarget = Math.atan2(dx, dz);
    this.dir4 = Math.abs(dx) > Math.abs(dz) ? [Math.sign(dx), 0] : [0, Math.sign(dz)];
  }

  busy() { return !!this.action; }

  startAction(kind, onHit, onDone) {
    if (this.action) return false;
    const A = ACTIONS[kind] || ACTIONS.bump;
    this.action = { kind, t: 0, dur: A.dur, hitT: A.hit, hit: false, onHit, onDone };
    for (const [k, m] of Object.entries(this.tools)) m.visible = k === kind;
    return true;
  }

  collides(x, z, world) {
    const r = this.radius;
    const x0 = Math.floor(x - r - 0.4), x1 = Math.floor(x + r + 0.4);
    const z0 = Math.floor(z - r - 0.4), z1 = Math.floor(z + r + 0.4);
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) {
      if (!world.isBlocked(tx, tz)) continue;
      const i = world.inb(tx, tz) ? world.idx(tx, tz) : -1;
      const g = i >= 0 ? world.ground[i] : G.FOREST;
      const o = i >= 0 ? world.obj[i] : null;
      const solidGround = g === G.WATER || g === G.FOREST || g === G.BUILD || g === G.FENCE || world.isBorder(tx, tz);
      if (!solidGround && o && OBJ[o.k].block) {
        const rr = o.k === 'sprinkler' || o.k === 'deluxe' ? 0.3 : 0.4;
        const dx = x - (tx + 0.5), dz = z - (tz + 0.5);
        if (dx * dx + dz * dz < (r + rr) * (r + rr)) return true;
        continue;
      }
      const cx = clamp(x, tx, tx + 1), cz = clamp(z, tz, tz + 1);
      const dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz < r * r) return true;
    }
    return false;
  }

  // Moves by the stick vector (length 0..1). Returns true when the move was blocked.
  move(dt, vx, vz, world, speed) {
    const mag = Math.hypot(vx, vz);
    let blocked = false;
    if (mag > 0.05 && !this.action) {
      const s = speed * Math.min(1, mag);
      const dx = (vx / mag) * s * dt, dz = (vz / mag) * s * dt;
      let nx = this.pos.x + dx, nz = this.pos.z;
      if (this.collides(nx, nz, world)) { nx = this.pos.x; blocked = true; }
      nz = this.pos.z + dz;
      if (this.collides(nx, nz, world)) { nz = this.pos.z; blocked = true; }
      const moved = Math.hypot(nx - this.pos.x, nz - this.pos.z);
      this.pos.x = nx; this.pos.z = nz;
      this.speed = moved / Math.max(dt, 1e-4);
      this.faceTarget = Math.atan2(vx, vz);
      this.dir4 = Math.abs(vx) > Math.abs(vz) ? [Math.sign(vx), 0] : [0, Math.sign(vz)];
      if (moved < 0.0005) blocked = true;
    } else {
      this.speed = 0;
    }
    return blocked;
  }

  unstick(world) {
    if (!this.collides(this.pos.x, this.pos.z, world)) return;
    const [tx, tz] = this.tile();
    for (let r = 1; r < 12; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const x = tx + dx + 0.5, z = tz + dz + 0.5;
      if (!this.collides(x, z, world)) { this.pos.set(x, 0, z); return; }
    }
  }

  update(dt) {
    this.time += dt;
    const R = this.rig;
    // turn smoothly
    this.face += angDiff(this.face, this.faceTarget) * Math.min(1, dt * 14);
    // walk cycle
    if (this.speed > 0.1) this.walk += dt * this.speed * 2.6;
    const moving = this.speed > 0.1;
    const sw = moving ? Math.sin(this.walk) : 0;
    const k = Math.min(1, dt * 12);
    let armR = moving ? -sw * 0.55 : 0, armL = moving ? sw * 0.55 : 0;
    let lean = moving ? 0.06 : 0, bob = moving ? Math.abs(Math.cos(this.walk)) * 0.035 : Math.sin(this.time * 2) * 0.006;
    let toolTilt = 0;
    if (this.action) {
      const a = this.action;
      a.t += dt;
      const p = a.t / a.dur;
      const h = a.hitT / a.dur;
      const kind = a.kind;
      if (kind === 'hoe' || kind === 'axe' || kind === 'pick') {
        const w = h * 0.68;
        if (p < w) armR = -0.4 - (p / w) * 2.5;
        else if (p < h) armR = -2.9 + ((p - w) / (h - w)) * 2.35;
        else armR = -0.55 + Math.min(1, (p - h) / (1 - h)) * 0.55;
        lean = p >= w ? 0.2 : 0.02;
        armL = armR * 0.6;
      } else if (kind === 'can') {
        armR = -1.25;
        toolTilt = p > h * 0.6 ? Math.min(0.9, (p - h * 0.6) * 4) : 0;
      } else if (kind === 'seeds' || kind === 'place') {
        armR = -0.3 - Math.sin(Math.min(1, p) * Math.PI) * 1.2;
      } else if (kind === 'harvest') {
        armR = -0.5 - Math.sin(Math.min(1, p) * Math.PI) * 0.9;
        armL = armR;
        lean = Math.sin(Math.min(1, p) * Math.PI) * 0.35;
        bob = Math.sin(Math.min(1, p) * Math.PI) * 0.06;
      } else if (kind === 'rod') {
        const w = h * 0.6;
        if (p < w) armR = -0.6 - (p / w) * 2.2;
        else if (p < h) armR = -2.8 + ((p - w) / (h - w)) * 1.7;
        else armR = -1.1;
      } else if (kind === 'pet') {
        armR = -1.1 + Math.sin(a.t * 18) * 0.2;
        lean = 0.15;
      } else if (kind === 'eat') {
        armR = -2.2; armL = -2.0;
        bob = Math.abs(Math.sin(a.t * 14)) * 0.03;
      } else {
        lean = -0.12;
      }
      if (!a.hit && a.t >= a.hitT) { a.hit = true; a.onHit && a.onHit(); }
      if (a.t >= a.dur) {
        this.action = null;
        for (const m of Object.values(this.tools)) m.visible = false;
        if (this.holdRod) this.tools.rod.visible = true;
        a.onDone && a.onDone();
      }
    } else if (this.holdRod) {
      armR = -1.1 + Math.sin(this.time * 2) * 0.03;
      this.tools.rod.visible = true;
    }
    R.arms[0].rotation.x += (armR - R.arms[0].rotation.x) * (this.action ? Math.min(1, dt * 30) : k);
    R.arms[1].rotation.x += (armL - R.arms[1].rotation.x) * k;
    R.legs[0].rotation.x = sw * 0.65;
    R.legs[1].rotation.x = -sw * 0.65;
    R.body.rotation.x += (lean - R.body.rotation.x) * k;
    R.body.position.y = bob;
    // keep the can upright, then tip it to pour
    this.tools.can.rotation.x = -R.arms[0].rotation.x + toolTilt;
    this.tools.rod.rotation.x = -R.arms[0].rotation.x - 1.2;
    this.tools.seeds.rotation.x = -R.arms[0].rotation.x;
    this.syncRoot();
  }

  syncRoot() {
    this.root.position.set(this.pos.x, 0, this.pos.z);
    this.root.rotation.y = this.face;
    this.blob.position.set(this.pos.x, 0.012, this.pos.z);
  }

  // world-space point near the tool head, for particles
  toolTip(out = new THREE.Vector3()) {
    return out.set(this.pos.x + Math.sin(this.face) * 0.55, 0.15, this.pos.z + Math.cos(this.face) * 0.55);
  }

  dispose(scene) {
    scene.remove(this.root);
    scene.remove(this.blob);
  }
}

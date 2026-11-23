// ============================================================
// view.js — draws the World: the painted ground texture, pond,
// buildings, decorative forest and every tile's soil, crop and
// object through instanced pools. The game marks it dirty after a
// change and it rebuilds once per frame at most.
// ============================================================
import * as THREE from 'three';
import { SEASONS, CROPS } from './data.js';
import { G, cropStage } from './world.js';
import { hash2 } from './util.js';
import { Pool } from './pools.js';
import {
  materials, geoTree, geoPine, geoStump, geoRock, geoBoulder, geoWeed, geoBranch, geoTuft, geoFlower,
  geoSoil, geoCrop, geoSprinkler, geoBeehive, geoHoney, geoEgg, geoLily,
  buildHouse, buildBin, buildWell, buildStall, buildCoop, buildFence, buildSign, buildDock, buildLamp,
} from './models.js';

const TP = 32; // ground texture pixels per tile
const _c = new THREE.Color();
const shadeHex = (hex, k) => '#' + _c.set(hex).multiplyScalar(k).getHexString();
const WET = new THREE.Color(0.6, 0.5, 0.48);
const DRY = new THREE.Color(1, 1, 1);

export class FarmView {
  constructor(stage, world, cfg, season) {
    this.stage = stage;
    this.world = world;
    this.cfg = cfg;
    this.group = new THREE.Group();
    stage.scene.add(this.group);
    const M = materials();
    this.M = M;

    // ground
    this.canvas = document.createElement('canvas');
    this.canvas.width = world.W * TP;
    this.canvas.height = world.H * TP;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = Math.min(8, stage.renderer.capabilities.getMaxAnisotropy());
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(world.W, world.H), new THREE.MeshLambertMaterial({ map: this.tex }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(world.W / 2, 0, world.H / 2);
    ground.receiveShadow = true;
    this.group.add(ground);
    this.outerMat = new THREE.MeshLambertMaterial({ color: '#4f8f3c' });
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), this.outerMat);
    outer.rotation.x = -Math.PI / 2;
    outer.position.set(world.W / 2, -0.02, world.H / 2);
    this.group.add(outer);

    // water
    this.water = new THREE.Mesh(new THREE.CircleGeometry(1, 48), M.water);
    this.water.rotation.x = -Math.PI / 2;
    this.water.receiveShadow = true;
    this.group.add(this.water);
    this.ripples = [];
    for (let i = 0; i < 5; i++) {
      const r = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 24), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false }));
      r.rotation.x = -Math.PI / 2;
      r.visible = false;
      this.group.add(r);
      this.ripples.push({ m: r, t: 0, life: 0 });
    }
    this.rippleTimer = 0;

    // pools
    this.dyn = new THREE.Group();
    this.group.add(this.dyn);
    const P = (geo, mat, o) => new Pool(this.dyn, geo, mat, o);
    this.soil = P(geoSoil(), M.base, { colors: true, receive: true, shadow: false });
    this.cropPools = new Map();
    this.obj = {
      tree: P(geoTree(0), M.tree, { receive: true }),
      pine: P(geoPine(0), M.tree, { receive: true }),
      stump: P(geoStump(), M.base),
      branch: P(geoBranch(), M.base),
      rock: P(geoRock(), M.base, { receive: true }),
      boulder: P(geoBoulder(), M.base, { receive: true }),
      weed: P(geoWeed(0), M.grass),
      sprinkler: P(geoSprinkler(false), M.base),
      deluxe: P(geoSprinkler(true), M.base),
      beehive: P(geoBeehive(), M.base),
    };
    this.tufts = P(geoTuft(0), M.grass, { shadow: false });
    this.flowers = ['#ff8fab', '#ffffff', '#ffd166'].map((c) => P(geoFlower(c), M.grass, { shadow: false }));
    this.decor = { tree: P(geoTree(0, true), M.tree), pine: P(geoPine(0, true), M.tree), otree: P(geoTree(0, true), M.tree, { shadow: false }), opine: P(geoPine(0, true), M.tree, { shadow: false }) };
    this.lilies = P(geoLily(), M.base, { shadow: false });
    this.eggPool = P(geoEgg(false), M.base);
    this.bigEggPool = P(geoEgg(true), M.base);
    this.honeyPool = P(geoHoney(), M.base);

    this.objIndex = new Map();
    this.shakes = new Map();
    this.falling = [];
    this.struct = new THREE.Group();
    this.group.add(this.struct);
    this.season = -1;
    this.dirty = true;
    this.eggs = [];
    this.buildStructures();
    this.setSeason(season);
  }

  // ---------- static layout ----------
  buildStructures() {
    const W = this.world, S = W.structures;
    for (const c of [...this.struct.children]) { this.struct.remove(c); disposeTree(c); }
    const add = (obj, x, z, ry = 0) => { obj.position.set(x, 0, z); obj.rotation.y = ry; this.struct.add(obj); return obj; };
    this.house = add(buildHouse(this.cfg.colors.roof), S.house.x, S.house.z);
    this.bin = add(buildBin(), S.bin.x, S.bin.z);
    add(buildWell(), S.well.x, S.well.z);
    this.stall = add(buildStall(), S.stall.x, S.stall.z);
    this.lamp = add(buildLamp(), S.house.x + 4.75, S.house.z + 3.75);
    if (W.coopBuilt) {
      add(buildCoop(), S.coop.x, S.coop.z);
      const t = W.coopTiles();
      const fence = buildFence(t.fence, S.coop.x, S.coop.z);
      add(fence, S.coop.x, S.coop.z);
    } else {
      add(buildSign(), S.coop.x + 3, S.coop.z + 3.5);
    }
    if (W.dock) add(buildDock(2.9), W.dock.x + 0.5, W.dock.z - 0.7);
    const p = W.pond;
    this.water.scale.set(p.rx + 0.18, p.rz + 0.18, 1);
    this.water.position.set(p.cx, 0.045, p.cz);
    // lily pads
    this.lilies.begin();
    for (let i = 0; i < 6; i++) {
      const a = hash2(i, 3, 77) * Math.PI * 2, r = 0.35 + hash2(i, 9, 77) * 0.5;
      const x = p.cx + Math.cos(a) * p.rx * r, z = p.cz + Math.sin(a) * p.rz * r;
      if (W.dock && Math.abs(x - (W.dock.x + 0.5)) < 0.9 && z < W.dock.z + 2.6) continue;
      this.lilies.push(x, 0.06, z, a * 3, 0.8 + hash2(i, 1, 5) * 0.5);
    }
    this.lilies.end();
  }

  setSeason(s) {
    if (s === this.season) return;
    this.season = s;
    const swap = (pool, geo) => { const old = pool.geo; pool.setGeometry(geo); old.dispose(); };
    swap(this.obj.tree, geoTree(s));
    swap(this.obj.pine, geoPine(s));
    swap(this.obj.weed, geoWeed(s));
    swap(this.tufts, geoTuft(s));
    swap(this.decor.tree, geoTree(s, true));
    swap(this.decor.pine, geoPine(s, true));
    swap(this.decor.otree, geoTree(s, true));
    swap(this.decor.opine, geoPine(s, true));
    this.outerMat.color.set(shadeHex(SEASONS[s].grass, 0.82));
    this.drawGround();
    this.buildDecor();
    this.dirty = true;
  }

  drawGround() {
    const W = this.world, S = SEASONS[this.season], winter = this.season === 3;
    const ctx = this.canvas.getContext('2d');
    ctx.fillStyle = S.grass;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const path = winter ? '#d8d0c2' : '#cfae74', pathDark = winter ? '#c4baa9' : '#b8945c';
    const sand = winter ? '#eef0ea' : '#e8d6a0';
    for (let z = 0; z < W.H; z++) for (let x = 0; x < W.W; x++) {
      const g = W.ground[W.idx(x, z)];
      const h = hash2(x, z, 1);
      const px = x * TP, pz = z * TP;
      let base = S.grass;
      if (g === G.FOREST) base = shadeHex(S.grass, 0.8);
      else if (g === G.YARD) base = winter ? '#e4e0d6' : '#b9a56a';
      else if (g === G.BUILD || g === G.FENCE) base = shadeHex(S.grass, 0.9);
      ctx.fillStyle = shadeHex(base, 0.95 + h * 0.09);
      ctx.fillRect(px, pz, TP, TP);
      // speckles
      for (let k = 0; k < 5; k++) {
        const hx = hash2(x * 7 + k, z * 3, 2), hz = hash2(x * 5, z * 11 + k, 3);
        ctx.fillStyle = k % 2 ? shadeHex(S.grassDark, 0.95) : shadeHex(S.grass, 1.08);
        ctx.fillRect(px + hx * (TP - 4), pz + hz * (TP - 4), 3, 3);
      }
    }
    // soft overlays: sandy shore and pond bed follow the pond's ellipse, then paths
    const pd = W.pond;
    const ell = (k, add, col) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(pd.cx * TP, pd.cz * TP, (pd.rx * k + add) * TP, (pd.rz * k + add) * TP, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    ell(1.27, 0.3, sand);
    ell(1.27, 0.05, shadeHex(sand, 0.96));
    ell(1, 0.32, winter ? '#4f7d8c' : '#3f7f8a');
    ell(1, 0.12, '#2f6f84');
    for (let z = 0; z < W.H; z++) for (let x = 0; x < W.W; x++) {
      const g = W.ground[W.idx(x, z)];
      if (g !== G.PATH) continue;
      const px = x * TP, pz = z * TP;
      ctx.fillStyle = pathDark;
      roundRect(ctx, px - 2, pz - 1, TP + 4, TP + 4, 9);
      ctx.fillStyle = path;
      roundRect(ctx, px - 1, pz - 2, TP + 2, TP + 2, 9);
      for (let k = 0; k < 3; k++) {
        const hx = hash2(x * 3 + k, z, 9), hz = hash2(x, z * 3 + k, 8);
        ctx.fillStyle = pathDark;
        ctx.beginPath();
        ctx.ellipse(px + 4 + hx * (TP - 8), pz + 4 + hz * (TP - 8), 2.6, 2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (!W.coopBuilt) {
      const c = W.structures.coop;
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      ctx.strokeRect(c.x * TP + 4, c.z * TP + 4, 6 * TP - 8, 7 * TP - 8);
      ctx.setLineDash([]);
    }
    this.tex.needsUpdate = true;
  }

  buildDecor() {
    const W = this.world;
    const d = this.decor;
    d.tree.begin(); d.pine.begin(); d.otree.begin(); d.opine.begin();
    for (let z = 0; z < W.H; z++) for (let x = 0; x < W.W; x++) {
      if (W.ground[W.idx(x, z)] !== G.FOREST) continue;
      const h = hash2(x, z, 31);
      if (h > 0.82) continue;
      const pool = hash2(x, z, 32) < 0.45 ? d.pine : d.tree;
      pool.push(x + 0.5 + (hash2(x, z, 33) - 0.5) * 0.5, 0, z + 0.5 + (hash2(x, z, 34) - 0.5) * 0.5, h * 6, 0.85 + hash2(x, z, 35) * 0.4);
    }
    for (let z = -9; z < W.H + 5; z++) for (let x = -6; x < W.W + 6; x++) {
      if (x >= 0 && z >= 0 && x < W.W && z < W.H) continue;
      if ((x + z) % 2 !== 0) continue;
      const h = hash2(x + 100, z + 100, 41);
      if (h > 0.8) continue;
      const pool = hash2(x, z, 42) < 0.5 ? d.opine : d.otree;
      pool.push(x + 0.5 + (hash2(x, z, 43) - 0.5) * 0.8, 0, z + 0.5 + (hash2(x, z, 44) - 0.5) * 0.8, h * 6, 1.0 + hash2(x, z, 45) * 0.5);
    }
    d.tree.end(); d.pine.end(); d.otree.end(); d.opine.end();
  }

  // ---------- dynamic tiles ----------
  cropPool(id, stage) {
    const key = id + stage;
    let p = this.cropPools.get(key);
    if (!p) {
      p = new Pool(this.dyn, geoCrop(id, stage), this.M.crop, { receive: false });
      this.cropPools.set(key, p);
    }
    return p;
  }

  sync() {
    if (!this.dirty) return;
    this.dirty = false;
    const W = this.world;
    this.soil.begin();
    for (const p of this.cropPools.values()) p.begin();
    for (const p of Object.values(this.obj)) p.begin();
    this.tufts.begin();
    this.flowers.forEach((f) => f.begin());
    this.objIndex.clear();
    const showFlowers = this.season < 2;
    for (let z = 2; z < W.H - 2; z++) for (let x = 2; x < W.W - 2; x++) {
      const i = W.idx(x, z);
      const cx = x + 0.5, cz = z + 0.5;
      const h = hash2(x, z, 5);
      if (W.tilled[i]) this.soil.push(cx, 0, cz, 0, 1, W.wet[i] ? WET : DRY);
      const c = W.crop[i];
      if (c) {
        const st = cropStage(c);
        this.cropPool(c.id, st).push(cx + (h - 0.5) * 0.08, 0.05, cz + (hash2(x, z, 6) - 0.5) * 0.08, h * 6.28, 1);
      }
      const o = W.obj[i];
      if (o) {
        const pool = this.obj[o.k];
        if (pool) {
          const big = o.k === 'tree' || o.k === 'pine';
          const s = big ? 0.9 + h * 0.25 : 0.9 + h * 0.2;
          const ry = o.k === 'sprinkler' || o.k === 'deluxe' || o.k === 'beehive' ? 0 : h * 6.28;
          const ox = big ? (hash2(x, z, 7) - 0.5) * 0.15 : 0;
          const n = pool.push(cx + ox, 0, cz, ry, s);
          this.objIndex.set(i, { k: o.k, n, x: cx + ox, z: cz, ry, s });
        }
      }
      const g = W.ground[i];
      if (!W.tilled[i] && !o && !c && (g === G.GRASS || g === G.LOT || g === G.YARD)) {
        if (h < 0.55) this.tufts.push(cx + (hash2(x, z, 8) - 0.5) * 0.7, 0, cz + (hash2(x, z, 9) - 0.5) * 0.7, h * 9, 0.8 + h * 0.6);
        if (h > 0.75) this.tufts.push(cx + (hash2(x, z, 10) - 0.5) * 0.7, 0, cz + (hash2(x, z, 11) - 0.5) * 0.7, h * 5, 0.7 + h * 0.4);
        if (showFlowers && g === G.GRASS && h > 0.93) {
          this.flowers[Math.floor(hash2(x, z, 12) * 3)].push(cx + (hash2(x, z, 13) - 0.5) * 0.6, 0, cz + (hash2(x, z, 14) - 0.5) * 0.6, h * 7, 1);
        }
      }
    }
    this.soil.end();
    for (const p of this.cropPools.values()) p.end();
    for (const p of Object.values(this.obj)) p.end();
    this.tufts.end();
    this.flowers.forEach((f) => f.end());
    this.syncEggs();
  }

  setEggs(eggs) { this.eggs = eggs; this.syncEggs(); }

  syncEggs() {
    const W = this.world;
    this.eggPool.begin(); this.bigEggPool.begin();
    for (const e of this.eggs) {
      const x = e.i % W.W, z = Math.floor(e.i / W.W);
      (e.big ? this.bigEggPool : this.eggPool).push(x + 0.5 + e.ox, 0, z + 0.5 + e.oz, e.ox * 9, 1);
    }
    this.eggPool.end(); this.bigEggPool.end();
  }

  shake(i) {
    const info = this.objIndex.get(i);
    if (info) this.shakes.set(i, { ...info, t: 0.32 });
  }

  // A felled tree tips over and sinks away.
  fell(i, kind, dirX) {
    const info = this.objIndex.get(i);
    if (!info) return;
    const pool = this.obj[kind];
    const m = new THREE.Mesh(pool.geo, pool.mat);
    m.userData.sharedGeo = true;
    m.castShadow = true;
    m.position.set(info.x, 0, info.z);
    m.rotation.y = info.ry;
    m.scale.setScalar(info.s);
    const piv = new THREE.Group();
    piv.position.set(info.x, 0, info.z);
    m.position.set(0, 0, 0);
    piv.add(m);
    this.group.add(piv);
    this.falling.push({ piv, t: 0, dir: dirX >= 0 ? 1 : -1 });
  }

  // ---------- per frame ----------
  update(dt, time, hives) {
    // shaking objects
    for (const [i, s] of this.shakes) {
      s.t -= dt;
      const pool = this.obj[s.k];
      if (!pool || s.n >= pool.count) { this.shakes.delete(i); continue; }
      const a = s.t > 0 ? Math.sin(s.t * 60) * 0.12 * (s.t / 0.32) : 0;
      pool.write(s.n, s.x, 0, s.z, s.ry, s.s, null, a, a * 0.5);
      pool.mesh.instanceMatrix.needsUpdate = true;
      if (s.t <= 0) this.shakes.delete(i);
    }
    for (let k = this.falling.length - 1; k >= 0; k--) {
      const f = this.falling[k];
      f.t += dt;
      const a = Math.min(1, f.t / 0.7);
      f.piv.rotation.z = -f.dir * a * a * 1.45;
      if (f.t > 0.8) f.piv.position.y = -(f.t - 0.8) * 2.2;
      if (f.t > 1.5) { this.group.remove(f.piv); this.falling.splice(k, 1); }
    }
    // honey jars bobbing over ready hives
    this.honeyPool.begin();
    for (const i of hives) {
      const x = i % this.world.W, z = Math.floor(i / this.world.W);
      this.honeyPool.push(x + 0.5, 0.85 + Math.sin(time * 3 + i) * 0.06, z + 0.5, time, 1.3);
    }
    this.honeyPool.end();
    // pond ripples
    this.rippleTimer -= dt;
    const p = this.world.pond;
    if (this.rippleTimer <= 0) {
      this.rippleTimer = 0.6 + Math.random() * 1.4;
      const r = this.ripples.find((q) => q.life <= 0);
      if (r) {
        const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * 0.75;
        this.spawnRipple(p.cx + Math.cos(a) * p.rx * d, p.cz + Math.sin(a) * p.rz * d, 0.5);
      }
    }
    for (const r of this.ripples) {
      if (r.life <= 0) continue;
      r.t += dt;
      const k = r.t / r.life;
      if (k >= 1) { r.life = 0; r.m.visible = false; continue; }
      r.m.scale.setScalar(0.1 + k * r.size);
      r.m.material.opacity = (1 - k) * 0.5;
    }
    // bin lid eases back closed
    if (this.bin) {
      const lid = this.bin.userData.lid;
      lid.rotation.x += ((this.binOpen ? -1.1 : 0) - lid.rotation.x) * Math.min(1, dt * 10);
    }
  }

  spawnRipple(x, z, size = 0.6) {
    const r = this.ripples.find((q) => q.life <= 0) || this.ripples[0];
    r.m.position.set(x, 0.06, z);
    r.m.visible = true;
    r.t = 0; r.life = 1.4; r.size = size;
  }

  setNight(n) {
    this.M.glow.emissiveIntensity = n * 1.3;
    this.M.lamp.color.set(n > 0.3 ? '#fff2c4' : '#b9b3a0');
  }

  dispose() {
    this.stage.scene.remove(this.group);
    disposeTree(this.group);
    this.tex.dispose();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fill();
}

export function disposeTree(o) {
  o.traverse((m) => {
    if (m.isMesh && !m.isInstancedMesh && m.geometry && !m.userData.sharedGeo) m.geometry.dispose();
  });
}

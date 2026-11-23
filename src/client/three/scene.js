// ============================================================
// world.js — the farm as a grid of tiles. Terrain (grass, paths,
// pond, building footprints) is rebuilt from the creator's layout;
// the dynamic layer (tilled soil, crops, debris, placed items) is
// what the save file stores.
// ============================================================
import { MAP_W, MAP_H, OBJ, OBJ_KINDS, CROPS, CROP_IDS } from './data.js';
import { makeRng, valueNoise, hash2 } from './util.js';

export const G = { GRASS: 0, PATH: 1, WATER: 2, SAND: 3, FOREST: 4, BUILD: 5, LOT: 6, YARD: 7, FENCE: 8, DOCK: 9 };

export const POND_RX = 3.6, POND_RZ = 2.6;

export function cropStage(c) {
  const d = CROPS[c.id].days;
  if (c.age >= d) return 3;
  const f = c.age / d;
  return f >= 0.6 ? 2 : f >= 0.25 ? 1 : 0;
}

export class World {
  constructor(cfg) {
    this.W = MAP_W;
    this.H = MAP_H;
    this.cfg = cfg;
    const n = this.W * this.H;
    this.ground = new Uint8Array(n);
    this.tilled = new Uint8Array(n);
    this.wet = new Uint8Array(n);
    this.crop = new Array(n).fill(null);
    this.obj = new Array(n).fill(null);
    this.coopBuilt = false;
    this.buildTerrain();
  }

  idx(x, z) { return z * this.W + x; }
  inb(x, z) { return x >= 0 && z >= 0 && x < this.W && z < this.H; }
  isBorder(x, z) { return x < 2 || z < 2 || x >= this.W - 2 || z >= this.H - 2; }
  tileOf(wx, wz) { return [Math.floor(wx), Math.floor(wz)]; }

  // ---------- terrain from layout ----------
  buildTerrain() {
    const { W, H } = this;
    const L = this.cfg.layout;
    const g = this.ground;
    g.fill(G.GRASS);
    for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) if (this.isBorder(x, z)) g[this.idx(x, z)] = G.FOREST;

    // pond (layout.pond is the centre, on a tile corner)
    const px = L.pond.x, pz = L.pond.z;
    this.pond = { cx: px, cz: pz, rx: POND_RX, rz: POND_RZ };
    for (let z = 2; z < H - 2; z++) for (let x = 2; x < W - 2; x++) {
      const e = ((x + 0.5 - px) / POND_RX) ** 2 + ((z + 0.5 - pz) / POND_RZ) ** 2;
      if (e <= 1) g[this.idx(x, z)] = G.WATER;
      else if (e <= 1.6) g[this.idx(x, z)] = G.SAND;
    }

    // a short dock on the north shore, walkable, for fishing
    this.dock = null;
    {
      const dx = Math.floor(px) + 1;
      let top = -1;
      for (let z = 2; z < H - 2; z++) if (g[this.idx(dx, z)] === G.WATER) { top = z; break; }
      if (top > 0 && g[this.idx(dx, top + 1)] === G.WATER && g[this.idx(dx, top + 2)] === G.WATER) {
        g[this.idx(dx, top)] = G.DOCK;
        g[this.idx(dx, top + 1)] = G.DOCK;
        this.dock = { x: dx, z: top, len: 2 };
      }
    }

    const rect = (x0, z0, w, d, code, onlyIf) => {
      for (let z = z0; z < z0 + d; z++) for (let x = x0; x < x0 + w; x++) {
        if (!this.inb(x, z) || this.isBorder(x, z)) continue;
        const i = this.idx(x, z);
        if (onlyIf != null && !onlyIf.includes(g[i])) continue;
        g[i] = code;
      }
    };
    const h = L.house, b = L.bin, wl = L.well, s = L.stall, c = L.coop;
    this.structures = {
      house: { x: h.x, z: h.z, w: 5, d: 4, door: { x: h.x + 2.5, z: h.z + 4.05 }, front: [h.x + 2, h.z + 4] },
      bin:   { x: b.x, z: b.z, w: 1, d: 1, point: { x: b.x + 0.5, z: b.z + 0.5 }, front: [b.x, b.z + 1] },
      well:  { x: wl.x, z: wl.z, w: 1, d: 1, point: { x: wl.x + 0.5, z: wl.z + 0.5 }, front: [wl.x, wl.z + 1] },
      stall: { x: s.x, z: s.z, w: 3, d: 2, point: { x: s.x + 1.5, z: s.z + 2.0 }, front: [s.x + 1, s.z + 2] },
      coop:  { x: c.x, z: c.z, w: 6, d: 7 },
    };
    rect(c.x, c.z, 6, 7, G.LOT);
    rect(h.x, h.z, 5, 4, G.BUILD);
    rect(b.x, b.z, 1, 1, G.BUILD);
    rect(wl.x, wl.z, 1, 1, G.BUILD);
    rect(s.x, s.z, 3, 2, G.BUILD);
    this.lotMask = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) if (g[i] === G.LOT) this.lotMask[i] = 1;

    // paths: house door → stall, door → bin, stall → east road
    const S = this.structures;
    this.carve(S.house.front, S.stall.front);
    this.carve(S.house.front, S.bin.front);
    this.carve([S.house.front[0], S.house.front[1]], [S.house.front[0], S.house.front[1] + 1]);
    for (let x = S.stall.front[0]; x < W; x++) {
      const i = this.idx(x, S.stall.front[1]);
      if (this.inb(x, S.stall.front[1]) && (g[i] === G.GRASS || g[i] === G.FOREST || g[i] === G.SAND)) g[i] = G.PATH;
    }
    this.applyCoop(this.coopBuilt);
  }

  carve(a, b) {
    const g = this.ground;
    const set = (x, z) => {
      if (!this.inb(x, z) || this.isBorder(x, z)) return;
      const i = this.idx(x, z);
      if (g[i] === G.GRASS || g[i] === G.SAND) g[i] = G.PATH;
    };
    const [ax, az] = a, [bx, bz] = b;
    const sx = Math.sign(bx - ax) || 1, sz = Math.sign(bz - az) || 1;
    for (let x = ax; x !== bx + sx; x += sx) set(x, az);
    for (let z = az; z !== bz + sz; z += sz) set(bx, z);
  }

  coopTiles() {
    const c = this.structures.coop;
    const building = [], fence = [], yard = [];
    for (let z = c.z; z < c.z + 2; z++) for (let x = c.x + 1; x < c.x + 5; x++) building.push([x, z]);
    for (let z = c.z + 2; z < c.z + 7; z++) for (let x = c.x; x < c.x + 6; x++) {
      const edge = x === c.x || x === c.x + 5 || z === c.z + 6;
      const gate = z === c.z + 6 && x === c.x + 3;
      if (edge && !gate) fence.push([x, z]);
      else yard.push([x, z]);
    }
    return { building, fence, yard, gate: [c.x + 3, c.z + 6] };
  }

  applyCoop(built) {
    this.coopBuilt = built;
    const n = this.W * this.H;
    for (let i = 0; i < n; i++) if (this.lotMask[i]) this.ground[i] = G.LOT;
    if (!built) return;
    const t = this.coopTiles();
    const put = (list, code) => list.forEach(([x, z]) => {
      if (!this.inb(x, z)) return;
      const i = this.idx(x, z);
      if (this.lotMask[i]) this.ground[i] = code;
    });
    put(t.building, G.BUILD);
    put(t.fence, G.FENCE);
    put(t.yard, G.YARD);
    for (let i = 0; i < n; i++) if (this.lotMask[i]) { this.obj[i] = null; this.crop[i] = null; this.tilled[i] = 0; }
  }

  // ---------- fresh farm ----------
  newFarm(seed, density) {
    const rng = makeRng(seed * 9301 + 49297);
    const { W, H } = this;
    this.tilled.fill(0); this.wet.fill(0);
    this.crop.fill(null); this.obj.fill(null);
    const S = this.structures;
    const door = S.house.front;
    // starter plot
    const plot = [];
    for (let z = door[1] + 2; z < door[1] + 5; z++) for (let x = door[0] - 2; x < door[0] + 2; x++) plot.push([x, z]);
    for (const [x, z] of plot) if (this.isTillable(x, z)) this.tilled[this.idx(x, z)] = 1;

    const near = (x, z) => {
      if (Math.abs(x - door[0]) <= 3 && z >= door[1] - 1 && z <= door[1] + 5) return true;
      for (const k of ['bin', 'well', 'stall']) {
        const s = S[k];
        if (x >= s.x - 1 && x <= s.x + s.w && z >= s.z - 1 && z <= s.z + s.d + 1) return true;
      }
      return false;
    };
    for (let z = 2; z < H - 2; z++) for (let x = 2; x < W - 2; x++) {
      const i = this.idx(x, z);
      if (this.ground[i] !== G.GRASS || this.tilled[i] || near(x, z)) continue;
      const grove = valueNoise(x, z, 6, seed + 11);
      const rocky = valueNoise(x, z, 5, seed + 23);
      const r = rng();
      let k = null;
      if (grove > 0.6 && r < 0.5 * density) k = rng() < 0.3 ? 'pine' : 'tree';
      else if (rocky > 0.62 && r < 0.4 * density) k = rng() < 0.18 ? 'boulder' : 'rock';
      else if (r < 0.2 * density) k = 'weed';
      else if (r < 0.25 * density) k = 'branch';
      else if (r < 0.28 * density) k = 'rock';
      if (k) this.obj[i] = { k, hp: OBJ[k].hp, d: 0 };
    }
  }

  // ---------- queries ----------
  isBlocked(x, z) {
    if (!this.inb(x, z) || this.isBorder(x, z)) return true;
    const i = this.idx(x, z);
    const g = this.ground[i];
    if (g === G.WATER || g === G.FOREST || g === G.BUILD || g === G.FENCE) return true;
    const o = this.obj[i];
    return !!(o && OBJ[o.k].block);
  }

  isTillable(x, z) {
    if (!this.inb(x, z) || this.isBorder(x, z)) return false;
    const i = this.idx(x, z);
    return this.ground[i] === G.GRASS && !this.tilled[i] && !this.obj[i];
  }

  isWater(x, z) { return this.inb(x, z) && this.ground[this.idx(x, z)] === G.WATER; }

  canPlace(x, z) {
    if (!this.inb(x, z) || this.isBorder(x, z)) return false;
    const i = this.idx(x, z);
    const g = this.ground[i];
    return (g === G.GRASS || g === G.SAND || g === G.PATH) && !this.obj[i] && !this.crop[i];
  }

  // Random empty grass tiles, for overnight debris.
  spawnDebris(rng, count) {
    const { W, H } = this;
    const door = this.structures.house.front;
    let placed = 0;
    for (let tries = 0; tries < count * 12 && placed < count; tries++) {
      const x = rng.int(2, W - 3), z = rng.int(2, H - 3);
      const i = this.idx(x, z);
      if (this.ground[i] !== G.GRASS || this.tilled[i] || this.obj[i]) continue;
      if (Math.abs(x - door[0]) <= 2 && Math.abs(z - door[1]) <= 2) continue;
      const r = rng();
      const k = r < 0.55 ? 'weed' : r < 0.8 ? 'branch' : 'rock';
      this.obj[i] = { k, hp: OBJ[k].hp, d: 0 };
      placed++;
    }
    return placed;
  }

  // ---------- save ----------
  serialize() {
    const t = [], c = [], o = [];
    const n = this.W * this.H;
    for (let i = 0; i < n; i++) {
      if (this.tilled[i]) t.push(i * 2 + (this.wet[i] ? 1 : 0));
      const cr = this.crop[i];
      if (cr) c.push([i, CROP_IDS.indexOf(cr.id), Math.round(cr.age * 100) / 100, cr.h ? 1 : 0]);
      const ob = this.obj[i];
      if (ob) o.push([i, OBJ_KINDS.indexOf(ob.k), ob.hp, ob.d | 0]);
    }
    return { t, c, o, coop: this.coopBuilt ? 1 : 0 };
  }

  deserialize(s) {
    const n = this.W * this.H;
    this.tilled.fill(0); this.wet.fill(0); this.crop.fill(null); this.obj.fill(null);
    this.applyCoop(!!s.coop);
    const okGround = (i) => {
      const x = i % this.W, z = Math.floor(i / this.W);
      if (i < 0 || i >= n || this.isBorder(x, z)) return false;
      const g = this.ground[i];
      return g === G.GRASS || g === G.SAND || g === G.PATH;
    };
    for (const v of s.t || []) {
      const i = v >> 1;
      if (okGround(i) && this.ground[i] === G.GRASS) { this.tilled[i] = 1; this.wet[i] = v & 1; }
    }
    for (const [i, ci, age, hv] of s.c || []) {
      const id = CROP_IDS[ci];
      if (id && this.tilled[i]) this.crop[i] = { id, age: +age || 0, h: !!hv };
    }
    for (const [i, ki, hp, d] of s.o || []) {
      const k = OBJ_KINDS[ki];
      if (k && okGround(i) && !this.crop[i]) this.obj[i] = { k, hp: hp || OBJ[k].hp, d: d || 0 };
    }
  }
}

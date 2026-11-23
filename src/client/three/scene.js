// ============================================================
// scene.js — the farm as the renderer draws it, rebuilt from the
// engine: the realm map (src/shared/domain/map.ts) gives the
// terrain; the projected state gives the resource nodes (a node
// being regrown shows as a stump or is gone) and the farm plots
// (tilled soil, watered today, crop and its growth stage).
// ============================================================
import { MAP_WIDTH, MAP_HEIGHT, isTillable as mapTillable, isTileWalkable } from '../../shared/domain/map.ts';
import { CROPS, cropStage as stageOf } from '../../shared/domain/crops.ts';
import { cropAge, dayIndex, isWatered } from '../../shared/domain/farming.ts';

export const G = { GRASS: 0, PATH: 1, WATER: 2, SAND: 3, FOREST: 4, BUILD: 5, DOCK: 9 };

const TILE_GROUND = {
  grass: G.GRASS, path: G.PATH, sand: G.SAND, water: G.WATER, dock: G.DOCK,
  forest: G.FOREST, building: G.BUILD, grove: G.GRASS, rocks: G.GRASS,
};

/** Growth stage for drawing a crop entry ({ id, age }). */
export function cropStage(c) {
  return stageOf(c.id, c.age);
}

export class FarmScene {
  constructor(map) {
    this.W = MAP_WIDTH;
    this.H = MAP_HEIGHT;
    const n = this.W * this.H;
    this.ground = new Uint8Array(n);
    this.tilled = new Uint8Array(n);
    this.wet = new Uint8Array(n);
    this.crop = new Array(n).fill(null);
    this.obj = new Array(n).fill(null);
    this.sig = '';
    this.setMap(map);
  }

  setMap(map) {
    this.map = map;
    for (let y = 0; y < this.H; y++) for (let x = 0; x < this.W; x++) this.ground[this.idx(x, y)] = TILE_GROUND[map.tiles[y][x]] ?? G.GRASS;
    const S = map.structures;
    const point = (s) => ({ x: s.x + s.w / 2, z: s.z + s.d / 2 });
    this.structures = {
      house: { ...S.house, door: { x: S.house.x + 2.5, z: S.house.z + 4.05 } },
      bin: { ...S.bin, point: point(S.bin) },
      well: { ...S.well, point: point(S.well) },
      stall: { ...S.stall, point: { x: S.stall.x + 1.5, z: S.stall.z + 2.0 } },
      bench: { ...S.bench, point: point(S.bench) },
    };
    this.pond = map.pond;
    this.dock = map.dock;
    this.nodeAt = new Map(map.resourceNodes.map((node) => [this.idx(node.x, node.y), node]));
    this.sig = '';
  }

  idx(x, z) { return z * this.W + x; }
  inb(x, z) { return x >= 0 && z >= 0 && x < this.W && z < this.H; }
  isBorder(x, z) { return x < 2 || z < 2 || x >= this.W - 2 || z >= this.H - 2; }
  isBlocked(x, z) { return !isTileWalkable(x, z, this.map.tiles); }
  isWater(x, z) { return this.inb(x, z) && this.ground[this.idx(x, z)] === G.WATER; }
  isTillable(x, z) { return mapTillable(x, z, this.map) && !this.tilled[this.idx(x, z)]; }

  /**
   * Refresh the dynamic layer from the projected state (plus this farmer's predicted
   * plots). Returns true when anything the renderer draws has changed.
   */
  update(resourceNodes, plots, now) {
    const today = dayIndex(now);
    const parts = [];
    this.obj.fill(null);
    for (const node of this.map.resourceNodes) {
      const st = resourceNodes.get(node.id);
      const regrowing = !!st && now < st.nextRespawnTimestamp;
      const k = !regrowing ? node.type : node.type === 'tree' || node.type === 'pine' ? 'stump' : null;
      if (k) this.obj[this.idx(node.x, node.y)] = { k, node };
      if (regrowing) parts.push(node.id[0] + node.x + ',' + node.y);
    }
    this.tilled.fill(0);
    this.wet.fill(0);
    this.crop.fill(null);
    for (const plot of plots.values()) {
      const i = this.idx(plot.x, plot.y);
      if (!this.inb(plot.x, plot.y)) continue;
      this.tilled[i] = plot.tilled ? 1 : 0;
      if (plot.tilled && isWatered(plot, today)) this.wet[i] = 1;
      if (plot.crop && CROPS[plot.crop.cropId]) {
        this.crop[i] = { id: plot.crop.cropId, age: cropAge(plot, now), h: plot.crop.baseAge > 0 };
      }
      parts.push(`${i}:${this.tilled[i]}${this.wet[i]}${this.crop[i] ? this.crop[i].id + cropStage(this.crop[i]) : ''}`);
    }
    const sig = parts.join('|');
    const changed = sig !== this.sig;
    this.sig = sig;
    return changed;
  }
}

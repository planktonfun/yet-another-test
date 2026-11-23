/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sunpatch Acres — the shared farm realm map.
 *
 * Terrain comes from a layout (farmhouse, shipping bin, well, market stall,
 * workbench, pond) that the creator can move in edit mode (gameConfig.layout);
 * every client builds the identical map from it. Trees, rocks, weeds and
 * branches are the template's resource nodes: gathering depletes them and they
 * respawn on a timer. The open field south of the farmhouse is kept clear for
 * farming (see `isTillable`).
 */

export const MAP_WIDTH = 32;
export const MAP_HEIGHT = 32;
export const TILE_SIZE = 32; // In screen pixels (2D renderers)
export const RESOURCE_GATHER_RANGE = 1.5;
/** How close (tiles) a farmer must stand to use the bin, stall, well or workbench. */
export const WORKSTATION_RANGE = 1.75;

export type TileType =
  | 'grass'
  | 'path'
  | 'sand'
  | 'water'
  | 'dock'
  | 'forest'
  | 'building'
  | 'grove' // under a tree or pine node
  | 'rocks'; // under a rock or boulder node

export type ResourceNodeType = 'tree' | 'pine' | 'rock' | 'boulder' | 'branch' | 'weed';

export interface ResourceNode {
  id: string;
  name: string;
  type: ResourceNodeType;
  x: number;
  y: number;
  yieldItemId: string;
  yieldQuantity: number;
  respawnTimeMs: number;
  lastHarvestTimestamp: number;
  icon: string;
  color: string;
}

export type WorkstationType = 'farmhouse' | 'shipping_bin' | 'market_stall' | 'well' | 'workbench';

export interface Workstation {
  id: string;
  name: string;
  type: WorkstationType;
  /** The tile a farmer faces to use it. */
  x: number;
  y: number;
}

export interface LayoutPoint {
  x: number;
  z: number;
}

export interface FarmLayout {
  house: LayoutPoint;
  bin: LayoutPoint;
  well: LayoutPoint;
  stall: LayoutPoint;
  bench: LayoutPoint;
  pond: LayoutPoint;
}

export const DEFAULT_LAYOUT: FarmLayout = {
  house: { x: 4, z: 3 },
  bin: { x: 10, z: 6 },
  well: { x: 11, z: 10 },
  stall: { x: 23, z: 4 },
  bench: { x: 13, z: 5 },
  pond: { x: 7, z: 25 },
};

/** Footprint (tiles) of everything the layout editor can move. */
export const FOOTPRINT: Record<keyof FarmLayout, { w: number; d: number; center?: boolean }> = {
  house: { w: 5, d: 4 },
  bin: { w: 1, d: 1 },
  well: { w: 1, d: 1 },
  stall: { w: 3, d: 2 },
  bench: { w: 1, d: 1 },
  pond: { w: 8, d: 6, center: true },
};

export const POND_RX = 3.6;
export const POND_RZ = 2.6;

export interface Structure {
  x: number;
  z: number;
  w: number;
  d: number;
  /** The walkable tile in front of it. */
  front: [number, number];
}

export interface FarmMap {
  tiles: TileType[][];
  resourceNodes: ResourceNode[];
  workstations: Workstation[];
  layout: FarmLayout;
  structures: Record<'house' | 'bin' | 'well' | 'stall' | 'bench', Structure>;
  pond: { cx: number; cz: number; rx: number; rz: number };
  dock: { x: number; z: number; len: number } | null;
  /** The farm field kept clear of resource nodes. */
  field: { x0: number; z0: number; x1: number; z1: number };
}

const NODE_DEFS: Record<ResourceNodeType, { name: string; yieldItemId: string; yieldQuantity: number; respawnTimeMs: number; icon: string; color: string; blocks: boolean }> = {
  tree: { name: 'Oak Tree', yieldItemId: 'wood', yieldQuantity: 3, respawnTimeMs: 240_000, icon: '🌳', color: '#4f9a3a', blocks: true },
  pine: { name: 'Pine Tree', yieldItemId: 'wood', yieldQuantity: 4, respawnTimeMs: 300_000, icon: '🌲', color: '#2f6b3a', blocks: true },
  rock: { name: 'Rock', yieldItemId: 'stone', yieldQuantity: 2, respawnTimeMs: 180_000, icon: '🪨', color: '#a3aab1', blocks: true },
  boulder: { name: 'Boulder', yieldItemId: 'stone', yieldQuantity: 5, respawnTimeMs: 360_000, icon: '⛰', color: '#7d858c', blocks: true },
  branch: { name: 'Fallen Branch', yieldItemId: 'wood', yieldQuantity: 1, respawnTimeMs: 90_000, icon: '🪵', color: '#8a5a33', blocks: false },
  weed: { name: 'Weeds', yieldItemId: 'fiber', yieldQuantity: 1, respawnTimeMs: 60_000, icon: '🌿', color: '#5d9f3f', blocks: false },
};

export const WORLD_SEED = 7;
export const DEBRIS_DENSITY = 0.55;

// ---------- deterministic noise (identical on every client) ----------
function makeRng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(x: number, z: number, salt = 0) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(salt | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x: number, z: number, cell: number, salt: number) {
  const gx = Math.floor(x / cell), gz = Math.floor(z / cell);
  const fx = x / cell - gx, fz = z / cell - gz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(gx, gz, salt), b = hash2(gx + 1, gz, salt), c = hash2(gx, gz + 1, salt), d = hash2(gx + 1, gz + 1, salt);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

// ---------- layout ----------
export function clampLayoutPos(key: keyof FarmLayout, x: number, z: number): LayoutPoint {
  const f = FOOTPRINT[key];
  if (f.center) {
    const hx = Math.ceil(f.w / 2), hz = Math.ceil(f.d / 2);
    return {
      x: Math.round(Math.min(MAP_WIDTH - 2 - hx, Math.max(2 + hx, x))),
      z: Math.round(Math.min(MAP_HEIGHT - 2 - hz, Math.max(2 + hz, z))),
    };
  }
  return {
    x: Math.round(Math.min(MAP_WIDTH - 2 - f.w, Math.max(2, x))),
    z: Math.round(Math.min(MAP_HEIGHT - 3 - f.d, Math.max(2, z))),
  };
}

/** The creator's layout (Astrocade edit mode writes gameConfig.layout), validated; defaults otherwise. */
export function readLayout(source?: unknown): FarmLayout {
  const raw = (source ?? (globalThis as { gameConfig?: { layout?: unknown } }).gameConfig?.layout) as Partial<Record<keyof FarmLayout, Partial<LayoutPoint>>> | undefined;
  const out = {} as FarmLayout;
  for (const key of Object.keys(DEFAULT_LAYOUT) as (keyof FarmLayout)[]) {
    const p = raw?.[key];
    const d = DEFAULT_LAYOUT[key];
    const x = typeof p?.x === 'number' && Number.isFinite(p.x) ? p.x : d.x;
    const z = typeof p?.z === 'number' && Number.isFinite(p.z) ? p.z : d.z;
    out[key] = clampLayoutPos(key, x, z);
  }
  return out;
}

// ---------- the map ----------
const isBorder = (x: number, y: number) => x < 2 || y < 2 || x >= MAP_WIDTH - 2 || y >= MAP_HEIGHT - 2;
const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < MAP_WIDTH && y < MAP_HEIGHT;

// Build the farm realm map from a layout (the default or the creator's)
export function generateInitialMap(layout: FarmLayout = readLayout()): FarmMap {
  const tiles: TileType[][] = [];
  for (let y = 0; y < MAP_HEIGHT; y++) {
    const row: TileType[] = [];
    for (let x = 0; x < MAP_WIDTH; x++) row.push(isBorder(x, y) ? 'forest' : 'grass');
    tiles.push(row);
  }
  const L = layout;

  // pond (layout.pond is its centre, on a tile corner) with a sandy shore
  const pond = { cx: L.pond.x, cz: L.pond.z, rx: POND_RX, rz: POND_RZ };
  for (let y = 2; y < MAP_HEIGHT - 2; y++) for (let x = 2; x < MAP_WIDTH - 2; x++) {
    const e = ((x + 0.5 - pond.cx) / POND_RX) ** 2 + ((y + 0.5 - pond.cz) / POND_RZ) ** 2;
    if (e <= 1) tiles[y][x] = 'water';
    else if (e <= 1.6) tiles[y][x] = 'sand';
  }
  // a short dock on the north shore
  let dock: FarmMap['dock'] = null;
  {
    const dx = Math.floor(pond.cx) + 1;
    let top = -1;
    for (let y = 2; y < MAP_HEIGHT - 2; y++) if (tiles[y][dx] === 'water') { top = y; break; }
    if (top > 0 && tiles[top + 1]?.[dx] === 'water' && tiles[top + 2]?.[dx] === 'water') {
      tiles[top][dx] = 'dock';
      tiles[top + 1][dx] = 'dock';
      dock = { x: dx, z: top, len: 2 };
    }
  }

  const structures = {
    house: { x: L.house.x, z: L.house.z, w: 5, d: 4, front: [L.house.x + 2, L.house.z + 4] as [number, number] },
    bin: { x: L.bin.x, z: L.bin.z, w: 1, d: 1, front: [L.bin.x, L.bin.z + 1] as [number, number] },
    well: { x: L.well.x, z: L.well.z, w: 1, d: 1, front: [L.well.x, L.well.z + 1] as [number, number] },
    stall: { x: L.stall.x, z: L.stall.z, w: 3, d: 2, front: [L.stall.x + 1, L.stall.z + 2] as [number, number] },
    bench: { x: L.bench.x, z: L.bench.z, w: 1, d: 1, front: [L.bench.x, L.bench.z + 1] as [number, number] },
  };
  const rect = (s: Structure) => {
    for (let y = s.z; y < s.z + s.d; y++) for (let x = s.x; x < s.x + s.w; x++) {
      if (inBounds(x, y) && !isBorder(x, y)) tiles[y][x] = 'building';
    }
  };
  Object.values(structures).forEach(rect);

  // paths: farmhouse door → stall, bin, workbench; the road east out of the farm
  const setPath = (x: number, y: number) => {
    if (!inBounds(x, y) || isBorder(x, y)) return;
    if (tiles[y][x] === 'grass' || tiles[y][x] === 'sand') tiles[y][x] = 'path';
  };
  const carve = (a: [number, number], b: [number, number]) => {
    const sx = Math.sign(b[0] - a[0]) || 1, sy = Math.sign(b[1] - a[1]) || 1;
    for (let x = a[0]; x !== b[0] + sx; x += sx) setPath(x, a[1]);
    for (let y = a[1]; y !== b[1] + sy; y += sy) setPath(b[0], y);
  };
  const S = structures;
  carve(S.house.front, S.stall.front);
  carve(S.house.front, S.bin.front);
  carve(S.house.front, S.bench.front);
  carve(S.house.front, [S.house.front[0], S.house.front[1] + 1]);
  for (let x = S.stall.front[0]; x < MAP_WIDTH; x++) {
    const y = S.stall.front[1];
    if (inBounds(x, y) && ['grass', 'forest', 'sand'].includes(tiles[y][x])) tiles[y][x] = 'path';
  }

  // the farm field (kept clear for crops): south of the farmhouse
  const field = {
    x0: Math.max(2, S.house.x - 2),
    z0: Math.max(2, S.house.z + S.house.d + 2),
    x1: Math.min(MAP_WIDTH - 3, S.house.x + 16),
    z1: Math.min(MAP_HEIGHT - 3, S.house.z + S.house.d + 12),
  };
  const inField = (x: number, y: number) => x >= field.x0 && x <= field.x1 && y >= field.z0 && y <= field.z1;

  // wild debris: groves, rock patches, weeds and branches outside the field
  const rng = makeRng(WORLD_SEED * 9301 + 49297);
  const nearStructure = (x: number, y: number) => {
    for (const s of Object.values(S)) {
      if (x >= s.x - 1 && x <= s.x + s.w && y >= s.z - 1 && y <= s.z + s.d + 1) return true;
    }
    return false;
  };
  const blocking = new Set<number>();
  const resourceNodes: ResourceNode[] = [];
  for (let y = 2; y < MAP_HEIGHT - 2; y++) for (let x = 2; x < MAP_WIDTH - 2; x++) {
    if (tiles[y][x] !== 'grass' || inField(x, y) || nearStructure(x, y)) continue;
    const grove = valueNoise(x, y, 6, WORLD_SEED + 11);
    const rocky = valueNoise(x, y, 5, WORLD_SEED + 23);
    const r = rng();
    const d = DEBRIS_DENSITY;
    let type: ResourceNodeType | null = null;
    if (grove > 0.6 && r < 0.5 * d) type = rng() < 0.3 ? 'pine' : 'tree';
    else if (rocky > 0.62 && r < 0.4 * d) type = rng() < 0.18 ? 'boulder' : 'rock';
    else if (r < 0.2 * d) type = 'weed';
    else if (r < 0.25 * d) type = 'branch';
    else if (r < 0.28 * d) type = 'rock';
    if (!type) continue;
    const def = NODE_DEFS[type];
    if (def.blocks) {
      // never wall a node in: no blocking neighbour on any side
      const touching = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => blocking.has((y + dy) * MAP_WIDTH + x + dx));
      if (touching) type = rng() < 0.5 ? 'weed' : 'branch';
    }
    const final = NODE_DEFS[type];
    if (final.blocks) {
      blocking.add(y * MAP_WIDTH + x);
      tiles[y][x] = type === 'tree' || type === 'pine' ? 'grove' : 'rocks';
    }
    resourceNodes.push({
      id: `${type}_${x}_${y}`,
      name: final.name,
      type,
      x,
      y,
      yieldItemId: final.yieldItemId,
      yieldQuantity: final.yieldQuantity,
      respawnTimeMs: final.respawnTimeMs,
      lastHarvestTimestamp: 0,
      icon: final.icon,
      color: final.color,
    });
  }

  const workstations: Workstation[] = [
    { id: 'farmhouse', name: 'Farmhouse', type: 'farmhouse', x: S.house.front[0], y: S.house.front[1] - 1 },
    { id: 'shipping_bin', name: 'Shipping Bin', type: 'shipping_bin', x: S.bin.x, y: S.bin.z },
    { id: 'market_stall', name: "Juniper's Stall", type: 'market_stall', x: S.stall.front[0], y: S.stall.front[1] - 1 },
    { id: 'well', name: 'Well', type: 'well', x: S.well.x, y: S.well.z },
    { id: 'workbench', name: 'Workbench', type: 'workbench', x: S.bench.x, y: S.bench.z },
  ];

  const map: FarmMap = { tiles, resourceNodes, workstations, layout: L, structures, pond, dock, field };
  // every node must be reachable from a walkable neighbour within gathering range
  map.resourceNodes = resourceNodes.filter((node) => findResourceApproachPosition(node, node.x, node.y, tiles) !== null);
  return map;
}

export function isTileWalkable(x: number, y: number, tiles: TileType[][]): boolean {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || tx >= MAP_WIDTH || ty < 0 || ty >= MAP_HEIGHT) {
    return false;
  }
  const tile = tiles[ty][tx];
  return tile === 'grass' || tile === 'path' || tile === 'sand' || tile === 'dock';
}

/** Open grass with no resource node on it can be tilled into farmland. */
export function isTillable(x: number, y: number, map: Pick<FarmMap, 'tiles' | 'resourceNodes'>): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 2 || y < 2 || x >= MAP_WIDTH - 2 || y >= MAP_HEIGHT - 2) return false;
  if (map.tiles[y][x] !== 'grass') return false;
  return !map.resourceNodes.some((node) => node.x === x && node.y === y);
}

export function findResourceApproachPosition(
  node: ResourceNode,
  fromX: number,
  fromY: number,
  tiles: TileType[][]
): { x: number; y: number } | null {
  const candidates: Array<{ x: number; y: number; distance: number }> = [];
  for (let y = node.y - 1; y <= node.y + 1; y++) {
    for (let x = node.x - 1; x <= node.x + 1; x++) {
      if (x === node.x && y === node.y) continue;
      if (!isTileWalkable(x, y, tiles)) continue;
      if (Math.hypot(node.x - x, node.y - y) > RESOURCE_GATHER_RANGE) continue;
      candidates.push({ x, y, distance: Math.hypot(fromX - x, fromY - y) });
    }
  }

  candidates.sort((a, b) => a.distance - b.distance);
  const closest = candidates[0];
  return closest ? { x: closest.x, y: closest.y } : null;
}

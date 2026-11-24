/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const MAP_WIDTH = 32;
export const MAP_HEIGHT = 24;
export const TILE_SIZE = 32; // In screen pixels
export const RESOURCE_GATHER_RANGE = 1.5;

export type TileType =
  | 'grass'
  | 'dirt'
  | 'cobble'
  | 'stone_wall'
  | 'water'
  | 'wood_plank'
  | 'forge_hearth'
  | 'altar';

export interface ResourceNode {
  id: string;
  name: string;
  type: 'iron_ore' | 'oak_wood' | 'moonstone';
  x: number;
  y: number;
  yieldItemId: string;
  yieldQuantity: number;
  respawnTimeMs: number;
  lastHarvestTimestamp: number;
  icon: string;
  color: string;
}

export interface Workstation {
  id: string;
  name: string;
  type: 'forge' | 'alchemy' | 'workbench';
  x: number;
  y: number;
}

// Generate the retro MMORPG courtyard & dungeon sanctuary map
export function generateInitialMap(): {
  tiles: TileType[][];
  resourceNodes: ResourceNode[];
  workstations: Workstation[];
} {
  const tiles: TileType[][] = [];

  for (let y = 0; y < MAP_HEIGHT; y++) {
    const row: TileType[] = [];
    for (let x = 0; x < MAP_WIDTH; x++) {
      // Outer borders are stone walls
      if (x === 0 || x === MAP_WIDTH - 1 || y === 0 || y === MAP_HEIGHT - 1) {
        row.push('stone_wall');
        continue;
      }

      // Internal dividing castle walls with corridors
      if (y === 8 && (x < 13 || x > 18)) {
        row.push('stone_wall');
        continue;
      }
      if (y === 16 && (x < 10 || (x > 14 && x < 24))) {
        row.push('stone_wall');
        continue;
      }

      // Aether river flowing on the right
      if (x >= 28 && x <= 30 && !(y >= 11 && y <= 13)) {
        row.push('water');
        continue;
      }
      // Wooden bridge over water
      if (x >= 28 && x <= 30 && (y >= 11 && y <= 13)) {
        row.push('wood_plank');
        continue;
      }

      // Grand forge hearth area in the north-west (x: 3..7, y: 3..5)
      if (x >= 3 && x <= 7 && y >= 3 && y <= 5) {
        row.push('wood_plank');
        continue;
      }

      // Cobblestone central plaza
      if (x >= 12 && x <= 19 && y >= 9 && y <= 15) {
        row.push('cobble');
        continue;
      }

      // Moonstone grove in the south-east
      if (x >= 22 && x <= 27 && y >= 18 && y <= 22) {
        row.push('dirt');
        continue;
      }

      // Default lush fantasy grass
      row.push('grass');
    }
    tiles.push(row);
  }

  // Workstations
  const workstations: Workstation[] = [
    { id: 'grand_forge_1', name: 'The Grand Forge', type: 'forge', x: 5, y: 3 },
    { id: 'alchemy_table_1', name: 'Arcane Alchemy Table', type: 'alchemy', x: 6, y: 5 },
  ];

  // Resource nodes scattered across the map
  const resourceNodes: ResourceNode[] = [
    // Iron veins in north-east rocky crag
    {
      id: 'iron_1',
      name: 'Iron Ore Vein',
      type: 'iron_ore',
      x: 21,
      y: 3,
      yieldItemId: 'iron_ore',
      yieldQuantity: 2,
      respawnTimeMs: 6000,
      lastHarvestTimestamp: 0,
      icon: '⛏',
      color: '#78909c',
    },
    {
      id: 'iron_2',
      name: 'Rich Iron Deposit',
      type: 'iron_ore',
      x: 24,
      y: 4,
      yieldItemId: 'iron_ore',
      yieldQuantity: 3,
      respawnTimeMs: 8000,
      lastHarvestTimestamp: 0,
      icon: '⛏',
      color: '#90a4ae',
    },
    // Ancient Oak trees in south-west grove
    {
      id: 'oak_1',
      name: 'Ancient Oak Tree',
      type: 'oak_wood',
      x: 4,
      y: 19,
      yieldItemId: 'oak_wood',
      yieldQuantity: 2,
      respawnTimeMs: 7000,
      lastHarvestTimestamp: 0,
      icon: '🌲',
      color: '#8d6e63',
    },
    {
      id: 'oak_2',
      name: 'Whispering Willow',
      type: 'oak_wood',
      x: 7,
      y: 21,
      yieldItemId: 'oak_wood',
      yieldQuantity: 3,
      respawnTimeMs: 9000,
      lastHarvestTimestamp: 0,
      icon: '🌲',
      color: '#6d4c41',
    },
    // Moonstone springs in mystic cove
    {
      id: 'moonstone_1',
      name: 'Moonstone Spire',
      type: 'moonstone',
      x: 24,
      y: 19,
      yieldItemId: 'moonstone',
      yieldQuantity: 1,
      respawnTimeMs: 10000,
      lastHarvestTimestamp: 0,
      icon: '💎',
      color: '#29b6f6',
    },
    {
      id: 'moonstone_2',
      name: 'Aether Spring Geode',
      type: 'moonstone',
      x: 26,
      y: 21,
      yieldItemId: 'moonstone',
      yieldQuantity: 2,
      respawnTimeMs: 12000,
      lastHarvestTimestamp: 0,
      icon: '💎',
      color: '#4fc3f7',
    },
  ];

  return { tiles, resourceNodes, workstations };
}

export function isTileWalkable(x: number, y: number, tiles: TileType[][]): boolean {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || tx >= MAP_WIDTH || ty < 0 || ty >= MAP_HEIGHT) {
    return false;
  }
  const tile = tiles[ty][tx];
  if (tile === 'stone_wall' || tile === 'water') {
    return false;
  }
  return true;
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

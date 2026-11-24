/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Component Type Bitmasks for lightning-fast ECS queries and binary serialization
export const COMPONENT_MASK = {
  POSITION: 1 << 0,       // 1
  HEALTH: 1 << 1,         // 2
  MANA: 1 << 2,           // 4
  SPELLBOOK: 1 << 3,      // 8
  INVENTORY: 1 << 4,      // 16
  CRAFTING: 1 << 5,       // 32
  APPEARANCE: 1 << 6,     // 64
  COMBAT: 1 << 7,         // 128
} as const;

export type Direction = 'down' | 'left' | 'right' | 'up';

export interface PositionComponent {
  x: number; // tile or world float
  y: number;
  targetX: number;
  targetY: number;
  speed: number;
  moving: boolean;
  dir: Direction;
}

export interface HealthComponent {
  current: number;
  max: number;
}

export interface ManaComponent {
  current: number;
  max: number;
  regenRatePerSec: number;
  lastRegenTimestamp: number;
}

export interface ActiveCast {
  spellId: string;
  targetX: number;
  targetY: number;
  startedAt: number;
  castDurationMs: number;
  cooldownMs: number;
}

export interface SpellbookComponent {
  knownSpells: string[];
  lastCastTimestamps: Record<string, number>;
  lastGlobalCastTimestamp?: number;
  activeCast: ActiveCast | null;
}

export interface InventorySlot {
  itemId: string;
  quantity: number;
}

export interface InventoryComponent {
  slots: InventorySlot[];
  maxSlots: number;
}

export interface CraftJob {
  recipeId: string;
  batchSize: number;
  startedAt: number;
  durationPerUnitMs: number;
  completedUnits: number;
}

export interface CraftingComponent {
  activeJob: CraftJob | null;
}

export interface AppearanceComponent {
  name: string;
  /** The game's player class / role (e.g. 'mage'); the network picks one from `config.player.classes`. */
  classType: string;
  skinTone: number; // 0-3
  hairStyle: number; // 0-3
  hairColor: number; // 0-4
  outfitColor: number; // 0-4
}

export interface CombatComponent {
  isEnemy: boolean;
  /** Game-defined kind of enemy (e.g. 'goblin'). */
  enemyType?: string;
  aggroTargetId?: number | null;
  lastAttackTimestamp: number;
  spawnX?: number;
  spawnY?: number;
}

/** Gathering in progress at a resource node, projected from its committed `gather_committed` event. */
export interface ActiveGather {
  nodeId: string;
  /** The game's resource node type (e.g. 'tree', 'iron_ore'). */
  nodeType: string;
  targetX: number;
  targetY: number;
  startedAt: number;
  durationMs: number;
  yieldItemId: string;
  yieldQuantity: number;
}

/**
 * A timed action in progress (a farming swing, a tool use…), projected from its committed event so
 * every client animates it. It ends by itself at `startedAt + durationMs`.
 */
export interface ActiveAction {
  /** The game's action kind (e.g. 'till'). */
  kind: string;
  targetX: number;
  targetY: number;
  startedAt: number;
  durationMs: number;
  itemId?: string;
}

export interface Entity {
  id: number;
  mask: number;
  position?: PositionComponent;
  health?: HealthComponent;
  mana?: ManaComponent;
  spellbook?: SpellbookComponent;
  inventory?: InventoryComponent;
  crafting?: CraftingComponent;
  appearance?: AppearanceComponent;
  combat?: CombatComponent;
  activeGather?: ActiveGather | null;
  activeAction?: ActiveAction | null;
}

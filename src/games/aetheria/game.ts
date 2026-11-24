/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Aetheria, the example game, on the engine: its config, the castle courtyard map, the mage
 * every player starts as plus the realm's NPCs, and its rules — the engine's built-in
 * movement (walking interrupts casting), gathering, crafting and trading, plus Aetheria's own
 * potions, spells and combat.
 */

import { defineGame } from '../../shared/game/defineGame.ts';
import { movement } from '../../shared/rules/movement.ts';
import { gathering } from '../../shared/rules/gathering.ts';
import { crafting } from '../../shared/rules/crafting.ts';
import { trading } from '../../shared/rules/trading.ts';
import { COMPONENT_MASK, type Entity } from '../../shared/ecs/types.ts';
import { GAME_CONFIG } from './game.config.ts';
import { generateInitialMap, isTileWalkable, RESOURCE_GATHER_RANGE, findResourceApproachPosition } from './domain/map.ts';
import { RECIPES } from './domain/recipes.ts';
import { potions } from './rules/potions.ts';
import { spells, interruptCastOnMove, cancelCastOnPath } from './rules/spells.ts';
import { combat } from './rules/combat.ts';

export type AetheriaMap = ReturnType<typeof generateInitialMap>;

function initialEntities(): Entity[] {
  const { player: cfg } = GAME_CONFIG;
  // The local player: every player who joins is a copy of this mage (see registerPlayer).
  const player: Entity = {
    id: 1,
    mask:
      COMPONENT_MASK.POSITION |
      COMPONENT_MASK.HEALTH |
      COMPONENT_MASK.MANA |
      COMPONENT_MASK.SPELLBOOK |
      COMPONENT_MASK.INVENTORY |
      COMPONENT_MASK.CRAFTING |
      COMPONENT_MASK.APPEARANCE,
    position: { x: cfg.startX, y: cfg.startY, targetX: cfg.startX, targetY: cfg.startY, speed: cfg.speed, moving: false, dir: 'down' },
    health: { current: cfg.maxHp, max: cfg.maxHp },
    mana: { current: cfg.maxMp, max: cfg.maxMp, regenRatePerSec: cfg.manaRegenPerSec, lastRegenTimestamp: Date.now() },
    spellbook: {
      knownSpells: ['fireball', 'frostnova', 'blink', 'restoration', 'meteor'],
      lastCastTimestamps: {},
      activeCast: null,
    },
    inventory: {
      maxSlots: cfg.inventorySlots,
      slots: [
        { itemId: 'iron_ore', quantity: 6 },
        { itemId: 'oak_wood', quantity: 4 },
        { itemId: 'moonstone', quantity: 3 },
        { itemId: 'health_elixir', quantity: 2 },
      ],
    },
    crafting: { activeJob: null },
    appearance: { name: 'AetherMage', classType: 'mage', skinTone: 1, hairStyle: 1, hairColor: 2, outfitColor: 3 },
  };

  // Simulated traveling peer player in the MMORPG sandbox
  const traveler: Entity = {
    id: 2,
    mask: COMPONENT_MASK.POSITION | COMPONENT_MASK.HEALTH | COMPONENT_MASK.APPEARANCE | COMPONENT_MASK.INVENTORY,
    position: { x: 17, y: 12, targetX: 17, targetY: 12, speed: 3.5, moving: false, dir: 'left' },
    health: { current: 100, max: 100 },
    appearance: { name: 'Knight Roland', classType: 'knight', skinTone: 2, hairStyle: 0, hairColor: 1, outfitColor: 1 },
    inventory: {
      maxSlots: 16,
      slots: [
        { itemId: 'steel_sword', quantity: 1 },
        { itemId: 'iron_ingot', quantity: 5 },
      ],
    },
  };

  // Practice Training Dummy in the arena
  const dummy: Entity = {
    id: 10,
    mask: COMPONENT_MASK.POSITION | COMPONENT_MASK.HEALTH | COMPONENT_MASK.COMBAT,
    position: { x: 19, y: 10, targetX: 19, targetY: 10, speed: 0, moving: false, dir: 'down' },
    health: { current: 300, max: 300 },
    combat: { isEnemy: true, enemyType: 'dummy', lastAttackTimestamp: 0, spawnX: 19, spawnY: 10 },
  };

  // Forest Goblin Scout in the east
  const goblin: Entity = {
    id: 11,
    mask: COMPONENT_MASK.POSITION | COMPONENT_MASK.HEALTH | COMPONENT_MASK.COMBAT,
    position: { x: 23, y: 8, targetX: 23, targetY: 8, speed: 2.2, moving: false, dir: 'down' },
    health: { current: 80, max: 80 },
    combat: { isEnemy: true, enemyType: 'goblin', lastAttackTimestamp: 0, spawnX: 23, spawnY: 8 },
  };

  return [player, traveler, dummy, goblin];
}

/** A wandering traveler for single-tab testing (PredictionEngine.spawnSimulatedPeer). */
function createBot(id: number, name: string): Entity {
  const classes = ['knight', 'ranger', 'artisan', 'mage'];
  const startX = 14 + (Math.random() * 4 - 2);
  const startY = 11 + (Math.random() * 4 - 2);
  return {
    id,
    mask: COMPONENT_MASK.POSITION | COMPONENT_MASK.HEALTH | COMPONENT_MASK.APPEARANCE,
    position: { x: startX, y: startY, targetX: startX, targetY: startY, speed: 2.8, moving: false, dir: 'down' },
    health: { current: 100, max: 100 },
    appearance: { name, classType: classes[id % classes.length], skinTone: 2, hairStyle: 2, hairColor: 3, outfitColor: 2 },
  };
}

export const AETHERIA = defineGame<unknown, AetheriaMap>({
  config: GAME_CONFIG,
  map: {
    create: () => generateInitialMap(),
    isWalkable: (map, x, y) => isTileWalkable(x, y, map.tiles),
  },
  initialEntities,
  modules: [
    movement({ beforeCommit: interruptCastOnMove, onPathStart: cancelCastOnPath }),
    gathering({
      range: RESOURCE_GATHER_RANGE,
      // node types are named after their yield (iron_ore, oak_wood, moonstone)
      nodeTypeOf: (evt) => (evt.itemId === 'iron_ore' ? 'iron_ore' : evt.itemId === 'oak_wood' ? 'oak_wood' : 'moonstone'),
    }),
    crafting({ recipes: RECIPES }),
    trading(),
    potions(),
    spells(),
    combat(),
  ],
  createBot,
  // the realm check: a new player gathers at the nearest resource node, and everyone else must see it
  realmCheck: {
    expectEvent: 'gather_committed',
    command(me, map) {
      const m = map as AetheriaMap;
      if (!me.position) return null;
      const node = m.resourceNodes.find((n) => Math.hypot(n.x - me.position!.x, n.y - me.position!.y) <= RESOURCE_GATHER_RANGE);
      if (node) return { type: 'gather', nodeId: node.id };
      // otherwise walk next to the closest node first
      const closest = [...m.resourceNodes].sort(
        (a, b) => Math.hypot(a.x - me.position!.x, a.y - me.position!.y) - Math.hypot(b.x - me.position!.x, b.y - me.position!.y)
      )[0];
      const spot = closest && findResourceApproachPosition(closest, me.position.x, me.position.y, m.tiles);
      return spot ? { type: 'move', targetX: spot.x, targetY: spot.y } : null;
    },
  },
});

export default AETHERIA;

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sunpatch Acres on the engine: the config, the farm map, the farmer every player starts as,
 * the farm's world state, and its rules — the engine's built-in movement, gathering, crafting
 * and trading, plus the farm's own farming, market and food modules.
 */

import { defineGame } from '../../shared/game/defineGame.ts';
import { movement } from '../../shared/rules/movement.ts';
import { gathering } from '../../shared/rules/gathering.ts';
import { crafting } from '../../shared/rules/crafting.ts';
import { trading } from '../../shared/rules/trading.ts';
import { COMPONENT_MASK, type Entity } from '../../shared/ecs/types.ts';
import { GAME_CONFIG } from '../../config/game.config.ts';
import { generateInitialMap, isTileWalkable, isTillable, RESOURCE_GATHER_RANGE, type FarmMap } from '../../shared/domain/map.ts';
import { RECIPES } from '../../shared/domain/recipes.ts';
import { farming, standingTile, type FarmWorld } from './rules/farming.ts';
import { market } from './rules/market.ts';
import { food } from './rules/food.ts';

/** Every farmer who joins the realm is a copy of this template (see registerPlayer). */
function farmer(): Entity {
  const { player } = GAME_CONFIG;
  return {
    id: 1,
    mask: COMPONENT_MASK.POSITION | COMPONENT_MASK.MANA | COMPONENT_MASK.INVENTORY | COMPONENT_MASK.CRAFTING | COMPONENT_MASK.APPEARANCE,
    position: { x: player.startX, y: player.startY, targetX: player.startX, targetY: player.startY, speed: player.speed, moving: false, dir: 'down' },
    // energy for farm work
    mana: { current: player.maxMp, max: player.maxMp, regenRatePerSec: player.manaRegenPerSec, lastRegenTimestamp: Date.now() },
    inventory: { maxSlots: player.inventorySlots, slots: player.startingInventory.map((slot) => ({ ...slot })) },
    crafting: { activeJob: null },
    appearance: { name: 'Farmer', classType: 'farmer', skinTone: 1, hairStyle: 1, hairColor: 2, outfitColor: 3 },
  };
}

export const SUNPATCH = defineGame<FarmWorld, FarmMap>({
  config: GAME_CONFIG,
  map: {
    create: () => generateInitialMap(),
    isWalkable: (map, x, y) => isTileWalkable(x, y, map.tiles),
  },
  initialEntities: () => [farmer()],
  world: { init: () => ({ plots: new Map() }) },
  modules: [
    movement(),
    gathering({ range: RESOURCE_GATHER_RANGE }),
    crafting({ recipes: RECIPES }),
    trading(),
    food(),
    farming(),
    market(),
  ],
  // the realm check: a new farmer tills a tile next to them, and everyone else must see it
  realmCheck: {
    expectEvent: 'till_committed',
    command(me, map) {
      const at = standingTile(me);
      if (!at) return null;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = Math.round(at.x) + dx;
          const y = Math.round(at.y) + dy;
          if (Math.hypot(x - at.x, y - at.y) <= RESOURCE_GATHER_RANGE && isTillable(x, y, map as FarmMap)) {
            return { type: 'till', targetX: x, targetY: y };
          }
        }
      }
      return null;
    },
  },
});

export default SUNPATCH;

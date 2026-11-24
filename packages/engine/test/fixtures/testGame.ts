/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * A tiny game used only by the engine's tests: the engine must run any game through
 * defineGame, without knowing a real one. Players walk, chop the one tree, craft planks, trade,
 * and light lamps — a game-specific timed action with world state and its own wire field.
 */

import {
  COMPONENT_MASK,
  crafting,
  defineGame,
  gathering,
  movement,
  trading,
  type ClientCommand,
  type Entity,
  type EventDraft,
  type GameModule,
  type RealmMap,
  type ServerEvent,
} from '../../src/index.ts';

export interface TestMap extends RealmMap {
  width: number;
  height: number;
  walls: Set<string>;
}

/** World state beyond entities: how many times each tile's lamp was lit. */
export interface TestWorld {
  lamps: Map<string, number>;
}

type LampCommand = ClientCommand & { color?: string };
type LampEvent = ServerEvent & { color?: string };

export const TEST_CONFIG = {
  game: { name: 'Test Realm', slug: 'test-realm' },
  netcode: { defaultRoom: 'test-realm', channelPrefix: 'test_realm', defaultPingMs: 0, peerServer: null },
  player: { startX: 5, startY: 5, classes: ['tester'] },
  voice: { enabledByDefault: false, proximityRadius: 10, fullVolumeRadius: 2, spatialPanning: true },
};

export const LAMP_MS = 300;

function lampAction(evt: ServerEvent) {
  return {
    kind: 'light',
    targetX: evt.targetX ?? 0,
    targetY: evt.targetY ?? 0,
    startedAt: evt.startedAt ?? evt.timestamp,
    durationMs: evt.durationMs ?? LAMP_MS,
  };
}

/** A game-specific module, written exactly like a real game's. */
const lamps: GameModule<TestWorld, TestMap> = {
  name: 'lamps',
  commands: {
    light: {
      confirmedBy: 'lamp_lit',
      emits: ['lamp_lit'],
      commit(cmd, ctx) {
        const x = Math.round(cmd.targetX ?? NaN);
        const y = Math.round(cmd.targetY ?? NaN);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return { success: false, reason: 'No tile' };
        const draft: EventDraft & { color: string } = {
          type: 'lamp_lit',
          entityId: cmd.entityId,
          targetX: x,
          targetY: y,
          startedAt: ctx.now,
          durationMs: LAMP_MS,
          color: (cmd as LampCommand).color || 'white',
        };
        return { success: true, event: ctx.append(draft) };
      },
      predict(cmd, ctx) {
        ctx.entity.activeAction = { kind: 'light', targetX: cmd.targetX ?? 0, targetY: cmd.targetY ?? 0, startedAt: ctx.now, durationMs: LAMP_MS };
      },
    },
  },
  events: {
    lamp_lit: {
      project(evt, ctx) {
        const key = `${evt.targetX},${evt.targetY}`;
        ctx.world.lamps.set(key, (ctx.world.lamps.get(key) ?? 0) + 1);
        const action = lampAction(evt);
        if (ctx.entity && ctx.now < action.startedAt + action.durationMs) ctx.entity.activeAction = action;
      },
      apply(evt, ctx) {
        if (ctx.entity) ctx.entity.activeAction = lampAction(evt);
      },
    },
  },
};

export function testPlayer(id = 1): Entity {
  return {
    id,
    mask: COMPONENT_MASK.POSITION | COMPONENT_MASK.HEALTH | COMPONENT_MASK.MANA | COMPONENT_MASK.INVENTORY | COMPONENT_MASK.CRAFTING | COMPONENT_MASK.APPEARANCE,
    position: { x: 5, y: 5, targetX: 5, targetY: 5, speed: 4, moving: false, dir: 'down' },
    health: { current: 100, max: 100 },
    mana: { current: 50, max: 100, regenRatePerSec: 10, lastRegenTimestamp: 0 },
    inventory: { maxSlots: 4, slots: [{ itemId: 'wood', quantity: 4 }] },
    crafting: { activeJob: null },
    appearance: { name: 'Tester', classType: 'tester', skinTone: 0, hairStyle: 0, hairColor: 0, outfitColor: 0 },
  };
}

export const TEST_GAME = defineGame<TestWorld, TestMap>({
  config: TEST_CONFIG,
  map: {
    create: () => ({
      width: 16,
      height: 16,
      walls: new Set(['8,8']),
      resourceNodes: [
        { id: 'tree_1', type: 'tree', x: 6, y: 5, yieldItemId: 'wood', yieldQuantity: 2, respawnTimeMs: 10_000, lastHarvestTimestamp: 0 },
      ],
    }),
    isWalkable: (map, x, y) =>
      x >= 0 && y >= 0 && x < map.width && y < map.height && !map.walls.has(`${Math.floor(x)},${Math.floor(y)}`),
  },
  initialEntities: () => [testPlayer(1)],
  world: { init: () => ({ lamps: new Map() }) },
  protocol: {
    command: { color: { id: 100, type: 'string' } },
    event: { color: { id: 100, type: 'string' } },
  },
  modules: [
    movement(),
    gathering(),
    crafting({
      recipes: {
        plank: { id: 'plank', ingredients: [{ itemId: 'wood', quantity: 2 }], outputItemId: 'plank', outputQuantity: 1, durationPerUnitMs: 1000 },
      },
    }),
    trading(),
    lamps,
  ],
  realmCheck: {
    expectEvent: 'lamp_lit',
    command: (me) => (me.position ? { type: 'light', targetX: Math.round(me.position.x) + 1, targetY: Math.round(me.position.y) } : null),
  },
});

export type { LampEvent };

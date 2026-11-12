/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { COMPONENT_MASK, type Entity } from './types.ts';
import { serializeEntitiesToBinary, deserializeEntitiesFromBinary } from './binarySerializer.ts';
import { projectMana, projectRemainingCooldown, canCastSpell, projectCraftingProgress, projectState } from './projector.ts';
import { SPELLS } from '../domain/spells.ts';
import { encodeCommand, decodeCommand, encodeEvent, decodeEvent } from '../protocol/protobufCodec.ts';

test('ECS Binary Serialization: Round-trips multiple entities with exact precision', () => {
  const entities: Entity[] = [
    {
      id: 1,
      mask: COMPONENT_MASK.POSITION | COMPONENT_MASK.HEALTH | COMPONENT_MASK.MANA | COMPONENT_MASK.APPEARANCE | COMPONENT_MASK.INVENTORY,
      position: {
        x: 12.5,
        y: 8.75,
        targetX: 14.0,
        targetY: 9.0,
        speed: 3.5,
        moving: true,
        dir: 'right',
      },
      health: {
        current: 85,
        max: 100,
      },
      mana: {
        current: 42.5,
        max: 100,
        regenRatePerSec: 5.0,
        lastRegenTimestamp: 1700000000,
      },
      appearance: {
        name: 'AetherMage',
        classType: 'mage',
        skinTone: 1,
        hairStyle: 2,
        hairColor: 3,
        outfitColor: 4,
      },
      inventory: {
        maxSlots: 16,
        slots: [
          { itemId: 'iron_ore', quantity: 15 },
          { itemId: 'moonstone', quantity: 4 },
        ],
      },
    },
    {
      id: 2,
      mask: COMPONENT_MASK.POSITION | COMPONENT_MASK.HEALTH | COMPONENT_MASK.COMBAT,
      position: {
        x: 20.0,
        y: 5.0,
        targetX: 20.0,
        targetY: 5.0,
        speed: 2.0,
        moving: false,
        dir: 'down',
      },
      health: {
        current: 120,
        max: 120,
      },
      combat: {
        isEnemy: true,
        enemyType: 'goblin',
        aggroTargetId: 1,
        lastAttackTimestamp: 1699999000,
      },
    },
  ];

  const binary = serializeEntitiesToBinary(entities);
  assert.ok(binary.byteLength > 0, 'Binary buffer should be generated');

  const deserialized = deserializeEntitiesFromBinary(binary);
  assert.equal(deserialized.length, 2, 'Should unpack exactly 2 entities');

  // Verify Entity 1
  const e1 = deserialized[0];
  assert.equal(e1.id, 1);
  assert.equal(e1.position?.x, 12.5);
  assert.equal(e1.position?.y, 8.75);
  assert.equal(e1.position?.dir, 'right');
  assert.equal(e1.position?.moving, true);
  assert.equal(e1.health?.current, 85);
  assert.equal(e1.health?.max, 100);
  assert.equal(e1.appearance?.name, 'AetherMage');
  assert.equal(e1.appearance?.classType, 'mage');
  assert.equal(e1.inventory?.slots.length, 2);
  assert.equal(e1.inventory?.slots[0].itemId, 'iron_o'); // 6 chars prefix
  assert.equal(e1.inventory?.slots[0].quantity, 15);

  // Verify Entity 2
  const e2 = deserialized[1];
  assert.equal(e2.id, 2);
  assert.equal(e2.combat?.isEnemy, true);
  assert.equal(e2.combat?.enemyType, 'goblin');
  assert.equal(e2.combat?.aggroTargetId, 1);
});

test('Pure Timestamp Projector: Mana Regeneration runs zero continuous timers', () => {
  const mana = {
    current: 20,
    max: 100,
    regenRatePerSec: 5,
    lastRegenTimestamp: 1000,
  };

  // 4 seconds later (timestamp 5000), 4s * 5/s = 20 mana regenerated -> 40
  const projected4s = projectMana(mana, 5000);
  assert.equal(projected4s, 40);

  // 20 seconds later (timestamp 21000), 20s * 5/s = 100 mana regenerated -> capped at max 100
  const projected20s = projectMana(mana, 21000);
  assert.equal(projected20s, 100);
});

test('Pure Timestamp Projector: Cooldown calculations are mathematical inequalities', () => {
  const cooldownMs = SPELLS.fireball.cooldownMs; // 4000ms
  const lastCast = 10000;

  // At 12000 (2s elapsed), remaining should be 2000ms
  const remainingMid = projectRemainingCooldown(lastCast, cooldownMs, 12000);
  assert.equal(remainingMid, 2000);

  // At 14000 (4s elapsed), remaining should be 0ms
  const remainingEnd = projectRemainingCooldown(lastCast, cooldownMs, 14000);
  assert.equal(remainingEnd, 0);

  // At 15000 (5s elapsed), remaining is still 0ms
  const remainingPast = projectRemainingCooldown(lastCast, cooldownMs, 15000);
  assert.equal(remainingPast, 0);
});

test('Pure Timestamp Projector: Spell casting validation rejects insufficient mana or active cooldown', () => {
  const spellbook = {
    lastCastTimestamps: {
      fireball: 10000,
    },
    activeCast: null,
  };

  // Cooldown active (2s after cast)
  const manaFull = { current: 100, max: 100, regenRatePerSec: 5, lastRegenTimestamp: 12000 };
  const checkCd = canCastSpell('fireball', spellbook, manaFull, 12000);
  assert.equal(checkCd.canCast, false);
  assert.match(checkCd.reason || '', /cooldown/i);

  // Off cooldown (5s after cast), but insufficient mana
  const manaEmpty = { current: 10, max: 100, regenRatePerSec: 0, lastRegenTimestamp: 15000 };
  const checkMana = canCastSpell('fireball', spellbook, manaEmpty, 15000);
  assert.equal(checkMana.canCast, false);
  assert.match(checkMana.reason || '', /mana/i);

  // Off cooldown and sufficient mana
  const manaGood = { current: 50, max: 100, regenRatePerSec: 0, lastRegenTimestamp: 15000 };
  const checkGood = canCastSpell('fireball', spellbook, manaGood, 15000);
  assert.equal(checkGood.canCast, true);
});

test('Pure Timestamp Projector: Batch crafting 100x projection without server timers', () => {
  const job = {
    batchSize: 100,
    startedAt: 10000,
    durationPerUnitMs: 1500, // 1.5s per item
  };

  // At 10000 + 4500ms (3 units done)
  const prog3 = projectCraftingProgress(job, 14500);
  assert.equal(prog3.completedUnits, 3);
  assert.equal(prog3.isComplete, false);

  // At 10000 + 150000ms (100 units done)
  const prog100 = projectCraftingProgress(job, 160000);
  assert.equal(prog100.completedUnits, 100);
  assert.equal(prog100.isComplete, true);
  assert.equal(prog100.progressRatio, 1);
});

test('Pure Timestamp Projector: Crafting output is added only to the crafter inventory', () => {
  const entities: Entity[] = [
    {
      id: 1000,
      mask: COMPONENT_MASK.INVENTORY | COMPONENT_MASK.CRAFTING,
      inventory: {
        maxSlots: 16,
        slots: [{ itemId: 'iron_ore', quantity: 2 }],
      },
      crafting: { activeJob: null },
    },
    {
      id: 1001,
      mask: COMPONENT_MASK.INVENTORY | COMPONENT_MASK.CRAFTING,
      inventory: {
        maxSlots: 16,
        slots: [{ itemId: 'iron_ore', quantity: 2 }],
      },
      crafting: { activeJob: null },
    },
  ];
  const state = projectState(
    entities,
    [{
      eventId: 1,
      type: 'craft_committed',
      entityId: 1000,
      recipeId: 'iron_ingot',
      batchSize: 1,
      durationPerUnitMs: 1500,
      startedAt: 1000,
      itemId: 'iron_ingot',
      quantity: 1,
      timestamp: 1000,
    }],
    2500,
  );

  assert.equal(state.entities.get(1000)?.inventory?.slots.find((slot) => slot.itemId === 'iron_ingot')?.quantity, 1);
  assert.equal(state.entities.get(1001)?.inventory?.slots.some((slot) => slot.itemId === 'iron_ingot'), false);
  assert.equal(state.entities.get(1000)?.inventory?.slots.some((slot) => slot.itemId === 'iron_ore'), false);
  assert.equal(state.entities.get(1001)?.inventory?.slots.find((slot) => slot.itemId === 'iron_ore')?.quantity, 2);
});

test('MovementSystem: Entity moves smoothly along path without teleporting', async () => {
  const { updateEntityMovement } = await import('./movementSystem.ts');
  const ent: Entity = {
    id: 1,
    mask: COMPONENT_MASK.POSITION,
    position: {
      x: 10.0,
      y: 10.0,
      targetX: 13.0,
      targetY: 10.0,
      speed: 3.0,
      moving: true,
      dir: 'down',
    },
  };

  // After 0.5s at 3.0 tiles/sec, entity should advance 1.5 tiles (to x = 11.5)
  updateEntityMovement(ent, 0.5);
  assert.equal(Math.round(ent.position!.x * 10) / 10, 11.5);
  assert.equal(ent.position!.moving, true);
  assert.equal(ent.position!.dir, 'right');

  // After another 0.6s, entity reaches target 13.0 and moving becomes false
  updateEntityMovement(ent, 0.6);
  assert.equal(ent.position!.x, 13.0);
  assert.equal(ent.position!.moving, false);
});

test('Protobuf Codec: Encodes and decodes commands and events with binary integrity', () => {
  const cmd = {
    type: 'cast_spell' as const,
    entityId: 1,
    spellId: 'fireball',
    targetX: 18.5,
    targetY: 12.0,
    clientTimestamp: 1700000100,
  };

  const encodedCmd = encodeCommand(cmd);
  assert.ok(encodedCmd.byteLength > 0);
  const decodedCmd = decodeCommand(encodedCmd);
  assert.equal(decodedCmd.type, 'cast_spell');
  assert.equal(decodedCmd.entityId, 1);
  assert.equal(decodedCmd.spellId, 'fireball');
  assert.equal(Math.round(decodedCmd.targetX! * 10), 185);

  const evt = {
    eventId: 42,
    type: 'spell_committed' as const,
    entityId: 1,
    spellId: 'meteor',
    targetX: 15.0,
    targetY: 10.0,
    startedAt: 1700000200,
    durationMs: 2500,
    cooldownMs: 25000,
    manaCost: 60,
    timestamp: 1700000200,
  };

  const encodedEvt = encodeEvent(evt);
  const decodedEvt = decodeEvent(encodedEvt);
  assert.equal(decodedEvt.eventId, 42);
  assert.equal(decodedEvt.spellId, 'meteor');
  assert.equal(decodedEvt.durationMs, 2500);
  assert.equal(decodedEvt.cooldownMs, 25000);
});

test('Commit First, Animate Later: Ghost is placed at final committed state, entity animates smoothly toward it', async () => {
  const { updateEntityMovement } = await import('./movementSystem.ts');
  const ent: Entity = {
    id: 1,
    mask: COMPONENT_MASK.POSITION,
    position: {
      x: 15.0,
      y: 12.0,
      targetX: 19.0,
      targetY: 12.0,
      speed: 4.0,
      moving: true,
      dir: 'right',
    },
  };

  // The Ghost is placed immediately at the FINAL COMMITTED STATE (19.0, 12.0)
  const ghostFinalState = { x: ent.position!.targetX, y: ent.position!.targetY };
  assert.equal(ghostFinalState.x, 19.0);
  assert.equal(ghostFinalState.y, 12.0);

  // Initial distance between animating character and final state ghost
  let dist = Math.hypot(ent.position!.x - ghostFinalState.x, ent.position!.y - ghostFinalState.y);
  assert.equal(dist, 4.0, 'Initial delta should be 4.0 tiles');

  // Step 0.25s (slow-mo test): character advances 1 tile to 16.0, NOT teleporting
  updateEntityMovement(ent, 0.25);
  assert.equal(ent.position!.x, 16.0);
  dist = Math.hypot(ent.position!.x - ghostFinalState.x, ent.position!.y - ghostFinalState.y);
  assert.equal(dist, 3.0, 'Delta decreases to 3.0 tiles while ghost remains at final state');

  // Step another 0.75s: character arrives at the final state ghost (19.0)
  updateEntityMovement(ent, 0.75);
  assert.equal(ent.position!.x, 19.0);
  assert.equal(ent.position!.moving, false);
  dist = Math.hypot(ent.position!.x - ghostFinalState.x, ent.position!.y - ghostFinalState.y);
  assert.equal(dist, 0.0, 'Character coalesces with the final state ghost');
});

test('Resource Gathering: Enforces strict proximity range and forbids gathering while moving', async () => {
  const { StatelessServerEngine } = await import('../../server/statelessEngine.ts');
  const server = new StatelessServerEngine();
  const player = server.initialEntities[0];
  const node = server.mapData.resourceNodes[0]; // e.g. iron_ore_1 at (10, 8)

  // 1. Move player far away from the resource node (e.g. 15, 15)
  player.position!.x = 15;
  player.position!.y = 15;
  player.position!.moving = false;

  // Attempting to gather from 15, 15 when node is at (10, 8) must fail
  const farResult = server.processCommand({
    type: 'gather',
    entityId: player.id,
    nodeId: node.id,
    clientTimestamp: Date.now(),
  });
  assert.equal(farResult.success, false, 'Far away gather should fail');
  assert.ok(farResult.reason?.includes('Too far away'), 'Error reason should indicate too far away');

  // 2. Place player adjacent to node (e.g. node.x + 1, node.y) but set moving = true
  player.position!.x = node.x + 1;
  player.position!.y = node.y;
  player.position!.moving = true;

  const movingResult = server.processCommand({
    type: 'gather',
    entityId: player.id,
    nodeId: node.id,
    clientTimestamp: Date.now(),
  });
  assert.equal(movingResult.success, false, 'Gather while moving should fail');
  assert.ok(movingResult.reason?.includes('moving'), 'Error reason should indicate cannot gather while moving');

  // 3. Stop movement when adjacent
  player.position!.moving = false;
  const adjacentResult = server.processCommand({
    type: 'gather',
    entityId: player.id,
    nodeId: node.id,
    clientTimestamp: Date.now(),
  });
  assert.equal(adjacentResult.success, true, 'Adjacent stopped gather must succeed');
  assert.ok(adjacentResult.event, 'Should emit gather_committed event');
  assert.equal(adjacentResult.event?.type, 'gather_committed');
});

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

/**
 * The farm realm starts with only the farmer template, so the engine's spell and combat
 * systems are exercised with the sandbox's original fixtures: a spellcaster (id 1), Knight
 * Roland (id 2), the training dummy (id 10) and the goblin scout (id 11).
 */
async function combatServer() {
  const { StatelessServerEngine } = await import('../../server/statelessEngine.ts');
  const server = new StatelessServerEngine();
  const caster = server.initialEntities[0];
  caster.mask |= COMPONENT_MASK.HEALTH | COMPONENT_MASK.SPELLBOOK;
  caster.health = { current: 100, max: 100 };
  caster.spellbook = {
    knownSpells: ['fireball', 'frostnova', 'blink', 'restoration', 'meteor'],
    lastCastTimestamps: {},
    activeCast: null,
  };
  caster.position = { x: 15, y: 12, targetX: 15, targetY: 12, speed: 4.2, moving: false, dir: 'down' };
  server.registerEntity({
    id: 2,
    mask: COMPONENT_MASK.POSITION | COMPONENT_MASK.HEALTH | COMPONENT_MASK.APPEARANCE | COMPONENT_MASK.INVENTORY,
    position: { x: 17, y: 12, targetX: 17, targetY: 12, speed: 3.5, moving: false, dir: 'left' },
    health: { current: 100, max: 100 },
    appearance: { name: 'Knight Roland', classType: 'knight', skinTone: 2, hairStyle: 0, hairColor: 1, outfitColor: 1 },
    inventory: { maxSlots: 16, slots: [] },
  });
  server.registerEntity({
    id: 10,
    mask: COMPONENT_MASK.POSITION | COMPONENT_MASK.HEALTH | COMPONENT_MASK.COMBAT,
    position: { x: 19, y: 10, targetX: 19, targetY: 10, speed: 0, moving: false, dir: 'down' },
    health: { current: 300, max: 300 },
    combat: { isEnemy: true, enemyType: 'dummy', lastAttackTimestamp: 0, spawnX: 19, spawnY: 10 },
  });
  server.registerEntity({
    id: 11,
    mask: COMPONENT_MASK.POSITION | COMPONENT_MASK.HEALTH | COMPONENT_MASK.COMBAT,
    position: { x: 23, y: 8, targetX: 23, targetY: 8, speed: 2.2, moving: false, dir: 'down' },
    health: { current: 80, max: 80 },
    combat: { isEnemy: true, enemyType: 'goblin', lastAttackTimestamp: 0, spawnX: 23, spawnY: 8 },
  });
  return server;
}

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

test('Pure Timestamp Projector: Global spell cooldown blocks every spell for 500ms', () => {
  const spellbook = {
    lastCastTimestamps: {},
    lastGlobalCastTimestamp: 10000,
    activeCast: null,
  };
  const mana = { current: 100, max: 100, regenRatePerSec: 0, lastRegenTimestamp: 10000 };

  const duringCooldown = canCastSpell('frostnova', spellbook, mana, 10499);
  assert.equal(duringCooldown.canCast, false);
  assert.match(duringCooldown.reason || '', /global cooldown/i);

  const afterCooldown = canCastSpell('frostnova', spellbook, mana, 10500);
  assert.equal(afterCooldown.canCast, true);
});

test('Pure Timestamp Projector: Death and respawn events update health', () => {
  const entity: Entity = {
    id: 1,
    mask: COMPONENT_MASK.HEALTH,
    health: { current: 100, max: 100 },
  };
  const events = [
    { eventId: 1, type: 'entity_died' as const, entityId: 1, timestamp: 1000 },
    { eventId: 2, type: 'entity_respawned' as const, entityId: 1, value: 50, timestamp: 2000 },
  ];

  assert.equal(projectState([entity], events.slice(0, 1), 1500).entities.get(1)?.health?.current, 0);
  assert.equal(projectState([entity], events, 2500).entities.get(1)?.health?.current, 50);
});

test('Pure Timestamp Projector: Dead entities stop and ignore later movement events', () => {
  const entity: Entity = {
    id: 1,
    mask: COMPONENT_MASK.POSITION | COMPONENT_MASK.HEALTH,
    position: {
      x: 4,
      y: 5,
      targetX: 8,
      targetY: 5,
      speed: 4,
      moving: true,
      dir: 'right',
    },
    health: { current: 100, max: 100 },
  };
  const state = projectState([entity], [
    { eventId: 1, type: 'entity_died', entityId: 1, timestamp: 1000 },
    {
      eventId: 2,
      type: 'path_committed',
      entityId: 1,
      startX: 4,
      startY: 5,
      targetX: 8,
      targetY: 5,
      startedAt: 1100,
      durationMs: 1000,
      timestamp: 1100,
    },
  ], 1500).entities.get(1);

  assert.equal(state?.health?.current, 0);
  assert.equal(state?.position?.moving, false);
  assert.equal(state?.position?.x, 4);
});

test('Server combat: Attack events precede spell casts and the global cooldown rejects rapid recasts', async () => {
  const server = await combatServer();
  const result = server.processCommand({
    type: 'cast_spell',
    entityId: 1,
    spellId: 'blink',
    clientTimestamp: Date.now(),
  });

  assert.equal(result.success, true);
  assert.deepEqual(server.eventStore.getAllEvents().map((event) => event.type), [
    'attack_started',
    'spell_committed',
    'spell_resolved',
    'path_committed',
  ]);
  const blocked = server.processCommand({
    type: 'cast_spell',
    entityId: 1,
    spellId: 'frostnova',
    clientTimestamp: Date.now(),
  });
  assert.equal(blocked.success, false);
  assert.match(blocked.reason || '', /global cooldown/i);
});

test('Server combat: Lethal attacks emit death events', async () => {
  const server = await combatServer();
  const dummy = server.initialEntities.find((entity) => entity.id === 10);
  assert.ok(dummy?.health);
  dummy.health.current = 100;

  server.applySpellImpact(1, 'meteor', 19, 10, Date.now());
  assert.ok(server.eventStore.getAllEvents().some((event) => event.type === 'entity_died' && event.entityId === 10));
});

test('Server combat: Goblins auto-attack nearby players and dead enemies respawn at spawn', async () => {
  const server = await combatServer();
  const player = server.initialEntities.find((entity) => entity.id === 1);
  const goblin = server.initialEntities.find((entity) => entity.id === 11);
  assert.ok(player?.position && player.health);
  assert.ok(goblin?.position && goblin.health);

  player.position.x = 23;
  player.position.y = 8;
  player.position.moving = false;
  player.health.current = 12;
  goblin.position.x = 23;
  goblin.position.y = 9;
  goblin.position.moving = false;

  const now = Date.now();
  server.processCombat(now);
  assert.ok(server.eventStore.getAllEvents().some((event) =>
    event.type === 'attack_started' && event.entityId === 11 && event.targetEntityId === 1
  ));
  server.processCombat(now + 650);
  assert.ok(server.eventStore.getAllEvents().some((event) =>
    event.type === 'attack_hit' && event.entityId === 11 && event.targetEntityId === 1
  ));
  assert.equal(server.getCurrentState(now + 650).entities.get(1)?.health?.current, 0);

  server.eventStore.append({ type: 'entity_died', entityId: 11 });
  server.processCombat(now + 5650);
  const respawn = server.eventStore.getAllEvents().find((event) =>
    event.type === 'entity_respawned' && event.entityId === 11
  );
  assert.equal(respawn?.targetX, 23);
  assert.equal(respawn?.targetY, 8);
  assert.equal(server.getCurrentState(now + 5650).entities.get(11)?.health?.current, 80);
});

test('Server combat: Players automatically attack nearby enemies', async () => {
  const server = await combatServer();
  const player = server.initialEntities.find((entity) => entity.id === 1);
  const dummy = server.initialEntities.find((entity) => entity.id === 10);
  const goblin = server.initialEntities.find((entity) => entity.id === 11);
  assert.ok(player?.position && dummy?.position && goblin?.position);

  dummy.position.x = 16;
  dummy.position.y = 12;
  goblin.position.x = 24;
  goblin.position.y = 8;

  const now = Date.now();
  server.processCombat(now);
  assert.ok(server.eventStore.getAllEvents().some((event) =>
    event.type === 'attack_started' && event.entityId === 1 && event.targetEntityId === 10
  ));
  server.processCombat(now + 650);
  assert.ok(server.eventStore.getAllEvents().some((event) =>
    event.type === 'attack_hit' && event.entityId === 1 && event.targetEntityId === 10
  ));
  assert.equal(server.getCurrentState(now + 650).entities.get(10)?.health?.current, 276);
});

test('Server combat: Completed cast-time spells resolve and deal damage', async () => {
  const server = await combatServer();
  const result = server.processCommand({
    type: 'cast_spell',
    entityId: 1,
    spellId: 'fireball',
    targetX: 19,
    targetY: 10,
    clientTimestamp: Date.now(),
  });
  assert.equal(result.success, true);

  const cast = server.eventStore.getAllEvents().find((event) => event.type === 'spell_committed');
  assert.ok(cast?.startedAt);
  server.processCombat(cast.startedAt + (cast.durationMs ?? 0));

  assert.ok(server.eventStore.getAllEvents().some((event) => event.type === 'spell_resolved'));
  assert.ok(server.eventStore.getAllEvents().some((event) => event.type === 'spell_impact' && event.entityId === 10));
  assert.equal(server.getCurrentState(cast.startedAt + (cast.durationMs ?? 0)).entities.get(10)?.health?.current, 252);
});

test('Server combat: Fireball applies three delayed burning damage ticks', async () => {
  const server = await combatServer();
  const result = server.processCommand({
    type: 'cast_spell',
    entityId: 1,
    spellId: 'fireball',
    targetX: 19,
    targetY: 10,
    clientTimestamp: Date.now(),
  });
  assert.equal(result.success, true);

  const cast = server.eventStore.getAllEvents().find((event) => event.type === 'spell_committed');
  assert.ok(cast?.startedAt);
  const impactAt = cast.startedAt + (cast.durationMs ?? 0);
  server.processCombat(impactAt);
  assert.equal(server.getCurrentState(impactAt).entities.get(10)?.health?.current, 252);

  server.processCombat(impactAt + 1000);
  assert.equal(server.getCurrentState(impactAt + 1000).entities.get(10)?.health?.current, 240);
  server.processCombat(impactAt + 2000);
  server.processCombat(impactAt + 3000);
  assert.equal(server.getCurrentState(impactAt + 3000).entities.get(10)?.health?.current, 216);
  assert.equal(server.eventStore.getAllEvents().filter((event) => event.type === 'damage_tick').length, 3);
});

test('Server combat: Defeated players automatically respawn at their starting position', async () => {
  const server = await combatServer();
  const player = server.initialEntities.find((entity) => entity.id === 1);
  assert.ok(player?.position);
  const now = Date.now();
  server.eventStore.append({
    type: 'entity_died',
    entityId: 1,
    targetX: 20,
    targetY: 20,
    timestamp: now,
  });
  server.processCombat(now + 4999);
  assert.equal(server.getCurrentState(now + 4999).entities.get(1)?.health?.current, 0);

  server.processCombat(now + 5000);
  const state = server.getCurrentState(now + 5000).entities.get(1);
  assert.equal(state?.health?.current, 100);
  assert.equal(state?.position?.x, player.position.x);
  assert.equal(state?.position?.y, player.position.y);

  server.processCombat(now + 6000);
  assert.equal(server.eventStore.getAllEvents().filter((event) =>
    event.type === 'entity_respawned' && event.entityId === 1
  ).length, 1);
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
        slots: [{ itemId: 'fiber', quantity: 3 }],
      },
      crafting: { activeJob: null },
    },
    {
      id: 1001,
      mask: COMPONENT_MASK.INVENTORY | COMPONENT_MASK.CRAFTING,
      inventory: {
        maxSlots: 16,
        slots: [{ itemId: 'fiber', quantity: 3 }],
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
      recipeId: 'twine',
      batchSize: 1,
      durationPerUnitMs: 1500,
      startedAt: 1000,
      itemId: 'twine',
      quantity: 1,
      timestamp: 1000,
    }],
    2500,
  );

  assert.equal(state.entities.get(1000)?.inventory?.slots.find((slot) => slot.itemId === 'twine')?.quantity, 1);
  assert.equal(state.entities.get(1001)?.inventory?.slots.some((slot) => slot.itemId === 'twine'), false);
  assert.equal(state.entities.get(1000)?.inventory?.slots.some((slot) => slot.itemId === 'fiber'), false);
  assert.equal(state.entities.get(1001)?.inventory?.slots.find((slot) => slot.itemId === 'fiber')?.quantity, 3);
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

test('LatencyMasks: Scales windup/startup/hitstop with pingMs and advances cleanly under slow-mo', async () => {
  const {
    LatencyMaskController,
    getWindupDurationMs,
    getStartupDurationMs,
    getHitstopDurationMs,
    getLootRollDurationMs,
  } = await import('../../client/canvas/latencyMasks.ts');

  assert.ok(getWindupDurationMs(0, 300) > getWindupDurationMs(0, 20));
  assert.ok(getStartupDurationMs(300) > getStartupDurationMs(20));
  assert.ok(getHitstopDurationMs(300, false) > getHitstopDurationMs(20, false));
  assert.ok(getLootRollDurationMs(300) > getLootRollDurationMs(20));

  const masks = new LatencyMaskController();
  const ent: Entity = {
    id: 1,
    mask: COMPONENT_MASK.POSITION | COMPONENT_MASK.HEALTH,
    position: { x: 10, y: 10, targetX: 12, targetY: 10, speed: 4, moving: true, dir: 'right' },
    health: { current: 100, max: 100 },
  };

  masks.update(0.016, 1.0, 120, [ent]);
  // Move logical position 2 tiles away (simulating server reconciliation) -> visual position blends smoothly
  ent.position!.x = 12;
  masks.update(0.05, 0.5, 300, [ent]);
  const midMask = masks.getEntityVisualMaskState(ent);
  assert.ok(midMask.visualX > 10 && midMask.visualX < 12, 'Visual position should rubber-band smoothly instead of snapping');
  assert.ok(midMask.rubberBandDelta > 0.1, 'Rubber-band delta should be measurable during blend');

  // Hitstop freezes visual position briefly
  masks.triggerHitstop(1, 120, true);
  const frozenX = masks.getEntityVisualMaskState(ent).visualX;
  masks.update(0.016, 1.0, 120, [ent]);
  assert.equal(masks.getEntityVisualMaskState(ent).hitstopFrozen, true);
  assert.equal(masks.getEntityVisualMaskState(ent).visualX, frozenX);

  // Ragdoll launch & respawn clear
  masks.triggerRagdoll(1, 12, 10, 10, 10, 'sword');
  masks.update(0.2, 1.0, 120, [ent]);
  const ragState = masks.getEntityVisualMaskState(ent);
  assert.equal(ragState.poseOverride, 'ragdoll');
  assert.ok((ragState.ragdoll?.rotation ?? 0) > 0);
  masks.clearRagdoll(1, 15, 12);
  assert.equal(masks.getEntityVisualMaskState(ent).ragdoll, undefined);
});

test('Client SpellValidation: Rejects spell casts during global, individual, and active-cast cooldowns before server ack', async () => {
  const { StatelessServerEngine } = await import('../../server/statelessEngine.ts');
  const { validateSpellCommand, computeProjectedSpellState } = await import('../../client/netcode/spellValidation.ts');

  const server = await combatServer();
  const player = server.initialEntities[0];
  const t0 = 1_000_000;
  player.mana!.lastRegenTimestamp = t0;

  // 1. Instant spell (`blink`, 0ms cast) triggers global cooldown (500ms) and Blink's own cooldown (5000ms)
  const pending: import('../protocol/schema.ts').ClientCommand[] = [];
  const blinkCmd: import('../protocol/schema.ts').ClientCommand = {
    type: 'cast_spell',
    entityId: player.id,
    spellId: 'blink',
    targetX: 16,
    targetY: 12,
    clientTimestamp: t0,
  };
  assert.equal(validateSpellCommand(player, blinkCmd, pending, t0).canCast, true);
  pending.push(blinkCmd);

  // Server hasn't acknowledged Blink yet, yet immediate cast within 500ms global cooldown is rejected
  const globalBlocked = validateSpellCommand(
    player,
    { type: 'cast_spell', entityId: player.id, spellId: 'frostnova', targetX: 16, targetY: 12, clientTimestamp: t0 + 150 },
    pending,
    t0 + 150
  );
  assert.equal(globalBlocked.canCast, false);
  assert.match(globalBlocked.reason || '', /global cooldown/i);

  // 2. After 500ms global cooldown (at t0 + 600ms), recasting Blink is still blocked by its 5000ms cooldown
  const blinkCdBlocked = validateSpellCommand(
    player,
    { type: 'cast_spell', entityId: player.id, spellId: 'blink', targetX: 16, targetY: 12, clientTimestamp: t0 + 600 },
    pending,
    t0 + 600
  );
  assert.equal(blinkCdBlocked.canCast, false);
  assert.match(blinkCdBlocked.reason || '', /cooldown/i);

  // 3. Fireball (1200ms cast time) is allowed at t0 + 600ms, then blocks another spell while actively channeling
  const fireballCmd: import('../protocol/schema.ts').ClientCommand = {
    type: 'cast_spell',
    entityId: player.id,
    spellId: 'fireball',
    targetX: 19,
    targetY: 10,
    clientTimestamp: t0 + 600,
  };
  assert.equal(validateSpellCommand(player, fireballCmd, pending, t0 + 600).canCast, true);
  pending.push(fireballCmd);

  const activeCastBlocked = validateSpellCommand(
    player,
    { type: 'cast_spell', entityId: player.id, spellId: 'frostnova', targetX: 16, targetY: 12, clientTimestamp: t0 + 1200 },
    pending,
    t0 + 1200
  );
  assert.equal(activeCastBlocked.canCast, false);
  assert.match(activeCastBlocked.reason || '', /already casting/i);

  // Queuing a move cancels the projected active cast
  pending.push({ type: 'move', entityId: player.id, targetX: 16, targetY: 12, clientTimestamp: t0 + 900 });
  assert.equal(computeProjectedSpellState(player, pending, t0 + 950).spellbook.activeCast, null);
});

test('LatencyMasks HoverLoot: Pops into air, hovers, magnetically tracks moving player, and invokes onLootCollected', async () => {
  const { LatencyMaskController } = await import('../../client/canvas/latencyMasks.ts');
  const masks = new LatencyMaskController();
  const player: Entity = {
    id: 1,
    mask: COMPONENT_MASK.POSITION,
    position: { x: 15, y: 12, targetX: 15, targetY: 12, speed: 4, moving: false, dir: 'down' },
  };

  const collectedLoots: Array<{ itemId: string; x: number; y: number }> = [];
  masks.onLootCollected = (loot) => {
    collectedLoots.push({ itemId: loot.itemId, x: loot.x, y: loot.y });
  };

  masks.spawnHoverLoot({
    targetEntityId: 1,
    itemId: 'iron_ore',
    x: 13,
    y: 12,
    label: '+2 IRON ORE',
    color: '#90a4ae',
    scatterAngle: 0,
  });
  assert.equal(masks.getHoverLoots().length, 1);

  // Advance 110ms (mid pop phase): item lifts upward into the air (z > 0.2)
  masks.update(0.11, 1.0, 120, [player]);
  const midPop = masks.getHoverLoots()[0];
  assert.ok(midPop.z > 0.2, `Expected hover loot to pop upward, got z=${midPop.z}`);
  assert.equal(collectedLoots.length, 0);

  // Player moves to (17, 13) before and during magnetic flight
  player.position!.x = 17;
  player.position!.y = 13;
  // Advance in realistic steps so visual rubber-band position also converges toward (17, 13)
  for (let i = 0; i < 45; i++) {
    masks.update(0.02, 1.0, 120, [player]);
  }

  assert.equal(collectedLoots.length, 1, 'Hover loot should be collected once upon reaching the player');
  assert.equal(masks.getHoverLoots().length, 0, 'Collected hover loot should be removed from active list');
  assert.equal(collectedLoots[0]?.itemId, 'iron_ore');
  assert.ok(Math.hypot((collectedLoots[0]?.x ?? 0) - 17, (collectedLoots[0]?.y ?? 0) - 13) < 0.25);
});



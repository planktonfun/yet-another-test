/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The engine's own tests, run against a tiny fixture game (fixtures/testGame.ts): the engine
 * must work for any game plugged in through defineGame.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPONENT_MASK,
  createCodec,
  decodeEvent,
  defineGame,
  deserializeEntitiesFromBinary,
  encodeCommand,
  decodeCommand,
  encodeEvent,
  movement,
  projectCraftingProgress,
  projectMana,
  projectState,
  serializeEntitiesToBinary,
  updateEntityMovement,
  validateGame,
  type ClientCommand,
  type Entity,
  type GameDefinition,
  type ServerEvent,
} from '../src/index.ts';
import { StatelessServerEngine } from '../src/server.ts';
import { MultiTabNetwork, PredictionEngine } from '../src/client.ts';
import { LAMP_MS, TEST_CONFIG, TEST_GAME, testPlayer, type LampEvent, type TestMap, type TestWorld } from './fixtures/testGame.ts';

const cmd = (c: Partial<ClientCommand> & { type: string }): ClientCommand => ({ entityId: 1, clientTimestamp: Date.now(), ...c });

function minimalDefinition(): GameDefinition<TestWorld, TestMap> {
  return {
    config: TEST_CONFIG,
    map: TEST_GAME.map,
    initialEntities: () => [testPlayer(1)],
    modules: [movement()],
  };
}

// ---------------------------------------------------------------- defineGame

test('defineGame merges the built-in modules and the game modules into rule tables', () => {
  for (const type of ['move', 'gather', 'craft', 'trade', 'light']) assert.ok(TEST_GAME.commands[type], `command ${type}`);
  for (const type of ['path_committed', 'gather_committed', 'craft_committed', 'trade_committed', 'lamp_lit']) assert.ok(TEST_GAME.events[type], `event ${type}`);
  assert.equal(TEST_GAME.confirmations.lamp_lit, 'light');
  assert.equal(TEST_GAME.confirmations.path_committed, 'move');
  assert.deepEqual(validateGame(TEST_GAME), []);
});

test('defineGame refuses a module that silently replaces another module\'s rule', () => {
  const def = minimalDefinition();
  def.modules = [movement(), { name: 'shadow', commands: { move: { commit: () => ({ success: false, reason: 'x' }) } } }];
  assert.throws(() => defineGame(def), /redefines command "move" from module "movement"/);
});

test('a module may replace a rule it lists in overrides; overriding nothing is an error', () => {
  const def = minimalDefinition();
  def.modules = [movement(), { name: 'slow', overrides: ['move'], commands: { move: { commit: () => ({ success: false, reason: 'too slow' }) } } }];
  const game = defineGame(def);
  const server = new StatelessServerEngine(game);
  assert.equal(server.processCommand(cmd({ type: 'move', targetX: 6, targetY: 5 })).reason, 'too slow');

  const bad = minimalDefinition();
  bad.modules = [{ name: 'ghost', overrides: ['fly'], commands: { fly: { commit: () => ({ success: true }) } } }];
  assert.throws(() => defineGame(bad), /overrides "fly", but no earlier module defines it/);
});

test('validateGame lists what would break the realm', () => {
  const def = minimalDefinition();
  def.config = { ...TEST_CONFIG, netcode: { ...TEST_CONFIG.netcode, defaultRoom: '', channelPrefix: 'bad prefix!' } };
  def.protocol = { event: { a: { id: 7, type: 'string' }, b: { id: 120, type: 'string' }, c: { id: 120, type: 'uint32' } } };
  def.modules = [movement(), { name: 'loose', commands: { shout: { emits: ['shouted'], commit: () => ({ success: true }) } } }];
  def.initialEntities = () => [testPlayer(7)];
  assert.throws(() => defineGame(def), (err: Error) => {
    for (const expected of [
      'defaultRoom is missing',
      'channelPrefix may only use',
      'field "a" has number 7',
      'share number 120',
      'commits "shouted", which has no event rule',
      'player template with id 1',
    ]) assert.match(err.message, new RegExp(expected), expected);
    return true;
  });
});

// ---------------------------------------------------------------- authority

test('the authority runs the game\'s command rules and commits their events', () => {
  const server = new StatelessServerEngine(TEST_GAME);
  const result = server.processCommand(cmd({ type: 'light', targetX: 6, targetY: 6 }));
  assert.equal(result.success, true);
  assert.equal(result.event?.type, 'lamp_lit');
  assert.equal(server.processCommand(cmd({ type: 'fly' })).reason, 'Unsupported command type');
  assert.equal(server.processCommand(cmd({ type: 'light', entityId: 999 })).reason, 'Entity not found');
  // world state: projected from the events
  assert.equal(server.getCurrentState().world.lamps.get('6,6'), 1);
});

test('a game\'s own wire fields travel in its codec; the core codec drops them', () => {
  const server = new StatelessServerEngine(TEST_GAME);
  const sent = cmd({ type: 'light', targetX: 3, targetY: 4 }) as ClientCommand & { color: string };
  sent.color = 'amber';
  const decodedCommand = TEST_GAME.codec.decodeCommand(TEST_GAME.codec.encodeCommand(sent)) as ClientCommand & { color?: string };
  assert.equal(decodedCommand.color, 'amber');
  const event = server.processCommand(decodedCommand).event!;
  const overWire = TEST_GAME.codec.decodeEvent(TEST_GAME.codec.encodeEvent(event)) as LampEvent;
  assert.equal(overWire.color, 'amber');
  assert.equal((decodeEvent(encodeEvent(event)) as LampEvent).color, undefined, 'the core codec has no such field');
  const wrongType = { ...sent, color: 5 } as unknown as ClientCommand;
  assert.throws(() => TEST_GAME.codec.encodeCommand(wrongType), /verification failed/i);
  assert.doesNotThrow(() => createCodec().encodeCommand(wrongType), 'the core codec ignores fields it does not know');
});

test('movement: walkable targets commit a path; walls and the defeated are refused', () => {
  const server = new StatelessServerEngine(TEST_GAME);
  assert.equal(server.processCommand(cmd({ type: 'move', targetX: 8, targetY: 8 })).reason, 'Target tile is unwalkable terrain');
  const ok = server.processCommand(cmd({ type: 'move', targetX: 7, targetY: 5 }));
  assert.equal(ok.event?.type, 'path_committed');
  assert.equal(ok.event?.durationMs, 500); // 2 tiles at 4 tiles/s
  server.initialEntities[0].health = { current: 0, max: 100 };
  assert.equal(server.processCommand(cmd({ type: 'move', targetX: 4, targetY: 5 })).reason, 'Cannot move while defeated');
});

test('gathering: range, depletion and regrowth are projected from timestamps', () => {
  const server = new StatelessServerEngine(TEST_GAME);
  const first = server.processCommand(cmd({ type: 'gather', nodeId: 'tree_1' }));
  assert.equal(first.success, true);
  const startedAt = first.event!.startedAt!;
  const during = server.getCurrentState(startedAt + 100);
  assert.equal(during.entities.get(1)?.activeGather?.nodeType, 'tree');
  const after = server.getCurrentState(startedAt + 1300);
  assert.equal(after.entities.get(1)?.activeGather, null);
  assert.equal(after.entities.get(1)?.inventory?.slots.find((s) => s.itemId === 'wood')?.quantity, 6);
  assert.equal(after.resourceNodes.get('tree_1')?.nextRespawnTimestamp, startedAt + 1200 + 10_000);

  const far = new StatelessServerEngine(TEST_GAME);
  far.initialEntities[0].position = { x: 12, y: 12, targetX: 12, targetY: 12, speed: 4, moving: false, dir: 'down' };
  assert.match(far.processCommand(cmd({ type: 'gather', nodeId: 'tree_1' })).reason!, /Too far away/);
});

test('crafting and trading: batches complete over time; trades need a live partner with room', () => {
  const server = new StatelessServerEngine(TEST_GAME);
  const craft = server.processCommand(cmd({ type: 'craft', recipeId: 'plank', batchSize: 2 }));
  assert.equal(craft.success, true);
  const t0 = craft.event!.startedAt!;
  const halfway = server.getCurrentState(t0 + 1000).entities.get(1)!;
  assert.equal(halfway.crafting?.activeJob?.completedUnits, 1);
  assert.equal(halfway.inventory?.slots.find((s) => s.itemId === 'wood'), undefined, 'ingredients leave at once');
  assert.equal(server.getCurrentState(t0 + 2000).entities.get(1)?.inventory?.slots.find((s) => s.itemId === 'plank')?.quantity, 2);
  assert.deepEqual(projectCraftingProgress({ batchSize: 2, startedAt: 0, durationPerUnitMs: 1000 }, 1500).completedUnits, 1);

  const trade = new StatelessServerEngine(TEST_GAME);
  trade.registerPlayer(1001, 'Friend', 'tester');
  trade.setPresence((id) => id !== 1001);
  assert.equal(trade.processCommand(cmd({ type: 'trade', tradeTargetId: 1001, tradeItemId: 'wood', tradeQuantity: 1 })).reason, 'Trade partner is no longer online');
  trade.setPresence(() => true);
  assert.equal(trade.processCommand(cmd({ type: 'trade', tradeTargetId: 1001, tradeItemId: 'wood', tradeQuantity: 1 })).success, true);
  assert.equal(trade.getCurrentState().entities.get(1001)?.inventory?.slots.find((s) => s.itemId === 'wood')?.quantity, 5);
});

test('ticks run on the authority and append events', () => {
  let ticks = 0;
  const def = minimalDefinition();
  def.modules = [movement(), { name: 'clock', tick: (ctx) => { ticks++; if (ticks === 2) ctx.append({ type: 'path_committed', entityId: 1, targetX: 6, targetY: 5, startX: 5, startY: 5, startedAt: ctx.now, durationMs: 250 }); } }];
  const server = new StatelessServerEngine(defineGame(def));
  const t = Date.now();
  server.tick(t);
  server.tick(t + 1000);
  assert.equal(ticks, 2);
  assert.equal(server.eventStore.getAllEvents().length, 1);
  assert.equal(server.getCurrentState(t + 1250).entities.get(1)?.position?.x, 6);
});

// ---------------------------------------------------------------- projection

test('the projection is pure: timed actions show while they last, energy regenerates from timestamps', () => {
  const events: ServerEvent[] = [{ eventId: 1, type: 'lamp_lit', entityId: 1, targetX: 6, targetY: 5, startedAt: 1000, durationMs: LAMP_MS, timestamp: 1000 }];
  const player = testPlayer(1);
  assert.equal(projectState(TEST_GAME, [player], events, 1100).entities.get(1)?.activeAction?.kind, 'light');
  assert.ok(!projectState(TEST_GAME, [player], events, 1000 + LAMP_MS).entities.get(1)?.activeAction, 'the action is over');
  assert.equal(projectState(TEST_GAME, [player], events, 999).world.lamps.size, 0, 'future events are ignored');
  assert.equal(projectState(TEST_GAME, [player], [], 2000).entities.get(1)?.mana?.current, 70); // 50 + 2s x 10/s
  assert.equal(projectMana({ current: 95, max: 100, regenRatePerSec: 10, lastRegenTimestamp: 0 }, 5000), 100);
  assert.equal(player.position?.x, 5, 'initial entities are never mutated');
});

test('another authority replaying the same events reaches the same state (replication)', () => {
  const leader = new StatelessServerEngine(TEST_GAME);
  const follower = new StatelessServerEngine(TEST_GAME);
  leader.eventStore.subscribe((event) => follower.eventStore.import(TEST_GAME.codec.decodeEvent(TEST_GAME.codec.encodeEvent(event))));
  leader.processCommand(cmd({ type: 'light', targetX: 2, targetY: 2 }));
  leader.processCommand(cmd({ type: 'move', targetX: 6, targetY: 6 }));
  leader.processCommand(cmd({ type: 'light', targetX: 2, targetY: 2 }));
  const now = Date.now() + 5000;
  const a = leader.getCurrentState(now);
  const b = follower.getCurrentState(now);
  assert.deepEqual([...b.world.lamps], [...a.world.lamps]);
  assert.deepEqual(b.entities.get(1)?.position, a.entities.get(1)?.position);
});

// ---------------------------------------------------------------- wire & ECS

test('protobuf core envelope round-trips commands and events', () => {
  const c = cmd({ type: 'move', targetX: 4.5, targetY: 7, clientTimestamp: 1700000000123 });
  assert.deepEqual({ ...decodeCommand(encodeCommand(c)) }, { ...c, spellId: '', nodeId: '', recipeId: '', batchSize: 0, tradeTargetId: 0, tradeItemId: '', tradeQuantity: 0, itemId: '' });
  const e: ServerEvent = { eventId: 9, type: 'gather_committed', entityId: 1, nodeId: 'tree_1', startedAt: 1700000000000, durationMs: 1200, timestamp: 1700000000000 };
  const back = decodeEvent(encodeEvent(e));
  assert.equal(back.nodeId, 'tree_1');
  assert.equal(back.startedAt, 1700000000000);
});

test('binary snapshots round-trip the standard components', () => {
  const ent: Entity = { ...testPlayer(1234), mask: COMPONENT_MASK.POSITION | COMPONENT_MASK.HEALTH | COMPONENT_MASK.MANA };
  delete ent.inventory;
  const [back] = deserializeEntitiesFromBinary(serializeEntitiesToBinary([ent]));
  assert.equal(back.id, 1234);
  assert.deepEqual(back.position, ent.position);
  assert.deepEqual(back.health, ent.health);
});

test('the movement system interpolates toward the committed target without teleporting', () => {
  const ent: Entity = { id: 1, mask: COMPONENT_MASK.POSITION, position: { x: 0, y: 0, targetX: 4, targetY: 0, speed: 4, moving: true, dir: 'right' } };
  updateEntityMovement(ent, 0.25);
  assert.equal(ent.position?.x, 1);
  updateEntityMovement(ent, 1);
  assert.equal(ent.position?.x, 4);
  assert.equal(ent.position?.moving, false);
});

// ---------------------------------------------------------------- network

test('channel(): messages between players reach subscribers with the sender the network knows', () => {
  const net = new MultiTabNetwork({ netcode: TEST_CONFIG.netcode, codec: TEST_GAME.codec, classes: ['tester'] });
  const got: Array<{ payload: unknown; from: { entityId: number; name?: string } }> = [];
  const off = net.channel('chat').on((payload, from) => got.push({ payload, from }));
  net.peers.set('tab_b', { tabId: 'tab_b', entityId: 2002, name: 'Bea', classType: 'tester', lastSeen: Date.now() });
  const deliver = (msg: object) => (net as unknown as { handleMessage(m: object, t: string): void }).handleMessage(msg, 'local');
  deliver({ type: 'channel', msgId: 'tab_b:1', tabId: 'tab_b', entityId: 4242, channel: 'chat', payload: { text: 'hi' } });
  deliver({ type: 'channel', msgId: 'tab_b:1', tabId: 'tab_b', entityId: 2002, channel: 'chat', payload: { text: 'dup' } });
  deliver({ type: 'channel', msgId: 'tab_b:2', tabId: 'tab_b', entityId: 2002, channel: 'emote', payload: '👋' });
  off();
  deliver({ type: 'channel', msgId: 'tab_b:3', tabId: 'tab_b', entityId: 2002, channel: 'chat', payload: { text: 'after off' } });
  assert.deepEqual(got, [{ payload: { text: 'hi' }, from: { tabId: 'tab_b', entityId: 2002, name: 'Bea' } }]);
  assert.equal(net.roomId, 'test-realm', 'everyone lands in the game\'s default realm');
  assert.equal(net.localClass, 'tester');
  net.destroy();
});

test('without a host, the member who joined first leads; a newcomer never takes over', () => {
  const net = new MultiTabNetwork({ netcode: TEST_CONFIG.netcode, codec: TEST_GAME.codec });
  const peer = (tabId: string, entityId: number, joinedAt?: number, isHost?: boolean) => {
    net.peers.set(tabId, { tabId, entityId, name: tabId, classType: 'tester', lastSeen: Date.now(), joinedAt, isHost });
    return net.peers.get(tabId)!;
  };
  assert.equal(net.isLeader, true, 'alone, you lead');
  // an older member leads even with a higher entity id
  const veteran = peer('tab_old', 65000, net.joinedAt - 60_000);
  assert.equal(net.isLeader, false);
  assert.equal(net.isAuthority(veteran), true);
  // a newcomer with a lower entity id does not take over
  const newcomer = peer('tab_new', 1000, net.joinedAt + 60_000);
  assert.equal(net.isAuthority(newcomer), false);
  assert.equal(net.isAuthority(veteran), true);
  // a PeerJS host always leads
  newcomer.isHost = true;
  assert.equal(net.isAuthority(newcomer), true);
  assert.equal(net.isAuthority(veteran), false);
  assert.equal(net.isLeader, false);
  // peers that don't send joinedAt fall back to the lowest entity id
  net.peers.clear();
  const legacy = peer('tab_legacy', 1000);
  assert.equal(net.isAuthority(legacy), net.localEntityId >= 1000);
  net.destroy();
});

test('a late joiner reaches the leader\'s exact state from the sync snapshot', async () => {
  const leader = new PredictionEngine(new StatelessServerEngine(TEST_GAME));
  const me = leader.localPlayerId;
  assert.equal(leader.server.processCommand(cmd({ type: 'gather', entityId: me, nodeId: 'tree_1' })).success, true);
  assert.equal(leader.server.processCommand(cmd({ type: 'light', entityId: me, targetX: 3, targetY: 3 })).success, true);
  await new Promise((resolve) => setTimeout(resolve, 1300)); // the gathering finishes: the leader's state holds the yield
  const later = Date.now() + 2000;

  let snapshot: { entities: Entity[]; events: ServerEvent[]; nodes: unknown } | null = null;
  leader.multiTab.sendSyncSnapshot = (_target, entities, events, nodes) => {
    snapshot = { entities: JSON.parse(JSON.stringify(entities)), events, nodes };
  };
  leader.multiTab.onSyncRequest!('tab_joiner');
  assert.ok(snapshot, 'the leader answered the sync request');

  const joiner = new PredictionEngine(new StatelessServerEngine(TEST_GAME));
  const snap = snapshot as unknown as { entities: Entity[]; events: ServerEvent[]; nodes: Array<{ id: string; lastHarvestTimestamp: number; nextRespawnTimestamp: number }> };
  joiner.multiTab.onSyncSnapshot!(snap.entities, snap.events, snap.nodes);
  const a = leader.server.getCurrentState(later);
  const b = joiner.server.getCurrentState(later);
  assert.deepEqual(b.entities.get(me)?.inventory, a.entities.get(me)?.inventory, 'no event is applied twice');
  assert.deepEqual([...b.world.lamps], [...a.world.lamps]);
  assert.deepEqual(joiner.localEntities.get(me)?.position, joiner.server.getCurrentState(Date.now()).entities.get(me)?.position, 'live entities start from the projection');
  leader.multiTab.destroy();
  joiner.multiTab.destroy();
});

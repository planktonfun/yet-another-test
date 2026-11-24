/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Farming on the template engine: commands validated by the StatelessServerEngine,
 * committed as timed events, folded by the projector — and replicated to other
 * clients' engines through the event log, the way PredictionEngine syncs a realm.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { StatelessServerEngine } from '../../server/statelessEngine.ts';
import { SUNPATCH } from './game.ts';
import { DAY_LENGTH_MS, REALM_EPOCH, FARM_ACTIONS, cropAge, dayIndex, nextDawn, plotKey, seedsForSale, weatherOf } from '../../shared/domain/farming.ts';
import { encodeEvent, decodeEvent } from '../../shared/protocol/protobufCodec.ts';
import { type ClientCommand } from '../../shared/protocol/schema.ts';

const FARMER = 1;

/** A morning (9 AM) on a day followed by a sunny stretch, so watering is what makes crops grow. */
function sunnyMorning(): number {
  let day = 1000;
  while ([0, 1, 2, 3, 4, 5, 6, 7].some((k) => weatherOf(day + k) !== 'sun')) day++;
  return REALM_EPOCH + day * DAY_LENGTH_MS + DAY_LENGTH_MS / 8;
}

function farmerAt(server: StatelessServerEngine, x: number, y: number) {
  const farmer = server.initialEntities.find((entity) => entity.id === FARMER)!;
  Object.assign(farmer.position!, { x, y, targetX: x, targetY: y, moving: false });
  return farmer;
}

function cmd(type: ClientCommand['type'], extra: Partial<ClientCommand> = {}): ClientCommand {
  return { type, entityId: FARMER, clientTimestamp: Date.now(), ...extra };
}

test('Farming: till, plant and water commit timed actions; watered days grow the crop until harvest', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: sunnyMorning() });
  const server = new StatelessServerEngine(SUNPATCH);
  farmerAt(server, 6, 9);
  const tile = { targetX: 6, targetY: 10 };

  const till = server.processCommand(cmd('till', tile));
  assert.equal(till.success, true, till.reason);
  assert.equal(till.event?.type, 'till_committed');
  assert.equal(till.event?.durationMs, FARM_ACTIONS.till.durationMs);
  // the swing is in progress, so the soil is busy for everyone
  assert.match(server.processCommand(cmd('till', tile)).reason || '', /busy|working/i);
  const swinging = server.getCurrentState(Date.now() + 10).entities.get(FARMER);
  assert.equal(swinging?.activeAction?.kind, 'till');

  t.mock.timers.tick(FARM_ACTIONS.till.durationMs + 10);
  assert.equal(server.getCurrentState().world.plots.get(plotKey(6, 10))?.tilled, true);
  assert.match(server.processCommand(cmd('till', tile)).reason || '', /already tilled/i);

  assert.equal(server.processCommand(cmd('plant', { ...tile, itemId: 'turnip_seed' })).success, true);
  t.mock.timers.tick(FARM_ACTIONS.plant.durationMs + 10);
  assert.equal(server.processCommand(cmd('water', tile)).success, true);
  t.mock.timers.tick(FARM_ACTIONS.water.durationMs + 10);
  assert.match(server.processCommand(cmd('water', tile)).reason || '', /already watered/i);

  const state = server.getCurrentState();
  const plot = state.world.plots.get(plotKey(6, 10))!;
  assert.equal(plot.crop?.cropId, 'turnip');
  assert.equal(state.entities.get(FARMER)?.inventory?.slots.find((s) => s.itemId === 'turnip_seed')?.quantity, 9);
  assert.equal(cropAge(plot, Date.now()), 0);
  assert.match(server.processCommand(cmd('harvest', tile)).reason || '', /not ripe/i);

  // three watered days ripen a turnip
  for (let day = 1; day <= 3; day++) {
    t.mock.timers.setTime(nextDawn(Date.now()) + 60_000);
    if (day < 3) {
      assert.equal(server.processCommand(cmd('water', tile)).success, true);
      t.mock.timers.tick(FARM_ACTIONS.water.durationMs + 10);
    }
    assert.equal(cropAge(server.getCurrentState().world.plots.get(plotKey(6, 10))!, Date.now()), day);
  }
  const harvest = server.processCommand(cmd('harvest', tile));
  assert.equal(harvest.success, true, harvest.reason);
  t.mock.timers.tick(FARM_ACTIONS.harvest.durationMs + 10);
  const after = server.getCurrentState();
  assert.equal(after.entities.get(FARMER)?.inventory?.slots.find((s) => s.itemId === 'turnip')?.quantity, 1);
  assert.equal(after.world.plots.get(plotKey(6, 10))?.crop, null);
  assert.equal(after.world.plots.get(plotKey(6, 10))?.tilled, true);
});

test('Farming: actions need reach, energy and seeds; buildings and paths cannot be tilled', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: sunnyMorning() });
  const server = new StatelessServerEngine(SUNPATCH);
  farmerAt(server, 6, 9);
  assert.match(server.processCommand(cmd('till', { targetX: 6, targetY: 13 })).reason || '', /too far/i);
  assert.match(server.processCommand(cmd('till', { targetX: 6, targetY: 8 })).reason || '', /cannot be tilled/i);
  assert.match(server.processCommand(cmd('plant', { targetX: 6, targetY: 10, itemId: 'melon_seed' })).reason || '', /no seeds/i);
  const farmer = server.initialEntities.find((entity) => entity.id === FARMER)!;
  farmer.mana = { ...farmer.mana!, current: 1, lastRegenTimestamp: Date.now(), regenRatePerSec: 0 };
  assert.match(server.processCommand(cmd('till', { targetX: 6, targetY: 10 })).reason || '', /too tired/i);
});

test('Market: Juniper sells the season’s seeds by day; shipped goods pay at the next dawn', (t) => {
  const morning = sunnyMorning();
  t.mock.timers.enable({ apis: ['Date'], now: morning });
  const server = new StatelessServerEngine(SUNPATCH);
  const stall = server.mapData.workstations.find((w) => w.type === 'market_stall')!;
  const bin = server.mapData.workstations.find((w) => w.type === 'shipping_bin')!;
  const gold = () => server.getCurrentState().entities.get(FARMER)?.inventory?.slots.find((s) => s.itemId === 'gold')?.quantity ?? 0;
  const seed = seedsForSale(dayIndex(morning))[0];

  farmerAt(server, stall.x, stall.y + 1);
  const before = gold();
  const buy = server.processCommand(cmd('buy', { itemId: seed, batchSize: 2 }));
  assert.equal(buy.success, true, buy.reason);
  assert.equal(gold(), before - (buy.event?.value ?? 0));

  farmerAt(server, 6, 9);
  assert.match(server.processCommand(cmd('ship', { itemId: 'turnip_seed', batchSize: 1 })).reason || '', /shipping bin/i);
  farmerAt(server, bin.x, bin.y + 1);
  const ship = server.processCommand(cmd('ship', { itemId: 'turnip_seed', batchSize: 4 }));
  assert.equal(ship.success, true, ship.reason);
  const paidAt = nextDawn(Date.now());
  const goldAfterBuy = gold();
  t.mock.timers.setTime(paidAt - 1);
  assert.equal(gold(), goldAfterBuy, 'not paid before dawn');
  t.mock.timers.setTime(paidAt + 1);
  assert.equal(gold(), goldAfterBuy + (ship.event?.value ?? 0), 'paid at dawn');

  // late at night the stall is closed
  t.mock.timers.setTime(REALM_EPOCH + (dayIndex(Date.now()) + 1) * DAY_LENGTH_MS - DAY_LENGTH_MS / 12);
  farmerAt(server, stall.x, stall.y + 1);
  const tonight = seedsForSale(dayIndex(Date.now()))[0];
  assert.match(server.processCommand(cmd('buy', { itemId: tonight, batchSize: 1 })).reason || '', /closed/i);
});

test('Realm replication: another client folds the same committed events into the same farm and sees the swing', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: sunnyMorning() });
  const leader = new StatelessServerEngine(SUNPATCH);
  const follower = new StatelessServerEngine(SUNPATCH);
  farmerAt(leader, 6, 9);
  farmerAt(follower, 6, 9);
  // events travel over the wire as Protocol Buffers, exactly as MultiTabNetwork sends them
  leader.eventStore.subscribe((event) => follower.eventStore.import(decodeEvent(encodeEvent(event))));

  assert.equal(leader.processCommand(cmd('till', { targetX: 6, targetY: 10 })).success, true);
  // mid-swing, the other client already projects the farmer's action
  const remote = follower.getCurrentState(Date.now() + 50).entities.get(FARMER);
  assert.equal(remote?.activeAction?.kind, 'till');
  assert.equal(remote?.activeAction?.targetY, 10);
  t.mock.timers.tick(500);
  assert.equal(leader.processCommand(cmd('plant', { targetX: 6, targetY: 10, itemId: 'turnip_seed' })).success, true);
  t.mock.timers.tick(500);

  const a = leader.getCurrentState();
  const b = follower.getCurrentState();
  assert.deepEqual([...b.world.plots.values()], [...a.world.plots.values()]);
  assert.deepEqual(b.entities.get(FARMER)?.inventory, a.entities.get(FARMER)?.inventory);
});

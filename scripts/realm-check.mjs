#!/usr/bin/env node
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The realm check: proves in a real browser that a game's multiplayer works the way the engine
 * requires (docs/MULTIPLAYER.md):
 *   1. players A and B land in the same realm automatically — no codes, no hosting;
 *   2. A performs the game's realm-check action (GameDefinition.realmCheck) and B receives the
 *      committed event and shows the action — not just movement;
 *   3. a late joiner C reaches the same state as A and B;
 *   4. no page errors.
 *
 * It starts the game's Vite dev server and drives three pages through `window.__realm`
 * ({ server, prediction, game }), which the game's client exposes in dev builds.
 *
 * Usage: node scripts/realm-check.mjs games/<slug>      (npm run realm-check -- games/<slug>)
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createServer } from 'vite';

// Playwright is not a dependency of the repo: use the one installed on the machine (or in CI:
// npm i --no-save playwright && npx playwright install chromium).
let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('Playwright is needed for the realm check: npm i --no-save playwright && npx playwright install chromium');
  process.exit(2);
}

const root = path.resolve(import.meta.dirname, '..');
const gameArg = process.argv[2];
if (!gameArg) {
  console.error('Usage: node scripts/realm-check.mjs games/<slug>');
  process.exit(2);
}
const gameDir = path.resolve(root, gameArg);
if (!fs.existsSync(path.join(gameDir, 'vite.config.ts'))) {
  console.error(`${gameArg} has no vite.config.ts (see games/aetheria for the layout)`);
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (ok, name, detail = '') => {
  results.push({ ok, name, detail });
  console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`);
  return ok;
};
async function until(fn, timeoutMs, stepMs = 100) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > end) return value;
    await sleep(stepMs);
  }
}

process.env.DISABLE_HMR = 'true';
const vite = await createServer({
  configFile: path.join(gameDir, 'vite.config.ts'),
  logLevel: 'error',
  server: { port: 4317, strictPort: false, host: '127.0.0.1' },
});
await vite.listen();
const base = vite.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: 900, height: 700 } });
const room = `check${Date.now().toString(36)}`;
const errors = [];

async function join(name) {
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(`${base}?room=${room}&autostart=1&touch=0`);
  const ready = await page.waitForFunction(() => !!window.__realm?.prediction, null, { timeout: 30000 }).then(() => true, () => false);
  if (!ready) throw new Error(`${name}: window.__realm never appeared — the client must set it in dev builds and support ?autostart=1`);
  return page;
}
const idOf = (page) => page.evaluate(() => window.__realm.prediction.localPlayerId);

let exitCode = 1;
try {
  console.log(`Realm check: ${path.relative(root, gameDir)} at ${base} (room ${room})`);
  const A = await join('A');
  const B = await join('B');
  const [idA, idB] = [await idOf(A), await idOf(B)];

  // 1. one realm, joined automatically
  const sees = (page, otherId) => page.evaluate((id) => [...window.__realm.prediction.multiTab.peers.values()].some((p) => p.entityId === id), otherId);
  const joined = await until(async () => (await sees(A, idB)) && (await sees(B, idA)), 15000);
  check(joined, 'A and B joined the same realm automatically', `players ${idA} and ${idB}`);

  // 2. A performs the game's realm-check action; B must receive and show it
  const expectEvent = await A.evaluate(() => window.__realm.game.realmCheck?.expectEvent ?? null);
  if (!check(!!expectEvent, 'the game defines realmCheck', expectEvent ? `expects "${expectEvent}"` : 'add realmCheck to defineGame')) throw new Error('no realmCheck');
  await B.evaluate(() => {
    const r = window.__realm;
    window.__seen = [];
    const before = r.prediction.onEventReceived;
    r.prediction.onEventReceived = (evt) => {
      const e = r.prediction.localEntities.get(evt.entityId);
      window.__seen.push({ type: evt.type, entityId: evt.entityId, active: !!(e?.activeAction || e?.activeGather), at: Date.now() });
      before?.(evt);
    };
  });
  const snapshot = (page, id) => page.evaluate((entityId) => {
    const s = window.__realm.server.getCurrentState(Date.now());
    const replacer = (_k, v) => (v instanceof Map ? [...v.entries()] : v instanceof Set ? [...v] : v);
    const e = s.entities.get(entityId);
    return JSON.stringify({ world: s.world, inventory: e?.inventory, nodes: s.resourceNodes }, replacer);
  }, id);
  const beforeOnB = await snapshot(B, idA);

  let action = null;
  for (let step = 0; step < 8 && !action; step++) {
    const sent = await A.evaluate((expect) => {
      const r = window.__realm;
      const me = r.prediction.localEntities.get(r.prediction.localPlayerId);
      const command = r.game.realmCheck.command(me, r.server.mapData);
      if (!command) return { none: true };
      const res = r.prediction.sendCommand({ ...command, entityId: r.prediction.localPlayerId, clientTimestamp: Date.now() });
      return { command, res, final: r.game.commands[command.type]?.confirmedBy === expect };
    }, expectEvent);
    if (sent.none) break;
    if (!sent.res.success) {
      check(false, `A's ${sent.command.type} was refused on A's own client`, sent.res.reason);
      break;
    }
    if (sent.final) action = sent;
    else {
      // a preparatory step (e.g. walk next to a node): wait until A is settled
      await until(() => A.evaluate(() => {
        const r = window.__realm;
        const me = r.prediction.localEntities.get(r.prediction.localPlayerId);
        return !me?.position?.moving && r.prediction.pendingCommands.length === 0;
      }), 8000);
      await sleep(300);
    }
  }
  if (check(!!action, "A's realm-check command was sent", action ? JSON.stringify(action.command) : 'realmCheck.command returned no action')) {
    const seen = await until(async () => (await B.evaluate(({ id, type }) => window.__seen.find((s) => s.entityId === id && s.type === type) || null, { id: idA, type: expectEvent })), 2000);
    check(!!seen, `B received A's committed "${expectEvent}" within 2 s`);
    await sleep(1500);
    const afterOnB = await snapshot(B, idA);
    check(!!seen && (seen.active || afterOnB !== beforeOnB), "B shows A's action, not just movement", seen?.active ? 'A is animating it on B' : afterOnB !== beforeOnB ? "the realm's state changed on B" : 'nothing changed on B');
  }

  // 3. a late joiner reaches the same state
  const C = await join('C');
  await until(() => C.evaluate((type) => window.__realm.server.eventStore.getAllEvents().some((e) => e.type === type), expectEvent), 10000);
  await sleep(1000);
  const at = await A.evaluate(() => Date.now());
  if (process.env.REALM_DEBUG) for (const [n, pg] of [['A', A], ['B', B], ['C', C]]) console.log(n, await pg.evaluate(() => { const p = window.__realm.prediction; return JSON.stringify({ id: p.localPlayerId, leader: p.multiTab.isLeader, host: p.multiTab.isHost, events: p.server.eventStore.count, peers: [...p.multiTab.peers.values()].map((x) => x.entityId) }); }));
  const normalized = (page) => page.evaluate(({ at, ids }) => {
    const s = window.__realm.server.getCurrentState(at);
    const replacer = (_k, v) => (v instanceof Map ? [...v.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0]))) : v instanceof Set ? [...v].sort() : v);
    const round = (n) => (typeof n === 'number' ? Math.round(n * 100) / 100 : n);
    const entities = ids.map((id) => {
      const e = s.entities.get(id);
      return e && { id, x: round(e.position?.x), y: round(e.position?.y), health: e.health?.current, inventory: e.inventory?.slots };
    });
    return JSON.stringify({ world: s.world, entities }, replacer);
  }, { at, ids: [idA, idB] });
  const [stateA, stateB, stateC] = [await normalized(A), await normalized(B), await normalized(C)];
  const firstDiff = (a, b) => {
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return `differs at …${a.slice(Math.max(0, i - 60), i + 40)}… vs …${b.slice(Math.max(0, i - 60), i + 40)}…`;
  };
  check(stateA === stateB, 'A and B project the same realm', stateA === stateB ? '' : firstDiff(stateA, stateB));
  check(stateC === stateA, 'late joiner C projects the same realm as A', stateC === stateA ? '' : firstDiff(stateA, stateC));

  // 4. no page errors
  check(errors.length === 0, 'no page errors', errors.slice(0, 3).join(' | '));
  exitCode = results.every((r) => r.ok) ? 0 : 1;
} catch (err) {
  check(false, 'realm check could not run', err.message);
} finally {
  await browser.close().catch(() => {});
  await vite.close().catch(() => {});
}
console.log(exitCode === 0 ? 'Realm check passed.' : 'Realm check FAILED — see docs/MULTIPLAYER.md.');
process.exit(exitCode);

#!/usr/bin/env node
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Scaffolds a new game on the engine: games/<slug>/ with a valid defineGame definition (walking,
 * gathering, trading, a realm check), a small canvas client that joins the shared realm, a test,
 * a Vite config and Astrocade packaging. It never overwrites an existing folder.
 *
 * Usage: node scripts/new-game.mjs <slug> [--name "Display Name"]     (npm run new-game -- <slug>)
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const slug = args.find((a) => !a.startsWith('--'));
const nameIndex = args.indexOf('--name');
if (!slug || !/^[a-z][a-z0-9-]{1,30}$/.test(slug)) {
  console.error('Usage: npm run new-game -- <slug> [--name "Display Name"]   (slug: lowercase letters, digits, "-")');
  process.exit(2);
}
const name = nameIndex >= 0 && args[nameIndex + 1] ? args[nameIndex + 1] : slug.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
const dir = path.join(root, 'games', slug);
if (fs.existsSync(dir)) {
  console.error(`games/${slug} already exists. A new game is a new folder; never overwrite another game.`);
  process.exit(1);
}
const prefix = slug.replace(/-/g, '_');
const files = {};

files['game.config.ts'] = `/**
 * ${name} — the one file to re-skin the game. The engine reads game, netcode, player and voice.
 */
export const GAME_CONFIG = {
  game: {
    name: ${JSON.stringify(name)},
    slug: ${JSON.stringify(slug)},
    title: ${JSON.stringify(name)},
  },
  server: { port: 3000, wsPath: '/realtime' },
  player: {
    /** Spawn tile (walkable). */
    startX: 5,
    startY: 5,
    speed: 4,
    classes: ['explorer'],
    inventorySlots: 12,
  },
  netcode: {
    /** Everyone who opens the game joins this realm automatically. */
    defaultRoom: ${JSON.stringify(`${slug}-v1`)},
    /** Unique per game, so two games on one domain never share a realm. */
    channelPrefix: ${JSON.stringify(prefix)},
    defaultPingMs: 120,
    peerServer: null as null | { host: string; port: number; path: string; secure: boolean },
  },
  voice: {
    enabledByDefault: false,
    proximityRadius: 8,
    fullVolumeRadius: 2,
    spatialPanning: true,
  },
} as const;
`;

files['game.ts'] = `/**
 * ${name} on the engine: the map, the player template and the rules. Add mechanics as modules in
 * rules/ (see docs/MULTIPLAYER.md) — never networking.
 */
import { COMPONENT_MASK, defineGame, gathering, movement, trading, type Entity, type RealmMap } from 'micro-mmo-engine';
import { GAME_CONFIG } from './game.config.ts';

export interface MapData extends RealmMap {
  width: number;
  height: number;
}

export const GATHER_RANGE = 1.5;

export function createMap(): MapData {
  return {
    width: 20,
    height: 14,
    resourceNodes: [
      { id: 'tree_1', type: 'tree', x: 9, y: 4, yieldItemId: 'wood', yieldQuantity: 2, respawnTimeMs: 15_000, lastHarvestTimestamp: 0 },
      { id: 'rock_1', type: 'rock', x: 13, y: 9, yieldItemId: 'stone', yieldQuantity: 1, respawnTimeMs: 20_000, lastHarvestTimestamp: 0 },
    ],
  };
}

/** Inside the border walls and not on a resource node. */
export function isWalkable(map: MapData, x: number, y: number): boolean {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 1 || ty < 1 || tx >= map.width - 1 || ty >= map.height - 1) return false;
  return !map.resourceNodes.some((n) => n.x === tx && n.y === ty);
}

/** Every player who joins is a copy of this entity (id 1). */
function player(): Entity {
  const { player: p } = GAME_CONFIG;
  return {
    id: 1,
    mask: COMPONENT_MASK.POSITION | COMPONENT_MASK.INVENTORY | COMPONENT_MASK.APPEARANCE,
    position: { x: p.startX, y: p.startY, targetX: p.startX, targetY: p.startY, speed: p.speed, moving: false, dir: 'down' },
    inventory: { maxSlots: p.inventorySlots, slots: [] },
    appearance: { name: 'Explorer', classType: 'explorer', skinTone: 0, hairStyle: 0, hairColor: 0, outfitColor: 0 },
  };
}

export const GAME = defineGame<unknown, MapData>({
  config: GAME_CONFIG,
  map: { create: createMap, isWalkable },
  initialEntities: () => [player()],
  modules: [movement(), gathering({ range: GATHER_RANGE }), trading()],
  // the realm check: walk next to the nearest node, gather it; everyone else must see it
  realmCheck: {
    expectEvent: 'gather_committed',
    command(me, map) {
      const m = map as MapData;
      const pos = me.position;
      if (!pos) return null;
      const near = m.resourceNodes.find((n) => Math.hypot(n.x - pos.x, n.y - pos.y) <= GATHER_RANGE);
      if (near) return { type: 'gather', nodeId: near.id };
      const node = [...m.resourceNodes].sort((a, b) => Math.hypot(a.x - pos.x, a.y - pos.y) - Math.hypot(b.x - pos.x, b.y - pos.y))[0];
      const spot = node && [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dx, dy]) => ({ x: node.x + dx, y: node.y + dy })).find((s) => isWalkable(m, s.x, s.y));
      return spot ? { type: 'move', targetX: spot.x, targetY: spot.y } : null;
    },
  },
});

export default GAME;
`;

files[`${slug}.test.ts`] = `import test from 'node:test';
import assert from 'node:assert/strict';
import { validateGame } from 'micro-mmo-engine';
import { StatelessServerEngine } from 'micro-mmo-engine/server';
import { GAME } from './game.ts';

test('${name}: the game definition is valid', () => {
  assert.deepEqual(validateGame(GAME), []);
});

test('${name}: gathering next to a tree commits a timed action every client shows', () => {
  const server = new StatelessServerEngine(GAME);
  const me = server.initialEntities[0];
  me.position = { x: 8, y: 4, targetX: 8, targetY: 4, speed: 4, moving: false, dir: 'right' };
  const result = server.processCommand({ type: 'gather', entityId: 1, nodeId: 'tree_1', clientTimestamp: Date.now() });
  assert.equal(result.success, true, result.reason);
  const state = server.getCurrentState(Date.now() + 100);
  assert.equal(state.entities.get(1)?.activeGather?.nodeId, 'tree_1');
  const later = server.getCurrentState(Date.now() + 2000);
  assert.equal(later.entities.get(1)?.inventory?.slots.find((s) => s.itemId === 'wood')?.quantity, 2);
});
`;

files['client/game.ts'] = `/**
 * ${name}'s client: draws the realm and turns input into commands. All multiplayer comes from the
 * engine — this file never talks to the network.
 */
import { StatelessServerEngine } from 'micro-mmo-engine/server';
import { PredictionEngine } from 'micro-mmo-engine/client';
import type { ClientCommand, Entity } from 'micro-mmo-engine';
import { GAME, GATHER_RANGE, type MapData } from '../game.ts';

const TILE = 32;
const DIRS: Record<string, [number, number]> = {
  ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0],
};

export function startGame(mount: HTMLElement): () => void {
  const server = new StatelessServerEngine(GAME);
  const prediction = new PredictionEngine(server); // joins the realm
  const map: MapData = server.mapData;
  // dev builds only: the realm check drives the game through this handle
  if (import.meta.env?.DEV) (window as unknown as { __realm?: unknown }).__realm = { server, prediction, game: GAME };

  const canvas = document.createElement('canvas');
  canvas.width = map.width * TILE;
  canvas.height = map.height * TILE;
  const status = document.createElement('div');
  status.className = 'status';
  mount.append(canvas, status);
  const ctx = canvas.getContext('2d')!;
  let message = '';

  const me = (): Entity | undefined => prediction.localEntities.get(prediction.localPlayerId);
  const send = (cmd: Omit<ClientCommand, 'entityId' | 'clientTimestamp'>) => {
    const res = prediction.sendCommand({ ...cmd, entityId: prediction.localPlayerId, clientTimestamp: Date.now() });
    if (!res.success) message = res.reason || 'Not now';
  };
  prediction.onCommandRejected = (reason) => { message = reason; };

  const onKey = (e: KeyboardEvent) => {
    const pos = me()?.position;
    if (!pos) return;
    const dir = DIRS[e.code];
    if (dir && !pos.moving) {
      const x = Math.round(pos.x) + dir[0];
      const y = Math.round(pos.y) + dir[1];
      if (GAME.map.isWalkable(map, x, y)) send({ type: 'move', targetX: x, targetY: y });
    } else if (e.code === 'KeyE' || e.code === 'Space') {
      const node = map.resourceNodes.find((n) => Math.hypot(n.x - pos.x, n.y - pos.y) <= GATHER_RANGE);
      if (node) send({ type: 'gather', nodeId: node.id });
      else message = 'Stand next to a tree or a rock';
    }
  };
  const onClick = (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * map.width);
    const y = Math.floor(((e.clientY - r.top) / r.height) * map.height);
    if (GAME.map.isWalkable(map, x, y)) send({ type: 'move', targetX: x, targetY: y });
  };
  window.addEventListener('keydown', onKey);
  canvas.addEventListener('click', onClick);

  let last = performance.now();
  let raf = 0;
  const frame = (t: number) => {
    raf = requestAnimationFrame(frame);
    const now = Date.now();
    prediction.updateSimulation(Math.min(0.1, (t - last) / 1000), now);
    last = t;
    const state = server.getCurrentState(now); // the realm, as every player sees it

    ctx.fillStyle = '#20302a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#41584c';
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) if (!GAME.map.isWalkable(map, x, y)) ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
    }
    for (const node of map.resourceNodes) {
      const regrowing = (state.resourceNodes.get(node.id)?.nextRespawnTimestamp ?? 0) > now;
      ctx.fillStyle = regrowing ? '#555' : node.type === 'tree' ? '#3e8e41' : '#9aa1a8';
      ctx.fillRect(node.x * TILE + 4, node.y * TILE + 4, TILE - 8, TILE - 8);
    }
    for (const ent of prediction.localEntities.values()) {
      if (!ent.position) continue;
      const cx = (ent.position.x + 0.5) * TILE;
      const cy = (ent.position.y + 0.5) * TILE;
      const local = ent.id === prediction.localPlayerId;
      // everyone sees everyone's actions: a gathering player swings
      if (ent.activeGather) {
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, 13 + 3 * Math.sin(now / 60), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = local ? '#4cc9f0' : '#f72585';
      ctx.beginPath();
      ctx.arc(cx, cy, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(state.entities.get(ent.id)?.appearance?.name ?? '', cx, cy - 16);
    }
    const inv = state.entities.get(prediction.localPlayerId)?.inventory?.slots ?? [];
    status.textContent = \`\${prediction.multiTab.onlinePlayerCount} online · realm \${prediction.multiTab.roomId} · \` +
      (inv.map((s) => \`\${s.itemId} \${s.quantity}\`).join(', ') || 'empty bag') + (message ? \` · \${message}\` : '');
  };
  raf = requestAnimationFrame(frame);

  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey);
    prediction.multiTab.destroy();
    canvas.remove();
    status.remove();
  };
}
`;

files['client/main.ts'] = `import { startGame } from './game.ts';

startGame(document.getElementById('game')!);
`;

files['index.html'] = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
    <style>
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #101614; color: #e8f1ec; font: 14px system-ui, sans-serif; }
      #game { display: grid; gap: 8px; justify-items: center; }
      canvas { max-width: 96vw; image-rendering: pixelated; border-radius: 8px; }
    </style>
  </head>
  <body>
    <div id="game"></div>
    <script type="module" src="./client/main.ts"></script>
  </body>
</html>
`;

files['vite.config.ts'] = `import { gameViteConfig } from '../../scripts/vite-game.ts';
import { GAME_CONFIG } from './game.config.ts';

export default gameViteConfig(new URL('.', import.meta.url), GAME_CONFIG);
`;

files['astrocade/build.json'] = `${JSON.stringify({ title: name, entry: 'client/game.ts', css: null, assets: null, bundle: 'src/game.js', voice: false }, null, 2)}
`;

files['astrocade/game.js'] = `// ${name} on Astrocade: the host calls window.run(mode).
import { startGame } from './src/game.js';

// The sandboxed iframe has no storage; the engine's tab registry uses localStorage.
(function memoryStorage() {
  try {
    window.localStorage.getItem('probe');
  } catch (e) {
    const mem = new Map();
    const storage = {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => { mem.set(k, String(v)); },
      removeItem: (k) => { mem.delete(k); },
      clear: () => { mem.clear(); },
      key: (i) => Array.from(mem.keys())[i] ?? null,
      get length() { return mem.size; },
    };
    try { Object.defineProperty(window, 'localStorage', { value: storage, configurable: true }); } catch (e2) { /* left as is */ }
  }
})();

let stop = null;
window.run = function run() {
  if (stop) stop();
  stop = startGame(document.getElementById('game'));
};
`;

files['astrocade/game_config.json'] = `{}
`;

files['astrocade/README.md'] = `# ${name}

A multiplayer game on micro-mmo-engine: everyone who opens it shares one realm.
Built with \`node scripts/build-astrocade.mjs games/${slug}\`.
`;

files['README.md'] = `# ${name}

Made with \`npm run new-game -- ${slug}\` on micro-mmo-engine. Read docs/MULTIPLAYER.md first.

\`\`\`sh
npx vite games/${slug} --port 3000                 # play; a second tab joins the same realm
npm test                                           # includes ${slug}.test.ts
npm run realm-check -- games/${slug}               # one realm, actions seen, late joiners in sync
node scripts/build-astrocade.mjs games/${slug}     # Astrocade build (voice off)
\`\`\`

- \`game.config.ts\` — name, realm, player, voice.
- \`game.ts\` — the map, the player template, the modules (\`movement\`, \`gathering\`, \`trading\`).
- \`client/game.ts\` — drawing and input; it sends commands and draws the projection.
- New mechanics: a module in \`rules/\` (commands with commit / predict, events with project / apply).

Checklist: every action others should see is a command → event; no networking code; tests and the
realm check pass.
`;

for (const [rel, content] of Object.entries(files)) {
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
console.log(`Created games/${slug} (${Object.keys(files).length} files): "${name}", realm ${slug}-v1.`);
console.log(`Next:\n  npx vite games/${slug} --port 3000\n  npm test\n  npm run realm-check -- games/${slug}`);

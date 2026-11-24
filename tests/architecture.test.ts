/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Architecture guards: the rules in AGENTS.md as tests that fail.
 *
 * (a) Only the engine's transport files may open connections (PeerJS, BroadcastChannel, WebRTC,
 *     WebSocket) or touch the microphone, and nothing outside the network may patch its internals.
 *     A game that does its own networking fails here instead of shipping.
 * (b) The engine never depends on a game.
 * (c) Games use the engine only through its package entry points (micro-mmo-engine[/server|client|
 *     voice|relay]), never its files.
 * (d) Every game in games/ is a valid defineGame definition with a realm check, and no two games
 *     share a realm or a channel prefix.
 * (e) docs/PROTOCOL.md names every envelope type and core protobuf field; the agent rules exist.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const RULES = 'See AGENTS.md: games use the engine for all networking and never patch it.';

/** Folders holding engine and game code. */
const SCAN_DIRS = ['packages', 'games'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'vendor', '.git']);
const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|html)$/;

/** The engine's transport: the only files allowed to open connections or use the microphone. */
const NETWORK = 'packages/engine/src/client/netcode/multiTabNetwork.ts';
const TRANSPORT_FILES = new Set([
  NETWORK,
  'packages/engine/src/client/audio/proximityVoice.ts',
  'packages/engine/src/server/onlineRelay.ts',
  'packages/engine/test/onlineRelay.test.ts',
]);
/** The network itself: the only file allowed to assign its own message-handling members. */
const NETWORK_FILES = new Set([NETWORK]);

const TRANSPORT_PATTERNS: Array<{ what: string; re: RegExp }> = [
  { what: 'a PeerJS import', re: /\bfrom\s*['"]peerjs['"]|\bimport\(\s*['"]peerjs['"]\s*\)|\brequire\(\s*['"]peerjs['"]\s*\)/ },
  { what: '`new Peer(`', re: /\bnew\s+(?:[\w$]+\.)?Peer\s*\(/ },
  { what: '`new BroadcastChannel(`', re: /\bnew\s+BroadcastChannel\s*\(/ },
  { what: 'RTCPeerConnection', re: /\bRTCPeerConnection\b/ },
  { what: '`new WebSocket(`', re: /\bnew\s+WebSocket\s*\(/ },
  { what: "an import of 'ws'", re: /\bfrom\s*['"]ws['"]/ },
  { what: 'getUserMedia', re: /\bgetUserMedia\b/ },
];
const PATCH_PATTERN = {
  what: 'patching the network (assigning handleMessage / broadcast / broadcastEverywhere / sendDirect)',
  re: /\.(handleMessage|broadcastEverywhere|broadcast|sendDirect|broadcastHello)\s*=(?!=)/,
};

function codeFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name));
      } else if (CODE.test(entry.name)) {
        out.push(path.relative(ROOT, path.join(dir, entry.name)).split(path.sep).join('/'));
      }
    }
  };
  for (const d of SCAN_DIRS) walk(path.join(ROOT, d));
  return out.sort();
}

function findings(file: string, patterns: Array<{ what: string; re: RegExp }>): string[] {
  const lines = fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n');
  const hits: string[] = [];
  lines.forEach((line, i) => {
    for (const p of patterns) if (p.re.test(line)) hits.push(`${file}:${i + 1}: ${p.what}`);
  });
  return hits;
}

test('the guard scans the code and recognises the transport (sanity check)', () => {
  const files = codeFiles();
  assert.ok(files.length > 20, `expected to scan the code, found ${files.length} files`);
  for (const f of TRANSPORT_FILES) assert.ok(files.includes(f), `${f} should exist and be scanned`);
  // the patterns must match the real transport, or the guard below proves nothing
  const own = findings(NETWORK, TRANSPORT_PATTERNS).join('\n');
  assert.match(own, /PeerJS import/);
  assert.match(own, /new Peer\(/);
  assert.match(own, /new BroadcastChannel\(/);
});

test('(a) no networking outside the engine transport', () => {
  const violations = codeFiles()
    .filter((f) => !TRANSPORT_FILES.has(f))
    .flatMap((f) => findings(f, TRANSPORT_PATTERNS));
  assert.deepEqual(
    violations,
    [],
    `Game code opens its own connections:\n  ${violations.join('\n  ')}\n${RULES}`,
  );
});

test('(a) nothing patches the network internals', () => {
  const violations = codeFiles()
    .filter((f) => !NETWORK_FILES.has(f))
    .flatMap((f) => findings(f, [PATCH_PATTERN]));
  assert.deepEqual(violations, [], `The network is patched from outside:\n  ${violations.join('\n  ')}\n${RULES}`);
});

// ---------------------------------------------------------------- (b) (c) dependency direction

const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)(['"])([^'"]+)\1/g;
const ENGINE_ENTRIES = new Set(['micro-mmo-engine', 'micro-mmo-engine/server', 'micro-mmo-engine/client', 'micro-mmo-engine/voice', 'micro-mmo-engine/relay']);

function imports(file: string): Array<{ spec: string; line: number }> {
  const out: Array<{ spec: string; line: number }> = [];
  fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n').forEach((text, i) => {
    for (const m of text.matchAll(SPECIFIER)) out.push({ spec: m[2], line: i + 1 });
  });
  return out;
}
const resolvesTo = (file: string, spec: string) => path.relative(ROOT, path.resolve(ROOT, path.dirname(file), spec)).split(path.sep).join('/');

test('(b) the engine never depends on a game', () => {
  const allowedPackages = new Set(['peerjs', 'protobufjs', 'ws']);
  const violations: string[] = [];
  for (const file of codeFiles().filter((f) => f.startsWith('packages/engine/'))) {
    for (const { spec, line } of imports(file)) {
      if (spec.startsWith('.')) {
        if (!resolvesTo(file, spec).startsWith('packages/engine/')) violations.push(`${file}:${line}: imports ${spec}`);
      } else if (!spec.startsWith('node:') && !allowedPackages.has(spec) && !ENGINE_ENTRIES.has(spec)) {
        violations.push(`${file}:${line}: imports ${spec}`);
      }
    }
  }
  assert.deepEqual(violations, [], `The engine must work for any game; it can't import one:\n  ${violations.join('\n  ')}`);
});

test('(c) games use the engine only through its package entry points', () => {
  const violations: string[] = [];
  for (const file of codeFiles().filter((f) => f.startsWith('games/'))) {
    for (const { spec, line } of imports(file)) {
      const deepPackage = spec.startsWith('micro-mmo-engine') && !ENGINE_ENTRIES.has(spec);
      const intoEngine = spec.startsWith('.') && resolvesTo(file, spec).startsWith('packages/');
      const intoOtherGame = spec.startsWith('.') && resolvesTo(file, spec).startsWith('games/') && resolvesTo(file, spec).split('/')[1] !== file.split('/')[1];
      if (deepPackage || intoEngine) violations.push(`${file}:${line}: imports ${spec} (use ${[...ENGINE_ENTRIES].join(', ')})`);
      if (intoOtherGame) violations.push(`${file}:${line}: imports another game's file ${spec}`);
    }
  }
  assert.deepEqual(violations, [], `Games import the engine by name, never its files:\n  ${violations.join('\n  ')}`);
});

// ---------------------------------------------------------------- (d) games

test('(d) every game is a valid definition with a realm check, in a realm of its own', async () => {
  const { validateGame } = await import('micro-mmo-engine');
  const games = fs.readdirSync(path.join(ROOT, 'games'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  assert.ok(games.length >= 2, 'the example games are in games/');
  const rooms = new Map<string, string>();
  const prefixes = new Map<string, string>();
  for (const slug of games) {
    const file = path.join(ROOT, 'games', slug, 'game.ts');
    assert.ok(fs.existsSync(file), `games/${slug} has no game.ts (a game is a defineGame definition)`);
    const mod = await import(file);
    const game = mod.default;
    assert.ok(game?.commands && game?.codec, `games/${slug}/game.ts must default-export the result of defineGame(...)`);
    assert.deepEqual(validateGame(game), [], `games/${slug} is not a valid game`);
    assert.ok(game.realmCheck?.expectEvent && typeof game.realmCheck.command === 'function', `games/${slug} needs a realmCheck (scripts/realm-check.mjs)`);
    assert.ok(game.events[game.realmCheck.expectEvent], `games/${slug}: realmCheck expects "${game.realmCheck.expectEvent}", which has no event rule`);
    const { defaultRoom, channelPrefix } = game.config.netcode;
    assert.ok(!rooms.has(defaultRoom), `games/${slug} and games/${rooms.get(defaultRoom)} share the realm "${defaultRoom}"`);
    assert.ok(!prefixes.has(channelPrefix), `games/${slug} and games/${prefixes.get(channelPrefix)} share the channel prefix "${channelPrefix}"`);
    rooms.set(defaultRoom, slug);
    prefixes.set(channelPrefix, slug);
  }
});

// ---------------------------------------------------------------- (e) docs and rules

test('(e) docs/PROTOCOL.md names every envelope type and core field', async () => {
  const doc = fs.readFileSync(path.join(ROOT, 'docs/PROTOCOL.md'), 'utf8');
  const network = fs.readFileSync(path.join(ROOT, NETWORK), 'utf8');
  const union = network.slice(network.indexOf('export type MultiTabMessage ='), network.indexOf('export type DistributiveOmit'));
  const envelopes = [...union.matchAll(/type: '([a-z_]+)'/g)].map((m) => m[1]);
  assert.ok(envelopes.length >= 10, 'found the envelope union');
  const { CORE_COMMAND_FIELDS, CORE_EVENT_FIELDS } = await import('micro-mmo-engine');
  const missing = [
    ...envelopes.filter((t) => !doc.includes(`\`${t}\``)).map((t) => `envelope ${t}`),
    ...[...CORE_COMMAND_FIELDS, ...CORE_EVENT_FIELDS].map(([name]) => name).filter((n) => !doc.includes(`\`${n}\``)).map((n) => `field ${n}`),
  ];
  assert.deepEqual([...new Set(missing)], [], 'docs/PROTOCOL.md is out of date with the engine');
});

test('(e) the agent rules are in place', () => {
  const agents = fs.readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8');
  assert.match(agents, /Never write networking/);
  assert.match(fs.readFileSync(path.join(ROOT, 'CLAUDE.md'), 'utf8'), /@AGENTS\.md/);
  for (const doc of ['docs/MULTIPLAYER.md', 'docs/PROTOCOL.md', 'packages/engine/README.md']) {
    assert.ok(fs.existsSync(path.join(ROOT, doc)), `${doc} is missing`);
  }
});

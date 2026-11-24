/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Architecture guards: the rules in AGENTS.md as tests that fail.
 *
 * (a) Only the engine's transport files may open connections (PeerJS, BroadcastChannel, WebRTC,
 *     WebSocket) or touch the microphone, and nothing outside the network may patch its internals.
 *     A game that does its own networking fails here instead of shipping.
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

#!/usr/bin/env node
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Builds a game (games/<slug>, or any folder laid out the same way) as an Astrocade multi-file
 * game, with the engine bundled in:
 *
 *   build/astrocade/<slug>/
 *     index.html                 the game's CSS (astrocade/build.json "css") and the #game mount point
 *     game.js                    from <game>/astrocade/game.js: window.run(mode)
 *     <bundle>                   the game's client + the engine as one readable ES module
 *     vendor/three.module.min.js three.js (when the game uses it)
 *     vendor/peerjs.min.js       PeerJS (the realm's WebRTC mesh)
 *     vendor/protobuf.min.js     protobufjs (the engine's Protocol Buffers)
 *     game_config.json, asset_map.json, README.md  from <game>/astrocade/
 *
 * <game>/astrocade/build.json: { title, entry, css, assets, bundle, voice }
 * With "voice": false the engine's proximity voice is replaced by a stub (Astrocade's rules
 * forbid sending a player's microphone audio to other players).
 *
 * Usage: node scripts/build-astrocade.mjs <gameDir> [outDir]
 */
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const gameDir = path.resolve(root, process.argv[2] || 'games/sunpatch-acres');
const slug = path.basename(gameDir);
const out = path.resolve(root, process.argv[3] || path.join('build/astrocade', slug));
const manifest = JSON.parse(fs.readFileSync(path.join(gameDir, 'astrocade/build.json'), 'utf8'));
const define = { 'process.env.NODE_ENV': '"production"' };

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, path.dirname(manifest.bundle)), { recursive: true });
fs.mkdirSync(path.join(out, 'vendor'), { recursive: true });

// ---- vendor libraries: minified ES modules next to the game code ----
const vendorPath = (file) => path.posix.relative(path.posix.dirname(manifest.bundle), `vendor/${file}`);
const VENDOR = {
  three: vendorPath('three.module.min.js'),
  peerjs: vendorPath('peerjs.min.js'),
  protobufjs: vendorPath('protobuf.min.js'),
};
const vendor = (contents, file) =>
  esbuild.build({
    stdin: { contents, resolveDir: root, loader: 'js' },
    outfile: path.join(out, 'vendor', file),
    bundle: true, format: 'esm', minify: true, target: 'es2020', legalComments: 'eof', define, logLevel: 'warning',
  });
await vendor("export { Peer } from 'peerjs';", 'peerjs.min.js');
await vendor("import protobuf from 'protobufjs';\nexport default protobuf;", 'protobuf.min.js');

// ---- game code + engine ----
const VOICE_STUB = `export class ProximityVoice {
  constructor() { throw new Error('Proximity voice is not part of this build'); }
}
export { isWithinVoiceRange, voiceGainForDistance, voicePanForOffset } from './shared/voice.ts';`;
let usesThree = false;
const plugin = {
  name: 'astrocade',
  setup(b) {
    b.onResolve({ filter: /^(three|peerjs|protobufjs)$/ }, (a) => {
      if (a.path === 'three') usesThree = true;
      return { path: VENDOR[a.path], external: true };
    });
    if (manifest.voice === false) {
      // the engine's voice entry (micro-mmo-engine/voice) becomes a stub
      b.onResolve({ filter: /^micro-mmo-engine\/voice$/ }, () => ({ path: path.join(root, 'packages/engine/src/voice.ts'), namespace: 'voice-off' }));
      b.onLoad({ filter: /.*/, namespace: 'voice-off' }, () => ({ contents: VOICE_STUB, loader: 'ts', resolveDir: path.join(root, 'packages/engine/src') }));
    }
  },
};
await esbuild.build({
  entryPoints: [path.join(gameDir, manifest.entry)],
  outfile: path.join(out, manifest.bundle),
  bundle: true, format: 'esm', minify: false, target: 'es2020', charset: 'utf8',
  define: { ...define, __ASTROCADE__: 'true' },
  plugins: [plugin],
  banner: {
    js: `// ${manifest.title} — the game's client and the micro-mmo engine in one ES module.\n`
      + '// Each "// games/..." or "// packages/engine/..." comment marks where a source module begins (see README.md).\n',
  },
  logLevel: 'warning',
});
if (usesThree) fs.copyFileSync(path.join(root, 'node_modules/three/build/three.module.min.js'), path.join(out, 'vendor/three.module.min.js'));

// ---- page, entry, config ----
const css = manifest.css ? fs.readFileSync(path.join(gameDir, manifest.css), 'utf8').trim() : '';
fs.writeFileSync(path.join(out, 'index.html'), `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<title>${manifest.title}</title>
<style>
${css}
</style>
</head>
<body>
<div id="game"></div>
<script type="module" src="./game.js"></script>
</body>
</html>
`);
for (const f of ['game.js', 'README.md', 'game_config.json']) {
  fs.copyFileSync(path.join(gameDir, 'astrocade', f), path.join(out, f));
}
if (manifest.assets) fs.copyFileSync(path.join(gameDir, manifest.assets), path.join(out, 'asset_map.json'));

const listed = ['index.html', 'game.js', manifest.bundle, ...fs.readdirSync(path.join(out, 'vendor')).map((f) => `vendor/${f}`)];
for (const f of listed) console.log(`${f.padEnd(28)} ${(fs.statSync(path.join(out, f)).size / 1024).toFixed(1)} KB`);
console.log(`Astrocade build of ${slug} ready in ${path.relative(root, out) || '.'}`);

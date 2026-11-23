#!/usr/bin/env node
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Builds Sunpatch Acres (the co-op farm in src/farm) as an Astrocade multi-file game:
 *
 *   build/astrocade/
 *     index.html                 UI styles (src/farm/farm.css) and the #game mount point
 *     game.js                    window.run(mode) → new App(mode)
 *     src/sunpatch.js            all game + netcode modules as one readable ES module
 *     vendor/three.module.min.js three.js r160
 *     vendor/peerjs.min.js       PeerJS (WebRTC data channels for co-op)
 *     vendor/protobuf.min.js     protobufjs minimal runtime (Writer/Reader only)
 *     game_config.json, asset_map.json, README.md
 *
 * Usage: npm run build:astrocade [-- <outDir>]
 */
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = path.resolve(root, process.argv[2] || 'build/astrocade');
const define = { 'process.env.NODE_ENV': '"production"' };

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'src'), { recursive: true });
fs.mkdirSync(path.join(out, 'vendor'), { recursive: true });

// ---- vendor libraries: minified ES modules next to the game code ----
fs.copyFileSync(path.join(root, 'node_modules/three/build/three.module.min.js'), path.join(out, 'vendor/three.module.min.js'));
const vendor = (contents, file) =>
  esbuild.build({
    stdin: { contents, resolveDir: root, loader: 'js' },
    outfile: path.join(out, 'vendor', file),
    bundle: true, format: 'esm', minify: true, target: 'es2020', legalComments: 'eof', define, logLevel: 'warning',
  });
await vendor("export { Peer } from 'peerjs';", 'peerjs.min.js');
await vendor("import protobuf from 'protobufjs/minimal.js';\nexport default protobuf;", 'protobuf.min.js');

// ---- game code ----
const VENDOR = {
  three: '../vendor/three.module.min.js',
  peerjs: '../vendor/peerjs.min.js',
  protobufjs: '../vendor/protobuf.min.js',
};
// The MMORPG template's protobuf schema is only MultiTabNetwork's default codec. The farm
// always passes its own codec (src/farm/net/codec.ts), so that schema — which needs the full
// reflection build of protobufjs — is left out of this bundle.
const PROTOCOL_STUB = `const unused = () => { throw new Error('Sunpatch Acres uses its own wire codec (src/farm/net/codec.ts)'); };
export const encodeCommand = unused, decodeCommand = unused, encodeEvent = unused, decodeEvent = unused;`;
const astrocade = {
  name: 'astrocade',
  setup(b) {
    b.onResolve({ filter: /^(three|peerjs|protobufjs)$/ }, (a) => ({ path: VENDOR[a.path], external: true }));
    b.onResolve({ filter: /shared\/protocol\/(protobufCodec|schema)\.ts$/ }, (a) => ({ path: a.path, namespace: 'protocol-stub' }));
    b.onLoad({ filter: /.*/, namespace: 'protocol-stub' }, () => ({ contents: PROTOCOL_STUB, loader: 'js' }));
  },
};
await esbuild.build({
  entryPoints: [path.join(root, 'src/farm/game/app.js')],
  outfile: path.join(out, 'src/sunpatch.js'),
  bundle: true, format: 'esm', minify: false, target: 'es2020', charset: 'utf8', define,
  plugins: [astrocade],
  banner: {
    js: '// Sunpatch Acres — game code and co-op netcode in one ES module.\n'
      + '// Each "// src/..." comment marks where a source module begins (see README.md).\n',
  },
  logLevel: 'warning',
});

// ---- page, entry, config ----
const css = fs.readFileSync(path.join(root, 'src/farm/farm.css'), 'utf8').trim();
fs.writeFileSync(path.join(out, 'index.html'), `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<title>Sunpatch Acres</title>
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
fs.copyFileSync(path.join(root, 'astrocade/game.js'), path.join(out, 'game.js'));
fs.copyFileSync(path.join(root, 'astrocade/README.md'), path.join(out, 'README.md'));
fs.copyFileSync(path.join(root, 'astrocade/game_config.json'), path.join(out, 'game_config.json'));
fs.copyFileSync(path.join(root, 'src/farm/assets.json'), path.join(out, 'asset_map.json'));

for (const f of ['index.html', 'game.js', 'src/sunpatch.js', 'vendor/three.module.min.js', 'vendor/peerjs.min.js', 'vendor/protobuf.min.js']) {
  console.log(`${f.padEnd(28)} ${(fs.statSync(path.join(out, f)).size / 1024).toFixed(1)} KB`);
}
console.log(`Astrocade build ready in ${path.relative(root, out) || '.'}`);

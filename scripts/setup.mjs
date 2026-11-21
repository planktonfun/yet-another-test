#!/usr/bin/env node
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Plug-and-play project setup for the Micro MMORPG template.
 *
 * Interactive (default):
 *   npm run setup
 *
 * Non-interactive (CI / scripting):
 *   node scripts/setup.mjs --name "My Game" --realm "MY REALM" --slug my-game --accent "#22d3ee"
 *
 * What it does:
 *   1. Updates src/config/game.config.ts  (the single source of truth)
 *   2. Updates template.config.json       (JSON mirror for tooling)
 *   3. Updates index.html <title> + meta  (browser tab / social cards)
 *   4. Updates package.json name/description
 *   5. Updates server.ts log line + vite plugin name
 *
 * It never touches gameplay code (spells/items/map/recipes). See
 * TEMPLATE_GUIDE.md for how to customize those.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// ── Parse CLI flags ──────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i !== -1 ? args[i + 1] : undefined;
};

const slugify = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'my-game';

// ── Load current values ──────────────────────────────────────────────────────
const pkgPath = join(root, 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));

const tplPath = join(root, 'template.config.json');
const tpl = JSON.parse(readFileSync(tplPath, 'utf8'));

const configPath = join(root, 'src/config/game.config.ts');
let configSrc = readFileSync(configPath, 'utf8');

const htmlPath = join(root, 'index.html');
let htmlSrc = readFileSync(htmlPath, 'utf8');

const defaults = {
  name: tpl.game?.name ?? 'Aetheria',
  title: tpl.game?.title ?? 'Aetheria: Micro MMORPG Sandbox',
  tagline: tpl.game?.tagline ?? 'Micro MMORPG Sandbox',
  realm: tpl.game?.realmName ?? 'AETHERIA PRIME',
  slug: tpl.name ?? 'micro-mmorpg-template',
  accent: tpl.theme?.accent ?? '#22d3ee',
  room: tpl.netcode?.defaultRoom ?? 'aetheria-realm-v1',
};

async function ask(rl, question, fallback) {
  const answer = await new Promise((resolve) => rl.question(`${question} [${fallback}]: `, resolve));
  return answer.trim() || fallback;
}

let values;
if (args.length === 0) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  console.log('\n🎮 Micro MMORPG Template — Setup\n');
  console.log('Press Enter to keep the current value.\n');
  values = {
    name: await ask(rl, 'Game name', defaults.name),
    title: await ask(rl, 'Full title (browser tab)', defaults.title),
    tagline: await ask(rl, 'Tagline', defaults.tagline),
    realm: await ask(rl, 'Realm name (uppercase)', defaults.realm),
    slug: await ask(rl, 'Project slug (package name)', defaults.slug),
    accent: await ask(rl, 'Accent color (hex)', defaults.accent),
    room: await ask(rl, 'Default multiplayer room', defaults.room),
  };
  rl.close();
} else {
  values = {
    name: flag('name') ?? defaults.name,
    title: flag('title') ?? defaults.title,
    tagline: flag('tagline') ?? defaults.tagline,
    realm: flag('realm') ?? defaults.realm,
    slug: flag('slug') ?? slugify(flag('name') ?? defaults.name),
    accent: flag('accent') ?? defaults.accent,
    room: flag('room') ?? defaults.room,
  };
}

const { name, title, tagline, realm, slug, accent, room } = values;
const roomSlug = room.toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 24) || 'my-realm-v1';
const channelPrefix = slugify(name).replace(/-/g, '_').slice(0, 16) || 'game';

// ── 1. src/config/game.config.ts ─────────────────────────────────────────────
// Replace the literal values in-place so comments/formatting survive.
const replaceIn = (src, pattern, replacement) => {
  if (!pattern.test(src)) throw new Error(`Could not find pattern in game.config.ts: ${pattern}`);
  return src.replace(pattern, replacement);
};

configSrc = replaceIn(configSrc, /name: '[^']*',\n(\s*\/\*\* Full title)/, `name: '${name}',\n$1`);
configSrc = replaceIn(configSrc, /title: '[^']*',/, `title: '${title}',`);
configSrc = replaceIn(configSrc, /tagline: '[^']*',/, `tagline: '${tagline}',`);
configSrc = replaceIn(configSrc, /realmName: '[^']*',/, `realmName: '${realm}',`);
configSrc = replaceIn(configSrc, /slug: '[^']*',/, `slug: '${slug}',`);
configSrc = replaceIn(configSrc, /accent: '[^']*',/, `accent: '${accent}',`);
configSrc = replaceIn(configSrc, /defaultRoom: '[^']*',/, `defaultRoom: '${roomSlug}',`);
configSrc = replaceIn(configSrc, /channelPrefix: '[^']*',/, `channelPrefix: '${channelPrefix}',`);
writeFileSync(configPath, configSrc);
console.log('✓ src/config/game.config.ts');

// ── 2. template.config.json ──────────────────────────────────────────────────
tpl.name = slug;
tpl.game = { name, title, tagline, realmName: realm };
tpl.theme = { ...tpl.theme, accent };
tpl.netcode = { defaultRoom: roomSlug, channelPrefix };
writeFileSync(tplPath, JSON.stringify(tpl, null, 2) + '\n');
console.log('✓ template.config.json');

// ── 3. index.html ────────────────────────────────────────────────────────────
htmlSrc = htmlSrc.replace(/<title>.*?<\/title>/, `<title>${title}</title>`);
htmlSrc = htmlSrc.replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${title}$2`);
htmlSrc = htmlSrc.replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${tpl.description ?? title}$2`);
htmlSrc = htmlSrc.replace(/(<meta name="description" content=")[^"]*(")/, `$1${tpl.description ?? title}$2`);
writeFileSync(htmlPath, htmlSrc);
console.log('✓ index.html');

// ── 4. package.json ──────────────────────────────────────────────────────────
pkg.name = slug;
pkg.description = tpl.description;
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
console.log('✓ package.json');

// ── 5. server.ts + vite.config.ts ────────────────────────────────────────────
// Both are config-driven (they read GAME_CONFIG), so no patching needed here.
console.log('✓ server.ts + vite.config.ts (config-driven, no changes needed)');

console.log(`\n🎉 Done! Your game is now "${name}".`);
console.log('   Next: npm run dev  →  open http://localhost:3000');
console.log('   Customize gameplay in src/shared/domain/ (see TEMPLATE_GUIDE.md).\n');

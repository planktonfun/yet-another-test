/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  GAME CONFIG — the ONE file you edit to make this template yours.
 * ─────────────────────────────────────────────────────────────────────────────
 *  Everything brandable lives here: game name, realm, tagline, server defaults,
 *  player starting stats, and netcode room. Change these values, rebuild, done.
 *
 *  Quick customization map (see TEMPLATE_GUIDE.md for the full walkthrough):
 *    • Branding / title / realm ......... this file  →  `game`
 *    • Accent colors / theme ............ this file  →  `theme`
 *    • Server port + WebSocket path ..... this file  →  `server`
 *    • Player HP/MP/speed/spawn ......... this file  →  `player`
 *    • Proximity chat range / limits .... this file  →  `chat`
 *    • Map size / tiles / nodes ......... src/shared/domain/map.ts
 *    • Spells ........................... src/shared/domain/spells.ts
 *    • Items ............................ src/shared/domain/items.ts
 *    • Crafting recipes ................. src/shared/domain/recipes.ts
 *
 *  Tip: run `npm run setup` to fill this in interactively — it writes this
 *  file, `template.config.json`, `index.html`, and `package.json` for you.
 */

export const GAME_CONFIG = {
  game: {
    /** Display name shown on the title screen, HUD, and browser tab. */
    name: 'Aetheria',
    /** Full title used in <title> and meta tags. */
    title: 'Aetheria: Micro MMORPG Sandbox',
    /** Short subtitle under the title lockup. */
    tagline: 'Micro MMORPG Sandbox',
    /** One-line description used in meta tags and docs. */
    description:
      'Retro pixel MMORPG sandbox featuring commit-first event-sourcing, optimistic client prediction, pure timestamp spell casting, and ECS binary state serialization.',
    /** Realm name shown in the title-screen status pill. */
    realmName: 'AETHERIA PRIME',
    /** Package / project slug (mirrors template.config.json + package.json). */
    slug: 'micro-mmorpg-template',
  },

  theme: {
    /** Primary accent (hex) — used for glows and highlights. */
    accent: '#22d3ee',
    /** Secondary accent (hex). */
    accentSecondary: '#3b82f6',
    /** Page background (hex). */
    background: '#0a0c10',
  },

  server: {
    /** Production server port (override with PORT env var). */
    port: 3000,
    /** WebSocket relay path for internet multiplayer. */
    wsPath: '/realtime',
  },

  player: {
    /** Spawn tile. Must be walkable in src/shared/domain/map.ts. */
    startX: 15,
    startY: 12,
    /** Movement speed in tiles/second. */
    speed: 4.2,
    maxHp: 100,
    maxMp: 100,
    /** Mana regenerated per second (projected from timestamps, no timers). */
    manaRegenPerSec: 5,
    /** Inventory slots per player. */
    inventorySlots: 16,
  },

  netcode: {
    /** Default multiplayer room. Override per-URL with ?room=your-room. */
    defaultRoom: 'aetheria-realm-v1',
    /** Prefix for BroadcastChannel / localStorage keys. Keep unique per game. */
    channelPrefix: 'aetheria',
    /** Simulated network latency in ms (PredictionEngine default). */
    defaultPingMs: 120,
  },

  chat: {
    /** Whether proximity chat starts enabled (players can toggle it with [C]). */
    enabledByDefault: true,
    /** Max distance (in tiles) between speaker and listener for a message to be heard. */
    proximityRadius: 8,
    /** Max characters per message. */
    maxMessageLength: 120,
    /** How long a speech bubble stays above a speaker's head (ms). */
    bubbleDurationMs: 5000,
    /** How many messages the chat log keeps. */
    historySize: 40,
    /** Minimum gap between messages from one player (ms) — basic spam guard. */
    minSendIntervalMs: 400,
  },
} as const;

export type GameConfig = typeof GAME_CONFIG;

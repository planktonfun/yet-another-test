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
 *    • Proximity voice chat range ....... this file  →  `voice`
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
    name: 'Sunpatch Acres',
    /** Full title used in <title> and meta tags. */
    title: 'Sunpatch Acres: Co-op Farming Realm',
    /** Short subtitle under the title lockup. */
    tagline: 'Cozy co-op farming realm',
    /** One-line description used in meta tags and docs. */
    description:
      'Retro pixel MMORPG sandbox featuring commit-first event-sourcing, optimistic client prediction, pure timestamp spell casting, and ECS binary state serialization.',
    /** Realm name shown in the title-screen status pill. */
    realmName: 'SUNPATCH ACRES',
    /** Package / project slug (mirrors template.config.json + package.json). */
    slug: 'sunpatch-acres',
  },

  theme: {
    /** Primary accent (hex) — used for glows and highlights. */
    accent: '#6dbb4a',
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
    /** Spawn tile: just below the farmhouse door. Must be walkable in src/shared/domain/map.ts. */
    startX: 6,
    startY: 8,
    /** Every player is a farmer (the network picks `appearance.classType` from this list). */
    classes: ['farmer'],
    /** Movement speed in tiles/second. */
    speed: 4.2,
    maxHp: 100,
    /** Energy: farming actions spend it, food restores it (the template's mana component). */
    maxMp: 100,
    /** Energy regenerated per second (projected from timestamps, no timers). */
    manaRegenPerSec: 0.5,
    /** Inventory slots per farmer. */
    inventorySlots: 24,
    /** What every farmer arrives with. */
    startingInventory: [
      { itemId: 'gold', quantity: 300 },
      { itemId: 'turnip_seed', quantity: 10 },
      { itemId: 'carrot_seed', quantity: 5 },
    ],
  },

  netcode: {
    /** Default multiplayer room. Override per-URL with ?room=your-room. */
    defaultRoom: 'sunpatch-acres-v1',
    /** Prefix for BroadcastChannel / localStorage keys. Keep unique per game. */
    channelPrefix: 'sunpatch_acres',
    /** Simulated network latency in ms (PredictionEngine default). */
    defaultPingMs: 120,
    /**
     * PeerJS signaling server used to set up the WebRTC mesh (game data + voice).
     * `null` uses the free public PeerJS cloud. For production, run your own
     * (`npx peerjs --port 9000`) and set e.g. { host: 'peer.example.com', port: 443, path: '/', secure: true }.
     */
    peerServer: null as null | { host: string; port: number; path: string; secure: boolean },
  },

  voice: {
    /** Voice starts off: joining needs a click/keypress so the browser can ask for the mic. */
    enabledByDefault: false,
    /** Players farther than this (in tiles) can't hear each other at all. */
    proximityRadius: 10,
    /** Within this distance (tiles) you hear someone at full volume. */
    fullVolumeRadius: 2,
    /** Pan voices left/right based on where the speaker stands relative to you. */
    spatialPanning: true,
  },
} as const;

export type GameConfig = typeof GAME_CONFIG;

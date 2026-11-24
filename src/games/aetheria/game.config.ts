/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  GAME CONFIG — Aetheria, the example game: the ONE file you edit to re-skin it.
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
 *    • Map size / tiles / nodes ......... games/aetheria/domain/map.ts
 *    • Spells ........................... games/aetheria/domain/spells.ts
 *    • Items ............................ games/aetheria/domain/items.ts
 *    • Crafting recipes ................. games/aetheria/domain/recipes.ts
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
    /** Spawn tile. Must be walkable in domain/map.ts. */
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
    /** Classes a new player is given at random (appearance.classType). */
    classes: ['mage', 'knight', 'ranger', 'artisan'],
  },

  netcode: {
    /** Default multiplayer room. Override per-URL with ?room=your-room. */
    defaultRoom: 'aetheria-realm-v1',
    /** Prefix for BroadcastChannel / localStorage keys. Keep unique per game. */
    channelPrefix: 'aetheria',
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

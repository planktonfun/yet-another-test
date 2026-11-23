# Micro MMORPG Template

A plug-and-play retro pixel MMORPG you can make your own in minutes. Built with **commit-first event sourcing**, **optimistic client prediction**, **Protocol Buffers** netcode, and an **ECS with binary state serialization** — all rendered on a `<canvas>` with zero image assets and Web Audio synth SFX.

> Ships with a fully playable reference game, *Aetheria: Micro MMORPG Sandbox*. Run it, then re-skin it as your own.

## Quick start

**Prerequisites:** Node.js 18+

```sh
npm install        # add --legacy-peer-deps if your npm is strict about peers
npm run dev        # → http://localhost:3000
```

Walk with WASD / click, cast with 1–5, gather with E, forge/inventory/trader panels in the HUD. Press V (or the VOICE button) to join **proximity voice chat**: you hear other players louder the closer their character is, panned left/right, and not at all beyond `GAME_CONFIG.voice.proximityRadius` tiles. Voice needs a microphone, P2P online, and HTTPS (or localhost).

## Make it yours

```sh
npm run setup      # interactive: name, title, realm, colors, rooms → rewrites config files
```

Then edit gameplay data in `src/shared/domain/` — map, spells, items, recipes. See **[TEMPLATE_GUIDE.md](TEMPLATE_GUIDE.md)** for the full customization walkthrough.

## Production

```sh
npm run build
npm start          # serves dist/ + WebSocket relay on $PORT (default 3000)
```

Deployments must run the Node process and allow WebSocket upgrades at `/realtime` (use HTTPS/WSS). Static-only hosting works for solo play but not the multiplayer relay.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server + online relay on :3000 |
| `npm run build` | Production client build → `dist/` |
| `npm start` | Production server (static + WS relay) |
| `npm run setup` | Interactive template customization |
| `npm run typecheck` / `lint` | `tsc --noEmit` |
| `npm test` | Node test runner (ECS, projector, relay, farm netcode) |
| `npm run build:astrocade` | Sunpatch Acres as an Astrocade multi-file game → `build/astrocade/` |

## Architecture

- **Commit-first / event-sourced** — the authoritative engine appends timestamped events to an `EventStore`; UI is a pure projection (`src/shared/ecs/projector.ts`). Zero server-side cooldown/mana timers.
- **Optimistic prediction** — the client renders immediately and reconciles against server events (`src/client/netcode/predictionEngine.ts`).
- **Protobuf wire format** — commands/events schema in `src/shared/protocol/schema.ts`, encoded in `protobufCodec.ts`; state snapshots use the ECS binary serializer (`src/shared/ecs/binarySerializer.ts`).
- **Multiplayer** — local tabs sync over `BroadcastChannel`; remote players via PeerJS WebRTC P2P plus a WebSocket presence/relay at `/realtime` (`src/server/onlineRelay.ts`).
- **Rendering** — procedural 16×20 sprites + tile renderer (`src/client/canvas/`); no binary assets.

## Second game: Sunpatch Acres (co-op farm)

`src/farm` is a cozy three.js farming game whose co-op runs on this template's netcode. Play it at
`http://localhost:3000/farm.html` (`npm run dev`); open a second tab with `?slot=b`, pick
**Join a Friend** and enter the first tab's farm code to farm together.

- **Transport:** `MultiTabNetwork` with options for a room, a channel prefix, a pluggable wire codec
  and a join-only role (visiting farmers never take over the farm).
- **Authority:** the farm's owner validates every command with deterministic rules
  (`src/farm/sim/rules.js`) and commits it to the generic `EventStore` as a seeded event; replicas
  apply the same events in order (`src/farm/net/authority.ts`).
- **Prediction:** `src/farm/net/session.ts` follows the `PredictionEngine` pattern — pending commands
  applied at once, reconciliation on committed events, rollback on rejection — plus interpolated
  movement paths, clock sync, join snapshots and a shared night.
- **Wire format:** Protocol Buffers through protobufjs `Writer`/`Reader` (`src/farm/net/codec.ts`),
  with no runtime code generation, so it also runs in sandboxed iframes.

`npm run build:astrocade` packages it for Astrocade, where co-op uses PeerJS through the public
broker. See `astrocade/README.md` for gameplay and the code map.

## Multiplayer caveats

This is a prototype relay: the WebSocket server relays messages, while the browser elected as realm leader validates commands and publishes events. No accounts, no anti-cheat. Put a real authoritative server in front of it before shipping anything competitive.

## License

MIT — see [LICENSE](LICENSE).

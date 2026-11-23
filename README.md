# Sunpatch Acres — a co-op farming realm on the Micro MMORPG Template

A cozy three.js farming game that every player shares, built on the Micro MMORPG template: **commit-first event sourcing**, **optimistic client prediction**, **Protocol Buffers** netcode and an **ECS with binary state serialization**. Everyone who opens the game lands in the same realm and sees every other farmer till, water, plant, harvest, chop and mine as it happens.

> This branch re-skins the template's reference game (*Aetheria*) into *Sunpatch Acres*, following [TEMPLATE_GUIDE.md](TEMPLATE_GUIDE.md): new domain data, farm commands added at the engine's extension points, and a three.js client in place of the 2D canvas client. The netcode transport (`MultiTabNetwork`, `EventStore`) is unchanged.

## Quick start

**Prerequisites:** Node.js 18+

```sh
npm install        # add --legacy-peer-deps if your npm is strict about peers
npm run dev        # → http://localhost:3000
```

Walk with WASD / arrows / the thumb-stick or tap a tile, work the tile in front with Space / E or the big button, pick tools with 1–5. Open a second tab (`?slot=b` keeps its settings separate) to farm alongside yourself in the same realm; add `?room=<name>` to start a separate realm.

Press V (or the microphone button under the clock) to join **proximity voice chat** — the template's `ProximityVoice` over the same PeerJS mesh: you hear other farmers louder the closer they stand, panned left/right, and not at all beyond `GAME_CONFIG.voice.proximityRadius` tiles. Talking farmers get a green ring and a mic on their name tag. Voice needs a microphone, P2P online, and HTTPS (or localhost).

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
| `npm test` | Node test runner (ECS, projector, relay, farming) |
| `npm run build:astrocade` | Sunpatch Acres as an Astrocade multi-file game → `build/astrocade/` |

## Architecture

- **Commit-first / event-sourced** — the authoritative engine appends timestamped events to an `EventStore`; UI is a pure projection (`src/shared/ecs/projector.ts`). Zero server-side cooldown/mana timers.
- **Optimistic prediction** — the client renders immediately and reconciles against server events (`src/client/netcode/predictionEngine.ts`).
- **Protobuf wire format** — commands/events schema in `src/shared/protocol/schema.ts`, encoded in `protobufCodec.ts`; state snapshots use the ECS binary serializer (`src/shared/ecs/binarySerializer.ts`).
- **Multiplayer** — local tabs sync over `BroadcastChannel`; remote players via PeerJS WebRTC P2P plus a WebSocket presence/relay at `/realtime` (`src/server/onlineRelay.ts`).
- **Rendering** — three.js with procedural low-poly models (`src/client/three/`); the template's 2D canvas renderer was replaced.

## How the farm uses the template

- **Realm:** `PredictionEngine` creates `MultiTabNetwork`, which joins `GAME_CONFIG.netcode.defaultRoom` (`sunpatch-acres-v1`) — every player is in the same farm automatically; the leader's `StatelessServerEngine` is the authority.
- **Domain** (`src/shared/domain`): the farm map (trees, rocks, weeds and branches are resource nodes that regrow; farmhouse, shipping bin, stall, well and workbench are workstations), crops, items with energy effects, recipes, and the realm calendar (`farming.ts`).
- **Protocol** (`schema.ts`): `till` / `water` / `plant` / `harvest` / `ship` / `buy` commands and their `*_committed` events — no new wire fields.
- **Engine** (`statelessEngine.ts`): validates farm commands against the projection and commits them as timed events (`startedAt` + `durationMs`), like `gather_committed`.
- **Projector** (`projector.ts`): folds farm plots, the farmer's swing (`activeAction`, visible to everyone like `activeGather`), item effects and shipping payouts at dawn — pure functions of events and `now`.
- **Prediction** (`predictionEngine.ts`): optimistic farm swings, event→command confirmation, and other farmers' committed actions replayed on every client.
- **Client** (`src/client/three`): the three.js renderer, UI and input, driven like the old `GameView`: `sendCommand`, `updateSimulation`, `server.getCurrentState(now)`, and `onEventReceived` for every farmer's actions.

`npm run build:astrocade` packages it as an Astrocade multi-file game (see `astrocade/README.md`).

## Multiplayer caveats

This is a prototype relay: the WebSocket server relays messages, while the browser elected as realm leader validates commands and publishes events. No accounts, no anti-cheat. Put a real authoritative server in front of it before shipping anything competitive.

## License

MIT — see [LICENSE](LICENSE).

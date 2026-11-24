# micro-mmo — a multiplayer engine and the games built on it

This repo is the reference for multiplayer in every game made with it:

- **`packages/engine`** — `micro-mmo-engine`, the engine: one shared realm per game (everyone joins
  automatically), an authority that commits timestamped events, a pure projection every client runs,
  client prediction with rollback, Protocol Buffers on the wire, a PeerJS mesh + BroadcastChannel
  transport, and proximity voice.
- **`games/`** — games built on it:
  - `games/aetheria` — Aetheria, the example micro-MMORPG (React + canvas): spells, combat, forge, trade.
  - `games/sunpatch-acres` — Sunpatch Acres, a co-op three.js farm (also published to Astrocade).

> **Making a game? Read [AGENTS.md](AGENTS.md) and [docs/MULTIPLAYER.md](docs/MULTIPLAYER.md) first.**
> A game is a `defineGame({...})` definition plus a client. It never contains networking, never
> edits the engine, and never replaces another game. The tests and the realm check enforce this.

## Quick start

Node.js 18+ (22 recommended).

```sh
npm install
npm run dev            # Aetheria      → http://localhost:3000
npm run dev:sunpatch   # Sunpatch Acres → http://localhost:3000
```

Open a second tab: it joins the same realm. `?room=<name>` joins a private realm, `?autostart=1`
skips the title screen.

## Make a new game

```sh
npm run new-game -- my-game          # games/my-game, already wired to the engine
npx vite games/my-game --port 3000
npm run realm-check -- games/my-game
```

## Commands

| Command | What it does |
|---|---|
| `npm run dev` / `dev:sunpatch` | Dev server for a game (Vite + the WebSocket relay) |
| `npm run build` / `build:aetheria` / `build:sunpatch` | Production builds → `dist/<game>/` |
| `npm start` / `start:sunpatch` | Production server: `dist/<game>` + the relay (`PORT`, default 3000) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Engine tests, every game's tests, and the architecture guards (`tests/architecture.test.ts`) |
| `npm run realm-check -- games/<slug>` | Three browser pages: one realm, other players see your actions, late joiners in sync |
| `npm run new-game -- <slug>` | Scaffold a new game in `games/<slug>` |
| `npm run build:astrocade` | Sunpatch Acres as an Astrocade multi-file game (`node scripts/build-astrocade.mjs games/<slug>` for any game) |

## Layout

```
AGENTS.md, CLAUDE.md     the rules for anyone (or any agent) working here
docs/MULTIPLAYER.md      guidelines: how a game uses the engine, the life of an action, anti-patterns, platforms
docs/PROTOCOL.md         the wire protocol: envelopes, leadership, sync, protobuf fields, time
packages/engine/         micro-mmo-engine (API: packages/engine/README.md)
games/<slug>/            game.config.ts, game.ts (defineGame), domain/, rules/, client/, tests
scripts/                 new-game, realm-check, build-astrocade, the per-game Vite config
tests/                   architecture guards
```

## Multiplayer caveats

The realm's authority runs in the leader's browser (the PeerJS host, or the earliest member), and
there are no accounts or anti-cheat. That fits cooperative games; put a real server-side authority in
front of anything competitive. The realm lives as long as someone is in it.

## License

MIT — see [LICENSE](LICENSE).

# Rules for coding agents (and people) working with this repo

This repo is the **multiplayer engine** and the reference (guidelines and protocol) for every game
built on it. Games use the engine as it is. They never copy it, rewrite it, or work around it.

**Before any multiplayer work, read [docs/MULTIPLAYER.md](docs/MULTIPLAYER.md)** (how a game uses the
engine) and, when you need the wire details, [docs/PROTOCOL.md](docs/PROTOCOL.md). The engine's API is
[packages/engine/README.md](packages/engine/README.md).

- The engine is the `micro-mmo-engine` package in `packages/engine`. Games import it by name:
  `micro-mmo-engine` (defineGame, built-in rules, ECS, protocol), `micro-mmo-engine/server` (the realm
  authority), `micro-mmo-engine/client` (prediction and the network), `micro-mmo-engine/voice`
  (proximity voice), `micro-mmo-engine/relay` (Node relay).
- Games live in `games/<slug>`: `games/aetheria` (the example RPG) and `games/sunpatch-acres` (the
  co-op farm). A new one starts with `npm run new-game -- <slug>`.

## The rules

1. **Never write networking for a game.** No PeerJS or `new Peer`, no BroadcastChannel, WebSocket or
   WebRTC code, no host or join codes, no lobbies, and no sync loops or state broadcasts of your own.
   Use the engine: a command goes through `PredictionEngine.sendCommand` to the realm leader's
   `StatelessServerEngine`, becomes a committed event, and `projectState` applies it on every client.
2. **One realm.** Every player joins the game's `config.netcode.defaultRoom` automatically. No codes and
   no hosting unless the user asks for them.
3. **Other players must see actions, not just movement.** Every gameplay action is a command whose
   committed (timed) event is projected into state that every client renders (`activeAction`,
   `activeGather`, world state). No actions that only happen on one client, and no syncing positions
   only.
4. **A game plugs in through `defineGame`** (`games/<slug>/game.ts`): its config, map, starting
   entities, world state and rule modules (`commands` with commit / predict / precheck, `events` with
   project / apply, `tick`). Don't change the engine to fit one game. If the engine is missing an
   extension point every game could use, add a generic one with a test, in its own commit, and tell
   the user.
5. **Never delete or overwrite another game.** A new game is a new folder (`npm run new-game`).
6. **Messages between players that don't go through the authority** (chat, emotes) use
   `multiTab.channel(name)` (`send` / `on`). Never patch the network's internals (`handleMessage`,
   `broadcastEverywhere`, …).
7. **Voice is the engine's `ProximityVoice`.** Builds for platforms that forbid sending microphone
   audio (Astrocade) leave it out (`"voice": false` in `astrocade/build.json`).
8. **Astrocade:** build with `node scripts/build-astrocade.mjs games/<slug>`. Some Astrocade drafts have
   Astrocade-only add-ons that are deliberately not in this repo (Sunpatch Acres has a chat). Pull the
   draft and keep them when you re-upload.
9. **Done means** `npm run typecheck && npm test` pass, plus `npm run realm-check -- games/<slug>` for
   anything that touches gameplay or the engine. `tests/architecture.test.ts` fails when game code
   opens its own connections, patches the network, imports engine files instead of the package,
   shares another game's realm, or when the protocol doc falls behind the engine.

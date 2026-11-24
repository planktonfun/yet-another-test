# Rules for coding agents (and people) working with this repo

This repo is the **multiplayer engine** and the reference (guidelines and protocol) for every game
built on it. Games use it as it is. They never copy it, rewrite it, or work around it.

The engine today:

| Part | File |
|---|---|
| Transport: PeerJS WebRTC mesh between devices + BroadcastChannel between tabs | `src/client/netcode/multiTabNetwork.ts` |
| Client prediction, rollback, the leader's command execution | `src/client/netcode/predictionEngine.ts` |
| Authority: validates commands, commits timestamped events | `src/server/statelessEngine.ts`, `src/server/eventStore.ts` |
| Pure projection of events into state (`projectState`) | `src/shared/ecs/projector.ts` |
| Wire format (Protocol Buffers) and ECS snapshots | `src/shared/protocol/`, `src/shared/ecs/` |
| Proximity voice chat | `src/client/audio/proximityVoice.ts` |
| The plug-in API (`defineGame`) and built-in rules (movement, gathering, crafting, trading) | `src/shared/game/`, `src/shared/rules/` |
| WebSocket relay (Node server) | `src/server/onlineRelay.ts` |

## The rules

1. **Never write networking for a game.** No PeerJS or `new Peer`, no BroadcastChannel, WebSocket or
   WebRTC code, no host or join codes, no lobbies, and no sync loops or state broadcasts of your own.
   Use the engine: a command goes through `PredictionEngine.sendCommand` to the realm leader's
   `StatelessServerEngine`, becomes a committed event, and `projectState` applies it on every client.
2. **One realm.** Every player joins the game's `config.netcode.defaultRoom` automatically. No codes and no
   hosting unless the user asks for them.
3. **Other players must see actions, not just movement.** Every gameplay action is a command whose
   committed (timed) event is projected into state that every client renders (`activeAction`,
   `activeGather`, world state). No actions that only happen on one client, and no syncing positions
   only.
4. **A game plugs in through `defineGame`** (`src/games/<name>/game.ts`): its config, map, starting
   entities, world state and rule modules (`commands` with commit / predict / precheck, `events` with
   project / apply, `tick`). Don't change the engine to fit one game. If the engine is missing an
   extension point, add a generic one with a test, in its own commit, and tell the user.
5. **Never delete or overwrite another game.** A new game is added next to the existing ones.
6. **Messages between players that don't go through the authority** (chat, emotes) use
   `multiTab.channel(name)` (`send` / `on`). Never patch the network's internals (`handleMessage`,
   `broadcastEverywhere`, …).
7. **Voice is the engine's `ProximityVoice`.** Builds for platforms that forbid sending microphone
   audio (Astrocade) leave it out with the voice stub in `scripts/build-astrocade.mjs`.
8. **Astrocade:** build with `npm run build:astrocade`. Some Astrocade drafts have Astrocade-only
   add-ons that are deliberately not in this repo (Sunpatch Acres has a chat). Pull the draft and keep
   them when you re-upload.
9. **Done means** `npm run typecheck && npm test` pass. `tests/architecture.test.ts` fails when game
   code opens its own connections or patches the network.

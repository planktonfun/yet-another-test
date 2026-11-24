# micro-mmo-engine

The multiplayer engine every game in this repo is built on: one shared realm per game, an
authority that commits timestamped events, a pure projection every client runs, client prediction
with rollback, Protocol Buffers on the wire, a PeerJS mesh + BroadcastChannel transport, and
proximity voice. Games plug in with `defineGame`; they never contain networking.

Guidelines: [docs/MULTIPLAYER.md](../../docs/MULTIPLAYER.md) · wire protocol:
[docs/PROTOCOL.md](../../docs/PROTOCOL.md). The package ships TypeScript source; bundle it with Vite
or esbuild (both games do).

## Entry points

| Import | What |
|---|---|
| `micro-mmo-engine` | `defineGame`, `validateGame`, the built-in modules, helpers, ECS types, `projectState`, the protocol and codecs, voice math |
| `micro-mmo-engine/server` | `StatelessServerEngine`, `EventStore` — the realm authority (runs in the leader's browser, and in Node for tests) |
| `micro-mmo-engine/client` | `PredictionEngine`, `MultiTabNetwork` |
| `micro-mmo-engine/voice` | `ProximityVoice` (browser) |
| `micro-mmo-engine/relay` | `attachOnlineRelay(httpServer)` — optional WebSocket relay (Node) |

## `defineGame(definition)` → `Game`

| Field | |
|---|---|
| `config` | `game { name, slug }`, `netcode { defaultRoom, channelPrefix, defaultPingMs, peerServer }`, `player { startX, startY, classes? }`, `voice { enabledByDefault, proximityRadius, fullVolumeRadius, spatialPanning }` (games add their own keys) |
| `map` | `{ create(): M, isWalkable(map, x, y) }`; `M` has `resourceNodes` |
| `initialEntities()` | the realm's starting entities; `[0]` (id 1) is the template every player is copied from |
| `world?` | `{ init(): W }` — state beyond entities, in `ProjectedState.world` |
| `protocol?` | `{ command?, event? }` extra fields `{ name: { id: 100…9999, type } }` |
| `modules` | rule modules, in order (built-ins and the game's) |
| `createBot?(id, name)` | a simulated player for `spawnSimulatedPeer` |
| `realmCheck?` | `{ command(me, map), expectEvent }` for `scripts/realm-check.mjs` |

`defineGame` merges the modules (a later module replaces a rule only if it lists it in
`overrides`), builds the game's codec, and throws if `validateGame` finds problems (missing realm
or channel prefix, bad protocol fields, commands committing events that have no rule, a missing
player template).

### `GameModule`

```ts
{
  name: string;
  commands?: { [type]: {
    commit(cmd, ctx: CommandContext): CommitResult;      // leader: validate, ctx.append(event), return { success, event | reason }
    predict?(cmd, ctx: PredictContext): void;            // client: optimistic change (ctx.entity, ctx.ghost, ctx.fx)
    precheck?(cmd, ctx: PrecheckContext): string | null; // client: refuse before sending
    confirmedBy?: string;                                // the event that confirms it
    emits?: string[];                                    // events it can commit
  } };
  events?: { [type]: {
    project?(evt, ctx: ProjectionContext): void;         // pure: ctx.entity, ctx.entities, ctx.world, ctx.resourceNodes, ctx.now
    apply?(evt, ctx: ClientEventContext): void;          // client: live entities, ghost
  } };
  finalize?(entity, now): void;   // continuous projection after all events
  tick?(ctx: TickContext): void;  // leader, every frame: AI, scheduled outcomes
  overrides?: string[];
}
```

`CommandContext` / `TickContext` extend `AuthorityApi`: `map`, `initialEntities`, `events()`,
`project(now)`, `append(draft)`, `isWalkable(x, y)`, `isPlayer(id)`, `isOnline(id)`.

### Built-in modules

| Module | Commands → events | Options |
|---|---|---|
| `core()` (always on) | — | projects energy (`mana`) and ends timed actions (`activeAction`) |
| `movement(opts)` | `move` → `path_committed` | `beforeCommit(cmd, ctx)`, `onPathStart(entity, evt)` (e.g. interrupt a cast) |
| `gathering(opts)` | `gather` → `gather_committed` | `range` (1.5), `durationMs` (1200), `nodeTypeOf(evt)` |
| `crafting({ recipes })` | `craft` → `craft_committed` | `maxBatch` (100) |
| `trading()` | `trade` → `trade_committed` | — (partner must be online and have room) |

Helpers: `addInventoryItem`, `removeInventoryItem`, `countItem`, `hasRoomFor`, `faceToward`,
`directionToward`, `projectMana`, `spendMana`, `projectRemainingCooldown`, `projectCraftingProgress`,
`clone`.

## `StatelessServerEngine(game)`

`processCommand(cmd)`, `getCurrentState(now)` → `{ entities, resourceNodes, world, lastEventId }`,
`tick(now)`, `registerPlayer(id, name, classType)`, `registerEntity(entity)`, `setPresence(fn)`,
`isWalkable(x, y)`, `mapData`, `initialEntities`, `eventStore`, `authority`, `getBinarySnapshot()`.

## `PredictionEngine(server)`

Joins the realm (`new MultiTabNetwork`) and keeps the client in step with it.
`sendCommand(cmd)` → `{ success, reason? }`, `updateSimulation(dt, now)` (call every frame),
`localEntities` (predicted, smoothed), `localPlayerId`, `pendingCommands`, `committedEvents`,
`packetHistory`, `serverGhostPosition`, `multiTab`, `game`, callbacks `onEventReceived`,
`onOptimisticAction`, `onCommandRejected`, plus `setSimulatedPing`, `spawnSimulatedPeer`,
`logoutAndReconnect` for demos.

## `MultiTabNetwork`

Created by `PredictionEngine`. `roomId`, `tabId`, `localEntityId`, `localName`, `localClass`,
`joinedAt`, `peers`, `isLeader`, `isAuthority(peer)`, `onlinePlayerCount`, `internetStatus`,
`toggleInternet()`, `setVoiceEnabled(on)`, `channel(name)` → `{ send(payload), on(handler) → off }`.

## `ProximityVoice(network, config.voice)`

`enable()`, `disable()`, `toggle()`, `update(listener, positionOf)` every frame, `status`, `enabled`,
`isSelfSpeaking`, `getPeerStates()`, `getSpeakingEntityIds(localId)`, `onStatusChange`, `destroy()`,
`ProximityVoice.isSupported`.

## Tests

`npm test` from the repo root runs `packages/engine/test` (against `test/fixtures/testGame.ts`, a
tiny game) with every game's tests and the architecture guards.

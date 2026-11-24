# Multiplayer guidelines

Every game made with this repo uses its engine, `micro-mmo-engine` (`packages/engine`), for all of
its multiplayer. This page is how to do that, and what not to do. The wire details are in
[PROTOCOL.md](PROTOCOL.md); the API reference is [packages/engine/README.md](../packages/engine/README.md).

## What every game gets

- **One shared realm**, joined automatically: everyone who opens the game is in the same world.
  No lobbies, codes or hosting.
- **An authority**: the realm leader validates every command against the projected state and
  commits the result as timestamped events. Clients can't cheat each other by inventing state.
- **The same state on every screen**: every client folds the same events with the same pure rules.
  Late joiners receive the history and reach the same state.
- **Instant feel**: your own commands are predicted at once and rolled back if the realm refuses them.
- **Actions, not just movement**: what a player does (a swing, a cast, a harvest) is an event every
  client renders, while it lasts.
- **Proximity voice** and a **channel** for chat / emotes.

## The rules

1. **Never write networking for a game.** No PeerJS, BroadcastChannel, WebSocket or WebRTC code, no
   room codes, no "host a game", no sync loops or state broadcasts of your own.
   `tests/architecture.test.ts` fails if game code opens a connection.
2. **One realm.** Players join `config.netcode.defaultRoom` automatically (`?room=` only for tests).
3. **Every gameplay action is a command → event.** If other players should see it, it must be a
   committed event that every client projects. No client-only actions, no position-only sync.
4. **Plug in, don't edit.** A game is a `defineGame({...})` definition in `games/<slug>`. If the engine
   lacks something every game could use, add it to the engine generically, with a test, in its own
   commit.
5. **Projection is pure.** Event rules read only the event, the state and `now`: no timers, no
   `Date.now()`, no `Math.random()`. Randomness happens in `commit`, and its result is written into the
   event.
6. **Never patch the network.** Use `multiTab.channel(name)` for messages outside the authority.
7. **Keep the examples.** Never delete or overwrite another game; a new game is a new folder.

## The life of an action

```
press a key ─▶ sendCommand(cmd)
                 rule.precheck  — refuse early (cooldown, out of range)
                 rule.predict   — show it now on your screen
               ─▶ realm leader: rule.commit — validate on the projected state, append event(s)
               ─▶ every client: rule.apply   — update live entities (start the swing, smooth paths)
                                rule.project — fold into state, purely, at any `now`
```

The event named by `confirmedBy` confirms your prediction; a rejection rolls it back.

## Making a new game

```sh
npm run new-game -- my-game          # scaffolds games/my-game on the engine
npx vite games/my-game --port 3000   # play it; open a second tab: same realm
```

A game folder:

| File | What it holds |
|---|---|
| `game.config.ts` | name, `netcode` (`defaultRoom`, `channelPrefix` — unique per game), player stats and classes, voice |
| `game.ts` | `defineGame({...})` (below) |
| `domain/` | content: map, items, recipes… plain data |
| `rules/` | the game's own modules |
| `client/` | rendering and input; talks to the engine only through `sendCommand`, events and the projection |
| `index.html`, `vite.config.ts` | the page and its build (`scripts/vite-game.ts`) |
| `astrocade/` | optional: Astrocade packaging (`build.json`, `game.js`) |
| `*.test.ts` | rule tests on `StatelessServerEngine` (no browser needed) |

### `defineGame`

```ts
import { defineGame, movement, gathering, crafting, trading } from 'micro-mmo-engine';

export const MY_GAME = defineGame<MyWorld, MyMap>({
  config: GAME_CONFIG,
  map: { create: () => buildMap(), isWalkable: (map, x, y) => map.open(x, y) },
  initialEntities: () => [playerTemplate() /* id 1: every player is a copy */, ...npcs],
  world: { init: () => ({ lamps: new Map() }) },        // state beyond entities
  protocol: { event: { color: { id: 100, type: 'string' } } }, // extra wire fields, if any
  modules: [movement(), gathering(), crafting({ recipes }), trading(), lamps()],
  realmCheck: { expectEvent: 'lamp_lit', command: (me) => ({ type: 'light', targetX: me.position!.x + 1, targetY: me.position!.y }) },
});
```

### A module

```ts
export function lamps(): GameModule<MyWorld, MyMap> {
  return {
    name: 'lamps',
    commands: {
      light: {
        confirmedBy: 'lamp_lit',
        emits: ['lamp_lit'],
        commit(cmd, ctx) {                        // realm leader
          if (ctx.entity.activeAction) return { success: false, reason: 'Busy' };
          const event = ctx.append({ type: 'lamp_lit', entityId: cmd.entityId, targetX: cmd.targetX,
            targetY: cmd.targetY, startedAt: ctx.now, durationMs: 400 });
          return { success: true, event };
        },
        predict(cmd, ctx) {                       // your screen, at once
          ctx.entity.activeAction = { kind: 'light', targetX: cmd.targetX!, targetY: cmd.targetY!, startedAt: ctx.now, durationMs: 400 };
        },
      },
    },
    events: {
      lamp_lit: {
        project(evt, ctx) {                       // every client, pure
          const end = (evt.startedAt ?? evt.timestamp) + (evt.durationMs ?? 0);
          if (ctx.entity && ctx.now < end) ctx.entity.activeAction = { kind: 'light', targetX: evt.targetX!, targetY: evt.targetY!, startedAt: evt.startedAt!, durationMs: evt.durationMs! };
          ctx.world.lamps.set(`${evt.targetX},${evt.targetY}`, true);
        },
        apply(evt, ctx) {                         // every client, live entities (start the animation)
          if (ctx.entity) ctx.entity.activeAction = { kind: 'light', targetX: evt.targetX!, targetY: evt.targetY!, startedAt: evt.startedAt!, durationMs: evt.durationMs! };
        },
      },
    },
  };
}
```

- **Built-in modules**: `movement()` (with hooks to interrupt actions), `gathering()` (resource nodes
  that regrow), `crafting({ recipes })`, `trading()`. Energy (`mana`) and timed actions
  (`activeAction`) are always projected.
- **Ticks**: `tick(ctx)` runs on the leader every frame for AI and scheduled outcomes; it appends
  events like a command does.
- **Overrides**: a later module may replace a rule only by listing it in `overrides`.

### The client

```ts
import { StatelessServerEngine } from 'micro-mmo-engine/server';
import { PredictionEngine } from 'micro-mmo-engine/client';

const server = new StatelessServerEngine(MY_GAME);
const prediction = new PredictionEngine(server);       // joins the realm
prediction.onEventReceived = (evt) => playEffects(evt); // yours and everyone else's
// every frame:
prediction.updateSimulation(dt, Date.now());           // movement, leader ticks
const state = server.getCurrentState(Date.now());      // the authoritative projection (world, inventories)
draw(prediction.localEntities);                        // smooth, predicted entities
// input:
prediction.sendCommand({ type: 'light', entityId: prediction.localPlayerId, targetX, targetY, clientTimestamp: Date.now() });
```

- In dev builds, set `window.__realm = { server, prediction, game }` and support `?autostart=1`:
  the realm check drives the game through them.
- Voice: `new ProximityVoice(prediction.multiTab, GAME_CONFIG.voice)` from `micro-mmo-engine/voice`.
- Chat / emotes: `prediction.multiTab.channel('chat').send(payload)` / `.on((payload, from) => …)`.

## Checking a game

```sh
npm run typecheck && npm test               # engine, games, architecture guards
npm run realm-check -- games/my-game        # 3 browser pages: one realm, actions seen, late joiner in sync
```

## Platforms

### Astrocade

- `node scripts/build-astrocade.mjs games/<slug>` builds the multi-file tree (game code + engine +
  vendored three.js / PeerJS / protobufjs) from `games/<slug>/astrocade/build.json`.
- PeerJS works on Astrocade; the realm is shared as everywhere else.
- Astrocade's rules forbid sending a player's microphone audio to other players: keep
  `"voice": false` (the voice entry becomes a stub).
- The sandboxed iframe has no storage: `astrocade/game.js` installs an in-memory `localStorage`.
- Some Astrocade drafts have Astrocade-only add-ons that are deliberately not in this repo
  (Sunpatch Acres has a chat). Pull the draft and keep them when you re-upload.

## Anti-patterns (each of these has happened)

| Don't | Do |
|---|---|
| "Host a game" / "join with a code" screens | Everyone joins `defaultRoom` automatically |
| A new PeerJS / WebSocket connection for the game | `PredictionEngine` → `MultiTabNetwork` |
| Sending positions every frame | `move` commands → `path_committed`, interpolated everywhere |
| Animating an action only on the actor's screen | A committed timed event (`activeAction`) every client projects |
| Editing `statelessEngine.ts` / `projector.ts` to add a mechanic | A module in the game's `rules/` |
| Deleting the example game to make room for yours | A new folder in `games/` |
| Reaching into `handleMessage` / `broadcastEverywhere` | `multiTab.channel(name)` |
| `setTimeout` / `Math.random()` in a projection | Timestamps in events; randomness in `commit` |

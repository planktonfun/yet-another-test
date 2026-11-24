# Sunpatch Acres

A cozy low-poly 3D farming realm built with three.js on the Micro MMORPG template's netcode.
Every player who opens the game joins the same farm: you till, water, plant and harvest the shared
field together, chop trees and break rocks that grow back, cook at the workbench, ship produce for
gold and hand items to the farmers next to you — and you see everyone else do the same, live.

## How it plays

- **One realm:** everyone lands in the same farm automatically (the template's default room). No
  codes, no hosting: the realm keeps running while anyone is in it.
- **The realm clock:** a day is 8 real minutes and starts at 6 AM; seasons last 7 days. Every client
  reads the same clock, weather (rain waters the whole field) and season.
- **Crops:** 12 crops, 3 per season. A crop grows one day for every day its soil was watered (or
  rained on). Some regrow after harvest.
- **Tools:** hoe (till), watering can (water), axe (trees, branches), pickaxe (rocks, boulders),
  seeds. Farm work costs energy, which slowly comes back; food restores it faster.
- **Trees, rocks, weeds and branches** are the template's resource nodes: gathering takes a moment,
  yields wood / stone / fiber, and the node grows back after a while (felled trees leave a stump).
- **Juniper's stall** (6 AM – 10 PM) sells the season's seeds. The **shipping bin** pays at dawn.
- **Workbench:** twine, garden salad, strawberry jam, corn chowder, pumpkin pie, winter stew.
- **Backpack:** eat food for energy; give items to a farmer standing next to you.

## Controls

| Touch | Keyboard / mouse | Action |
|---|---|---|
| Drag in the lower-left | WASD / arrows | walk (tile by tile) |
| Big round button (hold to repeat) | Space / E / Enter | work the tile in front, use a building |
| Tap a tile or building | Click a tile or building | walk there and work it / use it |
| Toolbar (tap the seeds slot again to pick) | 1–5, Q / R | choose a tool |
| Pinch | Mouse wheel, - / = | zoom |
| Bag / menu / farmers buttons | I / Esc or M / F | backpack / menu / farmers |

## Edit mode

The farm is shown from above. Drag a building (farmhouse, shipping bin, well, stall, workbench,
pond) to move it; each drop writes `gameConfig.layout`, which the shared map is built from. The
Farm Look panel tunes the farmer's and the roof's colours.

## How the multiplayer works (the template's netcode, unchanged)

- **Transport:** `MultiTabNetwork` — PeerJS WebRTC mesh between devices (plus BroadcastChannel
  between tabs). The first farmer becomes the realm's host; leadership moves on if they leave.
- **Authority:** `StatelessServerEngine` on the realm leader validates every command and commits it
  to the `EventStore` as a timestamped event. Farm actions are committed as timed events
  (`till_committed`, `water_committed`, … with `startedAt` + `durationMs`), like the template's
  `gather_committed`.
- **Projection:** every client folds the same events with the pure projector
  (`projectState(initialEntities, events, now)`): entities, resource-node regrowth, and the farm
  plots. A farmer's swing (`activeAction`) and gathering (`activeGather`) are part of the
  projection, so every client animates exactly what each farmer did.
- **Client prediction:** `PredictionEngine.sendCommand` applies your own command at once
  (optimistic swing, predicted soil), sends it to the leader as Protocol Buffers, confirms it when
  the committed event comes back, and rolls it back if the realm rejects it (e.g. two farmers
  tilling the same tile).
- **Movement:** tile-step `move` commands → `path_committed` events, interpolated by the ECS
  movement system on every client.
- **Voice:** the template's proximity voice chat is left out of this build — Astrocade's rules do
  not allow sending a player's microphone audio to other players (it is in the repository build).


## Code structure

- `index.html` — CSS for the whole UI (720×1280 frame) and the `#game` mount point.
- `game.js` — `run(mode)` → `new App(mode)`; an in-memory `localStorage` for the sandbox.
- `src/sunpatch.js` — every module as one ES module; each `// src/...` comment marks a module:
  - `shared/domain/*` — the farm map (tiles, resource nodes, workstations), crops, items (with
    energy effects), recipes, the realm calendar and farming rules.
  - `shared/protocol/*` — the Protocol Buffers schema and codec (farm command / event types added).
  - `shared/ecs/*` — entity types, the projector (farm plots and actions added), movement, binary
    snapshots.
  - `server/statelessEngine.ts`, `server/eventStore.ts` — the realm authority (farm commands added).
  - `client/netcode/*` — `PredictionEngine` (optimistic farm actions added), `MultiTabNetwork`.
  - `client/three/*` — the three.js client: `app.js` (the game loop on the PredictionEngine,
    commands, events → animation and sound), `rigs.js` (every farmer drawn from their entity),
    `scene.js` (the projection as the renderer's tile grid), `view.js`, `models.js`, `stage.js`,
    `particles.js`, `ui.js`, `input.js`, `audio.js`, `icons.js`, `editor.js`.
- `vendor/three.module.min.js` (three.js r160), `vendor/peerjs.min.js` (PeerJS),
  `vendor/protobuf.min.js` (protobufjs).

Source: the template repository (`npm run build:astrocade` regenerates this tree).

## Saves

`lib.saveUserGameState` keeps the farmer's name, seed choice and settings. The farm itself is the
realm: it lives in the realm's event log for as long as farmers are in it.

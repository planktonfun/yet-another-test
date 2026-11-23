# Sunpatch Acres

A cozy low-poly 3D farming life-sim built with three.js, for one farmer or a few friends. Restore
an overgrown farm one day at a time: till, plant, water and harvest seasonal crops, ship them for
gold, clear trees and rocks, craft sprinklers and bee hives, upgrade tools, raise chickens and fish
the pond.

## How it plays

- **Day cycle:** each day runs 6 AM → 2 AM (8 real minutes by default). Sleep at the farmhouse
  door to end the day. Anyone still up at 2 AM collapses (wakes with half energy).
- **Overnight:** watered crops grow one day, the shipping bin pays out, hens lay eggs, bee hives
  fill, sprinklers water their tiles, a few weeds and branches creep back, and the weather rolls
  (rain waters every tilled tile; winter gets snow).
- **Crops:** 12 crops, 3 per season (Spring/Summer/Fall/Winter, 7 days each). Juniper's stall only
  sells the current season's seeds. Some crops regrow after harvest.
- **Tools:** hoe (till/clear weeds), watering can (refill at the well or pond), axe (trees,
  stumps, branches), pickaxe (rocks, boulders, picking up placed items, un-tilling), fishing rod,
  seeds and placeable items. Tool use costs energy; eat produce from the backpack to recover.
- **Juniper's stall** (6 AM–10 PM): seeds, tool upgrades (can/hoe area, double-damage axe and
  pickaxe, cozy bed for +40 energy), the chicken coop, chickens, sprinklers and hives, plus a
  daily order that earns a heart (each heart = 2% off, up to 20%).
- **Crafting** (backpack → Craft): Sprinkler, Deluxe Sprinkler, Bee Hive.
- **Fishing:** face the pond (the dock is ideal), cast, wait for the **!**, tap, then tap each time
  the sweeping needle is inside the green zone. Three misses and the fish escapes.
- **Goals:** eight milestones with gold rewards (menu → Goals).

## Co-op

- Every farm has a six-character **farm code** (title screen, and Menu → Farm & Friends).
- A friend picks **Join a Friend** on the title screen, enters the code and a name, and walks out
  of your farmhouse a moment later. The farm owner's game must be open: it hosts the farm.
- Shared: the whole farm, the gold purse, tool and bed upgrades, the coop and chickens, the
  shipping bin, Juniper's order and hearts, goals, the clock and the weather. Each farmer has their
  own backpack, energy and watering can.
- **The night falls when every farmer on the farm is in bed** (you can get back up while you
  wait), or at 2 AM for everyone. Alone, the clock pauses while menus are open, as before.
- A visitor's own farm stays saved on their device; what they carry on a friend's farm is kept in
  that farm's save for next time. If the host leaves, visitors return to the title screen.
- Networking: PeerJS (WebRTC data channels) through the public PeerJS broker, room
  `sunpatch-<farm code>`. Without a connection the game plays solo as usual.

## Controls

| Touch | Keyboard / mouse | Action |
|---|---|---|
| Drag in the lower-left | WASD / arrows (Shift runs) | walk |
| Big round button (hold to repeat) | Space / E / Enter | use tool, harvest, talk, ship, sleep |
| Tap a nearby tile | Click a nearby tile | work that tile |
| Tap a far tile / building | Click a far tile / building | walk there (and use it) |
| Toolbar (tap the selected seed/item slot again to pick) | 1–7, Q / R | choose tool |
| Pinch | Mouse wheel, - / = | zoom |
| Bag / menu / farmers buttons | I or Tab / Esc or M / F | backpack / menu / Farm & Friends |

## Edit mode

The farm is shown from above. Tap a building (farmhouse, shipping bin, well, market stall, pond,
coop lot) and drag it; each drop writes `gameConfig.layout`. Paths, debris and the dock are
rebuilt around the new layout. Tunables (day length, prices, growth speed, rain, energy, walk
speed, season length, debris, world seed, farmer and roof colours) are in the Farm Settings panel.
The host sends the rule settings to visiting farmers, so everyone plays by the host's rules.

## How the netcode works

The farm runs on the netcode of the Micro MMORPG template it was built from (repository
`src/client/netcode`, `src/server/eventStore.ts`):

- **Transport:** `MultiTabNetwork` — PeerJS mesh plus BroadcastChannel between tabs, with a
  join-only role for visitors (they never take over the farm).
- **Authority & event sourcing:** the host validates every command with the deterministic rules in
  `sim/rules.js` and commits it to an append-only `EventStore` as a timestamped, seeded event.
  Every replica applies the same events in order and reaches the same farm.
- **Client prediction:** a visitor applies its own commands at once on a copy of the confirmed farm
  (a pending queue), rebuilds that prediction when the host's events arrive (reconciliation) and
  drops a command the host rejects (rollback — e.g. two farmers chopping the same branch).
- **Wire format:** Protocol Buffers via the protobufjs Writer/Reader (no runtime code generation).
- **Movement** is transient: each farmer broadcasts short path segments that the others
  interpolate with the template's ECS movement system. Joiners get a snapshot of the farm.

## Code structure

- `index.html` — CSS for the whole UI (720×1280 frame) and the `#game` mount point.
- `game.js` — `run(mode)` → `new App(mode)` (destroys the previous instance on reload).
- `src/sunpatch.js` — all game and netcode modules as one ES module. Each `// src/...` comment
  marks where a source module begins:
  - `farm/game/util.js`, `data.js`, `config.js` — helpers, every static table (crops, items, fish,
    recipes, upgrades, goals), config defaults and validation.
  - `farm/game/world.js` — tile grid: terrain from the layout, dynamic layer (tilled/wet soil,
    crops, objects), collision queries, save format.
  - `farm/sim/state.js`, `farm/sim/rules.js` — the shared farm state and the rules as one
    deterministic `applyCommand(state, command, ctx)`, plus saves and snapshots.
  - `farm/net/codec.ts` (protobuf wire format), `authority.ts` (host commits / replicas apply),
    `session.ts` (prediction, reconciliation, rollback, paths, clock sync, day end),
    `transport.ts`; `client/netcode/multiTabNetwork.ts`, `server/eventStore.ts`,
    `shared/ecs/*` — the template's netcode.
  - `farm/game/models.js`, `pools.js`, `stage.js`, `view.js`, `particles.js` — procedural models,
    instanced pools, renderer/camera/day-night, world drawing, particles and weather.
  - `farm/game/player.js`, `farmers.js`, `npc.js` — the local farmer, the other farmers (rigs,
    name tags), Juniper and the chickens.
  - `farm/game/client.js` — the farm as this farmer plays it: tool use, shop, shipping, crafting
    as commands; effects for everyone's actions.
  - `farm/game/audio.js`, `icons.js`, `ui.js`, `input.js`, `fishing.js`, `editor.js` — sound,
    SVG icons, HUD/panels, input, fishing minigame, layout editor.
  - `farm/game/app.js` — boot, title → play (host or visit) / edit flow, frame loop, sessions,
    sleeping and the shared night, saving, `lib.showGameParameters`, haptics
    (`lib.haptics.play`).
- `vendor/three.module.min.js` (three.js r160), `vendor/peerjs.min.js` (PeerJS 1.5),
  `vendor/protobuf.min.js` (protobufjs minimal runtime).

Source: `src/farm` in the template repository; `npm run build:astrocade` regenerates this tree.

## Saves

`lib.saveUserGameState` stores `{ v: 2, farmCode, farmerId, name, farm, ui, settings }` every
night, every ~45 s of play and when the page is hidden. Saves from the single-player version
(`v: 1`) are converted on load. The leaderboard ranks a farm's total gold earned (posted by the
farm's owner each night).

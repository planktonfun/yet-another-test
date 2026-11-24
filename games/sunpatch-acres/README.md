# Sunpatch Acres

A cozy co-op three.js farm on `micro-mmo-engine`: everyone who opens the game farms the same field.
Also published to Astrocade (see `astrocade/README.md` for the player-facing description).

```sh
npm run dev:sunpatch                                # → http://localhost:3000 (?autostart=1, ?room=…)
npm run build:sunpatch                              # → dist/sunpatch-acres
node scripts/build-astrocade.mjs games/sunpatch-acres   # → build/astrocade/sunpatch-acres
npm run realm-check -- games/sunpatch-acres
```

| File | What it is |
| --- | --- |
| `game.ts` | The `defineGame` definition: farm map, the farmer template, the field (`world.plots`), modules |
| `game.config.ts` | Name, player stats, realm, voice |
| `rules/farming.ts` | Till / water / plant / harvest: timed actions on a tile, projected into `world.plots` |
| `rules/market.ts` | The shipping bin (pays at dawn) and Juniper's seed stall |
| `rules/food.ts` | Eating restores energy |
| `domain/` | Map (tiles, resource nodes, workstations, layout), crops, items, recipes, the realm calendar |
| `client/` | The three.js client (`app.js` runs the engine) |
| `astrocade/` | Astrocade packaging (`build.json`, `game.js`, `README.md`, `game_config.json`) |
| `farm.test.ts` | The farm's rules on the realm authority |

The Astrocade draft of this game also has a proximity text chat with quick emojis that lives only on
Astrocade (it is not in this repo).

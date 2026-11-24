# Aetheria — the example game

A retro pixel micro-MMORPG (React + canvas, procedural sprites, Web Audio synth) built on the
`micro-mmo-engine` package. It is the reference for how a game plugs into the engine: copy its
structure, not the engine.

```sh
npm run dev:aetheria          # → http://localhost:3000   (?room=my-room for a private realm, ?autostart=1 skips the title)
npm run build:aetheria        # → dist/aetheria
```

Walk with WASD / click, cast with 1–5, gather with E, forge / inventory / trade panels in the HUD,
V for proximity voice. Everyone who opens the game lands in the same realm
(`GAME_CONFIG.netcode.defaultRoom`).

## Where things are

| File | What it is |
| --- | --- |
| `game.ts` | The `defineGame` definition: map, starting entities (the mage template, Knight Roland, the training dummy, the goblin), modules |
| `game.config.ts` | Name, theme, player stats and classes, realm / channel prefix, voice radius |
| `domain/` | Content: `map.ts` (32×24 tiles, resource nodes, workstations), `spells.ts`, `items.ts`, `recipes.ts` |
| `rules/spells.ts` | `cast_spell` (precheck / predict / commit), spell events, movement hooks that interrupt casting |
| `rules/combat.ts` | Health, death and respawn events; the leader's tick (cast resolution, burning, enemy AI, auto-attacks) |
| `rules/potions.ts` | `use_item` for the Health Elixir and Mana Potion |
| `spellValidation.ts` | Cooldown / mana checks shared by the client precheck and the authority |
| `client/` | The React UI (`components/GameView.tsx` runs the engine), the canvas renderer and audio |
| `aetheria.test.ts` | The template's original test suite, running on the engine |

The engine's built-in modules supply walking, gathering, crafting and trading; `game.ts` turns
them on and adds Aetheria's own modules.

## Make it yours

### 1. Rename and re-skin

Edit `game.config.ts`: name, title, tagline, realm, accent theme, player HP / MP / speed / spawn,
classes, voice radius. Keep `netcode.defaultRoom` and `netcode.channelPrefix` unique per game so two
games on one domain never share a realm. Titles in `index.html` and the sprite palette in
`client/canvas/tileRenderer.ts` complete the look.

### 2. Content — `domain/`

| File | Contents |
| --- | --- |
| `map.ts` | Tile grid, tile types, resource nodes, workstations (forge / anvil), `generateInitialMap()` |
| `spells.ts` | `SPELLS` — damage, mana cost, cast time, cooldown, VFX key, hotkey — and `GLOBAL_SPELL_COOLDOWN_MS` |
| `items.ts` | `ITEMS` — id, name, slot, stack, rarity |
| `recipes.ts` | `RECIPES` — inputs → output, craft time, station |

- **Add a spell:** add it to `SPELLS` (order of `SPELL_LIST` = hotkeys 1–5). The action bar,
  cooldowns, projection and validation pick it up.
- **Add an item / recipe:** add it to `ITEMS` / `RECIPES`; the panels list it.
- **Resize / repaint the map:** edit the grid and placements in `map.ts`; keep the spawn
  (`startX`, `startY`) walkable.

### 3. Rules — `rules/`

A new mechanic is a module: commands with `commit` (realm leader: validate, append events),
optional `predict` / `precheck` (client), and events with `project` (pure, timestamps only) and
optional `apply` (client). Register it in `game.ts`. See `docs/MULTIPLAYER.md` for the full recipe;
never add networking of your own.

### 4. Before you ship

- [ ] `npm run typecheck && npm test` — all green
- [ ] `npm run realm-check -- games/aetheria` — other players see your actions
- [ ] Serve over HTTPS so the `/realtime` relay works as WSS (`npm run build:aetheria && npm start`)

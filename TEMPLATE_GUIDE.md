# Template Guide

Everything you need to turn this template into your own game. Work top to bottom; each section is self-contained.

## 1. Rename & re-skin (2 minutes)

```sh
npm run setup
```

Interactive prompts rewrite:

- `src/config/game.config.ts` — the **single source of truth**: name, title, tagline, realm, accent theme, server port, WebSocket path, player HP/MP/speed/spawn, multiplayer room, channel prefix.
- `template.config.json` — JSON mirror (for tooling/CI).
- `index.html` — `<title>` + meta/OG tags.
- `package.json` — package name/description.

Non-interactive (CI):

```sh
node scripts/setup.mjs --name "Emberfall" --realm "EMBERFALL CORE" --slug emberfall --accent "#fb7185"
```

Restart `npm run dev` and the title screen, HUD, and browser tab all show your brand.

## 2. Theme & colors

`GAME_CONFIG.theme` holds the accent palette. The Tailwind classes in components reference cyan/blue directly, so for a deeper recolor search-replace e.g. `cyan` → your hue across `src/components/` and `src/client/canvas/tileRenderer.ts` (sprite palette) and `src/index.css` (CRT overlay).

Fonts load from Google Fonts in `index.html` (`Press Start 2P` + `Space Mono`). Swap the `<link>` tags to use your own.

## 3. Gameplay data — `src/shared/domain/`

All swappable game content lives here as plain typed arrays/objects. No engine changes needed.

| File | Contents |
| --- | --- |
| `map.ts` | 32×24 tile grid, tile enum, resource nodes, workstations (forge/anvil), `generateInitialMap()` |
| `spells.ts` | `SPELLS` record — damage, mana cost, cast time, cooldown, VFX key, hotkey — plus `GLOBAL_SPELL_COOLDOWN_MS` |
| `items.ts` | `ITEMS` record — id, name, slot, stack, rarity, effects |
| `recipes.ts` | `RECIPES` — inputs → output, craft time, station requirement |

Rules of thumb:

- **Add a spell**: add an entry to `SPELLS` + `SPELL_LIST` (order = hotkeys 1–5). The action bar, cooldown sweep, projector, and server validation pick it up automatically.
- **Add an item**: add to `ITEMS`. Give it an `effect` (e.g. `heal`) if it should be consumable; inventory/trade UIs render it generically.
- **Add a recipe**: add to `RECIPES` with the forge station id; the Grand Forge modal lists it automatically.
- **Resize/repaint the map**: edit the tile matrix and node/station placements in `map.ts`. Keep spawn `(startX, startY)` (default 15,12) on a walkable tile.

## 4. ECS & netcode — usually leave alone

`src/shared/ecs/` (types, projector, movement, binary serializer), `src/shared/protocol/` (protobuf schema), `src/server/statelessEngine.ts` (authority), `src/client/netcode/predictionEngine.ts` (prediction/reconciliation) are the engine internals. You can extend entity components by:

1. Add the component interface in `types.ts` + a new bitmask bit in `COMPONENT_MASK`.
2. Extend `binarySerializer.ts` if the component must sync over the wire (bump `version` in the payload; keep `MAGIC` stable).
3. Add pure projection logic in `projector.ts` (no timers — timestamps only).
4. Handle the new component in `statelessEngine.ts` command handlers.

Tests in `src/shared/ecs/ecs.test.ts` show the expected round-trip patterns — keep them green (`npm test`).

## 5. Multiplayer rooms

- Default room: `GAME_CONFIG.netcode.defaultRoom`. Players can override per session with `?room=my-room`.
- `channelPrefix` namespaces `BroadcastChannel`/`localStorage` keys — keep it unique per game so two different games on one domain don't cross-talk.
- `?autostart=1` skips the title screen (handy for embeds/tests).

## 6. What the shipped game includes

Movement pathing, resource nodes with respawn timers, batch crafting (1–100×) at the Grand Forge, player trading (inventory swap), 5 spells with cast times + global cooldown, enemies with aggro, death/respawn, hover-loot pickups, P2P co-op with a timeline inspector showing every committed event, and a CRT overlay toggle.

## 7. Housekeeping before you ship

- [ ] `npm run setup` — or manually edit `src/config/game.config.ts` + `template.config.json`
- [ ] Replace accent colors / fonts
- [ ] Swap domain data (spells/items/recipes/map) for your design
- [ ] `npm run typecheck && npm test && npm run build` — all green
- [ ] Serve over HTTPS so the `/realtime` relay works as WSS
- [ ] Replace this guide's Aetheria references if you forked the docs

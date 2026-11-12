# Aetheria: Commit-First, Event-Sourced Micro MMORPG Sandbox

A top-down 2D tile MMORPG built around the **"Commit First, Animate Later"** event-sourcing paradigm with **optimistic client prediction**, **server event reconciliation**, **Protocol Buffers (Protobuf) binary serialization**, a **Live Timeline Inspector**, and a full sandbox featuring **Movement**, **Resource Gathering**, **Batch Crafting**, **Player Trading**, and **Spells & Skill Casting**.

---

### User Review & Critical Decisions

> [!IMPORTANT]
> This revised plan incorporates **Spells and Skill Casting** into the commit-first timeline engine:
> - **Commit First Spells & Skills**: Spells with cast times (e.g. *Aether Fireball* 1.5s cast, *Frost Nova* 0.8s cast, *Blink/Teleport* instant, *Restoration Chant* 2.0s channel) commit a `SpellCastCommittedEvent` with `startedAt`, `castDurationMs`, `cooldownMs`, and `impactTimestamp` immediately.
> - **Animate Later Spell Casting**: The client invokes the spell immediately with an optimistic cast bar, chanting rune rings, and projectile travel. Action bar cooldown sweeps and mana regeneration are **pure timestamp projections** ($\text{RemainingCooldown} = \max(0, T_{\text{start}} + \text{Cooldown} - T_{\text{now}})$)—running zero server timers.
> - **Cast Interruption & Reconciliation**: If a player moves during a stationary cast or is interrupted, the client cancels the local cast animation upon receiving `SpellInterruptedEvent` and rolls back state smoothly.
> - **Full Sandbox Scope**: Complete gameplay loop spanning **Movement Pathing**, **Resource Gathering**, **Batch Crafting**, **Player Trading**, and **Spells & Combat Skills**.

---

### 1. Overview & Core Concept

- **The Problem in MMO Combat & Spells**: Traditional MMO servers maintain thousands of active cooldown timers, tick counters, and cast-bar threads in server memory. If a server node crashes or reconnects, active spells desync, cooldowns reset, or players exploit lag.
- **The Event-Sourced Spell Model**:
  1. **Immediate Authoritative Commit**: The player casts a spell (e.g. Hotkey `1` for *Aether Fireball* on a target tile). The server validates mana and cooldown constraints and appends:
     `SpellCastCommittedEvent { casterId, spellId: 'fireball', targetX, targetY, startedAt, castDurationMs: 1500, cooldownMs: 6000 }`
  2. **Client Prediction & Animation Playback**:
     - Client shows the 1.5-second cast bar, incantation glow, and target indicator immediately.
     - When $T_{\text{now}} \ge T_{\text{start}} + \text{castDurationMs}$, the fireball missile launches and detonates with particle explosion and damage floating combat text.
  3. **Zero Active Server Cooldown Timers**:
     - Mana regeneration is derived as a rate over elapsed time since the last event.
     - Cooldown availability is evaluated as a simple mathematical inequality:
       $$\text{CanCast} \iff T_{\text{now}} \ge T_{\text{last\_cast}} + \text{CooldownDuration}$$
  4. **The Netcode Verification**:
     - Cast a high-tier spell with a 30-second cooldown (*Meteor Strike* or *Blink*).
     - Immediately click "Test Netcode: Logout & Reconnect".
     - The player reconnects in $<1\text{ms}$; the timeline projector calculates the remaining cooldown and mana with exact fidelity without any server timers having run.

---

### 2. User Experience & Visual Design

#### Gameplay Systems
1. **Spell Action Bar & Skill Casting**:
   - Bottom Action Bar with 5 keybound spells:
     - `[1] Aether Fireball`: Targeted area blast (1.2s cast, 4s cooldown, particle impact).
     - `[2] Frost Nova`: Instant freeze ring slowing enemies/nodes (instant cast, 8s cooldown).
     - `[3] Arcane Blink`: Short-range instant teleportation (instant cast, 10s cooldown).
     - `[4] Restoration Chant`: Channeled health regeneration (2.0s channel, 12s cooldown).
     - `[5] Meteor Tempest`: Heavy multi-strike catastrophe (2.5s cast, 25s cooldown).
   - Visual Cast Bar with spell name, elapsed/total milliseconds, and rune incantation circle around the player avatar.
2. **Movement Pathing & Prediction**:
   - Click to move; client predicts A* pathing with walking animation. Server commits `PathCommittedEvent`.
3. **Resource Gathering**:
   - Harvest Iron Ore veins, Ancient Oak trees, and Moonstone Springs with optimistic tool swings.
4. **The Grand Forge (Batch Crafting)**:
   - Forge Iron Ingots, Steel Swords, and Elixirs in batches from $1\times$ to $100\times$ (300 seconds client pacing).
5. **Player-to-Player Trading**:
   - Atomic trade swap window between connected players.
6. **Live Timeline Inspector**:
   - Dual-track real-time visualizer showing:
     - **Server Committed Event Log**: Authoritative cast events, cooldown end timestamps, craft milestones.
     - **Client Animation & Prediction Track**: Active cast bar progress, cooldown radial sweeps, and unconfirmed pending command buffer.
   - Netcode verification tools: "Logout & Reconnect" and "Server Worker Restart & Replay Log".

#### Visual Direction & Styling
- **Aesthetic**: Top-down fantasy MMORPG with dark slate stone terrain, illuminated forge fires, spell rune circles, glowing resource crystals, and smooth particle trails.
- **HUD Layout**:
  - Top Bar: Brand title (*Aetheria MMORPG*), Connection stats (Ping RTT, Server Node), and Inspector toggle.
  - Center Screen: 2D tile canvas with player character, spell effects, and other live players.
  - Bottom Center: Spell Action Bar with keyboard shortcuts (`1`, `2`, `3`, `4`, `5`), cooldown sweeps, and Mana/Health globes.
  - Bottom-Right: Interactive Sandbox Control Deck (Inventory, Crafting, Trade, Spellbook).
  - Floating Live Timeline Dock at top/bottom.

---

### 3. Technical Architecture & Data Strategy

```
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│                                   CLIENT (React + Canvas)                               │
│                                                                                         │
│  ┌─────────────────────────┐   Optimistic Spell/Move ┌────────────────────────────────┐ │
│  │ 2D Canvas & Spell FX    │ ──────────────────────► │ Local Prediction & Undo Buffer │ │
│  │ (Cast Bar, Fireball FX) │                         └────────────────┬───────────────┘ │
│  └────────────▲────────────┘                                          │                 │
│               │ Smooth Timeline Playback                              │ Protobuf        │
│  ┌────────────┴────────────┐                                          ▼                 │
│  │ Live Timeline Inspector │                         ┌────────────────────────────────┐ │
│  │ [Committed vs Predicted]│                         │ Protobuf Binary Transport      │ │
│  └────────────▲────────────┘                         └────────────────┬───────────────┘ │
└───────────────┼───────────────────────────────────────────────────────┼─────────────────┘
                │ Authoritative Event Broadcast                         │
                │ (Reconciliation Stream)                               ▼
┌───────────────┴─────────────────────────────────────────────────────────────────────────┐
│                                     SERVER (Node.js)                                    │
│                                                                                         │
│  ┌─────────────────────────┐   Command Ingestion     ┌────────────────────────────────┐ │
│  │ Immutable Event Log     │ ◄────────────────────── │ Stateless Command Validator    │ │
│  │ (Append-Only EventStore)│                         │ (Mana, Cooldown, Line of Sight)│ │
│  └────────────┬────────────┘                         └────────────────────────────────┘ │
│               │                                                                         │
│               ▼                                                                         │
│  ┌──────────────────────────────────────────────────┐                                   │
│  │ Stateless ECS State Projector (Pure Fold)        │                                   │
│  │ State(T) = Reduce(InitialState, Events)          │                                   │
│  │ [Projected Cooldowns, Casts, Movement, Crafting] │                                   │
│  └──────────────────────────────────────────────────┘                                   │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```

#### Modular File Structure

- **`src/shared/domain/`**:
  - `spells.ts`: Spell catalogue (*Fireball*, *Frost Nova*, *Blink*, *Restoration*, *Meteor*) with mana costs, cast durations, cooldowns, and effect radiuses.
  - `recipes.ts`: Crafting catalogue with batch times (e.g. 3000ms/unit).
  - `items.ts`: Equipment, ores, ingots, wood, potions.
  - `map.ts`: Tile matrix with terrain, resource nodes, and workstations.
- **`src/shared/protocol/`**:
  - `schema.ts`: Protocol Buffers schema (via `protobufjs`) defining commands, events, and snapshots:
    - Commands: `CommandCastSpell`, `CommandMove`, `CommandGather`, `CommandCraft`, `CommandTrade`
    - Events: `EventSpellCommitted`, `EventSpellInterrupted`, `EventPathCommitted`, `EventGatherCommitted`, `EventCraftBatchCommitted`, `EventTradeCommitted`
  - `protobufCodec.ts`: Binary `encode`/`decode` routines (`Uint8Array`).
- **`src/shared/ecs/`**:
  - `components.ts`: Data-oriented components:
    - `PositionComponent`, `InventoryComponent`, `CraftingQueueComponent`, `SpellbookComponent` (known spells, lastCastTimestamps), `ManaComponent` (current, max, lastRegenTimestamp), `TradeSessionComponent`.
  - `projector.ts`: Pure functional event-sourcing reducer that projects player mana, cooldown availability, in-flight spell hits, crafting batches, and movement paths.
- **`src/client/netcode/`**:
  - `predictionEngine.ts`: Buffers unconfirmed commands, applies optimistic local spell cast bars/movements, and executes reconciliation rollbacks if interrupted or rejected.
  - `timelineSync.ts`: Synchronizes client animation clock against server authoritative timestamps.
- **`src/client/canvas/`**:
  - `tileRenderer.ts`: 60fps tilemap, player sprites, walking animations, spell casting rune rings, flying fireball projectiles, frost nova shockwaves, and floating combat text.
- **`src/components/`**:
  - `GameView.tsx`: Main game viewport coordinating canvas, spellbar, and inputs.
  - `SpellActionBar.tsx`: Interactive 5-spell hotbar with hotkeys (`1`-`5`), cooldown sweep masks, mana costs, and cast bar overlay.
  - `TimelineInspector.tsx`: Live dual-track visualizer (Server Committed Timeline vs Client Animation Track).
  - `CraftingModal.tsx`: Bulk crafting interface with batch multipliers ($1\times$ to $100\times$).
  - `TradeModal.tsx`: Player-to-player trade interface.
  - `NetcodeControlBar.tsx`: Fast logout/reconnect, server memory wipe, and latency prober.
- **`src/server/`**:
  - `eventStore.ts`: In-memory append-only event log with replay capability.
  - `statelessService.ts`: Validates spell casts, movement, crafting, and trades; commits events with authoritative timestamps.
  - `wsServer.ts`: WebSocket binary Protobuf stream server.

---

### Verification & Testing Plan

1. **Spell Casting & Cooldown Netcode Verification**:
   - Cast *Meteor Tempest* (2.5s cast, 25s cooldown).
   - Observe client cast bar and particle impact.
   - Action bar shows 25s cooldown radial sweep.
   - Click "Test Netcode: Logout & Reconnect".
   - Confirm player reconnects, and the timeline projector derives the exact remaining cooldown without server timers.
2. **Cast Interruption & Reconciliation**:
   - Start casting *Aether Fireball* (1.5s cast); immediately move before completion.
   - Observe client prediction detecting the interruption, canceling the cast bar, and not locking the cooldown.
3. **Commit-First Bulk Crafting ($100\times$)**:
   - Queue 100 Iron Daggers (300s visual pacing).
   - Click "Fast Logout & Reconnect".
   - Confirm inventory has exact items completed based on elapsed timestamp.
4. **Protobuf Binary Inspection**:
   - Open Timeline Inspector to inspect raw Protobuf wire packets (field tags, varints, and size savings vs JSON).
5. **Compilation & Quality Gate**:
   - Run `compile_applet` and `lint_applet` to ensure zero compilation or type errors.

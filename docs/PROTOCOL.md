# The realm protocol

This is the wire protocol of `micro-mmo-engine` (`packages/engine`). Every game built on the engine
speaks it unchanged; a game only adds **rules** and, if it needs them, **extension fields**
(see "Protocol Buffers" below). If you are writing a game, read [MULTIPLAYER.md](MULTIPLAYER.md)
first: you never implement any of this yourself, the engine does.

`tests/architecture.test.ts` checks that this document names every envelope type and every core
field, so it cannot silently fall out of date.

## 1. Realm, room and identity

- **One realm per game.** Every player joins `config.netcode.defaultRoom` automatically. `?room=<name>`
  (letters, digits, `_`, `-`, at most 24 characters) joins another realm, for tests and private sessions.
- **Tab identity.** Each tab (each client) has a random `tabId` (`tab_` + 20 hex digits) and an
  `entityId` (1000–65535, unique among the tabs of the same browser via a tab registry in
  `localStorage` under `<channelPrefix>_active_tabs_<room>`). The entity id is also the player's
  entity in the realm. `joinedAt` is when the tab joined (its clock, ms).
- **Names and classes.** `name` and `classType` (picked from `config.player.classes`) travel with every
  identity-bearing message; the realm registers each player from them.

## 2. Transports

All transports carry the same JSON envelopes (section 3).

| Transport | Between | Details |
|---|---|---|
| BroadcastChannel | tabs of one browser | channel name `<channelPrefix>_bc_<room>` |
| PeerJS WebRTC data channels | devices | reliable data connections, full mesh |
| WebSocket relay (optional) | a Node server and players | `/realtime`, `micro-mmo-engine/relay`; the browser transport does not depend on it |

**PeerJS mesh.** The first tab to register the PeerJS id `<room>-host` is the realm's **host**; the
others register `<room>-p-<10 hex>` and connect to the host. On every new connection the host sends a
`peer_directory` with the ids it knows, and the newcomer connects to each, so the mesh is complete. If
the host disconnects, clients retry after 2.5 s (one of them becomes the new host). The signaling
server is `config.netcode.peerServer` (`null` = the public PeerJS cloud). Binary fields
(`Uint8Array`) are sent as arrays of numbers over PeerJS and restored on receipt.

## 3. Envelopes

Every envelope has `type`, `msgId` (`<tabId>:<sequence>`) and `tabId` (the sender). Receivers drop
their own envelopes and any `msgId` seen before (the last 2000 are remembered), so a message that
arrives by BroadcastChannel and by PeerJS is handled once. "Identity" below means `entityId`, `name`,
`classType`, `joinedAt`, `peerId` and, where present, `isHost` / `voiceEnabled`.

| `type` | From → to | Fields | Meaning |
|---|---|---|---|
| `hello` | any → all | identity | "I am here". Sent when a PeerJS connection opens, when a tab's PeerJS id opens, and in reply to the first `hello` or `sync_request` from an unknown tab |
| `heartbeat` | any → all | identity | Every 1.5 s. A tab not heard from for 8 s is dropped from the realm |
| `goodbye` | any → all | `entityId` | The tab is closing |
| `sync_request` | newcomer → all | identity | Sent at start and when a client connects to the host. The leader answers with `sync_snapshot` |
| `sync_snapshot` | leader → newcomer | `targetTabId`, `entities`, `events`, `resourceNodes` | The realm's **base** entities (before any event) and its whole event history (protobuf `EventMessage` bytes). The newcomer registers the entities (except its own) and imports the events, so it projects exactly what the leader projects |
| `binary_command` | player → leader | identity, `requestId`, `binary` | A protobuf `CommandMessage`. The leader rejects it if its `entityId` is not the sender's, and handles each `<tabId>:<requestId>` once |
| `command_rejected` | leader → player | `targetTabId`, `requestId`, `reason` | The authority refused the command; the sender rolls its prediction back |
| `binary_event` | leader → all | identity, `binary` | A committed protobuf `EventMessage`. Receivers accept it only from the realm's authority and import it into their event log (once per `eventId`) |
| `peer_directory` | host → newcomer | `peers` (PeerJS ids) | Who to connect to, to complete the mesh |
| `bot_spawn_request` | player → leader | `entity` | Ask the leader to add a simulated player (single-tab testing) |
| `bot_spawn` | leader → all | `entity` | A simulated player joins the realm |
| `channel` | any → all | `entityId`, `channel`, `payload` | A message that does not go through the authority (chat, emotes). Best effort, never stored or validated; receivers see the sender as the network knows them. API: `multiTab.channel(name).send / on` |

## 4. Leadership and authority

- The **host** (holder of `<room>-host`) is the leader while it is connected.
- Without a host (it left, or PeerJS is unreachable), the member who **joined first** leads (earliest
  `joinedAt`; ties, or peers that do not send `joinedAt`, fall back to the lowest `entityId`). A
  newcomer therefore never takes over a realm whose history it has not synced.
- The leader runs the realm's authority (`StatelessServerEngine`): it executes every player's commands,
  runs the game's `tick` (AI, timed outcomes) every frame, answers `sync_request`, and broadcasts every
  committed event. Every tab, the leader included, projects state the same way from the same events.
- Receivers accept `binary_event` only from the tab they consider the authority
  (`MultiTabNetwork.isAuthority`), by the same rule.

## 5. The life of a command

```
client                         realm leader                        every client
──────                         ────────────                        ────────────
rule.precheck  (may refuse)
rule.predict   (optimistic)
sendCommand ── binary_command ─▶ rule.commit
                                 ├ rejected ── command_rejected ─▶ sender: rollback
                                 └ append event(s) ─ binary_event ─▶ import → rule.apply (live entities)
                                                                     projectState → rule.project
sender: the event named by rule.confirmedBy confirms its oldest pending command of that type
```

- **Rollback:** the sender restores its entity from the authoritative projection and re-applies its
  other pending commands.
- **Prediction never decides:** only events committed by the leader change the realm.

## 6. Protocol Buffers

Commands and events travel as protobuf messages (`protobufjs` reflection, `decode` with
`longs: Number` and defaults). Numbers 1–13 (`CommandMessage`) and 1–22 (`EventMessage`) are the core
envelope and never change. **A game adds fields numbered 100–9999** in `GameDefinition.protocol`;
`defineGame` refuses clashes. A property that is neither core nor declared by the game **does not
travel**.

### `CommandMessage`

| # | Field | Type | Used for |
|---|---|---|---|
| 1 | `type` | string | the command rule (`move`, `gather`, `till`, …) |
| 2 | `entityId` | uint32 | the commanding player (must be the sender) |
| 3 | `spellId` | string | ability / spell id |
| 4 | `targetX` | float | target tile x |
| 5 | `targetY` | float | target tile y |
| 6 | `nodeId` | string | resource node |
| 7 | `recipeId` | string | crafting recipe |
| 8 | `batchSize` | uint32 | batch / quantity |
| 9 | `tradeTargetId` | uint32 | receiving player |
| 10 | `tradeItemId` | string | item given |
| 11 | `tradeQuantity` | uint32 | quantity given |
| 12 | `clientTimestamp` | uint64 | the client's send time (ms) |
| 13 | `itemId` | string | item used / planted / bought |

### `EventMessage`

| # | Field | Type | Used for |
|---|---|---|---|
| 1 | `eventId` | uint32 | the leader's sequence number (unique per realm) |
| 2 | `type` | string | the event rule (`path_committed`, `gather_committed`, …) |
| 3 | `entityId` | uint32 | the entity the event is about |
| 4 | `spellId` | string | ability / spell id |
| 5 | `targetX` | float | target tile x |
| 6 | `targetY` | float | target tile y |
| 7 | `startX` | float | path start x |
| 8 | `startY` | float | path start y |
| 9 | `startedAt` | uint64 | when the action starts (ms, leader clock) |
| 10 | `durationMs` | uint32 | how long it lasts |
| 11 | `cooldownMs` | uint32 | cooldown / respawn time |
| 12 | `manaCost` | uint32 | energy spent |
| 13 | `nodeId` | string | resource node |
| 14 | `itemId` | string | item |
| 15 | `quantity` | uint32 | quantity |
| 16 | `batchSize` | uint32 | crafting batch |
| 17 | `durationPerUnitMs` | uint32 | crafting time per unit |
| 18 | `timestamp` | uint64 | when the event was committed (ms, leader clock) |
| 19 | `reason` | string | why (e.g. an interruption) |
| 20 | `value` | int32 | amount: damage (−) / heal (+), gold, receiving player id |
| 21 | `recipeId` | string | crafting recipe |
| 22 | `targetEntityId` | uint32 | the other entity (attack target) |

## 7. Time

- Events carry the leader's `timestamp` and, for actions that take time, `startedAt` + `durationMs`.
  Every client projects state at its own `now` from these numbers: no timers, no per-frame state on
  the wire. An event whose `timestamp` is after `now` is not applied yet.
- The event log is kept sorted by (`timestamp`, `eventId`).
- **Timed actions** (a swing, a gathering, a cast) are visible to everyone while
  `now < startedAt + durationMs` through the entity's `activeAction` / `activeGather` (or the game's
  own component); their effect lands at the moment the rule chooses (e.g. `startedAt + impactMs`).

## 8. Snapshots

`StatelessServerEngine.getBinarySnapshot()` packs the standard components into a compact binary
format (magic byte `0xAE`, version 1) for the timeline inspector and the reconnect demo. It is not
used by sync (section 3 `sync_snapshot`), and it maps classes and enemy types to fixed tables,
keeps item ids to 6 bytes and at most 16 inventory slots.

## 9. Voice

Proximity voice uses PeerJS media calls on the same mesh: players advertise `voiceEnabled` in `hello` /
`heartbeat`, the peer with the smaller PeerJS id dials, and each voice's gain and stereo pan follow the
in-game distance (`config.voice`). Builds for platforms that forbid sending microphone audio
(Astrocade) replace `micro-mmo-engine/voice` with a stub.

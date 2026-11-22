/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { StatelessServerEngine } from '../server/statelessEngine.ts';
import { PredictionEngine, type NetworkPacketRecord } from '../client/netcode/predictionEngine.ts';
import { TileRenderer } from '../client/canvas/tileRenderer.ts';
import { retroSound } from '../client/audio/retroSynth.ts';
import { NetcodeBar } from './NetcodeBar.tsx';
import { SpellActionBar } from './SpellActionBar.tsx';
import { TimelineInspector } from './TimelineInspector.tsx';
import { GrandForgeModal } from './GrandForgeModal.tsx';
import { InventoryModal } from './InventoryModal.tsx';
import { TradeModal } from './TradeModal.tsx';
import { StatusModal } from './StatusModal.tsx';
import { ProximityChat, type ChatLogEntry } from './ProximityChat.tsx';
import { isWithinChatRange, chatDistance, CHAT_PROXIMITY_RADIUS } from '../shared/domain/chat.ts';
import { SPELLS } from '../shared/domain/spells.ts';
import { ITEMS } from '../shared/domain/items.ts';
import { findResourceApproachPosition, RESOURCE_GATHER_RANGE } from '../shared/domain/map.ts';
import { type Entity, type ActiveCast, type InventorySlot, type CraftJob } from '../shared/ecs/types.ts';
import { type ServerEvent } from '../shared/protocol/schema.ts';
import { type InternetStatus } from '../client/netcode/multiTabNetwork.ts';
import { GAME_CONFIG } from '../config/game.config.ts';
import { Backpack, Flame, ArrowLeftRight, Activity } from 'lucide-react';

interface GameViewProps {
  onReturnToTitle: () => void;
}

export const GameView: React.FC<GameViewProps> = ({ onReturnToTitle }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<TileRenderer | null>(null);

  // Authoritative server and client prediction engine (instantiated once via useMemo)
  const server = React.useMemo(() => new StatelessServerEngine(), []);
  const prediction = React.useMemo(() => new PredictionEngine(server), [server]);
  const playerId = prediction.localPlayerId;
  const serverRef = useRef<StatelessServerEngine>(server);
  const predictionRef = useRef<PredictionEngine>(prediction);

  useEffect(() => () => prediction.multiTab.destroy(), [prediction]);

  // Game UI State (throttled to avoid 60Hz React reconciliation overhead)
  const [now, setNow] = useState<number>(Date.now());
  const [playerHp, setPlayerHp] = useState<number>(GAME_CONFIG.player.maxHp);
  const [playerMaxHp, setPlayerMaxHp] = useState<number>(GAME_CONFIG.player.maxHp);
  const [playerMp, setPlayerMp] = useState<number>(GAME_CONFIG.player.maxMp);
  const [playerMaxMp, setPlayerMaxMp] = useState<number>(GAME_CONFIG.player.maxMp);
  const [lastCastTimestamps, setLastCastTimestamps] = useState<Record<string, number>>({});
  const [lastGlobalCastTimestamp, setLastGlobalCastTimestamp] = useState<number>(0);
  const [activeCast, setActiveCast] = useState<ActiveCast | null>(null);
  const [inventorySlots, setInventorySlots] = useState<InventorySlot[]>([]);
  const [activeCraftJob, setActiveCraftJob] = useState<CraftJob | null>(null);
  const [craftNotification, setCraftNotification] = useState<string | null>(null);

  // Modals & Panels
  const [isInspectorOpen, setIsInspectorOpen] = useState<boolean>(false);
  const [isForgeOpen, setIsForgeOpen] = useState<boolean>(false);
  const [isInventoryOpen, setIsInventoryOpen] = useState<boolean>(false);
  const [isTradeOpen, setIsTradeOpen] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isHelpOpen, setIsHelpOpen] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isCrtEnabled, setIsCrtEnabled] = useState<boolean>(false);

  // Netcode metrics & verification
  const [reconnectMetric, setReconnectMetric] = useState<{ durationMs: number; snapshotBytes: number } | null>(null);
  const [committedEvents, setCommittedEvents] = useState<ServerEvent[]>([]);
  const [packetHistory, setPacketHistory] = useState<NetworkPacketRecord[]>([]);

  // Slow-Mo, Server Ghost, and Multi-Tab presence
  const [timeScale, setTimeScale] = useState<number>(1.0);
  const [showServerGhost, setShowServerGhost] = useState<boolean>(true);
  const [pingMs, setPingMs] = useState<number>(GAME_CONFIG.netcode.defaultPingMs);
  const [onlinePlayerCount, setOnlinePlayerCount] = useState<number>(prediction.multiTab.onlinePlayerCount);
  const [internetStatus, setInternetStatus] = useState<InternetStatus>(prediction.multiTab.internetStatus);
  const [onlinePeers, setOnlinePeers] = useState<Array<{ id: number; name: string; slots: InventorySlot[] }>>([]);
  const [selectedTradeTargetId, setSelectedTradeTargetId] = useState<number | null>(null);
  const [commandError, setCommandError] = useState<string | null>(null);
  const commandErrorTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const craftNotificationTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onlinePeersRef = useRef(onlinePeers);
  onlinePeersRef.current = onlinePeers;

  // Proximity chat
  const [isChatEnabled, setIsChatEnabled] = useState<boolean>(GAME_CONFIG.chat.enabledByDefault);
  const [chatMessages, setChatMessages] = useState<ChatLogEntry[]>([]);
  const [chatFocusRequest, setChatFocusRequest] = useState<number>(0);
  const [nearbyChatCount, setNearbyChatCount] = useState<number>(0);
  const isChatEnabledRef = useRef<boolean>(isChatEnabled);
  isChatEnabledRef.current = isChatEnabled;
  const lastChatSentAt = useRef<number>(0);
  const chatSeq = useRef<number>(0);

  const appendChat = useCallback((entry: Omit<ChatLogEntry, 'id'>) => {
    const id = `chat-${++chatSeq.current}`;
    setChatMessages((prev) => [...prev, { ...entry, id }].slice(-GAME_CONFIG.chat.historySize));
  }, []);

  useEffect(() => {
    prediction.multiTab.onChatMessage = (packet) => {
      if (!isChatEnabledRef.current) return;
      const listener = prediction.localEntities.get(playerId)?.position;
      if (!listener) return;
      // Prefer the speaker's locally simulated position; fall back to what they reported.
      const speakerPos = prediction.localEntities.get(packet.entityId)?.position ?? { x: packet.x, y: packet.y };
      if (!isWithinChatRange(speakerPos, listener)) return;
      appendChat({
        name: packet.name,
        text: packet.text,
        isSelf: false,
        distance: chatDistance(speakerPos, listener),
        receivedAt: Date.now(),
      });
      rendererRef.current?.showChatBubble(packet.entityId, packet.text, Date.now() + GAME_CONFIG.chat.bubbleDurationMs);
    };
    return () => {
      prediction.multiTab.onChatMessage = undefined;
    };
  }, [prediction, playerId, appendChat]);

  const handleSendChat = useCallback((text: string) => {
    if (!isChatEnabledRef.current) return;
    const nowMs = Date.now();
    if (nowMs - lastChatSentAt.current < GAME_CONFIG.chat.minSendIntervalMs) return;
    const position = predictionRef.current.localEntities.get(playerId)?.position;
    if (!position) return;
    const packet = predictionRef.current.multiTab.broadcastChat(text, position.x, position.y);
    if (!packet) return;
    lastChatSentAt.current = nowMs;
    appendChat({ name: packet.name, text: packet.text, isSelf: true, distance: 0, receivedAt: nowMs });
    rendererRef.current?.showChatBubble(playerId, packet.text, nowMs + GAME_CONFIG.chat.bubbleDurationMs);
  }, [playerId, appendChat]);

  const toggleChat = useCallback(() => {
    const next = !isChatEnabledRef.current;
    isChatEnabledRef.current = next;
    setIsChatEnabled(next);
    if (!next) rendererRef.current?.clearChatBubbles();
    appendChat({
      name: '',
      text: next ? 'Proximity chat enabled.' : 'Proximity chat disabled.',
      isSelf: false,
      distance: 0,
      receivedAt: Date.now(),
      isSystem: true,
    });
  }, [appendChat]);
  const toggleChatRef = useRef(toggleChat);
  toggleChatRef.current = toggleChat;

  useEffect(() => {
    prediction.onCommandRejected = (reason) => {
      pendingGatherNodeId.current = null;
      setCommandError(reason);
      if (commandErrorTimeout.current) clearTimeout(commandErrorTimeout.current);
      commandErrorTimeout.current = setTimeout(() => setCommandError(null), 4000);
    };
    return () => {
      prediction.onCommandRejected = undefined;
      if (commandErrorTimeout.current) clearTimeout(commandErrorTimeout.current);
    };
  }, [prediction]);

  useEffect(() => () => {
    if (craftNotificationTimeout.current) clearTimeout(craftNotificationTimeout.current);
  }, []);

  useEffect(() => {
    prediction.multiTab.onInternetStatusChange = setInternetStatus;
    prediction.multiTab.onOnlinePlayerCountChange = setOnlinePlayerCount;
    return () => {
      prediction.multiTab.onInternetStatusChange = undefined;
      prediction.multiTab.onOnlinePlayerCountChange = undefined;
    };
  }, [prediction]);

  const timeScaleRef = useRef<number>(timeScale);
  timeScaleRef.current = timeScale;
  const showServerGhostRef = useRef<boolean>(showServerGhost);
  showServerGhostRef.current = showServerGhost;
  const pingMsRef = useRef<number>(pingMs);
  pingMsRef.current = pingMs;

  // Input tracking
  const keysHeld = useRef<Set<string>>(new Set());
  const lastFootstepTime = useRef<number>(0);
  const gatherStrikeTracker = useRef<Map<number, number>>(new Map());
  const pendingGatherNodeId = useRef<string | null>(null);
  const lastDamageSourceRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const lastDamageAttackerIdRef = useRef<Map<number, number>>(new Map());
  const lastSpellCasterRef = useRef<number | null>(null);

  // Sync React UI from ECS state
  const syncUiFromState = useCallback((currentTime: number) => {
    const player = predictionRef.current.localEntities.get(playerId);
    if (!player) return;

    if (player.health) {
      setPlayerHp(player.health.current);
      setPlayerMaxHp(player.health.max);
    }
    const projectedSpell = predictionRef.current.getProjectedSpellState(playerId, currentTime);
    if (player.mana) {
      setPlayerMp(projectedSpell.mana.current);
      setPlayerMaxMp(projectedSpell.mana.max);
    }
    if (player.spellbook) {
      setLastCastTimestamps({ ...projectedSpell.spellbook.lastCastTimestamps });
      setLastGlobalCastTimestamp(projectedSpell.spellbook.lastGlobalCastTimestamp ?? 0);
      setActiveCast(projectedSpell.spellbook.activeCast);
    }
    if (player.inventory) {
      setInventorySlots([...player.inventory.slots]);
    }
    if (player.crafting) {
      setActiveCraftJob(player.crafting.activeJob);
    }
    setNow(currentTime);
    setCommittedEvents([...predictionRef.current.committedEvents]);
    setPacketHistory([...predictionRef.current.packetHistory]);
    if (player.position) {
      let nearby = 0;
      for (const peer of predictionRef.current.multiTab.peers.values()) {
        const pos = predictionRef.current.localEntities.get(peer.entityId)?.position;
        if (pos && isWithinChatRange(pos, player.position, CHAT_PROXIMITY_RADIUS)) nearby++;
      }
      setNearbyChatCount(nearby);
    }
    setOnlinePeers(Array.from(predictionRef.current.multiTab.peers.values(), (peer) => ({
      id: peer.entityId,
      name: peer.name,
      slots: predictionRef.current.localEntities.get(peer.entityId)?.inventory?.slots ?? [],
    })));
  }, [playerId]);

  // Initialize Canvas & 60fps Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new TileRenderer(canvas);
    rendererRef.current = renderer;
    renderer.onCraftComplete = (text) => {
      retroSound.playCraftSuccess();
      setCraftNotification(text);
      if (craftNotificationTimeout.current) clearTimeout(craftNotificationTimeout.current);
      craftNotificationTimeout.current = setTimeout(() => setCraftNotification(null), 3200);
    };
    renderer.onLootPickup = (collectorEntityId) => {
      if (collectorEntityId === playerId) {
        retroSound.playLootPickup();
      }
    };

    const handleResize = () => {
      if (!canvas.parentElement) return;
      const width = canvas.parentElement.clientWidth;
      const height = canvas.parentElement.clientHeight;
      renderer.resize(width, height);
    };
    handleResize();
    window.addEventListener('resize', handleResize);

    predictionRef.current.onOptimisticAction = (action) => {
      rendererRef.current?.triggerOptimisticAction(action);
    };

    // Subscribe to server events for audio & visual FX
    predictionRef.current.onEventReceived = (evt) => {
      if (evt.type === 'attack_started') {
        const attacker = predictionRef.current.localEntities.get(evt.entityId);
        if (evt.spellId) {
          rendererRef.current?.triggerWindup(
            evt.entityId,
            SPELLS[evt.spellId]?.color ?? '#ff9800',
            evt.durationMs ?? 0,
            evt.spellId
          );
        } else if (attacker?.position && evt.targetX !== undefined && evt.targetY !== undefined) {
          const dx = evt.targetX - attacker.position.x;
          const dy = evt.targetY - attacker.position.y;
          if (Math.abs(dx) > Math.abs(dy)) attacker.position.dir = dx > 0 ? 'right' : 'left';
          else if (Math.abs(dy) > 0.01) attacker.position.dir = dy > 0 ? 'down' : 'up';
          rendererRef.current?.triggerWindup(
            evt.entityId,
            '#ffd54f',
            Math.round((evt.durationMs ?? 650) * 0.35)
          );
          rendererRef.current?.triggerAttack(
            evt.entityId,
            attacker.position.x,
            attacker.position.y,
            evt.targetX,
            evt.targetY,
            evt.durationMs ?? 650
          );
        }
      } else if (evt.type === 'entity_died') {
        const entity = predictionRef.current.localEntities.get(evt.entityId);
        const x = entity?.position?.x ?? evt.targetX ?? 0;
        const y = entity?.position?.y ?? evt.targetY ?? 0;
        const source = lastDamageSourceRef.current.get(evt.entityId);
        const killerId = lastDamageAttackerIdRef.current.get(evt.entityId) ?? lastSpellCasterRef.current ?? playerId;
        rendererRef.current?.triggerDeath(evt.entityId, x, y, source?.x, source?.y, !!entity?.combat?.isEnemy, killerId);
      } else if (evt.type === 'entity_respawned') {
        const entity = predictionRef.current.localEntities.get(evt.entityId);
        if (entity?.position) rendererRef.current?.triggerRespawn(evt.entityId, entity.position.x, entity.position.y);
      } else if (evt.type === 'attack_hit') {
        const attacker = predictionRef.current.localEntities.get(evt.entityId);
        const targetId = evt.targetEntityId ?? evt.entityId;
        const target = evt.targetEntityId === undefined
          ? undefined
          : predictionRef.current.localEntities.get(evt.targetEntityId);
        const tx = target?.position?.x ?? evt.targetX ?? 0;
        const ty = target?.position?.y ?? evt.targetY ?? 0;
        if (attacker?.position) {
          lastDamageSourceRef.current.set(targetId, { x: attacker.position.x, y: attacker.position.y });
        }
        lastDamageAttackerIdRef.current.set(targetId, evt.entityId);
        rendererRef.current?.triggerHit(targetId, tx, ty, evt.value ?? 0, false, '#ff7043', evt.entityId);
      } else if (evt.type === 'damage_tick') {
        const target = predictionRef.current.localEntities.get(evt.entityId);
        const tx = target?.position?.x ?? evt.targetX ?? 0;
        const ty = target?.position?.y ?? evt.targetY ?? 0;
        rendererRef.current?.triggerHit(evt.entityId, tx, ty, evt.value ?? 0, false, SPELLS[evt.spellId ?? '']?.color ?? '#ff5722');
      } else if (evt.type === 'spell_committed' && evt.spellId) {
        lastSpellCasterRef.current = evt.entityId;
        retroSound.playSpellCast(evt.spellId);
        if (rendererRef.current) {
          const caster = predictionRef.current.localEntities.get(evt.entityId);
          const cx = caster?.position?.x ?? evt.targetX ?? 0;
          const cy = caster?.position?.y ?? evt.targetY ?? 0;
          rendererRef.current.spawnSpellEffect(evt.entityId, evt.spellId, cx, cy, evt.targetX ?? cx, evt.targetY ?? cy);
        }
      } else if (evt.type === 'spell_impact' && evt.spellId) {
        retroSound.playSpellImpact(evt.spellId);
        if (rendererRef.current) {
          const target = predictionRef.current.localEntities.get(evt.entityId);
          const tx = target?.position?.x ?? evt.targetX ?? 0;
          const ty = target?.position?.y ?? evt.targetY ?? 0;
          if ((evt.value ?? 0) < 0) {
            const damage = Math.abs(evt.value!);
            if (evt.targetX !== undefined && evt.targetY !== undefined) {
              lastDamageSourceRef.current.set(evt.entityId, { x: evt.targetX - 0.5, y: evt.targetY + 0.25 });
            }
            if (lastSpellCasterRef.current !== null) {
              lastDamageAttackerIdRef.current.set(evt.entityId, lastSpellCasterRef.current);
            }
            rendererRef.current.triggerHit(evt.entityId, tx, ty, damage, evt.spellId === 'meteor', SPELLS[evt.spellId]?.color ?? '#ff5252');
          } else {
            rendererRef.current.spawnFloatingText(tx, ty, `+${evt.value} HP`, '#69f0ae', 2.8);
          }
        }
      } else if (evt.type === 'gather_committed' && evt.nodeId) {
        const node = serverRef.current.mapData.resourceNodes.find((n) => n.id === evt.nodeId);
        if (node) {
          retroSound.playGather(node.type);
          if (rendererRef.current) {
            const quantity = evt.quantity ?? node.yieldQuantity;
            const resolvedItemId = evt.itemId ?? node.yieldItemId;
            const item = ITEMS[resolvedItemId];
            const itemName = `${item?.pixelGlyph ?? ''} ${item?.name ?? 'ITEM'}`.trim();
            const durationMs = evt.durationMs ?? 1200;
            rendererRef.current.scheduleGatherFeedback(node.x, node.y, itemName, quantity, durationMs, evt.entityId, resolvedItemId);
          }
        }
      } else if (evt.type === 'craft_committed') {
        if (rendererRef.current) {
          const crafter = predictionRef.current.localEntities.get(evt.entityId);
          if (crafter?.position) {
            const item = ITEMS[evt.itemId ?? ''];
            const forge = serverRef.current.mapData.workstations.find((workstation) => workstation.type === 'forge');
            const durationMs = (evt.durationPerUnitMs ?? 1000) * (evt.batchSize ?? 1);
            rendererRef.current.startCraftEffect(
              forge?.x ?? crafter.position.x,
              forge?.y ?? crafter.position.y,
              durationMs,
              `FORGED +${evt.quantity} ${item?.pixelGlyph ?? ''} ${item?.name ?? evt.itemId?.toUpperCase() ?? 'ITEM'}`,
              evt.entityId,
              evt.itemId
            );
          }
        }
      } else if (evt.type === 'spell_interrupted') {
        if (rendererRef.current) {
          const player = predictionRef.current.localEntities.get(evt.entityId);
          if (player?.position) {
            rendererRef.current.spawnFloatingText(player.position.x, player.position.y, 'CAST INTERRUPTED', '#ff9800');
          }
        }
      }
    };

    let animationFrameId: number;
    let lastTime = performance.now();
    let uiThrottle = 0;

    const gameLoop = (currentTime: number) => {
      const rawDt = (currentTime - lastTime) / 1000;
      lastTime = currentTime;
      const dt = Math.min(rawDt, 0.05); // Clamped dt for stable simulation
      const timestampNow = Date.now();

      if (!isPaused) {
        // Continuous keyboard movement input
        const keys = keysHeld.current;
        let moveX = 0;
        let moveY = 0;
        if (keys.has('KeyW') || keys.has('ArrowUp')) moveY -= 1;
        if (keys.has('KeyS') || keys.has('ArrowDown')) moveY += 1;
        if (keys.has('KeyA') || keys.has('ArrowLeft')) moveX -= 1;
        if (keys.has('KeyD') || keys.has('ArrowRight')) moveX += 1;

        const player = predictionRef.current.localEntities.get(playerId);
        if (player && player.position && (moveX !== 0 || moveY !== 0)) {
          pendingGatherNodeId.current = null;
          const targetX = Math.round(player.position.x + moveX);
          const targetY = Math.round(player.position.y + moveY);

          if (targetX !== player.position.targetX || targetY !== player.position.targetY) {
            predictionRef.current.sendCommand({
              type: 'move',
              entityId: playerId,
              targetX,
              targetY,
              clientTimestamp: timestampNow,
            });
          }

          // Footstep audio
          if (timestampNow - lastFootstepTime.current > 320) {
            retroSound.playFootstep();
            lastFootstepTime.current = timestampNow;
          }
        }

        // Time dilation: apply user's slow-mo scale (0.1x, 0.25x, 0.5x, 1.0x) to both simulation and rendering!
        const simDt = dt * timeScaleRef.current;

        // Advance smooth entity movement & wander AI (zero teleportation for bots or player!)
        predictionRef.current.updateSimulation(simDt, timestampNow);

        const pendingNodeId = pendingGatherNodeId.current;
        const movingPlayer = predictionRef.current.localEntities.get(playerId);
        const pendingNode = pendingNodeId
          ? serverRef.current.mapData.resourceNodes.find((node) => node.id === pendingNodeId)
          : undefined;
        if (
          pendingNode &&
          movingPlayer?.position &&
          !movingPlayer.position.moving &&
          Math.hypot(pendingNode.x - movingPlayer.position.x, pendingNode.y - movingPlayer.position.y) <= RESOURCE_GATHER_RANGE
        ) {
          pendingGatherNodeId.current = null;
          predictionRef.current.sendCommand({
            type: 'gather',
            entityId: playerId,
            nodeId: pendingNode.id,
            clientTimestamp: timestampNow,
          });
        }

        // Synchronize non-position authoritative state (health, mana, active cast, inventory, crafting)
        const projected = serverRef.current.getCurrentState(timestampNow);
        for (const [id, authorEnt] of projected.entities) {
          const localEnt = predictionRef.current.localEntities.get(id);
          if (localEnt) {
            if (authorEnt.health) localEnt.health = authorEnt.health;
            if (authorEnt.mana) localEnt.mana = authorEnt.mana;
            if (authorEnt.spellbook) localEnt.spellbook = authorEnt.spellbook;
            if (authorEnt.inventory) localEnt.inventory = authorEnt.inventory;
            if (authorEnt.crafting) localEnt.crafting = authorEnt.crafting;
            if (authorEnt.combat) localEnt.combat = authorEnt.combat;
          } else {
            predictionRef.current.localEntities.set(id, JSON.parse(JSON.stringify(authorEnt)));
          }
        }
        for (const node of serverRef.current.mapData.resourceNodes) {
          const nodeState = projected.resourceNodes.get(node.id);
          node.lastHarvestTimestamp = nodeState?.lastHarvestTimestamp ?? 0;
          if (nodeState) node.respawnTimeMs = nodeState.nextRespawnTimestamp - nodeState.lastHarvestTimestamp;
        }

        // Update renderer FX, latency masks, camera, and netcode ghost at final committed state
        renderer.timeScale = timeScaleRef.current;
        renderer.pingMs = pingMsRef.current;
        renderer.showServerGhost = showServerGhostRef.current;
        renderer.serverGhost = {
          ...predictionRef.current.serverGhostPosition,
          pingMs: pingMsRef.current,
        };

        const entityList = Array.from(predictionRef.current.localEntities.values());
        renderer.update(dt, timestampNow, entityList);

        // Render Frame
        renderer.render(
          serverRef.current.mapData.tiles,
          serverRef.current.mapData.resourceNodes,
          serverRef.current.mapData.workstations,
          entityList,
          playerId,
          timestampNow
        );
      }

      // Throttle UI synchronization to ~10Hz
      uiThrottle += dt;
      if (uiThrottle >= 0.1) {
        uiThrottle = 0;
        syncUiFromState(timestampNow);
      }

      animationFrameId = requestAnimationFrame(gameLoop);
    };

    animationFrameId = requestAnimationFrame(gameLoop);

    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', handleResize);
    };
  }, [isPaused, syncUiFromState]);

  // Keyboard Event Handlers
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Avoid hotkeys when typing in input/select
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'SELECT') {
        return;
      }

      // Proximity chat: Enter focuses the chat box, C toggles chat on/off
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        keysHeld.current.clear();
        setChatFocusRequest((n) => n + 1);
        return;
      }
      if (e.code === 'KeyC' && !e.ctrlKey && !e.metaKey) {
        toggleChatRef.current();
        return;
      }

      keysHeld.current.add(e.code);

      // Spells 1-5
      if (['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].includes(e.code)) {
        const keyMap: Record<string, string> = {
          Digit1: 'fireball',
          Digit2: 'frostnova',
          Digit3: 'blink',
          Digit4: 'restoration',
          Digit5: 'meteor',
        };
        const spellId = keyMap[e.code];
        if (spellId) {
          handleCastSpell(spellId);
        }
      }

      // Gather / Interact with 'KeyE'
      if (e.code === 'KeyE') {
        handleInteract();
      }

      // Inventory with 'KeyI'
      if (e.code === 'KeyI') {
        setIsInventoryOpen((prev) => !prev);
      }

      // Forge with 'KeyF'
      if (e.code === 'KeyF') {
        setIsForgeOpen((prev) => !prev);
      }

      // Trade with 'KeyT'
      if (e.code === 'KeyT') {
        setIsTradeOpen((prev) => !prev);
      }

      // Inspector with 'Tab'
      if (e.code === 'Tab') {
        e.preventDefault();
        setIsInspectorOpen((prev) => !prev);
      }

      // Mute with 'KeyM'
      if (e.code === 'KeyM') {
        setIsMuted(retroSound.toggleMute());
      }

      // Pause with 'Escape' or 'KeyP'
      if (e.code === 'Escape' || e.code === 'KeyP') {
        setIsPaused((prev) => !prev);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      keysHeld.current.delete(e.code);
    };

    const handleBlur = () => {
      keysHeld.current.clear();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, []);

  // Handle pointer hover and clicks on canvas
  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!rendererRef.current) return;
    const tile = rendererRef.current.screenToWorldTile(e.clientX, e.clientY);
    rendererRef.current.targetTileX = tile.x;
    rendererRef.current.targetTileY = tile.y;
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!rendererRef.current) return;
    const tile = rendererRef.current.screenToWorldTile(e.clientX, e.clientY);

    // Check if clicked a resource node
    const node = serverRef.current.mapData.resourceNodes.find((n) => n.x === tile.x && n.y === tile.y);
    if (node) {
      const player = predictionRef.current.localEntities.get(playerId);
      if (!player?.position) return;
      pendingGatherNodeId.current = null;
      const distance = Math.hypot(node.x - player.position.x, node.y - player.position.y);
      if (distance <= RESOURCE_GATHER_RANGE && !player.position.moving) {
        predictionRef.current.sendCommand({
          type: 'gather',
          entityId: playerId,
          nodeId: node.id,
          clientTimestamp: Date.now(),
        });
      } else {
        const approach = findResourceApproachPosition(
          node,
          player.position.x,
          player.position.y,
          serverRef.current.mapData.tiles
        );
        if (!approach) {
          setCommandError('There is no nearby place to gather from');
          return;
        }
        pendingGatherNodeId.current = node.id;
        predictionRef.current.sendCommand({
          type: 'move',
          entityId: playerId,
          targetX: approach.x,
          targetY: approach.y,
          clientTimestamp: Date.now(),
        });
      }
      return;
    }

    pendingGatherNodeId.current = null;

    // Check if clicked the Grand Forge
    const forge = serverRef.current.mapData.workstations.find((w) => w.x === tile.x && w.y === tile.y);
    if (forge) {
      setIsForgeOpen(true);
      return;
    }

    // Otherwise click to move to target tile
    predictionRef.current.sendCommand({
      type: 'move',
      entityId: playerId,
      targetX: tile.x,
      targetY: tile.y,
      clientTimestamp: Date.now(),
    });
  };

  const handleCastSpell = (spellId: string) => {
    pendingGatherNodeId.current = null;
    const renderer = rendererRef.current;
    const targetX = renderer ? renderer.targetTileX : 15;
    const targetY = renderer ? renderer.targetTileY : 12;
    const castTimestamp = Date.now();

    const result = predictionRef.current.sendCommand({
      type: 'cast_spell',
      entityId: playerId,
      spellId,
      targetX,
      targetY,
      clientTimestamp: castTimestamp,
    });
    if (!result.success) {
      retroSound.playCooldownBlocked();
      if (result.reason) {
        setCommandError(result.reason);
        if (commandErrorTimeout.current) clearTimeout(commandErrorTimeout.current);
        commandErrorTimeout.current = setTimeout(() => setCommandError(null), 1600);
      }
    } else {
      syncUiFromState(castTimestamp);
    }
  };

  const handleInteract = () => {
    const player = predictionRef.current.localEntities.get(playerId);
    if (!player || !player.position || player.position.moving) return;
    const px = player.position.x;
    const py = player.position.y;

    // Find closest resource node within gathering range
    let closestNode = null;
    let minDist = RESOURCE_GATHER_RANGE;
    for (const node of serverRef.current.mapData.resourceNodes) {
      const dist = Math.hypot(node.x - px, node.y - py);
      if (dist <= minDist) {
        minDist = dist;
        closestNode = node;
      }
    }

    if (closestNode) {
      predictionRef.current.sendCommand({
        type: 'gather',
        entityId: playerId,
        nodeId: closestNode.id,
        clientTimestamp: Date.now(),
      });
      return;
    }

    // Check if near Forge
    for (const ws of serverRef.current.mapData.workstations) {
      const dist = Math.hypot(ws.x - px, ws.y - py);
      if (dist <= RESOURCE_GATHER_RANGE) {
        setIsForgeOpen(true);
        return;
      }
    }

    const nearbyPeer = onlinePeersRef.current.find((peer) => {
      const peerEntity = predictionRef.current.localEntities.get(peer.id);
      return peerEntity?.position && Math.hypot(peerEntity.position.x - px, peerEntity.position.y - py) < 3.0;
    });
    if (nearbyPeer) {
      setSelectedTradeTargetId(nearbyPeer.id);
      setIsTradeOpen(true);
    }
  };

  const handleCraft = (recipeId: string, batchSize: number) => {
    predictionRef.current.sendCommand({
      type: 'craft',
      entityId: playerId,
      recipeId,
      batchSize,
      clientTimestamp: Date.now(),
    });
  };

  const handleTrade = (targetId: number, itemId: string, quantity: number) => {
    predictionRef.current.sendCommand({
      type: 'trade',
      entityId: playerId,
      tradeTargetId: targetId,
      tradeItemId: itemId,
      tradeQuantity: quantity,
      clientTimestamp: Date.now(),
    });
  };

  const handleLogoutReconnect = () => {
    const metric = predictionRef.current.logoutAndReconnect();
    setReconnectMetric(metric);
    syncUiFromState(Date.now());
    if (rendererRef.current) {
      rendererRef.current.spawnFloatingText(15, 12, 'RECONNECTED <1ms (0 TIMERS)', '#00e5ff');
    }
  };

  const handleReplayFromGenesis = () => {
    const replay = serverRef.current.replayFromGenesis();
    syncUiFromState(Date.now());
    if (rendererRef.current) {
      rendererRef.current.spawnFloatingText(15, 12, `REPLAYED ${replay.eventCount} EVENTS (${replay.durationMs}ms)`, '#69f0ae');
    }
  };

  return (
    <div className={`relative w-full h-full flex flex-col bg-[#0b0e14] overflow-hidden ${isCrtEnabled ? 'crt-overlay' : ''}`}>
      {/* Top Status & Netcode Control Bar */}
      <NetcodeBar
        pingMs={pingMs}
        timeScale={timeScale}
        showServerGhost={showServerGhost}
        onlinePlayerCount={onlinePlayerCount}
        internetStatus={internetStatus}
        isMuted={isMuted}
        isCrtEnabled={isCrtEnabled}
        isInspectorOpen={isInspectorOpen}
        isPaused={isPaused}
        onSetTimeScale={(s) => setTimeScale(s)}
        onSetPing={(p) => {
          setPingMs(p);
          predictionRef.current.setSimulatedPing(p);
        }}
        onToggleInternet={() => predictionRef.current.multiTab.toggleInternet()}
        onToggleGhost={() => setShowServerGhost(!showServerGhost)}
        onToggleMute={() => setIsMuted(retroSound.toggleMute())}
        onToggleCrt={() => setIsCrtEnabled(!isCrtEnabled)}
        onToggleInspector={() => setIsInspectorOpen(!isInspectorOpen)}
        onLogoutReconnect={handleLogoutReconnect}
        onSpawnPeer={() => {
          predictionRef.current.spawnSimulatedPeer();
          syncUiFromState(Date.now());
          if (rendererRef.current) {
            rendererRef.current.spawnFloatingText(16, 11, 'PEER BOT JOINED', '#b388ff');
          }
        }}
        onOpenHelp={() => setIsHelpOpen(true)}
        onTogglePause={() => setIsPaused(!isPaused)}
        onStepFrame={() => {
          if (rendererRef.current) {
            rendererRef.current.timeScale = timeScaleRef.current;
            rendererRef.current.pingMs = pingMsRef.current;
            const entityList = Array.from(predictionRef.current.localEntities.values());
            rendererRef.current.update(0.033, Date.now(), entityList);
            rendererRef.current.render(
              serverRef.current.mapData.tiles,
              serverRef.current.mapData.resourceNodes,
              serverRef.current.mapData.workstations,
              entityList,
              playerId,
              Date.now()
            );
          }
        }}
        lastReconnectMetric={reconnectMetric}
      />

      {commandError && (
        <div role="alert" className="absolute top-12 left-1/2 -translate-x-1/2 z-50 px-3 py-2 bg-red-950/95 border border-red-500/70 rounded text-xs text-red-100 font-mono shadow-lg">
          {commandError}
        </div>
      )}

      {/* Main Viewport Container */}
      <div className="relative flex-1 w-full h-full overflow-hidden bg-black">
        {/* Isolated Canvas Mount (No React state re-renders inside) */}
        <canvas
          ref={canvasRef}
          onClick={handleCanvasClick}
          onMouseMove={handleMouseMove}
          className="absolute inset-0 w-full h-full cursor-crosshair pixel-art block"
        />

        {playerHp <= 0 && (
          <div className="defeated-overlay absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-950/75 pointer-events-none">
            <div className="font-pixel text-2xl sm:text-4xl text-red-400 drop-shadow-[0_0_18px_rgba(248,113,113,0.8)]">DEFEATED</div>
            <div className="mt-4 text-sm text-slate-200 font-mono">Returning to camp in a few seconds...</div>
          </div>
        )}

        {craftNotification && (
          <div key={craftNotification} className="craft-complete-toast absolute top-4 left-1/2 -translate-x-1/2 z-30 px-4 py-3 bg-emerald-950/95 border-2 border-emerald-400 rounded-lg text-emerald-100 font-pixel text-[10px] sm:text-xs shadow-[0_0_24px_rgba(52,211,153,0.65)]">
            {craftNotification}
          </div>
        )}

        <ProximityChat
          enabled={isChatEnabled}
          messages={chatMessages}
          nearbyCount={nearbyChatCount}
          focusRequest={chatFocusRequest}
          onToggle={toggleChat}
          onSend={handleSendChat}
        />

        {/* Floating Quick Action Dock (Bottom Right) */}
        <div className="absolute bottom-4 right-4 flex items-center gap-2 z-20 pointer-events-auto">
          <button
            onClick={() => setIsInventoryOpen(true)}
            title="Open Adventurer Inventory [I]"
            className="p-2.5 bg-slate-900/90 hover:bg-slate-800 text-slate-300 border border-slate-700 rounded-xl shadow-lg flex items-center gap-1.5 font-pixel text-[9px] cursor-pointer transition-transform hover:scale-105"
          >
            <Backpack className="w-4 h-4 text-cyan-400" />
            <span className="hidden sm:inline">BAG [I]</span>
          </button>

          <button
            onClick={() => setIsForgeOpen(true)}
            title="Open Grand Forge [F]"
            className="p-2.5 bg-slate-900/90 hover:bg-slate-800 text-slate-300 border border-amber-700/60 rounded-xl shadow-lg flex items-center gap-1.5 font-pixel text-[9px] cursor-pointer transition-transform hover:scale-105"
          >
            <Flame className="w-4 h-4 text-amber-400" />
            <span className="hidden sm:inline">FORGE [F]</span>
          </button>

          <button
            onClick={() => {
              setSelectedTradeTargetId(onlinePeers[0]?.id ?? null);
              setIsTradeOpen(true);
            }}
            title="Barter & Trade [T]"
            className="p-2.5 bg-slate-900/90 hover:bg-slate-800 text-slate-300 border border-cyan-700/60 rounded-xl shadow-lg flex items-center gap-1.5 font-pixel text-[9px] cursor-pointer transition-transform hover:scale-105"
          >
            <ArrowLeftRight className="w-4 h-4 text-cyan-300" />
            <span className="hidden sm:inline">TRADE [T]</span>
          </button>
        </div>

        {/* Bottom Center: Spell Action Bar & Cast Progress */}
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 pointer-events-none flex justify-center w-full">
          <SpellActionBar
            currentHp={playerHp}
            maxHp={playerMaxHp}
            currentMp={playerMp}
            maxMp={playerMaxMp}
            lastCastTimestamps={lastCastTimestamps}
            lastGlobalCastTimestamp={lastGlobalCastTimestamp}
            activeCast={activeCast}
            now={now}
            onCastSpell={handleCastSpell}
          />
        </div>
      </div>

      {/* Live Timeline & Protobuf Wire Inspector */}
      {isInspectorOpen && (
        <TimelineInspector
          committedEvents={committedEvents}
          pendingCommands={predictionRef.current.pendingCommands}
          packetHistory={packetHistory}
          onClose={() => setIsInspectorOpen(false)}
          onReplayFromGenesis={handleReplayFromGenesis}
          onTestReconnect={handleLogoutReconnect}
        />
      )}

      {/* Modals */}
      {isForgeOpen && (
        <GrandForgeModal
          inventorySlots={inventorySlots}
          activeJob={activeCraftJob}
          now={now}
          onCraft={handleCraft}
          onClose={() => setIsForgeOpen(false)}
        />
      )}

      {isInventoryOpen && (
        <InventoryModal
          slots={inventorySlots}
          maxSlots={16}
          onUseItem={(itemId) => {
            predictionRef.current.sendCommand({
              type: 'use_item',
              entityId: playerId,
              itemId,
              clientTimestamp: Date.now(),
            });
          }}
          onClose={() => setIsInventoryOpen(false)}
        />
      )}

      {isTradeOpen && (
        <TradeModal
          playerSlots={inventorySlots}
          partners={onlinePeers}
          preferredPartnerId={selectedTradeTargetId}
          onConfirmTrade={handleTrade}
          onClose={() => setIsTradeOpen(false)}
        />
      )}

      {(isPaused || isHelpOpen) && (
        <StatusModal
          type={isPaused ? 'pause' : 'help'}
          onResume={() => {
            setIsPaused(false);
            setIsHelpOpen(false);
          }}
          onRestart={handleReplayFromGenesis}
          onClose={() => {
            setIsPaused(false);
            setIsHelpOpen(false);
          }}
        />
      )}
    </div>
  );
};

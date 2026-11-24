/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Namespace import: loads in Node too (peerjs ships CommonJS there), so the network can be unit-tested.
import * as PeerJS from 'peerjs';
import { type DataConnection, type Peer } from 'peerjs';
import { type ClientCommand, type ServerEvent } from '../../shared/protocol/schema.ts';
import { createCodec, type Codec } from '../../shared/protocol/protobufCodec.ts';
import { type Entity } from '../../shared/ecs/types.ts';
import { type NetcodeConfig } from '../../shared/game/types.ts';

export interface NetworkOptions {
  /** Room, channel prefix and signaling server: the game's `config.netcode`. */
  netcode: NetcodeConfig;
  /** The game's codec (core envelope + its extension fields). Defaults to the core codec. */
  codec?: Codec;
  /** Classes a new player's `classType` is picked from (the game's `config.player.classes`). */
  classes?: readonly string[];
}

/** Who sent a channel message, as the network knows them (not as the message claims). */
export interface ChannelSender {
  tabId: string;
  entityId: number;
  name?: string;
}

export type ChannelHandler = (payload: unknown, from: ChannelSender) => void;

export interface MultiTabPeer {
  tabId: string;
  peerId?: string;
  entityId: number;
  name: string;
  classType: string;
  lastSeen: number;
  isHost?: boolean;
  /** When this player joined the realm (their clock). Without a host, the earliest member leads. */
  joinedAt?: number;
  /** Whether this player has joined proximity voice. */
  voiceEnabled?: boolean;
}

export type MultiTabMessage =
  | { type: 'hello'; msgId: string; tabId: string; peerId?: string; entityId: number; name: string; classType: MultiTabPeer['classType']; joinedAt?: number; isHost?: boolean; voiceEnabled?: boolean }
  | { type: 'heartbeat'; msgId: string; tabId: string; peerId?: string; entityId: number; name: string; classType: MultiTabPeer['classType']; joinedAt?: number; isHost?: boolean; voiceEnabled?: boolean }
  | { type: 'goodbye'; msgId: string; tabId: string; entityId: number }
  | { type: 'binary_command'; msgId: string; tabId: string; peerId?: string; entityId: number; name: string; classType: MultiTabPeer['classType']; joinedAt?: number; requestId: string; binary: Uint8Array | number[] }
  | { type: 'command_rejected'; msgId: string; tabId: string; targetTabId: string; requestId: string; reason: string }
  | { type: 'binary_event'; msgId: string; tabId: string; peerId?: string; entityId: number; name: string; classType: MultiTabPeer['classType']; joinedAt?: number; binary: Uint8Array | number[] }
  | { type: 'sync_request'; msgId: string; tabId: string; peerId?: string; entityId: number; name: string; classType: MultiTabPeer['classType']; joinedAt?: number; }
  | {
      type: 'sync_snapshot';
      msgId: string;
      tabId: string;
      targetTabId: string;
      entities: Entity[];
      events: Array<Uint8Array | number[]>;
      resourceNodes?: Array<{ id: string; lastHarvestTimestamp: number; nextRespawnTimestamp: number }>;
    }
  | { type: 'bot_spawn_request'; msgId: string; tabId: string; entity: Entity }
  | { type: 'bot_spawn'; msgId: string; tabId: string; entity: Entity }
  | { type: 'peer_directory'; msgId: string; tabId: string; peers: string[] }
  /** Non-authoritative messages between players (chat, emotes…), see `channel()`. */
  | { type: 'channel'; msgId: string; tabId: string; entityId: number; channel: string; payload: unknown };

export type DistributiveOmit<T, K extends keyof any> = T extends any ? Omit<T, K> : never;

export type InternetStatus = 'disabled' | 'connecting' | 'online' | 'error';

/**
 * P2P Realm Coordinator using PeerJS (WebRTC DataChannel mesh)
 * with BroadcastChannel zero-latency local fallback.
 * The Host peer acts as the authoritative realm simulator.
 */
export class MultiTabNetwork {
  /** Same-browser transport between tabs. */
  private localChannel: BroadcastChannel | null = null;
  private peer: Peer | null = null;
  private peerConnections: Map<string, DataConnection> = new Map();
  private processedMsgIds: Set<string> = new Set();
  private localTabs = new Set<string>();
  private messageSeq = 0;
  private readonly netcode: NetcodeConfig;
  private readonly codec: Codec;
  private readonly channelHandlers = new Map<string, Set<ChannelHandler>>();

  public tabId: string;
  /** When this tab joined the realm. */
  public readonly joinedAt: number;
  public peerId: string = '';
  public roomId: string;
  public localEntityId: number;
  public localName: string;
  public localClass: MultiTabPeer['classType'];
  public isHost = false;
  public localVoiceEnabled = false;
  public internetStatus: InternetStatus = 'connecting';
  public onlinePlayerCount = 1;
  public peers: Map<string, MultiTabPeer> = new Map();
  public bots: Map<number, Entity> = new Map();

  public onRemoteCommand?: (cmd: ClientCommand, peer: MultiTabPeer, requestId: string) => void;
  public onRemoteEvent?: (evt: ServerEvent, peer: MultiTabPeer) => void;
  public onCommandRejected?: (requestId: string, reason: string) => void;
  public onPeerChange?: (peerCount: number, peers: MultiTabPeer[]) => void;
  public onSyncRequest?: (requesterTabId: string) => void;
  public onSyncSnapshot?: (
    entities: Entity[],
    events: ServerEvent[],
    resourceNodes?: Array<{ id: string; lastHarvestTimestamp: number; nextRespawnTimestamp: number }>
  ) => void;
  public onBotSpawn?: (entity: Entity) => void;
  public onInternetStatusChange?: (status: InternetStatus) => void;
  public onOnlinePlayerCountChange?: (count: number) => void;
  /** Fired whenever a (new) PeerJS peer finishes connecting to the signaling server. */
  public onPeerOpen?: (peer: Peer) => void;

  private heartbeatInterval: ReturnType<typeof setInterval> | null = null;
  private reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private beforeUnloadHandler: (() => void) | null = null;

  constructor(options: NetworkOptions) {
    this.joinedAt = Date.now();
    this.netcode = options.netcode;
    this.codec = options.codec ?? createCodec();
    this.tabId = `tab_${this.randomHex(10)}`;

    // Resolve room ID from URL query (?room=...) or default to a stable shared room
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const rawRoom = params.get('room') || this.netcode.defaultRoom;
      this.roomId = rawRoom.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || this.netcode.defaultRoom;
    } else {
      this.roomId = this.netcode.defaultRoom;
    }

    this.localEntityId = this.registerThisTab();

    const classOptions = options.classes?.length ? options.classes : ['player'];
    this.localClass = classOptions[Math.floor(Math.random() * classOptions.length)];
    this.localName = `Traveler ${this.localEntityId.toString(36).slice(-5)}`;

    if (typeof window !== 'undefined') {
      // 1. Local sub-millisecond tab communication via BroadcastChannel
      if ('BroadcastChannel' in window) {
        try {
          this.localChannel = new BroadcastChannel(`${this.netcode.channelPrefix}_bc_${this.roomId}`);
          this.localChannel.onmessage = (event: MessageEvent<MultiTabMessage>) => this.handleMessage(event.data, 'local');
        } catch (err) {
          console.warn('BroadcastChannel initialization failed:', err);
        }
      }

      // 2. Start PeerJS WebRTC P2P mesh
      this.initPeerJS();

      // 3. Periodic heartbeat to keep tab registry and WebRTC mesh alive
      this.heartbeatInterval = setInterval(() => {
        this.refreshTabRegistry();
        const heartbeat = this.createMessage<MultiTabMessage>({
          type: 'heartbeat',
          tabId: this.tabId,
          peerId: this.peerId,
          entityId: this.localEntityId,
          name: this.localName,
          classType: this.localClass,
          joinedAt: this.joinedAt,
          isHost: this.isHost,
          voiceEnabled: this.localVoiceEnabled,
        });
        this.broadcast(heartbeat);
        this.broadcastP2P(heartbeat);
        this.purgeStalePeers();
      }, 1500);

      this.beforeUnloadHandler = () => {
        this.unregisterThisTab();
        const goodbye = this.createMessage<MultiTabMessage>({
          type: 'goodbye',
          tabId: this.tabId,
          entityId: this.localEntityId,
        });
        this.broadcast(goodbye);
        this.broadcastP2P(goodbye);
        this.destroy();
      };
      window.addEventListener('beforeunload', this.beforeUnloadHandler);
    }
  }

  private nextMsgId(): string {
    return `${this.tabId}:${++this.messageSeq}`;
  }

  private createMessage<T extends MultiTabMessage>(msg: DistributiveOmit<T, 'msgId'>): T {
    return { ...(msg as any), msgId: this.nextMsgId() } as T;
  }

  private randomHex(byteLength: number): string {
    const bytes = new Uint8Array(byteLength);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  public get isLeader(): boolean {
    if (this.isHost) return true;
    const peers = Array.from(this.peers.values());
    if (peers.some((p) => p.isHost)) return false;
    // No host (it left, or PeerJS is unreachable): the member who joined first leads, so a
    // newcomer never takes over a realm whose history it hasn't synced. Ties: lowest entity id.
    const me = { joinedAt: this.joinedAt, entityId: this.localEntityId };
    return peers.every((p) => MultiTabNetwork.ranksBefore(me, p));
  }

  /** Whether `peer` is the realm's authority, by the same rule as `isLeader`. */
  public isAuthority(peer: MultiTabPeer): boolean {
    const peers = Array.from(this.peers.values());
    if (peers.some((p) => p.isHost)) return !!peer.isHost;
    const me = { joinedAt: this.joinedAt, entityId: this.localEntityId };
    return MultiTabNetwork.ranksBefore(peer, me) && peers.every((p) => p === peer || MultiTabNetwork.ranksBefore(peer, p));
  }

  /** Leadership order without a host: earlier joinedAt first; peers that don't send it fall back to entity id. */
  private static ranksBefore(a: { joinedAt?: number; entityId: number }, b: { joinedAt?: number; entityId: number }): boolean {
    if (a.joinedAt !== undefined && b.joinedAt !== undefined && a.joinedAt !== b.joinedAt) return a.joinedAt < b.joinedAt;
    return a.entityId <= b.entityId;
  }

  private randomEntityId(usedIds: Set<number>): number {
    const range = 0xffff - 1000 + 1;
    for (let attempt = 0; attempt < 32; attempt++) {
      const bytes = new Uint32Array(1);
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
      else bytes[0] = Math.floor(Math.random() * 0x1_0000_0000);
      const id = 1000 + (bytes[0] % range);
      if (!usedIds.has(id)) return id;
    }
    throw new Error('Could not allocate a unique player ID for this browser tab');
  }

  private registerThisTab(): number {
    const fallbackId = this.randomEntityId(new Set());
    if (typeof localStorage === 'undefined') return fallbackId;
    try {
      const now = Date.now();
      const raw = localStorage.getItem(`${this.netcode.channelPrefix}_active_tabs_${this.roomId}`);
      let tabs: Array<{ tabId: string; entityId: number; lastSeen: number }> = raw ? JSON.parse(raw) : [];
      tabs = tabs.filter((tab) => now - tab.lastSeen < 6000);
      const usedIds = new Set(tabs.map((tab) => tab.entityId));
      const entityId = this.randomEntityId(usedIds);
      tabs.push({ tabId: this.tabId, entityId, lastSeen: now });
      localStorage.setItem(`${this.netcode.channelPrefix}_active_tabs_${this.roomId}`, JSON.stringify(tabs));
      return entityId;
    } catch (err) {
      console.warn('Could not register tab in local storage:', err);
      return fallbackId;
    }
  }

  private refreshTabRegistry() {
    if (typeof localStorage === 'undefined') return;
    try {
      const now = Date.now();
      const raw = localStorage.getItem(`${this.netcode.channelPrefix}_active_tabs_${this.roomId}`);
      let tabs: Array<{ tabId: string; entityId: number; lastSeen: number }> = raw ? JSON.parse(raw) : [];
      tabs = tabs.filter((tab) => now - tab.lastSeen < 6000);
      const me = tabs.find((tab) => tab.tabId === this.tabId);
      if (me) me.lastSeen = now;
      else tabs.push({ tabId: this.tabId, entityId: this.localEntityId, lastSeen: now });
      localStorage.setItem(`${this.netcode.channelPrefix}_active_tabs_${this.roomId}`, JSON.stringify(tabs));
    } catch (err) {
      console.warn('Could not refresh tab registration:', err);
    }
  }

  private unregisterThisTab() {
    if (typeof localStorage === 'undefined') return;
    try {
      const raw = localStorage.getItem(`${this.netcode.channelPrefix}_active_tabs_${this.roomId}`);
      if (!raw) return;
      const tabs: Array<{ tabId: string; entityId: number; lastSeen: number }> = JSON.parse(raw);
      localStorage.setItem(
        `${this.netcode.channelPrefix}_active_tabs_${this.roomId}`,
        JSON.stringify(tabs.filter((tab) => tab.tabId !== this.tabId))
      );
    } catch (err) {
      console.warn('Could not unregister this tab:', err);
    }
  }

  private identity() {
    return {
      tabId: this.tabId,
      peerId: this.peerId,
      entityId: this.localEntityId,
      name: this.localName,
      classType: this.localClass,
      joinedAt: this.joinedAt,
      isHost: this.isHost,
    };
  }

  // -------------------------------------------------------------
  // PeerJS WebRTC P2P Mesh Architecture
  // -------------------------------------------------------------
  private initPeerJS() {
    if (typeof window === 'undefined') return;
    this.setInternetStatus('connecting');

    const hostPeerId = `${this.roomId}-host`;

    // Attempt 1: Try to register as Room Host
    try {
      const hostCandidate = new PeerJS.Peer(hostPeerId, this.peerOptions());

      let hostFailed = false;

      hostCandidate.on('open', (id) => {
        if (hostFailed) return;
        this.peer = hostCandidate;
        this.peerId = id;
        this.isHost = true;
        this.setInternetStatus('online');
        this.setupPeerEventHandlers(hostCandidate);
        console.log(`[P2P] Established as realm HOST: ${id}`);
        this.onPeerOpen?.(hostCandidate);
        this.broadcastHello();
      });

      hostCandidate.on('error', (err: any) => {
        // If host ID is already taken, this tab is a Client!
        if (err.type === 'unavailable-id') {
          hostFailed = true;
          hostCandidate.destroy();
          this.initClientPeer(hostPeerId);
        } else {
          console.warn('[P2P] Host candidate error:', err.type, err.message);
          if (!this.peer) {
            hostFailed = true;
            hostCandidate.destroy();
            this.initClientPeer(hostPeerId);
          }
        }
      });
    } catch (err) {
      console.error('[P2P] Failed to initialize host peer:', err);
      this.initClientPeer(hostPeerId);
    }
  }

  private peerOptions() {
    const server = this.netcode.peerServer;
    return server ? { debug: 1, host: server.host, port: server.port, path: server.path, secure: server.secure } : { debug: 1 };
  }

  /** The live PeerJS peer (null while offline / reconnecting). Used by proximity voice for media calls. */
  public get activePeer(): Peer | null {
    return this.peer && !this.peer.destroyed && this.peer.open ? this.peer : null;
  }

  /** Advertise whether we've joined proximity voice (sent immediately, then with every heartbeat). */
  public setVoiceEnabled(enabled: boolean) {
    this.localVoiceEnabled = enabled;
    const heartbeat = this.createMessage<MultiTabMessage>({
      type: 'heartbeat',
      tabId: this.tabId,
      peerId: this.peerId,
      entityId: this.localEntityId,
      name: this.localName,
      classType: this.localClass,
      joinedAt: this.joinedAt,
      isHost: this.isHost,
      voiceEnabled: enabled,
    });
    this.broadcastEverywhere(heartbeat);
  }

  private initClientPeer(hostPeerId: string) {
    const clientPeerId = `${this.roomId}-p-${this.randomHex(5)}`;
    try {
      const clientPeer = new PeerJS.Peer(clientPeerId, this.peerOptions());

      clientPeer.on('open', (id) => {
        this.peer = clientPeer;
        this.peerId = id;
        this.isHost = false;
        this.setInternetStatus('online');
        this.setupPeerEventHandlers(clientPeer);
        console.log(`[P2P] Established as realm CLIENT: ${id}`);
        this.onPeerOpen?.(clientPeer);

        // Connect directly to Host
        this.connectToPeer(hostPeerId);
        this.broadcastHello();
      });

      clientPeer.on('error', (err: any) => {
        console.warn('[P2P] Client peer error:', err.type, err.message);
        this.setInternetStatus('error');
        this.scheduleReconnect();
      });
    } catch (err) {
      console.error('[P2P] Failed to initialize client peer:', err);
      this.setInternetStatus('error');
      this.scheduleReconnect();
    }
  }

  private setupPeerEventHandlers(p: Peer) {
    p.on('connection', (conn) => {
      this.setupConnection(conn);
    });

    p.on('disconnected', () => {
      console.warn('[P2P] Disconnected from PeerJS signaling broker. Reconnecting...');
      if (!p.destroyed) p.reconnect();
    });

    p.on('close', () => {
      console.warn('[P2P] Peer closed.');
      this.setInternetStatus('disabled');
    });
  }

  private connectToPeer(remotePeerId: string) {
    if (!this.peer || this.peer.destroyed || remotePeerId === this.peerId) return;
    if (this.peerConnections.has(remotePeerId)) return;

    try {
      const conn = this.peer.connect(remotePeerId, { reliable: true });
      this.setupConnection(conn);
    } catch (err) {
      console.warn(`[P2P] Could not initiate connection to ${remotePeerId}:`, err);
    }
  }

  private setupConnection(conn: DataConnection) {
    conn.on('open', () => {
      this.peerConnections.set(conn.peer, conn);
      this.updatePlayerCount();

      // Exchange identities
      const hello = this.createMessage<MultiTabMessage>({
        type: 'hello',
        tabId: this.tabId,
        peerId: this.peerId,
        entityId: this.localEntityId,
        name: this.localName,
        classType: this.localClass,
        joinedAt: this.joinedAt,
        isHost: this.isHost,
        voiceEnabled: this.localVoiceEnabled,
      });
      this.sendDirect(conn, hello);

      // If client, request realm sync from host immediately
      if (!this.isHost && conn.peer === `${this.roomId}-host`) {
        const syncReq = this.createMessage<MultiTabMessage>({
          type: 'sync_request',
          tabId: this.tabId,
          peerId: this.peerId,
          entityId: this.localEntityId,
          name: this.localName,
          classType: this.localClass,
          joinedAt: this.joinedAt,
        });
        this.sendDirect(conn, syncReq);
      }

      // If host, notify newly connected peer of all known peers so they mesh
      if (this.isHost) {
        const knownPeers = Array.from(this.peerConnections.keys());
        const directory = this.createMessage<MultiTabMessage>({
          type: 'peer_directory',
          tabId: this.tabId,
          peers: knownPeers,
        });
        this.sendDirect(conn, directory);
      }
    });

    conn.on('data', (raw: any) => {
      try {
        let msg: MultiTabMessage;
        if (typeof raw === 'string') {
          msg = JSON.parse(raw);
        } else if (typeof raw === 'object' && raw !== null) {
          msg = raw;
        } else {
          return;
        }
        // Normalize any encoded Uint8Array bytes
        this.normalizeMessageBytes(msg);
        this.handleMessage(msg, 'internet');
      } catch (err) {
        console.error('[P2P] Failed to process received data packet:', err);
      }
    });

    conn.on('close', () => {
      this.peerConnections.delete(conn.peer);
      this.updatePlayerCount();
      // If host disconnected and we are client, attempt to promote to host
      if (!this.isHost && conn.peer === `${this.roomId}-host`) {
        console.log('[P2P] Host disconnected; attempting host promotion...');
        this.scheduleReconnect();
      }
    });

    conn.on('error', (err) => {
      console.warn(`[P2P] Connection error with peer ${conn.peer}:`, err);
      this.peerConnections.delete(conn.peer);
      this.updatePlayerCount();
    });
  }

  private normalizeMessageBytes(msg: any) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.binary && typeof msg.binary === 'object' && !(msg.binary instanceof Uint8Array)) {
      if (Array.isArray(msg.binary)) {
        msg.binary = Uint8Array.from(msg.binary);
      } else if (msg.binary.__aetheriaBytes && Array.isArray(msg.binary.__aetheriaBytes)) {
        msg.binary = Uint8Array.from(msg.binary.__aetheriaBytes);
      }
    }
    if (Array.isArray(msg.events)) {
      msg.events = msg.events.map((evt: any) => {
        if (evt instanceof Uint8Array) return evt;
        if (Array.isArray(evt)) return Uint8Array.from(evt);
        if (evt?.__aetheriaBytes && Array.isArray(evt.__aetheriaBytes)) return Uint8Array.from(evt.__aetheriaBytes);
        return evt;
      });
    }
  }

  private sendDirect(conn: DataConnection, msg: MultiTabMessage) {
    if (!conn.open) return;
    try {
      // Serialize any Uint8Array to plain array for cross-browser WebRTC DataChannel compatibility
      const payload = this.prepareForWire(msg);
      conn.send(payload);
    } catch (err) {
      console.error(`[P2P] Failed to send ${msg.type} to peer ${conn.peer}:`, err);
    }
  }

  private prepareForWire(msg: any): any {
    if (!msg || typeof msg !== 'object') return msg;
    if (msg.binary instanceof Uint8Array) {
      return { ...msg, binary: Array.from(msg.binary) };
    }
    if (Array.isArray(msg.events)) {
      return {
        ...msg,
        events: msg.events.map((e: any) => (e instanceof Uint8Array ? Array.from(e) : e)),
      };
    }
    return msg;
  }

  private broadcastP2P(msg: MultiTabMessage) {
    const payload = this.prepareForWire(msg);
    for (const [peerId, conn] of this.peerConnections) {
      if (conn.open) {
        try {
          conn.send(payload);
        } catch (err) {
          console.warn(`[P2P] Error broadcasting to ${peerId}:`, err);
        }
      }
    }
  }

  private broadcast(msg: MultiTabMessage) {
    try {
      this.localChannel?.postMessage(msg);
    } catch (err) {
      console.error(`Failed to broadcast ${msg.type} locally:`, err);
    }
  }

  private broadcastEverywhere(msg: MultiTabMessage) {
    this.broadcast(msg);
    this.broadcastP2P(msg);
  }

  private broadcastHello() {
    const hello = this.createMessage<MultiTabMessage>({
      type: 'hello',
      tabId: this.tabId,
      peerId: this.peerId,
      entityId: this.localEntityId,
      name: this.localName,
      classType: this.localClass,
      joinedAt: this.joinedAt,
      isHost: this.isHost,
      voiceEnabled: this.localVoiceEnabled,
    });
    this.broadcast(hello);
    this.broadcastP2P(hello);
  }

  private scheduleReconnect() {
    if (this.reconnectTimeout) clearTimeout(this.reconnectTimeout);
    this.reconnectTimeout = setTimeout(() => {
      this.reconnectTimeout = null;
      if (this.peer && !this.peer.destroyed) this.peer.destroy();
      this.initPeerJS();
    }, 2500);
  }

  private updatePlayerCount() {
    const count = 1 + this.peers.size;
    this.onlinePlayerCount = count;
    this.onOnlinePlayerCountChange?.(count);
  }

  // -------------------------------------------------------------
  // Public Realm API
  // -------------------------------------------------------------
  public requestSync() {
    const message = this.createMessage<MultiTabMessage>({
      type: 'sync_request',
      tabId: this.tabId,
      peerId: this.peerId,
      entityId: this.localEntityId,
      name: this.localName,
      classType: this.localClass,
      joinedAt: this.joinedAt,
    });
    this.broadcastEverywhere(message);
  }

  public broadcastCommand(cmd: ClientCommand, requestId: string) {
    try {
      const binary = this.codec.encodeCommand(cmd);
      const message = this.createMessage<MultiTabMessage>({
        type: 'binary_command',
        tabId: this.tabId,
        peerId: this.peerId,
        entityId: this.localEntityId,
        name: this.localName,
        classType: this.localClass,
        joinedAt: this.joinedAt,
        requestId,
        binary,
      });
      this.broadcastEverywhere(message);
    } catch (err) {
      console.error('Failed to encode and broadcast command:', err);
    }
  }

  public rejectCommand(targetTabId: string, requestId: string, reason: string) {
    const message = this.createMessage<MultiTabMessage>({
      type: 'command_rejected',
      tabId: this.tabId,
      targetTabId,
      requestId,
      reason,
    });
    this.broadcastEverywhere(message);
  }

  public broadcastEvent(evt: ServerEvent) {
    try {
      const binary = this.codec.encodeEvent(evt);
      const message = this.createMessage<MultiTabMessage>({
        type: 'binary_event',
        tabId: this.tabId,
        peerId: this.peerId,
        entityId: this.localEntityId,
        name: this.localName,
        classType: this.localClass,
        joinedAt: this.joinedAt,
        binary,
      });
      this.broadcastEverywhere(message);
    } catch (err) {
      console.error('Failed to encode and broadcast event:', err);
    }
  }

  public sendSyncSnapshot(
    targetTabId: string,
    entities: Entity[],
    events: ServerEvent[],
    resourceNodes?: Array<{ id: string; lastHarvestTimestamp: number; nextRespawnTimestamp: number }>
  ) {
    const message = this.createMessage<MultiTabMessage>({
      type: 'sync_snapshot',
      tabId: this.tabId,
      targetTabId,
      entities,
      events: events.map((event) => this.codec.encodeEvent(event)),
      resourceNodes,
    });
    this.broadcastEverywhere(message);
  }

  public requestBotSpawn(entity: Entity) {
    this.bots.set(entity.id, entity);
    this.onBotSpawn?.(entity);
    if (this.isLeader) {
      this.broadcastEverywhere(
        this.createMessage<MultiTabMessage>({
          type: 'bot_spawn',
          tabId: this.tabId,
          entity,
        })
      );
    } else {
      this.broadcastEverywhere(
        this.createMessage<MultiTabMessage>({
          type: 'bot_spawn_request',
          tabId: this.tabId,
          entity,
        })
      );
    }
  }

  /**
   * A named channel for messages between players that don't go through the realm authority:
   * chat, emotes, pings. Best effort, never validated or stored, delivered to every tab and peer
   * in the room. `payload` must be plain JSON-like data. Handlers get the sender as the network
   * knows them. Use commands (sendCommand) for anything that changes the game.
   */
  public channel(name: string) {
    return {
      send: (payload: unknown) => {
        this.broadcastEverywhere(
          this.createMessage<MultiTabMessage>({
            type: 'channel',
            tabId: this.tabId,
            entityId: this.localEntityId,
            channel: name,
            payload,
          })
        );
      },
      /** Subscribe; returns the unsubscribe function. */
      on: (handler: ChannelHandler) => {
        let handlers = this.channelHandlers.get(name);
        if (!handlers) this.channelHandlers.set(name, (handlers = new Set()));
        handlers.add(handler);
        return () => {
          handlers!.delete(handler);
        };
      },
    };
  }

  public toggleInternet() {
    if (this.internetStatus === 'online' || this.internetStatus === 'connecting') {
      this.setInternetStatus('disabled');
      if (this.peer && !this.peer.destroyed) this.peer.destroy();
      this.peer = null;
      this.peerConnections.clear();
      this.updatePlayerCount();
      return;
    }
    this.initPeerJS();
  }

  private setInternetStatus(status: InternetStatus) {
    this.internetStatus = status;
    this.onInternetStatusChange?.(status);
  }

  // -------------------------------------------------------------
  // Inbound Message Processing & Deduplication
  // -------------------------------------------------------------
  private handleMessage(msg: MultiTabMessage, transport: 'local' | 'internet' = 'local') {
    if (!msg || typeof msg !== 'object' || !('type' in msg) || !('tabId' in msg) || msg.tabId === this.tabId) {
      return;
    }

    // Packet deduplication across local BroadcastChannel and PeerJS WebRTC
    if (msg.msgId) {
      if (this.processedMsgIds.has(msg.msgId)) return;
      this.processedMsgIds.add(msg.msgId);
      if (this.processedMsgIds.size > 2000) {
        const oldest = this.processedMsgIds.values().next().value;
        if (oldest) this.processedMsgIds.delete(oldest);
      }
    }

    switch (msg.type) {
      case 'hello': {
        const isNewPeer = !this.peers.has(msg.tabId);
        this.upsertPeer(msg, transport);
        if (isNewPeer) this.replyHello(transport);
        break;
      }

      case 'heartbeat':
        this.upsertPeer(msg, transport);
        break;

      case 'goodbye':
        if (this.peers.delete(msg.tabId)) {
          this.notifyPeersChanged();
        }
        break;

      case 'binary_command': {
        const peer = this.upsertPeer(msg, transport);
        try {
          const rawBytes = msg.binary instanceof Uint8Array ? msg.binary : Uint8Array.from(msg.binary as number[]);
          const decoded = this.codec.decodeCommand(rawBytes);
          this.onRemoteCommand?.(decoded, peer, msg.requestId);
        } catch (err) {
          console.error('Failed to decode binary command:', err);
        }
        break;
      }

      case 'command_rejected':
        if (msg.targetTabId === this.tabId) {
          this.onCommandRejected?.(msg.requestId, msg.reason);
        }
        break;

      case 'binary_event': {
        const peer = this.upsertPeer(msg, transport);
        try {
          const rawBytes = msg.binary instanceof Uint8Array ? msg.binary : Uint8Array.from(msg.binary as number[]);
          const decoded = this.codec.decodeEvent(rawBytes);
          this.onRemoteEvent?.(decoded, peer);
        } catch (err) {
          console.error('Failed to decode binary event:', err);
        }
        break;
      }

      case 'sync_request': {
        const isNewPeer = !this.peers.has(msg.tabId);
        const peer = this.upsertPeer(msg, transport);
        // introduce ourselves to a newcomer, so it knows the realm (and its leader) right away
        if (isNewPeer) this.replyHello(transport);
        if (this.isLeader) {
          this.onSyncRequest?.(peer.tabId);
        }
        break;
      }

      case 'sync_snapshot':
        if (msg.targetTabId === this.tabId) {
          try {
            const decodedEvents = msg.events.map((e) =>
              this.codec.decodeEvent(e instanceof Uint8Array ? e : Uint8Array.from(e as number[]))
            );
            this.onSyncSnapshot?.(msg.entities, decodedEvents, msg.resourceNodes);
          } catch (err) {
            console.error('Failed to apply realm synchronization snapshot:', err);
          }
        }
        break;

      case 'bot_spawn_request': {
        const peer = this.peers.get(msg.tabId);
        if (this.isLeader && peer) {
          this.commitBot(msg.entity);
        }
        break;
      }

      case 'bot_spawn':
        if (!this.bots.has(msg.entity.id)) {
          this.bots.set(msg.entity.id, msg.entity);
          this.onBotSpawn?.(msg.entity);
        }
        break;

      case 'channel': {
        const handlers = this.channelHandlers.get(msg.channel);
        if (!handlers?.size) break;
        const peer = this.peers.get(msg.tabId);
        const from: ChannelSender = { tabId: msg.tabId, entityId: peer?.entityId ?? msg.entityId, name: peer?.name };
        for (const handler of handlers) {
          try {
            handler(msg.payload, from);
          } catch (err) {
            console.error(`Channel "${msg.channel}" handler failed:`, err);
          }
        }
        break;
      }

      case 'peer_directory':
        if (Array.isArray(msg.peers)) {
          for (const peerId of msg.peers) {
            if (peerId !== this.peerId && !this.peerConnections.has(peerId)) {
              this.connectToPeer(peerId);
            }
          }
        }
        break;
    }
  }

  private replyHello(transport: 'local' | 'internet') {
    const reply = this.createMessage<MultiTabMessage>({
      type: 'hello',
      tabId: this.tabId,
      peerId: this.peerId,
      entityId: this.localEntityId,
      name: this.localName,
      classType: this.localClass,
      joinedAt: this.joinedAt,
      isHost: this.isHost,
      voiceEnabled: this.localVoiceEnabled,
    });
    if (transport === 'local') this.broadcast(reply);
    else this.broadcastP2P(reply);
  }

  private commitBot(entity: Entity) {
    if (!this.bots.has(entity.id)) {
      this.bots.set(entity.id, entity);
      this.onBotSpawn?.(entity);
    }
    this.broadcastEverywhere(
      this.createMessage<MultiTabMessage>({
        type: 'bot_spawn',
        tabId: this.tabId,
        entity,
      })
    );
  }

  private upsertPeer(
    peerInfo: Pick<MultiTabPeer, 'tabId' | 'entityId' | 'name' | 'classType'> & { peerId?: string; isHost?: boolean; voiceEnabled?: boolean; joinedAt?: number },
    _transport: 'local' | 'internet'
  ): MultiTabPeer {
    const existing = this.peers.get(peerInfo.tabId);
    if (existing) {
      existing.entityId = peerInfo.entityId;
      existing.name = peerInfo.name;
      existing.classType = peerInfo.classType;
      existing.peerId = peerInfo.peerId || existing.peerId;
      existing.isHost = peerInfo.isHost ?? existing.isHost;
      if (peerInfo.joinedAt !== undefined) existing.joinedAt = peerInfo.joinedAt;
      if ('voiceEnabled' in peerInfo) existing.voiceEnabled = !!peerInfo.voiceEnabled;
      existing.lastSeen = Date.now();
      return existing;
    }

    const peer: MultiTabPeer = {
      tabId: peerInfo.tabId,
      peerId: peerInfo.peerId,
      entityId: peerInfo.entityId,
      name: peerInfo.name,
      classType: peerInfo.classType,
      isHost: peerInfo.isHost,
      joinedAt: peerInfo.joinedAt,
      voiceEnabled: 'voiceEnabled' in peerInfo ? !!peerInfo.voiceEnabled : undefined,
      lastSeen: Date.now(),
    };
    this.peers.set(peer.tabId, peer);
    this.notifyPeersChanged();
    return peer;
  }

  private purgeStalePeers() {
    const now = Date.now();
    let changed = false;
    for (const [tabId, peer] of this.peers) {
      if (now - peer.lastSeen > 8000) {
        this.peers.delete(tabId);
        changed = true;
      }
    }
    if (changed) this.notifyPeersChanged();
  }

  private notifyPeersChanged() {
    this.updatePlayerCount();
    this.onPeerChange?.(this.peers.size, Array.from(this.peers.values()));
  }

  public get peerCount(): number {
    return this.peers.size;
  }

  public destroy() {
    if (this.heartbeatInterval) clearInterval(this.heartbeatInterval);
    if (this.reconnectTimeout) clearTimeout(this.reconnectTimeout);
    this.reconnectTimeout = null;

    if (this.peer && !this.peer.destroyed) {
      this.peer.destroy();
      this.peer = null;
    }
    this.peerConnections.clear();

    if (this.localChannel) {
      const goodbye = this.createMessage<MultiTabMessage>({
        type: 'goodbye',
        tabId: this.tabId,
        entityId: this.localEntityId,
      });
      this.broadcast(goodbye);
      this.localChannel.close();
      this.localChannel = null;
    }

    this.unregisterThisTab();
    if (this.beforeUnloadHandler && typeof window !== 'undefined') {
      window.removeEventListener('beforeunload', this.beforeUnloadHandler);
      this.beforeUnloadHandler = null;
    }
  }
}

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { type Server as HttpServer, type IncomingMessage } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';

type PlayerIdentity = {
  tabId: string;
  entityId: number;
  name: string;
  classType: 'mage' | 'knight' | 'ranger' | 'artisan';
};

type RelayMessage = {
  type: string;
  tabId: string;
  [key: string]: unknown;
};

const MESSAGE_TYPES = new Set([
  'hello',
  'heartbeat',
  'goodbye',
  'binary_command',
  'command_rejected',
  'binary_event',
  'sync_request',
  'sync_snapshot',
  'bot_spawn_request',
  'bot_spawn',
  'chat',
]);
const CLASS_TYPES = new Set(['mage', 'knight', 'ranger', 'artisan']);

export function attachOnlineRelay(server: HttpServer) {
  const webSocketServer = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });
  const sessions = new Map<WebSocket, PlayerIdentity>();
  const sessionsByTab = new Map<string, WebSocket>();
  const sessionsByEntity = new Map<number, WebSocket>();
  const lastSeenBySocket = new Map<WebSocket, number>();

  const send = (socket: WebSocket, message: unknown) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };
  const sendPresence = () => {
    const message = { type: 'presence', count: sessions.size };
    for (const socket of sessions.keys()) send(socket, message);
  };
  const broadcast = (message: unknown, except?: WebSocket) => {
    for (const socket of sessions.keys()) {
      if (socket !== except) send(socket, message);
    }
  };
  const removeSession = (socket: WebSocket) => {
    const identity = sessions.get(socket);
    if (!identity) return;
    sessions.delete(socket);
    sessionsByTab.delete(identity.tabId);
    sessionsByEntity.delete(identity.entityId);
    lastSeenBySocket.delete(socket);
    broadcast({ type: 'goodbye', tabId: identity.tabId, entityId: identity.entityId });
    sendPresence();
  };

  const onUpgrade = (request: IncomingMessage, socket: import('node:net').Socket, head: Buffer) => {
    let pathname: string;
    try {
      pathname = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`).pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname !== '/realtime') return;

    const origin = request.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host !== request.headers.host) {
          socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }
      } catch {
        socket.destroy();
        return;
      }
    }

    webSocketServer.handleUpgrade(request, socket, head, (client) => {
      webSocketServer.emit('connection', client, request);
    });
  };

  server.on('upgrade', onUpgrade);
  const staleSessionInterval = setInterval(() => {
    const staleBefore = Date.now() - 10_000;
    for (const [socket, lastSeen] of lastSeenBySocket) {
      if (lastSeen < staleBefore) socket.terminate();
    }
  }, 3000);
  staleSessionInterval.unref();

  webSocketServer.on('connection', (socket) => {
    socket.on('message', (data, isBinary) => {
      if (isBinary) {
        socket.close(1003, 'Text JSON messages are required');
        return;
      }

      let message: RelayMessage;
      try {
        const parsed: unknown = JSON.parse(data.toString());
        if (
          !parsed ||
          typeof parsed !== 'object' ||
          !('type' in parsed) ||
          typeof parsed.type !== 'string' ||
          !MESSAGE_TYPES.has(parsed.type) ||
          !('tabId' in parsed) ||
          typeof parsed.tabId !== 'string' ||
          parsed.tabId.length < 1 ||
          parsed.tabId.length > 64
        ) {
          socket.close(1008, 'Invalid realm message');
          return;
        }
        message = parsed as RelayMessage;
      } catch {
        socket.close(1008, 'Invalid JSON message');
        return;
      }

      let identity = sessions.get(socket);
      if (message.type === 'hello') {
        if (
          identity ||
          !Number.isInteger(message.entityId) ||
          (message.entityId as number) < 1000 ||
          (message.entityId as number) > 0xffff ||
          typeof message.name !== 'string' ||
          message.name.length > 32 ||
          typeof message.classType !== 'string' ||
          !CLASS_TYPES.has(message.classType)
        ) {
          socket.close(1008, 'Invalid or duplicate player identity');
          return;
        }
        const existingSocket = sessionsByTab.get(message.tabId);
        const entitySocket = sessionsByEntity.get(message.entityId as number);
        if (existingSocket || entitySocket) {
          socket.close(1008, 'Player identity is already online; reload to reconnect');
          return;
        }

        identity = {
          tabId: message.tabId,
          entityId: message.entityId as number,
          name: message.name,
          classType: message.classType as PlayerIdentity['classType'],
        };
        for (const connectedIdentity of sessions.values()) {
          send(socket, { type: 'hello', ...connectedIdentity });
        }
        sessions.set(socket, identity);
        sessionsByTab.set(identity.tabId, socket);
        sessionsByEntity.set(identity.entityId, socket);
        lastSeenBySocket.set(socket, Date.now());
        broadcast({ type: 'hello', ...identity }, socket);
        sendPresence();
        return;
      }

      if (!identity || message.tabId !== identity.tabId) {
        socket.close(1008, 'Player identity does not match the connection');
        return;
      }
      lastSeenBySocket.set(socket, Date.now());

      const relayedMessage = {
        ...message,
        tabId: identity.tabId,
        ...(message.entityId !== undefined ? { entityId: identity.entityId } : {}),
        ...(message.name !== undefined ? { name: identity.name } : {}),
        ...(message.classType !== undefined ? { classType: identity.classType } : {}),
      };

      if (message.type === 'chat') {
        const text = typeof message.text === 'string' ? message.text.trim() : '';
        if (!text || text.length > 240 || !Number.isFinite(message.x) || !Number.isFinite(message.y)) return;
        broadcast({ ...relayedMessage, entityId: identity.entityId, name: identity.name, text }, socket);
        return;
      }
      if (message.type === 'goodbye') {
        removeSession(socket);
        socket.close(1000, 'Player left the realm');
        return;
      }
      if (message.type === 'command_rejected' || message.type === 'sync_snapshot') {
        if (typeof message.targetTabId === 'string') {
          const target = sessionsByTab.get(message.targetTabId);
          if (target) send(target, relayedMessage);
        }
        return;
      }
      broadcast(relayedMessage, socket);
    });

    socket.on('close', () => removeSession(socket));
    socket.on('error', () => removeSession(socket));
  });

  return {
    close() {
      server.off('upgrade', onUpgrade);
      clearInterval(staleSessionInterval);
      for (const socket of sessions.keys()) socket.close(1001, 'Realm server shutting down');
      webSocketServer.close();
    },
  };
}

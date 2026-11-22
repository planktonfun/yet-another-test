/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { WebSocket, type RawData } from 'ws';
import { attachOnlineRelay } from './onlineRelay.ts';

type RelayMessage = {
  type: string;
  [key: string]: unknown;
};

function waitForMessage(socket: WebSocket, type: string): Promise<RelayMessage> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off('message', onMessage);
      reject(new Error(`Timed out waiting for ${type}`));
    }, 3000);
    const onMessage = (data: RawData) => {
      const message = JSON.parse(data.toString()) as RelayMessage;
      if (message.type !== type) return;
      clearTimeout(timeout);
      socket.off('message', onMessage);
      resolve(message);
    };
    socket.on('message', onMessage);
  });
}

function waitForOpen(socket: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
}

test('Online relay shares peer presence and routes messages between players', async () => {
  const server = createServer();
  const relay = attachOnlineRelay(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const url = `ws://127.0.0.1:${address.port}/realtime`;
  const first = new WebSocket(url);
  const second = new WebSocket(url);
  const firstOpened = waitForOpen(first);
  const secondOpened = waitForOpen(second);

  try {
    await firstOpened;
    const firstPresence = waitForMessage(first, 'presence');
    first.send(JSON.stringify({
      type: 'hello',
      tabId: 'player-one',
      entityId: 34567,
      name: 'Player One',
      classType: 'mage',
    }));
    assert.equal((await firstPresence).count, 1);

    await secondOpened;
    const firstSeesSecond = waitForMessage(first, 'hello');
    const secondSeesFirst = waitForMessage(second, 'hello');
    const secondFirstPresence = waitForMessage(first, 'presence');
    const secondPresence = waitForMessage(second, 'presence');
    second.send(JSON.stringify({
      type: 'hello',
      tabId: 'player-two',
      entityId: 34568,
      name: 'Player Two',
      classType: 'knight',
    }));
    assert.equal((await firstSeesSecond).tabId, 'player-two');
    assert.equal((await secondSeesFirst).tabId, 'player-one');
    assert.equal((await secondFirstPresence).count, 2);
    assert.equal((await secondPresence).count, 2);

    const relayedCommand = waitForMessage(first, 'binary_command');
    second.send(JSON.stringify({
      type: 'binary_command',
      tabId: 'player-two',
      entityId: 34568,
      name: 'spoofed name',
      classType: 'mage',
      requestId: 'request-1',
      binary: { __aetheriaBytes: [1, 2, 3] },
    }));
    const command = await relayedCommand;
    assert.equal(command.entityId, 34568);
    assert.equal(command.name, 'Player Two');

    const relayedChat = waitForMessage(first, 'chat');
    second.send(JSON.stringify({
      type: 'chat',
      tabId: 'player-two',
      entityId: 1,
      name: 'spoofed name',
      text: '  hello nearby  ',
      x: 10,
      y: 12,
      sentAt: Date.now(),
    }));
    const chat = await relayedChat;
    assert.equal(chat.entityId, 34568);
    assert.equal(chat.name, 'Player Two');
    assert.equal(chat.text, 'hello nearby');
  } finally {
    first.close();
    second.close();
    relay.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

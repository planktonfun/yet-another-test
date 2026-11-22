/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { isWithinChatRange, sanitizeChatText, CHAT_PROXIMITY_RADIUS } from './chat.ts';

test('chat text is trimmed, collapsed, and clamped', () => {
  assert.equal(sanitizeChatText('  hello\n\tworld  '), 'hello world');
  assert.equal(sanitizeChatText('   '), null);
  assert.equal(sanitizeChatText(42), null);
  assert.equal(sanitizeChatText('abcdef', 3), 'abc');
  assert.equal(sanitizeChatText('a\u202eb'), 'a b');
});

test('proximity range is inclusive and rejects non-finite positions', () => {
  assert.ok(isWithinChatRange({ x: 0, y: 0 }, { x: CHAT_PROXIMITY_RADIUS, y: 0 }));
  assert.ok(!isWithinChatRange({ x: 0, y: 0 }, { x: CHAT_PROXIMITY_RADIUS + 0.01, y: 0 }));
  assert.ok(!isWithinChatRange({ x: NaN, y: 0 }, { x: 0, y: 0 }));
  assert.ok(isWithinChatRange({ x: 3, y: 4 }, { x: 0, y: 0 }, 5));
});

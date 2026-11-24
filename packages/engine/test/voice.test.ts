/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { isWithinVoiceRange, voiceGainForDistance, voicePanForOffset } from '../src/shared/voice.ts';

test('voice gain is full up close, fades with distance, and is silent at the radius', () => {
  assert.equal(voiceGainForDistance(0, 10, 2), 1);
  assert.equal(voiceGainForDistance(2, 10, 2), 1);
  assert.equal(voiceGainForDistance(6, 10, 2), 0.25);
  assert.equal(voiceGainForDistance(10, 10, 2), 0);
  assert.equal(voiceGainForDistance(50, 10, 2), 0);
  assert.equal(voiceGainForDistance(NaN, 10, 2), 0);
  assert.ok(voiceGainForDistance(3, 10, 2) > voiceGainForDistance(4, 10, 2));
});

test('voice pan follows horizontal offset and is clamped', () => {
  assert.equal(voicePanForOffset({ x: 5, y: 0 }, { x: 0, y: 0 }, 10), 0.5);
  assert.equal(voicePanForOffset({ x: -30, y: 0 }, { x: 0, y: 0 }, 10), -1);
  assert.equal(voicePanForOffset({ x: 0, y: 9 }, { x: 0, y: 0 }, 10), 0);
});

test('voice range excludes the boundary', () => {
  assert.ok(isWithinVoiceRange({ x: 3, y: 4 }, { x: 0, y: 0 }, 6));
  assert.ok(!isWithinVoiceRange({ x: 6, y: 0 }, { x: 0, y: 0 }, 6));
});

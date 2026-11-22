/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GAME_CONFIG } from '../../config/game.config.ts';

export const CHAT_PROXIMITY_RADIUS: number = GAME_CONFIG.chat.proximityRadius;
export const CHAT_MAX_MESSAGE_LENGTH: number = GAME_CONFIG.chat.maxMessageLength;

/**
 * Normalizes a chat message: strips control characters, collapses whitespace,
 * trims, and clamps to the configured length. Returns null when nothing is left.
 */
export function sanitizeChatText(raw: unknown, maxLength = CHAT_MAX_MESSAGE_LENGTH): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  return Array.from(cleaned).slice(0, maxLength).join('');
}

export function chatDistance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** True when a listener at `listener` can hear a speaker at `speaker`. */
export function isWithinChatRange(
  speaker: { x: number; y: number },
  listener: { x: number; y: number },
  radius = CHAT_PROXIMITY_RADIUS
): boolean {
  if (![speaker.x, speaker.y, listener.x, listener.y].every(Number.isFinite)) return false;
  return chatDistance(speaker, listener) <= radius;
}

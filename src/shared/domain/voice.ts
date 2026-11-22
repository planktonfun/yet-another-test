/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GAME_CONFIG } from '../../config/game.config.ts';

export const VOICE_PROXIMITY_RADIUS: number = GAME_CONFIG.voice.proximityRadius;
export const VOICE_FULL_VOLUME_RADIUS: number = GAME_CONFIG.voice.fullVolumeRadius;

type Point = { x: number; y: number };

/**
 * Volume (0..1) for a speaker `distance` tiles away: full volume up close,
 * then a quadratic fade to silence at the proximity radius.
 */
export function voiceGainForDistance(
  distance: number,
  radius = VOICE_PROXIMITY_RADIUS,
  fullVolumeRadius = VOICE_FULL_VOLUME_RADIUS
): number {
  if (!Number.isFinite(distance) || distance >= radius) return 0;
  if (distance <= fullVolumeRadius) return 1;
  const t = (radius - distance) / (radius - fullVolumeRadius);
  return t * t;
}

/** Stereo pan (-1 = left, 1 = right) for a speaker relative to the listener. */
export function voicePanForOffset(speaker: Point, listener: Point, radius = VOICE_PROXIMITY_RADIUS): number {
  const dx = speaker.x - listener.x;
  if (!Number.isFinite(dx) || radius <= 0) return 0;
  return Math.max(-1, Math.min(1, dx / radius));
}

export function isWithinVoiceRange(speaker: Point, listener: Point, radius = VOICE_PROXIMITY_RADIUS): boolean {
  const d = Math.hypot(speaker.x - listener.x, speaker.y - listener.y);
  return Number.isFinite(d) && d < radius;
}

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Proximity voice math: how loud and where a speaker sounds, from in-game distance.
 * Radii come from the game's `config.voice`.
 */

type Point = { x: number; y: number };

/**
 * Volume (0..1) for a speaker `distance` tiles away: full volume up close,
 * then a quadratic fade to silence at the proximity radius.
 */
export function voiceGainForDistance(distance: number, radius: number, fullVolumeRadius: number): number {
  if (!Number.isFinite(distance) || distance >= radius) return 0;
  if (distance <= fullVolumeRadius) return 1;
  const t = (radius - distance) / (radius - fullVolumeRadius);
  return t * t;
}

/** Stereo pan (-1 = left, 1 = right) for a speaker relative to the listener. */
export function voicePanForOffset(speaker: Point, listener: Point, radius: number): number {
  const dx = speaker.x - listener.x;
  if (!Number.isFinite(dx) || radius <= 0) return 0;
  return Math.max(-1, Math.min(1, dx / radius));
}

export function isWithinVoiceRange(speaker: Point, listener: Point, radius: number): boolean {
  const d = Math.hypot(speaker.x - listener.x, speaker.y - listener.y);
  return Number.isFinite(d) && d < radius;
}

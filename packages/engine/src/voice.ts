/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * micro-mmo-engine/voice — proximity voice chat over the realm's PeerJS mesh (browser only).
 * Builds for platforms that forbid sending microphone audio replace this entry with a stub.
 */
export { ProximityVoice, type VoicePeerState, type VoiceStatus } from './client/audio/proximityVoice.ts';
export { isWithinVoiceRange, voiceGainForDistance, voicePanForOffset } from './shared/voice.ts';

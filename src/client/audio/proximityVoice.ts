/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { type MediaConnection, type Peer } from 'peerjs';
import { type MultiTabNetwork } from '../netcode/multiTabNetwork.ts';
import { type VoiceConfig } from '../../shared/game/types.ts';
import { voiceGainForDistance, voicePanForOffset } from '../../shared/voice.ts';

type Point = { x: number; y: number };

export type VoiceStatus = 'off' | 'requesting-mic' | 'on' | 'error';

export interface VoicePeerState {
  entityId: number;
  name: string;
  /** Current playback volume 0..1 (0 when out of range). */
  volume: number;
  speaking: boolean;
  connected: boolean;
}

interface VoiceLink {
  remotePeerId: string;
  call: MediaConnection;
  audioEl?: HTMLAudioElement;
  source?: MediaStreamAudioSourceNode;
  gain?: GainNode;
  panner?: StereoPannerNode;
  analyser?: AnalyserNode;
  connected: boolean;
  volume: number;
  speaking: boolean;
}

const SPEAKING_RMS_THRESHOLD = 0.02;
const CALL_RETRY_MS = 5000;

/**
 * Proximity voice chat over the existing PeerJS WebRTC mesh.
 *
 * Every player who has joined voice opens one audio call to every other voice
 * player (the peer with the smaller PeerJS id dials, so there is never a
 * duplicate call). Each remote voice runs through a Web Audio gain + stereo
 * panner whose values follow the in-game distance between the two characters,
 * so people fade in as you walk up to them and go silent beyond the radius.
 */
export class ProximityVoice {
  public status: VoiceStatus = 'off';
  public error: string | null = null;
  public onStatusChange?: (status: VoiceStatus, error: string | null) => void;

  private localStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private readonly links = new Map<string, VoiceLink>();
  private readonly lastDialAttempt = new Map<string, number>();
  private readonly attachedPeers = new WeakSet<Peer>();
  private readonly sampleBuffer = new Float32Array(1024);
  private localSpeaking = false;
  /** Distance-based volume for every voice peer (by PeerJS id), connected or not. */
  private readonly volumeByPeerId = new Map<string, number>();

  private readonly network: MultiTabNetwork;
  /** The game's `config.voice`: radii and panning. */
  private readonly voice: VoiceConfig;

  constructor(network: MultiTabNetwork, voice: VoiceConfig) {
    this.network = network;
    this.voice = voice;
    network.onPeerOpen = (peer) => this.attachPeer(peer);
    const current = network.activePeer;
    if (current) this.attachPeer(current);
  }

  public get enabled(): boolean {
    return this.status === 'on';
  }

  public get isSelfSpeaking(): boolean {
    return this.localSpeaking;
  }

  public static get isSupported(): boolean {
    return (
      typeof navigator !== 'undefined' &&
      !!navigator.mediaDevices?.getUserMedia &&
      typeof window !== 'undefined' &&
      ('AudioContext' in window || 'webkitAudioContext' in window)
    );
  }

  /** Join voice: asks for the microphone, then starts dialing nearby players. Must run from a user gesture. */
  public async enable(): Promise<void> {
    if (this.status === 'on' || this.status === 'requesting-mic') return;
    if (!ProximityVoice.isSupported) {
      this.setStatus('error', 'Voice chat needs a browser with microphone + Web Audio support (and HTTPS or localhost).');
      return;
    }
    this.setStatus('requesting-mic', null);
    try {
      const AudioCtor: typeof AudioContext = window.AudioContext ?? (window as any).webkitAudioContext;
      this.audioCtx = new AudioCtor();
      // Create/resume the AudioContext inside the user gesture, before awaiting the mic prompt.
      void this.audioCtx.resume();
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      if ((this.status as VoiceStatus) !== 'requesting-mic') {
        // Disabled while the permission prompt was open.
        this.releaseLocalAudio();
        return;
      }
      await this.audioCtx.resume();
      this.localAnalyser = this.audioCtx.createAnalyser();
      this.localAnalyser.fftSize = 1024;
      this.audioCtx.createMediaStreamSource(this.localStream).connect(this.localAnalyser);
      this.network.setVoiceEnabled(true);
      this.setStatus('on', null);
    } catch (err: any) {
      this.releaseLocalAudio();
      const denied = err?.name === 'NotAllowedError' || err?.name === 'SecurityError';
      this.setStatus(
        'error',
        denied
          ? 'Microphone access was blocked. Allow it in your browser to use voice chat.'
          : err?.name === 'NotFoundError'
            ? 'No microphone was found.'
            : `Could not start voice chat: ${err?.message ?? err}`
      );
    }
  }

  /** Leave voice: hangs up every call and releases the microphone. */
  public disable() {
    for (const link of this.links.values()) this.teardownLink(link, true);
    this.links.clear();
    this.lastDialAttempt.clear();
    this.volumeByPeerId.clear();
    this.releaseLocalAudio();
    this.localSpeaking = false;
    this.network.setVoiceEnabled(false);
    this.setStatus('off', null);
  }

  public async toggle() {
    if (this.status === 'on' || this.status === 'requesting-mic') this.disable();
    else await this.enable();
  }

  /**
   * Call ~10x per second from the game loop. Opens/closes calls as players join
   * or leave voice and sets each voice's volume and pan from character positions.
   */
  public update(listener: Point | undefined, positionOf: (entityId: number) => Point | undefined) {
    if (this.status !== 'on' || !this.localStream) return;
    this.localSpeaking = this.isLoud(this.localAnalyser);
    this.reconcileCalls();

    const panByPeerId = new Map<string, number>();
    this.volumeByPeerId.clear();
    for (const peer of this.network.peers.values()) {
      if (!peer.peerId || !peer.voiceEnabled) continue;
      const speakerPos = positionOf(peer.entityId);
      if (!listener || !speakerPos) continue;
      const distance = Math.hypot(speakerPos.x - listener.x, speakerPos.y - listener.y);
      this.volumeByPeerId.set(peer.peerId, voiceGainForDistance(distance, this.voice.proximityRadius, this.voice.fullVolumeRadius));
      panByPeerId.set(peer.peerId, this.voice.spatialPanning ? voicePanForOffset(speakerPos, listener, this.voice.proximityRadius) : 0);
    }

    const now = this.audioCtx?.currentTime ?? 0;
    for (const link of this.links.values()) {
      const volume = this.volumeByPeerId.get(link.remotePeerId) ?? 0;
      const pan = panByPeerId.get(link.remotePeerId) ?? 0;
      link.volume = volume;
      // Smooth ramps avoid clicks as people walk around.
      link.gain?.gain.setTargetAtTime(volume, now, 0.08);
      link.panner?.pan.setTargetAtTime(pan, now, 0.08);
      link.speaking = volume > 0 && this.isLoud(link.analyser);
    }
  }

  /** Voice state for every other player currently in voice, keyed by entity id. */
  public getPeerStates(): VoicePeerState[] {
    const states: VoicePeerState[] = [];
    for (const peer of this.network.peers.values()) {
      if (!peer.voiceEnabled || !peer.peerId) continue;
      const link = this.links.get(peer.peerId);
      states.push({
        entityId: peer.entityId,
        name: peer.name,
        volume: this.volumeByPeerId.get(peer.peerId) ?? 0,
        speaking: link?.speaking ?? false,
        connected: !!link?.connected,
      });
    }
    return states;
  }

  public getSpeakingEntityIds(localEntityId: number): Set<number> {
    const ids = new Set<number>();
    if (this.status !== 'on') return ids;
    if (this.localSpeaking) ids.add(localEntityId);
    for (const state of this.getPeerStates()) if (state.speaking) ids.add(state.entityId);
    return ids;
  }

  public destroy() {
    this.disable();
    if (this.network.onPeerOpen) this.network.onPeerOpen = undefined;
  }

  // ---------------------------------------------------------------------------

  private setStatus(status: VoiceStatus, error: string | null) {
    this.status = status;
    this.error = error;
    this.onStatusChange?.(status, error);
  }

  private attachPeer(peer: Peer) {
    if (this.attachedPeers.has(peer)) return;
    this.attachedPeers.add(peer);
    peer.on('call', (call) => this.handleIncomingCall(call));
  }

  private isRoomPeer(remotePeerId: string) {
    return remotePeerId.startsWith(`${this.network.roomId}-`);
  }

  private handleIncomingCall(call: MediaConnection) {
    if (this.status !== 'on' || !this.localStream || !this.isRoomPeer(call.peer)) {
      call.close();
      return;
    }
    // A call proves the caller is in voice, even if their heartbeat hasn't reached us yet.
    for (const remote of this.network.peers.values()) {
      if (remote.peerId === call.peer) remote.voiceEnabled = true;
    }
    const existing = this.links.get(call.peer);
    if (existing) this.teardownLink(existing, true);
    call.answer(this.localStream);
    this.wireCall(call);
  }

  private reconcileCalls() {
    const peer = this.network.activePeer;
    const myId = this.network.peerId;
    const wanted = new Set<string>();
    for (const remote of this.network.peers.values()) {
      if (remote.voiceEnabled && remote.peerId && remote.peerId !== myId) wanted.add(remote.peerId);
    }

    // Hang up on players who left voice or the realm.
    for (const [remotePeerId, link] of this.links) {
      if (!wanted.has(remotePeerId)) {
        this.teardownLink(link, true);
        this.links.delete(remotePeerId);
      }
    }

    if (!peer || !myId || !this.localStream) return;
    const nowMs = Date.now();
    for (const remotePeerId of wanted) {
      // Lower peer id dials; the other side waits for the incoming call.
      if (this.links.has(remotePeerId) || myId >= remotePeerId) continue;
      if (nowMs - (this.lastDialAttempt.get(remotePeerId) ?? 0) < CALL_RETRY_MS) continue;
      this.lastDialAttempt.set(remotePeerId, nowMs);
      try {
        const call = peer.call(remotePeerId, this.localStream);
        if (call) this.wireCall(call);
      } catch (err) {
        console.warn('[Voice] Could not call', remotePeerId, err);
      }
    }
  }

  private wireCall(call: MediaConnection) {
    const link: VoiceLink = { remotePeerId: call.peer, call, connected: false, volume: 0, speaking: false };
    this.links.set(call.peer, link);

    call.on('stream', (remoteStream) => {
      if (this.links.get(call.peer) !== link || !this.audioCtx) return;
      this.disconnectAudio(link);
      // Chrome only feeds remote WebRTC audio into Web Audio if the stream is also attached to a media element.
      const audioEl = new Audio();
      audioEl.muted = true;
      audioEl.srcObject = remoteStream;
      void audioEl.play().catch(() => {});

      const source = this.audioCtx.createMediaStreamSource(remoteStream);
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      const gain = this.audioCtx.createGain();
      gain.gain.value = 0;
      const panner = this.audioCtx.createStereoPanner();
      source.connect(analyser);
      source.connect(gain).connect(panner).connect(this.audioCtx.destination);

      Object.assign(link, { audioEl, source, analyser, gain, panner, connected: true });
    });
    const drop = () => {
      if (this.links.get(call.peer) === link) {
        this.teardownLink(link, false);
        this.links.delete(call.peer);
      }
    };
    call.on('close', drop);
    call.on('error', drop);
  }

  private disconnectAudio(link: VoiceLink) {
    link.source?.disconnect();
    link.gain?.disconnect();
    link.panner?.disconnect();
    link.analyser?.disconnect();
    if (link.audioEl) {
      link.audioEl.pause();
      link.audioEl.srcObject = null;
    }
    link.source = link.gain = link.panner = link.analyser = link.audioEl = undefined;
    link.connected = false;
  }

  private teardownLink(link: VoiceLink, closeCall: boolean) {
    this.disconnectAudio(link);
    if (closeCall) {
      try {
        link.call.close();
      } catch {
        /* already closed */
      }
    }
  }

  private releaseLocalAudio() {
    this.localStream?.getTracks().forEach((track) => track.stop());
    this.localStream = null;
    this.localAnalyser?.disconnect();
    this.localAnalyser = null;
    void this.audioCtx?.close().catch(() => {});
    this.audioCtx = null;
  }

  private isLoud(analyser: AnalyserNode | null | undefined): boolean {
    if (!analyser) return false;
    analyser.getFloatTimeDomainData(this.sampleBuffer);
    let sum = 0;
    for (let i = 0; i < this.sampleBuffer.length; i++) sum += this.sampleBuffer[i] * this.sampleBuffer[i];
    return Math.sqrt(sum / this.sampleBuffer.length) > SPEAKING_RMS_THRESHOLD;
  }
}

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Mic, MicOff, Loader2 } from 'lucide-react';
import { type VoicePeerState, type VoiceStatus } from '../client/audio/proximityVoice.ts';
import { type InternetStatus } from '../client/netcode/multiTabNetwork.ts';
import { GAME_CONFIG } from '../games/aetheria/game.config.ts';

const VOICE_PROXIMITY_RADIUS = GAME_CONFIG.voice.proximityRadius;

interface VoiceChatControlProps {
  status: VoiceStatus;
  error: string | null;
  internetStatus: InternetStatus;
  selfSpeaking: boolean;
  peers: VoicePeerState[];
  onToggle: () => void;
}

export const VoiceChatControl: React.FC<VoiceChatControlProps> = ({
  status,
  error,
  internetStatus,
  selfSpeaking,
  peers,
  onToggle,
}) => {
  const isOn = status === 'on';
  const inRange = peers.filter((p) => p.volume > 0).sort((a, b) => b.volume - a.volume);
  const outOfRangeCount = peers.length - inRange.length;

  return (
    <div className="absolute bottom-24 left-4 z-20 w-[min(18rem,calc(100vw-2rem))] pointer-events-auto font-mono select-none space-y-1">
      <button
        onClick={onToggle}
        title={isOn ? 'Leave proximity voice chat [V]' : 'Join proximity voice chat [V]'}
        aria-pressed={isOn}
        className={`px-2 py-1 rounded-lg border shadow-lg flex items-center gap-1.5 font-pixel text-[8px] cursor-pointer transition-colors ${
          isOn
            ? 'bg-slate-900/90 border-emerald-600/70 text-emerald-300 hover:bg-slate-800'
            : 'bg-slate-900/70 border-slate-700 text-slate-400 hover:bg-slate-800'
        }`}
      >
        {status === 'requesting-mic' ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : isOn ? (
          <Mic className={`w-3.5 h-3.5 ${selfSpeaking ? 'text-emerald-200 drop-shadow-[0_0_6px_rgba(52,211,153,0.9)]' : ''}`} />
        ) : (
          <MicOff className="w-3.5 h-3.5" />
        )}
        <span>
          VOICE {status === 'requesting-mic' ? '…' : isOn ? 'ON' : 'OFF'} [V]
        </span>
      </button>

      {status === 'requesting-mic' && (
        <div className="text-[10px] text-slate-400 bg-slate-950/70 rounded px-2 py-1">Waiting for microphone permission…</div>
      )}

      {error && (
        <div role="alert" className="text-[10px] text-red-200 bg-red-950/85 border border-red-700/60 rounded px-2 py-1">
          {error}
        </div>
      )}

      {isOn && (
        <div className="bg-slate-950/75 border border-slate-700/70 rounded-lg shadow-lg px-2 py-1.5 text-[10px] text-slate-300 space-y-1">
          {internetStatus !== 'online' && (
            <div className="text-amber-300">P2P is offline — voice reconnects when it’s back.</div>
          )}
          {inRange.length === 0 ? (
            <div className="text-slate-500">
              No one in earshot ({VOICE_PROXIMITY_RADIUS} tiles).
              {outOfRangeCount > 0 && ` ${outOfRangeCount} in voice farther away.`}
            </div>
          ) : (
            <>
              {inRange.map((p) => (
                <div key={p.entityId} className="flex items-center gap-1.5">
                  <span className={`w-1.5 h-1.5 rounded-full ${p.speaking ? 'bg-emerald-400' : p.connected ? 'bg-slate-500' : 'bg-amber-500/70'}`} />
                  <span className={`flex-1 truncate ${p.speaking ? 'text-emerald-200' : ''}`}>{p.name}</span>
                  {p.connected ? (
                    <span className="w-12 h-1 bg-slate-800 rounded overflow-hidden" title={`Volume ${Math.round(p.volume * 100)}%`}>
                      <span className="block h-full bg-emerald-500" style={{ width: `${Math.round(p.volume * 100)}%` }} />
                    </span>
                  ) : (
                    <span className="text-slate-500">connecting…</span>
                  )}
                </div>
              ))}
              {outOfRangeCount > 0 && <div className="text-slate-500">+{outOfRangeCount} out of range</div>}
            </>
          )}
        </div>
      )}
    </div>
  );
};

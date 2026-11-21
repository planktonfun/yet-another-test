/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Volume2, VolumeX, Tv, Activity, RefreshCw, HelpCircle, Pause, Play, Users, Ghost, Gauge, UserPlus, Copy, Check, Wifi, WifiOff } from 'lucide-react';
import { type InternetStatus } from '../client/netcode/multiTabNetwork.ts';
import { GAME_CONFIG } from '../config/game.config.ts';

interface NetcodeBarProps {
  pingMs: number;
  timeScale: number;
  showServerGhost: boolean;
  onlinePlayerCount: number;
  internetStatus: InternetStatus;
  isMuted: boolean;
  isCrtEnabled: boolean;
  isInspectorOpen: boolean;
  isPaused: boolean;
  onSetTimeScale: (scale: number) => void;
  onSetPing: (ping: number) => void;
  onToggleInternet: () => void;
  onToggleGhost: () => void;
  onToggleMute: () => void;
  onToggleCrt: () => void;
  onToggleInspector: () => void;
  onLogoutReconnect: () => void;
  onSpawnPeer: () => void;
  onOpenHelp: () => void;
  onTogglePause: () => void;
  onStepFrame?: () => void;
  lastReconnectMetric?: { durationMs: number; snapshotBytes: number } | null;
}

export const NetcodeBar: React.FC<NetcodeBarProps> = ({
  pingMs,
  timeScale,
  showServerGhost,
  onlinePlayerCount,
  internetStatus,
  isMuted,
  isCrtEnabled,
  isInspectorOpen,
  isPaused,
  onSetTimeScale,
  onSetPing,
  onToggleInternet,
  onToggleGhost,
  onToggleMute,
  onToggleCrt,
  onToggleInspector,
  onLogoutReconnect,
  onSpawnPeer,
  onOpenHelp,
  onTogglePause,
  onStepFrame,
  lastReconnectMetric,
}) => {
  const [copiedLink, setCopiedLink] = useState(false);

  const handleCopyTabLink = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  return (
    <header className="w-full px-3 py-1.5 bg-[#0c0f16]/95 border-b border-slate-800 flex flex-wrap items-center justify-between text-xs select-none z-30 pointer-events-auto gap-2">
      {/* Cluster 1: Brand & Online Presence */}
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1.5">
          <span className="font-pixel text-[11px] text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-blue-400">
            {GAME_CONFIG.game.name.toUpperCase()}
          </span>
          <span className="text-[8px] font-pixel text-slate-500">MMORPG</span>
        </div>

        {/* Online player count and connection toggle */}
        <button
          onClick={handleCopyTabLink}
          title="PeerJS WebRTC P2P Mesh: Open the copied URL in another tab or browser to connect directly and play together!"
          className={`flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-mono transition-colors cursor-pointer ${
            internetStatus === 'online'
              ? 'bg-emerald-950/40 hover:bg-emerald-900/50 border border-emerald-800/60 text-emerald-300'
              : 'bg-slate-900/70 hover:bg-slate-800 border border-slate-700 text-slate-400'
          }`}
        >
          <span className={`w-2 h-2 rounded-full ${internetStatus === 'online' ? 'bg-emerald-400 animate-pulse' : 'bg-slate-600'}`} />
          <Users className={`w-3 h-3 ${internetStatus === 'online' ? 'text-emerald-400' : 'text-slate-500'}`} />
          <span className="font-pixel text-[8px]">
            {internetStatus === 'online' ? `${onlinePlayerCount} P2P ONLINE` : 'P2P REALM'}
          </span>
          {copiedLink ? <Check className="w-2.5 h-2.5 text-emerald-400" /> : <Copy className="w-2.5 h-2.5 text-slate-500" />}
        </button>
        <button
          onClick={onToggleInternet}
          title={internetStatus === 'online' ? 'Disconnect from PeerJS WebRTC P2P mesh' : 'Connect to PeerJS WebRTC P2P mesh'}
          className={`flex items-center gap-1 px-2 py-0.5 rounded border text-[8px] font-pixel transition-colors cursor-pointer ${
            internetStatus === 'online'
              ? 'bg-emerald-950/40 hover:bg-red-950/50 border-emerald-800/60 hover:border-red-800/60 text-emerald-300 hover:text-red-300'
              : internetStatus === 'connecting'
                ? 'bg-amber-950/40 border-amber-800/60 text-amber-300'
                : 'bg-cyan-950/40 hover:bg-cyan-900/50 border-cyan-800/60 text-cyan-300'
          }`}
        >
          {internetStatus === 'online' ? <WifiOff className="w-3 h-3" /> : <Wifi className="w-3 h-3" />}
          {internetStatus === 'online' ? 'DISCONNECT' : internetStatus === 'connecting' ? 'CONNECTING P2P' : internetStatus === 'error' ? 'RETRY P2P' : 'CONNECT P2P'}
        </button>

        {/* Quick Spawn Peer Clone Button */}
        <button
          onClick={onSpawnPeer}
          title="Spawn a local simulated peer adventurer in this realm to test multiplayer directly in 1 tab"
          className="px-2 py-0.5 bg-purple-950/40 hover:bg-purple-900/50 border border-purple-800/60 rounded text-[9px] font-pixel text-purple-300 flex items-center gap-1 cursor-pointer transition-colors"
        >
          <UserPlus className="w-3 h-3 text-purple-400" />
          <span className="hidden sm:inline">+ PEER BOT</span>
        </button>
      </div>

      {/* Cluster 2: Animation Speed Slow-Mo & Server Ghost Toggles */}
      <div className="flex items-center gap-2">
        {/* Slow-Mo Time Dilation Controls */}
        <div className="flex items-center gap-1 bg-slate-900/90 border border-slate-800 p-0.5 rounded-lg">
          <div className="flex items-center gap-1 px-1.5 text-amber-400 font-pixel text-[8px]">
            <Gauge className="w-3 h-3" />
            <span className="hidden md:inline">SPEED:</span>
          </div>
          {[
            { label: '0.1x', val: 0.1, tip: 'Super Slow-Mo' },
            { label: '0.25x', val: 0.25, tip: 'Slow Motion' },
            { label: '0.5x', val: 0.5, tip: 'Half Speed' },
            { label: '1.0x', val: 1.0, tip: 'Normal 60fps' },
          ].map((spd) => (
            <button
              key={spd.val}
              onClick={() => onSetTimeScale(spd.val)}
              title={spd.tip}
              className={`px-1.5 py-0.5 rounded text-[8px] font-pixel cursor-pointer transition-colors ${
                timeScale === spd.val
                  ? 'bg-amber-500 text-black font-bold shadow-[0_0_8px_rgba(245,158,11,0.5)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {spd.label}
            </button>
          ))}
        </div>

        {/* Network Ping Delay Selector */}
        <div className="flex items-center gap-1 bg-slate-900/90 border border-slate-800 p-0.5 rounded-lg">
          <span className="text-[8px] font-pixel text-cyan-400 px-1 hidden md:inline">PING:</span>
          {[
            { label: '20ms', val: 20 },
            { label: '120ms', val: 120 },
            { label: '300ms', val: 300 },
          ].map((p) => (
            <button
              key={p.val}
              onClick={() => onSetPing(p.val)}
              className={`px-1.5 py-0.5 rounded text-[8px] font-mono cursor-pointer transition-colors ${
                pingMs === p.val
                  ? 'bg-cyan-500 text-black font-bold shadow-[0_0_8px_rgba(6,182,212,0.5)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Server Authoritative Ghost Toggle */}
        <button
          onClick={onToggleGhost}
          title="Toggle visible Authoritative Server Ghost avatar and netcode error tether"
          className={`px-2 py-1 rounded font-pixel text-[9px] flex items-center gap-1.5 transition-all cursor-pointer border ${
            showServerGhost
              ? 'bg-cyan-950 text-cyan-200 border-cyan-400 shadow-[0_0_12px_rgba(6,182,212,0.4)]'
              : 'bg-slate-900 text-slate-500 border-slate-800 hover:text-slate-300'
          }`}
        >
          <Ghost className={`w-3.5 h-3.5 ${showServerGhost ? 'text-cyan-300 animate-bounce' : 'text-slate-600'}`} />
          <span>GHOST: {showServerGhost ? 'ON' : 'OFF'}</span>
        </button>
      </div>

      {/* Cluster 3: Netcode Reconnect & Utilities */}
      <div className="flex items-center gap-1.5">
        <button
          onClick={onLogoutReconnect}
          title="Disconnects client, clears cache, and recovers exact state & cooldowns in <1ms without server timers"
          className="px-2 py-1 bg-cyan-900/40 hover:bg-cyan-800/60 text-cyan-200 border border-cyan-600/50 rounded font-pixel text-[8px] flex items-center gap-1 transition-all shadow-[0_0_10px_rgba(6,182,212,0.2)] cursor-pointer"
        >
          <RefreshCw className="w-2.5 h-2.5 text-cyan-400" />
          <span>RECONNECT</span>
        </button>

        <button
          onClick={onToggleInspector}
          className={`px-2 py-1 rounded font-pixel text-[8px] flex items-center gap-1 transition-all cursor-pointer border ${
            isInspectorOpen
              ? 'bg-cyan-500 text-black border-cyan-300 font-bold'
              : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
          }`}
        >
          <Activity className="w-2.5 h-2.5" />
          <span>INSPECT</span>
        </button>

        {/* Pause & Step Controls */}
        <button
          onClick={onTogglePause}
          title={isPaused ? 'Resume simulation' : 'Pause simulation [Esc]'}
          className={`p-1.5 rounded border transition-colors cursor-pointer ${
            isPaused
              ? 'bg-amber-600 text-black border-amber-400'
              : 'bg-slate-900 text-slate-300 border-slate-800 hover:text-white'
          }`}
        >
          {isPaused ? <Play className="w-3 h-3 fill-black" /> : <Pause className="w-3 h-3" />}
        </button>

        {isPaused && onStepFrame && (
          <button
            onClick={onStepFrame}
            title="Step forward 1 animation frame"
            className="px-1.5 py-1 bg-amber-900/50 hover:bg-amber-800 text-amber-200 border border-amber-600 rounded font-pixel text-[8px] cursor-pointer"
          >
            STEP
          </button>
        )}

        {/* CRT Filter */}
        <button
          onClick={onToggleCrt}
          title="Toggle retro CRT scanlines"
          className={`p-1.5 rounded border transition-colors cursor-pointer ${
            isCrtEnabled
              ? 'bg-amber-950 text-amber-300 border-amber-600'
              : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
          }`}
        >
          <Tv className="w-3 h-3" />
        </button>

        {/* Audio Mute */}
        <button
          onClick={onToggleMute}
          title="Toggle retro synth audio [M]"
          className={`p-1.5 rounded border transition-colors cursor-pointer ${
            isMuted
              ? 'bg-rose-950 text-rose-300 border-rose-800'
              : 'bg-slate-900 text-slate-300 border-slate-800 hover:text-slate-100'
          }`}
        >
          {isMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
        </button>

        {/* Help Guide */}
        <button
          onClick={onOpenHelp}
          title="How to play & controls"
          className="p-1.5 bg-slate-900 text-slate-400 border border-slate-800 hover:text-white rounded cursor-pointer"
        >
          <HelpCircle className="w-3 h-3" />
        </button>
      </div>
    </header>
  );
};

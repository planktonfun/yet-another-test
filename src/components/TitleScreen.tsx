/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { Sparkles, Shield, Play } from 'lucide-react';
import { GAME_CONFIG } from '../config/game.config.ts';

interface TitleScreenProps {
  onStart: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({ onStart }) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        onStart();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onStart]);

  return (
    <div className="relative w-full h-full flex flex-col items-center justify-between p-8 bg-[#0a0c10] text-[#e2e8f0] select-none overflow-hidden">
      {/* Ambient background glow & grid */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_50%_40%,rgba(30,58,138,0.35),transparent)] pointer-events-none" />
      <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.02)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.02)_1px,transparent_1px)] bg-[size:32px_32px] pointer-events-none opacity-40" />

      {/* Atmospheric Top Pill & Server status */}
      <div className="relative z-10 w-full max-w-4xl flex items-center justify-between text-xs text-slate-400 font-pixel tracking-wider">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <span className="text-emerald-400">REALM: {GAME_CONFIG.game.realmName}</span>
        </div>
        <div className="flex items-center gap-4 text-[10px]">
          <span>NETCODE: EVENT-SOURCED</span>
          <span>PROTOCOL: PROTOBUF V3</span>
        </div>
      </div>

      {/* Bespoke SVG Title Lockup with Calm Negative Space */}
      <div className="relative z-10 flex flex-col items-center text-center my-auto max-w-2xl">
        {/* Crest Emblem Lockup */}
        <div className="mb-4 relative">
          <div className="w-20 h-20 rounded-2xl bg-gradient-to-b from-blue-600/30 to-purple-600/20 border border-blue-500/40 flex items-center justify-center shadow-[0_0_40px_rgba(59,130,246,0.3)]">
            <svg viewBox="0 0 48 48" className="w-12 h-12 text-cyan-400 drop-shadow-[0_0_8px_rgba(0,229,255,0.8)]" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M24 4L38 12V26C38 34 24 42 24 42C24 42 10 34 10 26V12L24 4Z" />
              <path d="M24 14V32M16 22H32" strokeLinecap="round" />
              <circle cx="24" cy="22" r="3" fill="#00e5ff" />
            </svg>
          </div>
          <Sparkles className="absolute -top-2 -right-2 w-5 h-5 text-amber-300 animate-spin" style={{ animationDuration: '6s' }} />
        </div>

        {/* Title SVG Lockup */}
        <h1 className="font-pixel text-4xl sm:text-5xl text-transparent bg-clip-text bg-gradient-to-b from-white via-cyan-100 to-blue-400 tracking-wider drop-shadow-[0_4px_16px_rgba(34,211,238,0.4)] mb-3">
          {GAME_CONFIG.game.name.toUpperCase()}
        </h1>
        <p className="font-pixel text-xs sm:text-sm text-cyan-300/80 tracking-widest uppercase mb-2">
          {GAME_CONFIG.game.tagline}
        </p>
        <p className="text-xs text-slate-400 max-w-md font-mono mb-8">
          Commit-First Event Sourcing · Zero Server Cooldown Timers · Pure Timestamp Projection · Retro 16-Bit Pixel Humans
        </p>

        {/* Primary Start CTA Button */}
        <button
          data-start="true"
          onClick={onStart}
          className="group relative px-8 py-4 bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-400 text-white font-pixel text-sm tracking-wider rounded border border-cyan-300/40 shadow-[0_0_25px_rgba(6,182,212,0.4)] hover:shadow-[0_0_35px_rgba(6,182,212,0.7)] transition-all transform hover:-translate-y-0.5 active:translate-y-0 cursor-pointer flex items-center gap-3"
        >
          <Play className="w-4 h-4 fill-white text-white group-hover:scale-110 transition-transform" />
          <span>ENTER WORLD</span>
          <span className="text-[10px] bg-black/30 px-1.5 py-0.5 rounded text-cyan-200">SPACE / ENTER</span>
        </button>

        {/* Feature Highlights */}
        <div className="grid grid-cols-3 gap-3 mt-8 w-full max-w-lg text-left">
          <div className="p-2.5 bg-slate-900/60 border border-slate-800 rounded">
            <div className="text-[10px] font-pixel text-cyan-400 mb-1">⚡ NETCODE</div>
            <div className="text-[11px] text-slate-300 font-mono">Instant reconnect with mathematical state recovery</div>
          </div>
          <div className="p-2.5 bg-slate-900/60 border border-slate-800 rounded">
            <div className="text-[10px] font-pixel text-amber-400 mb-1">🔨 FORGE</div>
            <div className="text-[11px] text-slate-300 font-mono">Batch craft 1x to 100x items with instant timestamps</div>
          </div>
          <div className="p-2.5 bg-slate-900/60 border border-slate-800 rounded">
            <div className="text-[10px] font-pixel text-purple-400 mb-1">✨ SPELLS</div>
            <div className="text-[11px] text-slate-300 font-mono">5 keybound combat skills with live incantation runes</div>
          </div>
        </div>
      </div>

      {/* Control Hint Line (Bottom Safe Margin) */}
      <div className="relative z-10 w-full text-center py-2 text-[11px] text-slate-400 font-mono border-t border-slate-800/80">
        WASD / Click Move · 1-5 Cast Spells · E Gather / Interact · Tab Inspector · Esc Pause
      </div>
    </div>
  );
};

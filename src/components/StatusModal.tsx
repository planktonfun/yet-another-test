/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Play, RotateCcw, X, BookOpen, Sparkles, Anvil, Activity } from 'lucide-react';
import { GAME_CONFIG } from '../config/game.config.ts';

interface StatusModalProps {
  type: 'pause' | 'help';
  onResume: () => void;
  onRestart: () => void;
  onClose: () => void;
}

export const StatusModal: React.FC<StatusModalProps> = ({
  type,
  onResume,
  onRestart,
  onClose,
}) => {
  return (
    <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4 select-none">
      <div className="w-full max-w-md bg-[#121620] border-2 border-slate-700 rounded-xl shadow-[0_0_50px_rgba(0,0,0,0.9)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="p-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="font-pixel text-xs text-cyan-300">
              {type === 'pause' ? 'GAME PAUSED' : `${GAME_CONFIG.game.name.toUpperCase()} ADVENTURER GUIDE`}
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1 hover:bg-slate-800 text-slate-400 hover:text-white rounded cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 font-mono text-xs">
          {type === 'pause' ? (
            <div className="space-y-4">
              <p className="text-slate-300">
                Simulation paused. Your authoritative state is permanently anchored on the event store.
              </p>

              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded space-y-2">
                <div className="text-[10px] font-pixel text-amber-400">CONTROL SHORTCUTS</div>
                <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-400">
                  <div>WASD / Click : Move</div>
                  <div>Keys 1-5 : Cast Spells</div>
                  <div>E : Gather / Interact</div>
                  <div>I : Inventory</div>
                  <div>F : Grand Forge</div>
                  <div>Tab : Timeline Inspector</div>
                  <div>M : Mute Synth Audio</div>
                  <div>Esc / P : Pause / Resume</div>
                  <div>Enter : Talk (Proximity)</div>
                  <div>C : Toggle Proximity Chat</div>
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-2">
                <button
                  onClick={onResume}
                  className="w-full py-2.5 bg-cyan-600 hover:bg-cyan-500 text-black font-pixel text-[11px] rounded flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Play className="w-4 h-4 fill-black" />
                  <span>RESUME ADVENTURE</span>
                </button>
                <button
                  onClick={onRestart}
                  className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-pixel text-[10px] rounded flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>REPLAY SERVER EVENT LOG</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
              <div className="p-2.5 bg-blue-950/30 border border-blue-900/40 rounded space-y-1">
                <div className="flex items-center gap-1.5 text-cyan-300 font-pixel text-[10px]">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>1. SPELL CASTING & TIMESTAMP NETCODE</span>
                </div>
                <p className="text-slate-300 text-[11px]">
                  Cast 5 keybound spells. Cast times show live incantation rune circles. Cooldown sweeps and mana recovery run ZERO continuous server timers—they are calculated as pure mathematical inequalities against timestamps. Test this by clicking Reconnect!
                </p>
              </div>

              <div className="p-2.5 bg-amber-950/30 border border-amber-900/40 rounded space-y-1">
                <div className="flex items-center gap-1.5 text-amber-300 font-pixel text-[10px]">
                  <Anvil className="w-3.5 h-3.5" />
                  <span>2. GATHERING & 100X BULK FORGE</span>
                </div>
                <p className="text-slate-300 text-[11px]">
                  Click an Iron Vein, Ancient Oak, or Moonstone Spring to walk into gathering range and gather automatically. Press E when nearby to gather. Open the Forge to queue batches up to 100x items.
                </p>
              </div>

              <div className="p-2.5 bg-purple-950/30 border border-purple-900/40 rounded space-y-1">
                <div className="flex items-center gap-1.5 text-purple-300 font-pixel text-[10px]">
                  <Activity className="w-3.5 h-3.5" />
                  <span>3. LIVE TIMELINE INSPECTOR</span>
                </div>
                <p className="text-slate-300 text-[11px]">
                  Press Tab to open the Timeline Inspector. View the dual tracks (Server Committed vs Client Predicted) and inspect raw Protobuf binary wire packets.
                </p>
              </div>

              <button
                onClick={onClose}
                className="w-full py-2.5 bg-cyan-600 hover:bg-cyan-500 text-black font-pixel text-[10px] rounded cursor-pointer mt-2"
              >
                GOT IT, LET'S PLAY
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

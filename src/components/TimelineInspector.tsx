/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { type ServerEvent, type ClientCommand } from '../shared/protocol/schema.ts';
import { type NetworkPacketRecord } from '../client/netcode/predictionEngine.ts';
import { Activity, Radio, Cpu, ArrowDownLeft, ArrowUpRight, Zap, RefreshCw, X } from 'lucide-react';

interface TimelineInspectorProps {
  committedEvents: ServerEvent[];
  pendingCommands: ClientCommand[];
  packetHistory: NetworkPacketRecord[];
  onClose: () => void;
  onReplayFromGenesis: () => void;
  onTestReconnect: () => void;
}

export const TimelineInspector: React.FC<TimelineInspectorProps> = ({
  committedEvents,
  pendingCommands,
  packetHistory,
  onClose,
  onReplayFromGenesis,
  onTestReconnect,
}) => {
  const [activeTab, setActiveTab] = useState<'timeline' | 'protobuf' | 'ecs'>('timeline');
  const [selectedPacket, setSelectedPacket] = useState<NetworkPacketRecord | null>(null);

  return (
    <div className="fixed inset-y-12 right-4 w-[480px] bg-[#0f131c]/95 border border-cyan-500/40 rounded-xl shadow-[0_12px_48px_rgba(0,0,0,0.85)] flex flex-col z-50 overflow-hidden text-xs select-none backdrop-blur-none">
      {/* Header */}
      <div className="p-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-cyan-400 animate-pulse" />
          <span className="font-pixel text-[11px] text-cyan-300">LIVE TIMELINE INSPECTOR</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onTestReconnect}
            title="Disconnect & Reconnect: tests instantaneous state recovery"
            className="px-2 py-1 bg-blue-600/30 hover:bg-blue-600/50 text-blue-300 border border-blue-500/40 rounded text-[9px] font-pixel flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>RECONNECT</span>
          </button>
          <button
            onClick={onClose}
            className="p-1 hover:bg-slate-800 text-slate-400 hover:text-white rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-slate-800 bg-slate-950/60 font-pixel text-[9px]">
        <button
          onClick={() => setActiveTab('timeline')}
          className={`flex-1 py-2 text-center border-b-2 transition-colors cursor-pointer ${
            activeTab === 'timeline'
              ? 'border-cyan-400 text-cyan-300 bg-cyan-950/20'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          DUAL-TRACK TIMELINE
        </button>
        <button
          onClick={() => setActiveTab('protobuf')}
          className={`flex-1 py-2 text-center border-b-2 transition-colors cursor-pointer ${
            activeTab === 'protobuf'
              ? 'border-cyan-400 text-cyan-300 bg-cyan-950/20'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          PROTOBUF WIRE PACKETS ({packetHistory.length})
        </button>
      </div>

      {/* Content Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 font-mono">
        {activeTab === 'timeline' ? (
          <>
            {/* Track 1: Client Prediction Track */}
            <div className="p-2.5 bg-slate-900/60 border border-slate-800 rounded-lg">
              <div className="flex items-center justify-between text-[10px] font-pixel text-blue-400 mb-2">
                <span className="flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-blue-400" />
                  CLIENT PREDICTION BUFFER
                </span>
                <span className="text-slate-400 font-mono">
                  {pendingCommands.length} unconfirmed
                </span>
              </div>
              {pendingCommands.length === 0 ? (
                <div className="text-[11px] text-slate-500 py-2 text-center italic">
                  Prediction buffer clean · All client actions reconciled
                </div>
              ) : (
                <div className="space-y-1.5">
                  {pendingCommands.map((cmd, idx) => (
                    <div
                      key={idx}
                      className="p-1.5 bg-blue-950/30 border border-blue-900/40 rounded flex items-center justify-between text-[11px]"
                    >
                      <span className="text-blue-300 font-pixel text-[9px]">{cmd.type.toUpperCase()}</span>
                      <span className="text-slate-400 text-[10px]">
                        Target: {cmd.targetX?.toFixed(1) ?? '-'}/{cmd.targetY?.toFixed(1) ?? '-'}
                      </span>
                      <span className="text-amber-400 text-[9px]">PENDING ACK</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Track 2: Server Committed Event Log */}
            <div className="p-2.5 bg-slate-900/60 border border-slate-800 rounded-lg">
              <div className="flex items-center justify-between text-[10px] font-pixel text-emerald-400 mb-2">
                <span className="flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5 text-emerald-400" />
                  SERVER COMMITTED EVENT LOG ({committedEvents.length})
                </span>
                <button
                  onClick={onReplayFromGenesis}
                  className="text-[9px] text-emerald-300 hover:underline cursor-pointer flex items-center gap-1"
                >
                  <RefreshCw className="w-2.5 h-2.5" /> REPLAY
                </button>
              </div>

              <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                {committedEvents.length === 0 ? (
                  <div className="text-[11px] text-slate-500 py-2 text-center italic">
                    Waiting for initial gameplay events...
                  </div>
                ) : (
                  [...committedEvents].reverse().map((evt) => (
                    <div
                      key={evt.eventId}
                      className="p-2 bg-slate-950/80 border border-slate-800 rounded flex flex-col gap-1 text-[11px]"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-pixel text-[9px] text-emerald-300">
                          #{evt.eventId} {evt.type.toUpperCase()}
                        </span>
                        <span className="text-slate-500 text-[10px]">
                          T+{new Date(evt.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                      <div className="text-slate-400 text-[10px] flex items-center gap-2 flex-wrap">
                        {evt.spellId && (
                          <span className="text-cyan-300">Spell: {evt.spellId}</span>
                        )}
                        {evt.durationMs !== undefined && (
                          <span className="text-amber-300">Cast: {evt.durationMs}ms</span>
                        )}
                        {evt.cooldownMs !== undefined && (
                          <span className="text-rose-300">CD: {evt.cooldownMs}ms</span>
                        )}
                        {evt.recipeId && (
                          <span className="text-amber-300">Batch: {evt.batchSize}x {evt.recipeId}</span>
                        )}
                        {evt.itemId && (
                          <span className="text-purple-300">+{evt.quantity} {evt.itemId}</span>
                        )}
                        {evt.value !== undefined && (
                          <span className={evt.value < 0 ? 'text-red-400' : 'text-green-400'}>
                            Val: {evt.value}
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </>
        ) : (
          /* Protobuf Wire Packets Tab */
          <div className="space-y-2">
            <div className="text-[10px] text-slate-400">
              Binary Protocol Buffers serialization reduces packet size by ~50-70% compared to standard JSON.
            </div>

            <div className="space-y-1.5 max-h-96 overflow-y-auto pr-1">
              {packetHistory.map((packet) => {
                const isOutbound = packet.direction === 'client_to_server';
                return (
                  <div
                    key={packet.id}
                    onClick={() => setSelectedPacket(packet)}
                    className={`p-2 rounded border cursor-pointer transition-colors ${
                      selectedPacket?.id === packet.id
                        ? 'bg-slate-800 border-cyan-400'
                        : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center gap-1.5 font-pixel text-[9px]">
                        {isOutbound ? (
                          <ArrowUpRight className="w-3 h-3 text-cyan-400" />
                        ) : (
                          <ArrowDownLeft className="w-3 h-3 text-emerald-400" />
                        )}
                        <span className={isOutbound ? 'text-cyan-300' : 'text-emerald-300'}>
                          {packet.type.toUpperCase()}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="bg-emerald-950 text-emerald-300 text-[9px] px-1.5 py-0.5 rounded font-pixel">
                          -{packet.metrics.savingsPercentage}%
                        </span>
                        <span className="text-slate-400 text-[10px]">
                          {packet.metrics.wireBytes}B (vs {packet.metrics.jsonBytes}B JSON)
                        </span>
                      </div>
                    </div>
                    {/* Hex Preview */}
                    <div className="text-[10px] font-mono text-slate-400 truncate bg-black/40 px-1.5 py-0.5 rounded">
                      HEX: {packet.metrics.hexPreview}
                    </div>
                  </div>
                );
              })}
            </div>

            {selectedPacket && (
              <div className="p-2.5 bg-black/70 border border-cyan-500/30 rounded mt-2 text-[10px]">
                <div className="font-pixel text-[9px] text-cyan-300 mb-1">
                  INSPECTING PACKET #{selectedPacket.id}
                </div>
                <pre className="text-slate-300 whitespace-pre-wrap overflow-x-auto max-h-36">
                  {JSON.stringify(selectedPacket.payload, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer Info */}
      <div className="p-2 bg-slate-950 border-t border-slate-800 flex items-center justify-between text-[10px] text-slate-400 font-mono">
        <span>STATE FOLD: State(T) = Reduce(Events)</span>
        <span className="text-cyan-400">0 SERVER TIMERS</span>
      </div>
    </div>
  );
};

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { MessageCircle, MessageCircleOff, Send } from 'lucide-react';
import { CHAT_MAX_MESSAGE_LENGTH, CHAT_PROXIMITY_RADIUS } from '../shared/domain/chat.ts';

export interface ChatLogEntry {
  id: string;
  name: string;
  text: string;
  isSelf: boolean;
  /** Distance in tiles from the local player when heard (0 for own messages). */
  distance: number;
  receivedAt: number;
  /** System notices (e.g. "chat enabled") render differently. */
  isSystem?: boolean;
}

interface ProximityChatProps {
  enabled: boolean;
  messages: ChatLogEntry[];
  nearbyCount: number;
  focusRequest: number;
  onToggle: () => void;
  onSend: (text: string) => void;
}

export const ProximityChat: React.FC<ProximityChatProps> = ({
  enabled,
  messages,
  nearbyCount,
  focusRequest,
  onToggle,
  onSend,
}) => {
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (focusRequest > 0 && enabled) inputRef.current?.focus();
  }, [focusRequest, enabled]);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages, enabled]);

  const submit = () => {
    const text = draft.trim();
    if (text) onSend(text);
    setDraft('');
    inputRef.current?.blur();
  };

  return (
    <div className="absolute bottom-24 left-4 z-20 w-[min(20rem,calc(100vw-2rem))] pointer-events-auto font-mono select-none">
      <div className="flex items-center justify-between gap-2 mb-1">
        <button
          onClick={onToggle}
          title={enabled ? 'Disable proximity chat [C]' : 'Enable proximity chat [C]'}
          aria-pressed={enabled}
          className={`px-2 py-1 rounded-lg border shadow-lg flex items-center gap-1.5 font-pixel text-[8px] cursor-pointer transition-colors ${
            enabled
              ? 'bg-slate-900/90 border-emerald-600/70 text-emerald-300 hover:bg-slate-800'
              : 'bg-slate-900/70 border-slate-700 text-slate-500 hover:bg-slate-800'
          }`}
        >
          {enabled ? <MessageCircle className="w-3.5 h-3.5" /> : <MessageCircleOff className="w-3.5 h-3.5" />}
          <span>PROXIMITY CHAT {enabled ? 'ON' : 'OFF'} [C]</span>
        </button>
        {enabled && (
          <span className="text-[10px] text-slate-400" title={`Players within ${CHAT_PROXIMITY_RADIUS} tiles hear you`}>
            {nearbyCount} nearby · {CHAT_PROXIMITY_RADIUS}t
          </span>
        )}
      </div>

      {enabled && (
        <div className="bg-slate-950/75 border border-slate-700/70 rounded-lg shadow-lg backdrop-blur-sm">
          <div ref={logRef} className="max-h-36 overflow-y-auto px-2 py-1.5 space-y-0.5 text-[11px] leading-snug select-text">
            {messages.length === 0 ? (
              <div className="text-slate-500 italic">Only players within {CHAT_PROXIMITY_RADIUS} tiles can hear you. Press Enter to talk.</div>
            ) : (
              messages.map((m) =>
                m.isSystem ? (
                  <div key={m.id} className="text-slate-500 italic">{m.text}</div>
                ) : (
                  <div key={m.id} className="break-words">
                    <span className={m.isSelf ? 'text-yellow-300' : 'text-cyan-300'}>{m.name}</span>
                    {!m.isSelf && <span className="text-slate-500"> ({m.distance.toFixed(0)}t)</span>}
                    <span className="text-slate-500">: </span>
                    <span className="text-slate-100">{m.text}</span>
                  </div>
                )
              )
            )}
          </div>
          <form
            className="flex items-center gap-1 border-t border-slate-700/70 px-1.5 py-1"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <input
              ref={inputRef}
              value={draft}
              maxLength={CHAT_MAX_MESSAGE_LENGTH}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') {
                  setDraft('');
                  inputRef.current?.blur();
                }
              }}
              placeholder="Press Enter to talk nearby…"
              aria-label="Proximity chat message"
              className="flex-1 min-w-0 bg-transparent text-[11px] text-slate-100 placeholder:text-slate-600 outline-none px-1 py-0.5"
            />
            <button
              type="submit"
              title="Send"
              className="p-1 rounded text-slate-400 hover:text-emerald-300 cursor-pointer disabled:opacity-40"
              disabled={!draft.trim()}
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

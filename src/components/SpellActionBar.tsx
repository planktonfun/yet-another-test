/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { GLOBAL_SPELL_COOLDOWN_MS, SPELL_LIST, SPELLS } from '../shared/domain/spells.ts';
import { projectRemainingCooldown } from '../shared/ecs/projector.ts';
import { type ActiveCast } from '../shared/ecs/types.ts';

interface SpellActionBarProps {
  currentHp: number;
  maxHp: number;
  currentMp: number;
  maxMp: number;
  lastCastTimestamps: Record<string, number>;
  lastGlobalCastTimestamp: number;
  activeCast: ActiveCast | null;
  now: number;
  onCastSpell: (spellId: string) => void;
}

export const SpellActionBar: React.FC<SpellActionBarProps> = ({
  currentHp,
  maxHp,
  currentMp,
  maxMp,
  lastCastTimestamps,
  lastGlobalCastTimestamp,
  activeCast,
  now,
  onCastSpell,
}) => {
  const hpPercent = Math.max(0, Math.min(100, (currentHp / maxHp) * 100));
  const mpPercent = Math.max(0, Math.min(100, (currentMp / maxMp) * 100));

  return (
    <div className="flex flex-col items-center pointer-events-none w-full max-w-xl select-none">
      {/* Central Spell Cast Bar Overlay (appears when casting) */}
      {activeCast && (
        <div className="mb-3 px-4 py-2 bg-slate-900/90 border border-cyan-400/60 rounded shadow-[0_0_20px_rgba(6,182,212,0.5)] w-72 flex flex-col pointer-events-auto animate-fade-in">
          <div className="flex justify-between items-center text-[10px] font-pixel text-cyan-300 mb-1">
            <span className="flex items-center gap-1.5">
              <span className="text-amber-400 font-bold">{SPELLS[activeCast.spellId]?.runeSymbol}</span>
              <span>{SPELLS[activeCast.spellId]?.name || 'Casting...'}</span>
            </span>
            <span className="tabular-nums font-mono text-cyan-200">
              {Math.min(activeCast.castDurationMs, now - activeCast.startedAt)} / {activeCast.castDurationMs}ms
            </span>
          </div>
          <div className="w-full h-2.5 bg-black/60 rounded-full overflow-hidden border border-cyan-700/40 p-0.5">
            <div
              className="h-full bg-gradient-to-r from-cyan-500 via-blue-400 to-amber-300 rounded-full transition-all duration-75"
              style={{
                width: `${Math.min(100, ((now - activeCast.startedAt) / activeCast.castDurationMs) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Main Bottom Deck: Health Globe, 5 Spells, Mana Globe */}
      <div className="flex items-center gap-3 p-2 bg-[#121620]/90 border border-slate-700/80 rounded-xl shadow-[0_8px_32px_rgba(0,0,0,0.8)] pointer-events-auto">
        {/* Vitality Pip Readout */}
        <div className="flex flex-col items-center justify-center w-24 px-2 py-1 bg-red-950/40 border border-red-900/60 rounded-lg">
          <div className="flex justify-between w-full text-[9px] font-pixel text-red-400 mb-0.5">
            <span>HP</span>
            <span className="tabular-nums font-mono text-white">{Math.round(currentHp)}/{maxHp}</span>
          </div>
          <div className="w-full h-2 bg-black/70 rounded-full overflow-hidden border border-red-800/40">
            <div
              className="h-full bg-gradient-to-r from-red-600 to-rose-400 transition-all duration-150"
              style={{ width: `${hpPercent}%` }}
            />
          </div>
        </div>

        {/* 5 Spells Action Slots */}
        <div className="flex items-center gap-1.5">
          {SPELL_LIST.map((spell) => {
            const spellRemainingCd = projectRemainingCooldown(lastCastTimestamps[spell.id], spell.cooldownMs, now);
            const globalRemainingCd = projectRemainingCooldown(lastGlobalCastTimestamp, GLOBAL_SPELL_COOLDOWN_MS, now);
            const remainingCd = Math.max(spellRemainingCd, globalRemainingCd);
            const isOnCooldown = remainingCd > 0;
            const cooldownDuration = globalRemainingCd > spellRemainingCd ? GLOBAL_SPELL_COOLDOWN_MS : spell.cooldownMs;
            const cdRatio = isOnCooldown ? remainingCd / cooldownDuration : 0;
            const hasEnoughMana = currentMp >= spell.manaCost;

            return (
              <button
                key={spell.id}
                onClick={() => onCastSpell(spell.id)}
                disabled={isOnCooldown || !hasEnoughMana}
                title={`${spell.name} (${spell.hotkey}): ${spell.description} [${spell.manaCost} Mana, 0.5s global cooldown]`}
                className={`relative w-12 h-14 rounded-lg flex flex-col items-center justify-between p-1 border transition-all cursor-pointer group ${
                  isOnCooldown
                    ? 'bg-slate-900/80 border-slate-700 opacity-75'
                    : !hasEnoughMana
                    ? 'bg-slate-900/80 border-blue-900/40 opacity-60'
                    : 'bg-slate-800/90 border-slate-600 hover:border-cyan-400 hover:shadow-[0_0_12px_rgba(6,182,212,0.4)] active:scale-95'
                }`}
              >
                {/* Hotkey Tag */}
                <span className="absolute top-0.5 left-1 text-[8px] font-pixel text-amber-300 z-10">
                  {spell.hotkey}
                </span>

                {/* Mana Cost Tag */}
                <span className="absolute top-0.5 right-1 text-[8px] font-mono text-cyan-300 z-10">
                  {spell.manaCost}m
                </span>

                {/* Spell Rune Emblem */}
                <div className="my-auto flex items-center justify-center">
                  <span
                    className="text-xl font-bold font-mono transition-transform group-hover:scale-110"
                    style={{ color: spell.color, textShadow: `0 0 8px ${spell.glowColor}` }}
                  >
                    {spell.runeSymbol}
                  </span>
                </div>

                {/* Short Spell Name */}
                <span className="text-[7px] font-pixel text-slate-300 truncate w-full text-center">
                  {spell.name.split(' ')[0]}
                </span>

                {/* Cooldown Sweep Overlay */}
                {isOnCooldown && (
                  <div className="absolute inset-0 bg-black/75 rounded-lg flex flex-col items-center justify-center overflow-hidden z-20">
                    <div
                      className="absolute inset-0 bg-cyan-900/40"
                      style={{ height: `${cdRatio * 100}%`, top: `${(1 - cdRatio) * 100}%` }}
                    />
                    <span className="relative text-[10px] font-pixel text-amber-300 tabular-nums">
                      {(remainingCd / 1000).toFixed(1)}s
                    </span>
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Mana Globe / Pip Readout */}
        <div className="flex flex-col items-center justify-center w-24 px-2 py-1 bg-blue-950/40 border border-blue-900/60 rounded-lg">
          <div className="flex justify-between w-full text-[9px] font-pixel text-cyan-400 mb-0.5">
            <span>MP</span>
            <span className="tabular-nums font-mono text-white">{Math.round(currentMp)}/{maxMp}</span>
          </div>
          <div className="w-full h-2 bg-black/70 rounded-full overflow-hidden border border-blue-800/40">
            <div
              className="h-full bg-gradient-to-r from-blue-600 to-cyan-400 transition-all duration-150"
              style={{ width: `${mpPercent}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

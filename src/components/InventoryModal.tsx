/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ITEMS } from '../shared/domain/items.ts';
import { type InventorySlot } from '../shared/ecs/types.ts';
import { Backpack, X, Sparkles } from 'lucide-react';

interface InventoryModalProps {
  slots: InventorySlot[];
  maxSlots: number;
  onUseItem?: (itemId: string) => void;
  onClose: () => void;
}

export const InventoryModal: React.FC<InventoryModalProps> = ({
  slots,
  maxSlots = 16,
  onUseItem,
  onClose,
}) => {
  const [selectedSlot, setSelectedSlot] = React.useState<InventorySlot | null>(slots[0] || null);

  const selectedItemDef = selectedSlot ? ITEMS[selectedSlot.itemId] : null;

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4 select-none">
      <div className="w-full max-w-lg bg-[#121620] border-2 border-slate-700 rounded-xl shadow-[0_0_40px_rgba(0,0,0,0.8)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="p-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Backpack className="w-4 h-4 text-cyan-400" />
            <span className="font-pixel text-xs text-cyan-300">ADVENTURER INVENTORY</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 hover:bg-slate-800 text-slate-400 hover:text-white rounded cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 16-slot Grid */}
        <div className="p-4 grid grid-cols-4 gap-2.5 bg-slate-950/40">
          {Array.from({ length: maxSlots }).map((_, idx) => {
            const slot = slots[idx];
            const def = slot ? ITEMS[slot.itemId] : null;
            const isSelected = selectedSlot && slot && selectedSlot.itemId === slot.itemId;

            return (
              <button
                key={idx}
                onClick={() => slot && setSelectedSlot(slot)}
                className={`relative h-18 rounded-lg border flex flex-col items-center justify-center p-1 transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-slate-800 border-cyan-400 shadow-[0_0_12px_rgba(6,182,212,0.3)]'
                    : slot
                    ? 'bg-slate-900/80 border-slate-700 hover:border-slate-500'
                    : 'bg-black/30 border-slate-800/60 cursor-default'
                }`}
              >
                {slot && def ? (
                  <>
                    <span className="text-2xl mb-1">{def.pixelGlyph}</span>
                    <span className="absolute bottom-1 right-1 font-pixel text-[9px] text-amber-300 bg-black/60 px-1 rounded">
                      {slot.quantity}
                    </span>
                  </>
                ) : (
                  <span className="text-slate-700 text-xs">·</span>
                )}
              </button>
            );
          })}
        </div>

        {/* Selected Item Detail Deck */}
        <div className="p-4 bg-slate-900 border-t border-slate-800 flex items-center justify-between font-mono">
          {selectedItemDef && selectedSlot ? (
            <div className="flex items-start gap-3 w-full justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xl">{selectedItemDef.pixelGlyph}</span>
                  <span className="font-pixel text-xs text-cyan-300">{selectedItemDef.name}</span>
                  <span className="text-[10px] uppercase text-amber-400 font-pixel">
                    [{selectedItemDef.rarity}]
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1 max-w-sm">{selectedItemDef.description}</p>
                <div className="text-[11px] text-slate-500 mt-1">
                  Stack: {selectedSlot.quantity} · Value: {selectedItemDef.value * selectedSlot.quantity} gold
                </div>
              </div>

              {selectedItemDef.category === 'consumable' && onUseItem && (
                <button
                  onClick={() => onUseItem(selectedSlot.itemId)}
                  className="px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-pixel text-[10px] rounded cursor-pointer flex items-center gap-1.5 self-center"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>CONSUME</span>
                </button>
              )}
            </div>
          ) : (
            <div className="text-slate-500 text-xs italic">Select an item slot above to inspect properties</div>
          )}
        </div>
      </div>
    </div>
  );
};

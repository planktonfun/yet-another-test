/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { ITEMS } from '../shared/domain/items.ts';
import { type InventorySlot } from '../shared/ecs/types.ts';
import { ArrowLeftRight, X } from 'lucide-react';

export interface TradePartner {
  id: number;
  name: string;
  slots: InventorySlot[];
}

interface TradeModalProps {
  playerSlots: InventorySlot[];
  partners: TradePartner[];
  preferredPartnerId: number | null;
  onConfirmTrade: (targetId: number, itemId: string, quantity: number) => void;
  onClose: () => void;
}

export const TradeModal: React.FC<TradeModalProps> = ({
  playerSlots,
  partners,
  preferredPartnerId,
  onConfirmTrade,
  onClose,
}) => {
  const [partnerId, setPartnerId] = useState<number | null>(preferredPartnerId);
  const [selectedItem, setSelectedItem] = useState<string>(playerSlots[0]?.itemId || '');
  const [quantity, setQuantity] = useState<number>(1);

  useEffect(() => {
    if (!partners.some((partner) => partner.id === partnerId)) {
      setPartnerId(partners.find((partner) => partner.id === preferredPartnerId)?.id ?? partners[0]?.id ?? null);
    }
  }, [partnerId, partners, preferredPartnerId]);

  useEffect(() => {
    if (!playerSlots.some((slot) => slot.itemId === selectedItem)) {
      setSelectedItem(playerSlots[0]?.itemId || '');
      setQuantity(1);
    }
  }, [playerSlots, selectedItem]);

  const partner = partners.find((candidate) => candidate.id === partnerId);
  const slot = playerSlots.find((item) => item.itemId === selectedItem);
  const maxAvailable = slot?.quantity ?? 0;

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4 select-none">
      <div className="w-full max-w-xl bg-[#121620] border-2 border-cyan-600/60 rounded-xl shadow-[0_0_40px_rgba(6,182,212,0.3)] flex flex-col overflow-hidden">
        <div className="p-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="w-4 h-4 text-cyan-400" />
            <span className="font-pixel text-xs text-cyan-300">PLAYER-TO-PLAYER TRADE</span>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-slate-800 text-slate-400 hover:text-white rounded cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {partners.length === 0 ? (
          <div className="p-6 text-center space-y-3">
            <p className="font-pixel text-[10px] text-slate-300">NO OTHER PLAYERS ONLINE</p>
            <p className="text-xs text-slate-400 font-mono">Open another game tab on this same browser and origin to trade.</p>
          </div>
        ) : (
          <>
            <div className="px-4 pt-4">
              <label className="text-[11px] text-slate-400 block font-mono mb-1">Trade partner</label>
              <select
                value={partnerId ?? ''}
                onChange={(event) => setPartnerId(Number(event.target.value))}
                className="w-full p-2 bg-slate-900 border border-slate-700 rounded text-xs text-slate-200 font-mono"
              >
                {partners.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>{candidate.name}</option>
                ))}
              </select>
            </div>

            <div className="p-4 grid grid-cols-2 gap-4 divide-x divide-slate-800">
              <div className="space-y-3">
                <div className="text-[10px] font-pixel text-blue-400">SEND ITEM</div>
                <label className="text-[11px] text-slate-400 block font-mono">Your inventory</label>
                <select
                  value={selectedItem}
                  onChange={(event) => {
                    setSelectedItem(event.target.value);
                    setQuantity(1);
                  }}
                  disabled={playerSlots.length === 0}
                  className="w-full p-2 bg-slate-900 border border-slate-700 rounded text-xs text-slate-200 font-mono"
                >
                  {playerSlots.map((item) => (
                    <option key={item.itemId} value={item.itemId}>
                      {ITEMS[item.itemId]?.name || item.itemId} (Have: {item.quantity})
                    </option>
                  ))}
                </select>
                <div className="flex justify-between text-[11px] font-mono text-slate-400">
                  <span>Quantity</span>
                  <span className="text-cyan-300">{quantity}</span>
                </div>
                <input
                  type="range"
                  min="1"
                  max={Math.max(1, maxAvailable)}
                  value={quantity}
                  disabled={maxAvailable === 0}
                  onChange={(event) => setQuantity(Number(event.target.value))}
                  className="w-full accent-cyan-400"
                />
              </div>

              <div className="pl-4 space-y-3">
                <div className="text-[10px] font-pixel text-emerald-400">
                  {partner?.name.toUpperCase()} RECEIVES
                </div>
                <div className="max-h-36 overflow-y-auto space-y-1">
                  {partner?.slots.length ? partner.slots.map((item) => (
                    <div key={item.itemId} className="flex justify-between text-[11px] font-mono text-slate-300">
                      <span>{ITEMS[item.itemId]?.name || item.itemId}</span>
                      <span>{item.quantity}</span>
                    </div>
                  )) : <p className="text-[11px] text-slate-500 font-mono">No items yet</p>}
                </div>
                <p className="text-[11px] text-slate-400 font-mono">
                  The realm authority transfers the selected item atomically and updates both players' inventories.
                </p>
              </div>
            </div>

            <div className="p-3 bg-slate-900 border-t border-slate-800 flex justify-end">
              <button
                onClick={() => {
                  if (partner && selectedItem && quantity > 0) onConfirmTrade(partner.id, selectedItem, quantity);
                  onClose();
                }}
                disabled={!partner || !selectedItem || maxAvailable < quantity}
                className="px-5 py-2.5 rounded font-pixel text-[10px] bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed cursor-pointer"
              >
                SEND TRADE
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

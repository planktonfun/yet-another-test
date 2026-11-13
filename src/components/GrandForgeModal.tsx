/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { RECIPE_LIST, type CraftingRecipe } from '../shared/domain/recipes.ts';
import { ITEMS } from '../shared/domain/items.ts';
import { type CraftJob, type InventorySlot } from '../shared/ecs/types.ts';
import { projectCraftingProgress } from '../shared/ecs/projector.ts';
import { Flame, Anvil, Hammer, X } from 'lucide-react';

interface GrandForgeModalProps {
  inventorySlots: InventorySlot[];
  activeJob: CraftJob | null;
  now: number;
  onCraft: (recipeId: string, batchSize: number) => void;
  onClose: () => void;
}

export const GrandForgeModal: React.FC<GrandForgeModalProps> = ({
  inventorySlots,
  activeJob,
  now,
  onCraft,
  onClose,
}) => {
  const [selectedRecipe, setSelectedRecipe] = useState<CraftingRecipe>(RECIPE_LIST[0]);
  const [batchSize, setBatchSize] = useState<number>(1);

  const getInventoryCount = (itemId: string): number => {
    const slot = inventorySlots.find((s) => s.itemId === itemId);
    return slot ? slot.quantity : 0;
  };

  const canCraft = selectedRecipe.ingredients.every((ing) => {
    return getInventoryCount(ing.itemId) >= ing.quantity * batchSize;
  });

  const activeProgress = projectCraftingProgress(activeJob, now);
  const strikePhase = Math.floor(now / 180) % 2 === 0;

  return (
    <div className="fixed inset-0 bg-black/65 flex items-center justify-center z-50 p-4 select-none">
      <div className="w-full max-w-2xl bg-[#121620] border-2 border-amber-600/70 rounded-xl shadow-[0_12px_40px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="p-3 bg-gradient-to-r from-amber-950/60 to-slate-900 border-b border-amber-800/40 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Flame className="w-5 h-5 text-amber-400" />
            <span className="font-pixel text-xs text-amber-300">THE GRAND FORGE & WORKBENCH</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 hover:bg-slate-800 text-slate-400 hover:text-white rounded cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Active Forge Anvil Strike & Quench Progress */}
        {activeJob && !activeProgress.isComplete && (
          <div className="p-3 bg-amber-950/40 border-b border-amber-900/60 flex flex-col gap-2 font-mono">
            <div className="flex justify-between items-center text-xs">
              <span className="text-amber-300 font-pixel text-[10px] flex items-center gap-2">
                <span className="inline-flex items-center justify-center w-6 h-6 bg-slate-900 border border-amber-600/60 rounded">
                  <Hammer
                    className={`w-3.5 h-3.5 text-amber-300 transition-transform duration-100 ${
                      strikePhase ? '-rotate-45 -translate-y-0.5' : 'rotate-12 translate-y-0.5'
                    }`}
                  />
                </span>
                <span>FORGING: {activeJob.recipeId.toUpperCase()} ({activeJob.batchSize}x)</span>
              </span>
              <span className="text-amber-200 tabular-nums">
                {activeProgress.completedUnits} / {activeJob.batchSize} forged ({Math.round(activeProgress.progressRatio * 100)}%)
              </span>
            </div>
            <div className="w-full h-3 bg-black/80 rounded border border-amber-700/50 p-0.5 flex items-center gap-0.5">
              {Array.from({ length: 16 }).map((_, seg) => {
                const threshold = (seg + 1) / 16;
                const filled = activeProgress.progressRatio >= threshold - 0.03;
                return (
                  <div
                    key={seg}
                    className={`flex-1 h-full transition-colors duration-75 ${
                      filled
                        ? seg > 11
                          ? 'bg-emerald-400'
                          : 'bg-amber-400'
                        : 'bg-slate-800/80'
                    }`}
                  />
                );
              })}
            </div>
            <div className="text-[10px] text-amber-400/80 flex justify-between">
              <span>Anvil strike & quench masks server craft commit</span>
              <span className="tabular-nums text-slate-400">{strikePhase ? 'HEATING INGOTS' : 'HAMMER STRIKE'}</span>
            </div>
          </div>
        )}

        {/* Body: Left Recipe Selector, Right Recipe Details & Batch Controls */}
        <div className="flex-1 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-800 p-4 gap-4">
          {/* Left: Recipe List */}
          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            <div className="text-[10px] font-pixel text-slate-400 mb-2">FORGE BLUEPRINTS</div>
            {RECIPE_LIST.map((recipe) => {
              const outItem = ITEMS[recipe.outputItemId];
              const isSelected = selectedRecipe.id === recipe.id;
              return (
                <button
                  key={recipe.id}
                  onClick={() => setSelectedRecipe(recipe)}
                  className={`w-full p-2.5 rounded-lg border text-left flex items-center justify-between transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-amber-950/40 border-amber-500 shadow-[0_0_12px_rgba(245,158,11,0.2)]'
                      : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="text-xl">{outItem?.pixelGlyph || '⚔'}</span>
                    <div>
                      <div className="font-pixel text-[10px] text-amber-200">{recipe.name}</div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        {(recipe.durationPerUnitMs / 1000).toFixed(1)}s / unit · {recipe.requiredWorkstation}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Recipe Inspector & Batch Multiplier Slider */}
          <div className="flex flex-col justify-between space-y-4">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="text-2xl">{ITEMS[selectedRecipe.outputItemId]?.pixelGlyph}</span>
                <div>
                  <h3 className="font-pixel text-xs text-amber-300">{selectedRecipe.name}</h3>
                  <p className="text-[11px] text-slate-400 font-mono">{selectedRecipe.description}</p>
                </div>
              </div>

              {/* Ingredients Checklist */}
              <div className="p-3 bg-slate-900/80 border border-slate-800 rounded-lg space-y-2 mt-3 font-mono">
                <div className="text-[10px] font-pixel text-slate-400">REQUIRED MATERIALS</div>
                {selectedRecipe.ingredients.map((ing) => {
                  const item = ITEMS[ing.itemId];
                  const have = getInventoryCount(ing.itemId);
                  const need = ing.quantity * batchSize;
                  const satisfied = have >= need;
                  return (
                    <div key={ing.itemId} className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 text-slate-300">
                        <span>{item?.pixelGlyph}</span>
                        <span>{item?.name}</span>
                      </span>
                      <span className={`tabular-nums font-pixel text-[10px] ${satisfied ? 'text-emerald-400' : 'text-red-400'}`}>
                        {have} / {need}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Batch Multiplier Controls (1x to 100x) */}
              <div className="mt-4 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] font-pixel text-amber-400">BATCH QUANTITY</span>
                  <span className="font-pixel text-xs text-amber-200">{batchSize}x</span>
                </div>
                <div className="flex items-center gap-2">
                  {[1, 5, 10, 25, 50, 100].map((num) => (
                    <button
                      key={num}
                      onClick={() => setBatchSize(num)}
                      className={`flex-1 py-1.5 rounded border text-[9px] font-pixel cursor-pointer transition-colors ${
                        batchSize === num
                          ? 'bg-amber-500 text-black border-amber-400 font-bold'
                          : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                      }`}
                    >
                      {num}x
                    </button>
                  ))}
                </div>
                <div className="text-[10px] text-slate-400 font-mono flex justify-between">
                  <span>Total duration: {((selectedRecipe.durationPerUnitMs * batchSize) / 1000).toFixed(0)} seconds</span>
                  <span>Yield: {selectedRecipe.outputQuantity * batchSize} items</span>
                </div>
              </div>
            </div>

            {/* Commit Crafting Button */}
            <button
              onClick={() => {
                onCraft(selectedRecipe.id, batchSize);
              }}
              disabled={!canCraft}
              className={`w-full py-3 rounded-lg font-pixel text-xs tracking-wider border flex items-center justify-center gap-2 transition-all cursor-pointer ${
                canCraft
                  ? 'bg-gradient-to-r from-amber-600 to-yellow-600 hover:from-amber-500 hover:to-yellow-500 text-black border-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.4)] active:scale-98'
                  : 'bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed'
              }`}
            >
              <Anvil className="w-4 h-4" />
              <span>COMMIT CRAFT ({batchSize}X)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

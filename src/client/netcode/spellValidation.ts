/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { SPELLS } from '../../shared/domain/spells.ts';
import { canCastSpell, projectMana } from '../../shared/ecs/projector.ts';
import { type Entity } from '../../shared/ecs/types.ts';
import { type ClientCommand } from '../../shared/protocol/schema.ts';

/**
 * Computes effective spellbook cooldowns, active cast, and mana by folding
 * unacknowledged in-flight commands over the latest known entity state.
 */
export function computeProjectedSpellState(
  ent: Entity | undefined,
  pendingCommands: readonly ClientCommand[],
  now = Date.now()
) {
  const baseBook = ent?.spellbook ?? { knownSpells: [], lastCastTimestamps: {}, activeCast: null };
  const baseMana = ent?.mana ?? { current: 0, max: 100, regenRatePerSec: 0, lastRegenTimestamp: now };

  const spellbook = {
    knownSpells: [...baseBook.knownSpells],
    lastCastTimestamps: { ...baseBook.lastCastTimestamps },
    lastGlobalCastTimestamp: baseBook.lastGlobalCastTimestamp,
    activeCast: baseBook.activeCast ? { ...baseBook.activeCast } : null,
  };

  const mana = {
    ...baseMana,
    current: projectMana(baseMana, now),
    lastRegenTimestamp: now,
  };

  if (!ent) {
    return { spellbook, mana };
  }

  for (const pending of pendingCommands) {
    if (pending.entityId !== ent.id) continue;
    if (pending.type === 'cast_spell' && pending.spellId) {
      const def = SPELLS[pending.spellId];
      if (!def) continue;
      const ts = pending.clientTimestamp || now;
      spellbook.lastCastTimestamps[pending.spellId] = Math.max(
        spellbook.lastCastTimestamps[pending.spellId] ?? 0,
        ts
      );
      spellbook.lastGlobalCastTimestamp = Math.max(spellbook.lastGlobalCastTimestamp ?? 0, ts);
      mana.current = Math.max(0, mana.current - def.manaCost);
      if (def.castDurationMs > 0 && now < ts + def.castDurationMs) {
        spellbook.activeCast = {
          spellId: def.id,
          targetX: pending.targetX ?? ent.position?.x ?? 0,
          targetY: pending.targetY ?? ent.position?.y ?? 0,
          startedAt: ts,
          castDurationMs: def.castDurationMs,
          cooldownMs: def.cooldownMs,
        };
      }
    } else if (pending.type === 'move' && spellbook.activeCast) {
      const activeDef = SPELLS[spellbook.activeCast.spellId];
      if (activeDef && activeDef.castDurationMs > 0) {
        spellbook.activeCast = null;
      }
    }
  }

  return { spellbook, mana };
}

/**
 * Client-side pre-validation for `cast_spell` commands using projected in-flight cooldowns and mana.
 */
export function validateSpellCommand(
  ent: Entity | undefined,
  cmd: ClientCommand,
  pendingCommands: readonly ClientCommand[],
  now = cmd.clientTimestamp || Date.now()
): { canCast: boolean; reason?: string } {
  if (!ent) return { canCast: false, reason: 'Entity not found' };
  if (ent.health && ent.health.current <= 0) {
    return { canCast: false, reason: 'Cannot cast while defeated' };
  }
  if (!ent.spellbook || !ent.mana) {
    return { canCast: false, reason: 'Entity lacks spellbook or mana' };
  }
  const projected = computeProjectedSpellState(ent, pendingCommands, now);
  return canCastSpell(cmd.spellId || '', projected.spellbook, projected.mana, now);
}

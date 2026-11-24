/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Aetheria: spell casting. `cast_spell` → `attack_started` + `spell_committed` (cooldowns and
 * mana are projected from timestamps); cast-time spells resolve when their cast ends (see
 * combat.ts's tick), instant ones at once: `spell_resolved` + `spell_impact` / teleport.
 * Walking interrupts a cast.
 */

import type { ClientCommand, ServerEvent } from '../../../shared/protocol/schema.ts';
import type { Entity } from '../../../shared/ecs/types.ts';
import type { AuthorityApi, CommandContext, GameModule } from '../../../shared/game/types.ts';
import { projectMana } from '../../../shared/game/helpers.ts';
import { SPELLS } from '../domain/spells.ts';
import { canCastSpell, validateSpellCommand } from '../spellValidation.ts';

export { canCastSpell };

/**
 * Applies spell effects (damage, healing, teleportation)
 */
export function applySpellImpact(realm: AuthorityApi<any, any>, casterId: number, spellId: string, targetX: number, targetY: number, now: number) {
  const def = SPELLS[spellId];
  if (!def) return;
  const events = realm.events();
  const cast = [...events].reverse().find(
    (event) => event.type === 'spell_committed' && event.entityId === casterId && event.spellId === spellId
  );
  const castStartedAt = cast?.startedAt ?? now;
  if (events.some((event) =>
    event.type === 'spell_resolved' &&
    event.entityId === casterId &&
    event.spellId === spellId &&
    event.startedAt === castStartedAt
  )) return;
  realm.append({
    type: 'spell_resolved',
    entityId: casterId,
    spellId,
    startedAt: castStartedAt,
    targetX,
    targetY,
  });
  const currentState = realm.project(now);
  const caster = currentState.entities.get(casterId);

  if (spellId === 'blink' && caster && caster.position) {
    if (realm.isWalkable(targetX, targetY)) {
      realm.append({
        type: 'path_committed',
        entityId: casterId,
        startX: targetX,
        startY: targetY,
        targetX,
        targetY,
        startedAt: now,
        durationMs: 50, // instant teleport
      });
    }
    return;
  }

  if (spellId === 'restoration' && caster && caster.health) {
    realm.append({
      type: 'spell_impact',
      entityId: casterId,
      spellId,
      targetX,
      targetY,
      value: def.heal, // positive = heal
    });
    return;
  }

  // Damage area spells (Fireball, Frost Nova, Meteor)
  for (const ent of currentState.entities.values()) {
    if (ent.id === casterId || !ent.health || ent.health.current <= 0 || !ent.position) continue;
    const dist = Math.hypot(ent.position.x - targetX, ent.position.y - targetY);
    if (dist <= def.radius) {
      realm.append({
        type: 'spell_impact',
        entityId: ent.id,
        spellId,
        targetX: ent.position.x,
        targetY: ent.position.y,
        value: -def.damage, // negative = damage
      });
      if (ent.health.current <= def.damage) {
        realm.append({
          type: 'entity_died',
          entityId: ent.id,
          spellId,
          targetX: ent.position.x,
          targetY: ent.position.y,
        });
      }
      if (spellId === 'fireball') {
        realm.append({
          type: 'burning_applied',
          entityId: ent.id,
          spellId,
          startedAt: now,
          durationMs: 3000,
          value: 12,
          targetX: ent.position.x,
          targetY: ent.position.y,
        });
      }
    }
  }
}

/** Movement hook (realm leader): walking away interrupts a stationary spell incantation. */
export function interruptCastOnMove(cmd: ClientCommand, ctx: CommandContext<any, any>): void {
  const activeCast = ctx.entity.spellbook?.activeCast;
  if (!activeCast) return;
  const activeDef = SPELLS[activeCast.spellId];
  if (activeDef && activeDef.castDurationMs > 0) {
    ctx.append({
      type: 'spell_interrupted',
      entityId: cmd.entityId,
      spellId: activeDef.id,
      startedAt: activeCast.startedAt,
      reason: 'Caster moved during spell incantation',
    });
  }
}

/** Movement hook (projection): a caster who starts walking stops casting. */
export function cancelCastOnPath(ent: Entity, _evt: ServerEvent): void {
  if (ent.spellbook && ent.spellbook.activeCast) {
    const castDef = SPELLS[ent.spellbook.activeCast.spellId];
    if (castDef && castDef.castDurationMs > 0) {
      ent.spellbook.activeCast = null;
    }
  }
}

export function spells(): GameModule<any, any> {
  return {
    name: 'spells',
    commands: {
      cast_spell: {
        confirmedBy: 'spell_committed',
        emits: ['attack_started', 'spell_committed', 'spell_resolved', 'spell_impact', 'entity_died', 'burning_applied', 'path_committed'],
        // never send or optimistically animate spells that cannot be cast
        precheck(cmd, ctx) {
          const check = validateSpellCommand(ctx.entity, cmd, ctx.pendingCommands, ctx.now);
          return check.canCast ? null : check.reason || 'Cannot cast that spell';
        },
        commit(cmd, ctx) {
          const { entity, now } = ctx;
          const spellId = cmd.spellId || '';
          const def = SPELLS[spellId];
          if (!def) return { success: false, reason: 'Unknown spell ID' };

          if (!entity.spellbook || !entity.mana) {
            return { success: false, reason: 'Entity lacks spellbook or mana' };
          }
          if (entity.health && entity.health.current <= 0) {
            return { success: false, reason: 'Cannot cast while defeated' };
          }

          const check = canCastSpell(spellId, entity.spellbook, entity.mana, now);
          if (!check.canCast) {
            return { success: false, reason: check.reason };
          }

          const targetX = cmd.targetX ?? entity.position?.x ?? 0;
          const targetY = cmd.targetY ?? entity.position?.y ?? 0;

          ctx.append({
            type: 'attack_started',
            entityId: cmd.entityId,
            spellId: def.id,
            targetX,
            targetY,
            startedAt: now,
            durationMs: def.castDurationMs,
          });

          // Instant or cast time
          const event = ctx.append({
            type: 'spell_committed',
            entityId: cmd.entityId,
            spellId: def.id,
            targetX,
            targetY,
            startedAt: now,
            durationMs: def.castDurationMs,
            cooldownMs: def.cooldownMs,
            manaCost: def.manaCost,
          });

          // If instant, process impact immediately (e.g. Frost Nova, Blink)
          if (def.castDurationMs === 0) {
            applySpellImpact(ctx, cmd.entityId, def.id, targetX, targetY, now);
          }

          return { success: true, event };
        },
        predict(cmd, ctx) {
          if (!ctx.isLocalPlayer) return;
          const ent = ctx.entity;
          if (ent.activeGather) ent.activeGather = null;
          if (ctx.emitFx && ent.position && cmd.spellId) {
            ctx.fx({
              type: 'cast_spell',
              entityId: cmd.entityId,
              x: ent.position.x,
              y: ent.position.y,
              targetX: cmd.targetX ?? ent.position.x,
              targetY: cmd.targetY ?? ent.position.y,
              spellId: cmd.spellId,
            });
          }
          ctx.ghost.isCasting = true;
          ctx.ghost.castSpellId = cmd.spellId;
          ctx.ghost.castTargetX = cmd.targetX;
          ctx.ghost.castTargetY = cmd.targetY;
        },
      },
    },
    events: {
      spell_committed: {
        project(evt, ctx) {
          const ent = ctx.entity;
          if (!ent || !ent.spellbook || !ent.mana) return;
          // Deduct mana
          const currentMana = projectMana(ent.mana, evt.startedAt || evt.timestamp);
          ent.mana.current = Math.max(0, currentMana - (evt.manaCost || 0));
          ent.mana.lastRegenTimestamp = evt.startedAt || evt.timestamp;

          // Set cooldown & active cast
          if (evt.spellId) {
            ent.spellbook.lastCastTimestamps[evt.spellId] = evt.startedAt || evt.timestamp;
            ent.spellbook.lastGlobalCastTimestamp = evt.startedAt || evt.timestamp;
            if ((evt.durationMs || 0) > 0) {
              ent.spellbook.activeCast = {
                spellId: evt.spellId,
                targetX: evt.targetX || 0,
                targetY: evt.targetY || 0,
                startedAt: evt.startedAt || evt.timestamp,
                castDurationMs: evt.durationMs || 0,
                cooldownMs: evt.cooldownMs || 0,
              };
            }
          }
        },
        apply(evt, ctx) {
          if (!ctx.isLocalPlayer) return;
          ctx.ghost.isCasting = (evt.durationMs || 0) > 0;
          ctx.ghost.castSpellId = evt.spellId;
          ctx.ghost.castTargetX = evt.targetX;
          ctx.ghost.castTargetY = evt.targetY;
        },
      },
      spell_interrupted: {
        project(_evt, ctx) {
          // Spell was canceled/interrupted before finish
          if (ctx.entity?.spellbook) ctx.entity.spellbook.activeCast = null;
        },
        apply(_evt, ctx) {
          if (ctx.isLocalPlayer) ctx.ghost.isCasting = false;
        },
      },
      spell_impact: {
        project(evt, ctx) {
          const ent = ctx.entity;
          if (ent && ent.spellbook) ent.spellbook.activeCast = null;
          // If it damaged an entity
          if (evt.value && ent && ent.health) {
            if (evt.value < 0) ent.health.current = Math.max(0, ent.health.current + evt.value); // Damage
            else ent.health.current = Math.min(ent.health.max, ent.health.current + evt.value); // Heal
          }
        },
        apply(_evt, ctx) {
          if (ctx.isLocalPlayer) ctx.ghost.isCasting = false;
        },
      },
      // marks a cast as resolved (the authority's de-duplication); changes no state
      spell_resolved: {},
    },
    finalize(ent, now) {
      if (ent.spellbook && ent.spellbook.activeCast) {
        const cast = ent.spellbook.activeCast;
        // Cast animation finished
        if (now >= cast.startedAt + cast.castDurationMs) ent.spellbook.activeCast = null;
      }
    },
  };
}

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Aetheria: health, death and respawn, melee and enemy AI. The realm leader's tick resolves
 * finished casts, burning damage ticks, respawns, goblin chases and auto-attacks — all as
 * committed events, derived from event timestamps (no timers).
 */

import type { ServerEvent } from '../../../shared/protocol/schema.ts';
import type { GameModule, TickContext } from '../../../shared/game/types.ts';
import { applySpellImpact } from './spells.ts';

/**
 * The realm leader's combat step: resolve casts, apply burning, respawn the defeated, move and
 * swing enemies, auto-attack for players, and land the hits.
 */
export function processCombat(realm: TickContext<any, any>): void {
  const now = realm.now;
  let events = realm.events();
  for (const cast of events) {
    if (
      cast.type !== 'spell_committed' ||
      !cast.spellId ||
      cast.startedAt === undefined ||
      (cast.durationMs ?? 0) <= 0 ||
      now < cast.startedAt + (cast.durationMs ?? 0)
    ) continue;
    const alreadyResolved = events.some((event) =>
      event.type === 'spell_resolved' &&
      event.entityId === cast.entityId &&
      event.spellId === cast.spellId &&
      event.startedAt === cast.startedAt
    );
    const wasInterrupted = events.some((event) =>
      event.type === 'spell_interrupted' &&
      event.entityId === cast.entityId &&
      event.spellId === cast.spellId &&
      event.startedAt === cast.startedAt
    );
    if (!alreadyResolved && !wasInterrupted) {
      applySpellImpact(realm, cast.entityId, cast.spellId, cast.targetX ?? 0, cast.targetY ?? 0, now);
    }
  }

  events = realm.events();
  for (const burn of events) {
    if (burn.type !== 'burning_applied' || burn.startedAt === undefined) continue;
    for (let tick = 1; tick <= 3; tick++) {
      const tickAt = burn.startedAt + tick * 1000;
      if (now < tickAt || events.some((event) =>
        event.type === 'damage_tick' &&
        event.entityId === burn.entityId &&
        event.spellId === burn.spellId &&
        event.startedAt === tickAt
      )) continue;

      const target = realm.project(now).entities.get(burn.entityId);
      if (!target?.health || target.health.current <= 0) continue;
      realm.append({
        type: 'damage_tick',
        entityId: burn.entityId,
        spellId: burn.spellId,
        startedAt: tickAt,
        value: burn.value ?? 12,
        targetX: target.position?.x,
        targetY: target.position?.y,
      });
      if (target.health.current <= (burn.value ?? 12)) {
        realm.append({
          type: 'entity_died',
          entityId: burn.entityId,
          spellId: burn.spellId,
          targetX: target.position?.x,
          targetY: target.position?.y,
        });
      }
    }
  }

  events = realm.events();
  const state = realm.project(now);
  const playerEntities = Array.from(state.entities.values()).filter(
    (entity) => entity.appearance && !entity.combat?.isEnemy && (entity.health?.current ?? 0) > 0 && entity.position
  );

  for (const player of state.entities.values()) {
    if (!player.appearance || player.combat?.isEnemy || !player.health || player.health.current > 0) continue;

    let death: ServerEvent | undefined;
    let respawn: ServerEvent | undefined;
    for (let i = events.length - 1; i >= 0; i--) {
      const event = events[i];
      if (event.entityId !== player.id) continue;
      if (!death && event.type === 'entity_died') death = event;
      if (!respawn && event.type === 'entity_respawned') respawn = event;
      if (death && respawn) break;
    }
    if (!death || (respawn && respawn.timestamp >= death.timestamp) || now < death.timestamp + 5000) continue;

    const spawn = realm.initialEntities.find((entity) => entity.id === player.id)?.position;
    const spawnX = spawn?.x ?? death.targetX ?? player.position?.x ?? 0;
    const spawnY = spawn?.y ?? death.targetY ?? player.position?.y ?? 0;
    realm.append({
      type: 'entity_respawned',
      entityId: player.id,
      targetX: spawnX,
      targetY: spawnY,
      value: player.health.max,
    });
  }

  for (const enemy of state.entities.values()) {
    if (!enemy.combat?.isEnemy || !enemy.position || !enemy.health) continue;

    if (enemy.health.current <= 0) {
      let death: ServerEvent | undefined;
      for (let i = events.length - 1; i >= 0; i--) {
        if (events[i].type === 'entity_died' && events[i].entityId === enemy.id) {
          death = events[i];
          break;
        }
      }
      const deadSince = death?.timestamp ?? now;
      const respawnDelayMs = 5000;
      if (now >= deadSince + respawnDelayMs) {
        const spawnX = enemy.combat.spawnX ?? enemy.position.x;
        const spawnY = enemy.combat.spawnY ?? enemy.position.y;
        realm.append({
          type: 'entity_respawned',
          entityId: enemy.id,
          targetX: spawnX,
          targetY: spawnY,
          value: enemy.health.max,
        });
      }
      continue;
    }

    if (enemy.combat.enemyType !== 'goblin' || playerEntities.length === 0) continue;
    const target = playerEntities.reduce((nearest, candidate) => {
      const candidateDistance = Math.hypot(candidate.position!.x - enemy.position!.x, candidate.position!.y - enemy.position!.y);
      const nearestDistance = Math.hypot(nearest.position!.x - enemy.position!.x, nearest.position!.y - enemy.position!.y);
      return candidateDistance < nearestDistance ? candidate : nearest;
    });
    const dx = target.position!.x - enemy.position.x;
    const dy = target.position!.y - enemy.position.y;
    const distance = Math.hypot(dx, dy);

    if (distance > 1.25) {
      if (distance <= 8 && !enemy.position.moving) {
        const moveX = Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) : 0;
        const moveY = moveX === 0 ? Math.sign(dy) : 0;
        const nextX = Math.round(enemy.position.x) + moveX;
        const nextY = Math.round(enemy.position.y) + moveY;
        if (realm.isWalkable(nextX, nextY)) {
          const durationMs = Math.round(
            (Math.hypot(nextX - enemy.position.x, nextY - enemy.position.y) / (enemy.position.speed || 3.5)) * 1000
          );
          realm.append({
            type: 'path_committed',
            entityId: enemy.id,
            startX: enemy.position.x,
            startY: enemy.position.y,
            targetX: nextX,
            targetY: nextY,
            startedAt: now,
            durationMs,
          });
        }
      }
      continue;
    }

    const attackCooldownMs = 1800;
    if (now - enemy.combat.lastAttackTimestamp < attackCooldownMs || enemy.position.moving) continue;

    realm.append({
      type: 'attack_started',
      entityId: enemy.id,
      targetEntityId: target.id,
      targetX: target.position!.x,
      targetY: target.position!.y,
      startedAt: now,
      durationMs: 650,
    });
  }

  for (const player of playerEntities) {
    if (!player.position) continue;
    const target = Array.from(state.entities.values())
      .filter((entity) => entity.combat?.isEnemy && entity.position && (entity.health?.current ?? 0) > 0)
      .map((entity) => ({
        entity,
        distance: Math.hypot(entity.position!.x - player.position!.x, entity.position!.y - player.position!.y),
      }))
      .filter(({ distance }) => distance <= 1.25)
      .sort((a, b) => a.distance - b.distance)[0]?.entity;
    if (!target) continue;

    let lastAttackTimestamp = 0;
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i].type === 'attack_started' && events[i].entityId === player.id) {
        lastAttackTimestamp = events[i].startedAt ?? events[i].timestamp;
        break;
      }
    }
    if (now - lastAttackTimestamp < 1800) continue;

    realm.append({
      type: 'attack_started',
      entityId: player.id,
      targetEntityId: target.id,
      targetX: target.position!.x,
      targetY: target.position!.y,
      startedAt: now,
      durationMs: 650,
    });
  }

  for (const attack of events) {
    if (
      attack.type !== 'attack_started' ||
      !attack.targetEntityId ||
      attack.durationMs === undefined ||
      attack.startedAt === undefined ||
      now < attack.startedAt + attack.durationMs ||
      events.some((event) =>
        event.type === 'attack_hit' &&
        event.entityId === attack.entityId &&
        event.targetEntityId === attack.targetEntityId &&
        event.startedAt === attack.startedAt
      )
    ) continue;

    const attacker = state.entities.get(attack.entityId);
    const target = state.entities.get(attack.targetEntityId);
    if (!attacker?.position || !target?.position || (attacker.health?.current ?? 0) <= 0 || (target.health?.current ?? 0) <= 0) continue;
    if (Math.hypot(attacker.position.x - target.position.x, attacker.position.y - target.position.y) > 1.75) continue;

    realm.append({
      type: 'attack_hit',
      entityId: attack.entityId,
      targetEntityId: attack.targetEntityId,
      startedAt: attack.startedAt,
      value: 12,
    });
    if ((target.health?.current ?? 0) <= 12) {
      realm.append({
        type: 'entity_died',
        entityId: target.id,
        targetX: target.position.x,
        targetY: target.position.y,
      });
    }
  }
}

export function combat(): GameModule<any, any> {
  return {
    name: 'combat',
    tick: processCombat,
    events: {
      entity_died: {
        project(_evt, ctx) {
          const ent = ctx.entity;
          if (ent?.health) ent.health.current = 0;
          if (ent?.position) {
            ent.position.moving = false;
            ent.position.targetX = ent.position.x;
            ent.position.targetY = ent.position.y;
          }
        },
        apply(_evt, ctx) {
          const entity = ctx.entity;
          if (!entity?.position) return;
          entity.position.moving = false;
          entity.position.targetX = entity.position.x;
          entity.position.targetY = entity.position.y;
        },
      },
      attack_started: {
        project(evt, ctx) {
          if (ctx.entity?.combat) ctx.entity.combat.lastAttackTimestamp = evt.startedAt ?? evt.timestamp;
        },
      },
      attack_hit: {
        project(evt, ctx) {
          const target = evt.targetEntityId === undefined ? undefined : ctx.entities.get(evt.targetEntityId);
          if (target?.health && evt.value !== undefined) {
            target.health.current = Math.max(0, target.health.current - evt.value);
          }
        },
      },
      // the burn's damage arrives as damage_tick events
      burning_applied: {},
      damage_tick: {
        project(evt, ctx) {
          const ent = ctx.entity;
          if (ent?.health && evt.value !== undefined && (evt.startedAt ?? evt.timestamp) <= ctx.now) {
            ent.health.current = Math.max(0, ent.health.current - evt.value);
          }
        },
      },
      entity_respawned: {
        project(evt, ctx) {
          const ent = ctx.entity;
          if (ent?.health) {
            ent.health.current = Math.min(ent.health.max, Math.max(1, evt.value ?? ent.health.max));
          }
          if (ent?.position && evt.targetX !== undefined && evt.targetY !== undefined) {
            ent.position.x = evt.targetX;
            ent.position.y = evt.targetY;
            ent.position.targetX = evt.targetX;
            ent.position.targetY = evt.targetY;
            ent.position.moving = false;
          }
        },
        apply(evt, ctx) {
          const entity = ctx.entity;
          if (!entity?.position || evt.targetX === undefined || evt.targetY === undefined) return;
          entity.position.x = evt.targetX;
          entity.position.y = evt.targetY;
          entity.position.targetX = evt.targetX;
          entity.position.targetY = evt.targetY;
          entity.position.moving = false;
        },
      },
    },
  };
}

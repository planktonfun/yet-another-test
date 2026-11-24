/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Built-in module: walking. `move` → `path_committed` (start, target, startedAt, durationMs);
 * every client interpolates the path, so everyone sees everyone walk the same way.
 */

import type { Entity } from '../ecs/types.ts';
import type { ClientCommand, ServerEvent } from '../protocol/schema.ts';
import type { CommandContext, GameModule, RealmMap } from '../game/types.ts';
import { directionToward } from '../game/helpers.ts';

export interface MovementOptions {
  /** Realm leader: after a move is validated, before its path is committed (e.g. interrupt a cast). */
  beforeCommit?(cmd: ClientCommand, ctx: CommandContext<any, any>): void;
  /** Projection: when a living entity starts a path (e.g. cancel a channelled action). */
  onPathStart?(entity: Entity, evt: ServerEvent): void;
}

const DEFAULT_SPEED = 3.5; // tiles per second, for entities without a speed

export function movement(options: MovementOptions = {}): GameModule<any, RealmMap> {
  return {
    name: 'movement',
    commands: {
      move: {
        confirmedBy: 'path_committed',
        emits: ['path_committed'],
        commit(cmd, ctx) {
          const { entity, now } = ctx;
          if (!entity.position) return { success: false, reason: 'Entity cannot move' };
          if (entity.health && entity.health.current <= 0) {
            return { success: false, reason: 'Cannot move while defeated' };
          }
          const targetX = cmd.targetX ?? entity.position.x;
          const targetY = cmd.targetY ?? entity.position.y;
          if (!ctx.isWalkable(targetX, targetY)) {
            return { success: false, reason: 'Target tile is unwalkable terrain' };
          }
          const startX = entity.position.x;
          const startY = entity.position.y;
          const dist = Math.hypot(targetX - startX, targetY - startY);
          const durationMs = Math.round((dist / (entity.position.speed || DEFAULT_SPEED)) * 1000);
          options.beforeCommit?.(cmd, ctx);
          const event = ctx.append({
            type: 'path_committed',
            entityId: cmd.entityId,
            startX,
            startY,
            targetX,
            targetY,
            startedAt: now,
            durationMs,
          });
          return { success: true, event };
        },
        predict(cmd, ctx) {
          const ent = ctx.entity;
          if (!ent.position) return;
          if (ent.activeGather) ent.activeGather = null;
          const tx = cmd.targetX ?? ent.position.x;
          const ty = cmd.targetY ?? ent.position.y;
          ent.position.targetX = tx;
          ent.position.targetY = ty;
          ent.position.moving = true;
          const moveDir = directionToward(ent.position.x, ent.position.y, tx, ty, ent.position.dir);
          if (ctx.emitFx) {
            ctx.fx({ type: 'move', entityId: cmd.entityId, x: ent.position.x, y: ent.position.y, targetX: tx, targetY: ty, dir: moveDir });
          }
          // The GHOST is immediately placed at the FINAL COMMITTED STATE!
          if (ctx.isLocalPlayer) {
            ctx.ghost.finalStateX = tx;
            ctx.ghost.finalStateY = ty;
            ctx.ghost.moving = true;
            ctx.ghost.dir = moveDir;
          }
        },
      },
    },
    events: {
      path_committed: {
        project(evt, ctx) {
          const ent = ctx.entity;
          if (!ent || !ent.position) return;
          if (ent.health && ent.health.current <= 0) return; // the dead don't walk
          options.onPathStart?.(ent, evt);
          // moving interrupts gathering
          if (ent.activeGather) ent.activeGather = null;

          const elapsed = Math.max(0, ctx.now - (evt.startedAt || evt.timestamp));
          const duration = evt.durationMs || 500;
          const progress = Math.min(1, elapsed / duration);
          const startX = evt.startX ?? ent.position.x;
          const startY = evt.startY ?? ent.position.y;
          const targetX = evt.targetX ?? ent.position.targetX;
          const targetY = evt.targetY ?? ent.position.targetY;

          ent.position.x = startX + (targetX - startX) * progress;
          ent.position.y = startY + (targetY - startY) * progress;
          ent.position.targetX = targetX;
          ent.position.targetY = targetY;
          ent.position.moving = progress < 1;
          ent.position.dir = directionToward(startX, startY, targetX, targetY, ent.position.dir);
        },
        apply(evt, ctx) {
          const entity = ctx.entity;
          if (entity?.position && evt.targetX !== undefined && evt.targetY !== undefined) {
            if ((evt.durationMs ?? 500) <= 50) {
              // a teleport (e.g. blink): no interpolation
              entity.position.x = evt.targetX;
              entity.position.y = evt.targetY;
              entity.position.targetX = evt.targetX;
              entity.position.targetY = evt.targetY;
              entity.position.moving = false;
            } else if (!ctx.isLocalPlayer) {
              // Remote entity: update target and let updateEntityMovement smoothly integrate
              if (evt.startX !== undefined && evt.startY !== undefined) {
                const drift = Math.hypot(entity.position.x - evt.startX, entity.position.y - evt.startY);
                if (drift > 1.2 || !entity.position.moving) {
                  entity.position.x = evt.startX;
                  entity.position.y = evt.startY;
                }
              }
              entity.position.targetX = evt.targetX;
              entity.position.targetY = evt.targetY;
              entity.position.moving = true;
            } else {
              // Local entity: already predicted; ensure target is aligned
              entity.position.targetX = evt.targetX;
              entity.position.targetY = evt.targetY;
              entity.position.moving = true;
            }
          }
          if (ctx.isLocalPlayer && evt.targetX !== undefined && evt.targetY !== undefined) {
            ctx.ghost.finalStateX = evt.targetX;
            ctx.ghost.finalStateY = evt.targetY;
            ctx.ghost.moving = true;
          }
        },
      },
    },
  };
}

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Built-in module: gathering at resource nodes (trees, rocks, ore…). `gather` → a timed
 * `gather_committed` event: every client shows the gatherer working the node while it lasts
 * (activeGather), then the yield lands in their inventory and the node regrows after its
 * respawn time.
 */

import type { ServerEvent } from '../protocol/schema.ts';
import type { GameModule, RealmMap } from '../game/types.ts';
import { faceToward } from '../game/helpers.ts';

export interface GatheringOptions {
  /** How close (tiles) to the node a player must stand. */
  range?: number;
  /** How long one gathering takes (ms). */
  durationMs?: number;
  /** The node type shown for a committed gather (`activeGather.nodeType`). Default: the node id up to its first "_". */
  nodeTypeOf?(evt: ServerEvent): string;
}

export const DEFAULT_GATHER_RANGE = 1.5;
export const DEFAULT_GATHER_MS = 1200;

export function gathering(options: GatheringOptions = {}): GameModule<any, RealmMap> {
  const range = options.range ?? DEFAULT_GATHER_RANGE;
  const gatherMs = options.durationMs ?? DEFAULT_GATHER_MS;
  const nodeTypeOf = options.nodeTypeOf ?? ((evt: ServerEvent) => (evt.nodeId || 'node').split('_')[0]);

  return {
    name: 'gathering',
    commands: {
      gather: {
        confirmedBy: 'gather_committed',
        emits: ['gather_committed'],
        commit(cmd, ctx) {
          const { entity, now } = ctx;
          if (entity.health && entity.health.current <= 0) {
            return { success: false, reason: 'Cannot gather while defeated' };
          }
          const nodeId = cmd.nodeId || '';
          const node = ctx.map.resourceNodes.find((n) => n.id === nodeId);
          if (!node) return { success: false, reason: 'Resource node does not exist' };

          const nodeState = ctx.state.resourceNodes.get(nodeId);
          if (nodeState && now < nodeState.nextRespawnTimestamp) {
            const waitSec = Math.ceil((nodeState.nextRespawnTimestamp - now) / 1000);
            return { success: false, reason: `Resource is depleted. Respawns in ${waitSec}s` };
          }

          if (!entity.position) return { success: false, reason: 'Entity cannot gather without a position' };
          if (entity.position.moving) {
            return { success: false, reason: 'Cannot gather while moving' };
          }

          // Resource gathering requires close proximity.
          const dist = Math.hypot(node.x - entity.position.x, node.y - entity.position.y);
          if (dist > range) {
            return { success: false, reason: 'Too far away from resource node (must be adjacent)' };
          }

          // Check if entity is already harvesting
          if (entity.activeGather) {
            return { success: false, reason: 'Already gathering resource' };
          }

          const event = ctx.append({
            type: 'gather_committed',
            entityId: cmd.entityId,
            nodeId: node.id,
            targetX: node.x,
            targetY: node.y,
            itemId: node.yieldItemId,
            quantity: node.yieldQuantity,
            startedAt: now,
            durationMs: gatherMs,
            cooldownMs: node.respawnTimeMs,
          });
          return { success: true, event };
        },
        predict(cmd, ctx) {
          const ent = ctx.entity;
          const node = ctx.map.resourceNodes.find((n) => n.id === cmd.nodeId);
          if (!node || !ent.position) return;
          // Strict adjacency range and moving validation: never predict if out of range or walking
          const dist = Math.hypot(node.x - ent.position.x, node.y - ent.position.y);
          if (dist > range || ent.position.moving) return;

          faceToward(ent, node.x, node.y);
          ent.position.moving = false;
          ent.activeGather = {
            nodeId: node.id,
            nodeType: node.type,
            targetX: node.x,
            targetY: node.y,
            startedAt: Date.now(),
            durationMs: gatherMs,
            yieldItemId: node.yieldItemId,
            yieldQuantity: node.yieldQuantity,
          };
          if (ctx.emitFx) {
            ctx.fx({ type: 'gather', entityId: cmd.entityId, x: ent.position.x, y: ent.position.y, targetX: node.x, targetY: node.y });
          }
          if (ctx.isLocalPlayer) {
            ctx.ghost.finalStateX = node.x;
            ctx.ghost.finalStateY = node.y;
          }
        },
      },
    },
    events: {
      gather_committed: {
        project(evt, ctx) {
          const ent = ctx.entity;
          const gatherDuration = evt.durationMs || gatherMs;
          const startedAt = evt.startedAt || evt.timestamp;
          const finishTimestamp = startedAt + gatherDuration;
          const respawnCooldown = evt.cooldownMs || 6000;
          if (evt.nodeId) {
            ctx.resourceNodes.set(evt.nodeId, {
              lastHarvestTimestamp: startedAt,
              nextRespawnTimestamp: finishTimestamp + respawnCooldown,
            });
          }

          // Turn character to face the node
          if (ent && ent.position && evt.targetX !== undefined && evt.targetY !== undefined) {
            faceToward(ent, evt.targetX, evt.targetY);
            ent.position.moving = false;
          }

          if (ctx.now < finishTimestamp) {
            // Action is currently animating (Animate Later)!
            if (ent) {
              ent.activeGather = {
                nodeId: evt.nodeId || '',
                nodeType: nodeTypeOf(evt),
                targetX: evt.targetX ?? 0,
                targetY: evt.targetY ?? 0,
                startedAt,
                durationMs: gatherDuration,
                yieldItemId: evt.itemId || '',
                yieldQuantity: evt.quantity || 1,
              };
            }
          } else {
            // Action has completed: node is depleted and inventory receives yield
            if (ent && ent.inventory && evt.itemId && evt.quantity) {
              const existing = ent.inventory.slots.find((s) => s.itemId === evt.itemId);
              if (existing) existing.quantity += evt.quantity;
              else ent.inventory.slots.push({ itemId: evt.itemId, quantity: evt.quantity });
            }
            if (ent) ent.activeGather = null;
          }
        },
        apply(evt, ctx) {
          const entity = ctx.entity;
          if (entity?.position && evt.nodeId) {
            const node = ctx.map.resourceNodes.find((resource) => resource.id === evt.nodeId);
            if (node) {
              faceToward(entity, node.x, node.y);
              entity.position.moving = false;
              entity.activeGather = {
                nodeId: node.id,
                nodeType: node.type,
                targetX: node.x,
                targetY: node.y,
                startedAt: evt.startedAt || evt.timestamp,
                durationMs: evt.durationMs || gatherMs,
                yieldItemId: evt.itemId || node.yieldItemId,
                yieldQuantity: evt.quantity || node.yieldQuantity,
              };
            }
          }
          if (ctx.isLocalPlayer && evt.targetX !== undefined && evt.targetY !== undefined) {
            ctx.ghost.finalStateX = evt.targetX;
            ctx.ghost.finalStateY = evt.targetY;
          }
        },
      },
    },
    finalize(ent, now) {
      if (ent.activeGather && now >= ent.activeGather.startedAt + ent.activeGather.durationMs) {
        ent.activeGather = null;
      }
    },
  };
}


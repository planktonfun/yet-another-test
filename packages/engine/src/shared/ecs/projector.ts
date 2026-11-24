/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The pure projector: folds the realm's initial entities and its committed events, up to a
 * moment, into state. Every client runs the same fold over the same events, so every client
 * sees the same realm. What each event does is the game's event rules (GameDefinition modules);
 * this file only runs them in order.
 */

import { type Entity } from './types.ts';
import { type ServerEvent } from '../protocol/schema.ts';
import type { Game, ProjectedState, ProjectionContext, RealmMap, ResourceNodeState } from '../game/types.ts';
import { clone } from '../game/helpers.ts';

export type { ProjectedState } from '../game/types.ts';
export { projectMana, projectRemainingCooldown, projectCraftingProgress } from '../game/helpers.ts';

/**
 * Pure State Projector: folds an initial state and a stream of events up to timestamp `now`.
 * Events after `now` are ignored; continuous values (energy, timed actions) are projected to `now`.
 */
export function projectState<W, M extends RealmMap>(
  game: Game<W, M>,
  initialEntities: Entity[],
  events: ServerEvent[],
  now: number,
): ProjectedState<W> {
  const entities = new Map<number, Entity>();
  for (const ent of initialEntities) entities.set(ent.id, clone(ent));

  const resourceNodes = new Map<string, ResourceNodeState>();
  const world = (game.world ? game.world.init() : undefined) as W;
  let lastEventId = 0;
  const ctx: ProjectionContext<W> = { now, entity: undefined, entities, resourceNodes, world };

  for (const evt of events) {
    if (evt.timestamp > now) break; // Event is in the future
    lastEventId = Math.max(lastEventId, evt.eventId);
    ctx.entity = entities.get(evt.entityId);
    game.events[evt.type]?.project?.(evt, ctx);
  }

  // Final pass for continuous projections at timestamp `now`
  for (const ent of entities.values()) {
    for (const finalize of game.finalizers) finalize(ent, now);
  }

  return { entities, resourceNodes, world, lastEventId };
}

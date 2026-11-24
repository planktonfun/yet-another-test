/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Always on: the continuous projections of the standard components.
 */

import type { GameModule, RealmMap } from '../game/types.ts';
import { projectMana } from '../game/helpers.ts';

export function core(): GameModule<any, RealmMap> {
  return {
    name: 'core',
    finalize(ent, now) {
      // energy (the mana component) regenerates from timestamps alone
      if (ent.mana) {
        ent.mana.current = projectMana(ent.mana, now);
        ent.mana.lastRegenTimestamp = now;
      }
      // timed actions end by themselves
      if (ent.activeAction && now >= ent.activeAction.startedAt + ent.activeAction.durationMs) {
        ent.activeAction = null;
      }
    },
  };
}

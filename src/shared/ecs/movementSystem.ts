/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { type Entity, type Direction } from './types.ts';

/**
 * Updates entity position smoothly along its path toward targetX, targetY.
 * Pure, deterministic, zero-teleportation movement with walk direction and moving state.
 */
export function updateEntityMovement(ent: Entity, dt: number): void {
  if (!ent.position) return;
  const pos = ent.position;
  const dx = pos.targetX - pos.x;
  const dy = pos.targetY - pos.y;
  const dist = Math.hypot(dx, dy);

  if (dist > 0.02) {
    pos.moving = true;
    const speed = pos.speed || 3.5;
    const step = speed * dt;

    if (step >= dist) {
      pos.x = pos.targetX;
      pos.y = pos.targetY;
      pos.moving = false;
    } else {
      pos.x += (dx / dist) * step;
      pos.y += (dy / dist) * step;
    }

    // Direction facing
    let dir: Direction = pos.dir;
    if (Math.abs(dx) > Math.abs(dy)) {
      dir = dx > 0 ? 'right' : 'left';
    } else if (Math.abs(dy) > 0.01) {
      dir = dy > 0 ? 'down' : 'up';
    }
    pos.dir = dir;
  } else {
    pos.x = pos.targetX;
    pos.y = pos.targetY;
    pos.moving = false;
  }
}

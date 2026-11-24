/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findResourceApproachPosition,
  generateInitialMap,
  isTileWalkable,
  RESOURCE_GATHER_RANGE,
} from './map.ts';

test('resource approach positions are walkable and within gathering range', () => {
  const map = generateInitialMap();

  for (const node of map.resourceNodes) {
    const approach = findResourceApproachPosition(node, 15, 12, map.tiles);

    assert.ok(approach, `${node.name} should have an approachable gathering position`);
    assert.ok(isTileWalkable(approach.x, approach.y, map.tiles));
    assert.ok(Math.hypot(node.x - approach.x, node.y - approach.y) <= RESOURCE_GATHER_RANGE);
  }
});

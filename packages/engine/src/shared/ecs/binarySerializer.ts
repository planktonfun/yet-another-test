/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { COMPONENT_MASK, type Direction, type Entity } from './types.ts';

const MAGIC = 0xae; // Game magic byte (kept stable for wire compatibility)
const VERSION = 1;

const DIR_MAP: Record<Direction, number> = {
  down: 0,
  left: 1,
  right: 2,
  up: 3,
};

const INV_DIR_MAP: Direction[] = ['down', 'left', 'right', 'up'];

/**
 * Dense binary serializer for Entity Component System.
 * Encodes entities into compact binary byte buffers with fixed component layouts
 * and bitmask flags for rapid network sync and snapshotting.
 */
export function serializeEntitiesToBinary(entities: Entity[]): Uint8Array {
  // Pre-calculate approximate size
  let estimatedSize = 8; // magic(1) + version(1) + count(2) + timestamp(4)
  for (const ent of entities) {
    estimatedSize += 4; // id(2) + mask(2)
    if (ent.position) estimatedSize += 14; // x(2) + y(2) + tx(2) + ty(2) + speed(2) + dir/mov(2) + pad(2)
    if (ent.health) estimatedSize += 4; // cur(2) + max(2)
    if (ent.mana) estimatedSize += 12; // cur(2) + max(2) + regen(4) + lastRegen(4)
    if (ent.appearance) estimatedSize += 6 + 16; // name length + chars + colors
    if (ent.inventory) estimatedSize += 2 + (ent.inventory.slots.length * 8);
    if (ent.combat) estimatedSize += 8;
  }

  const buffer = new ArrayBuffer(Math.max(estimatedSize * 2, 256));
  const view = new DataView(buffer);
  let offset = 0;

  // Header
  view.setUint8(offset++, MAGIC);
  view.setUint8(offset++, VERSION);
  view.setUint16(offset, entities.length, true);
  offset += 2;
  view.setUint32(offset, Date.now() & 0xffffffff, true);
  offset += 4;

  for (const ent of entities) {
    view.setUint16(offset, ent.id, true);
    offset += 2;
    view.setUint16(offset, ent.mask, true);
    offset += 2;

    // Position Component
    if (ent.mask & COMPONENT_MASK.POSITION && ent.position) {
      // 100x fixed-point for sub-pixel positions
      view.setInt16(offset, Math.round(ent.position.x * 100), true);
      offset += 2;
      view.setInt16(offset, Math.round(ent.position.y * 100), true);
      offset += 2;
      view.setInt16(offset, Math.round(ent.position.targetX * 100), true);
      offset += 2;
      view.setInt16(offset, Math.round(ent.position.targetY * 100), true);
      offset += 2;
      view.setUint16(offset, Math.round(ent.position.speed * 100), true);
      offset += 2;
      const flags = (DIR_MAP[ent.position.dir] & 0x03) | (ent.position.moving ? 0x04 : 0);
      view.setUint8(offset++, flags);
      view.setUint8(offset++, 0); // reserved pad
    }

    // Health Component
    if (ent.mask & COMPONENT_MASK.HEALTH && ent.health) {
      view.setUint16(offset, Math.max(0, Math.round(ent.health.current)), true);
      offset += 2;
      view.setUint16(offset, Math.max(1, Math.round(ent.health.max)), true);
      offset += 2;
    }

    // Mana Component
    if (ent.mask & COMPONENT_MASK.MANA && ent.mana) {
      view.setUint16(offset, Math.max(0, Math.round(ent.mana.current)), true);
      offset += 2;
      view.setUint16(offset, Math.max(1, Math.round(ent.mana.max)), true);
      offset += 2;
      view.setFloat32(offset, ent.mana.regenRatePerSec, true);
      offset += 4;
      view.setUint32(offset, ent.mana.lastRegenTimestamp & 0xffffffff, true);
      offset += 4;
    }

    // Appearance Component
    if (ent.mask & COMPONENT_MASK.APPEARANCE && ent.appearance) {
      view.setUint8(offset++, ent.appearance.skinTone & 0x07);
      view.setUint8(offset++, ent.appearance.hairStyle & 0x07);
      view.setUint8(offset++, ent.appearance.hairColor & 0x07);
      view.setUint8(offset++, ent.appearance.outfitColor & 0x07);

      const classByte = ent.appearance.classType === 'mage' ? 0 :
                        ent.appearance.classType === 'knight' ? 1 :
                        ent.appearance.classType === 'ranger' ? 2 : 3;
      view.setUint8(offset++, classByte);

      const nameBytes = new TextEncoder().encode(ent.appearance.name || 'Hero');
      const nameLen = Math.min(nameBytes.length, 16);
      view.setUint8(offset++, nameLen);
      for (let i = 0; i < nameLen; i++) {
        view.setUint8(offset++, nameBytes[i]);
      }
    }

    // Inventory Component
    if (ent.mask & COMPONENT_MASK.INVENTORY && ent.inventory) {
      const slotCount = Math.min(ent.inventory.slots.length, 16);
      view.setUint8(offset++, slotCount);
      view.setUint8(offset++, ent.inventory.maxSlots || 16);
      for (let i = 0; i < slotCount; i++) {
        const slot = ent.inventory.slots[i];
        const itemBytes = new TextEncoder().encode(slot.itemId.slice(0, 6));
        view.setUint8(offset++, itemBytes.length);
        for (let j = 0; j < 6; j++) {
          view.setUint8(offset++, j < itemBytes.length ? itemBytes[j] : 0);
        }
        view.setUint16(offset, slot.quantity, true);
        offset += 2;
      }
    }

    // Combat Component
    if (ent.mask & COMPONENT_MASK.COMBAT && ent.combat) {
      const typeByte = ent.combat.enemyType === 'goblin' ? 1 :
                       ent.combat.enemyType === 'dummy' ? 2 :
                       ent.combat.enemyType === 'golem' ? 3 : 0;
      view.setUint8(offset++, ent.combat.isEnemy ? 1 : 0);
      view.setUint8(offset++, typeByte);
      view.setUint16(offset, ent.combat.aggroTargetId || 0, true);
      offset += 2;
      view.setUint32(offset, ent.combat.lastAttackTimestamp & 0xffffffff, true);
      offset += 4;
    }
  }

  return new Uint8Array(buffer, 0, offset);
}

/**
 * Deserializes dense binary buffer back into ECS entities.
 */
export function deserializeEntitiesFromBinary(bytes: Uint8Array): Entity[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;

  if (bytes.byteLength < 8) return [];
  const magic = view.getUint8(offset++);
  if (magic !== MAGIC) {
    throw new Error(`Invalid binary header magic: 0x${magic.toString(16)}`);
  }
  const version = view.getUint8(offset++);
  if (version !== VERSION) {
    throw new Error(`Unsupported binary schema version: ${version}`);
  }

  const count = view.getUint16(offset, true);
  offset += 2;
  const _timestamp = view.getUint32(offset, true);
  offset += 4;

  const entities: Entity[] = [];

  for (let i = 0; i < count; i++) {
    if (offset + 4 > bytes.byteLength) break;
    const id = view.getUint16(offset, true);
    offset += 2;
    const mask = view.getUint16(offset, true);
    offset += 2;

    const ent: Entity = { id, mask };

    // Position
    if (mask & COMPONENT_MASK.POSITION) {
      const x = view.getInt16(offset, true) / 100;
      offset += 2;
      const y = view.getInt16(offset, true) / 100;
      offset += 2;
      const targetX = view.getInt16(offset, true) / 100;
      offset += 2;
      const targetY = view.getInt16(offset, true) / 100;
      offset += 2;
      const speed = view.getUint16(offset, true) / 100;
      offset += 2;
      const flags = view.getUint8(offset++);
      offset++; // skip pad
      const dir = INV_DIR_MAP[flags & 0x03] || 'down';
      const moving = (flags & 0x04) !== 0;

      ent.position = { x, y, targetX, targetY, speed, dir, moving };
    }

    // Health
    if (mask & COMPONENT_MASK.HEALTH) {
      const current = view.getUint16(offset, true);
      offset += 2;
      const max = view.getUint16(offset, true);
      offset += 2;
      ent.health = { current, max };
    }

    // Mana
    if (mask & COMPONENT_MASK.MANA) {
      const current = view.getUint16(offset, true);
      offset += 2;
      const max = view.getUint16(offset, true);
      offset += 2;
      const regenRatePerSec = view.getFloat32(offset, true);
      offset += 4;
      const lastRegenTimestamp = view.getUint32(offset, true);
      offset += 4;
      ent.mana = { current, max, regenRatePerSec, lastRegenTimestamp };
    }

    // Appearance
    if (mask & COMPONENT_MASK.APPEARANCE) {
      const skinTone = view.getUint8(offset++);
      const hairStyle = view.getUint8(offset++);
      const hairColor = view.getUint8(offset++);
      const outfitColor = view.getUint8(offset++);
      const classByte = view.getUint8(offset++);
      const classType = classByte === 0 ? 'mage' :
                        classByte === 1 ? 'knight' :
                        classByte === 2 ? 'ranger' : 'artisan';

      const nameLen = view.getUint8(offset++);
      const nameBytes = new Uint8Array(bytes.buffer, bytes.byteOffset + offset, nameLen);
      offset += nameLen;
      const name = new TextDecoder().decode(nameBytes);

      ent.appearance = { name, classType, skinTone, hairStyle, hairColor, outfitColor };
    }

    // Inventory
    if (mask & COMPONENT_MASK.INVENTORY) {
      const slotCount = view.getUint8(offset++);
      const maxSlots = view.getUint8(offset++);
      const slots = [];
      for (let s = 0; s < slotCount; s++) {
        const itemLen = view.getUint8(offset++);
        const itemBytes = new Uint8Array(bytes.buffer, bytes.byteOffset + offset, Math.min(itemLen, 6));
        offset += 6; // fixed 6-byte stride
        const itemId = new TextDecoder().decode(itemBytes).trim();
        const quantity = view.getUint16(offset, true);
        offset += 2;
        if (itemId) {
          slots.push({ itemId, quantity });
        }
      }
      ent.inventory = { slots, maxSlots };
    }

    // Combat
    if (mask & COMPONENT_MASK.COMBAT) {
      const isEnemy = view.getUint8(offset++) === 1;
      const typeByte = view.getUint8(offset++);
      const enemyType = typeByte === 1 ? 'goblin' :
                        typeByte === 2 ? 'dummy' :
                        typeByte === 3 ? 'golem' : undefined;
      const aggroTargetId = view.getUint16(offset, true);
      offset += 2;
      const lastAttackTimestamp = view.getUint32(offset, true);
      offset += 4;
      ent.combat = { isEnemy, enemyType, aggroTargetId, lastAttackTimestamp };
    }

    entities.push(ent);
  }

  return entities;
}

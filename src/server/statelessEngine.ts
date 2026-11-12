/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { COMPONENT_MASK, type Entity } from '../shared/ecs/types.ts';
import { EventStore } from './eventStore.ts';
import { type ClientCommand, type ServerEvent } from '../shared/protocol/schema.ts';
import { SPELLS } from '../shared/domain/spells.ts';
import { RECIPES } from '../shared/domain/recipes.ts';
import { generateInitialMap, isTileWalkable, RESOURCE_GATHER_RANGE, type ResourceNode } from '../shared/domain/map.ts';
import { canCastSpell, projectState } from '../shared/ecs/projector.ts';
import { serializeEntitiesToBinary } from '../shared/ecs/binarySerializer.ts';

export class StatelessServerEngine {
  public eventStore: EventStore;
  public initialEntities: Entity[];
  public mapData: ReturnType<typeof generateInitialMap>;
  private readonly playerTemplate: Entity;
  private readonly playerIds = new Set<number>([1]);

  constructor() {
    this.eventStore = new EventStore();
    this.mapData = generateInitialMap();
    this.initialEntities = this.createInitialEntities();
    this.playerTemplate = JSON.parse(JSON.stringify(this.initialEntities[0]));
  }

  public setLocalPlayer(entityId: number, name: string, classType: 'mage' | 'knight' | 'ranger' | 'artisan') {
    const player = this.initialEntities.find((entity) => entity.id === 1);
    if (!player) throw new Error('Initial local player entity is missing');
    player.id = entityId;
    if (player.position) {
      const offset = entityId - 1000;
      player.position.x = 15 + (offset % 5) * 0.25;
      player.position.y = 12 + (Math.floor(offset / 5) % 5) * 0.25;
      player.position.targetX = player.position.x;
      player.position.targetY = player.position.y;
    }
    if (player.appearance) {
      player.appearance.name = name;
      player.appearance.classType = classType;
    }
    this.playerIds.delete(1);
    this.playerIds.add(entityId);
  }

  public registerPlayer(entityId: number, name: string, classType: 'mage' | 'knight' | 'ranger' | 'artisan'): Entity {
    let player = this.initialEntities.find((entity) => entity.id === entityId);
    if (!player) {
      player = JSON.parse(JSON.stringify(this.playerTemplate)) as Entity;
      player.id = entityId;
      if (player.position) {
        const offset = entityId - 1000;
        player.position.x = 15 + (offset % 5) * 0.25;
        player.position.y = 12 + (Math.floor(offset / 5) % 5) * 0.25;
        player.position.targetX = player.position.x;
        player.position.targetY = player.position.y;
      }
      this.initialEntities.push(player);
    }
    if (player.appearance) {
      player.appearance.name = name;
      player.appearance.classType = classType;
    }
    this.playerIds.add(entityId);
    return player;
  }

  public unregisterPlayer(entityId: number): void {
    if (entityId === this.initialEntities[0]?.id) return;
    this.playerIds.delete(entityId);
    this.initialEntities = this.initialEntities.filter((entity) => entity.id !== entityId);
  }

  public registerEntity(entity: Entity): void {
    const index = this.initialEntities.findIndex((existing) => existing.id === entity.id);
    const copy = JSON.parse(JSON.stringify(entity)) as Entity;
    if (index === -1) this.initialEntities.push(copy);
    else this.initialEntities[index] = copy;
    if (entity.id >= 1000) this.playerIds.add(entity.id);
  }

  private createInitialEntities(): Entity[] {
    const player: Entity = {
      id: 1,
      mask:
        COMPONENT_MASK.POSITION |
        COMPONENT_MASK.HEALTH |
        COMPONENT_MASK.MANA |
        COMPONENT_MASK.SPELLBOOK |
        COMPONENT_MASK.INVENTORY |
        COMPONENT_MASK.CRAFTING |
        COMPONENT_MASK.APPEARANCE,
      position: {
        x: 15,
        y: 12,
        targetX: 15,
        targetY: 12,
        speed: 4.2,
        moving: false,
        dir: 'down',
      },
      health: {
        current: 100,
        max: 100,
      },
      mana: {
        current: 100,
        max: 100,
        regenRatePerSec: 6.0,
        lastRegenTimestamp: Date.now(),
      },
      spellbook: {
        knownSpells: ['fireball', 'frostnova', 'blink', 'restoration', 'meteor'],
        lastCastTimestamps: {},
        activeCast: null,
      },
      inventory: {
        maxSlots: 16,
        slots: [
          { itemId: 'iron_ore', quantity: 6 },
          { itemId: 'oak_wood', quantity: 4 },
          { itemId: 'moonstone', quantity: 3 },
          { itemId: 'health_elixir', quantity: 2 },
        ],
      },
      crafting: {
        activeJob: null,
      },
      appearance: {
        name: 'AetherMage',
        classType: 'mage',
        skinTone: 1,
        hairStyle: 1,
        hairColor: 2,
        outfitColor: 3,
      },
    };

    // Simulated traveling peer player in the MMORPG sandbox
    const traveler: Entity = {
      id: 2,
      mask:
        COMPONENT_MASK.POSITION |
        COMPONENT_MASK.HEALTH |
        COMPONENT_MASK.APPEARANCE |
        COMPONENT_MASK.INVENTORY,
      position: {
        x: 17,
        y: 12,
        targetX: 17,
        targetY: 12,
        speed: 3.5,
        moving: false,
        dir: 'left',
      },
      health: {
        current: 100,
        max: 100,
      },
      appearance: {
        name: 'Knight Roland',
        classType: 'knight',
        skinTone: 2,
        hairStyle: 0,
        hairColor: 1,
        outfitColor: 1,
      },
      inventory: {
        maxSlots: 16,
        slots: [
          { itemId: 'steel_sword', quantity: 1 },
          { itemId: 'iron_ingot', quantity: 5 },
        ],
      },
    };

    // Practice Training Dummy in the arena
    const dummy: Entity = {
      id: 10,
      mask:
        COMPONENT_MASK.POSITION |
        COMPONENT_MASK.HEALTH |
        COMPONENT_MASK.COMBAT,
      position: {
        x: 19,
        y: 10,
        targetX: 19,
        targetY: 10,
        speed: 0,
        moving: false,
        dir: 'down',
      },
      health: {
        current: 300,
        max: 300,
      },
      combat: {
        isEnemy: true,
        enemyType: 'dummy',
        lastAttackTimestamp: 0,
      },
    };

    // Forest Goblin Scout in the east
    const goblin: Entity = {
      id: 11,
      mask:
        COMPONENT_MASK.POSITION |
        COMPONENT_MASK.HEALTH |
        COMPONENT_MASK.COMBAT,
      position: {
        x: 23,
        y: 8,
        targetX: 23,
        targetY: 8,
        speed: 2.2,
        moving: false,
        dir: 'down',
      },
      health: {
        current: 80,
        max: 80,
      },
      combat: {
        isEnemy: true,
        enemyType: 'goblin',
        lastAttackTimestamp: 0,
      },
    };

    return [player, traveler, dummy, goblin];
  }

  /**
   * Projects the current authoritative state at timestamp `now`
   */
  public getCurrentState(now = Date.now()) {
    return projectState(this.initialEntities, this.eventStore.getAllEvents(), now);
  }

  /**
   * Processes a client command, applies stateless validations, and commits events
   */
  public processCommand(cmd: ClientCommand): { success: boolean; event?: ServerEvent; reason?: string } {
    const now = Date.now();
    const currentState = this.getCurrentState(now);
    const entity = currentState.entities.get(cmd.entityId);

    if (!entity) {
      return { success: false, reason: 'Entity not found' };
    }

    switch (cmd.type) {
      case 'cast_spell': {
        const spellId = cmd.spellId || '';
        const def = SPELLS[spellId];
        if (!def) return { success: false, reason: 'Unknown spell ID' };

        if (!entity.spellbook || !entity.mana) {
          return { success: false, reason: 'Entity lacks spellbook or mana' };
        }

        const check = canCastSpell(spellId, entity.spellbook, entity.mana, now);
        if (!check.canCast) {
          return { success: false, reason: check.reason };
        }

        const targetX = cmd.targetX ?? entity.position?.x ?? 0;
        const targetY = cmd.targetY ?? entity.position?.y ?? 0;

        // Instant or cast time
        const event = this.eventStore.append({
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
          this.applySpellImpact(cmd.entityId, def.id, targetX, targetY, now);
        }

        return { success: true, event };
      }

      case 'move': {
        if (!entity.position) return { success: false, reason: 'Entity cannot move' };
        const targetX = cmd.targetX ?? entity.position.x;
        const targetY = cmd.targetY ?? entity.position.y;

        if (!isTileWalkable(targetX, targetY, this.mapData.tiles)) {
          return { success: false, reason: 'Target tile is unwalkable terrain' };
        }

        const startX = entity.position.x;
        const startY = entity.position.y;
        const dist = Math.hypot(targetX - startX, targetY - startY);
        const durationMs = Math.round((dist / (entity.position.speed || 3.5)) * 1000);

        // Check if moving interrupts a stationary spell cast
        if (entity.spellbook?.activeCast) {
          const activeDef = SPELLS[entity.spellbook.activeCast.spellId];
          if (activeDef && activeDef.castDurationMs > 0) {
            this.eventStore.append({
              type: 'spell_interrupted',
              entityId: cmd.entityId,
              spellId: activeDef.id,
              reason: 'Caster moved during spell incantation',
            });
          }
        }

        const event = this.eventStore.append({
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
      }

      case 'gather': {
        const nodeId = cmd.nodeId || '';
        const node = this.mapData.resourceNodes.find((n) => n.id === nodeId);
        if (!node) return { success: false, reason: 'Resource node does not exist' };

        const nodeState = currentState.resourceNodes.get(nodeId);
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
        if (dist > RESOURCE_GATHER_RANGE) {
          return { success: false, reason: 'Too far away from resource node (must be adjacent)' };
        }

        // Check if entity is already harvesting
        if (entity.activeGather) {
          return { success: false, reason: 'Already gathering resource' };
        }

        const GATHER_DURATION_MS = 1200; // 1.2s active gathering / mining animation

        const event = this.eventStore.append({
          type: 'gather_committed',
          entityId: cmd.entityId,
          nodeId: node.id,
          targetX: node.x,
          targetY: node.y,
          itemId: node.yieldItemId,
          quantity: node.yieldQuantity,
          startedAt: now,
          durationMs: GATHER_DURATION_MS,
          cooldownMs: node.respawnTimeMs,
        });

        return { success: true, event };
      }

      case 'craft': {
        const recipeId = cmd.recipeId || '';
        const recipe = RECIPES[recipeId];
        if (!recipe) return { success: false, reason: 'Unknown crafting recipe' };

        const batchSize = Math.max(1, Math.min(100, cmd.batchSize || 1));

        // Check ingredients in inventory
        if (!entity.inventory) return { success: false, reason: 'No inventory' };

        for (const ing of recipe.ingredients) {
          const totalNeeded = ing.quantity * batchSize;
          const slot = entity.inventory.slots.find((s) => s.itemId === ing.itemId);
          if (!slot || slot.quantity < totalNeeded) {
            return {
              success: false,
              reason: `Missing ingredients: Need ${totalNeeded}x ${ing.itemId} (Have ${slot?.quantity || 0})`,
            };
          }
        }

        // Deduct materials immediately upon commit
        for (const ing of recipe.ingredients) {
          const totalNeeded = ing.quantity * batchSize;
          const slot = entity.inventory.slots.find((s) => s.itemId === ing.itemId);
          if (slot) {
            slot.quantity -= totalNeeded;
          }
        }

        const event = this.eventStore.append({
          type: 'craft_committed',
          entityId: cmd.entityId,
          recipeId: recipe.id,
          batchSize,
          durationPerUnitMs: recipe.durationPerUnitMs,
          startedAt: now,
          itemId: recipe.outputItemId,
          quantity: recipe.outputQuantity * batchSize,
        });

        return { success: true, event };
      }

      case 'trade': {
        const targetId = cmd.tradeTargetId;
        const targetEnt = targetId === undefined ? undefined : currentState.entities.get(targetId);
        if (
          targetId === undefined ||
          targetId === cmd.entityId ||
          !this.playerIds.has(cmd.entityId) ||
          !this.playerIds.has(targetId) ||
          !targetEnt ||
          !entity.inventory ||
          !targetEnt.inventory
        ) {
          return { success: false, reason: 'Invalid trade partner' };
        }

        const itemId = cmd.tradeItemId || '';
        const qty = cmd.tradeQuantity || 0;
        const slot = entity.inventory.slots.find((s) => s.itemId === itemId);
        if (!itemId || qty < 1 || !slot || slot.quantity < qty) {
          return { success: false, reason: 'Insufficient trade items' };
        }
        const targetSlot = targetEnt.inventory.slots.find((s) => s.itemId === itemId);
        if (!targetSlot && targetEnt.inventory.slots.length >= targetEnt.inventory.maxSlots) {
          return { success: false, reason: 'Trade partner inventory is full' };
        }

        const event = this.eventStore.append({
          type: 'trade_committed',
          entityId: cmd.entityId,
          itemId,
          quantity: qty,
          value: targetId,
        });

        return { success: true, event };
      }

      case 'use_item': {
        const itemId = cmd.itemId || '';
        const slot = entity.inventory?.slots.find((item) => item.itemId === itemId);
        const canUse = itemId === 'health_elixir'
          ? !!entity.health && entity.health.current < entity.health.max
          : itemId === 'mana_potion'
            ? !!entity.mana && entity.mana.current < entity.mana.max
            : false;
        if (!slot || slot.quantity < 1 || !canUse) {
          return { success: false, reason: 'Item cannot be used right now' };
        }
        const event = this.eventStore.append({
          type: 'item_used',
          entityId: cmd.entityId,
          itemId,
          quantity: 1,
        });
        return { success: true, event };
      }

      default:
        return { success: false, reason: 'Unsupported command type' };
    }
  }

  /**
   * Applies spell effects (damage, healing, teleportation)
   */
  public applySpellImpact(casterId: number, spellId: string, targetX: number, targetY: number, now: number) {
    const def = SPELLS[spellId];
    if (!def) return;
    const currentState = this.getCurrentState(now);
    const caster = currentState.entities.get(casterId);

    if (spellId === 'blink' && caster && caster.position) {
      if (isTileWalkable(targetX, targetY, this.mapData.tiles)) {
        this.eventStore.append({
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
      this.eventStore.append({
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
      if (ent.id === casterId || !ent.health || !ent.position) continue;
      const dist = Math.hypot(ent.position.x - targetX, ent.position.y - targetY);
      if (dist <= def.radius) {
        this.eventStore.append({
          type: 'spell_impact',
          entityId: ent.id,
          spellId,
          targetX: ent.position.x,
          targetY: ent.position.y,
          value: -def.damage, // negative = damage
        });
      }
    }
  }

  /**
   * Serializes the current live ECS world into a dense binary byte array
   */
  public getBinarySnapshot(now = Date.now()): Uint8Array {
    const state = this.getCurrentState(now);
    const entities = Array.from(state.entities.values());
    return serializeEntitiesToBinary(entities);
  }

  /**
   * Replays entire event log from zero to demonstrate pure event-sourcing determinism
   */
  public replayFromGenesis(): { eventCount: number; durationMs: number } {
    const t0 = performance.now();
    const state = this.getCurrentState(Date.now());
    const durationMs = Math.round((performance.now() - t0) * 100) / 100;
    return {
      eventCount: this.eventStore.count,
      durationMs,
    };
  }

  /**
   * Simulates full server restart & cache purge
   */
  public restartServer(): void {
    // Keep initial entities, keep events intact, wipe active memory cache
    // The next query folds everything cleanly
  }
}

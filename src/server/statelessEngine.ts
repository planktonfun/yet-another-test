/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { COMPONENT_MASK, type Entity } from '../shared/ecs/types.ts';
import { EventStore } from './eventStore.ts';
import { type ClientCommand, type ServerEvent } from '../shared/protocol/schema.ts';
import { SPELLS } from '../shared/domain/spells.ts';
import { RECIPES } from '../shared/domain/recipes.ts';
import {
  generateInitialMap,
  isTileWalkable,
  isTillable,
  RESOURCE_GATHER_RANGE,
  WORKSTATION_RANGE,
  type ResourceNode,
  type WorkstationType,
} from '../shared/domain/map.ts';
import { ITEMS } from '../shared/domain/items.ts';
import { CROPS } from '../shared/domain/crops.ts';
import {
  FARM_ACTIONS,
  cropAge,
  dayIndex,
  isShippable,
  isShopOpen,
  plotKey,
  seedPrice,
  seedsForSale,
  shippingValue,
  weatherOf,
  type FarmActionKind,
} from '../shared/domain/farming.ts';
import { canCastSpell, projectState, type ProjectedState } from '../shared/ecs/projector.ts';
import { serializeEntitiesToBinary } from '../shared/ecs/binarySerializer.ts';
import { GAME_CONFIG } from '../config/game.config.ts';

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
      player.position.x = GAME_CONFIG.player.startX + (offset % 5) * 0.25;
      player.position.y = GAME_CONFIG.player.startY + (Math.floor(offset / 5) % 5) * 0.25;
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
        player.position.x = GAME_CONFIG.player.startX + (offset % 5) * 0.25;
        player.position.y = GAME_CONFIG.player.startY + (Math.floor(offset / 5) % 5) * 0.25;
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
    // Every farmer who joins the realm is a copy of this template (see registerPlayer).
    const farmer: Entity = {
      id: 1,
      mask:
        COMPONENT_MASK.POSITION |
        COMPONENT_MASK.MANA |
        COMPONENT_MASK.INVENTORY |
        COMPONENT_MASK.CRAFTING |
        COMPONENT_MASK.APPEARANCE,
      position: {
        x: GAME_CONFIG.player.startX,
        y: GAME_CONFIG.player.startY,
        targetX: GAME_CONFIG.player.startX,
        targetY: GAME_CONFIG.player.startY,
        speed: GAME_CONFIG.player.speed,
        moving: false,
        dir: 'down',
      },
      // energy for farm work
      mana: {
        current: GAME_CONFIG.player.maxMp,
        max: GAME_CONFIG.player.maxMp,
        regenRatePerSec: GAME_CONFIG.player.manaRegenPerSec,
        lastRegenTimestamp: Date.now(),
      },
      inventory: {
        maxSlots: GAME_CONFIG.player.inventorySlots,
        slots: GAME_CONFIG.player.startingInventory.map((slot) => ({ ...slot })),
      },
      crafting: {
        activeJob: null,
      },
      appearance: {
        name: 'Farmer',
        classType: 'artisan',
        skinTone: 1,
        hairStyle: 1,
        hairColor: 2,
        outfitColor: 3,
      },
    };

    return [farmer];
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
        if (entity.health && entity.health.current <= 0) {
          return { success: false, reason: 'Cannot cast while defeated' };
        }

        const check = canCastSpell(spellId, entity.spellbook, entity.mana, now);
        if (!check.canCast) {
          return { success: false, reason: check.reason };
        }

        const targetX = cmd.targetX ?? entity.position?.x ?? 0;
        const targetY = cmd.targetY ?? entity.position?.y ?? 0;

        this.eventStore.append({
          type: 'attack_started',
          entityId: cmd.entityId,
          spellId: def.id,
          targetX,
          targetY,
          startedAt: now,
          durationMs: def.castDurationMs,
        });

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
        if (entity.health && entity.health.current <= 0) {
          return { success: false, reason: 'Cannot move while defeated' };
        }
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
              startedAt: entity.spellbook.activeCast.startedAt,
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
        if (entity.health && entity.health.current <= 0) {
          return { success: false, reason: 'Cannot gather while defeated' };
        }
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
        if (entity.health && entity.health.current <= 0) {
          return { success: false, reason: 'Cannot craft while defeated' };
        }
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
        if (entity.health && entity.health.current <= 0) {
          return { success: false, reason: 'Cannot trade while defeated' };
        }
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
        const effect = ITEMS[itemId]?.effect;
        if (!slot || slot.quantity < 1 || !effect?.energy) {
          return { success: false, reason: 'That cannot be eaten' };
        }
        if (!entity.mana || entity.mana.current >= entity.mana.max) {
          return { success: false, reason: 'Already full of energy' };
        }
        const event = this.eventStore.append({
          type: 'item_used',
          entityId: cmd.entityId,
          itemId,
          quantity: 1,
          startedAt: now,
        });
        return { success: true, event };
      }

      case 'till':
      case 'water':
      case 'plant':
      case 'harvest':
        return this.processFarmAction(cmd.type, cmd, entity, currentState, now);

      case 'ship': {
        const itemId = cmd.itemId || '';
        const have = this.countItem(entity, itemId);
        const quantity = Math.min(have, Math.max(1, Math.floor(cmd.batchSize || 1)));
        if (!isShippable(itemId) || quantity < 1) return { success: false, reason: 'Nothing to ship' };
        if (!this.isNearWorkstation(entity, 'shipping_bin')) return { success: false, reason: 'Walk up to the shipping bin first' };
        const event = this.eventStore.append({
          type: 'ship_committed',
          entityId: cmd.entityId,
          itemId,
          quantity,
          value: shippingValue(itemId, quantity),
          startedAt: now,
        });
        return { success: true, event };
      }

      case 'buy': {
        const itemId = cmd.itemId || '';
        const quantity = Math.min(99, Math.max(1, Math.floor(cmd.batchSize || 1)));
        if (!seedsForSale(dayIndex(now)).includes(itemId)) return { success: false, reason: 'Juniper does not sell that this season' };
        if (!isShopOpen(now)) return { success: false, reason: 'The stall is closed (open 6 AM – 10 PM)' };
        if (!this.isNearWorkstation(entity, 'market_stall')) return { success: false, reason: "Walk up to Juniper's stall first" };
        const cost = seedPrice(itemId) * quantity;
        if (this.countItem(entity, 'gold') < cost) return { success: false, reason: 'Not enough gold' };
        if (!this.hasRoomFor(entity, itemId)) return { success: false, reason: 'Your backpack is full' };
        const event = this.eventStore.append({
          type: 'buy_committed',
          entityId: cmd.entityId,
          itemId,
          quantity,
          value: cost,
          startedAt: now,
        });
        return { success: true, event };
      }

      default:
        return { success: false, reason: 'Unsupported command type' };
    }
  }

  private countItem(entity: Entity, itemId: string): number {
    return entity.inventory?.slots.find((slot) => slot.itemId === itemId)?.quantity ?? 0;
  }

  private hasRoomFor(entity: Entity, itemId: string): boolean {
    const inv = entity.inventory;
    return !!inv && (inv.slots.some((slot) => slot.itemId === itemId) || inv.slots.length < inv.maxSlots);
  }

  /** Farmers act from where they stand, or where their committed step ends. */
  private standingTile(entity: Entity): { x: number; y: number } | null {
    if (!entity.position) return null;
    return { x: entity.position.targetX ?? entity.position.x, y: entity.position.targetY ?? entity.position.y };
  }

  private isNearWorkstation(entity: Entity, type: WorkstationType): boolean {
    const at = this.standingTile(entity);
    const station = this.mapData.workstations.find((w) => w.type === type);
    return !!at && !!station && Math.hypot(station.x - at.x, station.y - at.y) <= WORKSTATION_RANGE;
  }

  /**
   * Till / water / plant / harvest: validate against the projected farm, then commit a timed
   * event. Every client animates the farmer's swing from it and changes the soil at impact.
   */
  private processFarmAction(
    kind: FarmActionKind,
    cmd: ClientCommand,
    entity: Entity,
    currentState: ProjectedState,
    now: number
  ): { success: boolean; event?: ServerEvent; reason?: string } {
    const x = Math.round(cmd.targetX ?? NaN);
    const y = Math.round(cmd.targetY ?? NaN);
    const at = this.standingTile(entity);
    if (!at || !Number.isFinite(x) || !Number.isFinite(y)) return { success: false, reason: 'No tile to work' };
    if (Math.hypot(x - at.x, y - at.y) > RESOURCE_GATHER_RANGE) return { success: false, reason: 'Too far away (stand next to the tile)' };
    if (entity.activeAction || entity.activeGather) return { success: false, reason: 'Still busy with the last action' };
    const def = FARM_ACTIONS[kind];
    if ((entity.mana?.current ?? 0) < def.energy) return { success: false, reason: 'Too tired… eat something to restore energy' };
    const plot = currentState.plots.get(plotKey(x, y));
    if (plot && now < plot.busyUntil) return { success: false, reason: 'Another farmer is working that soil' };
    let itemId: string | undefined;
    let quantity: number | undefined;
    switch (kind) {
      case 'till':
        if (!isTillable(x, y, this.mapData)) return { success: false, reason: 'That ground cannot be tilled' };
        if (plot?.tilled) return { success: false, reason: 'Already tilled' };
        break;
      case 'water': {
        if (!plot?.tilled) return { success: false, reason: 'Till the soil first' };
        const today = dayIndex(now);
        if (weatherOf(today) === 'rain') return { success: false, reason: 'The rain is watering the farm today' };
        if (plot.wateredDays.includes(today)) return { success: false, reason: 'Already watered today' };
        break;
      }
      case 'plant': {
        itemId = cmd.itemId || '';
        const cropId = ITEMS[itemId]?.cropId;
        if (!cropId || this.countItem(entity, itemId) < 1) return { success: false, reason: 'No seeds of that kind' };
        if (!plot?.tilled) return { success: false, reason: 'Till the soil first' };
        if (plot.crop) return { success: false, reason: 'Something is already growing there' };
        break;
      }
      case 'harvest': {
        if (!plot?.crop) return { success: false, reason: 'Nothing to harvest' };
        const crop = CROPS[plot.crop.cropId];
        if (!crop || cropAge(plot, now) < crop.days) return { success: false, reason: 'Not ripe yet' };
        if (!this.hasRoomFor(entity, crop.id)) return { success: false, reason: 'Your backpack is full' };
        itemId = crop.id;
        quantity = crop.regrow > 0 && Math.random() < 0.25 ? 2 : 1;
        break;
      }
    }
    const event = this.eventStore.append({
      type: `${kind}_committed` as ServerEvent['type'],
      entityId: cmd.entityId,
      targetX: x,
      targetY: y,
      startedAt: now,
      durationMs: def.durationMs,
      manaCost: def.energy,
      itemId,
      quantity,
    });
    return { success: true, event };
  }

  /**
   * Applies spell effects (damage, healing, teleportation)
   */
  public applySpellImpact(casterId: number, spellId: string, targetX: number, targetY: number, now: number) {
    const def = SPELLS[spellId];
    if (!def) return;
    const events = this.eventStore.getAllEvents();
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
    this.eventStore.append({
      type: 'spell_resolved',
      entityId: casterId,
      spellId,
      startedAt: castStartedAt,
      targetX,
      targetY,
    });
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
      if (ent.id === casterId || !ent.health || ent.health.current <= 0 || !ent.position) continue;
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
        if (ent.health.current <= def.damage) {
          this.eventStore.append({
            type: 'entity_died',
            entityId: ent.id,
            spellId,
            targetX: ent.position.x,
            targetY: ent.position.y,
          });
        }
        if (spellId === 'fireball') {
          this.eventStore.append({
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

  public processCombat(now: number): void {
    let events = this.eventStore.getAllEvents();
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
        this.applySpellImpact(cast.entityId, cast.spellId, cast.targetX ?? 0, cast.targetY ?? 0, now);
      }
    }

    events = this.eventStore.getAllEvents();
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

        const target = this.getCurrentState(now).entities.get(burn.entityId);
        if (!target?.health || target.health.current <= 0) continue;
        this.eventStore.append({
          type: 'damage_tick',
          entityId: burn.entityId,
          spellId: burn.spellId,
          startedAt: tickAt,
          value: burn.value ?? 12,
          targetX: target.position?.x,
          targetY: target.position?.y,
        });
        if (target.health.current <= (burn.value ?? 12)) {
          this.eventStore.append({
            type: 'entity_died',
            entityId: burn.entityId,
            spellId: burn.spellId,
            targetX: target.position?.x,
            targetY: target.position?.y,
          });
        }
      }
    }

    events = this.eventStore.getAllEvents();
    const state = this.getCurrentState(now);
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

      const spawn = this.initialEntities.find((entity) => entity.id === player.id)?.position;
      const spawnX = spawn?.x ?? death.targetX ?? player.position?.x ?? 0;
      const spawnY = spawn?.y ?? death.targetY ?? player.position?.y ?? 0;
      this.eventStore.append({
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
          this.eventStore.append({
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
          if (isTileWalkable(nextX, nextY, this.mapData.tiles)) {
            const durationMs = Math.round(
              (Math.hypot(nextX - enemy.position.x, nextY - enemy.position.y) / (enemy.position.speed || 3.5)) * 1000
            );
            this.eventStore.append({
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

      this.eventStore.append({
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

      this.eventStore.append({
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

      this.eventStore.append({
        type: 'attack_hit',
        entityId: attack.entityId,
        targetEntityId: attack.targetEntityId,
        startedAt: attack.startedAt,
        value: 12,
      });
      if ((target.health?.current ?? 0) <= 12) {
        this.eventStore.append({
          type: 'entity_died',
          entityId: target.id,
          targetX: target.position.x,
          targetY: target.position.y,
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

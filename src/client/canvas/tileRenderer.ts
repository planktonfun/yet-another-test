/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { TILE_SIZE, MAP_WIDTH, MAP_HEIGHT, type TileType, type ResourceNode, type Workstation } from '../../shared/domain/map.ts';
import { type Entity } from '../../shared/ecs/types.ts';
import { getPixelHumanSprite, getEnemySprite, type SpritePose } from './pixelArtGenerator.ts';
import { SPELLS } from '../../shared/domain/spells.ts';
import { LatencyMaskController, type OptimisticAction } from './latencyMasks.ts';

export interface FloatingText {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
  alpha: number;
  lifespan: number;
  elapsed: number;
  scale: number;
}

export interface SpellVisualEffect {
  id: number;
  spellId: string;
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  startedAt: number;
  durationMs: number;
  elapsedMs: number;
  currentX: number;
  currentY: number;
  color: string;
  radius: number;
}

interface ScheduledFeedback {
  dueAt: number;
  x: number;
  y: number;
  text: string;
  color: string;
  kind: 'gather' | 'craft';
  targetEntityId?: number;
  itemId?: string;
}

interface ActiveCraftEffect {
  x: number;
  y: number;
  endsAt: number;
  nextSparkAt: number;
}

interface ActiveAttack {
  startedAt: number;
  durationMs: number;
  angle: number;
}

export class TileRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private floatingTexts: FloatingText[] = [];
  private activeSpellFx: SpellVisualEffect[] = [];
  private readonly latencyMasks = new LatencyMaskController();
  private readonly hitEffects = new Map<number, number>();
  private readonly attackEffects = new Map<number, ActiveAttack>();
  private readonly scheduledFeedback: ScheduledFeedback[] = [];
  private readonly activeCraftEffects: ActiveCraftEffect[] = [];
  private readonly nodeStrikeBurstGate = new Map<string, number>();
  private readonly chatBubbles = new Map<number, { text: string; expiresAt: number; createdAt: number }>();
  private nextTextId = 1;
  private nextFxId = 1;
  public onCraftComplete?: (text: string) => void;
  public onLootPickup?: (collectorEntityId: number) => void;

  public cameraX = 15 * TILE_SIZE;
  public cameraY = 12 * TILE_SIZE;
  public zoom = 2.0; // Crisp 2x pixel scale
  public targetTileX = 0;
  public targetTileY = 0;

  // Screen shake
  public shakeTrauma = 0;

  // Time dilation & dynamic latency scaling
  public timeScale = 1.0;
  public pingMs = 120;

  // Authoritative Server Shadow Ghost (Placed at the FINAL COMMITTED STATE)
  public showServerGhost = true;
  public serverGhost: {
    finalStateX: number;
    finalStateY: number;
    dir: 'down' | 'left' | 'right' | 'up';
    moving: boolean;
    isCasting: boolean;
    castSpellId?: string;
    castTargetX?: number;
    castTargetY?: number;
    pingMs: number;
  } | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not get 2D canvas context');
    this.ctx = ctx;
    this.ctx.imageSmoothingEnabled = false;

    this.latencyMasks.onLootReveal = (chest) => {
      if (chest.targetEntityId !== undefined) {
        this.latencyMasks.spawnHoverLoot({
          targetEntityId: chest.targetEntityId,
          itemId: chest.itemId || 'gold_coin',
          x: chest.x,
          y: chest.y,
          label: chest.label,
          color: chest.color,
          scatterAngle: 0.6,
        });
        if (chest.itemId === 'gold_coin') {
          this.latencyMasks.spawnHoverLoot({
            targetEntityId: chest.targetEntityId,
            itemId: 'gold_coin',
            x: chest.x,
            y: chest.y,
            label: '',
            color: '#ffeb3b',
            scatterAngle: 2.5,
          });
        }
      } else {
        this.spawnFloatingText(chest.x, chest.y - 0.25, chest.label, chest.color, 2.8);
      }
    };

    this.latencyMasks.onLootCollected = (loot) => {
      if (loot.label) {
        this.spawnFloatingText(loot.x, loot.y - 0.3, loot.label, loot.color, 2.5);
      }
      this.onLootPickup?.(loot.targetEntityId);
    };
  }

  public resize(width: number, height: number) {
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx.imageSmoothingEnabled = false;
  }

  /** Show a speech bubble above an entity's head until `expiresAt` (epoch ms). */
  public showChatBubble(entityId: number, text: string, expiresAt: number) {
    this.chatBubbles.set(entityId, { text, expiresAt, createdAt: Date.now() });
  }

  public clearChatBubbles() {
    this.chatBubbles.clear();
  }

  public addCameraTrauma(amount: number) {
    this.shakeTrauma = Math.min(1.0, this.shakeTrauma + amount);
  }

  public triggerOptimisticAction(action: OptimisticAction) {
    this.latencyMasks.triggerOptimisticAction(action, this.pingMs);
  }

  public spawnFloatingText(x: number, y: number, text: string, color = '#ffffff', lifespan = 2.4) {
    this.floatingTexts.push({
      id: this.nextTextId++,
      x: x * TILE_SIZE + 16,
      y: y * TILE_SIZE,
      text,
      color,
      alpha: 1.0,
      lifespan,
      elapsed: 0,
      scale: text.startsWith('CRITICAL') ? 1.5 : 1.15,
    });
  }

  public triggerWindup(entityId: number, color: string, durationMs: number, spellId?: string) {
    this.latencyMasks.triggerWindup(entityId, color, durationMs, this.pingMs, spellId);
  }

  public triggerAttack(entityId: number, x: number, y: number, targetX: number, targetY: number, durationMs: number) {
    this.attackEffects.set(entityId, {
      startedAt: Date.now(),
      durationMs: Math.max(350, durationMs),
      angle: Math.atan2(targetY - y, targetX - x),
    });
  }

  public triggerDeath(
    entityId: number,
    x: number,
    y: number,
    sourceX?: number,
    sourceY?: number,
    isEnemy?: boolean,
    killerId?: number
  ) {
    this.hitEffects.delete(entityId);
    const weaponType = isEnemy ? 'dagger' : 'sword';
    this.latencyMasks.triggerRagdoll(entityId, x, y, sourceX, sourceY, weaponType);
    if (isEnemy) {
      this.latencyMasks.spawnLootChest(x, y, 'BOUNTY CLAIMED', '#ffd54f', this.pingMs, killerId, 'gold_coin');
    } else {
      this.spawnFloatingText(x, y, 'DEFEATED', '#b0bec5', 2.8);
    }
  }

  public triggerRespawn(entityId: number, x: number, y: number) {
    this.latencyMasks.clearRagdoll(entityId, x, y);
    this.spawnFloatingText(x, y, 'REBORN', '#80deea', 2.8);
  }

  public triggerHit(
    entityId: number,
    x: number,
    y: number,
    damage: number,
    isCritical: boolean,
    color: string,
    attackerId?: number
  ) {
    this.hitEffects.set(entityId, Date.now());
    this.latencyMasks.triggerHitstop(entityId, this.pingMs, isCritical);
    if (attackerId !== undefined) {
      this.latencyMasks.triggerHitstop(attackerId, this.pingMs, isCritical);
    }
    this.latencyMasks.emitTypedParticles('spark', x * TILE_SIZE + 16, y * TILE_SIZE + 14, isCritical ? 14 : 8, color, isCritical ? 105 : 70, 2);
    this.latencyMasks.emitTypedParticles('dust', x * TILE_SIZE + 16, y * TILE_SIZE + 22, isCritical ? 8 : 4, '#8d6e63', 45, 3);
    this.addCameraTrauma(isCritical ? 0.22 : 0.1);
    this.spawnFloatingText(
      x,
      y,
      isCritical ? `CRITICAL -${damage}` : `-${damage} DMG`,
      isCritical ? '#ffeb3b' : '#ff8a80',
      2.8
    );
  }

  public scheduleGatherFeedback(
    x: number,
    y: number,
    itemText: string,
    quantity: number,
    durationMs: number,
    targetEntityId?: number,
    itemId?: string
  ) {
    this.scheduledFeedback.push({
      dueAt: Date.now() + durationMs,
      x,
      y,
      text: `+${quantity} ${itemText}`,
      color: '#b9f6ca',
      kind: 'gather',
      targetEntityId,
      itemId,
    });
  }

  public startCraftEffect(
    x: number,
    y: number,
    durationMs: number,
    notification: string,
    targetEntityId?: number,
    itemId?: string
  ) {
    const now = Date.now();
    this.activeCraftEffects.push({ x, y, endsAt: now + durationMs, nextSparkAt: now });
    this.scheduledFeedback.push({
      dueAt: now + durationMs,
      x,
      y,
      text: notification,
      color: '#69f0ae',
      kind: 'craft',
      targetEntityId,
      itemId,
    });
  }

  public spawnSpellEffect(entityId: number, spellId: string, sourceX: number, sourceY: number, targetX: number, targetY: number) {
    const def = SPELLS[spellId];
    if (!def) return;

    this.latencyMasks.adoptServerSpell(spellId, entityId, sourceX, sourceY, targetX, targetY, this.pingMs);
    if (spellId === 'blink') return; // Handled via pixel-column dissolve & stone doorway portal

    this.activeSpellFx.push({
      id: this.nextFxId++,
      spellId,
      sourceX,
      sourceY,
      targetX,
      targetY,
      startedAt: Date.now(),
      durationMs: spellId === 'fireball' ? 450 : spellId === 'meteor' ? 900 : 340,
      elapsedMs: 0,
      currentX: sourceX,
      currentY: sourceY,
      color: def.color,
      radius: def.radius,
    });
  }

  public spawnParticleBurst(x: number, y: number, count: number, color: string, speed = 60, size = 3) {
    this.latencyMasks.emitTypedParticles('spark', x, y, count, color, speed, size);
  }

  public update(dt: number, now: number, entities: Entity[] = []) {
    const simDt = dt * this.timeScale;

    this.latencyMasks.update(dt, this.timeScale, this.pingMs, entities);

    // Camera shake decay
    if (this.shakeTrauma > 0) {
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.2);
    }

    // Update floating combat texts
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.elapsed += simDt;
      ft.y -= simDt * 28;
      ft.alpha = Math.max(0, 1 - (ft.elapsed / ft.lifespan));
      const popProgress = Math.min(1, ft.elapsed / 0.18);
      ft.scale = (ft.text.startsWith('CRITICAL') ? 1.5 : 1.15) - popProgress * 0.15;
      if (ft.elapsed >= ft.lifespan) {
        this.floatingTexts.splice(i, 1);
      }
    }

    // Blacksmith anvil hammer sparks & quench steam during active craft
    for (let i = this.activeCraftEffects.length - 1; i >= 0; i--) {
      const effect = this.activeCraftEffects[i];
      if (now >= effect.endsAt) {
        this.activeCraftEffects.splice(i, 1);
      } else if (now >= effect.nextSparkAt) {
        this.latencyMasks.emitTypedParticles('spark', effect.x * TILE_SIZE + 16, effect.y * TILE_SIZE + 8, 6, '#ffb300', 68, 2);
        this.latencyMasks.emitTypedParticles('steam', effect.x * TILE_SIZE + 16, effect.y * TILE_SIZE + 6, 3, '#cfd8dc', 28, 3);
        effect.nextSparkAt = now + Math.max(100, Math.round(130 / Math.max(0.25, this.timeScale)));
      }
    }

    // Scheduled gather loot chests & craft anvil completion quench
    for (let i = this.scheduledFeedback.length - 1; i >= 0; i--) {
      const feedback = this.scheduledFeedback[i];
      if (now < feedback.dueAt) continue;
      if (feedback.kind === 'gather') {
        this.latencyMasks.emitTypedParticles('debris', feedback.x * TILE_SIZE + 16, feedback.y * TILE_SIZE + 14, 10, '#a5d6a7', 52, 2);
        this.latencyMasks.spawnLootChest(
          feedback.x,
          feedback.y,
          feedback.text,
          feedback.color,
          this.pingMs,
          feedback.targetEntityId,
          feedback.itemId
        );
      } else {
        if (feedback.targetEntityId !== undefined) {
          this.latencyMasks.spawnHoverLoot({
            targetEntityId: feedback.targetEntityId,
            itemId: feedback.itemId || 'iron_ingot',
            x: feedback.x,
            y: feedback.y,
            label: feedback.text,
            color: feedback.color,
          });
        } else {
          this.spawnFloatingText(feedback.x, feedback.y, feedback.text, feedback.color, 2.8);
        }
        this.latencyMasks.emitTypedParticles('spark', feedback.x * TILE_SIZE + 16, feedback.y * TILE_SIZE + 8, 18, '#ffd54f', 92, 2);
        this.latencyMasks.emitTypedParticles('steam', feedback.x * TILE_SIZE + 16, feedback.y * TILE_SIZE + 6, 12, '#eceff1', 42, 4);
        this.addCameraTrauma(0.12);
        this.onCraftComplete?.(feedback.text);
      }
      this.scheduledFeedback.splice(i, 1);
    }

    // Update spell visual effects with time dilation
    for (let i = this.activeSpellFx.length - 1; i >= 0; i--) {
      const fx = this.activeSpellFx[i];
      fx.elapsedMs += simDt * 1000;
      const progress = Math.min(1, fx.elapsedMs / fx.durationMs);

      fx.currentX = fx.sourceX + (fx.targetX - fx.sourceX) * progress;
      fx.currentY = fx.sourceY + (fx.targetY - fx.sourceY) * progress;

      // Typed projectile trail
      if (Math.random() < 0.55) {
        if (fx.spellId === 'fireball' || fx.spellId === 'meteor') {
          this.latencyMasks.emitTypedParticles('smoke', fx.currentX * TILE_SIZE + 16, fx.currentY * TILE_SIZE + 14, 1, '#455a64', 20, 3);
          this.latencyMasks.emitTypedParticles('ember', fx.currentX * TILE_SIZE + 16, fx.currentY * TILE_SIZE + 14, 1, '#ff9800', 28, 2);
        } else if (fx.spellId === 'frostnova') {
          this.latencyMasks.emitTypedParticles('shard', fx.targetX * TILE_SIZE + 16, fx.targetY * TILE_SIZE + 16, 1, '#80d8ff', 42, 2);
        } else if (fx.spellId === 'restoration') {
          this.latencyMasks.emitTypedParticles('ember', fx.targetX * TILE_SIZE + 16, fx.targetY * TILE_SIZE + 18, 1, '#69f0ae', 25, 2);
        }
      }

      if (progress >= 1) {
        if (fx.spellId === 'meteor') {
          // Crater stone debris + dense ash smoke cloud
          this.latencyMasks.emitTypedParticles('debris', fx.targetX * TILE_SIZE + 16, fx.targetY * TILE_SIZE + 16, 22, '#78909c', 110, 3);
          this.latencyMasks.emitTypedParticles('smoke', fx.targetX * TILE_SIZE + 16, fx.targetY * TILE_SIZE + 16, 16, '#37474f', 52, 5);
          this.latencyMasks.emitTypedParticles('ember', fx.targetX * TILE_SIZE + 16, fx.targetY * TILE_SIZE + 16, 14, '#ff5722', 95, 2);
        } else if (fx.spellId === 'fireball') {
          this.latencyMasks.emitTypedParticles('smoke', fx.targetX * TILE_SIZE + 16, fx.targetY * TILE_SIZE + 16, 10, '#455a64', 42, 4);
          this.latencyMasks.emitTypedParticles('ember', fx.targetX * TILE_SIZE + 16, fx.targetY * TILE_SIZE + 16, 12, '#ff7043', 82, 2);
        } else if (fx.spellId === 'frostnova') {
          this.latencyMasks.emitTypedParticles('shard', fx.targetX * TILE_SIZE + 16, fx.targetY * TILE_SIZE + 16, 16, '#80d8ff', 96, 2);
          this.latencyMasks.emitTypedParticles('steam', fx.targetX * TILE_SIZE + 16, fx.targetY * TILE_SIZE + 16, 8, '#e1f5fe', 38, 3);
        } else {
          this.latencyMasks.emitTypedParticles('ember', fx.targetX * TILE_SIZE + 16, fx.targetY * TILE_SIZE + 16, 10, '#b9f6ca', 48, 2);
        }
        this.addCameraTrauma(fx.spellId === 'meteor' ? 0.35 : 0.15);
        this.activeSpellFx.splice(i, 1);
      }
    }
  }

  public render(
    tiles: TileType[][],
    resourceNodes: ResourceNode[],
    workstations: Workstation[],
    entities: Entity[],
    focusedPlayerId: number,
    now: number
  ) {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    // Clear background
    ctx.fillStyle = '#0b0d13';
    ctx.fillRect(0, 0, w, h);

    // Track focused player's visual position for smooth camera follow
    const player = entities.find((e) => e.id === focusedPlayerId);
    if (player && player.position) {
      const maskState = this.latencyMasks.getEntityVisualMaskState(player);
      const targetCamX = maskState.visualX * TILE_SIZE + 16;
      const targetCamY = maskState.visualY * TILE_SIZE + 16;
      this.cameraX += (targetCamX - this.cameraX) * 0.14;
      this.cameraY += (targetCamY - this.cameraY) * 0.14;
    }

    // Camera shake calculation (trauma^2)
    const shakeOffset = this.shakeTrauma * this.shakeTrauma * 8;
    const shakeX = (Math.random() * 2 - 1) * shakeOffset;
    const shakeY = (Math.random() * 2 - 1) * shakeOffset;

    ctx.save();
    ctx.translate(w / 2 + shakeX, h / 2 + shakeY);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-Math.round(this.cameraX), -Math.round(this.cameraY));

    // 1. Render Tiles
    this.renderTiles(tiles, now);

    // 2. Render Workstations & Resource Nodes
    this.renderMapObjects(resourceNodes, workstations, entities, now);

    // 3. Render Target Cursor Reticle
    this.renderTargetReticle();

    // 4. Render Grounded Stone-Floor Chant Runes
    this.renderGroundChantMarkers(entities, now);

    // 4b. Render Authoritative Server Ghost & Rubber-Band Tether
    this.renderServerGhost(player, now);

    // 4c. Render Dropped Ragdoll Weapons & Blink Portals
    this.latencyMasks.renderDroppedRagdollProps(ctx);
    this.latencyMasks.renderPortals(ctx);

    // 5. Render Entities (sorted by Y for correct 2.5D depth)
    const sortedEntities = [...entities].sort((a, b) => {
      const ay = a.position ? a.position.y : 0;
      const by = b.position ? b.position.y : 0;
      return ay - by;
    });

    for (const ent of sortedEntities) {
      this.renderEntity(ent, focusedPlayerId, now);
    }

    // 5b. Render Gathering & Mining Tool Animations, Progress Bars
    this.renderGatheringActions(entities, now);

    // 5c. Render Animated Pixel Loot Chests & Hovering Magnetic Loot Drops
    this.latencyMasks.renderLootChests(ctx);
    this.latencyMasks.renderHoverLoot(ctx);

    // 6. Render Client Fake Spell Tracers & Server Spell Projectiles
    this.latencyMasks.renderTracers(ctx);
    this.renderSpellProjectiles(now);

    // 7. Render Typed Pixel Particles (Debris, Smoke, Sparks, Dust, Embers, Shards, Steam)
    this.latencyMasks.renderParticles(ctx);

    // 8. Render Proximity Chat Speech Bubbles
    this.renderChatBubbles(entities, now);

    // 9. Render Floating Combat Text
    this.renderFloatingText();

    ctx.restore();
  }

  private renderTiles(tiles: TileType[][], now: number) {
    const ctx = this.ctx;
    const waterAnim = Math.sin(now / 400) * 0.5 + 0.5;

    for (let y = 0; y < MAP_HEIGHT; y++) {
      for (let x = 0; x < MAP_WIDTH; x++) {
        const type = tiles[y][x];
        const px = x * TILE_SIZE;
        const py = y * TILE_SIZE;

        switch (type) {
          case 'stone_wall':
            ctx.fillStyle = '#263238';
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
            ctx.fillStyle = '#37474f';
            ctx.fillRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 8);
            ctx.fillStyle = '#1e272c';
            ctx.fillRect(px, py + TILE_SIZE - 4, TILE_SIZE, 4);
            break;

          case 'cobble':
            ctx.fillStyle = '#1c222d';
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
            ctx.fillStyle = '#2d3748';
            ctx.fillRect(px + 3, py + 3, 11, 10);
            ctx.fillRect(px + 17, py + 5, 12, 9);
            ctx.fillRect(px + 6, py + 18, 14, 10);
            break;

          case 'grass':
            ctx.fillStyle = '#1e382b';
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
            ctx.fillStyle = '#2d533f';
            if ((x + y * 7) % 5 === 0) {
              ctx.fillRect(px + 6, py + 8, 3, 4);
              ctx.fillRect(px + 18, py + 20, 2, 3);
            }
            break;

          case 'dirt':
            ctx.fillStyle = '#3e2723';
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
            ctx.fillStyle = '#4e342e';
            ctx.fillRect(px + 4, py + 4, 8, 6);
            ctx.fillRect(px + 16, py + 14, 10, 8);
            break;

          case 'water':
            ctx.fillStyle = '#0d47a1';
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
            ctx.fillStyle = waterAnim > 0.5 ? '#1976d2' : '#1565c0';
            ctx.fillRect(px + 4, py + Math.floor(waterAnim * 6) + 4, 12, 3);
            ctx.fillRect(px + 16, py + Math.floor((1 - waterAnim) * 8) + 14, 10, 3);
            break;

          case 'wood_plank':
            ctx.fillStyle = '#4e342e';
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
            ctx.fillStyle = '#5d4037';
            ctx.fillRect(px + 1, py + 1, TILE_SIZE - 2, 7);
            ctx.fillRect(px + 1, py + 9, TILE_SIZE - 2, 7);
            ctx.fillRect(px + 1, py + 17, TILE_SIZE - 2, 7);
            ctx.fillRect(px + 1, py + 25, TILE_SIZE - 2, 6);
            break;
        }

        ctx.strokeStyle = 'rgba(0,0,0,0.15)';
        ctx.strokeRect(px, py, TILE_SIZE, TILE_SIZE);
      }
    }
  }

  private renderMapObjects(resourceNodes: ResourceNode[], workstations: Workstation[], entities: Entity[], now: number) {
    const ctx = this.ctx;

    // Render Workstations
    for (const ws of workstations) {
      const px = ws.x * TILE_SIZE;
      const py = ws.y * TILE_SIZE;

      if (ws.type === 'forge') {
        const isForging = this.activeCraftEffects.some((e) => Math.hypot(e.x - ws.x, e.y - ws.y) < 1.5);
        // Stone hearth base + dark iron anvil
        ctx.fillStyle = '#263238';
        ctx.fillRect(px + 4, py + 12, 24, 16);
        ctx.fillStyle = '#78909c';
        ctx.fillRect(px + 8, py + 6, 16, 8);
        ctx.fillStyle = '#cfd8dc';
        ctx.fillRect(px + 9, py + 6, 14, 2);

        // Animated Forge Fire
        const fireH = (isForging ? 8 : 5) + Math.round(Math.sin(now / 130) * 2);
        ctx.fillStyle = '#ff5722';
        ctx.fillRect(px + 10, py - fireH + 4, 12, fireH);
        ctx.fillStyle = '#ffeb3b';
        ctx.fillRect(px + 13, py - fireH + 6, 6, Math.max(2, Math.round(fireH * 0.7)));

        // Animated smithing hammer strike on anvil when crafting
        if (isForging) {
          const strike = Math.sin(now / 70) > 0.2;
          ctx.save();
          ctx.translate(px + 20, py + 6);
          ctx.rotate(strike ? -0.25 : -1.0);
          ctx.fillStyle = '#6d4c41';
          ctx.fillRect(-6, -1, 7, 2);
          ctx.fillStyle = '#b0bec5';
          ctx.fillRect(-9, -3, 4, 6);
          ctx.restore();
        }

        ctx.fillStyle = '#ffd54f';
        ctx.font = '7px "Press Start 2P"';
        ctx.textAlign = 'center';
        ctx.fillText('FORGE', px + 16, py - 6);
      } else if (ws.type === 'alchemy') {
        // Wooden workbench + pixel glass alembic cauldron & bubbling droplet
        ctx.fillStyle = '#4e342e';
        ctx.fillRect(px + 4, py + 10, 24, 18);
        ctx.fillStyle = '#3e2723';
        ctx.fillRect(px + 6, py + 12, 20, 4);
        // Glass flask body & brass neck
        ctx.fillStyle = '#263238';
        ctx.fillRect(px + 11, py + 6, 10, 8);
        ctx.fillStyle = '#00acc1';
        ctx.fillRect(px + 12, py + 8, 8, 5);
        ctx.fillStyle = '#80deea';
        ctx.fillRect(px + 14, py + 3, 4, 4);
        const bubbleY = Math.round(((now / 180) % 4));
        ctx.fillStyle = '#e0f7fa';
        ctx.fillRect(px + 15, py + 2 - bubbleY, 2, 2);

        ctx.fillStyle = '#80d8ff';
        ctx.font = '7px "Press Start 2P"';
        ctx.textAlign = 'center';
        ctx.fillText('ALCHEMY', px + 16, py - 4);
      }
    }

    // Render Resource Nodes
    for (const node of resourceNodes) {
      let isNodeBeingGathered = false;
      let isNodeBeingStruck = false;
      let strikeCycleIndex = -1;
      for (const ent of entities) {
        if (ent.activeGather?.nodeId === node.id) {
          isNodeBeingGathered = true;
          const prog = Math.min(1, Math.max(0, (now - ent.activeGather.startedAt) / ent.activeGather.durationMs));
          const totalCycle = prog * 3;
          strikeCycleIndex = Math.floor(totalCycle);
          const cycle = totalCycle % 1.0;
          if (cycle >= 0.62 && cycle <= 0.80) {
            isNodeBeingStruck = true;
          }
          break;
        }
      }

      // Emit crisp directional rock/wood/crystal debris chips on each strike impact (no yellow halo arc)
      if (isNodeBeingStruck) {
        const prevCycle = this.nodeStrikeBurstGate.get(node.id);
        if (prevCycle !== strikeCycleIndex) {
          this.nodeStrikeBurstGate.set(node.id, strikeCycleIndex);
          if (node.type === 'iron_ore') {
            this.latencyMasks.emitTypedParticles('debris', node.x * TILE_SIZE + 16, node.y * TILE_SIZE + 16, 7, '#90a4ae', 75, 2);
            this.latencyMasks.emitTypedParticles('spark', node.x * TILE_SIZE + 16, node.y * TILE_SIZE + 14, 5, '#ffd54f', 82, 2);
          } else if (node.type === 'oak_wood') {
            this.latencyMasks.emitTypedParticles('debris', node.x * TILE_SIZE + 16, node.y * TILE_SIZE + 16, 7, '#8d6e63', 68, 2);
            this.latencyMasks.emitTypedParticles('debris', node.x * TILE_SIZE + 16, node.y * TILE_SIZE + 10, 4, '#43a047', 48, 2);
          } else {
            this.latencyMasks.emitTypedParticles('shard', node.x * TILE_SIZE + 16, node.y * TILE_SIZE + 14, 7, '#80d8ff', 72, 2);
          }
        }
      } else if (!isNodeBeingGathered) {
        this.nodeStrikeBurstGate.delete(node.id);
      }

      const shakeOffset = isNodeBeingStruck ? Math.round(Math.sin(now / 15) * 2) : isNodeBeingGathered ? Math.round(Math.sin(now / 35)) : 0;
      const px = node.x * TILE_SIZE + shakeOffset;
      const py = node.y * TILE_SIZE;
      const isDepleted = now < (node.lastHarvestTimestamp + node.respawnTimeMs);

      ctx.save();
      const impactSquash = isNodeBeingStruck ? 1.08 : 1.0;
      ctx.translate(px + 16, py + 16);
      ctx.scale(impactSquash, 2 - impactSquash);
      ctx.translate(-(px + 16), -(py + 16));

      if (node.type === 'iron_ore') {
        ctx.fillStyle = isDepleted ? '#37474f' : '#607d8b';
        ctx.fillRect(px + 5, py + 14, 22, 12);
        ctx.fillRect(px + 8, py + 11, 16, 15);
        if (!isDepleted) {
          ctx.fillStyle = '#eceff1';
          ctx.fillRect(px + 9, py + 16, 5, 4);
          ctx.fillRect(px + 17, py + 13, 6, 5);
          ctx.fillRect(px + 14, py + 21, 7, 3);
        }
      } else if (node.type === 'oak_wood') {
        ctx.fillStyle = '#5d4037';
        ctx.fillRect(px + 12, py + 14, 8, 16);
        ctx.fillStyle = isDepleted ? '#33691e' : '#2e7d32';
        ctx.fillRect(px + 4, py + 2, 24, 15);
        ctx.fillRect(px + 7, py - 2, 18, 19);
        if (!isDepleted) {
          ctx.fillStyle = '#43a047';
          ctx.fillRect(px + 8, py + 1, 10, 8);
        }
      } else if (node.type === 'moonstone') {
        ctx.fillStyle = isDepleted ? '#37474f' : '#29b6f6';
        ctx.beginPath();
        ctx.moveTo(px + 16, py - (isDepleted ? 2 : 8));
        ctx.lineTo(px + 24, py + 22);
        ctx.lineTo(px + 8, py + 22);
        ctx.closePath();
        ctx.fill();
        if (!isDepleted) {
          ctx.fillStyle = '#e1f5fe';
          ctx.fillRect(px + 14, py + 6, 4, 10);
        }
      }
      ctx.restore();

      // Overhead Node Label / Status
      ctx.textAlign = 'center';
      if (isDepleted) {
        const remainingSec = Math.ceil((node.lastHarvestTimestamp + node.respawnTimeMs - now) / 1000);
        ctx.fillStyle = '#90a4ae';
        ctx.font = '6px "Press Start 2P"';
        ctx.fillText(`${remainingSec}s`, px + 16, py - 4);
      } else {
        ctx.fillStyle = node.color;
        ctx.font = '6px "Press Start 2P"';
        ctx.fillText(node.icon, px + 16, py - 2);
      }
    }
  }

  private renderTargetReticle() {
    const ctx = this.ctx;
    const px = this.targetTileX * TILE_SIZE;
    const py = this.targetTileY * TILE_SIZE;

    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(px + 1, py + 1, TILE_SIZE - 2, TILE_SIZE - 2);

    ctx.fillStyle = '#00e5ff';
    ctx.fillRect(px, py, 4, 4);
    ctx.fillRect(px + TILE_SIZE - 4, py, 4, 4);
    ctx.fillRect(px, py + TILE_SIZE - 4, 4, 4);
    ctx.fillRect(px + TILE_SIZE - 4, py + TILE_SIZE - 4, 4, 4);
  }

  private renderGroundChantMarkers(entities: Entity[], now: number) {
    const ctx = this.ctx;
    for (const ent of entities) {
      if (!ent.spellbook?.activeCast || !ent.position) continue;
      const cast = ent.spellbook.activeCast;
      const def = SPELLS[cast.spellId];
      if (!def) continue;

      const maskState = this.latencyMasks.getEntityVisualMaskState(ent);
      const px = Math.round(maskState.visualX * TILE_SIZE + 16);
      const py = Math.round(maskState.visualY * TILE_SIZE + 22);
      const progress = Math.min(1, (now - cast.startedAt) / Math.max(1, cast.castDurationMs));

      // Grounded stone-chalk glyphs & progress notches at feet (replaces glowing concentric neon arcs)
      ctx.save();
      ctx.fillStyle = 'rgba(11, 14, 20, 0.55)';
      ctx.fillRect(px - 12, py - 3, 24, 6);

      ctx.fillStyle = def.color;
      ctx.font = '7px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(def.runeSymbol, px - 12, py);
      ctx.fillText(def.runeSymbol, px + 12, py);

      // Stepped incantation progress ticks beneath boots
      const totalTicks = 6;
      const litTicks = Math.floor(progress * totalTicks);
      for (let t = 0; t < totalTicks; t++) {
        ctx.fillStyle = t <= litTicks ? def.color : '#263238';
        ctx.fillRect(px - 11 + t * 4, py + 4, 3, 2);
      }
      ctx.restore();
    }
  }

  private renderServerGhost(player: Entity | undefined, now: number) {
    if (!this.showServerGhost || !this.serverGhost || !player?.position) return;
    const ctx = this.ctx;

    const maskState = this.latencyMasks.getEntityVisualMaskState(player);
    const fx = this.serverGhost.finalStateX;
    const fy = this.serverGhost.finalStateY;
    const gx = Math.round(fx * TILE_SIZE + 8);
    const gy = Math.round(fy * TILE_SIZE + 6);
    const px = Math.round(maskState.visualX * TILE_SIZE + 8);
    const py = Math.round(maskState.visualY * TILE_SIZE + 6);

    const distTiles = Math.hypot(maskState.visualX - fx, maskState.visualY - fy);

    // 1. Crisp square pixel footprint marker at COMMITTED FINAL STATE
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.65)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(gx - 2, gy + 12, 20, 10);
    ctx.fillStyle = '#ffd54f';
    ctx.fillRect(gx + 6, gy + 16, 4, 4);
    ctx.restore();

    // 2. Trajectory tether from visual position to committed final state ghost
    if (distTiles > 0.05) {
      ctx.save();
      ctx.strokeStyle = '#00e5ff';
      ctx.lineWidth = 1.5;
      const dashOffset = (now / 35) % 8;
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = -dashOffset;
      ctx.beginPath();
      ctx.moveTo(px + 8, py + 12);
      ctx.lineTo(gx + 8, gy + 12);
      ctx.stroke();

      // Traveling 3px pixel diamond pip
      const pulseT = (now / 600) % 1.0;
      const pulseX = Math.round((px + 8) + (gx - px) * pulseT);
      const pulseY = Math.round((py + 12) + (gy - py) * pulseT);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(pulseX - 1, pulseY - 1, 3, 3);

      const midX = (px + gx) / 2 + 8;
      const midY = (py + gy) / 2 + 10;
      ctx.fillStyle = 'rgba(11, 14, 20, 0.88)';
      ctx.fillRect(midX - 46, midY - 7, 92, 14);
      ctx.strokeStyle = '#00e5ff';
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      ctx.strokeRect(midX - 46, midY - 7, 92, 14);

      ctx.font = '5px "Press Start 2P"';
      ctx.fillStyle = '#00e5ff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        maskState.rubberBandDelta > 0.08
          ? `Δ ${distTiles.toFixed(1)}t · Blend`
          : `Δ ${distTiles.toFixed(1)}t · Final`,
        midX,
        midY
      );
      ctx.restore();
    }

    // 3. Render Translucent Ghost Avatar at FINAL STATE
    ctx.save();
    ctx.globalAlpha = 0.65;
    const ghostSprite = getPixelHumanSprite({
      classType: player.appearance?.classType || 'mage',
      skinTone: 0,
      hairStyle: 1,
      hairColor: 4,
      outfitColor: 4,
      dir: this.serverGhost.dir,
      frame: 0,
      isCasting: this.serverGhost.isCasting,
      isHit: false,
    });
    ctx.drawImage(ghostSprite, gx, gy);

    ctx.font = '5px "Press Start 2P"';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#00e5ff';
    ctx.fillText(`GHOST: FINAL (${fx.toFixed(0)}, ${fy.toFixed(0)})`, gx + 8, gy - 12);

    ctx.font = '4px "Press Start 2P"';
    ctx.fillStyle = distTiles > 0.05 ? '#ffd54f' : '#69f0ae';
    ctx.fillText(distTiles > 0.05 ? 'COMMITTED DESTINATION' : 'COMMITTED & ARRIVED', gx + 8, gy - 5);

    if (this.serverGhost.isCasting && this.serverGhost.castTargetX !== undefined && this.serverGhost.castTargetY !== undefined) {
      const tx = Math.round(this.serverGhost.castTargetX * TILE_SIZE + 8);
      const ty = Math.round(this.serverGhost.castTargetY * TILE_SIZE + 8);
      ctx.save();
      ctx.strokeStyle = '#ff5252';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(tx - 4, ty - 4, 24, 24);
      ctx.font = '5px "Press Start 2P"';
      ctx.fillStyle = '#ff5252';
      ctx.textAlign = 'center';
      ctx.fillText('SPELL IMPACT', tx + 8, ty - 10);
      ctx.restore();
    }

    ctx.restore();
  }

  private renderEntity(ent: Entity, focusedPlayerId: number, now: number) {
    const ctx = this.ctx;
    if (!ent.position) return;

    const maskState = this.latencyMasks.getEntityVisualMaskState(ent);
    const isDead = !!ent.health && ent.health.current <= 0;

    let worldX = maskState.visualX;
    let worldY = maskState.visualY;
    let ragdollZOffset = 0;
    let ragdollRot = 0;

    if (maskState.ragdoll) {
      worldX = maskState.ragdoll.x;
      worldY = maskState.ragdoll.y;
      ragdollZOffset = Math.round(maskState.ragdoll.z * 14);
      ragdollRot = maskState.ragdoll.rotation;
    }

    let screenX = Math.round(worldX * TILE_SIZE + 8) + maskState.hitstopJitterX;
    let screenY = Math.round(worldY * TILE_SIZE + 6) - ragdollZOffset;
    const isFocused = ent.id === focusedPlayerId;

    const hitStartedAt = this.hitEffects.get(ent.id);
    const hitProgress = hitStartedAt === undefined ? 1 : Math.min(1, (now - hitStartedAt) / 260);
    if (hitProgress >= 1) this.hitEffects.delete(ent.id);
    const isHitFlash = !isDead && hitProgress < 0.45;

    const attack = this.attackEffects.get(ent.id);
    const attackProgress = attack ? Math.min(1, (now - attack.startedAt) / attack.durationMs) : 1;
    if (attackProgress >= 1) this.attackEffects.delete(ent.id);

    // Determine animation frame & practical pose
    const walkFrame = (ent.position.moving && !maskState.hitstopFrozen && !maskState.poseOverride)
      ? Math.floor((this.latencyMasks.getSimTimeMs() / 160) % 4)
      : 0;
    const isCasting = !!ent.spellbook?.activeCast;
    const isGathering = !!ent.activeGather;

    let gatherStrikePhase = 0;
    let gatherTool: 'pickaxe' | 'axe' | 'crystal_staff' = 'pickaxe';
    if (ent.activeGather) {
      const gProgress = Math.min(1, Math.max(0, (now - ent.activeGather.startedAt) / ent.activeGather.durationMs));
      const gCycle = (gProgress * 3) % 1.0;
      gatherStrikePhase = gCycle < 0.35 ? 0 : gCycle < 0.70 ? 1 : 2;
      gatherTool = ent.activeGather.nodeType === 'iron_ore' ? 'pickaxe' : ent.activeGather.nodeType === 'oak_wood' ? 'axe' : 'crystal_staff';
    }

    let pose: SpritePose = maskState.poseOverride || 'idle';
    if (attack && attackProgress < 1 && !isDead) {
      pose = attackProgress < 0.28 ? 'windup' : attackProgress < 0.72 ? 'strike' : 'idle';
    }

    // Sprite drawing (with knockback ragdoll rotation when fallen)
    ctx.save();
    if (maskState.ragdoll) {
      // Ground shadow under airborne/collapsed body
      ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
      ctx.fillRect(screenX + 2, Math.round(worldY * TILE_SIZE + 22), 14, 4);

      ctx.translate(screenX + 8, screenY + 14);
      ctx.rotate(ragdollRot);
      ctx.translate(-(screenX + 8), -(screenY + 14));
    }

    if (ent.combat?.isEnemy) {
      const enemySprite = getEnemySprite(ent.combat.enemyType || 'dummy', isHitFlash, pose);
      ctx.drawImage(enemySprite, screenX, screenY);
    } else {
      const humanSprite = getPixelHumanSprite({
        classType: ent.appearance?.classType || 'mage',
        skinTone: ent.appearance?.skinTone ?? 1,
        hairStyle: ent.appearance?.hairStyle ?? 1,
        hairColor: ent.appearance?.hairColor ?? 2,
        outfitColor: ent.appearance?.outfitColor ?? 3,
        dir: ent.position.dir,
        frame: walkFrame,
        isCasting,
        isHit: isHitFlash,
        isGathering,
        gatherTool,
        gatherStrikePhase,
        pose,
      });
      ctx.drawImage(humanSprite, screenX, screenY);
    }
    ctx.restore();

    // Anticipation wind-up weapon-tip flecks (no concentric rings)
    if (this.latencyMasks.hasActiveWindup(ent.id) && !isDead) {
      this.latencyMasks.renderWindupFocusFlecks(ctx, ent, screenX, screenY);
    }

    // Melee Attack Slash with stepped pixel smear & impact sparks (no neon circles)
    if (attack && attackProgress < 1 && !isDead) {
      const progress = attackProgress;
      const swing = progress < 0.28
        ? -0.85 + (progress / 0.28) * 0.18
        : progress < 0.68
          ? -0.67 + ((progress - 0.28) / 0.4) * 1.75
          : 1.08 - ((progress - 0.68) / 0.32) * 0.5;
      const angle = attack.angle + swing;
      const centerX = screenX + 8;
      const centerY = screenY + 13;
      const classType = ent.appearance?.classType ?? 'knight';

      ctx.save();
      ctx.globalAlpha = progress < 0.68 ? 0.95 : Math.max(0, 0.95 * (1 - (progress - 0.68) / 0.32));

      // Stepped pixel crescent slash marks during active downswing
      if (progress >= 0.28 && progress < 0.72) {
        for (let s = -3; s <= 3; s++) {
          const sa = angle + s * 0.22;
          const sx = Math.round(centerX + Math.cos(sa) * 18);
          const sy = Math.round(centerY + Math.sin(sa) * 18);
          ctx.fillStyle = Math.abs(s) <= 1 ? '#ffffff' : '#b0bec5';
          ctx.fillRect(sx - 1, sy - 1, 3, 3);
        }
      }

      ctx.translate(centerX, centerY);
      ctx.rotate(angle);
      ctx.fillStyle = '#795548';
      ctx.fillRect(2, -1, 8, 3);
      if (classType === 'mage') {
        ctx.fillStyle = '#4a148c';
        ctx.fillRect(7, -2, 15, 4);
        ctx.fillStyle = '#00e5ff';
        ctx.fillRect(21, -2, 4, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(22, -1, 2, 2);
      } else if (classType === 'artisan') {
        ctx.fillStyle = '#90a4ae';
        ctx.fillRect(8, -2, 9, 4);
        ctx.fillRect(14, -5, 6, 10);
        ctx.fillStyle = '#cfd8dc';
        ctx.fillRect(15, -4, 4, 8);
      } else {
        ctx.fillStyle = '#cfd8dc';
        ctx.fillRect(8, -1.5, 17, 3);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(18, -1, 8, 1);
        ctx.fillStyle = '#ffd54f';
        ctx.fillRect(7, -4, 2, 8);
      }
      ctx.restore();
    }

    // Name and Title Tag
    const name = isDead ? 'FALLEN' : ent.appearance?.name || (ent.combat?.enemyType ? ent.combat.enemyType.toUpperCase() : `Entity #${ent.id}`);
    ctx.font = isFocused ? '6px "Press Start 2P"' : '5px "Press Start 2P"';
    ctx.textAlign = 'center';
    ctx.fillStyle = isFocused ? '#ffeb3b' : ent.combat?.isEnemy ? '#ff5252' : '#e0e0e0';
    ctx.fillText(name, screenX + 8, screenY - 6);

    // Health Bar
    if (ent.health && !isDead) {
      const barW = 20;
      const barH = 3;
      const barX = screenX + 8 - barW / 2;
      const barY = screenY - 3;
      const hpRatio = Math.max(0, Math.min(1, ent.health.current / ent.health.max));

      ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);

      ctx.fillStyle = ent.combat?.isEnemy ? '#d32f2f' : '#388e3c';
      ctx.fillRect(barX, barY, Math.round(barW * hpRatio), barH);
    }

    // Mana Bar (for player)
    if (isFocused && ent.mana && !isDead) {
      const barW = 20;
      const barH = 2;
      const barX = screenX + 8 - barW / 2;
      const barY = screenY + 1;
      const mpRatio = Math.max(0, Math.min(1, ent.mana.current / ent.mana.max));

      ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);

      ctx.fillStyle = '#1976d2';
      ctx.fillRect(barX, barY, Math.round(barW * mpRatio), barH);
    }
  }

  private renderGatheringActions(entities: Entity[], now: number) {
    const ctx = this.ctx;

    for (const ent of entities) {
      if (!ent.activeGather || !ent.position) continue;
      const gather = ent.activeGather;
      const progress = Math.min(1, Math.max(0, (now - gather.startedAt) / gather.durationMs));
      const cycle = (progress * 3) % 1.0;

      const charX = Math.round(ent.position.x * TILE_SIZE + 16);
      const charY = Math.round(ent.position.y * TILE_SIZE + 16);
      const targetX = Math.round(gather.targetX * TILE_SIZE + 16);
      const targetY = Math.round(gather.targetY * TILE_SIZE + 16);

      const baseAngle = Math.atan2(targetY - charY, targetX - charX);

      let swingOffset = -Math.PI / 4;
      if (cycle < 0.35) {
        swingOffset = -Math.PI / 3 + (cycle / 0.35) * (Math.PI / 10);
      } else if (cycle < 0.70) {
        const swingT = (cycle - 0.35) / 0.35;
        swingOffset = -Math.PI / 3 + swingT * (Math.PI * 0.75);
      } else {
        swingOffset = Math.PI * 0.42 - Math.sin((cycle - 0.70) * 16) * 0.12;
      }

      const toolAngle = baseAngle + swingOffset;

      ctx.save();
      const handDist = 7;
      const handX = charX + Math.cos(baseAngle) * handDist;
      const handY = charY + Math.sin(baseAngle) * handDist;
      ctx.translate(handX, handY);
      ctx.rotate(toolAngle);

      if (gather.nodeType === 'iron_ore') {
        ctx.fillStyle = '#8d6e63';
        ctx.fillRect(-2, -15, 3, 17);
        ctx.fillStyle = '#5d4037';
        ctx.fillRect(-2, -15, 1, 17);
        ctx.fillStyle = '#cfd8dc';
        ctx.fillRect(-8, -17, 16, 3);
        ctx.fillStyle = '#90a4ae';
        ctx.fillRect(-6, -18, 12, 2);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-8, -15, 2, 2);
        ctx.fillRect(6, -15, 2, 2);

        if (cycle >= 0.35 && cycle < 0.70) {
          // Stepped pixel swing smear
          ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
          ctx.fillRect(-10, -20, 4, 2);
          ctx.fillRect(-5, -22, 6, 2);
        }
      } else if (gather.nodeType === 'oak_wood') {
        ctx.fillStyle = '#5d4037';
        ctx.fillRect(-2, -16, 3, 18);
        ctx.fillStyle = '#78909c';
        ctx.fillRect(-1, -17, 8, 6);
        ctx.fillStyle = '#cfd8dc';
        ctx.fillRect(5, -18, 3, 8);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(8, -17, 1, 6);

        if (cycle >= 0.35 && cycle < 0.70) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
          ctx.fillRect(6, -21, 5, 2);
          ctx.fillRect(10, -18, 3, 3);
        }
      } else {
        // Moonstone extraction staff with pixel diamond tip (no smooth arc)
        ctx.fillStyle = '#4a148c';
        ctx.fillRect(-1, -18, 3, 20);
        ctx.fillStyle = '#00e5ff';
        ctx.fillRect(-2, -22, 5, 5);
        ctx.fillStyle = '#e1f5fe';
        ctx.fillRect(-1, -21, 3, 3);

        ctx.restore();
        ctx.save();
        ctx.strokeStyle = 'rgba(128, 216, 255, 0.85)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.lineDashOffset = -(now / 20) % 8;
        ctx.beginPath();
        ctx.moveTo(handX, handY);
        ctx.lineTo(targetX, targetY);
        ctx.stroke();
      }
      ctx.restore();

      // Arcade Gathering Progress Bar directly above Resource Node
      ctx.save();
      const barW = 56;
      const barH = 11;
      const barX = targetX - barW / 2;
      const barY = targetY - 26;

      ctx.fillStyle = 'rgba(11, 14, 20, 0.95)';
      ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);

      const themeColor = gather.nodeType === 'iron_ore' ? '#ff9800' : gather.nodeType === 'oak_wood' ? '#66bb6a' : '#00e5ff';
      ctx.strokeStyle = themeColor;
      ctx.lineWidth = 1;
      ctx.strokeRect(barX - 1, barY - 1, barW + 2, barH + 2);

      const fillW = Math.max(0, Math.round(barW * progress));
      ctx.fillStyle = themeColor;
      ctx.fillRect(barX, barY, fillW, barH);

      ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
      for (let s = 0; s < fillW; s += 6) {
        ctx.fillRect(barX + s, barY, 3, barH);
      }

      ctx.font = '5px "Press Start 2P"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const pct = Math.round(progress * 100);
      ctx.fillStyle = '#000000';
      ctx.fillText(`${pct}%`, targetX + 1, barY + barH / 2 + 1);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${pct}%`, targetX, barY + barH / 2);

      const actionTag = gather.nodeType === 'iron_ore' ? 'MINING' : gather.nodeType === 'oak_wood' ? 'CHOPPING' : 'EXTRACTING';
      const remMs = Math.max(0, gather.durationMs - (now - gather.startedAt));
      const remSec = (remMs / 1000).toFixed(1);

      ctx.font = '5px "Press Start 2P"';
      ctx.fillStyle = themeColor;
      ctx.fillText(`${actionTag} (${remSec}s)`, targetX, barY - 6);

      ctx.restore();
    }
  }

  private renderSpellProjectiles(now: number) {
    const ctx = this.ctx;
    for (const fx of this.activeSpellFx) {
      const progress = Math.min(1, fx.elapsedMs / fx.durationMs);

      if (fx.spellId === 'fireball') {
        const px = Math.round(fx.currentX * TILE_SIZE + 16);
        const py = Math.round(fx.currentY * TILE_SIZE + 14);
        ctx.save();
        ctx.fillStyle = '#bf360c';
        ctx.fillRect(px - 5, py - 5, 10, 10);
        ctx.fillStyle = '#ff6d00';
        ctx.fillRect(px - 4, py - 4, 8, 8);
        ctx.fillStyle = '#fff59d';
        ctx.fillRect(px - 2, py - 2, 4, 4);
        ctx.restore();
      } else if (fx.spellId === 'meteor') {
        // Falling blazing stone boulder + shrinking ground impact shadow
        const tx = Math.round(fx.targetX * TILE_SIZE + 16);
        const ty = Math.round(fx.targetY * TILE_SIZE + 16);
        const dropHeight = Math.round((1 - progress) * 140);
        const rockY = ty - dropHeight;

        ctx.save();
        // Ground target shadow grows darker/tighter as boulder nears impact
        const shadowW = Math.round(6 + progress * 14);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.fillRect(tx - shadowW / 2, ty - 2, shadowW, 5);
        ctx.strokeStyle = '#ff5252';
        ctx.lineWidth = 1;
        ctx.strokeRect(tx - 12, ty - 8, 24, 14);

        // Pixelated falling meteor boulder
        ctx.fillStyle = '#4e342e';
        ctx.fillRect(tx - 8, rockY - 8, 16, 16);
        ctx.fillStyle = '#ff5722';
        ctx.fillRect(tx - 6, rockY - 6, 12, 12);
        ctx.fillStyle = '#ffeb3b';
        ctx.fillRect(tx - 3, rockY - 3, 6, 6);
        ctx.restore();
      } else if (fx.spellId === 'frostnova') {
        // Outward shooting pixel ice splinters (no plain arc ball)
        const cx = fx.targetX * TILE_SIZE + 16;
        const cy = fx.targetY * TILE_SIZE + 16;
        const radiusPx = progress * fx.radius * TILE_SIZE;
        ctx.save();
        for (let i = 0; i < 12; i++) {
          const a = (Math.PI * 2 * i) / 12 + progress * 0.6;
          const sx = Math.round(cx + Math.cos(a) * radiusPx);
          const sy = Math.round(cy + Math.sin(a) * radiusPx);
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(a);
          ctx.fillStyle = i % 2 === 0 ? '#00e5ff' : '#e1f5fe';
          ctx.fillRect(-3, -1, 6, 3);
          ctx.restore();
        }
        ctx.restore();
      } else if (fx.spellId === 'restoration') {
        // Rising pixel lantern motes around healer (no arc ball)
        const cx = Math.round(fx.targetX * TILE_SIZE + 16);
        const cy = Math.round(fx.targetY * TILE_SIZE + 20);
        ctx.save();
        for (let i = 0; i < 6; i++) {
          const offsetX = Math.round(Math.sin(now / 160 + i * 1.1) * 10);
          const offsetY = Math.round(((progress * 26 + i * 5) % 24));
          ctx.fillStyle = i % 2 === 0 ? '#69f0ae' : '#fff9c4';
          ctx.fillRect(cx + offsetX, cy - offsetY, 3, 3);
        }
        ctx.restore();
      }
    }
  }

  private wrapChatText(text: string, maxWidth: number, maxLines: number): string[] {
    const ctx = this.ctx;
    const lines: string[] = [];
    let line = '';
    for (const word of text.split(' ')) {
      let candidate = line ? `${line} ${word}` : word;
      // Hard-break words that are wider than the bubble on their own.
      while (ctx.measureText(candidate).width > maxWidth && !line && candidate.length > 1) {
        let cut = candidate.length - 1;
        while (cut > 1 && ctx.measureText(candidate.slice(0, cut)).width > maxWidth) cut--;
        lines.push(candidate.slice(0, cut));
        candidate = candidate.slice(cut);
      }
      if (line && ctx.measureText(candidate).width > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
    if (lines.length > maxLines) {
      const kept = lines.slice(0, maxLines);
      kept[maxLines - 1] = `${kept[maxLines - 1].slice(0, -1)}…`;
      return kept;
    }
    return lines;
  }

  private renderChatBubbles(entities: Entity[], now: number) {
    if (this.chatBubbles.size === 0) return;
    const ctx = this.ctx;
    const byId = new Map(entities.map((ent) => [ent.id, ent]));
    ctx.save();
    ctx.font = '5px "Press Start 2P"';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    for (const [entityId, bubble] of this.chatBubbles) {
      const ent = byId.get(entityId);
      if (now >= bubble.expiresAt || !ent?.position) {
        if (now >= bubble.expiresAt) this.chatBubbles.delete(entityId);
        continue;
      }
      const mask = this.latencyMasks.getEntityVisualMaskState(ent);
      const anchorX = Math.round(mask.visualX * TILE_SIZE + 16);
      const anchorY = Math.round(mask.visualY * TILE_SIZE) - 7; // just above the name tag

      const lineHeight = 7;
      const padding = 3;
      const lines = this.wrapChatText(bubble.text, 84, 4);
      const textWidth = Math.max(...lines.map((l) => ctx.measureText(l).width));
      const boxW = Math.ceil(textWidth) + padding * 2;
      const boxH = lines.length * lineHeight + padding * 2 - 2;
      const boxX = anchorX - Math.round(boxW / 2);
      const boxY = anchorY - boxH - 4;

      const fadeIn = Math.min(1, (now - bubble.createdAt) / 120);
      const fadeOut = Math.min(1, (bubble.expiresAt - now) / 400);
      ctx.globalAlpha = Math.max(0, Math.min(fadeIn, fadeOut));

      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(boxX + 1, boxY + 1, boxW, boxH);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(boxX, boxY, boxW, boxH);
      // Tail
      ctx.fillRect(anchorX - 2, boxY + boxH, 4, 2);
      ctx.fillRect(anchorX - 1, boxY + boxH + 2, 2, 2);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1;
      ctx.strokeRect(boxX + 0.5, boxY + 0.5, boxW - 1, boxH - 1);

      ctx.fillStyle = '#0f172a';
      lines.forEach((l, i) => ctx.fillText(l, anchorX, boxY + padding + i * lineHeight));
    }
    ctx.restore();
    ctx.globalAlpha = 1.0;
  }

  private renderFloatingText() {
    const ctx = this.ctx;
    ctx.font = '7px "Press Start 2P"';
    ctx.textAlign = 'center';

    for (const ft of this.floatingTexts) {
      ctx.save();
      ctx.translate(ft.x, ft.y);
      ctx.scale(ft.scale, ft.scale);
      ctx.globalAlpha = ft.alpha;
      ctx.fillStyle = '#000000';
      ctx.fillText(ft.text, 1, 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1.0;
  }

  public screenToWorldTile(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const rawX = clientX - rect.left;
    const rawY = clientY - rect.top;

    const w = this.canvas.width;
    const h = this.canvas.height;

    const worldX = (rawX - w / 2) / this.zoom + this.cameraX;
    const worldY = (rawY - h / 2) / this.zoom + this.cameraY;

    const tileX = Math.floor(worldX / TILE_SIZE);
    const tileY = Math.floor(worldY / TILE_SIZE);

    return {
      x: Math.max(0, Math.min(MAP_WIDTH - 1, tileX)),
      y: Math.max(0, Math.min(MAP_HEIGHT - 1, tileY)),
    };
  }
}

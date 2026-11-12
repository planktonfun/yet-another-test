/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { TILE_SIZE, MAP_WIDTH, MAP_HEIGHT, type TileType, type ResourceNode, type Workstation } from '../../shared/domain/map.ts';
import { type Entity } from '../../shared/ecs/types.ts';
import { getPixelHumanSprite, getEnemySprite } from './pixelArtGenerator.ts';
import { SPELLS } from '../../shared/domain/spells.ts';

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

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  life: number;
  maxLife: number;
  alpha: number;
}

const MAX_PARTICLES = 256;

export class TileRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private particles: Particle[];
  private floatingTexts: FloatingText[] = [];
  private activeSpellFx: SpellVisualEffect[] = [];
  private nextTextId = 1;
  private nextFxId = 1;

  public cameraX = 15 * TILE_SIZE;
  public cameraY = 12 * TILE_SIZE;
  public zoom = 2.0; // Crisp 2x pixel scale
  public targetTileX = 0;
  public targetTileY = 0;

  // Screen shake
  public shakeTrauma = 0;

  // Time dilation & slow motion
  public timeScale = 1.0;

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

    // Pre-allocate zero-GC particle pool
    this.particles = new Array(MAX_PARTICLES);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles[i] = {
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        color: '#ffffff',
        size: 2,
        life: 0,
        maxLife: 1,
        alpha: 1,
      };
    }
  }

  public resize(width: number, height: number) {
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx.imageSmoothingEnabled = false;
  }

  public addCameraTrauma(amount: number) {
    this.shakeTrauma = Math.min(1.0, this.shakeTrauma + amount);
  }

  public spawnFloatingText(x: number, y: number, text: string, color = '#ffffff') {
    this.floatingTexts.push({
      id: this.nextTextId++,
      x: x * TILE_SIZE + 16,
      y: y * TILE_SIZE,
      text,
      color,
      alpha: 1.0,
      lifespan: 1.2,
      elapsed: 0,
      scale: 1.0,
    });
  }

  public spawnSpellEffect(spellId: string, sourceX: number, sourceY: number, targetX: number, targetY: number) {
    const def = SPELLS[spellId];
    if (!def) return;
    this.activeSpellFx.push({
      id: this.nextFxId++,
      spellId,
      sourceX,
      sourceY,
      targetX,
      targetY,
      startedAt: Date.now(),
      durationMs: spellId === 'fireball' ? 450 : spellId === 'meteor' ? 900 : 300,
      elapsedMs: 0,
      currentX: sourceX,
      currentY: sourceY,
      color: def.color,
      radius: def.radius,
    });
  }

  public spawnParticleBurst(x: number, y: number, count: number, color: string, speed = 60, size = 3) {
    let spawned = 0;
    for (let i = 0; i < MAX_PARTICLES && spawned < count; i++) {
      const p = this.particles[i];
      if (!p.active) {
        const angle = Math.random() * Math.PI * 2;
        const spd = (Math.random() * 0.7 + 0.3) * speed;
        p.active = true;
        p.x = x;
        p.y = y;
        p.vx = Math.cos(angle) * spd;
        p.vy = Math.sin(angle) * spd;
        p.color = color;
        p.size = size + Math.random() * 2;
        p.life = 0;
        p.maxLife = 0.4 + Math.random() * 0.4;
        p.alpha = 1.0;
        spawned++;
      }
    }
  }

  public update(dt: number, now: number) {
    const simDt = dt * this.timeScale;

    // Camera shake decay
    if (this.shakeTrauma > 0) {
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.2);
    }

    // Update particles
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (p.active) {
        p.life += simDt;
        if (p.life >= p.maxLife) {
          p.active = false;
        } else {
          p.x += p.vx * simDt;
          p.y += p.vy * simDt;
          p.alpha = 1.0 - (p.life / p.maxLife);
        }
      }
    }

    // Update floating combat texts
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.elapsed += simDt;
      ft.y -= simDt * 28;
      ft.alpha = Math.max(0, 1 - (ft.elapsed / ft.lifespan));
      if (ft.elapsed >= ft.lifespan) {
        this.floatingTexts.splice(i, 1);
      }
    }

    // Update spell visual effects with time dilation
    for (let i = this.activeSpellFx.length - 1; i >= 0; i--) {
      const fx = this.activeSpellFx[i];
      fx.elapsedMs += simDt * 1000;
      const progress = Math.min(1, fx.elapsedMs / fx.durationMs);

      fx.currentX = fx.sourceX + (fx.targetX - fx.sourceX) * progress;
      fx.currentY = fx.sourceY + (fx.targetY - fx.sourceY) * progress;

      // Trailing sparks
      if (Math.random() < 0.6) {
        this.spawnParticleBurst(
          fx.currentX * TILE_SIZE + 16,
          fx.currentY * TILE_SIZE + 16,
          2,
          fx.color,
          30 * this.timeScale,
          2
        );
      }

      if (progress >= 1) {
        // Impact detonation burst
        this.spawnParticleBurst(
          fx.targetX * TILE_SIZE + 16,
          fx.targetY * TILE_SIZE + 16,
          fx.spellId === 'meteor' ? 36 : 18,
          fx.color,
          90 * Math.max(0.5, this.timeScale),
          4
        );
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

    // Track focused player for camera
    const player = entities.find((e) => e.id === focusedPlayerId);
    if (player && player.position) {
      const targetCamX = player.position.x * TILE_SIZE + 16;
      const targetCamY = player.position.y * TILE_SIZE + 16;
      this.cameraX += (targetCamX - this.cameraX) * 0.12;
      this.cameraY += (targetCamY - this.cameraY) * 0.12;
    }

    // Camera shake calculation (trauma^2)
    const shakeOffset = this.shakeTrauma * this.shakeTrauma * 8;
    const shakeX = (Math.random() * 2 - 1) * shakeOffset;
    const shakeY = (Math.random() * 2 - 1) * shakeOffset;

    ctx.save();
    // Center camera
    ctx.translate(w / 2 + shakeX, h / 2 + shakeY);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-Math.round(this.cameraX), -Math.round(this.cameraY));

    // 1. Render Tiles
    this.renderTiles(tiles, now);

    // 2. Render Workstations & Resource Nodes
    this.renderMapObjects(resourceNodes, workstations, entities, now);

    // 3. Render Target Cursor Reticle
    this.renderTargetReticle();

    // 4. Render Spell Casting Circles on Ground
    this.renderCastingRuneCircles(entities, now);

    // 4b. Render Authoritative Server Ghost & Netcode Tether
    this.renderServerGhost(player, now);

    // 5. Render Entities (sorted by Y for correct 2.5D depth)
    const sortedEntities = [...entities].sort((a, b) => {
      const ay = a.position ? a.position.y : 0;
      const by = b.position ? b.position.y : 0;
      return ay - by;
    });

    for (const ent of sortedEntities) {
      this.renderEntity(ent, focusedPlayerId, now);
    }

    // 5b. Render Gathering & Mining Tool Animations, Progress Bars, and Impact Sparks
    this.renderGatheringActions(entities, resourceNodes, now);

    // 6. Render In-Flight Spell FX
    this.renderSpellProjectiles(now);

    // 7. Render Particles
    this.renderParticles();

    // 8. Render Floating Combat Text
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
            // High castle stone wall
            ctx.fillStyle = '#263238';
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
            ctx.fillStyle = '#37474f';
            ctx.fillRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 8);
            ctx.fillStyle = '#1e272c';
            ctx.fillRect(px, py + TILE_SIZE - 4, TILE_SIZE, 4);
            break;

          case 'cobble':
            // Dark cobblestone plaza
            ctx.fillStyle = '#1c222d';
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
            ctx.fillStyle = '#2d3748';
            ctx.fillRect(px + 3, py + 3, 11, 10);
            ctx.fillRect(px + 17, py + 5, 12, 9);
            ctx.fillRect(px + 6, py + 18, 14, 10);
            break;

          case 'grass':
            // Retro mossy grass
            ctx.fillStyle = '#1e382b';
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
            // Subtle tufts
            ctx.fillStyle = '#2d533f';
            if ((x + y * 7) % 5 === 0) {
              ctx.fillRect(px + 6, py + 8, 3, 4);
              ctx.fillRect(px + 18, py + 20, 2, 3);
            }
            break;

          case 'dirt':
            // Earthy gravel around crystal grove
            ctx.fillStyle = '#3e2723';
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
            ctx.fillStyle = '#4e342e';
            ctx.fillRect(px + 4, py + 4, 8, 6);
            ctx.fillRect(px + 16, py + 14, 10, 8);
            break;

          case 'water':
            // Animated planar water
            ctx.fillStyle = '#0d47a1';
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
            ctx.fillStyle = waterAnim > 0.5 ? '#1976d2' : '#1565c0';
            ctx.fillRect(px + 4, py + Math.floor(waterAnim * 6) + 4, 12, 3);
            ctx.fillRect(px + 16, py + Math.floor((1 - waterAnim) * 8) + 14, 10, 3);
            break;

          case 'wood_plank':
            // Bridge or forge timber floor
            ctx.fillStyle = '#4e342e';
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
            ctx.fillStyle = '#5d4037';
            ctx.fillRect(px + 1, py + 1, TILE_SIZE - 2, 7);
            ctx.fillRect(px + 1, py + 9, TILE_SIZE - 2, 7);
            ctx.fillRect(px + 1, py + 17, TILE_SIZE - 2, 7);
            ctx.fillRect(px + 1, py + 25, TILE_SIZE - 2, 6);
            break;
        }

        // Subtle grid seam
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
        // The Grand Forge Anvil & Flaming Hearth
        ctx.fillStyle = '#263238';
        ctx.fillRect(px + 4, py + 12, 24, 16);
        ctx.fillStyle = '#78909c';
        ctx.fillRect(px + 8, py + 6, 16, 8); // Anvil top

        // Animated Forge Fire
        const fireH = 6 + Math.sin(now / 150) * 3;
        ctx.fillStyle = '#ff5722';
        ctx.fillRect(px + 10, py - fireH + 4, 12, fireH);
        ctx.fillStyle = '#ffeb3b';
        ctx.fillRect(px + 13, py - fireH + 6, 6, fireH * 0.7);

        // Label
        ctx.fillStyle = '#ffd54f';
        ctx.font = '7px "Press Start 2P"';
        ctx.textAlign = 'center';
        ctx.fillText('FORGE', px + 16, py - 6);
      } else if (ws.type === 'alchemy') {
        // Alchemy Table with glowing beaker
        ctx.fillStyle = '#4e342e';
        ctx.fillRect(px + 4, py + 10, 24, 18);
        ctx.fillStyle = '#00e5ff';
        ctx.beginPath();
        ctx.arc(px + 16, py + 10, 5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#80d8ff';
        ctx.font = '7px "Press Start 2P"';
        ctx.textAlign = 'center';
        ctx.fillText('ALCHEMY', px + 16, py - 4);
      }
    }

    // Render Resource Nodes
    for (const node of resourceNodes) {
      // Check if any entity is actively striking this node
      let isNodeBeingStruck = false;
      for (const ent of entities) {
        if (ent.activeGather?.nodeId === node.id) {
          const prog = Math.min(1, Math.max(0, (now - ent.activeGather.startedAt) / ent.activeGather.durationMs));
          const cycle = (prog * 3) % 1.0;
          if (cycle >= 0.60 && cycle <= 0.82) {
            isNodeBeingStruck = true;
          }
          break;
        }
      }

      const shakeOffset = isNodeBeingStruck ? Math.round((Math.random() * 2 - 1) * 2) : 0;
      const px = node.x * TILE_SIZE + shakeOffset;
      const py = node.y * TILE_SIZE + shakeOffset;
      const isDepleted = now < (node.lastHarvestTimestamp + node.respawnTimeMs);

      if (node.type === 'iron_ore') {
        // Rock crag
        ctx.fillStyle = isDepleted ? '#37474f' : '#607d8b';
        ctx.beginPath();
        ctx.ellipse(px + 16, py + 20, 13, 9, 0, 0, Math.PI * 2);
        ctx.fill();

        if (!isDepleted) {
          // Iron metallic veins
          ctx.fillStyle = '#eceff1';
          ctx.fillRect(px + 9, py + 16, 5, 4);
          ctx.fillRect(px + 17, py + 13, 6, 5);
          ctx.fillRect(px + 14, py + 21, 7, 3);
        }
      } else if (node.type === 'oak_wood') {
        // Ancient Oak Tree
        ctx.fillStyle = '#5d4037';
        ctx.fillRect(px + 12, py + 14, 8, 16); // Trunk

        // Foliage canopy
        ctx.fillStyle = isDepleted ? '#33691e' : '#2e7d32';
        ctx.beginPath();
        ctx.arc(px + 16, py + 8, isDepleted ? 10 : 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#43a047';
        ctx.beginPath();
        ctx.arc(px + 13, py + 5, 7, 0, Math.PI * 2);
        ctx.fill();
      } else if (node.type === 'moonstone') {
        // Moonstone Crystal Spire
        const pulse = Math.sin(now / 300) * 0.2 + 0.8;
        ctx.fillStyle = isDepleted ? '#37474f' : `rgba(41, 182, 246, ${pulse})`;

        // Crystal spire polygon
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

    // Reticle corner pips
    ctx.fillStyle = '#00e5ff';
    ctx.fillRect(px, py, 4, 4);
    ctx.fillRect(px + TILE_SIZE - 4, py, 4, 4);
    ctx.fillRect(px, py + TILE_SIZE - 4, 4, 4);
    ctx.fillRect(px + TILE_SIZE - 4, py + TILE_SIZE - 4, 4, 4);
  }

  private renderCastingRuneCircles(entities: Entity[], now: number) {
    const ctx = this.ctx;
    for (const ent of entities) {
      if (!ent.spellbook?.activeCast || !ent.position) continue;
      const cast = ent.spellbook.activeCast;
      const def = SPELLS[cast.spellId];
      if (!def) continue;

      const px = ent.position.x * TILE_SIZE + 16;
      const py = ent.position.y * TILE_SIZE + 20;
      const progress = Math.min(1, (now - cast.startedAt) / cast.castDurationMs);

      // Rotating incantation magic circle on the ground
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate((now / 400) % (Math.PI * 2));

      ctx.strokeStyle = def.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, Math.PI * 2);
      ctx.stroke();

      // Inner rune ring
      ctx.strokeStyle = def.glowColor;
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2 * progress);
      ctx.stroke();

      // Runic glyphs around circle
      ctx.fillStyle = def.color;
      ctx.font = '8px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(def.runeSymbol, 14, 0);
      ctx.fillText(def.runeSymbol, -14, 0);
      ctx.fillText(def.runeSymbol, 0, 14);
      ctx.fillText(def.runeSymbol, 0, -14);

      ctx.restore();
    }
  }

  private renderServerGhost(player: Entity | undefined, now: number) {
    if (!this.showServerGhost || !this.serverGhost || !player?.position) return;
    const ctx = this.ctx;

    // GHOST IS AT THE COMMITTED FINAL STATE!
    const fx = this.serverGhost.finalStateX;
    const fy = this.serverGhost.finalStateY;
    const gx = Math.round(fx * TILE_SIZE + 8);
    const gy = Math.round(fy * TILE_SIZE + 6);
    const px = Math.round(player.position.x * TILE_SIZE + 8);
    const py = Math.round(player.position.y * TILE_SIZE + 6);

    const distTiles = Math.hypot(player.position.x - fx, player.position.y - fy);

    // 1. Destination Runic Circle on Ground at the FINAL COMMITTED STATE
    ctx.save();
    const runePulse = Math.sin(now / 250) * 0.15 + 0.85;
    ctx.translate(gx + 8, gy + 18);

    // Outer rotating rune ring
    ctx.save();
    ctx.rotate((now / 1200) % (Math.PI * 2));
    ctx.strokeStyle = `rgba(0, 229, 255, ${0.4 * runePulse})`;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Inner glowing ring
    ctx.strokeStyle = `rgba(255, 215, 64, ${0.7 * runePulse})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.stroke();

    // Center rune diamond
    ctx.fillStyle = `rgba(0, 229, 255, ${0.6 * runePulse})`;
    ctx.fillRect(-2, -2, 4, 4);
    ctx.restore();

    // 2. Trajectory Flight Path Line from Animating Player to the Final State Ghost
    if (distTiles > 0.05) {
      ctx.save();
      // Glowing path line
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.4)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(px + 8, py + 12);
      ctx.lineTo(gx + 8, gy + 12);
      ctx.stroke();

      // Sharp dashed laser vector with marching animation
      ctx.strokeStyle = '#00e5ff';
      ctx.lineWidth = 1.5;
      const dashOffset = (now / 35) % 8;
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = -dashOffset;
      ctx.beginPath();
      ctx.moveTo(px + 8, py + 12);
      ctx.lineTo(gx + 8, gy + 12);
      ctx.stroke();

      // Traveling energy pulse dot along trajectory toward the ghost
      const pulseT = (now / 600) % 1.0;
      const pulseX = (px + 8) + (gx - px) * pulseT;
      const pulseY = (py + 12) + (gy - py) * pulseT;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(pulseX, pulseY, 3, 0, Math.PI * 2);
      ctx.fill();

      // Trajectory information badge at midpoint
      const midX = (px + gx) / 2 + 8;
      const midY = (py + gy) / 2 + 10;
      ctx.fillStyle = 'rgba(11, 14, 20, 0.88)';
      ctx.fillRect(midX - 44, midY - 7, 88, 14);
      ctx.strokeStyle = '#00e5ff';
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      ctx.strokeRect(midX - 44, midY - 7, 88, 14);

      ctx.font = '5px "Press Start 2P"';
      ctx.fillStyle = '#00e5ff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`Δ ${distTiles.toFixed(1)}t · Animate Later`, midX, midY);
      ctx.restore();
    }

    // 3. Render the Translucent Ethereal Ghost Sprite AT THE FINAL STATE
    ctx.save();
    ctx.globalAlpha = 0.65;

    // Celestial aura behind the ghost
    const auraPulse = Math.sin(now / 300) * 0.15 + 0.35;
    ctx.fillStyle = `rgba(0, 229, 255, ${auraPulse})`;
    ctx.beginPath();
    ctx.ellipse(gx + 8, gy + 10, 11, 13, 0, 0, Math.PI * 2);
    ctx.fill();

    const ghostSprite = getPixelHumanSprite({
      classType: player.appearance?.classType || 'mage',
      skinTone: 0,
      hairStyle: 1,
      hairColor: 4,
      outfitColor: 4, // Ethereal purple/cyan spectral garb
      dir: this.serverGhost.dir,
      frame: 0, // Ghost stands at final state
      isCasting: this.serverGhost.isCasting,
      isHit: false,
    });
    ctx.drawImage(ghostSprite, gx, gy);

    // 4. Overhead Badge: 👻 GHOST: FINAL STATE (X, Y)
    ctx.font = '5px "Press Start 2P"';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#00e5ff';
    ctx.fillText(`👻 GHOST: FINAL STATE (${fx}, ${fy})`, gx + 8, gy - 12);

    ctx.font = '4px "Press Start 2P"';
    ctx.fillStyle = distTiles > 0.05 ? '#ffd54f' : '#69f0ae';
    ctx.fillText(distTiles > 0.05 ? 'COMMITTED DESTINATION' : '✓ COMMITTED & ARRIVED', gx + 8, gy - 5);

    // 5. If casting a spell, also render the spell's destination impact rune
    if (this.serverGhost.isCasting && this.serverGhost.castTargetX !== undefined && this.serverGhost.castTargetY !== undefined) {
      const tx = Math.round(this.serverGhost.castTargetX * TILE_SIZE + 16);
      const ty = Math.round(this.serverGhost.castTargetY * TILE_SIZE + 16);

      ctx.save();
      ctx.strokeStyle = '#ff5252';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(tx, ty, 16, 0, Math.PI * 2);
      ctx.stroke();

      ctx.font = '5px "Press Start 2P"';
      ctx.fillStyle = '#ff5252';
      ctx.textAlign = 'center';
      ctx.fillText('SPELL IMPACT TARGET', tx, ty - 18);
      ctx.restore();
    }

    ctx.restore();
  }

  private renderEntity(ent: Entity, focusedPlayerId: number, now: number) {
    const ctx = this.ctx;
    if (!ent.position) return;

    const screenX = Math.round(ent.position.x * TILE_SIZE + 8);
    const screenY = Math.round(ent.position.y * TILE_SIZE + 6);
    const isFocused = ent.id === focusedPlayerId;

    // Determine animation frame & stances
    const walkFrame = ent.position.moving ? Math.floor((now / 160) % 4) : 0;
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

    // Sprite drawing
    if (ent.combat?.isEnemy) {
      const enemySprite = getEnemySprite(ent.combat.enemyType || 'dummy', false);
      ctx.drawImage(enemySprite, screenX, screenY);
    } else {
      // Pixel Human Character
      const humanSprite = getPixelHumanSprite({
        classType: ent.appearance?.classType || 'mage',
        skinTone: ent.appearance?.skinTone ?? 1,
        hairStyle: ent.appearance?.hairStyle ?? 1,
        hairColor: ent.appearance?.hairColor ?? 2,
        outfitColor: ent.appearance?.outfitColor ?? 3,
        dir: ent.position.dir,
        frame: walkFrame,
        isCasting,
        isHit: false,
        isGathering,
        gatherTool,
        gatherStrikePhase,
      });
      ctx.drawImage(humanSprite, screenX, screenY);
    }

    // Name and Title Tag
    const name = ent.appearance?.name || (ent.combat?.enemyType ? ent.combat.enemyType.toUpperCase() : `Entity #${ent.id}`);
    ctx.font = isFocused ? '6px "Press Start 2P"' : '5px "Press Start 2P"';
    ctx.textAlign = 'center';
    ctx.fillStyle = isFocused ? '#ffeb3b' : ent.combat?.isEnemy ? '#ff5252' : '#e0e0e0';
    ctx.fillText(name, screenX + 8, screenY - 6);

    // Health Bar
    if (ent.health) {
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
    if (isFocused && ent.mana) {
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

  private renderGatheringActions(entities: Entity[], resourceNodes: ResourceNode[], now: number) {
    const ctx = this.ctx;

    for (const ent of entities) {
      if (!ent.activeGather || !ent.position) continue;
      const gather = ent.activeGather;
      const progress = Math.min(1, Math.max(0, (now - gather.startedAt) / gather.durationMs));
      const cycle = (progress * 3) % 1.0; // 3 distinct energetic strikes per gather action

      const charX = Math.round(ent.position.x * TILE_SIZE + 16);
      const charY = Math.round(ent.position.y * TILE_SIZE + 16);
      const targetX = Math.round(gather.targetX * TILE_SIZE + 16);
      const targetY = Math.round(gather.targetY * TILE_SIZE + 16);

      // Angle toward the resource node
      const baseAngle = Math.atan2(targetY - charY, targetX - charX);

      // Swing rotation arc calculation:
      // cycle < 0.35: Windup (tool lifted high behind shoulder: -50 deg)
      // 0.35 <= cycle < 0.70: Power downswing arc (+80 deg forward)
      // cycle >= 0.70: Impact & recoil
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

      // Draw Tool at character hand
      ctx.save();
      const handDist = 7;
      const handX = charX + Math.cos(baseAngle) * handDist;
      const handY = charY + Math.sin(baseAngle) * handDist;
      ctx.translate(handX, handY);
      ctx.rotate(toolAngle);

      if (gather.nodeType === 'iron_ore') {
        // --- Steel Mining Pickaxe ---
        // Wooden Shaft
        ctx.fillStyle = '#8d6e63';
        ctx.fillRect(-2, -15, 3, 17);
        ctx.fillStyle = '#5d4037';
        ctx.fillRect(-2, -15, 1, 17);

        // Steel Pick Head (curved double point)
        ctx.fillStyle = '#cfd8dc';
        ctx.fillRect(-8, -17, 16, 3);
        ctx.fillStyle = '#90a4ae';
        ctx.fillRect(-6, -18, 12, 2);
        // Sharp points
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-8, -15, 2, 2);
        ctx.fillRect(6, -15, 2, 2);

        // Motion trail during power swing
        if (cycle >= 0.35 && cycle < 0.70) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(0, 0, 19, -Math.PI / 3, Math.PI / 3);
          ctx.stroke();
        }
      } else if (gather.nodeType === 'oak_wood') {
        // --- Lumberjack Greataxe ---
        // Sturdy Ash Haft
        ctx.fillStyle = '#5d4037';
        ctx.fillRect(-2, -16, 3, 18);

        // Heavy Crescent Axe Head
        ctx.fillStyle = '#78909c';
        ctx.fillRect(-1, -17, 8, 6);
        ctx.fillStyle = '#cfd8dc';
        ctx.fillRect(5, -18, 3, 8);
        ctx.fillStyle = '#ffffff'; // Gleaming cutting edge
        ctx.fillRect(8, -17, 1, 6);

        // Motion trail during swing
        if (cycle >= 0.35 && cycle < 0.70) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, 19, -Math.PI / 3, Math.PI / 3);
          ctx.stroke();
        }
      } else {
        // --- Arcane Moonstone Siphon Staff ---
        ctx.fillStyle = '#4a148c';
        ctx.fillRect(-1, -18, 3, 20);

        // Glowing Moon Crystal Tip
        const crystalPulse = Math.sin(now / 100) * 0.2 + 0.8;
        ctx.fillStyle = `rgba(0, 229, 255, ${crystalPulse})`;
        ctx.beginPath();
        ctx.arc(0, -19, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e1f5fe';
        ctx.beginPath();
        ctx.arc(0, -19, 2, 0, Math.PI * 2);
        ctx.fill();

        // Channelling beam from staff to crystal
        ctx.restore();
        ctx.save();
        ctx.strokeStyle = `rgba(0, 229, 255, ${crystalPulse * 0.8})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.lineDashOffset = -(now / 20) % 8;
        ctx.beginPath();
        ctx.moveTo(handX, handY);
        ctx.lineTo(targetX, targetY);
        ctx.stroke();
        ctx.restore();
        ctx.save();
      }

      ctx.restore();

      // Impact Sparks at contact point
      if (cycle >= 0.65 && cycle <= 0.78) {
        ctx.save();
        ctx.fillStyle = gather.nodeType === 'iron_ore' ? '#ffd54f' : gather.nodeType === 'oak_wood' ? '#d7ccc8' : '#00e5ff';
        ctx.beginPath();
        ctx.arc(targetX + (Math.random() * 8 - 4), targetY + (Math.random() * 8 - 4), 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // --- Arcade Gathering Progress Bar directly above Resource Node ---
      ctx.save();
      const barW = 56;
      const barH = 11;
      const barX = targetX - barW / 2;
      const barY = targetY - 26;

      // Dark translucent backing plate with drop shadow
      ctx.fillStyle = 'rgba(11, 14, 20, 0.95)';
      ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);

      // Border matching resource theme
      const themeColor = gather.nodeType === 'iron_ore' ? '#ff9800' : gather.nodeType === 'oak_wood' ? '#66bb6a' : '#00e5ff';
      ctx.strokeStyle = themeColor;
      ctx.lineWidth = 1;
      ctx.strokeRect(barX - 1, barY - 1, barW + 2, barH + 2);

      // Progress Fill
      const fillW = Math.max(0, Math.round(barW * progress));
      ctx.fillStyle = themeColor;
      ctx.fillRect(barX, barY, fillW, barH);

      // Diagonal striping inside progress bar
      ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
      for (let s = 0; s < fillW; s += 6) {
        ctx.fillRect(barX + s, barY, 3, barH);
      }

      // Percentage & Seconds text
      ctx.font = '5px "Press Start 2P"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const pct = Math.round(progress * 100);
      ctx.fillStyle = '#000000';
      ctx.fillText(`${pct}%`, targetX + 1, barY + barH / 2 + 1);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${pct}%`, targetX, barY + barH / 2);

      // Overhead action tag (e.g. ⛏️ MINING)
      const actionTag = gather.nodeType === 'iron_ore' ? '⛏️ MINING' : gather.nodeType === 'oak_wood' ? '🪓 CHOPPING' : '💎 EXTRACTING';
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
      const px = fx.currentX * TILE_SIZE + 16;
      const py = fx.currentY * TILE_SIZE + 16;

      ctx.fillStyle = fx.color;
      ctx.beginPath();
      ctx.arc(px, py, fx.spellId === 'meteor' ? 10 : 6, 0, Math.PI * 2);
      ctx.fill();

      // Outer glow
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  private renderParticles() {
    const ctx = this.ctx;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (p.active) {
        ctx.fillStyle = p.color;
        ctx.globalAlpha = p.alpha;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      }
    }
    ctx.globalAlpha = 1.0;
  }

  private renderFloatingText() {
    const ctx = this.ctx;
    ctx.font = '7px "Press Start 2P"';
    ctx.textAlign = 'center';

    for (const ft of this.floatingTexts) {
      ctx.globalAlpha = ft.alpha;
      ctx.fillStyle = '#000000';
      ctx.fillText(ft.text, ft.x + 1, ft.y + 1); // Drop shadow
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1.0;
  }

  /**
   * Translates client pointer coordinates (e.g. mouse click) into tile grid coordinates
   */
  public screenToWorldTile(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const rawX = clientX - rect.left;
    const rawY = clientY - rect.top;

    const w = this.canvas.width;
    const h = this.canvas.height;

    // Invert camera transforms:
    // Screen = (World - Camera) * zoom + Center
    // World = (Screen - Center) / zoom + Camera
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

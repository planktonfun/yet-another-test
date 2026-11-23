/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { TILE_SIZE } from '../../shared/domain/map.ts';
import { SPELLS } from '../../shared/domain/spells.ts';
import { type Direction, type Entity } from '../../shared/ecs/types.ts';

export type ParticleKind = 'debris' | 'smoke' | 'spark' | 'dust' | 'ember' | 'shard' | 'steam';
export type SpritePose = 'idle' | 'windup' | 'brace' | 'strike' | 'ragdoll';

export interface TypedParticle {
  active: boolean;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  groundY: number;
  color: string;
  size: number;
  life: number;
  maxLife: number;
  alpha: number;
  bounced: boolean;
}

export interface SpellTracer {
  id: number;
  entityId: number;
  spellId: string;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  elapsedMs: number;
  durationMs: number;
  color: string;
  handedOff: boolean;
}

export interface BlinkPortalFx {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  elapsedMs: number;
  durationMs: number;
}

export interface RagdollState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  z: number;
  vz: number;
  rotation: number;
  targetRotation: number;
  elapsedMs: number;
  weaponType: 'sword' | 'staff' | 'hammer' | 'dagger';
  weaponX: number;
  weaponY: number;
  weaponAngle: number;
  skidEmitted: boolean;
}

export interface LootChestFx {
  id: number;
  targetEntityId?: number;
  itemId?: string;
  x: number;
  y: number;
  label: string;
  color: string;
  elapsedMs: number;
  durationMs: number;
  holdMs: number;
  revealed: boolean;
}

export interface HoverLootFx {
  id: number;
  targetEntityId: number;
  itemId: string;
  label: string;
  color: string;
  x: number;
  y: number;
  startX: number;
  startY: number;
  scatterX: number;
  scatterY: number;
  z: number;
  elapsedMs: number;
  popMs: number;
  hoverMs: number;
  flyMs: number;
  collected: boolean;
}

export interface OptimisticAction {
  type: 'move' | 'cast_spell' | 'gather' | 'till' | 'water' | 'plant' | 'harvest';
  entityId: number;
  x: number;
  y: number;
  targetX?: number;
  targetY?: number;
  dir?: Direction;
  spellId?: string;
}

export interface EntityVisualMaskState {
  visualX: number;
  visualY: number;
  rubberBandDelta: number;
  poseOverride?: SpritePose;
  hitstopFrozen: boolean;
  hitstopJitterX: number;
  ragdoll?: RagdollState;
}

const MAX_TYPED_PARTICLES = 320;

export function getWindupDurationMs(baseCastMs: number, pingMs: number): number {
  if (baseCastMs > 0) {
    return baseCastMs + Math.round(pingMs * 0.35);
  }
  return Math.max(130, 95 + Math.round(pingMs * 0.65));
}

export function getStartupDurationMs(pingMs: number): number {
  return Math.min(260, 45 + Math.round(pingMs * 0.45));
}

export function getHitstopDurationMs(pingMs: number, isCritical: boolean): number {
  return (isCritical ? 85 : 55) + Math.round(pingMs * 0.16);
}

export function getLootRollDurationMs(pingMs: number): number {
  return Math.max(460, 340 + Math.round(pingMs * 1.4));
}

export function getRubberBandBlendRate(pingMs: number): number {
  return Math.max(6.5, 22 - pingMs * 0.045);
}

export class LatencyMaskController {
  private readonly hitstops = new Map<number, { remainingMs: number; totalMs: number; isCritical: boolean }>();
  private readonly windups = new Map<number, { elapsedMs: number; durationMs: number; color: string; spellId?: string }>();
  private readonly startups = new Map<number, { elapsedMs: number; durationMs: number; dir: Direction }>();
  private readonly visualPositions = new Map<number, { x: number; y: number; prevMoving: boolean; prevDir: Direction }>();
  private readonly ragdolls = new Map<number, RagdollState>();
  private readonly tracers: SpellTracer[] = [];
  private readonly portals: BlinkPortalFx[] = [];
  private readonly lootChests: LootChestFx[] = [];
  private readonly hoverLoots: HoverLootFx[] = [];
  private readonly particles: TypedParticle[];

  private nextTracerId = 1;
  private nextChestId = 1;
  private nextLootId = 1;
  private simTimeMs = 0;

  public onLootReveal?: (chest: LootChestFx) => void;
  public onLootCollected?: (loot: HoverLootFx) => void;

  constructor() {
    this.particles = new Array(MAX_TYPED_PARTICLES);
    for (let i = 0; i < MAX_TYPED_PARTICLES; i++) {
      this.particles[i] = {
        active: false,
        kind: 'dust',
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        groundY: 0,
        color: '#ffffff',
        size: 2,
        life: 0,
        maxLife: 1,
        alpha: 1,
        bounced: false,
      };
    }
  }

  public getSimTimeMs(): number {
    return this.simTimeMs;
  }

  public triggerOptimisticAction(action: OptimisticAction, pingMs: number) {
    if (action.type === 'move') {
      const dir = action.dir ?? 'down';
      const existingStartup = this.startups.get(action.entityId);
      if (!existingStartup) {
        this.startups.set(action.entityId, {
          elapsedMs: 0,
          durationMs: getStartupDurationMs(pingMs),
          dir,
        });
        this.emitTurnDust(action.x * TILE_SIZE + 16, action.y * TILE_SIZE + 24, dir);
      }
      // Interrupt stationary windup on move
      this.windups.delete(action.entityId);
    } else if (action.type === 'cast_spell' && action.spellId) {
      const def = SPELLS[action.spellId];
      if (!def) return;
      const windupDuration = getWindupDurationMs(def.castDurationMs, pingMs);
      this.windups.set(action.entityId, {
        elapsedMs: 0,
        durationMs: windupDuration,
        color: def.color,
        spellId: def.id,
      });

      const tx = action.targetX ?? action.x;
      const ty = action.targetY ?? action.y;
      if (def.id === 'blink') {
        this.triggerBlinkPortal(action.entityId, action.x, action.y, tx, ty, pingMs);
      } else {
        // Immediate client fake tracer to mask command RTT
        this.tracers.push({
          id: this.nextTracerId++,
          entityId: action.entityId,
          spellId: def.id,
          startX: action.x,
          startY: action.y,
          targetX: tx,
          targetY: ty,
          elapsedMs: 0,
          durationMs: Math.max(220, pingMs + 140),
          color: def.color,
          handedOff: false,
        });
      }
    } else if (action.type === 'gather') {
      this.windups.set(action.entityId, {
        elapsedMs: 0,
        durationMs: getWindupDurationMs(0, pingMs),
        color: '#ffd54f',
      });
    }
  }

  public triggerWindup(entityId: number, color: string, baseDurationMs: number, pingMs: number, spellId?: string) {
    const existing = this.windups.get(entityId);
    const durationMs = getWindupDurationMs(baseDurationMs, pingMs);
    if (existing && existing.spellId === spellId && existing.elapsedMs < durationMs * 0.85) {
      return;
    }
    this.windups.set(entityId, {
      elapsedMs: 0,
      durationMs,
      color,
      spellId,
    });
  }

  public triggerHitstop(entityId: number, pingMs: number, isCritical: boolean) {
    const totalMs = getHitstopDurationMs(pingMs, isCritical);
    this.hitstops.set(entityId, {
      remainingMs: totalMs,
      totalMs,
      isCritical,
    });
  }

  public adoptServerSpell(spellId: string, entityId: number, startX: number, startY: number, targetX: number, targetY: number, pingMs: number) {
    for (const tracer of this.tracers) {
      if (tracer.entityId === entityId && tracer.spellId === spellId && !tracer.handedOff) {
        tracer.handedOff = true;
        break;
      }
    }
    if (spellId === 'blink') {
      const alreadyActive = this.portals.some(
        (p) => Math.hypot(p.toX - targetX, p.toY - targetY) < 0.5 && p.elapsedMs < p.durationMs * 0.75
      );
      if (!alreadyActive) {
        this.triggerBlinkPortal(entityId, startX, startY, targetX, targetY, pingMs);
      }
    }
  }

  public triggerBlinkPortal(entityId: number, fromX: number, fromY: number, toX: number, toY: number, pingMs: number) {
    const durationMs = Math.max(420, 320 + Math.round(pingMs * 0.9));
    this.portals.push({
      fromX,
      fromY,
      toX,
      toY,
      elapsedMs: 0,
      durationMs,
    });
    // Snap visual position cleanly to arrival portal so entity emerges from the doorway
    const vis = this.visualPositions.get(entityId);
    if (vis) {
      vis.x = toX;
      vis.y = toY;
    }
    // Emit aether ash at departure & arrival
    this.emitTypedParticles('ember', fromX * TILE_SIZE + 16, fromY * TILE_SIZE + 16, 12, '#b388ff', 48, 2);
    this.emitTypedParticles('spark', toX * TILE_SIZE + 16, toY * TILE_SIZE + 16, 12, '#e1bee7', 55, 2);
  }

  public triggerRagdoll(
    entityId: number,
    x: number,
    y: number,
    sourceX?: number,
    sourceY?: number,
    weaponType: 'sword' | 'staff' | 'hammer' | 'dagger' = 'sword'
  ) {
    this.windups.delete(entityId);
    this.startups.delete(entityId);

    let dirX = 1;
    let dirY = -0.35;
    if (sourceX !== undefined && sourceY !== undefined) {
      const dx = x - sourceX;
      const dy = y - sourceY;
      const len = Math.hypot(dx, dy);
      if (len > 0.05) {
        dirX = dx / len;
        dirY = dy / len;
      }
    }
    const knockSpeed = 2.6;
    const sign = dirX >= 0 ? 1 : -1;

    this.ragdolls.set(entityId, {
      x,
      y,
      vx: dirX * knockSpeed,
      vy: dirY * knockSpeed,
      z: 0.05,
      vz: 3.4,
      rotation: 0,
      targetRotation: sign * (Math.PI / 2),
      elapsedMs: 0,
      weaponType,
      weaponX: x - dirX * 0.25,
      weaponY: y + 0.15,
      weaponAngle: sign * 0.9,
      skidEmitted: false,
    });

    this.emitTypedParticles('dust', x * TILE_SIZE + 16, y * TILE_SIZE + 22, 10, '#8d6e63', 55, 3);
    this.emitTypedParticles('debris', x * TILE_SIZE + 16, y * TILE_SIZE + 16, 8, '#b0bec5', 75, 2);
  }

  public clearRagdoll(entityId: number, x: number, y: number) {
    this.ragdolls.delete(entityId);
    this.hitstops.delete(entityId);
    const vis = this.visualPositions.get(entityId);
    if (vis) {
      vis.x = x;
      vis.y = y;
    }
    this.emitTypedParticles('steam', x * TILE_SIZE + 16, y * TILE_SIZE + 20, 14, '#e0f7fa', 42, 3);
    this.emitTypedParticles('ember', x * TILE_SIZE + 16, y * TILE_SIZE + 18, 10, '#ffd54f', 50, 2);
  }

  public spawnLootChest(
    x: number,
    y: number,
    label: string,
    color: string,
    pingMs: number,
    targetEntityId?: number,
    itemId?: string
  ) {
    this.lootChests.push({
      id: this.nextChestId++,
      targetEntityId,
      itemId,
      x,
      y,
      label,
      color,
      elapsedMs: 0,
      durationMs: Math.max(240, 180 + Math.round(pingMs * 0.7)),
      holdMs: 550,
      revealed: false,
    });
  }

  public spawnHoverLoot(opts: {
    targetEntityId: number;
    itemId: string;
    x: number;
    y: number;
    label: string;
    color: string;
    scatterAngle?: number;
  }) {
    const angle = opts.scatterAngle ?? (Math.random() * Math.PI * 2);
    const scatterDist = 0.45 + Math.random() * 0.25;
    this.hoverLoots.push({
      id: this.nextLootId++,
      targetEntityId: opts.targetEntityId,
      itemId: opts.itemId,
      label: opts.label,
      color: opts.color,
      x: opts.x,
      y: opts.y,
      startX: opts.x,
      startY: opts.y,
      scatterX: opts.x + Math.cos(angle) * scatterDist,
      scatterY: opts.y + Math.sin(angle) * (scatterDist * 0.7),
      z: 0.1,
      elapsedMs: 0,
      popMs: 220,
      hoverMs: 200,
      flyMs: 420,
      collected: false,
    });
    this.emitTypedParticles('spark', opts.x * TILE_SIZE + 16, opts.y * TILE_SIZE + 14, 6, opts.color, 55, 2);
  }

  public emitTurnDust(px: number, py: number, dir: Direction) {
    const pushX = dir === 'right' ? -1 : dir === 'left' ? 1 : 0;
    const pushY = dir === 'down' ? -1 : dir === 'up' ? 1 : 0;
    for (let i = 0; i < 4; i++) {
      this.spawnSingleParticle({
        kind: 'dust',
        x: px + (Math.random() * 6 - 3),
        y: py + (Math.random() * 4 - 2),
        vx: pushX * (22 + Math.random() * 18) + (Math.random() * 16 - 8),
        vy: pushY * (14 + Math.random() * 12) - Math.random() * 10,
        groundY: py + 4,
        color: i % 2 === 0 ? '#a1887f' : '#78909c',
        size: 2 + (i % 2),
        maxLife: 0.28 + Math.random() * 0.14,
      });
    }
  }

  public emitTypedParticles(
    kind: ParticleKind,
    px: number,
    py: number,
    count: number,
    color: string,
    speed = 60,
    size = 3
  ) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.75) * speed;
      let vx = Math.cos(angle) * spd;
      let vy = Math.sin(angle) * spd;
      let maxLife = 0.4 + Math.random() * 0.35;
      let groundY = py + 10 + Math.random() * 6;

      if (kind === 'debris') {
        vx = (Math.random() * 2 - 1) * spd;
        vy = -Math.abs(Math.sin(angle) * spd) - 35;
        maxLife = 0.55 + Math.random() * 0.35;
      } else if (kind === 'smoke' || kind === 'steam') {
        vx = (Math.random() * 2 - 1) * (speed * 0.45);
        vy = -(18 + Math.random() * speed * 0.6);
        maxLife = kind === 'smoke' ? 0.65 + Math.random() * 0.4 : 0.5 + Math.random() * 0.35;
      } else if (kind === 'ember') {
        vx = (Math.random() * 2 - 1) * (speed * 0.5);
        vy = -(25 + Math.random() * speed * 0.75);
        maxLife = 0.45 + Math.random() * 0.35;
      } else if (kind === 'shard') {
        vx = Math.cos(angle) * (speed * 1.15);
        vy = Math.sin(angle) * (speed * 0.95);
        maxLife = 0.32 + Math.random() * 0.2;
      } else if (kind === 'spark') {
        vy -= 25;
        maxLife = 0.25 + Math.random() * 0.25;
      } else if (kind === 'dust') {
        vy = -Math.random() * 16;
        groundY = py + 4;
        maxLife = 0.35 + Math.random() * 0.2;
      }

      this.spawnSingleParticle({
        kind,
        x: px + (Math.random() * 4 - 2),
        y: py + (Math.random() * 4 - 2),
        vx,
        vy,
        groundY,
        color,
        size: Math.max(1, size + Math.floor(Math.random() * 2)),
        maxLife,
      });
    }
  }

  private spawnSingleParticle(opts: {
    kind: ParticleKind;
    x: number;
    y: number;
    vx: number;
    vy: number;
    groundY: number;
    color: string;
    size: number;
    maxLife: number;
  }) {
    for (let i = 0; i < MAX_TYPED_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.kind = opts.kind;
        p.x = opts.x;
        p.y = opts.y;
        p.vx = opts.vx;
        p.vy = opts.vy;
        p.groundY = opts.groundY;
        p.color = opts.color;
        p.size = opts.size;
        p.life = 0;
        p.maxLife = opts.maxLife;
        p.alpha = 1;
        p.bounced = false;
        return;
      }
    }
  }

  public update(dt: number, timeScale: number, pingMs: number, entities: Entity[]) {
    const simDt = dt * timeScale;
    const simMs = simDt * 1000;
    this.simTimeMs += simMs;

    // 1. Update hitstop freezes
    for (const [entityId, hs] of this.hitstops) {
      hs.remainingMs -= simMs;
      if (hs.remainingMs <= 0) {
        this.hitstops.delete(entityId);
      }
    }

    // 2. Update wind-up stances & converge tight weapon-tip flecks
    for (const [entityId, w] of this.windups) {
      w.elapsedMs += simMs;
      if (w.elapsedMs >= w.durationMs) {
        this.windups.delete(entityId);
      }
    }

    // 3. Update turn-in-place / startup foot-plant braces
    for (const [entityId, s] of this.startups) {
      s.elapsedMs += simMs;
      if (s.elapsedMs >= s.durationMs) {
        this.startups.delete(entityId);
      }
    }

    // 4. Visual-to-logical rubber-band blending & startup detection
    const blendRate = getRubberBandBlendRate(pingMs);
    const blendAlpha = Math.min(1, 1 - Math.exp(-blendRate * simDt));

    for (const ent of entities) {
      if (!ent.position) continue;
      let vis = this.visualPositions.get(ent.id);
      if (!vis) {
        vis = {
          x: ent.position.x,
          y: ent.position.y,
          prevMoving: ent.position.moving,
          prevDir: ent.position.dir,
        };
        this.visualPositions.set(ent.id, vis);
        continue;
      }

      // Detect turn-in-place or idle->move startup transitions for remote/bot entities too
      if ((!vis.prevMoving && ent.position.moving) || (vis.prevDir !== ent.position.dir && ent.position.moving)) {
        if (!this.startups.has(ent.id) && !this.ragdolls.has(ent.id)) {
          this.startups.set(ent.id, {
            elapsedMs: 0,
            durationMs: getStartupDurationMs(pingMs),
            dir: ent.position.dir,
          });
          this.emitTurnDust(vis.x * TILE_SIZE + 16, vis.y * TILE_SIZE + 24, ent.position.dir);
        }
      }
      vis.prevMoving = ent.position.moving;
      vis.prevDir = ent.position.dir;

      const isFrozen = this.hitstops.has(ent.id);
      if (!isFrozen) {
        const dx = ent.position.x - vis.x;
        const dy = ent.position.y - vis.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 6.5) {
          // Large teleport snap (e.g. respawn/blink) -> immediate catch-up
          vis.x = ent.position.x;
          vis.y = ent.position.y;
        } else if (dist > 0.002) {
          vis.x += dx * blendAlpha;
          vis.y += dy * blendAlpha;
        } else {
          vis.x = ent.position.x;
          vis.y = ent.position.y;
        }
      }
    }

    // 5. Update client fake spell tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.elapsedMs += simMs;
      if (tr.handedOff || tr.elapsedMs >= tr.durationMs) {
        this.tracers.splice(i, 1);
      } else if (Math.random() < 0.45 * timeScale) {
        const p = Math.min(1, tr.elapsedMs / tr.durationMs);
        const cx = (tr.startX + (tr.targetX - tr.startX) * p) * TILE_SIZE + 16;
        const cy = (tr.startY + (tr.targetY - tr.startY) * p) * TILE_SIZE + 14;
        this.emitTypedParticles(tr.spellId === 'frostnova' ? 'shard' : 'ember', cx, cy, 1, tr.color, 25, 2);
      }
    }

    // 6. Update blink portals
    for (let i = this.portals.length - 1; i >= 0; i--) {
      this.portals[i].elapsedMs += simMs;
      if (this.portals[i].elapsedMs >= this.portals[i].durationMs) {
        this.portals.splice(i, 1);
      }
    }

    // 7. Update knockback ragdolls
    for (const [entityId, rag] of this.ragdolls) {
      rag.elapsedMs += simMs;
      if (rag.z > 0 || rag.vz > 0) {
        rag.x += rag.vx * simDt;
        rag.y += rag.vy * simDt;
        rag.z += rag.vz * simDt;
        rag.vz -= 16 * simDt;
        rag.vx *= Math.max(0, 1 - 2.2 * simDt);
        rag.vy *= Math.max(0, 1 - 2.2 * simDt);
        const rotT = Math.min(1, rag.elapsedMs / 320);
        rag.rotation = rag.targetRotation * rotT;

        if (rag.z <= 0) {
          rag.z = 0;
          rag.vz = 0;
          rag.vx = 0;
          rag.vy = 0;
          rag.rotation = rag.targetRotation;
          if (!rag.skidEmitted) {
            rag.skidEmitted = true;
            this.emitTypedParticles('dust', rag.x * TILE_SIZE + 16, rag.y * TILE_SIZE + 22, 10, '#795548', 48, 3);
            this.emitTypedParticles('smoke', rag.x * TILE_SIZE + 16, rag.y * TILE_SIZE + 20, 5, '#546e7a', 26, 3);
          }
        }
      }
    }

    // 8. Update animated loot chests
    for (let i = this.lootChests.length - 1; i >= 0; i--) {
      const chest = this.lootChests[i];
      chest.elapsedMs += simMs;
      if (!chest.revealed && chest.elapsedMs >= chest.durationMs) {
        chest.revealed = true;
        this.emitTypedParticles('spark', chest.x * TILE_SIZE + 16, chest.y * TILE_SIZE + 14, 14, chest.color, 72, 2);
        this.emitTypedParticles('ember', chest.x * TILE_SIZE + 16, chest.y * TILE_SIZE + 14, 8, '#ffd54f', 45, 2);
        this.onLootReveal?.(chest);
      }
      if (chest.elapsedMs >= chest.durationMs + chest.holdMs) {
        this.lootChests.splice(i, 1);
      }
    }

    // 8b. Update hovering magnetic loot drops flying toward the player
    for (let i = this.hoverLoots.length - 1; i >= 0; i--) {
      const loot = this.hoverLoots[i];
      loot.elapsedMs += simMs;

      if (loot.elapsedMs < loot.popMs) {
        const t = loot.elapsedMs / loot.popMs;
        loot.x = loot.startX + (loot.scatterX - loot.startX) * t;
        loot.y = loot.startY + (loot.scatterY - loot.startY) * t;
        loot.z = Math.sin(t * Math.PI) * 0.65 + 0.14 * t;
      } else if (loot.elapsedMs < loot.popMs + loot.hoverMs) {
        const ht = (loot.elapsedMs - loot.popMs) / loot.hoverMs;
        loot.x = loot.scatterX;
        loot.y = loot.scatterY;
        loot.z = 0.18 + Math.sin(ht * Math.PI * 2) * 0.08;
      } else {
        const vis = this.visualPositions.get(loot.targetEntityId);
        const fallbackEnt = entities.find((e) => e.id === loot.targetEntityId)?.position;
        const tx = vis?.x ?? fallbackEnt?.x ?? loot.scatterX;
        const ty = vis?.y ?? fallbackEnt?.y ?? loot.scatterY;
        const ft = Math.min(1, (loot.elapsedMs - loot.popMs - loot.hoverMs) / loot.flyMs);
        const pull = Math.pow(ft, 1.75);

        loot.x = loot.scatterX + (tx - loot.scatterX) * pull;
        loot.y = loot.scatterY + (ty - loot.scatterY) * pull;
        loot.z = 0.18 + Math.sin(ft * Math.PI) * 0.42;

        if (Math.random() < 0.35 * timeScale) {
          this.emitTypedParticles('ember', loot.x * TILE_SIZE + 16, loot.y * TILE_SIZE + 14 - loot.z * 14, 1, loot.color, 20, 2);
        }

        if (ft >= 1 && !loot.collected) {
          loot.collected = true;
          this.emitTypedParticles('spark', tx * TILE_SIZE + 16, ty * TILE_SIZE + 12, 8, loot.color, 65, 2);
          this.onLootCollected?.(loot);
          this.hoverLoots.splice(i, 1);
        }
      }
    }

    // 9. Update typed pixel particles
    for (let i = 0; i < MAX_TYPED_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life += simDt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }

      if (p.kind === 'debris') {
        p.vy += 260 * simDt;
        p.x += p.vx * simDt;
        p.y += p.vy * simDt;
        if (p.y >= p.groundY && p.vy > 0) {
          p.y = p.groundY;
          if (!p.bounced) {
            p.vy = -p.vy * 0.42;
            p.vx *= 0.65;
            p.bounced = true;
          } else {
            p.vy = 0;
            p.vx *= 0.7;
          }
        }
      } else if (p.kind === 'spark') {
        p.vy += 170 * simDt;
        p.x += p.vx * simDt;
        p.y += p.vy * simDt;
      } else if (p.kind === 'smoke' || p.kind === 'steam') {
        p.x += p.vx * simDt + Math.sin(p.life * 8) * 6 * simDt;
        p.y += p.vy * simDt;
        p.vx *= Math.max(0, 1 - 1.5 * simDt);
      } else if (p.kind === 'dust') {
        p.x += p.vx * simDt;
        p.y += p.vy * simDt;
        p.vx *= Math.max(0, 1 - 3.5 * simDt);
      } else {
        p.x += p.vx * simDt;
        p.y += p.vy * simDt;
      }

      const lifeRatio = p.life / p.maxLife;
      p.alpha = p.kind === 'smoke' ? Math.max(0, 0.85 * (1 - lifeRatio)) : Math.max(0, 1 - lifeRatio);
    }
  }

  public getEntityVisualMaskState(ent: Entity): EntityVisualMaskState {
    const baseX = ent.position?.x ?? 0;
    const baseY = ent.position?.y ?? 0;
    const vis = this.visualPositions.get(ent.id);
    const visualX = vis ? vis.x : baseX;
    const visualY = vis ? vis.y : baseY;
    const rubberBandDelta = Math.hypot(baseX - visualX, baseY - visualY);

    const hs = this.hitstops.get(ent.id);
    const hitstopFrozen = !!hs;
    const hitstopJitterX = hs ? Math.round(Math.sin((hs.remainingMs / 12) * Math.PI) * (hs.isCritical ? 2 : 1)) : 0;

    const ragdoll = this.ragdolls.get(ent.id);
    let poseOverride: SpritePose | undefined;
    if (ragdoll || (ent.health && ent.health.current <= 0)) {
      poseOverride = 'ragdoll';
    } else if (this.windups.has(ent.id)) {
      poseOverride = 'windup';
    } else if (this.startups.has(ent.id)) {
      poseOverride = 'brace';
    }

    return {
      visualX,
      visualY,
      rubberBandDelta,
      poseOverride,
      hitstopFrozen,
      hitstopJitterX,
      ragdoll,
    };
  }

  public hasActiveWindup(entityId: number): boolean {
    return this.windups.has(entityId);
  }

  public getHoverLoots(): readonly HoverLootFx[] {
    return this.hoverLoots;
  }

  public renderWindupFocusFlecks(ctx: CanvasRenderingContext2D, ent: Entity, screenX: number, screenY: number) {
    const w = this.windups.get(ent.id);
    if (!w || !ent.position) return;

    const progress = Math.min(1, w.elapsedMs / w.durationMs);
    const tipOffsetX = ent.position.dir === 'left' ? 2 : ent.position.dir === 'right' ? 14 : 8;
    const tipOffsetY = ent.position.dir === 'up' ? 2 : 5;
    const focusX = screenX + tipOffsetX;
    const focusY = screenY + tipOffsetY;

    ctx.save();
    // Converging crisp 2px pixel flecks around the raised weapon/staff tip (no concentric rings)
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI * 2 * i) / 6 + progress * 2.4;
      const dist = Math.max(1, Math.round((1 - progress) * 10 + 1));
      const fx = Math.round(focusX + Math.cos(angle) * dist);
      const fy = Math.round(focusY + Math.sin(angle) * dist);
      ctx.fillStyle = i % 2 === 0 ? w.color : '#fff9c4';
      ctx.fillRect(fx, fy, 2, 2);
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(Math.round(focusX), Math.round(focusY), 2, 2);
    ctx.restore();
  }

  public renderTracers(ctx: CanvasRenderingContext2D) {
    for (const tr of this.tracers) {
      if (tr.handedOff) continue;
      const progress = Math.min(1, tr.elapsedMs / tr.durationMs);
      const x = (tr.startX + (tr.targetX - tr.startX) * progress) * TILE_SIZE + 16;
      const y = (tr.startY + (tr.targetY - tr.startY) * progress) * TILE_SIZE + 12;

      ctx.save();
      if (tr.spellId === 'frostnova') {
        // Outward shooting pixel frost splinters
        const r = progress * 38;
        for (let i = 0; i < 8; i++) {
          const a = (Math.PI * 2 * i) / 8;
          const sx = Math.round(tr.startX * TILE_SIZE + 16 + Math.cos(a) * r);
          const sy = Math.round(tr.startY * TILE_SIZE + 16 + Math.sin(a) * r);
          ctx.fillStyle = i % 2 === 0 ? '#80d8ff' : '#e1f5fe';
          ctx.fillRect(sx - 1, sy - 1, 3, 3);
        }
      } else if (tr.spellId === 'restoration') {
        // Rising lantern light motes around caster
        for (let i = 0; i < 4; i++) {
          const mx = Math.round(tr.startX * TILE_SIZE + 10 + i * 4);
          const my = Math.round(tr.startY * TILE_SIZE + 22 - progress * 18 - (i % 2) * 4);
          ctx.fillStyle = '#b9f6ca';
          ctx.fillRect(mx, my, 2, 3);
        }
      } else {
        // Tight client-side pixel ember bolt tracer (no neon arc circle)
        const angle = Math.atan2(tr.targetY - tr.startY, tr.targetX - tr.startX);
        ctx.translate(Math.round(x), Math.round(y));
        ctx.rotate(angle);
        ctx.fillStyle = '#fff59d';
        ctx.fillRect(-2, -1, 5, 3);
        ctx.fillStyle = tr.color;
        ctx.fillRect(-6, -1, 4, 2);
      }
      ctx.restore();
    }
  }

  public renderPortals(ctx: CanvasRenderingContext2D) {
    for (const portal of this.portals) {
      const progress = Math.min(1, portal.elapsedMs / portal.durationMs);
      const fromPx = Math.round(portal.fromX * TILE_SIZE + 8);
      const fromPy = Math.round(portal.fromY * TILE_SIZE + 6);
      const toPx = Math.round(portal.toX * TILE_SIZE + 8);
      const toPy = Math.round(portal.toY * TILE_SIZE + 6);

      // 1. Departure: vertical pixel column-slice dissolve
      if (progress < 0.75) {
        const fade = 1 - progress / 0.75;
        ctx.save();
        ctx.globalAlpha = fade;
        for (let col = 0; col < 8; col++) {
          const drop = Math.round(progress * 14 + (col % 3) * 3);
          ctx.fillStyle = col % 2 === 0 ? '#7c4dff' : '#b388ff';
          ctx.fillRect(fromPx + col * 2, fromPy + drop, 2, Math.max(2, Math.round(14 * fade)));
        }
        ctx.restore();
      }

      // 2. Arrival: crisp pixel stone doorway & aether veil curtain
      ctx.save();
      const doorOpen = progress < 0.35 ? progress / 0.35 : Math.max(0, 1 - (progress - 0.35) / 0.65);
      const halfW = Math.max(2, Math.round(9 * doorOpen));
      const cx = toPx + 8;
      const bottomY = toPy + 22;

      ctx.globalAlpha = Math.min(1, doorOpen * 1.15);
      // Stone lintel & side pillars
      ctx.fillStyle = '#37474f';
      ctx.fillRect(cx - halfW - 3, bottomY - 22, 3, 22);
      ctx.fillRect(cx + halfW, bottomY - 22, 3, 22);
      ctx.fillRect(cx - halfW - 3, bottomY - 24, (halfW + 3) * 2, 3);
      // Shimmering vertical veil pixels inside doorway
      ctx.fillStyle = '#5e35b1';
      ctx.fillRect(cx - halfW, bottomY - 21, halfW * 2, 21);
      ctx.fillStyle = '#b388ff';
      for (let s = 0; s < halfW * 2; s += 3) {
        const yOff = Math.floor(((this.simTimeMs / 60) + s * 3) % 16);
        ctx.fillRect(cx - halfW + s, bottomY - 20 + yOff, 2, 3);
      }
      ctx.restore();
    }
  }

  public renderDroppedRagdollProps(ctx: CanvasRenderingContext2D) {
    for (const rag of this.ragdolls.values()) {
      const wx = Math.round(rag.weaponX * TILE_SIZE + 16);
      const wy = Math.round(rag.weaponY * TILE_SIZE + 20);
      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(rag.weaponAngle);
      if (rag.weaponType === 'staff') {
        ctx.fillStyle = '#6d4c41';
        ctx.fillRect(-6, -1, 12, 2);
        ctx.fillStyle = '#00e5ff';
        ctx.fillRect(6, -2, 3, 3);
      } else if (rag.weaponType === 'hammer') {
        ctx.fillStyle = '#6d4c41';
        ctx.fillRect(-5, -1, 10, 2);
        ctx.fillStyle = '#b0bec5';
        ctx.fillRect(3, -3, 4, 6);
      } else {
        ctx.fillStyle = '#cfd8dc';
        ctx.fillRect(-5, -1, 10, 2);
        ctx.fillStyle = '#ffd54f';
        ctx.fillRect(-6, -2, 2, 4);
      }
      ctx.restore();
    }
  }

  public renderLootChests(ctx: CanvasRenderingContext2D) {
    for (const chest of this.lootChests) {
      const px = Math.round(chest.x * TILE_SIZE + 8);
      const py = Math.round(chest.y * TILE_SIZE + 10);
      const rollProgress = Math.min(1, chest.elapsedMs / chest.durationMs);
      const isOpen = chest.revealed;

      // Shake right before latching open
      const shakeX = !isOpen && rollProgress > 0.25 ? Math.round(Math.sin(chest.elapsedMs * 0.09) * 1.5) : 0;
      const bounceY = !isOpen && rollProgress > 0.5 ? -Math.abs(Math.round(Math.sin(chest.elapsedMs * 0.04) * 2)) : 0;

      ctx.save();
      ctx.translate(px + shakeX, py + bounceY);

      // Ground shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fillRect(1, 12, 14, 4);

      // Chest wooden body
      ctx.fillStyle = '#5d4037';
      ctx.fillRect(2, 6, 12, 8);
      // Iron trim bands
      ctx.fillStyle = '#90a4ae';
      ctx.fillRect(2, 6, 2, 8);
      ctx.fillRect(12, 6, 2, 8);
      ctx.fillRect(2, 12, 12, 2);

      if (!isOpen) {
        // Closed lid + shaking gold clasp
        ctx.fillStyle = '#795548';
        ctx.fillRect(2, 3, 12, 4);
        ctx.fillStyle = '#ffd54f';
        ctx.fillRect(7, 6, 2, 3);
      } else {
        // Open lid tilted back revealing bright gold interior
        ctx.fillStyle = '#4e342e';
        ctx.fillRect(2, 0, 12, 4);
        ctx.fillStyle = '#ffd54f';
        ctx.fillRect(4, 5, 8, 2);
      }
      ctx.restore();
    }
  }

  public renderHoverLoot(ctx: CanvasRenderingContext2D) {
    for (const loot of this.hoverLoots) {
      const groundPx = Math.round(loot.x * TILE_SIZE + 16);
      const groundPy = Math.round(loot.y * TILE_SIZE + 20);
      const liftPx = Math.round(loot.z * 16);
      const itemPy = groundPy - liftPx;

      ctx.save();
      // Crisp ground shadow shrinking slightly with hover altitude
      const shadowW = Math.max(4, Math.round(8 - loot.z * 4));
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.fillRect(groundPx - Math.floor(shadowW / 2), groundPy, shadowW, 3);

      // Draw crisp retro 8-bit item icon hovering above ground
      if (loot.itemId === 'iron_ore') {
        ctx.fillStyle = '#546e7a';
        ctx.fillRect(groundPx - 4, itemPy - 4, 8, 7);
        ctx.fillStyle = '#90a4ae';
        ctx.fillRect(groundPx - 3, itemPy - 3, 6, 5);
        ctx.fillStyle = '#eceff1';
        ctx.fillRect(groundPx - 2, itemPy - 2, 2, 2);
        ctx.fillRect(groundPx + 1, itemPy, 2, 2);
      } else if (loot.itemId === 'oak_wood') {
        ctx.fillStyle = '#5d4037';
        ctx.fillRect(groundPx - 5, itemPy - 3, 10, 6);
        ctx.fillStyle = '#8d6e63';
        ctx.fillRect(groundPx - 4, itemPy - 2, 8, 3);
        ctx.fillStyle = '#d7ccc8';
        ctx.fillRect(groundPx + 3, itemPy - 2, 2, 4);
      } else if (loot.itemId === 'moonstone') {
        ctx.fillStyle = '#0288d1';
        ctx.fillRect(groundPx - 3, itemPy - 5, 6, 9);
        ctx.fillStyle = '#4fc3f7';
        ctx.fillRect(groundPx - 2, itemPy - 4, 4, 7);
        ctx.fillStyle = '#e1f5fe';
        ctx.fillRect(groundPx - 1, itemPy - 3, 2, 3);
      } else if (loot.itemId === 'gold_coin') {
        const spinW = Math.max(2, Math.round(Math.abs(Math.cos(loot.elapsedMs * 0.015)) * 6));
        ctx.fillStyle = '#f57f17';
        ctx.fillRect(groundPx - Math.floor(spinW / 2), itemPy - 4, spinW, 7);
        ctx.fillStyle = '#ffeb3b';
        ctx.fillRect(groundPx - Math.floor(spinW / 2), itemPy - 3, Math.max(1, spinW - 1), 5);
      } else if (loot.itemId === 'iron_ingot') {
        ctx.fillStyle = '#78909c';
        ctx.fillRect(groundPx - 4, itemPy - 3, 8, 5);
        ctx.fillStyle = '#eceff1';
        ctx.fillRect(groundPx - 3, itemPy - 2, 6, 2);
      } else if (loot.itemId === 'health_elixir') {
        ctx.fillStyle = '#b71c1c';
        ctx.fillRect(groundPx - 3, itemPy - 3, 6, 6);
        ctx.fillStyle = '#ff5252';
        ctx.fillRect(groundPx - 2, itemPy - 2, 4, 4);
        ctx.fillStyle = '#cfd8dc';
        ctx.fillRect(groundPx - 1, itemPy - 5, 2, 2);
      } else {
        // Forged blade/staff relic diamond
        ctx.fillStyle = loot.color;
        ctx.fillRect(groundPx - 3, itemPy - 4, 6, 7);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(groundPx - 1, itemPy - 2, 2, 3);
      }
      ctx.restore();
    }
  }

  public renderParticles(ctx: CanvasRenderingContext2D) {
    for (let i = 0; i < MAX_TYPED_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      const rx = Math.round(p.x);
      const ry = Math.round(p.y);
      if (p.kind === 'smoke' || p.kind === 'steam') {
        const puffSize = p.size + Math.floor((p.life / p.maxLife) * 3);
        ctx.fillRect(rx - Math.floor(puffSize / 2), ry - Math.floor(puffSize / 2), puffSize, puffSize);
      } else if (p.kind === 'shard') {
        ctx.fillRect(rx, ry, p.size, p.size + 2);
      } else {
        ctx.fillRect(rx, ry, p.size, p.size);
      }
      ctx.restore();
    }
  }
}

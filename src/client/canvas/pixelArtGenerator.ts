/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { type Direction } from '../../shared/ecs/types.ts';

// Color palettes for retro pixel humans
const SKIN_TONES = ['#ffd1b3', '#f5b08c', '#d28b68', '#8d5538'];
const HAIR_COLORS = ['#3e2723', '#d7ccc8', '#fbc02d', '#b71c1c', '#37474f'];
const OUTFIT_COLORS = [
  { main: '#1e88e5', trim: '#90caf9', name: 'Blue Aether Robe' },
  { main: '#c2185b', trim: '#f48fb1', name: 'Crimson Plate' },
  { main: '#2e7d32', trim: '#a5d6a7', name: 'Forest Tunic' },
  { main: '#5d4037', trim: '#d7ccc8', name: 'Leather Artisan Garb' },
  { main: '#512da8', trim: '#b39ddb', name: 'Void Arcanist' },
];

export type SpritePose = 'idle' | 'windup' | 'brace' | 'strike' | 'ragdoll';

export interface PixelSpriteOptions {
  classType: 'mage' | 'knight' | 'ranger' | 'artisan';
  skinTone: number;
  hairStyle: number;
  hairColor: number;
  outfitColor: number;
  dir: Direction;
  frame: number; // 0..3 for walk cycle
  isCasting?: boolean;
  isHit?: boolean;
  isGathering?: boolean;
  gatherTool?: 'pickaxe' | 'axe' | 'crystal_staff';
  gatherStrikePhase?: number; // 0: windup, 1: swing, 2: impact
  pose?: SpritePose;
}

// Cache of generated pixel sprite canvases
const spriteCache = new Map<string, HTMLCanvasElement>();

/**
 * Procedurally draws a crisp 16x20 retro pixel human character
 */
export function getPixelHumanSprite(options: PixelSpriteOptions): HTMLCanvasElement {
  const pose = options.pose || 'idle';
  const key = `${options.classType}_${options.skinTone}_${options.hairStyle}_${options.hairColor}_${options.outfitColor}_${options.dir}_${options.frame}_${!!options.isCasting}_${!!options.isHit}_${!!options.isGathering}_${options.gatherTool || ''}_${options.gatherStrikePhase ?? ''}_${pose}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 20;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.imageSmoothingEnabled = false;

  const skin = SKIN_TONES[options.skinTone % SKIN_TONES.length];
  const hair = HAIR_COLORS[options.hairColor % HAIR_COLORS.length];
  const outfit = OUTFIT_COLORS[options.outfitColor % OUTFIT_COLORS.length];
  const isHit = options.isHit;

  function pixel(x: number, y: number, color: string) {
    if (!ctx) return;
    ctx.fillStyle = isHit ? '#ffffff' : color;
    ctx.fillRect(x, y, 1, 1);
  }

  function rect(x: number, y: number, w: number, h: number, color: string) {
    if (!ctx) return;
    ctx.fillStyle = isHit ? '#ffffff' : color;
    ctx.fillRect(x, y, w, h);
  }

  const dir = options.dir;
  const frame = options.frame % 4; // 0, 1, 2, 3
  const isCasting = options.isCasting;

  // Pose-driven vertical bob & horizontal lean
  const bobY = pose === 'windup' ? 1 : pose === 'brace' ? 1 : frame === 1 || frame === 3 ? 1 : 0;
  const leanX = pose === 'brace' || pose === 'strike'
    ? (dir === 'right' ? 1 : dir === 'left' ? -1 : 0)
    : pose === 'windup'
      ? (dir === 'right' ? -1 : dir === 'left' ? 1 : 0)
      : 0;

  // Ground shadow under character (omit on ragdoll since renderer draws ground skid)
  if (pose !== 'ragdoll') {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(8, 18, 5, 2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Head base (Skin)
  rect(5 + leanX, 4 + bobY, 6, 5, skin);

  // Hair / Hat / Hood
  if (options.classType === 'mage') {
    rect(3 + leanX, 4 + bobY, 10, 2, outfit.trim); // Brim
    rect(5 + leanX, 2 + bobY, 6, 2, outfit.main);
    rect(6 + leanX, 0 + bobY, 4, 2, outfit.main);
    if (dir !== 'up') {
      pixel(8 + leanX, 0 + bobY, '#ffd54f'); // Star rune
    }
  } else if (options.classType === 'knight') {
    // Steel helmet with visor slit
    rect(4 + leanX, 3 + bobY, 8, 6, '#b0bec5');
    rect(5 + leanX, 2 + bobY, 6, 2, '#78909c');
    if (dir === 'down') {
      rect(5 + leanX, 6 + bobY, 6, 1, '#263238');
    } else if (dir === 'left') {
      rect(4 + leanX, 6 + bobY, 4, 1, '#263238');
    } else if (dir === 'right') {
      rect(8 + leanX, 6 + bobY, 4, 1, '#263238');
    }
  } else {
    rect(4 + leanX, 3 + bobY, 8, 3, hair);
    if (dir === 'down') {
      pixel(4 + leanX, 6 + bobY, hair);
      pixel(11 + leanX, 6 + bobY, hair);
    } else if (dir === 'up') {
      rect(4 + leanX, 3 + bobY, 8, 6, hair);
    } else if (dir === 'left') {
      rect(6 + leanX, 3 + bobY, 6, 6, hair);
    } else if (dir === 'right') {
      rect(4 + leanX, 3 + bobY, 6, 6, hair);
    }
  }

  // Eyes
  if (pose === 'ragdoll') {
    if (dir !== 'up') {
      pixel(6 + leanX, 7 + bobY, '#455a64');
      pixel(9 + leanX, 7 + bobY, '#455a64');
    }
  } else if (dir === 'down') {
    pixel(6 + leanX, 7 + bobY, '#212121');
    pixel(9 + leanX, 7 + bobY, '#212121');
  } else if (dir === 'left') {
    pixel(5 + leanX, 7 + bobY, '#212121');
  } else if (dir === 'right') {
    pixel(10 + leanX, 7 + bobY, '#212121');
  }

  // Torso / Outfit
  rect(4 + leanX, 9 + bobY, 8, 6, outfit.main);
  rect(4 + leanX, 12 + bobY, 8, 1, '#3e2723'); // Belt
  pixel(7 + leanX, 12 + bobY, '#ffd54f'); // Belt buckle
  rect(5 + leanX, 9 + bobY, 2, 3, outfit.trim); // Trim vest line

  // Arms and Hands
  if (pose === 'ragdoll') {
    // Splayed arms on defeated collapse
    rect(2, 9 + bobY, 2, 4, outfit.main);
    rect(12, 9 + bobY, 2, 4, outfit.main);
    pixel(2, 8 + bobY, skin);
    pixel(13, 8 + bobY, skin);
  } else if (options.isGathering) {
    const phase = options.gatherStrikePhase ?? 0;
    const tool = options.gatherTool || 'pickaxe';
    const toolColor = tool === 'pickaxe' ? '#b0bec5' : tool === 'axe' ? '#cfd8dc' : '#00e5ff';
    const handleColor = '#8d6e63';

    if (phase === 0) {
      rect(3, 5 + bobY, 2, 4, outfit.main);
      rect(11, 5 + bobY, 2, 4, outfit.main);
      pixel(3, 4 + bobY, skin);
      pixel(11, 4 + bobY, skin);
      if (dir === 'left') {
        rect(2, 0 + bobY, 1, 6, handleColor);
        rect(0, 0 + bobY, 4, 2, toolColor);
      } else {
        rect(13, 0 + bobY, 1, 6, handleColor);
        rect(12, 0 + bobY, 4, 2, toolColor);
      }
    } else if (phase === 1) {
      rect(5, 7 + bobY, 6, 2, outfit.main);
      pixel(dir === 'left' ? 4 : 11, 7 + bobY, skin);
      if (dir === 'left') {
        rect(1, 8 + bobY, 5, 1, handleColor);
        rect(0, 6 + bobY, 2, 4, toolColor);
      } else {
        rect(10, 8 + bobY, 5, 1, handleColor);
        rect(14, 6 + bobY, 2, 4, toolColor);
      }
    } else {
      rect(6, 10 + bobY, 4, 3, outfit.main);
      pixel(dir === 'left' ? 5 : 10, 11 + bobY, skin);
      if (dir === 'left') {
        rect(1, 13 + bobY, 5, 1, handleColor);
        rect(0, 12 + bobY, 2, 3, toolColor);
        pixel(0, 11 + bobY, '#ffffff');
      } else if (dir === 'up') {
        rect(7, 3 + bobY, 2, 6, handleColor);
        rect(5, 2 + bobY, 6, 2, toolColor);
        pixel(8, 1 + bobY, '#ffffff');
      } else {
        rect(10, 13 + bobY, 5, 1, handleColor);
        rect(14, 12 + bobY, 2, 3, toolColor);
        pixel(15, 11 + bobY, '#ffffff');
      }
    }
  } else if (pose === 'windup') {
    // Practical Anticipation Wind-up Stance: weapon/staff raised behind shoulder
    const backSideX = dir === 'left' ? 12 : 2;
    rect(3 + leanX, 6 + bobY, 2, 4, outfit.main);
    rect(11 + leanX, 6 + bobY, 2, 4, outfit.main);
    pixel(3 + leanX, 5 + bobY, skin);
    pixel(12 + leanX, 5 + bobY, skin);
    if (options.classType === 'mage') {
      rect(backSideX, 1 + bobY, 1, 9, '#8d6e63');
      pixel(backSideX, 0 + bobY, '#fff59d');
    } else {
      rect(backSideX, 1 + bobY, 1, 7, '#cfd8dc');
      pixel(backSideX, 7 + bobY, '#ffd54f');
    }
  } else if (isCasting) {
    // Focused incantation posture with raised hands
    rect(2 + leanX, 6 + bobY, 2, 5, outfit.main);
    rect(12 + leanX, 6 + bobY, 2, 5, outfit.main);
    pixel(2 + leanX, 5 + bobY, skin);
    pixel(13 + leanX, 5 + bobY, skin);
  } else if (pose === 'brace') {
    // Turn-in-place / foot-plant startup arms tucked for sprint
    rect(3 + leanX, 9 + bobY, 2, 4, outfit.main);
    rect(11 + leanX, 10 + bobY, 2, 4, outfit.main);
    pixel(3 + leanX, 13 + bobY, skin);
    pixel(12 + leanX, 14 + bobY, skin);
  } else if (dir === 'down') {
    rect(3, 9 + bobY, 1, 5, outfit.main);
    rect(12, 9 + bobY, 1, 5, outfit.main);
    pixel(3, 14 + bobY, skin);
    pixel(12, 14 + bobY, skin);
  } else if (dir === 'left') {
    rect(7, 9 + bobY, 2, 5, outfit.main);
    pixel(7, 14 + bobY, skin);
    if (options.classType === 'mage') {
      rect(3, 7 + bobY, 1, 10, '#8d6e63');
      pixel(3, 6 + bobY, '#00e5ff');
    } else {
      rect(3, 9 + bobY, 1, 7, '#cfd8dc');
      pixel(3, 8 + bobY, '#ffd54f');
    }
  } else if (dir === 'right') {
    rect(7, 9 + bobY, 2, 5, outfit.main);
    pixel(8, 14 + bobY, skin);
    if (options.classType === 'mage') {
      rect(12, 7 + bobY, 1, 10, '#8d6e63');
      pixel(12, 6 + bobY, '#00e5ff');
    } else {
      rect(12, 9 + bobY, 1, 7, '#cfd8dc');
      pixel(12, 8 + bobY, '#ffd54f');
    }
  } else {
    rect(3, 9 + bobY, 1, 5, outfit.main);
    rect(12, 9 + bobY, 1, 5, outfit.main);
  }

  // Legs and Boots
  const legColor = '#263238';
  const bootColor = '#3e2723';

  if (pose === 'ragdoll') {
    rect(4, 15 + bobY, 2, 3, legColor);
    rect(10, 15 + bobY, 2, 3, legColor);
    rect(3, 17 + bobY, 3, 2, bootColor);
    rect(10, 17 + bobY, 3, 2, bootColor);
  } else if (pose === 'brace') {
    // Wide foot-plant stance before stride begins
    rect(4 + leanX, 15 + bobY, 2, 3, legColor);
    rect(10 + leanX, 14 + bobY, 2, 4, legColor);
    rect(3 + leanX, 17 + bobY, 3, 2, bootColor);
    rect(10 + leanX, 17 + bobY, 3, 2, bootColor);
  } else if (frame === 0 || frame === 2) {
    rect(5 + leanX, 15 + bobY, 2, 3, legColor);
    rect(9 + leanX, 15 + bobY, 2, 3, legColor);
    rect(5 + leanX, 17 + bobY, 2, 2, bootColor);
    rect(9 + leanX, 17 + bobY, 2, 2, bootColor);
  } else if (frame === 1) {
    rect(4 + leanX, 14 + bobY, 3, 4, legColor);
    rect(9 + leanX, 15 + bobY, 2, 2, legColor);
    rect(4 + leanX, 17 + bobY, 3, 2, bootColor);
    rect(9 + leanX, 16 + bobY, 2, 2, bootColor);
  } else if (frame === 3) {
    rect(5 + leanX, 15 + bobY, 2, 2, legColor);
    rect(9 + leanX, 14 + bobY, 3, 4, legColor);
    rect(5 + leanX, 16 + bobY, 2, 2, bootColor);
    rect(9 + leanX, 17 + bobY, 3, 2, bootColor);
  }

  spriteCache.set(key, canvas);
  return canvas;
}

/**
 * Draws pixel dummy or goblin enemy sprite
 */
export function getEnemySprite(
  type: 'dummy' | 'goblin' | 'golem',
  isHit: boolean,
  pose: SpritePose = 'idle'
): HTMLCanvasElement {
  const key = `enemy_${type}_${isHit}_${pose}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 20;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.imageSmoothingEnabled = false;

  function rect(x: number, y: number, w: number, h: number, color: string) {
    if (!ctx) return;
    ctx.fillStyle = isHit ? '#ffffff' : color;
    ctx.fillRect(x, y, w, h);
  }
  function pixel(x: number, y: number, color: string) {
    if (!ctx) return;
    ctx.fillStyle = isHit ? '#ffffff' : color;
    ctx.fillRect(x, y, 1, 1);
  }

  if (type === 'dummy') {
    const tilt = pose === 'ragdoll' ? 1 : 0;
    rect(7 + tilt, 4, 2, 14, '#5d4037'); // Central wood post
    rect(5 + tilt, 6, 6, 8, '#d7ccc8'); // Straw torso
    rect(4 + tilt, 7, 8, 2, '#8d6e63'); // Crossbeam
    rect(6 + tilt, 8, 4, 4, '#d32f2f');
    rect(7 + tilt, 9, 2, 2, '#ffffff');
    rect(5 + tilt, 2, 6, 3, '#a1887f');
  } else if (type === 'goblin') {
    const crouchY = pose === 'windup' ? 1 : 0;
    rect(5, 5 + crouchY, 6, 5, '#4caf50'); // Green head
    pixel(3, 5 + crouchY, '#81c784');
    pixel(4, 6 + crouchY, '#4caf50');
    pixel(12, 5 + crouchY, '#81c784');
    pixel(11, 6 + crouchY, '#4caf50');
    pixel(6, 7 + crouchY, pose === 'ragdoll' ? '#2e7d32' : '#b71c1c');
    pixel(9, 7 + crouchY, pose === 'ragdoll' ? '#2e7d32' : '#b71c1c');
    rect(5, 10 + crouchY, 6, 5, '#795548'); // Ragged leather tunic
    if (pose === 'ragdoll') {
      rect(3, 10, 2, 3, '#4caf50');
      rect(11, 10, 2, 3, '#4caf50');
      rect(4, 15, 2, 3, '#4caf50');
      rect(10, 15, 2, 3, '#4caf50');
    } else {
      rect(5, 15 + crouchY, 2, 3, '#4caf50');
      rect(9, 15 + crouchY, 2, 3, '#4caf50');
      if (pose === 'windup') {
        rect(11, 6, 1, 5, '#eceff1'); // Dagger raised high
      } else {
        rect(11, 11, 1, 4, '#eceff1');
      }
    }
  }

  spriteCache.set(key, canvas);
  return canvas;
}


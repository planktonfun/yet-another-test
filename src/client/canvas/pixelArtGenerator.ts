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
}

// Cache of generated pixel sprite canvases
const spriteCache = new Map<string, HTMLCanvasElement>();

/**
 * Procedurally draws a crisp 16x20 retro pixel human character
 */
export function getPixelHumanSprite(options: PixelSpriteOptions): HTMLCanvasElement {
  const key = `${options.classType}_${options.skinTone}_${options.hairStyle}_${options.hairColor}_${options.outfitColor}_${options.dir}_${options.frame}_${!!options.isCasting}_${!!options.isHit}_${!!options.isGathering}_${options.gatherTool || ''}_${options.gatherStrikePhase ?? ''}`;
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

  // Walk bob
  const bobY = frame === 1 || frame === 3 ? 1 : 0;

  // Shadow under character
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.beginPath();
  ctx.ellipse(8, 18, 5, 2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Head base (Skin)
  rect(5, 4 + bobY, 6, 5, skin);

  // Hair / Hat / Hood
  if (options.classType === 'mage') {
    // Pointy wizard hat
    if (dir !== 'up') {
      rect(3, 4 + bobY, 10, 2, outfit.trim); // Brim
      rect(5, 2 + bobY, 6, 2, outfit.main);
      rect(6, 0 + bobY, 4, 2, outfit.main);
      pixel(8, 0 + bobY, '#ffd54f'); // Star rune
    } else {
      rect(3, 4 + bobY, 10, 2, outfit.trim);
      rect(5, 2 + bobY, 6, 2, outfit.main);
      rect(6, 0 + bobY, 4, 2, outfit.main);
    }
  } else if (options.classType === 'knight') {
    // Steel helmet with visor slit
    rect(4, 3 + bobY, 8, 6, '#b0bec5');
    rect(5, 2 + bobY, 6, 2, '#78909c');
    if (dir === 'down') {
      rect(5, 6 + bobY, 6, 1, '#263238'); // Visor slit
    } else if (dir === 'left') {
      rect(4, 6 + bobY, 4, 1, '#263238');
    } else if (dir === 'right') {
      rect(8, 6 + bobY, 4, 1, '#263238');
    }
  } else {
    // Hair styles
    rect(4, 3 + bobY, 8, 3, hair);
    if (dir === 'down') {
      pixel(4, 6 + bobY, hair);
      pixel(11, 6 + bobY, hair);
    } else if (dir === 'up') {
      rect(4, 3 + bobY, 8, 6, hair);
    } else if (dir === 'left') {
      rect(6, 3 + bobY, 6, 6, hair);
    } else if (dir === 'right') {
      rect(4, 3 + bobY, 6, 6, hair);
    }
  }

  // Eyes (only facing down, left, right)
  if (dir === 'down') {
    pixel(6, 7 + bobY, '#212121');
    pixel(9, 7 + bobY, '#212121');
  } else if (dir === 'left') {
    pixel(5, 7 + bobY, '#212121');
  } else if (dir === 'right') {
    pixel(10, 7 + bobY, '#212121');
  }

  // Torso / Outfit
  rect(4, 9 + bobY, 8, 6, outfit.main);
  rect(4, 12 + bobY, 8, 1, '#3e2723'); // Belt
  pixel(7, 12 + bobY, '#ffd54f'); // Belt buckle
  rect(5, 9 + bobY, 2, 3, outfit.trim); // Trim vest line

  // Arms and Hands
  if (options.isGathering) {
    const phase = options.gatherStrikePhase ?? 0;
    const tool = options.gatherTool || 'pickaxe';
    const toolColor = tool === 'pickaxe' ? '#b0bec5' : tool === 'axe' ? '#cfd8dc' : '#00e5ff';
    const handleColor = '#8d6e63';

    if (phase === 0) {
      // Wind-up: Arms raised high holding pickaxe/axe over shoulder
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
      // Forward Swing: High velocity chop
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
      // Heavy Impact Strike: Tool embedded into target with impact spark!
      rect(6, 10 + bobY, 4, 3, outfit.main);
      pixel(dir === 'left' ? 5 : 10, 11 + bobY, skin);
      if (dir === 'left') {
        rect(1, 13 + bobY, 5, 1, handleColor);
        rect(0, 12 + bobY, 2, 3, toolColor);
        pixel(0, 11 + bobY, '#ffffff'); // Impact flash spark
      } else if (dir === 'up') {
        rect(7, 3 + bobY, 2, 6, handleColor);
        rect(5, 2 + bobY, 6, 2, toolColor);
        pixel(8, 1 + bobY, '#ffffff');
      } else {
        rect(10, 13 + bobY, 5, 1, handleColor);
        rect(14, 12 + bobY, 2, 3, toolColor);
        pixel(15, 11 + bobY, '#ffffff'); // Impact flash spark
      }
    }
  } else if (isCasting) {
    // Hands raised with magical energy
    rect(2, 6 + bobY, 2, 5, outfit.main);
    rect(12, 6 + bobY, 2, 5, outfit.main);
    pixel(2, 5 + bobY, skin);
    pixel(13, 5 + bobY, skin);
    // Glow in hands
    pixel(2, 4 + bobY, '#80d8ff');
    pixel(13, 4 + bobY, '#80d8ff');
  } else if (dir === 'down') {
    rect(3, 9 + bobY, 1, 5, outfit.main);
    rect(12, 9 + bobY, 1, 5, outfit.main);
    pixel(3, 14 + bobY, skin);
    pixel(12, 14 + bobY, skin);
  } else if (dir === 'left') {
    rect(7, 9 + bobY, 2, 5, outfit.main);
    pixel(7, 14 + bobY, skin);
    // Weapon or staff in hand
    if (options.classType === 'mage') {
      rect(3, 7 + bobY, 1, 10, '#8d6e63'); // Staff
      pixel(3, 6 + bobY, '#00e5ff'); // Staff crystal
    } else {
      rect(3, 9 + bobY, 1, 7, '#cfd8dc'); // Sword blade
      pixel(3, 8 + bobY, '#ffd54f'); // Hilt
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
    // Up
    rect(3, 9 + bobY, 1, 5, outfit.main);
    rect(12, 9 + bobY, 1, 5, outfit.main);
  }

  // Legs and Boots with 4-step walk cycle
  const legColor = '#263238';
  const bootColor = '#3e2723';

  if (frame === 0 || frame === 2) {
    // Standing or neutral walk pass
    rect(5, 15 + bobY, 2, 3, legColor);
    rect(9, 15 + bobY, 2, 3, legColor);
    rect(5, 17 + bobY, 2, 2, bootColor);
    rect(9, 17 + bobY, 2, 2, bootColor);
  } else if (frame === 1) {
    // Left leg forward
    rect(4, 14 + bobY, 3, 4, legColor);
    rect(9, 15 + bobY, 2, 2, legColor);
    rect(4, 17 + bobY, 3, 2, bootColor);
    rect(9, 16 + bobY, 2, 2, bootColor);
  } else if (frame === 3) {
    // Right leg forward
    rect(5, 15 + bobY, 2, 2, legColor);
    rect(9, 14 + bobY, 3, 4, legColor);
    rect(5, 16 + bobY, 2, 2, bootColor);
    rect(9, 17 + bobY, 3, 2, bootColor);
  }

  spriteCache.set(key, canvas);
  return canvas;
}

/**
 * Draws pixel dummy or goblin enemy sprite
 */
export function getEnemySprite(type: 'dummy' | 'goblin' | 'golem', isHit: boolean): HTMLCanvasElement {
  const key = `enemy_${type}_${isHit}`;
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
    // Wooden post with straw padding and target emblem
    rect(7, 4, 2, 14, '#5d4037'); // Central wood post
    rect(5, 6, 6, 8, '#d7ccc8'); // Straw torso
    rect(4, 7, 8, 2, '#8d6e63'); // Crossbeam
    // Red bullseye target
    rect(6, 8, 4, 4, '#d32f2f');
    rect(7, 9, 2, 2, '#ffffff');
    rect(5, 2, 6, 3, '#a1887f'); // Sack head
  } else if (type === 'goblin') {
    // Forest Goblin Scout: green skin, pointed ears, wicked dagger
    rect(5, 5, 6, 5, '#4caf50'); // Green head
    pixel(3, 5, '#81c784'); // Left pointy ear
    pixel(4, 6, '#4caf50');
    pixel(12, 5, '#81c784'); // Right pointy ear
    pixel(11, 6, '#4caf50');
    pixel(6, 7, '#b71c1c'); // Red eyes
    pixel(9, 7, '#b71c1c');
    rect(5, 10, 6, 5, '#795548'); // Ragged leather tunic
    rect(5, 15, 2, 3, '#4caf50'); // Legs
    rect(9, 15, 2, 3, '#4caf50');
    // Dagger
    rect(11, 11, 1, 4, '#eceff1');
  }

  spriteCache.set(key, canvas);
  return canvas;
}

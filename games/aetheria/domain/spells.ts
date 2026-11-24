/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface SpellDefinition {
  id: string;
  name: string;
  hotkey: string;
  manaCost: number;
  castDurationMs: number; // 0 for instant
  cooldownMs: number;
  range: number; // in tiles
  radius: number; // area of effect in tiles
  damage: number;
  heal: number;
  isChannel?: boolean;
  color: string;
  glowColor: string;
  description: string;
  runeSymbol: string;
}

export const GLOBAL_SPELL_COOLDOWN_MS = 500;

export const SPELLS: Record<string, SpellDefinition> = {
  fireball: {
    id: 'fireball',
    name: 'Aether Fireball',
    hotkey: '1',
    manaCost: 25,
    castDurationMs: 1200,
    cooldownMs: 4000,
    range: 7,
    radius: 1.8,
    damage: 48,
    heal: 0,
    color: '#ff5722',
    glowColor: '#ff9800',
    description: 'Launches a searing orb of concentrated aether flame that explodes on impact.',
    runeSymbol: 'ᚠ',
  },
  frostnova: {
    id: 'frostnova',
    name: 'Frost Nova',
    hotkey: '2',
    manaCost: 30,
    castDurationMs: 0, // instant
    cooldownMs: 8000,
    range: 0, // centered on caster
    radius: 3.2,
    damage: 32,
    heal: 0,
    color: '#00e5ff',
    glowColor: '#80d8ff',
    description: 'Instant freezing shockwave erupts outward, damaging and chilling nearby targets.',
    runeSymbol: 'ᛁ',
  },
  blink: {
    id: 'blink',
    name: 'Arcane Blink',
    hotkey: '3',
    manaCost: 20,
    castDurationMs: 0, // instant
    cooldownMs: 10000,
    range: 5,
    radius: 0.8,
    damage: 0,
    heal: 0,
    color: '#b388ff',
    glowColor: '#e040fb',
    description: 'Instantly teleports the caster to the targeted walkable tile through the aether veil.',
    runeSymbol: 'ᛏ',
  },
  restoration: {
    id: 'restoration',
    name: 'Restoration Chant',
    hotkey: '4',
    manaCost: 35,
    castDurationMs: 2000,
    cooldownMs: 12000,
    range: 0,
    radius: 2.0,
    damage: 0,
    heal: 70,
    isChannel: true,
    color: '#00e676',
    glowColor: '#69f0ae',
    description: 'Channels restorative life aether, mending physical wounds over 2 seconds.',
    runeSymbol: 'ᛒ',
  },
  meteor: {
    id: 'meteor',
    name: 'Meteor Tempest',
    hotkey: '5',
    manaCost: 60,
    castDurationMs: 2500,
    cooldownMs: 25000,
    range: 8,
    radius: 3.5,
    damage: 130,
    heal: 0,
    color: '#ff1744',
    glowColor: '#ff5252',
    description: 'Summons a catastrophic cosmic meteor storm shattering the targeted region.',
    runeSymbol: 'ᚱ',
  },
};

export const SPELL_LIST = Object.values(SPELLS);

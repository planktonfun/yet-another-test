// ============================================================
// util.js — small math, random and formatting helpers shared by
// every module. No three.js here so it stays cheap to import.
// ============================================================

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);
export const TAU = Math.PI * 2;

// Deterministic PRNG (mulberry32) so a world seed always builds the same farm.
export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  const rng = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.range = (a, b) => a + (b - a) * rng();
  rng.int = (a, b) => Math.floor(a + (b - a + 1) * rng());
  rng.pick = (arr) => arr[Math.floor(rng() * arr.length)];
  return rng;
}

// Stable hash of two integers into [0,1): per-tile jitter that never changes.
export function hash2(x, z, salt = 0) {
  let h = (x * 374761393 + z * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Smooth value noise for clustering groves and rock fields.
export function valueNoise(x, z, cell, salt) {
  const gx = Math.floor(x / cell), gz = Math.floor(z / cell);
  const fx = smooth(x / cell - gx), fz = smooth(z / cell - gz);
  const a = hash2(gx, gz, salt), b = hash2(gx + 1, gz, salt);
  const c = hash2(gx, gz + 1, salt), d = hash2(gx + 1, gz + 1, salt);
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fz);
}

export function formatGold(n) {
  return Math.floor(n).toLocaleString('en-US');
}

// Minutes since midnight (can exceed 24h for after-midnight) → "8:40 AM".
export function formatClock(min) {
  const m = Math.floor(min / 10) * 10;
  let h = Math.floor(m / 60) % 24;
  const mm = m % 60;
  const am = h < 12;
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${mm < 10 ? '0' : ''}${mm} ${am ? 'AM' : 'PM'}`;
}

export function shuffle(arr, rng = Math.random) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}

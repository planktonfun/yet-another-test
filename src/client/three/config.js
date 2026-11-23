// ============================================================
// config.js — the creator-tunable look of the farm. game_config.json
// seeds window.gameConfig; anything missing or malformed falls back
// to DEFAULTS. The layout (where the buildings stand) is read by the
// shared map (src/shared/domain/map.ts) so the engine and every
// client build the same realm from it.
// ============================================================
import { readLayout } from '../../shared/domain/map.ts';

export { FOOTPRINT, clampLayoutPos, DEFAULT_LAYOUT } from '../../shared/domain/map.ts';

export const DEFAULTS = {
  colors: { shirt: '#e8574a', overalls: '#3d6fb6', hat: '#f0c75e', roof: '#c8553d' },
};

const col = (v, d) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d);

export function readConfig() {
  const g = (typeof window !== 'undefined' && window.gameConfig) || {};
  const colors = {};
  const gc = g.colors || {};
  for (const k of Object.keys(DEFAULTS.colors)) colors[k] = col(gc[k], DEFAULTS.colors[k]);
  return { colors, layout: readLayout(g.layout) };
}

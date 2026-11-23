// ============================================================
// platform.js — outside Astrocade (`npm run dev` → /farm.html) this
// stands in for the host's `lib` API: assets come from assets.json,
// saves go to localStorage, haptics use navigator.vibrate and touch
// controls follow the pointer type. Add ?slot=<name> to the URL to
// keep a separate save per tab, so two farmers can play side by side
// on one machine (open the second tab with ?slot=b and join the
// first one's farm code).
// ============================================================
import assets from './assets.json';
import gameConfig from '../../../astrocade/game_config.json';

const VIBRATE = { tick: 6, tap: 12, success: [12, 40, 24], error: [30, 40, 30], warning: [20, 60, 20], thud: 40 };

export function installPlatform() {
  if (window.lib) return;
  const params = new URLSearchParams(location.search);
  const key = `sunpatch_save_${(params.get('slot') || 'default').replace(/[^\w-]/g, '').slice(0, 16)}`;
  let store = null;
  try { localStorage.setItem('__sunpatch_probe', '1'); localStorage.removeItem('__sunpatch_probe'); store = localStorage; } catch (e) { store = null; }
  let memory = null;
  window.gameConfig = window.gameConfig || JSON.parse(JSON.stringify(gameConfig));
  window.lib = {
    getAsset: (id) => assets[id],
    log: (m) => console.log('[sunpatch]', m),
    showGameParameters: () => {},
    addPlayerScoreToLeaderboard: async () => ({ success: true }),
    getTopNEntriesFromLeaderboard: async () => ({ entries: [] }),
    saveUserGameState: async (state) => {
      const text = JSON.stringify(state);
      if (store) store.setItem(key, text); else memory = text;
      return { success: true };
    },
    getUserGameState: async () => {
      const text = store ? store.getItem(key) : memory;
      return { state: text ? JSON.parse(text) : null };
    },
    deleteUserGameState: async () => {
      if (store) store.removeItem(key);
      memory = null;
      return { success: true };
    },
    shouldUseTouchControls: () => params.get('touch') === '1' || (params.get('touch') !== '0' && matchMedia('(pointer: coarse)').matches),
    haptics: {
      supported: typeof navigator !== 'undefined' && 'vibrate' in navigator,
      play: (p) => {
        const v = typeof p === 'string' ? VIBRATE[p] : Math.round(8 + (p && p.intensity ? p.intensity : 0.5) * 24);
        try { if (v) navigator.vibrate(v); } catch (e) { /* not supported */ }
      },
    },
  };
}

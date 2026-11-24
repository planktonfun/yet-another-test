// ============================================================
// Sunpatch Acres — a cozy 3D farming realm (three.js) that every
// player shares.
//
// Everyone who opens the game joins the same farm, through the
// Micro MMORPG template's netcode: commands are validated by the
// realm's authority, committed as timestamped events and replayed by
// every client, so you see the other farmers till, water, plant,
// harvest, chop and mine as it happens. Your own actions are
// predicted instantly and confirmed (or rolled back) by the realm.
//
// The host calls window.run(mode): 'play' boots the game, 'edit'
// opens the layout editor (drag the buildings around the farm).
// See README.md for the code map.
// ============================================================
import { App } from './src/sunpatch.js';

// The sandboxed iframe has no browser storage, and the template's tab registry reads
// localStorage: give it an in-memory stand-in (nothing here needs to outlive the page).
(function memoryStorage() {
  try {
    window.localStorage.getItem('sunpatch');
  } catch (e) {
    const mem = new Map();
    const storage = {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => { mem.set(k, String(v)); },
      removeItem: (k) => { mem.delete(k); },
      clear: () => { mem.clear(); },
      key: (i) => Array.from(mem.keys())[i] ?? null,
      get length() { return mem.size; },
    };
    try { Object.defineProperty(window, 'localStorage', { value: storage, configurable: true }); } catch (e2) { /* left as is */ }
  }
})();

let app = null;

function run(mode) {
  if (app) {
    try { app.destroy(); } catch (e) { /* previous instance already gone */ }
    app = null;
  }
  app = new App(mode || window.mode || 'play');
}

window.run = run;

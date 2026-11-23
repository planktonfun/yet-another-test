// ============================================================
// Sunpatch Acres — co-op farming in three.js on the template's
// netcode. Dev entry for /farm.html; the Astrocade build
// (scripts/build-astrocade.mjs) uses game/app.js the same way.
// ?mode=edit opens the layout editor.
// ============================================================
import './farm.css';
import { installPlatform } from './platform.js';
import { App } from './game/app.js';

installPlatform();

let app = null;
function run(mode) {
  if (app) {
    try { app.destroy(); } catch (e) { /* previous instance already gone */ }
    app = null;
  }
  app = new App(mode || 'play');
  window.__sunpatch = app;
}

window.run = run;
run(new URLSearchParams(location.search).get('mode') || 'play');

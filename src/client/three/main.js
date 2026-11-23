// ============================================================
// Sunpatch Acres — entry for the three.js client (index.html).
// On Astrocade the platform provides `lib` and calls window.run;
// in this repo platform.js stands in for it. ?mode=edit opens the
// layout editor; ?room=<name> joins another realm (template netcode).
// ============================================================
import './farm.css';
import { installPlatform } from './platform.js';
import { App } from './app.js';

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

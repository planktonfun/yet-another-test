// ============================================================
// Sunpatch Acres — a cozy 3D farming life-sim (three.js) you can
// play alone or with friends.
//
// Restore an overgrown farm one day at a time: till soil, plant
// seasonal seeds, water them, harvest and ship the crops for gold.
// Clear trees and rocks for wood and stone, craft sprinklers and bee
// hives, upgrade tools at Juniper's stall, build a chicken coop and
// fish the pond. Each day runs 6 AM → 2 AM; the night falls when
// every farmer on the farm is in bed.
//
// Co-op: your farm has a code (Menu → Farm & Friends). Friends pick
// "Join a Friend" and enter it to farm with you over PeerJS. Your
// game is the farm's host; theirs predict their own actions and
// follow yours.
//
// The host calls window.run(mode): 'play' boots the game, 'edit'
// opens the layout editor (drag the buildings around the farm).
// See README.md for the code map.
// ============================================================
import { App } from './src/sunpatch.js';

let app = null;

function run(mode) {
  if (app) {
    try { app.destroy(); } catch (e) { /* previous instance already gone */ }
    app = null;
  }
  app = new App(mode || window.mode || 'play');
}

window.run = run;

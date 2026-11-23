// ============================================================
// fishing.js — cast, wait for a bite, then the reel dial: a needle
// sweeps across a gauge and each tap inside the green zone reels the
// fish closer. Bigger fish need more taps, a faster needle and a
// thinner zone; three misses and it slips away.
// ============================================================
import * as THREE from 'three';
import { FISH, ITEMS, ENERGY_COST } from './data.js';
import { buildBobber } from './models.js';
import { CMD } from '../sim/rules.js';

export class Fishing {
  constructor(app) {
    this.app = app;
    this.active = false;
    this.state = 'idle';
    this.bobber = buildBobber();
    this.bobber.visible = false;
    app.stage.scene.add(this.bobber);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    this.line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: '#f5f5f5', transparent: true, opacity: 0.8 }));
    this.line.frustumCulled = false;
    this.line.visible = false;
    app.stage.scene.add(this.line);
    this.target = new THREE.Vector3();
    this.from = new THREE.Vector3();
  }

  tryCast() {
    const app = this.app, p = app.player, W = app.world, farm = app.farm;
    if (this.active || p.busy()) return;
    // find water 1..3 tiles ahead along the facing direction
    const [tx, tz] = p.tile();
    const [dx, dz] = p.dir4;
    let hit = null;
    for (let k = 3; k >= 1; k--) {
      const x = tx + dx * k, z = tz + dz * k;
      if (W.isWater(x, z)) { hit = [x, z]; break; }
    }
    if (!hit) { app.ui.toast('Face the pond to fish', 'rod'); p.startAction('bump'); return; }
    if (!farm.needEnergy(ENERGY_COST.rod)) return;
    this.active = true;
    this.state = 'cast';
    p.holdRod = true;
    p.startAction('rod', () => {
      if (!farm.act({ type: CMD.CAST }).ok) { this.end('reel'); return; }
      this.from.set(p.pos.x + dx * 0.4, 1.2, p.pos.z + dz * 0.4);
      this.target.set(hit[0] + 0.5 + (Math.random() - 0.5) * 0.4, 0.06, hit[1] + 0.5 + (Math.random() - 0.5) * 0.4);
      this.t = 0;
      this.state = 'fly';
      this.bobber.visible = true;
      this.line.visible = true;
      app.sound.play('tap', { rate: 0.6, vol: 0.5 });
    });
  }

  pickFish() {
    const farm = this.app.farm;
    const s = farm.season(), h = farm.hour();
    const night = h >= 19 || h < 6;
    const list = FISH.filter((f) => (!f.seasons || f.seasons.includes(s)) && (!f.night || night) && (!f.day || !night));
    let total = 0;
    for (const f of list) total += f.weight;
    let r = Math.random() * total;
    for (const f of list) { r -= f.weight; if (r <= 0) return f; }
    return list[0];
  }

  press() {
    const app = this.app;
    if (this.state === 'wait' || this.state === 'fly') { this.end('reel'); return; }
    if (this.state === 'bite') {
      this.fish = this.pickFish();
      const d = this.fish.diff;
      this.need = 1 + Math.floor(d / 2);
      this.got = 0;
      this.miss = 0;
      this.speed = 1.6 + d * 0.45;
      this.zoneW = Math.max(0.16, 0.42 - d * 0.05);
      this.needle = -1;
      this.dirN = 1;
      this.newZone();
      this.state = 'reel';
      app.ui.showDial(true);
      app.ui.updateDial(this);
      app.haptic('tap');
      return;
    }
    if (this.state === 'reel') {
      const inZone = Math.abs(this.needle - this.zone) <= this.zoneW / 2;
      if (inZone) {
        this.got++;
        app.haptic('tick');
        app.sound.play('splash', { vol: 0.4, rate: 1.3 });
        app.view.spawnRipple(this.bobber.position.x, this.bobber.position.z, 0.5);
        if (this.got >= this.need) { this.catch(); return; }
        this.newZone();
        this.speed *= 1.08;
      } else {
        this.miss++;
        app.haptic('error');
        app.ui.dialMiss();
        if (this.miss >= 3) {
          app.ui.toast('It got away…', 'rod');
          this.end('lost');
          return;
        }
      }
      app.ui.updateDial(this);
    }
  }

  newZone() {
    const half = this.zoneW / 2;
    let z;
    do { z = -0.85 + half + Math.random() * (1.7 - this.zoneW); } while (Math.abs(z - this.needle) < 0.25);
    this.zone = z;
  }

  catch() {
    const app = this.app, farm = app.farm;
    const id = this.fish.id;
    farm.act({ type: CMD.CATCH, item: id }, { quiet: true });
    app.sound.play('catch');
    app.haptic('success');
    app.fx.emit(this.bobber.position.x, 0.3, this.bobber.position.z, { n: 16, colors: ['#ffffff', '#9fd3f2', ITEMS[id].color], speed: 1.5, up: 3, life: 0.7, size: 0.12 });
    app.ui.catchCard(id);
    this.end('caught');
  }

  end(why) {
    const app = this.app;
    this.active = false;
    this.state = 'idle';
    this.bobber.visible = false;
    this.line.visible = false;
    app.player.holdRod = false;
    app.player.tools.rod.visible = false;
    app.ui.showDial(false);
    app.ui.showBite(false);
    if (why === 'reel') app.sound.play('tap', { rate: 0.7, vol: 0.4 });
  }

  update(dt, moving) {
    if (!this.active) return;
    const app = this.app;
    if (moving && (this.state === 'wait' || this.state === 'fly' || this.state === 'bite')) { this.end('reel'); return; }
    const b = this.bobber;
    if (this.state === 'fly') {
      this.t += dt / 0.45;
      const k = Math.min(1, this.t);
      b.position.lerpVectors(this.from, this.target, k);
      b.position.y = this.from.y * (1 - k) + 0.06 + Math.sin(k * Math.PI) * 1.2;
      if (k >= 1) {
        this.state = 'wait';
        this.wait = 1.5 + Math.random() * 3.8;
        this.nibble = 0.6 + Math.random();
        app.sound.play('splash', { vol: 0.6 });
        app.view.spawnRipple(this.target.x, this.target.z, 0.5);
      }
    } else if (this.state === 'wait') {
      this.wait -= dt;
      this.nibble -= dt;
      b.position.y = 0.06 + Math.sin(performance.now() / 300) * 0.015;
      if (this.nibble <= 0) {
        this.nibble = 0.8 + Math.random() * 1.2;
        b.position.y -= 0.04;
        app.view.spawnRipple(b.position.x, b.position.z, 0.25);
      }
      if (this.wait <= 0) {
        this.state = 'bite';
        this.biteT = 1.15;
        b.position.y = -0.02;
        app.view.spawnRipple(b.position.x, b.position.z, 0.7);
        app.sound.play('splash', { vol: 0.9, rate: 0.9 });
        app.haptic('warning');
        app.ui.showBite(true);
      }
    } else if (this.state === 'bite') {
      this.biteT -= dt;
      b.position.y = -0.02 + Math.sin(performance.now() / 50) * 0.02;
      if (this.biteT <= 0) {
        app.ui.toast('Too slow — it swam off', 'rod');
        this.end('lost');
        return;
      }
    } else if (this.state === 'reel') {
      this.needle += this.dirN * this.speed * dt;
      if (this.needle > 1) { this.needle = 1; this.dirN = -1; }
      if (this.needle < -1) { this.needle = -1; this.dirN = 1; }
      b.position.y = 0.04 + Math.sin(performance.now() / 90) * 0.03;
      app.ui.updateDial(this);
    }
    // fishing line from rod tip to bobber
    const p = app.player;
    const tip = new THREE.Vector3(p.pos.x + Math.sin(p.face) * 1.0, 1.35, p.pos.z + Math.cos(p.face) * 1.0);
    const a = this.line.geometry.attributes.position;
    a.setXYZ(0, tip.x, tip.y, tip.z);
    a.setXYZ(1, b.position.x, b.position.y + 0.08, b.position.z);
    a.needsUpdate = true;
  }

  dispose() {
    this.app.stage.scene.remove(this.bobber);
    this.app.stage.scene.remove(this.line);
  }
}

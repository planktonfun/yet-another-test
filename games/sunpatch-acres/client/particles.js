// ============================================================
// particles.js — one pooled point-sprite system for every puff of
// dirt, splash, wood chip, sparkle and chimney smoke, plus the
// weather layer (rain streaks, snowflakes, falling leaves and
// summer-night fireflies) that follows the camera.
// ============================================================
import * as THREE from 'three';

const VS = `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
varying float vAlpha;
varying vec3 vColor;
uniform float uScale;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale / -mv.z;
  vAlpha = aAlpha;
  vColor = aColor;
}`;
const FS = `
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d);
  if (r > 0.5) discard;
  float a = smoothstep(0.5, 0.28, r) * vAlpha;
  gl_FragColor = vec4(vColor, a);
  #include <colorspace_fragment>
}`;

const _c = new THREE.Color();

export class Particles {
  constructor(scene, max = 700) {
    this.max = max;
    this.n = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false,
      uniforms: { uScale: { value: 1000 } },
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
    // per-particle sim state
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.s0 = new Float32Array(max);
    this.s1 = new Float32Array(max);
    this.a0 = new Float32Array(max);
    this.wob = new Float32Array(max);
  }

  setScale(pixelRatio, fov) {
    this.mat.uniforms.uScale.value = (1280 * pixelRatio * 0.5) / Math.tan(THREE.MathUtils.degToRad(fov / 2));
  }

  // o: { n, colors:[hex], speed, up, spread, life, size, size1, gravity, drag, alpha, jitter, wobble }
  emit(x, y, z, o) {
    const n = o.n || 8;
    const colors = o.colors || ['#ffffff'];
    for (let k = 0; k < n; k++) {
      if (this.n >= this.max) return;
      const i = this.n++;
      const j = o.jitter || 0.15;
      this.pos[i * 3] = x + (Math.random() - 0.5) * j;
      this.pos[i * 3 + 1] = y + (Math.random() - 0.5) * j * 0.5;
      this.pos[i * 3 + 2] = z + (Math.random() - 0.5) * j;
      const a = Math.random() * Math.PI * 2;
      const sp = (o.speed ?? 1.5) * (0.4 + Math.random() * 0.6);
      const spread = o.spread ?? 1;
      this.vel[i * 3] = Math.cos(a) * sp * spread + (o.vx || 0);
      this.vel[i * 3 + 1] = (o.up ?? 2) * (0.6 + Math.random() * 0.6);
      this.vel[i * 3 + 2] = Math.sin(a) * sp * spread + (o.vz || 0);
      _c.set(colors[Math.floor(Math.random() * colors.length)]);
      this.col[i * 3] = _c.r; this.col[i * 3 + 1] = _c.g; this.col[i * 3 + 2] = _c.b;
      const life = (o.life ?? 0.6) * (0.7 + Math.random() * 0.6);
      this.life[i] = life; this.maxLife[i] = life;
      this.grav[i] = o.gravity ?? 9;
      this.drag[i] = o.drag ?? 1.5;
      this.s0[i] = (o.size ?? 0.12) * (0.7 + Math.random() * 0.6);
      this.s1[i] = o.size1 != null ? o.size1 : this.s0[i] * 0.4;
      this.a0[i] = o.alpha ?? 1;
      this.wob[i] = o.wobble || 0;
    }
  }

  update(dt, time) {
    let n = this.n;
    for (let i = 0; i < n; i++) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        n--;
        if (i !== n) this.copy(n, i);
        i--;
        continue;
      }
      const d = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= d; this.vel[i * 3 + 2] *= d;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * d - this.grav[i] * dt;
      if (this.wob[i]) {
        this.vel[i * 3] += Math.sin(time * 3 + i) * this.wob[i] * dt;
        this.vel[i * 3 + 2] += Math.cos(time * 2.3 + i * 1.7) * this.wob[i] * dt;
      }
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.pos[i * 3 + 1] < 0.02) { this.pos[i * 3 + 1] = 0.02; this.vel[i * 3 + 1] *= -0.3; }
      const k = 1 - this.life[i] / this.maxLife[i];
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * k;
      this.alpha[i] = this.a0[i] * Math.min(1, (1 - k) * 2.5) * Math.min(1, k * 12 + 0.2);
    }
    this.n = n;
    this.geo.setDrawRange(0, n);
    const a = this.geo.attributes;
    a.position.needsUpdate = true; a.aColor.needsUpdate = true; a.aSize.needsUpdate = true; a.aAlpha.needsUpdate = true;
  }

  copy(from, to) {
    for (let k = 0; k < 3; k++) {
      this.pos[to * 3 + k] = this.pos[from * 3 + k];
      this.vel[to * 3 + k] = this.vel[from * 3 + k];
      this.col[to * 3 + k] = this.col[from * 3 + k];
    }
    this.life[to] = this.life[from]; this.maxLife[to] = this.maxLife[from];
    this.grav[to] = this.grav[from]; this.drag[to] = this.drag[from];
    this.s0[to] = this.s0[from]; this.s1[to] = this.s1[from];
    this.a0[to] = this.a0[from]; this.wob[to] = this.wob[from];
    this.size[to] = this.size[from]; this.alpha[to] = this.alpha[from];
  }

  clear() { this.n = 0; this.geo.setDrawRange(0, 0); }

  dispose() {
    this.points.parent && this.points.parent.remove(this.points);
    this.geo.dispose();
    this.mat.dispose();
  }
}

// ---------- weather ----------
const RAIN = 520, SNOW = 420;

export class Weather {
  constructor(scene, particles) {
    this.scene = scene;
    this.fx = particles;
    this.kind = 'sun';
    const rg = new THREE.BufferGeometry();
    this.rainPos = new Float32Array(RAIN * 6);
    rg.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: '#d6e6f5', transparent: true, opacity: 0.55, depthWrite: false }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    scene.add(this.rain);
    this.drops = new Float32Array(RAIN * 3);
    const sg = new THREE.BufferGeometry();
    this.snowPos = new Float32Array(SNOW * 3);
    sg.setAttribute('position', new THREE.BufferAttribute(this.snowPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.snow = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#ffffff', size: 0.12, transparent: true, opacity: 0.9, depthWrite: false }));
    this.snow.frustumCulled = false;
    this.snow.visible = false;
    scene.add(this.snow);
    this.ambientTimer = 0;
    this.seeded = false;
  }

  set(kind) {
    this.kind = kind;
    this.rain.visible = kind === 'rain';
    this.snow.visible = kind === 'snow';
    this.seeded = false;
  }

  update(dt, time, focus, season, night, treeSpots) {
    const fx = focus.x, fz = focus.z;
    if (this.kind === 'rain') {
      if (!this.seeded) {
        for (let i = 0; i < RAIN; i++) {
          this.drops[i * 3] = fx + (Math.random() - 0.5) * 26;
          this.drops[i * 3 + 1] = Math.random() * 14;
          this.drops[i * 3 + 2] = fz + (Math.random() - 0.5) * 30 - 3;
        }
        this.seeded = true;
      }
      for (let i = 0; i < RAIN; i++) {
        let y = this.drops[i * 3 + 1] - dt * 16;
        if (y < 0) {
          if (Math.random() < 0.04) this.fx.emit(this.drops[i * 3], 0.05, this.drops[i * 3 + 2], { n: 2, colors: ['#e6f2ff'], speed: 0.6, up: 1.2, life: 0.25, size: 0.05, gravity: 7 });
          y += 14;
          this.drops[i * 3] = fx + (Math.random() - 0.5) * 26;
          this.drops[i * 3 + 2] = fz + (Math.random() - 0.5) * 30 - 3;
        }
        this.drops[i * 3 + 1] = y;
        const x = this.drops[i * 3], z = this.drops[i * 3 + 2];
        this.rainPos.set([x, y, z, x - 0.05, y + 0.45, z - 0.02], i * 6);
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
    } else if (this.kind === 'snow') {
      if (!this.seeded) {
        for (let i = 0; i < SNOW; i++) {
          this.snowPos[i * 3] = fx + (Math.random() - 0.5) * 26;
          this.snowPos[i * 3 + 1] = Math.random() * 12;
          this.snowPos[i * 3 + 2] = fz + (Math.random() - 0.5) * 30 - 3;
        }
        this.seeded = true;
      }
      for (let i = 0; i < SNOW; i++) {
        let y = this.snowPos[i * 3 + 1] - dt * 1.3;
        this.snowPos[i * 3] += Math.sin(time * 1.3 + i) * dt * 0.4;
        if (y < 0) {
          y += 12;
          this.snowPos[i * 3] = fx + (Math.random() - 0.5) * 26;
          this.snowPos[i * 3 + 2] = fz + (Math.random() - 0.5) * 30 - 3;
        }
        this.snowPos[i * 3 + 1] = y;
      }
      this.snow.geometry.attributes.position.needsUpdate = true;
    }
    // ambient life
    this.ambientTimer -= dt;
    if (this.ambientTimer <= 0) {
      this.ambientTimer = 0.25;
      if (season === 2 && treeSpots.length && this.kind !== 'rain') {
        const t = treeSpots[Math.floor(Math.random() * treeSpots.length)];
        this.fx.emit(t.x, 1.4, t.z, { n: 1, colors: ['#e0782f', '#f2a93b', '#c94f2a'], speed: 0.4, up: 0.2, life: 3.5, size: 0.09, size1: 0.09, gravity: 0.35, drag: 0.6, wobble: 1.6, jitter: 1 });
      }
      if (season === 0 && treeSpots.length && Math.random() < 0.5 && this.kind !== 'rain') {
        const t = treeSpots[Math.floor(Math.random() * treeSpots.length)];
        this.fx.emit(t.x, 1.4, t.z, { n: 1, colors: ['#f7b6cf', '#ffd6e5'], speed: 0.4, up: 0.2, life: 3, size: 0.07, size1: 0.07, gravity: 0.3, drag: 0.6, wobble: 1.8, jitter: 1 });
      }
      if (season === 1 && night > 0.6 && this.kind === 'sun') {
        for (let k = 0; k < 2; k++) {
          this.fx.emit(fx + (Math.random() - 0.5) * 16, 0.4 + Math.random() * 1.2, fz + (Math.random() - 0.5) * 18, { n: 1, colors: ['#e9ff8a', '#fff59a'], speed: 0.3, up: 0.1, life: 2.6, size: 0.12, size1: 0.05, gravity: 0, drag: 0.2, wobble: 1.2, jitter: 0.5 });
        }
      }
    }
  }

  dispose() {
    this.scene.remove(this.rain); this.scene.remove(this.snow);
    this.rain.geometry.dispose(); this.snow.geometry.dispose();
  }
}

// ============================================================
// stage.js — renderer, camera and lighting. Owns the day/night
// palette (sun arc, sky colour, fog, the farmer's lantern) and the
// camera modes: follow the farmer, orbit the farm (title screen)
// or frame the whole map (edit mode).
// ============================================================
import * as THREE from 'three';
import { clamp, lerp } from './util.js';
import { MAP_W, MAP_H } from './palette.js';

export const VIEW_W = 720, VIEW_H = 1280;

// hour → palette. Interpolated linearly between keys.
const KEYS = [
  [5.0,  '#2a3358', '#56679e', '#262a3c', 0.55, '#a7b8ff', 0.35],
  [6.0,  '#f2c6a6', '#ffd9b8', '#6b5a48', 1.0, '#ffb47a', 1.4],
  [7.5,  '#a9d8f2', '#d4ebff', '#6f6048', 1.25, '#ffe9c7', 2.3],
  [12.0, '#8fd0f5', '#ddf0ff', '#72624a', 1.35, '#fff8ec', 2.7],
  [16.5, '#96cdef', '#d6ebff', '#74624a', 1.3, '#fff0d6', 2.5],
  [18.3, '#f1ae7c', '#ffd2a8', '#6b5244', 1.1, '#ffaa66', 1.8],
  [19.6, '#7a68a6', '#a593d4', '#3e3550', 0.78, '#ff8a6a', 0.7],
  [21.0, '#1f2b4d', '#51669f', '#222538', 0.6, '#9db4ff', 0.45],
  [27.0, '#1f2b4d', '#51669f', '#222538', 0.6, '#9db4ff', 0.45],
];
const _proj = new THREE.Vector3();
const _a = new THREE.Color(), _b = new THREE.Color(), _gray = new THREE.Color('#8e9aa6'), _snow = new THREE.Color('#c9d6e2');

export class Stage {
  constructor(container, quality = 'high') {
    this.container = container;
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.className = 'gl';
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#8fd0f5');
    this.scene.fog = new THREE.Fog('#8fd0f5', 34, 78);

    this.camera = new THREE.PerspectiveCamera(40, VIEW_W / VIEW_H, 0.5, 240);
    this.camera.position.set(MAP_W / 2, 20, MAP_H / 2 + 14);

    this.hemi = new THREE.HemisphereLight('#ddf0ff', '#72624a', 1.3);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#fff8ec', 2.7);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -16; sc.right = 16; sc.top = 16; sc.bottom = -16; sc.near = 1; sc.far = 90;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.025;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    this.lantern = new THREE.PointLight('#ffc773', 0, 8, 1.4);
    this.scene.add(this.lantern);

    this.focus = new THREE.Vector3(MAP_W / 2, 0, MAP_H / 2);
    this.camMode = 'follow';
    this.zoom = 22;
    this.orbitAngle = 0;
    this.night = 0;
    this.shake = 0;
    this._look = new THREE.Vector3();
    this._want = new THREE.Vector3();
    this.setQuality(quality);
  }

  setQuality(q) {
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    const touch = !!(window.lib && window.lib.shouldUseTouchControls && window.lib.shouldUseTouchControls());
    const cap = q === 'low' ? 0.75 : touch ? 1.25 : 1.5;
    this.basePR = Math.min(dpr, cap);
    this.prScale = 1;
    this.applyPR();
    const size = q === 'low' ? 1024 : 2048;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    }
  }

  applyPR() {
    this.renderer.setPixelRatio(Math.max(0.5, this.basePR * this.prScale));
    this.renderer.setSize(VIEW_W, VIEW_H, false);
  }

  // Called by the main loop with a smoothed frame time; lowers resolution on slow devices.
  adapt(avgMs) {
    if (avgMs > 26 && this.prScale > 0.6) { this.prScale = Math.max(0.6, this.prScale - 0.1); this.applyPR(); return true; }
    return false;
  }

  setFocus(x, z, snap = false) {
    this.focus.set(x, 0, z);
    if (snap) this.updateCamera(1, true);
  }

  updateCamera(dt, snap = false) {
    const cam = this.camera;
    if (this.camMode === 'orbit') {
      this.orbitAngle += dt * 0.06;
      const cx = MAP_W / 2, cz = MAP_H / 2;
      this._want.set(cx + Math.sin(this.orbitAngle) * 25, 23, cz + Math.cos(this.orbitAngle) * 25);
      this._look.set(cx, 0, cz);
      cam.position.lerp(this._want, snap ? 1 : 1 - Math.exp(-dt * 2));
      cam.lookAt(this._look);
      return;
    }
    if (this.camMode === 'overview') {
      const pitch = 1.12;
      const need = MAP_W + 2;
      const d = need / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect);
      this._look.set(MAP_W / 2, 0, MAP_H / 2 + 1.5);
      this._want.set(this._look.x, Math.sin(pitch) * d, this._look.z + Math.cos(pitch) * d);
      cam.position.copy(this._want);
      cam.lookAt(this._look);
      return;
    }
    const pitch = 0.98;
    const d = this.zoom;
    const f = this.focus;
    this._want.set(f.x, Math.sin(pitch) * d, f.z + Math.cos(pitch) * d + 1.1);
    const k = snap ? 1 : 1 - Math.exp(-dt * 7);
    cam.position.lerp(this._want, k);
    this._look.set(cam.position.x, 0.4, cam.position.z - Math.cos(pitch) * d);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      const s = this.shake * 0.25;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
    }
    cam.lookAt(this._look);
  }

  // hour may exceed 24 (after midnight). weather: 'sun' | 'rain' | 'snow'.
  setTime(hour, weather) {
    let i = 0;
    while (i < KEYS.length - 2 && hour > KEYS[i + 1][0]) i++;
    const A = KEYS[i], B = KEYS[i + 1];
    const t = clamp((hour - A[0]) / (B[0] - A[0]), 0, 1);
    const mix = (ka, kb, out) => out.copy(_a.set(ka)).lerp(_b.set(kb), t);
    const sky = mix(A[1], B[1], new THREE.Color());
    mix(A[2], B[2], this.hemi.color);
    mix(A[3], B[3], this.hemi.groundColor);
    let hemiI = lerp(A[4], B[4], t);
    mix(A[5], B[5], this.sun.color);
    let sunI = lerp(A[6], B[6], t);
    if (weather === 'rain') {
      sky.lerp(_gray, 0.6);
      this.hemi.color.lerp(_gray, 0.4);
      sunI *= 0.38; hemiI *= 0.9;
    } else if (weather === 'snow') {
      sky.lerp(_snow, 0.5);
      sunI *= 0.6; hemiI *= 1.05;
    }
    this.hemi.intensity = hemiI;
    this.sun.intensity = sunI;
    this.scene.background.copy(sky);
    this.scene.fog.color.copy(sky);
    this.scene.fog.near = weather === 'rain' ? 24 : 34;
    this.scene.fog.far = weather === 'rain' ? 60 : 80;
    if (this.camMode === 'overview') { this.scene.fog.near = 110; this.scene.fog.far = 230; }
    this.night = hour < 6.3 ? clamp((6.3 - hour) / 0.8, 0, 1) : clamp((hour - 18.6) / 1.6, 0, 1);

    // sun arc east → west, always a little to the south so shadows fall away from the camera
    const day = clamp((hour - 6) / 14, 0, 1);
    const az = lerp(-1.05, 1.05, day);
    const elev = Math.sin(day * Math.PI);
    const f = this.focus;
    const tx = Math.round(f.x * 4) / 4, tz = Math.round(f.z * 4) / 4;
    if (this.night > 0.85) this.sun.position.set(tx - 10, 26, tz + 14);
    else this.sun.position.set(tx - Math.sin(az) * 20, 9 + elev * 22, tz + 15);
    this.sun.target.position.set(tx, 0, tz);
    this.lantern.intensity = this.night * 3.2;
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  // Screen (720×1280 space) → point on the ground plane.
  pickGround(sx, sy) {
    const ndc = new THREE.Vector2((sx / VIEW_W) * 2 - 1, -(sy / VIEW_H) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const out = new THREE.Vector3();
    return ray.ray.intersectPlane(plane, out) ? out : null;
  }

  project(x, y, z, out = { x: 0, y: 0, vis: true }) {
    const p = _proj.set(x, y, z).project(this.camera);
    out.x = (p.x + 1) / 2 * VIEW_W;
    out.y = (1 - p.y) / 2 * VIEW_H;
    out.vis = p.z < 1;
    return out;
  }

  dispose() {
    this.renderer.dispose();
    try { this.renderer.forceContextLoss(); } catch (e) { /* ignore */ }
    this.renderer.domElement.remove();
  }
}

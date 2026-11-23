// ============================================================
// models.js — every 3D model, built procedurally from primitives.
// Static things are merged into one vertex-coloured, flat-shaded
// BufferGeometry so a whole tree (or a whole field of trees, via
// instancing) is one draw call. Animated characters stay as small
// rigs of separate meshes.
// ============================================================
import * as THREE from 'three';
import { CROPS, SEASONS } from './palette.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

// ---------- shared materials ----------
export const SHARED = { uTime: { value: 0 } };

function addSway(mat, amp, key) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = SHARED.uTime;
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      {
        vec4 wp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        wp = modelMatrix * wp;
        float h = max(position.y, 0.0);
        float s = sin(uTime * 1.7 + wp.x * 0.8 + wp.z * 0.6) + 0.45 * sin(uTime * 2.9 + wp.x * 1.9 - wp.z);
        transformed.x += s * ${amp.toFixed(4)} * h;
        transformed.z += s * ${(amp * 0.5).toFixed(4)} * h;
      }`
    );
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

let MATS = null;
export function materials() {
  if (MATS) return MATS;
  MATS = {
    base: new THREE.MeshLambertMaterial({ vertexColors: true }),
    tree: addSway(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.018, 'swayTree'),
    crop: addSway(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.07, 'swayCrop'),
    grass: addSway(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.22, 'swayGrass'),
    glow: new THREE.MeshLambertMaterial({ color: '#b9e3ff', emissive: '#ffcf73', emissiveIntensity: 0 }),
    lamp: new THREE.MeshBasicMaterial({ color: '#fff2c4' }),
    water: new THREE.MeshPhongMaterial({ color: '#4aa3cf', specular: '#ffffff', shininess: 90, transparent: true, opacity: 0.86 }),
    wellWater: new THREE.MeshPhongMaterial({ color: '#2e6f99', specular: '#ffffff', shininess: 60 }),
    flat: (hex) => new THREE.MeshLambertMaterial({ color: hex }),
  };
  return MATS;
}

// ---------- geometry helpers ----------
const P = {
  box: (w, h, d) => new THREE.BoxGeometry(w, h, d),
  cyl: (rt, rb, h, s = 8) => new THREE.CylinderGeometry(rt, rb, h, s),
  cone: (r, h, s = 7) => new THREE.ConeGeometry(r, h, s),
  sph: (r, w = 8, h = 6) => new THREE.SphereGeometry(r, w, h),
  ico: (r, d = 0) => new THREE.IcosahedronGeometry(r, d),
  dode: (r) => new THREE.DodecahedronGeometry(r, 0),
  torus: (r, t, rs = 6, ts = 12) => new THREE.TorusGeometry(r, t, rs, ts),
};
export { P };

export function prismGeo(w, h, d) {
  const x0 = -w / 2, x1 = w / 2, z = d / 2;
  const A0 = [x0, 0, -z], B0 = [x0, 0, z], C0 = [x0, h, 0];
  const A1 = [x1, 0, -z], B1 = [x1, 0, z], C1 = [x1, h, 0];
  const t = [A0, B0, C0, A1, C1, B1, B0, B1, C1, B0, C1, C0, A0, C0, C1, A0, C1, A1, A0, A1, B1, A0, B1, B0];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(t.flat()), 3));
  g.computeVertexNormals();
  return g;
}

// part = { g, c, p:[x,y,z], r:[x,y,z], s:number|[x,y,z], j: colour jitter, cf: (pos)=>colour, smooth: keep normals }
export function merge(parts) {
  let total = 0;
  const list = [];
  for (const part of parts) {
    let g = part.g.index ? part.g.toNonIndexed() : part.g.clone();
    const r = part.r || [0, 0, 0];
    _e.set(r[0], r[1], r[2]);
    _q.setFromEuler(_e);
    const s = part.s == null ? 1 : part.s;
    if (typeof s === 'number') _s.set(s, s, s); else _s.set(s[0], s[1], s[2]);
    const p = part.p || [0, 0, 0];
    _m.compose(_p.set(p[0], p[1], p[2]), _q, _s);
    g.applyMatrix4(_m);
    if (!part.smooth) g.computeVertexNormals();
    list.push([g, part]);
    total += g.attributes.position.count;
    part.g.dispose && part.g !== g && !part.keep && part.g.dispose();
  }
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
  let o = 0;
  for (const [g, part] of list) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    const pa = g.attributes.position.array;
    _c.set(part.c || '#ffffff');
    const jit = part.j || 0;
    for (let i = 0; i < n; i += 3) {
      const k = jit ? 1 + (Math.random() * 2 - 1) * jit : 1;
      for (let v = 0; v < 3 && i + v < n; v++) {
        const vi = (o + i + v) * 3;
        if (part.cf) {
          const cc = part.cf(pa[(i + v) * 3], pa[(i + v) * 3 + 1], pa[(i + v) * 3 + 2]);
          _c.set(cc);
        }
        col[vi] = _c.r * k; col[vi + 1] = _c.g * k; col[vi + 2] = _c.b * k;
      }
    }
    o += n;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

const shade = (hex, k) => '#' + _c.set(hex).multiplyScalar(k).getHexString();

// ---------- nature ----------
export function geoTree(season, big = false) {
  const S = SEASONS[season];
  const k = big ? 1.25 : 1;
  const parts = [{ g: P.cyl(0.09 * k, 0.14 * k, 1.0 * k, 6), c: '#7d5130', p: [0, 0.5 * k, 0], j: 0.05 }];
  if (season === 3) {
    parts.push({ g: P.cyl(0.03, 0.05, 0.7, 5), c: '#6e4a2c', p: [0.18, 1.05 * k, 0], r: [0, 0, -0.7] });
    parts.push({ g: P.cyl(0.03, 0.05, 0.6, 5), c: '#6e4a2c', p: [-0.16, 1.1 * k, 0.05], r: [0.2, 0, 0.8] });
    parts.push({ g: P.cyl(0.03, 0.05, 0.6, 5), c: '#6e4a2c', p: [0, 1.25 * k, 0], r: [0, 0, 0.1] });
    parts.push({ g: P.ico(0.16, 0), c: '#ffffff', p: [0, 1.55 * k, 0], s: [1.2, 0.5, 1.2] });
    parts.push({ g: P.ico(0.12, 0), c: '#ffffff', p: [0.38, 1.33 * k, 0], s: [1.2, 0.5, 1.2] });
    return merge(parts);
  }
  const blobs = [[0, 1.3, 0, 0.62], [0.33, 1.02, 0.18, 0.46], [-0.32, 1.08, -0.1, 0.45], [0.05, 1.05, -0.32, 0.42]];
  blobs.forEach((b, i) => parts.push({ g: P.ico(b[3] * k, 0), c: i % 2 ? S.leaf2 : S.leaf, p: [b[0] * k, b[1] * k, b[2] * k], j: 0.1, r: [i, i * 2, 0] }));
  if (season === 0) {
    for (let i = 0; i < 5; i++) {
      const a = i * 1.3;
      parts.push({ g: P.ico(0.09, 0), c: S.blossom, p: [Math.cos(a) * 0.45 * k, (1.25 + (i % 2) * 0.25) * k, Math.sin(a) * 0.45 * k], j: 0.05 });
    }
  } else if (season === 2) {
    parts.push({ g: P.ico(0.1, 0), c: S.blossom, p: [0.4 * k, 1.35 * k, 0.3 * k] });
  }
  return merge(parts);
}

export function geoPine(season, big = false) {
  const k = big ? 1.3 : 1;
  const green = season === 2 ? '#3f7a3a' : '#2f6e3d';
  const parts = [{ g: P.cyl(0.08 * k, 0.12 * k, 0.6 * k, 6), c: '#6f4a2b', p: [0, 0.3 * k, 0] }];
  const tiers = [[0.62, 0.85, 0.78], [0.5, 0.75, 1.2], [0.36, 0.65, 1.58]];
  tiers.forEach((t, i) => {
    parts.push({ g: P.cone(t[0] * k, t[1] * k, 7), c: shade(green, 1 + i * 0.08), p: [0, t[2] * k, 0], r: [0, i * 0.5, 0], j: 0.08 });
    if (season === 3) parts.push({ g: P.cone(t[0] * 0.72 * k, t[1] * 0.42 * k, 7), c: '#ffffff', p: [0, (t[2] + t[1] * 0.3) * k, 0], r: [0, i * 0.5, 0] });
  });
  return merge(parts);
}

export function geoStump() {
  return merge([
    { g: P.cyl(0.2, 0.25, 0.24, 8), c: '#7a4e2a', p: [0, 0.12, 0], j: 0.06 },
    { g: P.cyl(0.18, 0.18, 0.03, 8), c: '#d4ad74', p: [0, 0.25, 0] },
    { g: P.cyl(0.04, 0.07, 0.25, 5), c: '#6d4426', p: [0.22, 0.06, 0.05], r: [0, 0, -1.2] },
  ]);
}

export function geoRock() {
  return merge([
    { g: P.dode(0.3), c: '#9aa1a8', p: [0, 0.14, 0], s: [1, 0.62, 0.9], j: 0.12 },
    { g: P.dode(0.14), c: '#8a9198', p: [0.24, 0.06, 0.12], s: [1, 0.7, 1], j: 0.12 },
  ]);
}

export function geoBoulder() {
  return merge([
    { g: P.dode(0.46), c: '#878d94', p: [0, 0.28, 0], s: [1.08, 0.78, 1], j: 0.12 },
    { g: P.dode(0.22), c: '#7a8087', p: [0.36, 0.1, 0.22], j: 0.12 },
    { g: P.dode(0.18), c: '#959ba2', p: [-0.34, 0.08, 0.2], j: 0.12 },
    { g: P.dode(0.1), c: '#b48a4e', p: [0.05, 0.62, 0.1] },
  ]);
}

export function geoWeed(season) {
  const S = SEASONS[season];
  const c = season === 3 ? '#a7b7a3' : shade(S.tuft, 0.92);
  const parts = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const h = 0.32 + (i % 3) * 0.08;
    parts.push({ g: P.cone(0.05, h, 4), c: i % 2 ? c : shade(c, 1.15), p: [Math.cos(a) * 0.08, h / 2, Math.sin(a) * 0.08], r: [Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45] });
  }
  if (season < 2) parts.push({ g: P.ico(0.05, 0), c: season === 0 ? '#ffffff' : '#ffd84d', p: [0.06, 0.42, 0.04] });
  return merge(parts);
}

export function geoBranch() {
  return merge([
    { g: P.cyl(0.035, 0.045, 0.62, 5), c: '#7b5230', p: [0, 0.04, 0], r: [0, 0.3, Math.PI / 2] },
    { g: P.cyl(0.025, 0.03, 0.36, 5), c: '#6e4828', p: [0.05, 0.05, 0.08], r: [0, -0.8, Math.PI / 2] },
    { g: P.ico(0.06, 0), c: '#5f9a3e', p: [-0.22, 0.06, -0.04], s: [1, 0.4, 1] },
  ]);
}

export function geoTuft(season) {
  const S = SEASONS[season];
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1;
    parts.push({ g: P.cone(0.028, 0.2 + i * 0.03, 3), c: i === 1 ? S.tuft : shade(S.tuft, 1.12), p: [Math.cos(a) * 0.04, 0.1, Math.sin(a) * 0.04], r: [Math.sin(a) * 0.4, a, -Math.cos(a) * 0.4] });
  }
  return merge(parts);
}

export function geoFlower(color) {
  return merge([
    { g: P.cyl(0.012, 0.012, 0.16, 3), c: '#4f8f3a', p: [0, 0.08, 0] },
    { g: P.ico(0.045, 0), c: color, p: [0, 0.17, 0], s: [1, 0.6, 1] },
    { g: P.ico(0.02, 0), c: '#ffe066', p: [0, 0.19, 0] },
  ]);
}

export function geoSoil() {
  const parts = [{ g: P.box(0.96, 0.06, 0.96), c: '#8a5a35', p: [0, 0.03, 0], j: 0.04 }];
  for (let i = -1; i <= 1; i++) parts.push({ g: P.box(0.88, 0.035, 0.16), c: '#9b6a40', p: [0, 0.07, i * 0.29], j: 0.05 });
  return merge(parts);
}

// ---------- crops ----------
function blades(n, h, color, spread = 0.35, r0 = 0.03, y0 = 0.06) {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    parts.push({ g: P.cone(r0, h, 4), c: i % 2 ? color : shade(color, 1.18), p: [Math.cos(a) * 0.04, y0 + h / 2, Math.sin(a) * 0.04], r: [Math.sin(a) * spread, 0, -Math.cos(a) * spread] });
  }
  return parts;
}

function cropParts(id, stage) {
  const L = CROPS[id].look;
  const leaf = L.leaf;
  if (stage === 0) {
    return [
      { g: P.sph(0.09, 6, 4), c: '#7a4b2b', p: [0, 0.07, 0], s: [1, 0.35, 1] },
      { g: P.cyl(0.012, 0.012, 0.08, 3), c: '#6fbf4a', p: [0, 0.12, 0] },
      { g: P.sph(0.03, 5, 3), c: '#7fd15a', p: [0.03, 0.16, 0], s: [1.6, 0.4, 0.9] },
      { g: P.sph(0.03, 5, 3), c: '#7fd15a', p: [-0.03, 0.16, 0], s: [1.6, 0.4, 0.9] },
    ];
  }
  const g = stage === 1 ? 0.5 : stage === 2 ? 0.8 : 1;
  const ripe = stage === 3;
  const parts = [];
  switch (L.kind) {
    case 'bulb': {
      parts.push(...blades(5, 0.34 * g, leaf, 0.5, 0.045));
      if (stage >= 2) {
        const r = ripe ? 0.14 : 0.08;
        parts.push({ g: P.sph(r, 8, 6), c: L.color, p: [0, 0.06 + r * 0.35, 0], s: [1, 0.85, 1] });
        parts.push({ g: P.sph(r * 0.95, 8, 4), c: L.top, p: [0, 0.06 + r * 0.7, 0], s: [1, 0.45, 1] });
      }
      break;
    }
    case 'root': {
      parts.push(...blades(7, 0.4 * g, leaf, 0.42, 0.025));
      if (stage >= 2) parts.push({ g: P.cyl(ripe ? 0.075 : 0.05, ripe ? 0.06 : 0.04, 0.08, 7), c: L.color, p: [0, 0.08, 0] });
      break;
    }
    case 'berry': {
      for (let i = 0; i < 4; i++) {
        const a = i * 1.6;
        parts.push({ g: P.ico(0.13 * g, 0), c: i % 2 ? leaf : shade(leaf, 1.15), p: [Math.cos(a) * 0.12 * g, 0.12 * g, Math.sin(a) * 0.12 * g], s: [1, 0.6, 1], j: 0.08 });
      }
      if (ripe) {
        for (let i = 0; i < 5; i++) {
          const a = i * 1.25 + 0.4;
          parts.push({ g: P.cone(0.05, 0.09, 6), c: L.color, p: [Math.cos(a) * 0.2, 0.1, Math.sin(a) * 0.2], r: [Math.PI, 0, 0] });
          parts.push({ g: P.cyl(0.03, 0.03, 0.015, 5), c: '#4f9a3a', p: [Math.cos(a) * 0.2, 0.15, Math.sin(a) * 0.2] });
        }
      }
      break;
    }
    case 'vine': {
      const h = 0.75 * g;
      parts.push({ g: P.cyl(0.015, 0.02, h + 0.1, 4), c: '#9c7346', p: [0, (h + 0.1) / 2, 0] });
      for (let i = 0; i < 4; i++) {
        const a = i * 1.7;
        parts.push({ g: P.ico(0.14 * g, 0), c: i % 2 ? leaf : shade(leaf, 1.2), p: [Math.cos(a) * 0.1, 0.15 + i * 0.15 * g, Math.sin(a) * 0.1], s: [1, 0.75, 1], j: 0.08 });
      }
      if (ripe) {
        [[0.13, 0.28, 0.1], [-0.12, 0.42, 0.08], [0.06, 0.56, -0.12], [-0.05, 0.22, -0.14]].forEach((t) =>
          parts.push({ g: P.sph(0.065, 7, 5), c: L.color, p: t }));
      } else if (stage === 2) {
        parts.push({ g: P.sph(0.045, 6, 4), c: '#8fc45a', p: [0.12, 0.3, 0.1] });
      }
      break;
    }
    case 'stalk': {
      const h = 1.05 * g;
      for (let i = 0; i < 2; i++) {
        const x = i ? 0.08 : -0.08;
        parts.push({ g: P.cyl(0.025, 0.035, h, 5), c: shade(leaf, 0.9), p: [x, h / 2, i ? 0.04 : -0.04] });
        for (let k = 0; k < 3; k++) {
          const a = k * 2.2 + i;
          parts.push({ g: P.box(0.04, 0.014, 0.42 * g), c: shade(leaf, 1 + k * 0.08), p: [x + Math.cos(a) * 0.12, (0.3 + k * 0.25) * g, Math.sin(a) * 0.12], r: [0.5, -a, 0] });
        }
        if (ripe) {
          parts.push({ g: P.cyl(0.04, 0.05, 0.2, 6), c: L.color, p: [x + 0.06, 0.6, 0.06], r: [0.35, 0, -0.3] });
          parts.push({ g: P.cone(0.05, 0.12, 5), c: '#a8c75a', p: [x + 0.09, 0.74, 0.1], r: [0.35, 0, -0.3] });
        }
      }
      parts.push({ g: P.cone(0.03, 0.14, 4), c: '#e5c86a', p: [0, h + 0.05, 0] });
      break;
    }
    case 'melon':
    case 'pumpkin': {
      for (let i = 0; i < 4; i++) {
        const a = i * 1.57 + 0.5;
        parts.push({ g: P.sph(0.12 * g, 6, 4), c: i % 2 ? leaf : shade(leaf, 1.15), p: [Math.cos(a) * 0.22 * g, 0.08, Math.sin(a) * 0.22 * g], s: [1.2, 0.35, 1.2] });
      }
      if (stage >= 2) {
        const r = ripe ? (L.kind === 'melon' ? 0.24 : 0.27) : 0.12;
        const base = ripe ? L.color : '#8fc45a';
        const stripe = L.kind === 'melon' ? '#3e7f2b' : shade(L.color, 0.8);
        parts.push({
          g: P.sph(r, 12, 8), smooth: true, c: base, p: [0.02, 0.06 + r * (L.kind === 'pumpkin' ? 0.7 : 0.85), 0.03],
          s: L.kind === 'pumpkin' ? [1, 0.75, 1] : [1.08, 0.92, 1],
          cf: ripe ? (x, y, z) => ((Math.floor((Math.atan2(z - 0.03, x - 0.02) + Math.PI) / (Math.PI * 2) * 12)) % 2 ? stripe : base) : null,
        });
        if (L.kind === 'pumpkin') parts.push({ g: P.cyl(0.025, 0.035, 0.09, 5), c: '#5a7a2b', p: [0.02, 0.06 + r * 1.45, 0.03] });
      }
      break;
    }
    case 'hang': {
      for (let i = 0; i < 4; i++) {
        const a = i * 1.6;
        parts.push({ g: P.ico(0.15 * g, 0), c: i % 2 ? leaf : shade(leaf, 1.15), p: [Math.cos(a) * 0.1, (0.22 + (i % 2) * 0.14) * g, Math.sin(a) * 0.1], s: [1, 0.7, 1], j: 0.08 });
      }
      if (ripe) {
        [[0.15, 0.2, 0.08], [-0.12, 0.25, 0.12], [0.02, 0.18, -0.16]].forEach((t) => {
          parts.push({ g: P.sph(0.06, 7, 5), c: L.color, p: t, s: [0.9, 1.5, 0.9] });
          parts.push({ g: P.cone(0.04, 0.05, 5), c: L.top, p: [t[0], t[1] + 0.1, t[2]] });
        });
      }
      break;
    }
    case 'flower': {
      const h = 1.15 * g;
      parts.push({ g: P.cyl(0.025, 0.035, h, 5), c: '#4c8a33', p: [0, h / 2, 0] });
      parts.push({ g: P.sph(0.09, 5, 3), c: leaf, p: [0.1, h * 0.4, 0], s: [1.4, 0.3, 0.8], r: [0, 0, -0.4] });
      parts.push({ g: P.sph(0.09, 5, 3), c: shade(leaf, 1.1), p: [-0.1, h * 0.6, 0], s: [1.4, 0.3, 0.8], r: [0, 0, 0.4] });
      if (stage >= 2) {
        const r = ripe ? 0.26 : 0.1;
        parts.push({ g: P.cyl(r, r * 0.9, 0.05, 12), c: ripe ? L.color : '#9bcf5d', p: [0, h + 0.02, 0.06], r: [1.2, 0, 0] });
        if (ripe) parts.push({ g: P.cyl(r * 0.5, r * 0.5, 0.07, 10), c: L.top, p: [0, h + 0.035, 0.1], r: [1.2, 0, 0] });
      }
      break;
    }
    case 'leafy': {
      const n = stage === 1 ? 4 : 7;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const rr = i < 4 ? 0.13 : 0.06;
        parts.push({ g: P.ico(0.12 * g, 0), c: i % 2 ? L.color : shade(L.color, 1.22), p: [Math.cos(a) * rr * g, (0.12 + (i >= 4 ? 0.12 : 0)) * g, Math.sin(a) * rr * g], s: [1, 1.1, 0.7], r: [0.4, a, 0], j: 0.12 });
      }
      break;
    }
    case 'leek': {
      const n = stage === 1 ? 2 : 3;
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * 0.09;
        const h = 0.28 * g;
        parts.push({ g: P.cyl(0.035, 0.04, h, 6), c: L.color, p: [x, h / 2 + 0.04, 0] });
        parts.push({ g: P.box(0.06, 0.32 * g, 0.012), c: L.leaf, p: [x - 0.03, h + 0.15 * g, 0], r: [0, 0, 0.3] });
        parts.push({ g: P.box(0.06, 0.3 * g, 0.012), c: shade(L.leaf, 1.15), p: [x + 0.03, h + 0.14 * g, 0], r: [0, 0, -0.3] });
      }
      break;
    }
  }
  return parts;
}

const cropCache = new Map();
export function geoCrop(id, stage) {
  const key = id + stage;
  if (!cropCache.has(key)) cropCache.set(key, merge(cropParts(id, stage)));
  return cropCache.get(key);
}

// ---------- structures ----------
export function buildHouse(roofColor) {
  const M = materials();
  const g = new THREE.Group();
  const parts = [
    { g: P.box(4.9, 0.22, 3.9), c: '#9c958a', p: [2.5, 0.11, 2.0], j: 0.05 },
    { g: P.box(4.5, 1.6, 3.3), c: '#f2e2c2', p: [2.5, 1.02, 1.9] },
    { g: prismGeo(4.5, 1.25, 3.3), c: '#efdcb8', p: [2.5, 1.82, 1.9] },
  ];
  for (const [x, z] of [[0.3, 0.3], [4.7, 0.3], [0.3, 3.5], [4.7, 3.5]]) parts.push({ g: P.box(0.18, 1.62, 0.18), c: '#8a5a33', p: [x, 1.02, z] });
  parts.push({ g: P.box(4.62, 0.14, 0.16), c: '#8a5a33', p: [2.5, 1.8, 3.56] });
  const ang = Math.atan2(1.25, 1.65), half = 1.65 + 0.4, len = half / Math.cos(ang);
  const roof = roofColor || '#c8553d';
  parts.push({ g: P.box(5.2, 0.16, len), c: roof, p: [2.5, 3.07 - (half / 2) * Math.tan(ang) + 0.08, 1.9 + half / 2], r: [ang, 0, 0], j: 0.05 });
  parts.push({ g: P.box(5.2, 0.16, len), c: shade(roof, 0.85), p: [2.5, 3.07 - (half / 2) * Math.tan(ang) + 0.08, 1.9 - half / 2], r: [-ang, 0, 0], j: 0.05 });
  parts.push({ g: P.box(5.3, 0.16, 0.2), c: shade(roof, 0.7), p: [2.5, 3.16, 1.9] });
  parts.push({ g: P.box(0.5, 1.3, 0.5), c: '#a35b3c', p: [3.8, 3.0, 1.2], j: 0.06 });
  parts.push({ g: P.box(0.6, 0.12, 0.6), c: '#7f4630', p: [3.8, 3.68, 1.2] });
  // door, frame, knob, step
  parts.push({ g: P.box(1.0, 1.36, 0.1), c: '#6b3f22', p: [2.5, 0.88, 3.58] });
  parts.push({ g: P.box(0.8, 1.2, 0.1), c: '#9a6236', p: [2.5, 0.82, 3.62] });
  parts.push({ g: P.sph(0.05, 6, 4), c: '#f1c453', p: [2.8, 0.82, 3.69] });
  parts.push({ g: P.box(1.3, 0.14, 0.42), c: '#a09888', p: [2.5, 0.07, 3.95] });
  // window frames + flower boxes
  for (const x of [1.15, 3.85]) {
    parts.push({ g: P.box(0.86, 0.76, 0.08), c: '#7a4a28', p: [x, 1.22, 3.57] });
    parts.push({ g: P.box(0.9, 0.16, 0.24), c: '#8a5a33', p: [x, 0.78, 3.66] });
    for (let i = 0; i < 4; i++) parts.push({ g: P.ico(0.07, 0), c: ['#ff6b8a', '#ffd166', '#ffffff', '#c77dff'][i], p: [x - 0.3 + i * 0.2, 0.9, 3.7] });
  }
  // side window
  parts.push({ g: P.box(0.08, 0.7, 0.8), c: '#7a4a28', p: [0.22, 1.2, 1.9] });
  const body = new THREE.Mesh(merge(parts), M.base);
  body.castShadow = true; body.receiveShadow = true;
  g.add(body);
  const glass = new THREE.Mesh(merge([
    { g: P.box(0.66, 0.56, 0.06), c: '#ffffff', p: [1.15, 1.22, 3.62] },
    { g: P.box(0.66, 0.56, 0.06), c: '#ffffff', p: [3.85, 1.22, 3.62] },
    { g: P.box(0.06, 0.52, 0.62), c: '#ffffff', p: [0.17, 1.2, 1.9] },
  ]), M.glow);
  g.add(glass);
  const mull = new THREE.Mesh(merge([
    { g: P.box(0.05, 0.56, 0.07), c: '#7a4a28', p: [1.15, 1.22, 3.64] },
    { g: P.box(0.66, 0.05, 0.07), c: '#7a4a28', p: [1.15, 1.22, 3.64] },
    { g: P.box(0.05, 0.56, 0.07), c: '#7a4a28', p: [3.85, 1.22, 3.64] },
    { g: P.box(0.66, 0.05, 0.07), c: '#7a4a28', p: [3.85, 1.22, 3.64] },
  ]), M.base);
  g.add(mull);
  g.userData.chimney = new THREE.Vector3(3.8, 3.8, 1.2);
  return g;
}

export function buildBin() {
  const M = materials();
  const g = new THREE.Group();
  const parts = [{ g: P.box(0.86, 0.5, 0.66), c: '#a8733f', p: [0.5, 0.27, 0.5], j: 0.04 }];
  for (const y of [0.12, 0.27, 0.42]) parts.push({ g: P.box(0.88, 0.025, 0.68), c: '#7e532b', p: [0.5, y, 0.5] });
  for (const x of [0.08, 0.92]) parts.push({ g: P.box(0.06, 0.54, 0.7), c: '#7e532b', p: [x, 0.27, 0.5] });
  parts.push({ g: P.cyl(0.08, 0.08, 0.03, 10), c: '#f1c453', p: [0.5, 0.33, 0.85], r: [Math.PI / 2, 0, 0] });
  const body = new THREE.Mesh(merge(parts), M.base);
  body.castShadow = true; body.receiveShadow = true;
  g.add(body);
  const lid = new THREE.Group();
  lid.position.set(0.5, 0.53, 0.16);
  const lidMesh = new THREE.Mesh(merge([{ g: P.box(0.92, 0.08, 0.72), c: '#8f5f33', p: [0, 0.04, 0.34], j: 0.04 }]), M.base);
  lidMesh.castShadow = true;
  lid.add(lidMesh);
  g.add(lid);
  g.userData.lid = lid;
  return g;
}

// The farm workbench: a sturdy table with a cutting board, a pot and a hanging saw.
export function buildBench() {
  const M = materials();
  const g = new THREE.Group();
  const parts = [
    { g: P.box(0.94, 0.09, 0.66), c: '#a8733f', p: [0.5, 0.56, 0.5], j: 0.04 },
    { g: P.box(0.86, 0.04, 0.56), c: '#7e532b', p: [0.5, 0.22, 0.5] },
    { g: P.box(0.26, 0.04, 0.2), c: '#e0b77a', p: [0.32, 0.62, 0.55] },
    { g: P.cyl(0.13, 0.11, 0.16, 10), c: '#6d7377', p: [0.7, 0.68, 0.48] },
    { g: P.cyl(0.14, 0.14, 0.02, 10), c: '#868d92', p: [0.7, 0.77, 0.48] },
    { g: P.box(0.5, 0.36, 0.05), c: '#9a6a3d', p: [0.5, 0.82, 0.2] },
    { g: P.box(0.3, 0.06, 0.02), c: '#c4ccd4', p: [0.4, 0.86, 0.23] },
  ];
  for (const [x, z] of [[0.1, 0.24], [0.9, 0.24], [0.1, 0.76], [0.9, 0.76]]) parts.push({ g: P.box(0.08, 0.52, 0.08), c: '#7d5130', p: [x, 0.26, z] });
  const body = new THREE.Mesh(merge(parts), M.base);
  body.castShadow = true; body.receiveShadow = true;
  g.add(body);
  return g;
}

export function buildWell() {
  const M = materials();
  const g = new THREE.Group();
  const parts = [
    { g: P.cyl(0.42, 0.46, 0.5, 10), c: '#9ea3a8', p: [0.5, 0.25, 0.5], j: 0.1 },
    { g: P.cyl(0.44, 0.44, 0.06, 10), c: '#b7bcc1', p: [0.5, 0.52, 0.5] },
    { g: P.box(0.08, 1.0, 0.08), c: '#7d5130', p: [0.12, 0.95, 0.5] },
    { g: P.box(0.08, 1.0, 0.08), c: '#7d5130', p: [0.88, 0.95, 0.5] },
    { g: P.cyl(0.04, 0.04, 0.8, 6), c: '#6b4426', p: [0.5, 1.2, 0.5], r: [0, 0, Math.PI / 2] },
    { g: prismGeo(1.1, 0.35, 0.7), c: '#c8553d', p: [0.5, 1.25, 0.5], j: 0.05 },
    { g: P.cyl(0.09, 0.07, 0.14, 7), c: '#8a5a33', p: [0.5, 0.86, 0.5] },
  ];
  const body = new THREE.Mesh(merge(parts), M.base);
  body.castShadow = true; body.receiveShadow = true;
  g.add(body);
  const w = new THREE.Mesh(P.cyl(0.36, 0.36, 0.02, 10), M.wellWater);
  w.position.set(0.5, 0.42, 0.5);
  g.add(w);
  return g;
}

export function buildStall() {
  const M = materials();
  const g = new THREE.Group();
  const parts = [
    { g: P.box(2.9, 0.12, 1.9), c: '#9c7a55', p: [1.5, 0.06, 1.0] },
    { g: P.box(2.8, 0.85, 0.55), c: '#b07a45', p: [1.5, 0.48, 1.62], j: 0.04 },
    { g: P.box(2.95, 0.08, 0.66), c: '#8a5a33', p: [1.5, 0.94, 1.62] },
    { g: P.box(2.8, 1.1, 0.12), c: '#9a6a3c', p: [1.5, 0.65, 0.12] },
    { g: P.box(2.8, 0.06, 0.4), c: '#8a5a33', p: [1.5, 1.05, 0.3] },
  ];
  for (const [x, z] of [[0.12, 0.12], [2.88, 0.12], [0.12, 1.88], [2.88, 1.88]]) parts.push({ g: P.cyl(0.06, 0.07, 2.1, 6), c: '#7d5130', p: [x, 1.05, z] });
  for (let i = 0; i < 7; i++) parts.push({ g: P.box(0.44, 0.07, 2.3), c: i % 2 ? '#fff4df' : '#e8594f', p: [0.2 + i * 0.43, 2.42, 1.0], r: [0.28, 0, 0] });
  for (let i = 0; i < 7; i++) parts.push({ g: P.cone(0.2, 0.22, 3), c: i % 2 ? '#fff4df' : '#e8594f', p: [0.2 + i * 0.43, 2.02, 2.16], r: [Math.PI, 0, 0] });
  // produce crates on the counter
  const crates = [['#f28a2e', 0.45], ['#e63946', 1.1], ['#79c04f', 1.85], ['#ffd23f', 2.5]];
  for (const [col, x] of crates) {
    parts.push({ g: P.box(0.5, 0.18, 0.4), c: '#8f5f33', p: [x, 1.07, 1.6] });
    for (let i = 0; i < 4; i++) parts.push({ g: P.sph(0.075, 6, 4), c: col, p: [x - 0.12 + (i % 2) * 0.24, 1.2, 1.52 + Math.floor(i / 2) * 0.16] });
  }
  // shelf goods
  for (let i = 0; i < 5; i++) parts.push({ g: P.box(0.22, 0.26, 0.2), c: ['#d9b27c', '#c58a4c', '#e7c793', '#b9824a', '#d9b27c'][i], p: [0.4 + i * 0.55, 1.22, 0.3] });
  // signboard
  parts.push({ g: P.box(1.4, 0.5, 0.08), c: '#8a5a33', p: [1.5, 2.6, 1.5] });
  parts.push({ g: P.cone(0.1, 0.3, 6), c: '#f28a2e', p: [1.3, 2.6, 1.56], r: [0, 0, Math.PI / 2 + 0.6] });
  parts.push({ g: P.sph(0.12, 7, 5), c: '#e63946', p: [1.72, 2.6, 1.57] });
  const body = new THREE.Mesh(merge(parts), M.base);
  body.castShadow = true; body.receiveShadow = true;
  g.add(body);
  return g;
}

export function buildCoop() {
  const M = materials();
  const g = new THREE.Group();
  const parts = [
    { g: P.box(3.8, 0.16, 1.9), c: '#9c958a', p: [3.0, 0.08, 1.0] },
    { g: P.box(3.6, 1.2, 1.7), c: '#c0503a', p: [3.0, 0.76, 1.0], j: 0.04 },
    { g: prismGeo(3.6, 0.8, 1.7), c: '#c0503a', p: [3.0, 1.36, 1.0] },
    { g: P.box(3.6, 0.1, 0.1), c: '#ffffff', p: [3.0, 1.36, 1.86] },
  ];
  for (const x of [1.22, 4.78]) parts.push({ g: P.box(0.12, 1.24, 0.12), c: '#ffffff', p: [x, 0.76, 1.86] });
  const ang = Math.atan2(0.8, 0.85), half = 0.85 + 0.3, len = half / Math.cos(ang);
  parts.push({ g: P.box(4.0, 0.12, len), c: '#6b4a33', p: [3.0, 2.16 - (half / 2) * Math.tan(ang) + 0.06, 1.0 + half / 2], r: [ang, 0, 0], j: 0.05 });
  parts.push({ g: P.box(4.0, 0.12, len), c: '#5b3f2c', p: [3.0, 2.16 - (half / 2) * Math.tan(ang) + 0.06, 1.0 - half / 2], r: [-ang, 0, 0], j: 0.05 });
  parts.push({ g: P.box(0.6, 0.6, 0.06), c: '#3a2618', p: [3.0, 0.48, 1.87] });
  parts.push({ g: P.box(0.5, 0.05, 0.9), c: '#9a6a3c', p: [3.0, 0.12, 2.25], r: [0.25, 0, 0] });
  parts.push({ g: P.cyl(0.22, 0.22, 0.06, 10), c: '#ffffff', p: [1.9, 1.5, 1.86], r: [Math.PI / 2, 0, 0] });
  parts.push({ g: P.cyl(0.17, 0.17, 0.07, 10), c: '#ffd98a', p: [1.9, 1.5, 1.87], r: [Math.PI / 2, 0, 0] });
  const body = new THREE.Mesh(merge(parts), M.base);
  body.castShadow = true; body.receiveShadow = true;
  g.add(body);
  return g;
}

export function buildFence(tiles, ox, oz) {
  // tiles: [[x,z]] in absolute tile coords. Posts at centres, rails to 4-neighbours.
  const set = new Set(tiles.map(([x, z]) => x + ',' + z));
  const parts = [];
  for (const [x, z] of tiles) {
    const cx = x + 0.5 - ox, cz = z + 0.5 - oz;
    parts.push({ g: P.box(0.12, 0.7, 0.12), c: '#e9d8b4', p: [cx, 0.35, cz] });
    parts.push({ g: P.cone(0.09, 0.1, 4), c: '#e9d8b4', p: [cx, 0.75, cz], r: [0, Math.PI / 4, 0] });
    if (set.has(x + 1 + ',' + z)) for (const y of [0.25, 0.52]) parts.push({ g: P.box(1.0, 0.07, 0.05), c: '#f3e6c8', p: [cx + 0.5, y, cz] });
    if (set.has(x + ',' + (z + 1))) for (const y of [0.25, 0.52]) parts.push({ g: P.box(0.05, 0.07, 1.0), c: '#f3e6c8', p: [cx, y, cz + 0.5] });
  }
  const m = new THREE.Mesh(merge(parts), materials().base);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

export function buildSign() {
  const m = new THREE.Mesh(merge([
    { g: P.box(0.08, 0.8, 0.08), c: '#7d5130', p: [0, 0.4, 0] },
    { g: P.box(0.7, 0.42, 0.06), c: '#c99a5e', p: [0, 0.75, 0.04], j: 0.05 },
    { g: P.sph(0.1, 6, 4), c: '#ffffff', p: [-0.1, 0.76, 0.09], s: [1, 0.9, 0.5] },
    { g: P.cone(0.04, 0.08, 4), c: '#f1a93b', p: [0.02, 0.78, 0.1], r: [0, 0, -Math.PI / 2] },
    { g: P.sph(0.03, 5, 3), c: '#e63946', p: [-0.12, 0.86, 0.1] },
  ]), materials().base);
  m.castShadow = true;
  return m;
}

export function buildDock(len = 2.2) {
  const parts = [];
  for (let i = 0; i < Math.round(len / 0.3); i++) parts.push({ g: P.box(1.0, 0.08, 0.26), c: i % 2 ? '#a7794a' : '#b5865a', p: [0, 0.16, i * 0.3], j: 0.06 });
  for (const [x, z] of [[-0.45, 0], [0.45, 0], [-0.45, len - 0.3], [0.45, len - 0.3]]) parts.push({ g: P.cyl(0.06, 0.06, 0.5, 6), c: '#7d5130', p: [x, 0.05, z] });
  const m = new THREE.Mesh(merge(parts), materials().base);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

export function buildLamp() {
  const M = materials();
  const g = new THREE.Group();
  const m = new THREE.Mesh(merge([
    { g: P.cyl(0.05, 0.07, 1.6, 6), c: '#4b3b30', p: [0, 0.8, 0] },
    { g: P.box(0.28, 0.06, 0.28), c: '#4b3b30', p: [0, 1.62, 0] },
    { g: P.cone(0.22, 0.18, 4), c: '#3e3129', p: [0, 1.95, 0], r: [0, Math.PI / 4, 0] },
  ]), M.base);
  m.castShadow = true;
  g.add(m);
  const bulb = new THREE.Mesh(P.box(0.2, 0.22, 0.2), M.lamp);
  bulb.position.y = 1.76;
  g.add(bulb);
  g.userData.bulb = bulb;
  return g;
}

export function geoSprinkler(deluxe) {
  const metal = deluxe ? '#e2b33c' : '#a8b0b8';
  const parts = [
    { g: P.cyl(0.16, 0.2, 0.08, 8), c: '#7d858c', p: [0, 0.04, 0] },
    { g: P.cyl(0.04, 0.04, 0.32, 6), c: metal, p: [0, 0.22, 0] },
    { g: P.sph(0.08, 7, 5), c: metal, p: [0, 0.4, 0] },
  ];
  const n = deluxe ? 4 : 2;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    parts.push({ g: P.cyl(0.02, 0.02, 0.18, 5), c: metal, p: [Math.cos(a) * 0.1, 0.42, Math.sin(a) * 0.1], r: [Math.sin(a) * 1.2, 0, -Math.cos(a) * 1.2] });
  }
  return merge(parts);
}

export function geoBeehive() {
  return merge([
    { g: P.box(0.5, 0.06, 0.5), c: '#7d5130', p: [0, 0.03, 0] },
    { g: P.box(0.44, 0.22, 0.44), c: '#f3e0a6', p: [0, 0.17, 0] },
    { g: P.box(0.44, 0.22, 0.44), c: '#f0c75e', p: [0, 0.4, 0] },
    { g: P.box(0.46, 0.03, 0.46), c: '#c9a24a', p: [0, 0.29, 0] },
    { g: prismGeo(0.56, 0.18, 0.56), c: '#c8553d', p: [0, 0.51, 0] },
    { g: P.box(0.14, 0.04, 0.04), c: '#3a2618', p: [0, 0.1, 0.22] },
  ]);
}

export function geoHoney() {
  return merge([
    { g: P.cyl(0.08, 0.08, 0.14, 8), c: '#f2a71b', p: [0, 0.07, 0] },
    { g: P.cyl(0.085, 0.085, 0.04, 8), c: '#ffffff', p: [0, 0.16, 0] },
  ]);
}

export function geoEgg(big) {
  return merge([{ g: P.sph(big ? 0.1 : 0.08, 8, 6), c: big ? '#f6e2c2' : '#fbf6ea', p: [0, big ? 0.1 : 0.08, 0], s: [1, 1.25, 1], smooth: true }]);
}

export function geoLily() {
  return merge([
    { g: P.cyl(0.22, 0.22, 0.02, 9), c: '#4f9a3a', p: [0, 0, 0], j: 0.05 },
    { g: P.ico(0.06, 0), c: '#f7b6cf', p: [0.05, 0.04, 0.02] },
  ]);
}

// ---------- characters ----------
function part(geo, color, x, y, z, parent) {
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color }));
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

// Humanoid rig. Feet rest exactly on y = 0 (the soles of the boots).
export function buildHumanoid(o) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const legs = [];
  for (const sx of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(0.085 * sx, 0.3, 0);
    part(P.box(0.12, 0.24, 0.13), o.pants, 0, -0.12, 0, hip);
    part(P.box(0.14, 0.07, 0.18), o.boots, 0, -0.265, 0.02, hip);
    body.add(hip);
    legs.push(hip);
  }
  const torso = part(P.box(0.36, 0.3, 0.24), o.pants, 0, 0.45, 0, body);
  part(P.box(0.37, 0.12, 0.25), o.shirt, 0, 0.6, 0, body);
  if (o.straps) {
    part(P.box(0.06, 0.16, 0.02), o.pants, 0.11, 0.6, 0.13, body);
    part(P.box(0.06, 0.16, 0.02), o.pants, -0.11, 0.6, 0.13, body);
  }
  if (o.apron) part(P.box(0.3, 0.34, 0.02), o.apron, 0, 0.45, 0.13, body);
  const arms = [];
  for (const sx of [-1, 1]) {
    const sh = new THREE.Group();
    sh.position.set(0.235 * sx, 0.64, 0);
    part(P.box(0.1, 0.27, 0.11), o.shirt, 0, -0.12, 0, sh);
    part(P.sph(0.055, 6, 5), o.skin, 0, -0.29, 0, sh);
    body.add(sh);
    arms.push(sh);
  }
  const head = new THREE.Group();
  head.position.set(0, 0.68, 0);
  body.add(head);
  part(P.sph(0.19, 10, 8), o.skin, 0, 0.19, 0, head);
  part(new THREE.SphereGeometry(0.2, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), o.hair, 0, 0.21, -0.02, head).scale.set(1.02, 0.9, 1.0);
  part(P.box(0.36, 0.16, 0.08), o.hair, 0, 0.15, -0.15, head);
  for (const sx of [-1, 1]) {
    part(P.sph(0.028, 6, 4), '#2b2018', 0.07 * sx, 0.2, 0.17, head);
    part(P.sph(0.03, 6, 4), '#f29a8a', 0.12 * sx, 0.13, 0.15, head).scale.set(1, 0.6, 0.4);
  }
  const hat = [];
  if (o.hat) {
    hat.push(part(P.cyl(0.3, 0.32, 0.03, 14), o.hat, 0, 0.36, 0, head));
    hat.push(part(P.cyl(0.16, 0.18, 0.13, 12), o.hat, 0, 0.43, 0, head));
    part(P.cyl(0.182, 0.182, 0.035, 12), o.band || '#c0392b', 0, 0.39, 0, head);
  }
  if (o.bun) part(P.sph(0.1, 8, 6), o.hair, 0, 0.36, -0.1, head);
  if (o.glasses) {
    for (const sx of [-1, 1]) part(P.torus(0.045, 0.01, 4, 10), '#3a2a20', 0.07 * sx, 0.2, 0.185, head);
  }
  const hand = new THREE.Group();
  hand.position.set(0, -0.29, 0.02);
  arms[0].add(hand);
  root.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  return { root, body, legs, arms, head, hand, torso, hat };
}

export function buildTools() {
  const tools = {};
  const mk = (parts) => {
    const m = new THREE.Mesh(merge(parts), materials().base);
    m.castShadow = true;
    m.visible = false;
    return m;
  };
  tools.hoe = mk([
    { g: P.cyl(0.018, 0.018, 0.62, 5), c: '#9c6b3c', p: [0, -0.22, 0] },
    { g: P.box(0.16, 0.03, 0.12), c: '#b9c2c9', p: [0, -0.52, 0.06] },
  ]);
  tools.axe = mk([
    { g: P.cyl(0.02, 0.02, 0.5, 5), c: '#9c6b3c', p: [0, -0.16, 0] },
    { g: P.box(0.03, 0.14, 0.16), c: '#b9c2c9', p: [0, -0.38, 0.07] },
  ]);
  tools.pick = mk([
    { g: P.cyl(0.02, 0.02, 0.52, 5), c: '#9c6b3c', p: [0, -0.17, 0] },
    { g: P.cone(0.03, 0.2, 4), c: '#a9b2ba', p: [0, -0.42, 0.1], r: [Math.PI / 2, 0, 0] },
    { g: P.cone(0.03, 0.2, 4), c: '#a9b2ba', p: [0, -0.42, -0.1], r: [-Math.PI / 2, 0, 0] },
  ]);
  tools.can = mk([
    { g: P.cyl(0.09, 0.1, 0.16, 8), c: '#5aa0c8', p: [0, -0.07, 0.06] },
    { g: P.cyl(0.015, 0.025, 0.2, 5), c: '#5aa0c8', p: [0, -0.04, 0.2], r: [1.0, 0, 0] },
    { g: P.torus(0.06, 0.012, 4, 8), c: '#3f7ea3', p: [0, 0.03, 0.02], r: [0, Math.PI / 2, 0] },
  ]);
  tools.rod = mk([
    { g: P.cyl(0.012, 0.02, 1.2, 5), c: '#7d5130', p: [0, -0.1, 0.5], r: [Math.PI / 2 - 0.2, 0, 0] },
    { g: P.cyl(0.03, 0.03, 0.05, 8), c: '#444444', p: [0, 0, 0.05], r: [0, 0, Math.PI / 2] },
  ]);
  tools.seeds = mk([{ g: P.box(0.12, 0.16, 0.04), c: '#d9b27c', p: [0, -0.05, 0.04] }]);
  return tools;
}

export function buildChicken(color = '#ffffff') {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const bodyMesh = new THREE.Mesh(merge([
    { g: P.sph(0.16, 8, 6), c: color, p: [0, 0.22, 0], s: [1, 0.9, 1.25], smooth: true },
    { g: P.cone(0.08, 0.14, 5), c: color, p: [0, 0.3, -0.2], r: [-0.9, 0, 0] },
    { g: P.sph(0.07, 6, 4), c: shade(color, 0.9), p: [0.14, 0.24, 0], s: [0.5, 0.9, 1.3] },
    { g: P.sph(0.07, 6, 4), c: shade(color, 0.9), p: [-0.14, 0.24, 0], s: [0.5, 0.9, 1.3] },
  ]), materials().base);
  bodyMesh.castShadow = true;
  body.add(bodyMesh);
  const head = new THREE.Group();
  head.position.set(0, 0.36, 0.14);
  const headMesh = new THREE.Mesh(merge([
    { g: P.sph(0.09, 8, 6), c: color, p: [0, 0.04, 0], smooth: true },
    { g: P.cone(0.03, 0.07, 4), c: '#f4a623', p: [0, 0.03, 0.1], r: [Math.PI / 2, 0, 0] },
    { g: P.box(0.03, 0.06, 0.08), c: '#e63946', p: [0, 0.13, 0] },
    { g: P.sph(0.025, 5, 3), c: '#e63946', p: [0, -0.02, 0.07] },
    { g: P.sph(0.016, 5, 3), c: '#1d1d1d', p: [0.06, 0.06, 0.05] },
    { g: P.sph(0.016, 5, 3), c: '#1d1d1d', p: [-0.06, 0.06, 0.05] },
  ]), materials().base);
  headMesh.castShadow = true;
  head.add(headMesh);
  body.add(head);
  const legs = [];
  for (const sx of [-1, 1]) {
    const l = new THREE.Mesh(merge([
      { g: P.cyl(0.012, 0.012, 0.1, 4), c: '#f4a623', p: [0, -0.05, 0] },
      { g: P.box(0.05, 0.01, 0.06), c: '#f4a623', p: [0, -0.1, 0.02] },
    ]), materials().base);
    l.position.set(0.06 * sx, 0.105, 0);
    root.add(l);
    legs.push(l);
  }
  return { root, body, head, legs };
}

export function buildBobber() {
  return new THREE.Mesh(merge([
    { g: P.sph(0.07, 8, 6), c: '#ffffff', p: [0, 0, 0], smooth: true, cf: (x, y) => (y > 0 ? '#e63946' : '#ffffff') },
    { g: P.cyl(0.008, 0.008, 0.08, 4), c: '#333333', p: [0, 0.09, 0] },
  ]), materials().base);
}

export function buildCursor() {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false });
  const t = 0.05, s = 0.98, y = 0.1;
  for (const [w, d, x, z] of [[s, t, 0, -s / 2], [s, t, 0, s / 2], [t, s, -s / 2, 0], [t, s, s / 2, 0]]) {
    const m = new THREE.Mesh(P.box(w, 0.02, d), mat);
    m.position.set(x, y, z);
    g.add(m);
  }
  g.userData.mat = mat;
  return g;
}

export function buildShadowBlob(r = 0.3) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(r, 16), new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.18, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.012;
  return m;
}

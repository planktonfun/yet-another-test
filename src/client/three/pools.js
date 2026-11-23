// ============================================================
// pools.js — growable InstancedMesh wrapper. Every repeated thing
// (crops of one kind and stage, trees, rocks, soil tiles, grass
// tufts) is one Pool: rebuild the instance list with begin/push/end
// and it costs a single draw call however many there are.
// ============================================================
import * as THREE from 'three';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3();
const _s = new THREE.Vector3(), _e = new THREE.Euler(), _w = new THREE.Color(1, 1, 1);

export class Pool {
  constructor(parent, geo, mat, opts = {}) {
    this.parent = parent;
    this.geo = geo;
    this.mat = mat;
    this.cap = 0;
    this.count = 0;
    this.mesh = null;
    this.shadow = opts.shadow !== false;
    this.receive = !!opts.receive;
    this.colors = !!opts.colors;
    this.ensure(opts.cap || 16);
  }

  ensure(n) {
    if (n <= this.cap) return;
    let cap = Math.max(16, this.cap);
    while (cap < n) cap *= 2;
    const old = this.mesh;
    const mesh = new THREE.InstancedMesh(this.geo, this.mat, cap);
    mesh.castShadow = this.shadow;
    mesh.receiveShadow = this.receive;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (this.colors) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    if (old) {
      mesh.instanceMatrix.array.set(old.instanceMatrix.array.subarray(0, this.count * 16));
      if (this.colors && old.instanceColor) mesh.instanceColor.array.set(old.instanceColor.array.subarray(0, this.count * 3));
      this.parent.remove(old);
      old.dispose();
    }
    mesh.count = this.count;
    this.parent.add(mesh);
    this.mesh = mesh;
    this.cap = cap;
  }

  begin() { this.count = 0; }

  push(x, y, z, ry = 0, s = 1, color = null, sy = null, tilt = 0) {
    this.ensure(this.count + 1);
    this.write(this.count, x, y, z, ry, s, sy, tilt);
    if (this.colors) this.mesh.setColorAt(this.count, color || _w);
    return this.count++;
  }

  write(i, x, y, z, ry = 0, s = 1, sy = null, tilt = 0, tiltZ = 0) {
    _e.set(tilt, ry, tiltZ);
    _q.setFromEuler(_e);
    _m.compose(_p.set(x, y, z), _q, _s.set(s, sy == null ? s : sy, s));
    this.mesh.setMatrixAt(i, _m);
  }

  end() {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.colors && this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  setGeometry(geo) {
    this.geo = geo;
    this.mesh.geometry = geo;
  }

  dispose() {
    this.parent.remove(this.mesh);
    this.mesh.dispose();
  }
}

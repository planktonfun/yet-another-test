// ============================================================
// input.js — keyboard, the floating thumb-stick, world taps and
// pinch / wheel zoom. Everything is reported in the 720×1280 frame
// space regardless of how the frame is scaled on screen.
// ============================================================

const MOVE = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};
const ACTION_KEYS = new Set(['Space', 'KeyE', 'KeyJ', 'Enter', 'NumpadEnter']);

export class Input {
  constructor(app, layer, opts) {
    this.app = app;
    this.layer = layer;
    this.opts = opts;
    this.touch = opts.touch;
    this.keys = new Set();
    this.joy = { id: null, bx: 150, by: 1010, x: 0, y: 0, active: false };
    this.pointers = new Map();
    this.pinch = null;
    this.enabled = true;
    this.handlers = [];
    const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); this.handlers.push([t, ev, fn, o]); };

    // typing a name or a farm code must not walk the farmer around
    const typing = (e) => {
      const t = e.target;
      return !!t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && t.type !== 'range'));
    };
    on(window, 'keydown', (e) => {
      if (typing(e)) { if (e.code === 'Escape' || e.code === 'Enter') opts.onKey(e.code, e); return; }
      if (e.repeat && !MOVE[e.code]) return;
      if (MOVE[e.code] || ACTION_KEYS.has(e.code) || e.code === 'Tab') e.preventDefault();
      this.keys.add(e.code);
      if (ACTION_KEYS.has(e.code)) opts.onAction(true);
      opts.onKey(e.code, e);
    });
    on(window, 'keyup', (e) => {
      this.keys.delete(e.code);
      if (ACTION_KEYS.has(e.code)) opts.onAction(false);
    });
    on(window, 'blur', () => { this.keys.clear(); this.releaseJoy(); opts.onAction(false); });

    on(layer, 'pointerdown', (e) => this.down(e));
    on(window, 'pointermove', (e) => this.move(e));
    on(window, 'pointerup', (e) => this.up(e));
    on(window, 'pointercancel', (e) => this.up(e, true));
    on(layer, 'wheel', (e) => { e.preventDefault(); opts.onWheel(e.deltaY); }, { passive: false });
    on(layer, 'contextmenu', (e) => e.preventDefault());
  }

  local(e) {
    const r = this.app.getBoundingClientRect();
    const s = r.width / 720;
    return { x: (e.clientX - r.left) / s, y: (e.clientY - r.top) / s };
  }

  inJoyZone(p) { return this.touch && p.x < 430 && p.y > 690 && p.y < 1160; }

  down(e) {
    if (!this.enabled) return;
    const p = this.local(e);
    this.opts.onAnyPointer && this.opts.onAnyPointer();
    if (this.joy.id === null && this.inJoyZone(p) && e.pointerType !== 'mouse') {
      this.joy.id = e.pointerId;
      this.joy.bx = p.x; this.joy.by = p.y;
      this.joy.x = 0; this.joy.y = 0;
      this.joy.active = true;
      this.opts.onJoy(this.joy);
      try { this.layer.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      return;
    }
    this.pointers.set(e.pointerId, { sx: p.x, sy: p.y, x: p.x, y: p.y, t: performance.now() });
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) };
    }
  }

  move(e) {
    const p = this.local(e);
    if (e.pointerId === this.joy.id) {
      let dx = p.x - this.joy.bx, dy = p.y - this.joy.by;
      const max = 72;
      const d = Math.hypot(dx, dy);
      if (d > max) {
        // drag the base along so the stick never "sticks" at the rim
        this.joy.bx += (dx / d) * (d - max);
        this.joy.by += (dy / d) * (d - max);
        dx = p.x - this.joy.bx; dy = p.y - this.joy.by;
      }
      this.joy.x = dx / max; this.joy.y = dy / max;
      this.opts.onJoy(this.joy);
      return;
    }
    const q = this.pointers.get(e.pointerId);
    if (!q) return;
    q.x = p.x; q.y = p.y;
    if (this.pinch && this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinch.d > 10) this.opts.onPinch(this.pinch.d / d);
      this.pinch.d = d;
    }
  }

  up(e, cancel = false) {
    if (e.pointerId === this.joy.id) { this.releaseJoy(); return; }
    const q = this.pointers.get(e.pointerId);
    if (!q) return;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) {
      const wasPinch = !!this.pinch;
      if (this.pointers.size === 0) this.pinch = null;
      if (wasPinch) { q.pinched = true; }
    }
    if (cancel || q.pinched || this.pinch) return;
    const moved = Math.hypot(q.x - q.sx, q.y - q.sy);
    if (moved < 24 && performance.now() - q.t < 450 && this.enabled) this.opts.onTap(q.x, q.y);
  }

  releaseJoy() {
    this.joy.id = null;
    this.joy.active = false;
    this.joy.x = 0; this.joy.y = 0;
    this.joy.bx = 150; this.joy.by = 1010;
    this.opts.onJoy(this.joy);
  }

  vector() {
    let x = 0, z = 0;
    for (const k of this.keys) { const m = MOVE[k]; if (m) { x += m[0]; z += m[1]; } }
    if (x || z) { const d = Math.hypot(x, z); return { x: x / d, z: z / d, keys: true }; }
    if (this.joy.active) {
      const d = Math.hypot(this.joy.x, this.joy.y);
      if (d < 0.12) return { x: 0, z: 0 };
      const k = Math.min(1, (d - 0.12) / 0.75) / d;
      return { x: this.joy.x * k, z: this.joy.y * k };
    }
    return { x: 0, z: 0 };
  }

  running() { return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'); }

  dispose() {
    for (const [t, ev, fn, o] of this.handlers) t.removeEventListener(ev, fn, o);
    this.handlers = [];
  }
}

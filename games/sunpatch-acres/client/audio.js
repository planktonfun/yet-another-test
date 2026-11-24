// ============================================================
// audio.js — music and sound effects from the asset map. Sound
// effects decode into Web Audio buffers when the CDN allows it and
// fall back to <audio> elements otherwise; anything missing plays a
// tiny synthesized stand-in so the game never goes silent.
// ============================================================

const SFX = {
  hoe: 'sfx_hoe', water: 'sfx_water', chop: 'sfx_chop', pick: 'sfx_pickaxe', harvest: 'sfx_harvest',
  coin: 'sfx_coin', tap: 'sfx_tap', sleep: 'sfx_sleep', cluck: 'sfx_chicken', splash: 'sfx_splash',
  catch: 'sfx_catch', rooster: 'sfx_rooster', fall: 'sfx_tree_fall',
};
const GAIN = { hoe: 0.7, water: 0.6, chop: 0.75, pick: 0.7, harvest: 0.8, coin: 0.7, tap: 0.45, sleep: 0.7, cluck: 0.5, splash: 0.7, catch: 0.8, rooster: 0.5, fall: 0.8 };
const MUSIC = { day: 'music_day', night: 'music_night' };

function assetUrl(id) {
  try {
    const a = window.lib && window.lib.getAsset ? window.lib.getAsset(id) : null;
    return a && a.url ? a.url : null;
  } catch (e) { return null; }
}

export class Sound {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.buffers = {};
    this.fallback = {};
    this.tracks = {};
    this.want = null;
    this.rainEl = null;
    this.rainOn = false;
    this.unlocked = false;
    this.suspended = false;
    this.last = {};
  }

  unlock() {
    if (this.unlocked) { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    this.unlocked = true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.connect(this.ctx.destination);
      }
    } catch (e) { this.ctx = null; }
    for (const [name, id] of Object.entries(SFX)) this.load(name, id);
    for (const [name, id] of Object.entries(MUSIC)) {
      const url = assetUrl(id);
      if (!url) continue;
      const el = new Audio();
      el.src = url;
      el.loop = true;
      el.preload = 'auto';
      el.volume = 0;
      this.tracks[name] = { el, vol: 0, playing: false };
    }
    const rain = assetUrl('sfx_rain');
    if (rain) {
      this.rainEl = new Audio();
      this.rainEl.src = rain;
      this.rainEl.loop = true;
      this.rainEl.volume = 0;
      this.rainVol = 0;
    }
    // Start every <audio> inside this tap so mobile browsers allow later playback;
    // update() pauses whichever ones are not wanted on the next frame.
    for (const tr of Object.values(this.tracks)) { tr.playing = true; tr.el.play().catch(() => { tr.playing = false; }); }
    if (this.rainEl) this.rainEl.play().catch(() => {});
  }

  async load(name, id) {
    const url = assetUrl(id);
    if (!url) return;
    if (this.ctx) {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error('http ' + res.status);
        const arr = await res.arrayBuffer();
        this.buffers[name] = await new Promise((ok, bad) => this.ctx.decodeAudioData(arr, ok, bad));
        return;
      } catch (e) { /* fall through to <audio> */ }
    }
    const pool = [];
    for (let i = 0; i < 3; i++) { const a = new Audio(); a.src = url; a.preload = 'auto'; pool.push(a); }
    this.fallback[name] = { pool, i: 0 };
  }

  play(name, o = {}) {
    if (!this.unlocked || this.suspended) return;
    const vol = (o.vol ?? 1) * (GAIN[name] ?? 0.7) * this.settings.sfx;
    if (vol <= 0.001) return;
    const now = performance.now();
    if (this.last[name] && now - this.last[name] < (o.gap ?? 45)) return;
    this.last[name] = now;
    const rate = (o.rate ?? 1) * (1 + (Math.random() - 0.5) * (o.vary ?? 0.12));
    if (this.ctx && this.buffers[name]) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffers[name];
      src.playbackRate.value = rate;
      const g = this.ctx.createGain();
      g.gain.value = vol;
      src.connect(g); g.connect(this.master);
      src.start();
      return;
    }
    const f = this.fallback[name];
    if (f) {
      const a = f.pool[f.i++ % f.pool.length];
      try { a.currentTime = 0; a.volume = Math.min(1, vol); a.playbackRate = rate; a.play().catch(() => {}); } catch (e) { /* ignore */ }
      return;
    }
    this.synth(name, vol);
  }

  synth(name, vol) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const tone = (f0, f1, dur, type = 'sine', v = 0.25, delay = 0) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t + delay);
      o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + delay + dur);
      g.gain.setValueAtTime(0.0001, t + delay);
      g.gain.exponentialRampToValueAtTime(v * vol, t + delay + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + delay + dur);
      o.connect(g); g.connect(this.master);
      o.start(t + delay); o.stop(t + delay + dur + 0.02);
    };
    const noise = (dur, freq, v = 0.3) => {
      const len = Math.floor(ctx.sampleRate * dur);
      const b = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const s = ctx.createBufferSource(); s.buffer = b;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
      const g = ctx.createGain(); g.gain.value = v * vol;
      s.connect(f); f.connect(g); g.connect(this.master);
      s.start();
    };
    switch (name) {
      case 'tap': tone(900, 600, 0.06, 'triangle', 0.2); break;
      case 'coin': tone(988, 988, 0.08, 'square', 0.12); tone(1319, 1319, 0.25, 'square', 0.12, 0.08); break;
      case 'harvest': tone(500, 900, 0.12, 'triangle', 0.3); tone(1200, 1500, 0.1, 'sine', 0.15, 0.08); break;
      case 'hoe': case 'pick': case 'chop': noise(0.12, name === 'pick' ? 3000 : 900, 0.5); break;
      case 'water': case 'splash': noise(0.3, 1800, 0.25); break;
      case 'sleep': [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.5, 'sine', 0.15, i * 0.15)); break;
      case 'catch': [660, 880, 1100].forEach((f, i) => tone(f, f, 0.18, 'triangle', 0.2, i * 0.09)); break;
      case 'cluck': tone(700, 400, 0.08, 'square', 0.08); break;
      default: tone(600, 400, 0.08, 'triangle', 0.15);
    }
  }

  setMusic(which) { this.want = which; }
  setRain(on) { this.rainOn = on; }

  update(dt) {
    if (!this.unlocked) return;
    const target = this.suspended ? 0 : this.settings.music * 0.55;
    for (const [name, tr] of Object.entries(this.tracks)) {
      const goal = name === this.want ? target : 0;
      tr.vol += (goal - tr.vol) * Math.min(1, dt * 1.2);
      if (goal > 0 && !tr.playing) { tr.playing = true; tr.el.play().catch(() => { tr.playing = false; }); }
      if (tr.vol < 0.005 && goal === 0 && tr.playing) { tr.el.pause(); tr.playing = false; }
      tr.el.volume = Math.max(0, Math.min(1, tr.vol));
    }
    if (this.rainEl) {
      const goal = this.rainOn && !this.suspended ? this.settings.sfx * 0.35 : 0;
      this.rainVol += (goal - this.rainVol) * Math.min(1, dt * 1.5);
      if (goal > 0 && this.rainEl.paused) this.rainEl.play().catch(() => {});
      if (goal === 0 && this.rainVol < 0.005 && !this.rainEl.paused) this.rainEl.pause();
      this.rainEl.volume = Math.max(0, Math.min(1, this.rainVol));
    }
  }

  suspend(on) {
    this.suspended = on;
    if (on) {
      for (const tr of Object.values(this.tracks)) { tr.el.pause(); tr.playing = false; tr.vol = 0; tr.el.volume = 0; }
      if (this.rainEl) { this.rainEl.pause(); this.rainVol = 0; }
      if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
    } else if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  dispose() {
    for (const tr of Object.values(this.tracks)) { tr.el.pause(); tr.el.src = ''; }
    if (this.rainEl) { this.rainEl.pause(); this.rainEl.src = ''; }
    if (this.ctx) this.ctx.close().catch(() => {});
  }
}

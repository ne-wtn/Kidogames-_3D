// Synthesised sound for Toybox Heist (Web Audio, no files).
//
// LESSON (adaptive music): the sneaky bass line always plays; a hi-hat and a second voice
// fade in as the detection meter rises. The player HEARS danger before they look at the HUD.
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('th-muted') === '1';
    this.tension = 0;
    this.musicOn = false;
  }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.6;
    this.master.connect(ctx.destination);
    this.music = ctx.createGain();
    this.music.gain.value = 0.35;
    this.music.connect(this.master);
    const len = ctx.sampleRate;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.step = 0;
    this.next = ctx.currentTime + 0.1;
    setInterval(() => this.#schedule(), 25);
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('th-muted', this.muted ? '1' : '0');
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.6, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  // Tiptoe bass in D minor, 96 bpm, eighth notes.
  #schedule() {
    const ctx = this.ctx, stepLen = 60 / 96 / 2;
    const bass = [50, 0, 57, 0, 53, 0, 57, 55, 50, 0, 57, 0, 58, 57, 55, 53];
    while (this.next < ctx.currentTime + 0.12) {
      const t = this.next, s = this.step % 16;
      if (this.musicOn) {
        if (bass[s]) this.#tone(t, midi(bass[s] - 12), 0.16, 'triangle', 0.4, this.music);
        if (this.tension > 0.05) {
          this.#hat(t, 0.05 + this.tension * 0.12);
          if (s % 4 === 0) this.#tone(t, midi(74 + (s === 8 ? 1 : 0)), 0.1, 'square', 0.04 + this.tension * 0.06, this.music);
        }
        if (s % 8 === 4) this.#tone(t, midi(62 + (this.step % 32 < 16 ? 0 : 3)), 0.08, 'sine', 0.08, this.music);
      }
      this.next += stepLen;
      this.step++;
    }
  }

  #tone(t, f, dur, type, vol, out = this.master, f1 = 0) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t); o.stop(t + dur + 0.02);
  }

  #hat(t, vol) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass'; f.frequency.value = 7000;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    src.connect(f).connect(g).connect(this.music);
    src.start(t); src.stop(t + 0.05);
  }

  #noise(dur, f0, f1, vol, type = 'bandpass') {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t); src.stop(t + dur);
  }

  now() { return this.ctx ? this.ctx.currentTime : 0; }

  step_(loud) { this.#noise(0.06, loud ? 900 : 500, 200, loud ? 0.18 : 0.05); }
  jump() { if (this.ctx) this.#tone(this.now(), 300, 0.15, 'sine', 0.12, this.master, 600); }
  land(h) { this.#noise(0.12, 300, 100, Math.min(0.5, 0.1 + h * 0.08)); }
  pickup() { if (!this.ctx) return; const t = this.now(); [76, 79, 84, 88].forEach((n, k) => this.#tone(t + k * 0.07, midi(n), 0.25, 'triangle', 0.18)); }
  grapple() { if (!this.ctx) return; this.#tone(this.now(), 900, 0.12, 'square', 0.08, this.master, 300); this.#noise(0.6, 2000, 600, 0.2); }
  thwip() { if (this.ctx) this.#tone(this.now(), 200, 0.1, 'sine', 0.3, this.master, 90); }
  spotted() { if (!this.ctx) return; const t = this.now(); this.#tone(t, midi(81), 0.12, 'square', 0.12); this.#tone(t + 0.1, midi(86), 0.18, 'square', 0.12); }
  huh() { if (this.ctx) this.#tone(this.now(), midi(72), 0.25, 'triangle', 0.12, this.master, midi(79)); }
  caught() { if (!this.ctx) return; const t = this.now(); [70, 66, 62].forEach((n, k) => this.#tone(t + k * 0.16, midi(n), 0.3, 'sawtooth', 0.12)); }
  meow() {
    if (!this.ctx) return;
    const t = this.now(), o = this.ctx.createOscillator(), g = this.ctx.createGain(), f = this.ctx.createBiquadFilter();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(420, t);
    o.frequency.linearRampToValueAtTime(760, t + 0.18);
    o.frequency.linearRampToValueAtTime(380, t + 0.55);
    f.type = 'bandpass'; f.frequency.setValueAtTime(900, t); f.frequency.linearRampToValueAtTime(1800, t + 0.2); f.Q.value = 3;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.25, t + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    o.connect(f).connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.62);
  }
  decoyTick() { if (this.ctx) this.#tone(this.now(), 1400, 0.05, 'square', 0.06); }
  throw_() { this.#noise(0.25, 600, 2400, 0.15); }
  win() { if (!this.ctx) return; const t = this.now(); [62, 66, 69, 74, 78, 81].forEach((n, k) => this.#tone(t + k * 0.1, midi(n), 0.4, 'triangle', 0.16)); }
  click() { if (this.ctx) this.#tone(this.now(), 700, 0.05, 'square', 0.06, this.master, 900); }
}

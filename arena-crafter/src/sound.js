// Synthesised sound for Arena Crafter (Web Audio, no files).
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('ac-muted') === '1';
    this.musicOn = false;
    this.intensity = 0; // 0 = build break, 1 = fighting
  }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    // A compressor keeps lots of overlapping pops from clipping.
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);
    this.music = ctx.createGain();
    this.music.gain.value = 0.28;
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
    localStorage.setItem('ac-muted', this.muted ? '1' : '0');
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.55, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  // Bouncy 140 bpm loop in G major; drums only join while fighting.
  #schedule() {
    const ctx = this.ctx, stepLen = 60 / 140 / 4;
    while (this.next < ctx.currentTime + 0.12) {
      const t = this.next, s = this.step % 16, bar = Math.floor(this.step / 16) % 4;
      if (this.musicOn) {
        const root = [43, 40, 36, 38][bar]; // G, E, C, D
        if (s % 2 === 0) this.#tone(t, midi(root - 12 + (s % 8 === 6 ? 7 : 0)), 0.12, 'square', 0.12, this.music, 900);
        const mel = [12, 0, 16, 0, 19, 16, 0, 12, 14, 0, 19, 0, 21, 19, 16, 0][s];
        if (mel) this.#tone(t, midi(root + 12 + mel), 0.1, 'triangle', 0.12, this.music);
        if (this.intensity > 0.5) {
          if (s % 4 === 0) this.#kick(t);
          if (s % 8 === 4) this.#snare(t);
          if (s % 2 === 1) this.#hat(t);
        }
      }
      this.next += stepLen;
      this.step++;
    }
  }

  #tone(t, f, dur, type, vol, out = this.master, cutoff = 0, f1 = 0) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (cutoff) { const fl = this.ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = cutoff; o.connect(fl); node = fl; }
    node.connect(g).connect(out);
    o.start(t); o.stop(t + dur + 0.02);
  }
  #kick(t) { this.#tone(t, 150, 0.16, 'sine', 0.5, this.music, 0, 45); }
  #snare(t) { this.#noiseAt(t, 0.12, 1800, 900, 0.25, this.music); }
  #hat(t) { this.#noiseAt(t, 0.03, 8000, 7000, 0.06, this.music, 'highpass'); }
  #noiseAt(t, dur, f0, f1, vol, out = this.master, type = 'bandpass') {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 0.5); src.stop(t + dur);
  }
  #now() { return this.ctx.currentTime; }
  #ok() { return !!this.ctx; }

  shoot() { if (this.#ok()) this.#noiseAt(this.#now(), 0.07, 2500, 900, 0.12); }
  turret() { if (this.#ok()) this.#noiseAt(this.#now(), 0.05, 4000, 2000, 0.05); }
  hitBot() { if (this.#ok()) this.#tone(this.#now(), 700, 0.05, 'square', 0.05); }
  pop(big) {
    if (!this.#ok()) return;
    const t = this.#now();
    this.#tone(t, big ? 500 : 900, big ? 0.35 : 0.18, 'sine', 0.3, this.master, 0, big ? 80 : 200);
    this.#noiseAt(t, big ? 0.4 : 0.2, 3000, 300, big ? 0.4 : 0.22);
  }
  blasterFire() { if (this.#ok()) this.#tone(this.#now(), 260, 0.18, 'sine', 0.18, this.master, 0, 140); }
  hurt() { if (!this.#ok()) return; const t = this.#now(); this.#tone(t, 220, 0.25, 'sawtooth', 0.2, this.master, 1200, 90); this.#noiseAt(t, 0.2, 800, 200, 0.3); }
  build() { if (this.#ok()) { const t = this.#now(); this.#tone(t, 180, 0.12, 'triangle', 0.35, this.master, 0, 90); this.#noiseAt(t, 0.08, 600, 300, 0.2); } }
  denied() { if (this.#ok()) this.#tone(this.#now(), 160, 0.12, 'square', 0.08); }
  boing() {
    if (!this.#ok()) return;
    const t = this.#now(), o = this.ctx.createOscillator(), g = this.ctx.createGain(), lfo = this.ctx.createOscillator(), lg = this.ctx.createGain();
    o.frequency.setValueAtTime(180, t);
    o.frequency.exponentialRampToValueAtTime(620, t + 0.35);
    lfo.frequency.value = 24; lg.gain.value = 30;
    lfo.connect(lg).connect(o.frequency);
    g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.connect(g).connect(this.master);
    o.start(t); lfo.start(t); o.stop(t + 0.46); lfo.stop(t + 0.46);
  }
  chew() { if (this.#ok()) this.#noiseAt(this.#now(), 0.1, 500, 250, 0.08); }
  smash() { if (this.#ok()) this.#noiseAt(this.#now(), 0.4, 900, 150, 0.4); }
  dash() { if (this.#ok()) this.#noiseAt(this.#now(), 0.25, 600, 3000, 0.2); }
  pickup() { if (this.#ok()) { const t = this.#now(); this.#tone(t, midi(84), 0.12, 'sine', 0.12); this.#tone(t + 0.05, midi(91), 0.15, 'sine', 0.1); } }
  waveStart() { if (!this.#ok()) return; const t = this.#now(); [67, 71, 74, 79].forEach((n, k) => this.#tone(t + k * 0.08, midi(n), 0.25, 'square', 0.1, this.master, 2500)); }
  waveClear() { if (!this.#ok()) return; const t = this.#now(); [79, 74, 79, 83, 86].forEach((n, k) => this.#tone(t + k * 0.09, midi(n), 0.3, 'triangle', 0.15)); }
  over() { if (!this.#ok()) return; const t = this.#now(); [67, 63, 60, 55].forEach((n, k) => this.#tone(t + k * 0.2, midi(n), 0.4, 'triangle', 0.18)); }
  click() { if (this.#ok()) this.#tone(this.#now(), 800, 0.04, 'square', 0.05); }
}

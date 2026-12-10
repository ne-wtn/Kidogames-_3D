// All sound is synthesised with the Web Audio API: no audio files to load or license.
//
// LESSON (scheduling music): setTimeout is too jittery for music. Instead a timer wakes up
// often and books notes a little AHEAD on the audio clock (ctx.currentTime), which is
// sample-accurate. This "lookahead scheduler" is how web drum machines stay in time.
const PENTA = [0, 2, 4, 7, 9]; // major pentatonic: any two notes sound nice together
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('gg-muted') === '1';
  }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(ctx.destination);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.32;
    this.musicBus.connect(this.master);

    // Hover hum: two detuned saws through a low-pass. Pitch follows speed.
    this.hum = ctx.createGain();
    this.hum.gain.value = 0;
    this.humFilter = ctx.createBiquadFilter();
    this.humFilter.type = 'lowpass';
    this.humFilter.frequency.value = 500;
    this.humOsc = [0, 7].map((det) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.detune.value = det;
      o.frequency.value = 70;
      o.connect(this.humFilter);
      o.start();
      return o;
    });
    this.humFilter.connect(this.hum).connect(this.master);

    const len = ctx.sampleRate;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    this.step = 0;
    this.nextNote = ctx.currentTime + 0.1;
    this.musicOn = false;
    setInterval(() => this.#schedule(), 25);
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('gg-muted', this.muted ? '1' : '0');
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.55, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  setHum(speed, on, boost) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const o of this.humOsc) o.frequency.setTargetAtTime(55 + speed * 1.6 + boost * 30, t, 0.1);
    this.humFilter.frequency.setTargetAtTime(380 + speed * 14 + boost * 900, t, 0.1);
    this.hum.gain.setTargetAtTime(on ? 0.05 : 0, t, 0.2);
  }

  music(on) { this.musicOn = on; }

  // 16-step loop at 128 bpm: kick, bass and a bright arpeggio.
  #schedule() {
    const ctx = this.ctx;
    const stepLen = 60 / 128 / 4;
    while (this.nextNote < ctx.currentTime + 0.12) {
      const t = this.nextNote, s = this.step % 16, bar = Math.floor(this.step / 16) % 4;
      if (this.musicOn) {
        const root = [48, 45, 41, 43][bar]; // C, A, F, G
        if (s % 4 === 0) this.#kick(t);
        if (s % 4 === 2) this.#tone(t, midi(root - 12), 0.18, 'triangle', 0.32, this.musicBus);
        const arp = [0, 4, 7, 12, 7, 4, 12, 16][s % 8];
        this.#tone(t, midi(root + 12 + arp), 0.12, 'square', 0.05, this.musicBus, 2400);
      }
      this.nextNote += stepLen;
      this.step++;
    }
  }

  #kick(t) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(g).connect(this.musicBus);
    o.start(t); o.stop(t + 0.2);
  }

  #tone(t, f, dur, type, vol, out = this.master, cutoff = 0) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (cutoff) {
      const fl = this.ctx.createBiquadFilter();
      fl.type = 'lowpass'; fl.frequency.value = cutoff;
      o.connect(fl); node = fl;
    }
    node.connect(g).connect(out);
    o.start(t); o.stop(t + dur + 0.02);
  }

  #sweep(f0, f1, dur, type, vol) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur);
  }

  #noise(dur, f0, f1, vol) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const fl = this.ctx.createBiquadFilter();
    fl.type = 'bandpass';
    fl.frequency.setValueAtTime(f0, t);
    fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(fl).connect(g).connect(this.master);
    src.start(t); src.stop(t + dur);
  }

  /** Ring chime climbs the pentatonic scale as the combo grows. */
  ring(combo) {
    if (!this.ctx) return;
    const n = 72 + PENTA[combo % 5] + 12 * Math.floor((combo % 15) / 5);
    this.#tone(this.ctx.currentTime, midi(n), 0.25, 'sine', 0.22);
    this.#tone(this.ctx.currentTime + 0.05, midi(n + 12), 0.2, 'sine', 0.08);
  }
  airRing() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [79, 84, 88, 91].forEach((n, k) => this.#tone(t + k * 0.05, midi(n), 0.3, 'triangle', 0.16));
  }
  flip() { this.#noise(0.35, 500, 3500, 0.3); this.#sweep(220, 660, 0.25, 'triangle', 0.08); }
  land(hard) { this.#noise(0.15, 300, 120, hard ? 0.5 : 0.25); }
  boost() { this.#sweep(200, 1200, 0.5, 'sawtooth', 0.12); this.#noise(0.5, 800, 4000, 0.25); }
  trick() { if (!this.ctx) return; const t = this.ctx.currentTime; [76, 81, 88].forEach((n, k) => this.#tone(t + k * 0.06, midi(n), 0.2, 'square', 0.07)); }
  hit() { this.#noise(0.6, 1200, 100, 0.8); this.#sweep(160, 40, 0.45, 'sawtooth', 0.25); }
  fall() { this.#sweep(700, 80, 0.8, 'triangle', 0.25); }
  click() { this.#sweep(600, 900, 0.06, 'square', 0.06); }
  unlock() { if (!this.ctx) return; const t = this.ctx.currentTime; [72, 76, 79, 84, 88].forEach((n, k) => this.#tone(t + k * 0.09, midi(n), 0.35, 'triangle', 0.15)); }
}

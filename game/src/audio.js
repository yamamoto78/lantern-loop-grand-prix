// Lantern Loop Grand Prix — all sound is synthesized with WebAudio:
// a two-oscillator engine hum that tracks speed, plus short jingles for
// pickups, laps, spins and the finish. Nothing is loaded from disk or
// network, and the context only starts after the first user input, as
// browsers require.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.engineFilter = null;
  }

  // Must be called from a user gesture (key press or click).
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
    // Engine: sawtooth fundamental + square sub, through a low-pass whose
    // cutoff opens up with speed. Gain stays at zero until a race runs.
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 500;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 70;
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = 'square';
    this.engineOsc2.frequency.value = 35;
    const g2 = this.ctx.createGain(); g2.gain.value = 0.5;
    this.engineOsc.connect(this.engineFilter);
    this.engineOsc2.connect(g2); g2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineOsc.start();
    this.engineOsc2.start();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  // speedRatio 0..1.2, boosting adds a brighter edge.
  engine(speedRatio, boosting, running) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const target = running ? 0.05 + Math.min(1, speedRatio) * 0.05 : 0;
    this.engineGain.gain.setTargetAtTime(target, t, 0.08);
    const f = 62 + speedRatio * 190 + (boosting ? 34 : 0);
    this.engineOsc.frequency.setTargetAtTime(f, t, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(f / 2, t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(420 + speedRatio * 1500, t, 0.08);
  }

  tone(freq, dur, { type = 'sine', vol = 0.18, delay = 0, slide = 0 } = {}) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  noise(dur, { vol = 0.15, delay = 0, freq = 900 } = {}) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq;
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0);
  }

  pickup() { this.tone(880, 0.12, { type: 'triangle' }); this.tone(1318, 0.16, { type: 'triangle', delay: 0.07 }); }
  itemReady() { this.tone(1174, 0.14, { type: 'square', vol: 0.07 }); }
  boost() { this.noise(0.5, { vol: 0.2, freq: 600 }); this.tone(220, 0.45, { type: 'sawtooth', vol: 0.08, slide: 520 }); }
  driftBoost(tier) { this.tone(660 + tier * 220, 0.2, { type: 'triangle', slide: 330 }); this.noise(0.3, { vol: 0.12, freq: 1400 }); }
  spin() { this.tone(720, 0.5, { type: 'square', vol: 0.09, slide: -560 }); }
  shieldBreak() { this.tone(1560, 0.25, { type: 'triangle', slide: -900 }); this.noise(0.2, { vol: 0.12, freq: 2400 }); }
  orbLaunch() { this.tone(440, 0.35, { type: 'sine', slide: 660 }); }
  peelDrop() { this.tone(300, 0.15, { type: 'sine', slide: -140 }); }
  bump() { this.noise(0.12, { vol: 0.14, freq: 300 }); }
  countBeep(final) {
    this.tone(final ? 1046 : 587, final ? 0.5 : 0.22, { type: 'square', vol: 0.12 });
  }
  lap(finalLap) {
    const base = finalLap ? [784, 988, 1174, 1568] : [659, 880, 1174];
    base.forEach((f, i) => this.tone(f, 0.22, { type: 'triangle', delay: i * 0.11 }));
  }
  star() {
    [1046, 1318, 1568, 2093, 1568, 2093].forEach((f, i) =>
      this.tone(f, 0.16, { type: 'square', vol: 0.06, delay: i * 0.09 }));
  }
  finish(win) {
    const seq = win ? [523, 659, 784, 1046, 784, 1046, 1318] : [523, 587, 659, 784];
    seq.forEach((f, i) => this.tone(f, 0.34, { type: 'triangle', vol: 0.2, delay: i * 0.16 }));
  }
  click() { this.tone(740, 0.06, { type: 'triangle', vol: 0.1 }); }
}

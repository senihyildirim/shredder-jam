// Tiny synthesized sound effects (WebAudio). No audio files.

const PLOP_SCALE = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24];

export class Sfx {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.master = null;
    this.noise = null;
    this.lastShred = 0;
    this.lastDrop = 0;
    this.lastPlop = 0;
    this.streak = 0;
  }

  // Browsers only allow audio after a user gesture; call this from one.
  unlock() {
    if (!this.ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  ready() {
    return this.enabled && this.ctx && this.ctx.state === 'running';
  }

  tone({ freq, to = freq, dur = 0.12, type = 'sine', gain = 0.2, delay = 0 }) {
    if (!this.ready()) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const amp = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (to !== freq) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(amp).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  noiseBuffer() {
    if (!this.noise) {
      const length = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    return this.noise;
  }

  // A band of noise that sweeps from one pitch to another. `rasp` chops it
  // up that many times a second, which gives the grinding of the gears.
  hiss({ from, to, dur, gain, q = 1.2, delay = 0, rasp = 0 }) {
    if (!this.ready()) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer();
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + dur);
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.06, dur * 0.3));
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let out = src.connect(filter).connect(amp);
    if (rasp) {
      const chop = this.ctx.createGain();
      chop.gain.value = 0.55;
      const lfo = this.ctx.createOscillator();
      lfo.type = 'sawtooth';
      lfo.frequency.setValueAtTime(rasp, t);
      lfo.frequency.linearRampToValueAtTime(rasp * 1.8, t + dur);
      const depth = this.ctx.createGain();
      depth.gain.value = 0.45;
      lfo.connect(depth).connect(chop.gain);
      lfo.start(t);
      lfo.stop(t + dur + 0.03);
      out = out.connect(chop);
    }
    out.connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.03);
  }

  // A block leaves its column.
  pop() {
    this.tone({ freq: 420, to: 640, dur: 0.08, type: 'triangle', gain: 0.16 });
  }

  // The gears take a block.
  shred() {
    if (!this.ready() || this.ctx.currentTime - this.lastShred < 0.05) return;
    this.lastShred = this.ctx.currentTime;
    this.hiss({ from: 520, to: 1500, dur: 0.5, gain: 0.2, q: 0.8, rasp: 34 });
    this.tone({ freq: 96, to: 70, dur: 0.42, type: 'sawtooth', gain: 0.07 });
  }

  // A piece falls onto the belt.
  drop() {
    if (!this.ready() || this.ctx.currentTime - this.lastDrop < 0.035) return;
    this.lastDrop = this.ctx.currentTime;
    this.tone({ freq: 250 + Math.random() * 70, to: 170, dur: 0.05, type: 'triangle', gain: 0.07 });
  }

  // A piece falls into its hole. Pieces in quick succession climb a scale.
  plop() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastPlop < 0.03) return;
    this.streak = now - this.lastPlop < 0.9 ? this.streak + 1 : 0;
    this.lastPlop = now;
    const semis = PLOP_SCALE[Math.min(this.streak, PLOP_SCALE.length - 1)];
    const freq = 523.25 * 2 ** (semis / 12);
    this.tone({ freq, to: freq * 1.35, dur: 0.09, type: 'triangle', gain: 0.15 });
    this.tone({ freq: freq * 2, dur: 0.1, type: 'sine', gain: 0.045, delay: 0.02 });
  }

  // A hole is full: the bell rings.
  full() {
    this.tone({ freq: 1318.5, dur: 0.5, type: 'sine', gain: 0.2 });
    this.tone({ freq: 1046.5, dur: 0.7, type: 'sine', gain: 0.18, delay: 0.14 });
  }

  // It lifts off and is gone.
  leave() {
    this.hiss({ from: 2600, to: 900, dur: 0.22, gain: 0.12, q: 0.8 });
    this.tone({ freq: 700, to: 1100, dur: 0.1, type: 'sine', gain: 0.1 });
  }

  // The belt stops dead.
  jam() {
    this.hiss({ from: 900, to: 180, dur: 0.5, gain: 0.26, q: 0.7, rasp: 22 });
    this.tone({ freq: 150, to: 60, dur: 0.45, type: 'sawtooth', gain: 0.14 });
    this.tone({ freq: 880, to: 620, dur: 0.16, type: 'triangle', gain: 0.14, delay: 0.1 });
  }

  thud() {
    this.tone({ freq: 150, to: 85, dur: 0.12, type: 'sine', gain: 0.24 });
  }

  // The belt is nearly full.
  warn() {
    this.tone({ freq: 880, to: 660, dur: 0.14, type: 'triangle', gain: 0.16 });
  }

  click() {
    this.tone({ freq: 660, to: 880, dur: 0.07, type: 'triangle', gain: 0.18 });
  }

  win() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, i) => {
      this.tone({ freq, dur: 0.28, type: 'triangle', gain: 0.24, delay: i * 0.09 });
    });
  }

  lose() {
    [392, 330, 262, 196].forEach((freq, i) => {
      this.tone({ freq, to: freq * 0.94, dur: 0.3, type: 'sine', gain: 0.24, delay: i * 0.14 });
    });
  }
}

/**
 * Procedural Web Audio API SFX Engine for Sheriff of Nottingham (2nd Edition)
 * Zero external MP3 dependencies; respects user mute setting.
 */

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('sheriff_muted') === '1';
  }

  isMuted() {
    return this.muted;
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('sheriff_muted', this.muted ? '1' : '0');
    return this.muted;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playTone(freq, duration, { type = 'triangle', gain = 0.14, delay = 0, endFreq = null } = {}) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gain, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playNoise(duration, { gain = 0.12, delay = 0, filterFreq = 1200, filterType = 'bandpass' } = {}) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = filterFreq;

    const now = ctx.currentTime + delay;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  play(name) {
    if (this.muted) return;
    switch (name) {
      case 'card_select':
        this.playNoise(0.055, { gain: 0.07, filterFreq: 2200 });
        this.playTone(540, 0.05, { type: 'sine', gain: 0.06, endFreq: 720 });
        break;

      case 'card_flip':
        this.playNoise(0.07, { gain: 0.12, filterFreq: 1900, filterType: 'bandpass' });
        this.playTone(420, 0.08, { type: 'triangle', gain: 0.09, endFreq: 680 });
        break;

      case 'bag_unclasp':
        this.playNoise(0.06, { gain: 0.18, filterFreq: 3200, filterType: 'highpass' });
        this.playTone(880, 0.08, { type: 'square', gain: 0.09, endFreq: 1320 });
        this.playTone(180, 0.16, { type: 'triangle', gain: 0.14, delay: 0.05, endFreq: 90 });
        break;

      case 'bag_snap':
        // Crisp metallic button snap + leather thud
        this.playNoise(0.05, { gain: 0.22, filterFreq: 2800, filterType: 'highpass' });
        this.playTone(1150, 0.06, { type: 'square', gain: 0.11, endFreq: 380 });
        this.playTone(135, 0.14, { type: 'sine', gain: 0.18, delay: 0.03, endFreq: 55 });
        break;

      case 'coin_clink':
        this.playTone(2350, 0.18, { type: 'sine', gain: 0.11 });
        this.playTone(3140, 0.22, { type: 'sine', gain: 0.09, delay: 0.055 });
        this.playTone(2780, 0.16, { type: 'triangle', gain: 0.06, delay: 0.11 });
        break;

      case 'drumroll_open':
        for (let i = 0; i < 8; i++) {
          this.playNoise(0.06, { gain: 0.07 + i * 0.015, delay: i * 0.075, filterFreq: 380 + i * 70 });
          this.playTone(110 + i * 8, 0.06, { type: 'triangle', gain: 0.08, delay: i * 0.075, endFreq: 70 });
        }
        break;

      case 'gavel_busted':
        // Heavy wooden slam + ominous minor brass hit
        this.playNoise(0.16, { gain: 0.28, filterFreq: 550, filterType: 'lowpass' });
        this.playTone(150, 0.25, { type: 'sawtooth', gain: 0.16, endFreq: 48 });
        this.playTone(220, 0.45, { type: 'sawtooth', gain: 0.1, delay: 0.08 });
        this.playTone(261.6, 0.45, { type: 'sawtooth', gain: 0.09, delay: 0.08 });
        this.playTone(311.1, 0.5, { type: 'sawtooth', gain: 0.09, delay: 0.1 });
        break;

      case 'trumpet_innocent':
        // Cheerful medieval fanfare triad
        this.playTone(523.25, 0.16, { type: 'sawtooth', gain: 0.09, delay: 0 });
        this.playTone(659.25, 0.16, { type: 'sawtooth', gain: 0.09, delay: 0.14 });
        this.playTone(783.99, 0.34, { type: 'sawtooth', gain: 0.11, delay: 0.28 });
        this.playTone(1046.5, 0.42, { type: 'triangle', gain: 0.12, delay: 0.42 });
        break;

      case 'phase_chime':
        this.playTone(440, 0.18, { type: 'triangle', gain: 0.08 });
        this.playTone(554.37, 0.22, { type: 'triangle', gain: 0.08, delay: 0.1 });
        break;

      case 'victory_fanfare': {
        const notes = [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5];
        const times = [0, 0.14, 0.28, 0.44, 0.64, 0.8];
        notes.forEach((f, idx) => {
          this.playTone(f, idx === notes.length - 1 ? 0.65 : 0.18, {
            type: 'triangle',
            gain: 0.13,
            delay: times[idx],
          });
        });
        break;
      }

      default:
        break;
    }
  }
}

export const soundEngine = new SoundEngine();

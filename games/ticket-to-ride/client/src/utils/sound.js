// Lightweight Web Audio API sound effects (zero external MP3 dependencies)
class SoundEngine {
  constructor() {
    this.muted = localStorage.getItem('ttr_muted') === '1';
    this.ctx = null;
  }

  isMuted() {
    return this.muted;
  }

  setMuted(val) {
    this.muted = Boolean(val);
    localStorage.setItem('ttr_muted', this.muted ? '1' : '0');
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  ensureContext() {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playTone(freq, duration, { type = 'sine', volume = 0.08, delay = 0, freqEnd = null } = {}) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  // Soft brass station bell when it's your turn (Discord-friendly)
  playTurnBell() {
    this.playTone(784, 0.28, { type: 'triangle', volume: 0.09, delay: 0 });
    this.playTone(1046.5, 0.42, { type: 'sine', volume: 0.08, delay: 0.11 });
  }

  // Crisp card flip/draw sound
  playCardDraw() {
    this.playTone(320, 0.09, { type: 'triangle', volume: 0.06, freqEnd: 520 });
  }

  // Short vintage train whistle + click when claiming a route
  playClaimRoute() {
    // Two-note brass steam whistle chord
    this.playTone(440, 0.24, { type: 'triangle', volume: 0.065, delay: 0 });
    this.playTone(554.37, 0.24, { type: 'triangle', volume: 0.055, delay: 0 });
    this.playTone(659.25, 0.34, { type: 'sine', volume: 0.05, delay: 0.12 });
  }

  // Cheerful ascending chime when a destination ticket completes
  playTicketComplete() {
    this.playTone(523.25, 0.16, { type: 'sine', volume: 0.07, delay: 0 });
    this.playTone(659.25, 0.16, { type: 'sine', volume: 0.07, delay: 0.1 });
    this.playTone(783.99, 0.22, { type: 'sine', volume: 0.08, delay: 0.2 });
    this.playTone(1046.5, 0.4, { type: 'triangle', volume: 0.08, delay: 0.32 });
  }

  // Dramatic 3-pulse alert when entering FINAL ROUND
  playFinalRound() {
    this.playTone(392, 0.18, { type: 'sawtooth', volume: 0.045, delay: 0 });
    this.playTone(493.88, 0.18, { type: 'sawtooth', volume: 0.045, delay: 0.2 });
    this.playTone(587.33, 0.42, { type: 'triangle', volume: 0.075, delay: 0.4 });
  }

  // Soft swoosh for 3-Locomotive Flush
  playFlush() {
    this.playTone(620, 0.22, { type: 'sine', volume: 0.055, freqEnd: 220 });
    this.playTone(280, 0.18, { type: 'triangle', volume: 0.05, delay: 0.16, freqEnd: 520 });
  }
}

export const sound = new SoundEngine();

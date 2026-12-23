'use strict';

/**
 * Lightweight Web Audio API sound effects for Camel Up 2nd Edition
 */
class CamelAudio {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('camel_up_muted') === '1';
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

  setMuted(val) {
    this.muted = Boolean(val);
    localStorage.setItem('camel_up_muted', this.muted ? '1' : '0');
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  tone(freq, duration = 0.12, type = 'sine', gainVal = 0.14, delay = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playTicket() {
    this.tone(520, 0.07, 'triangle', 0.12, 0);
    this.tone(740, 0.09, 'triangle', 0.11, 0.045);
  }

  playPyramidShake() {
    const freqs = [180, 240, 195, 270, 420];
    freqs.forEach((f, i) => {
      this.tone(f, 0.06, 'square', 0.06, i * 0.055);
    });
    this.tone(620, 0.14, 'triangle', 0.14, 0.28);
  }

  playCamelStep(stepIndex = 0) {
    this.tone(260 + stepIndex * 55, 0.08, 'triangle', 0.12, 0);
  }

  playCoin() {
    this.tone(1046, 0.09, 'sine', 0.12, 0);
    this.tone(1318, 0.16, 'sine', 0.13, 0.06);
  }

  playSpectator(isCheer) {
    if (isCheer) {
      this.tone(523, 0.09, 'triangle', 0.12, 0);
      this.tone(659, 0.09, 'triangle', 0.12, 0.07);
      this.tone(784, 0.14, 'triangle', 0.13, 0.14);
    } else {
      this.tone(330, 0.11, 'sawtooth', 0.07, 0);
      this.tone(247, 0.16, 'sawtooth', 0.07, 0.09);
    }
  }

  playPartner() {
    this.tone(440, 0.12, 'sine', 0.11, 0);
    this.tone(554, 0.12, 'sine', 0.11, 0.07);
    this.tone(659, 0.18, 'sine', 0.12, 0.14);
  }

  playFinishBet() {
    this.tone(360, 0.08, 'sine', 0.1, 0);
    this.tone(480, 0.11, 'triangle', 0.1, 0.06);
  }

  playLegEnd() {
    [523, 659, 784, 1046].forEach((f, i) => {
      this.tone(f, 0.18, 'triangle', 0.13, i * 0.09);
    });
  }

  playReveal(isCorrect) {
    if (isCorrect) {
      this.tone(784, 0.11, 'triangle', 0.14, 0);
      this.tone(1046, 0.2, 'triangle', 0.15, 0.08);
    } else {
      this.tone(220, 0.18, 'sawtooth', 0.08, 0);
    }
  }

  playVictory() {
    const notes = [523, 659, 784, 1046, 784, 1046, 1318];
    notes.forEach((f, i) => {
      this.tone(f, i === notes.length - 1 ? 0.45 : 0.14, 'triangle', 0.14, i * 0.1);
    });
  }
}

window.CamelAudio = CamelAudio;

'use strict';

/**
 * Lightweight Web Audio API Synthesizer for Dark Neo-Noir tabletop SFX.
 * Zero external audio assets required; crisp low-latency cues for Discord voice play.
 */
window.SFX = (() => {
  let ctx = null;
  let muted = localStorage.getItem('csfiles_muted') === '1';

  function ensureCtx() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) ctx = new AudioCtx();
    }
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone({ freq = 440, endFreq = null, type = 'sine', dur = 0.14, gain = 0.16, delay = 0 }) {
    if (muted) return;
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
    }
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gain, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  function play(name) {
    if (muted) return;
    switch (name) {
      case 'bullet_place':
        // Metallic brass clink + heavy wood thud
        tone({ freq: 185, endFreq: 68, type: 'triangle', dur: 0.14, gain: 0.28 });
        tone({ freq: 2400, endFreq: 1600, type: 'sine', dur: 0.09, gain: 0.11, delay: 0.01 });
        tone({ freq: 3600, endFreq: 2800, type: 'sine', dur: 0.07, gain: 0.07, delay: 0.02 });
        break;
      case 'tile_place':
      case 'card_swap':
        tone({ freq: 320, endFreq: 180, type: 'triangle', dur: 0.11, gain: 0.16 });
        tone({ freq: 620, endFreq: 520, type: 'sine', dur: 0.08, gain: 0.08, delay: 0.04 });
        break;
      case 'accusation_alarm':
        // Dramatic noir double-alert
        tone({ freq: 660, type: 'sawtooth', dur: 0.18, gain: 0.12, delay: 0 });
        tone({ freq: 880, type: 'sawtooth', dur: 0.22, gain: 0.13, delay: 0.18 });
        tone({ freq: 220, endFreq: 165, type: 'triangle', dur: 0.4, gain: 0.18, delay: 0.05 });
        break;
      case 'countdown_tick':
        tone({ freq: 1120, endFreq: 980, type: 'sine', dur: 0.07, gain: 0.14 });
        break;
      case 'time_up':
        tone({ freq: 523.25, type: 'triangle', dur: 0.45, gain: 0.2 });
        tone({ freq: 392.0, type: 'triangle', dur: 0.55, gain: 0.18, delay: 0.16 });
        break;
      case 'next_speaker':
        tone({ freq: 520, type: 'sine', dur: 0.1, gain: 0.11 });
        tone({ freq: 680, type: 'sine', dur: 0.12, gain: 0.11, delay: 0.08 });
        break;
      case 'verdict_correct':
        tone({ freq: 523.25, type: 'triangle', dur: 0.2, gain: 0.16, delay: 0 });
        tone({ freq: 659.25, type: 'triangle', dur: 0.2, gain: 0.16, delay: 0.11 });
        tone({ freq: 783.99, type: 'triangle', dur: 0.35, gain: 0.18, delay: 0.22 });
        break;
      case 'verdict_wrong':
        tone({ freq: 210, endFreq: 130, type: 'sawtooth', dur: 0.26, gain: 0.15, delay: 0 });
        tone({ freq: 155, endFreq: 95, type: 'sawtooth', dur: 0.32, gain: 0.15, delay: 0.18 });
        break;
      case 'event_trigger':
        tone({ freq: 330, type: 'sine', dur: 0.18, gain: 0.14, delay: 0 });
        tone({ freq: 392, type: 'sine', dur: 0.18, gain: 0.14, delay: 0.1 });
        tone({ freq: 493.88, type: 'sine', dur: 0.24, gain: 0.15, delay: 0.2 });
        tone({ freq: 622.25, type: 'triangle', dur: 0.36, gain: 0.16, delay: 0.3 });
        break;
      case 'crime_locked':
      case 'phase_change':
      case 'game_start':
        tone({ freq: 293.66, type: 'triangle', dur: 0.22, gain: 0.14, delay: 0 });
        tone({ freq: 440, type: 'triangle', dur: 0.28, gain: 0.15, delay: 0.14 });
        break;
      case 'victory_good':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
          tone({ freq: f, type: 'triangle', dur: 0.38, gain: 0.15, delay: i * 0.1 })
        );
        break;
      case 'victory_evil':
        [311.13, 293.66, 233.08, 174.61].forEach((f, i) =>
          tone({ freq: f, type: 'sawtooth', dur: 0.36, gain: 0.11, delay: i * 0.12 })
        );
        break;
      default:
        tone({ freq: 600, dur: 0.06, gain: 0.08 });
    }
  }

  function isMuted() {
    return muted;
  }

  function toggleMute() {
    muted = !muted;
    localStorage.setItem('csfiles_muted', muted ? '1' : '0');
    if (!muted) play('next_speaker');
    return muted;
  }

  return { play, isMuted, toggleMute };
})();

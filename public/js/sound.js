// Procedural Web Audio API sound effects (0 external files, 0 cost)
(function () {
  let ctx = null;
  let muted = localStorage.getItem('itb_muted') === '1';

  function ensureCtx() {
    if (muted) return null;
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function playTone(freq, duration, type = 'sine', gainVal = 0.08, slideTo = null) {
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  function playNoiseBurst(duration = 0.06, gainVal = 0.06) {
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime;
    const bufferSize = Math.floor(c.sampleRate * duration);
    const buffer = c.createBuffer(1, bufferSize, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }
    const src = c.createBufferSource();
    src.buffer = buffer;

    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;

    const gain = c.createGain();
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(c.destination);
    src.start(now);
  }

  const SoundFX = {
    isMuted() {
      return muted;
    },
    toggleMute() {
      muted = !muted;
      localStorage.setItem('itb_muted', muted ? '1' : '0');
      return muted;
    },
    play(name) {
      if (muted) return;
      switch (name) {
        case 'card_place':
          playNoiseBurst(0.055, 0.09);
          playTone(190, 0.07, 'triangle', 0.07, 110);
          break;
        case 'card_flip':
          playNoiseBurst(0.04, 0.06);
          playTone(420, 0.06, 'sine', 0.05, 620);
          break;
        case 'card_draw':
          playNoiseBurst(0.07, 0.07);
          playTone(320, 0.08, 'sine', 0.04, 480);
          break;
        case 'shuffle':
          for (let i = 0; i < 4; i++) {
            setTimeout(() => playNoiseBurst(0.045, 0.06), i * 55);
          }
          break;
        case 'dice':
          for (let i = 0; i < 4; i++) {
            setTimeout(() => playTone(260 + i * 75, 0.05, 'square', 0.04), i * 55);
          }
          break;
        case 'cash':
          playTone(880, 0.08, 'sine', 0.05, 1320);
          setTimeout(() => playTone(1320, 0.12, 'sine', 0.05), 65);
          break;
        case 'reveal':
          [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
            setTimeout(() => playTone(f, 0.22, 'triangle', 0.08), idx * 90);
          });
          break;
        case 'stop':
          playTone(340, 0.14, 'sawtooth', 0.08, 130);
          setTimeout(() => playTone(160, 0.18, 'square', 0.07, 95), 90);
          break;
        case 'boss_steal':
          [392, 523.25, 659.25, 783.99].forEach((f, idx) => {
            setTimeout(() => playTone(f, 0.16, 'triangle', 0.08), idx * 65);
          });
          break;
        case 'travel':
          playNoiseBurst(0.18, 0.07);
          playTone(280, 0.22, 'sine', 0.06, 680);
          break;
        case 'activate':
          playNoiseBurst(0.04, 0.06);
          playTone(520, 0.09, 'triangle', 0.06, 780);
          break;
        default:
          break;
      }
    },
  };

  window.SoundFX = SoundFX;
})();

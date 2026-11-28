/**
 * Pure WebAudio Mechanical Rotary Switch & Analog Synth Sound Engine.
 * Lazy-initializes AudioContext on first user interaction (0 console warnings).
 */

export function createHardwareAudio() {
  let ctx = null;
  let muted = false;

  try {
    muted = localStorage.getItem('sr_muted') === '1';
  } catch {
    muted = false;
  }

  function ensureCtx() {
    if (muted) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) {
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function playRotaryClick(energizedDelta = 0) {
    const ac = ensureCtx();
    if (!ac) return;
    const now = ac.currentTime;

    // 1. Short mechanical detent transient (bandpass noise burst)
    const bufferSize = Math.floor(ac.sampleRate * 0.014);
    const noiseBuf = ac.createBuffer(1, bufferSize, ac.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.32));
    }
    const noise = ac.createBufferSource();
    noise.buffer = noiseBuf;

    const filter = ac.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2150, now);
    filter.Q.setValueAtTime(3.2, now);

    const nGain = ac.createGain();
    nGain.gain.setValueAtTime(0.22, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.014);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ac.destination);
    noise.start(now);

    // 2. Warm aluminum keycap body thock
    const osc = ac.createOscillator();
    const oGain = ac.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.048);

    oGain.gain.setValueAtTime(0.18, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.052);

    osc.connect(oGain);
    oGain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.055);

    // 3. Optional subtle harmonic ping when a new gate/receiver energizes
    if (energizedDelta > 0) {
      const ping = ac.createOscillator();
      const pGain = ac.createGain();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(587.33, now + 0.02);
      ping.frequency.exponentialRampToValueAtTime(880, now + 0.11);
      pGain.gain.setValueAtTime(0.08, now + 0.02);
      pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      ping.connect(pGain);
      pGain.connect(ac.destination);
      ping.start(now + 0.02);
      ping.stop(now + 0.15);
    }
  }

  function playLockedThud() {
    const ac = ensureCtx();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(105, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.06);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  function playUndoClick() {
    const ac = ensureCtx();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.055);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  function playSolveChord(isPar = false) {
    const ac = ensureCtx();
    if (!ac) return;
    const now = ac.currentTime;
    const notes = isPar
      ? [523.25, 659.25, 783.99, 987.77, 1046.5]
      : [523.25, 659.25, 783.99, 987.77];

    notes.forEach((freq, idx) => {
      const start = now + idx * 0.055;
      const osc = ac.createOscillator();
      const lp = ac.createBiquadFilter();
      const g = ac.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2400, start);

      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.11, start + 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.46);

      osc.connect(lp);
      lp.connect(g);
      g.connect(ac.destination);
      osc.start(start);
      osc.stop(start + 0.48);
    });
  }

  function setMuted(val) {
    muted = Boolean(val);
    try {
      localStorage.setItem('sr_muted', muted ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    return muted;
  }

  return {
    isMuted: () => muted,
    toggleMute: () => setMuted(!muted),
    setMuted,
    playRotaryClick,
    playLockedThud,
    playUndoClick,
    playSolveChord,
  };
}

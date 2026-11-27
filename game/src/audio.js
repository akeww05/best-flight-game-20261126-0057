// Skycrest Ridge — sound, synthesized, no audio files.
// One job: a WebAudio engine hum that follows the throttle, wind that follows
// speed, and short beeps and thuds for rings, landings and crashes.

export function createAudio() {
  let ctx = null;
  let engineOsc = null;
  let engineGain = null;
  let windSource = null;
  let windGain = null;
  let started = false;

  function ensure() {
    if (started) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      // Engine: two detuned saws through a lowpass, quiet by design.
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 52;
      const engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'sawtooth';
      engineOsc2.frequency.value = 55;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 320;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc.connect(filter);
      engineOsc2.connect(filter);
      filter.connect(engineGain);
      engineGain.connect(ctx.destination);
      engineOsc.start();
      engineOsc2.start();
      // Wind: looped filtered noise.
      const len = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      windSource = ctx.createBufferSource();
      windSource.buffer = buffer;
      windSource.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 480;
      windGain = ctx.createGain();
      windGain.gain.value = 0;
      windSource.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(ctx.destination);
      windSource.start();
      started = true;
      return true;
    } catch {
      return false;
    }
  }

  function beep(freq, duration, type = 'sine', volume = 0.12, when = 0) {
    if (!started || !ctx) return;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.05);
  }

  return {
    /** Call from any user gesture: browsers need one before sound starts. */
    unlock() {
      if (ensure() && ctx && ctx.state === 'suspended') void ctx.resume();
    },
    /** Continuous engine + wind, following the plane each frame. */
    update(plane) {
      if (!started || !ctx || !engineGain) return;
      const target = plane.engineOut ? 0 : 0.045 + plane.throttle * 0.05;
      engineGain.gain.setTargetAtTime(target, ctx.currentTime, 0.1);
      if (engineOsc) engineOsc.frequency.setTargetAtTime(48 + plane.throttle * 46 + plane.speed * 0.4, ctx.currentTime, 0.1);
      if (windGain) windGain.gain.setTargetAtTime(Math.min(0.09, plane.speed * 0.0016), ctx.currentTime, 0.15);
    },
    ring() {
      beep(880, 0.14);
      beep(1318, 0.2, 'sine', 0.1, 0.09);
    },
    land() {
      beep(196, 0.3, 'triangle', 0.16);
      beep(392, 0.25, 'sine', 0.1, 0.12);
    },
    crash() {
      beep(90, 0.7, 'sawtooth', 0.2);
      beep(55, 0.9, 'square', 0.14, 0.05);
    },
    warning() {
      beep(660, 0.1, 'square', 0.06);
    },
    click() {
      beep(520, 0.06, 'sine', 0.08);
    },
  };
}

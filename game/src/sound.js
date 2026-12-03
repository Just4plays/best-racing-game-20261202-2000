// sound.js — every sound in Sirkuit Senja is synthesised with
// WebAudio: a sawtooth engine whose pitch follows the player's speed,
// filtered noise for skids and grass, and short beeps for the start
// lights and the finish. No audio files, nothing to load.

export function createSound() {
  let ctx = null;
  let engineOsc = null;
  let engineGain = null;
  let skidGain = null;
  let muted = false;

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();

    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 720;
    engineOsc.connect(engineFilter).connect(engineGain).connect(ctx.destination);
    engineOsc.start();

    const noiseLength = ctx.sampleRate * 1.2;
    const noiseBuffer = ctx.createBuffer(1, noiseLength, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < noiseLength; i += 1) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;
    const skidFilter = ctx.createBiquadFilter();
    skidFilter.type = 'bandpass';
    skidFilter.frequency.value = 900;
    skidGain = ctx.createGain();
    skidGain.gain.value = 0;
    noise.connect(skidFilter).connect(skidGain).connect(ctx.destination);
    noise.start();
    return true;
  }

  function beep(freq, seconds, when = 0, type = 'square', volume = 0.12) {
    if (!ensure() || muted) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, ctx.currentTime + when);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + when + seconds);
    osc.connect(gain).connect(ctx.destination);
    osc.start(ctx.currentTime + when);
    osc.stop(ctx.currentTime + when + seconds + 0.02);
  }

  return {
    unlock() {
      ensure();
    },
    // Called every frame with the player's telemetry.
    update(speedRatio, drifting, offTrack, racing) {
      if (!ctx || muted) return;
      const t = ctx.currentTime;
      const target = racing ? 0.028 + speedRatio * 0.05 : 0;
      engineGain.gain.setTargetAtTime(target, t, 0.08);
      engineOsc.frequency.setTargetAtTime(52 + speedRatio * 168, t, 0.05);
      const skid = racing && (drifting || offTrack) ? 0.05 + speedRatio * 0.05 : 0;
      skidGain.gain.setTargetAtTime(skid, t, 0.06);
    },
    countBeep(final) {
      if (final) {
        beep(880, 0.34, 0, 'square', 0.14);
      } else {
        beep(440, 0.14, 0, 'square', 0.11);
      }
    },
    fanfare() {
      beep(523, 0.16, 0, 'triangle', 0.14);
      beep(659, 0.16, 0.14, 'triangle', 0.14);
      beep(784, 0.3, 0.28, 'triangle', 0.15);
    },
    toggleMute() {
      muted = !muted;
      if (ctx && muted) {
        engineGain.gain.value = 0;
        skidGain.gain.value = 0;
      }
      return muted;
    },
    isMuted() {
      return muted;
    },
  };
}

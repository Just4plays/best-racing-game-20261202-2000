// rng.js — deterministic randomness and small formatting helpers.
//
// Everything in Sirkuit Senja that looks random (tree placement, AI
// wobble, decoration scatter) draws from one seeded generator, so a
// given seed always builds the same circuit and the screenshot scenes
// staged with ?shot= are perfectly reproducible.

export function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function between(rng, low, high) {
  return low + rng() * (high - low);
}

export function pick(rng, list) {
  return list[Math.floor(rng() * list.length) % list.length];
}

export function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Race clock text: 0:40.200 / 1:59.750 style, the way the HUD and the
// results table both show it.
export function formatClock(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--.---';
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  const whole = Math.floor(rest);
  const millis = Math.floor((rest - whole) * 1000);
  return `${minutes}:${String(whole).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

export function formatGap(seconds) {
  if (!Number.isFinite(seconds)) return '';
  return `+${seconds.toFixed(1)}`;
}

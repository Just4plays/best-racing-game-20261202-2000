// boot.js — the game's entry point: owns the screen flow (title ->
// race -> results), the fixed-step main loop, pause/mute/restart, the
// countdown beeps and the localStorage best total. All simulation
// lives in race.js, all painting in draw.js; this file only wires
// them to the canvas, the keyboard and the clock.

import { createInput, canvasPoint } from './keys.js';
import { createSound } from './sound.js';
import { createRace, updateRace, playerSpeedKmh, forwardSpeed } from './race.js';
import { CAR_TYPES } from './cars.js';
import { buildWorldCanvas, drawRace, drawTitle, drawResults, drawPaused, VIEW_W, VIEW_H } from './draw.js';
import { stageFromUrl } from './stage.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const input = createInput();
const sound = createSound();
const seed = Number(new URLSearchParams(window.location.search).get('seed') ?? '2026') || 2026;
const world = buildWorldCanvas(seed);

const BEST_KEY = 'sirkuit-senja-best-total';
function loadBest() {
  try {
    const v = Number(window.localStorage.getItem(BEST_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}
function saveBest(total) {
  try {
    const prev = loadBest();
    if (!prev || total < prev) window.localStorage.setItem(BEST_KEY, String(total));
  } catch { /* private mode: the record is a nicety, not the game */ }
}

let screen = 'title';
let selected = 1;
let race = null;
let paused = false;
let overAt = 0;
let lastLights = 0;
let fanfarePlayed = false;

function startRace() {
  race = createRace(CAR_TYPES[selected].id, seed + selected * 31);
  screen = 'race';
  paused = false;
  overAt = 0;
  lastLights = 0;
  fanfarePlayed = false;
  sound.unlock();
}

canvas.addEventListener('pointerdown', (ev) => {
  sound.unlock();
  const point = canvasPoint(canvas, ev);
  if (screen === 'title') {
    CAR_TYPES.forEach((car, i) => {
      const w = 300;
      const x = VIEW_W / 2 + (i - 1) * (w + 28) - w / 2;
      const y = 228;
      if (point.x >= x && point.x <= x + w && point.y >= y && point.y <= y + 196) {
        if (selected === i) startRace();
        else selected = i;
      }
    });
  }
  input.setClick(point);
});

// Screenshot staging: build the scene, paint it, signal readiness.
const staged = stageFromUrl();
if (staged) {
  if (staged.screen === 'title') {
    drawTitle(ctx, world, staged.selected);
  } else if (staged.screen === 'race') {
    drawRace(ctx, staged.race, world);
  } else if (staged.screen === 'results') {
    drawResults(ctx, staged.race, loadBest());
  }
  requestAnimationFrame(() => requestAnimationFrame(() => {
    window.__shotReady = true;
  }));
} else {
  let last = performance.now();
  let accumulator = 0;
  const STEP = 1 / 60;

  function frame(now) {
    requestAnimationFrame(frame);
    let elapsed = (now - last) / 1000;
    last = now;
    if (elapsed > 0.25) elapsed = 0.25;

    if (input.takePress('KeyM')) sound.toggleMute();
    if (screen === 'title') {
      if (input.takePress('ArrowLeft') || input.takePress('KeyA')) selected = (selected + CAR_TYPES.length - 1) % CAR_TYPES.length;
      if (input.takePress('ArrowRight') || input.takePress('KeyD')) selected = (selected + 1) % CAR_TYPES.length;
      if (input.takePress('Enter')) startRace();
      drawTitle(ctx, world, selected);
      sound.update(0, false, false, false);
    } else if (screen === 'race' && race) {
      if (input.takePress('KeyP')) paused = !paused;
      if (input.takePress('KeyR')) startRace();
      if (!paused) {
        accumulator += elapsed;
        while (accumulator >= STEP) {
          updateRace(race, STEP, input.held);
          accumulator -= STEP;
        }
        if (race.lightsShown !== lastLights) {
          if (race.phase === 'running' && lastLights < 4) sound.countBeep(true);
          else if (race.phase === 'countdown') sound.countBeep(false);
          lastLights = race.lightsShown;
        }
        if (race.phase === 'over') {
          if (!fanfarePlayed) {
            sound.fanfare();
            fanfarePlayed = true;
            if (race.player.finishTime) saveBest(race.player.finishTime);
          }
          overAt += elapsed;
          if (overAt > 1.5) screen = 'results';
        }
      }
      drawRace(ctx, race, world);
      if (paused) drawPaused(ctx);
      const p = race.player;
      sound.update(Math.abs(forwardSpeed(p)) / p.spec.topSpeed, p.drifting, p.offTrack, race.phase === 'running');
      void playerSpeedKmh;
    } else if (screen === 'results' && race) {
      if (input.takePress('Enter') || input.takePress('KeyR')) startRace();
      drawResults(ctx, race, loadBest());
      sound.update(0, false, false, false);
    }
    input.clearPresses();
  }
  requestAnimationFrame(frame);
}

export { VIEW_W, VIEW_H };

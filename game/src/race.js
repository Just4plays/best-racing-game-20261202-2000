// race.js — the race itself: car physics, rival AI, lap and position
// accounting, the start countdown and the results. Pure simulation,
// no drawing and no DOM: boot.js feeds it inputs and hands its state
// to draw.js, which is also how the screenshot staging in stage.js can
// fast-forward whole races headlessly.

import { TRACK, HALF_WIDTH, pointAt, locate } from './circuit.js';
import { CAR_TYPES, RIVALS, carById } from './cars.js';
import { mulberry32, clamp } from './rng.js';

export const TOTAL_LAPS = 3;
const COUNTDOWN_SECONDS = 3.4;
const GRASS_LIMIT = 138; // top speed while off the asphalt
const WALL_LATERAL = HALF_WIDTH + 30;

// Corner speed profile along the centreline: for every sample, the
// fastest speed that keeps lateral acceleration under what the tyres
// hold, looked ahead with a braking window so cars slow BEFORE the
// corner, not inside it. Shared by the AI and the autopilot.
function buildSpeedProfile() {
  const { bend, count, length } = TRACK;
  const spacing = length / count;
  const latAccel = 265;
  const raw = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const curvature = bend[i] / spacing; // radians per world unit
    raw[i] = curvature < 0.0004 ? 999 : Math.sqrt(latAccel / curvature);
  }
  const profile = new Array(count);
  for (let i = 0; i < count; i += 1) {
    let v = raw[i];
    // Braking window: a slower sample up to ~260 units ahead pulls this
    // one down to what braking at 240 u/s^2 can still reach.
    for (let k = 1; k <= 15; k += 1) {
      const j = (i + k) % count;
      const dist = k * spacing;
      const reachable = Math.sqrt(raw[j] * raw[j] + 2 * 240 * dist);
      if (reachable < v) v = reachable;
    }
    profile[i] = v;
  }
  return profile;
}

const SPEED_PROFILE = buildSpeedProfile();

export function cornerSpeedAt(distance) {
  const { count, length } = TRACK;
  const idx = Math.floor((((distance % length) + length) % length) / length * count) % count;
  return SPEED_PROFILE[idx];
}

function makeRacer(name, spec, isPlayer, driver) {
  return {
    name,
    spec,
    isPlayer,
    driver, // null for the player
    x: 0, y: 0, heading: 0,
    vx: 0, vy: 0,
    sample: 0,
    lapDistance: 0, // distance along the current lap of the last locate
    progress: 0, // unwrapped total distance travelled along the lap line
    lap: 1,
    lapStartedAt: 0,
    lapTimes: [],
    bestLap: Infinity,
    finished: false,
    finishTime: 0,
    drifting: false,
    offTrack: false,
    slip: 0, // visual drift angle between heading and velocity
    lastSkidX: 0, lastSkidY: 0,
  };
}

export function createRace(playerCarId, seed) {
  const rng = mulberry32(seed);
  const player = makeRacer('Kamu', carById(playerCarId), true, null);
  const racers = [player];
  for (const rival of RIVALS) {
    racers.push(makeRacer(rival.name, carById(rival.carId), false, {
      pace: rival.pace,
      wander: rival.wander,
      nerve: rival.nerve,
      phase: rng() * Math.PI * 2,
    }));
  }
  // Grid: two columns behind the start line, player at the back of the
  // grid so there is a field to chase. Progress starts negative.
  const slots = [
    { back: 34, side: -27 }, { back: 34, side: 27 },
    { back: 72, side: -27 }, { back: 72, side: 27 },
  ];
  const order = [racers[1], racers[2], racers[3], racers[0]];
  order.forEach((racer, i) => {
    const slot = slots[i];
    const at = pointAt(-slot.back);
    racer.x = at.x - at.ty * slot.side * -1;
    racer.y = at.y + at.tx * slot.side * -1;
    racer.heading = Math.atan2(at.ty, at.tx);
    racer.sample = at.index;
    racer.progress = -slot.back;
    racer.lapDistance = TRACK.length - slot.back;
  });
  return {
    racers,
    player,
    phase: 'countdown', // countdown -> running -> over
    countdown: COUNTDOWN_SECONDS,
    lightsShown: 0,
    clock: 0, // race time since the green light
    skids: [],
    smoke: [],
    rng,
    winner: null,
  };
}

// --- driving model -------------------------------------------------

function forwardSpeed(racer) {
  const fx = Math.cos(racer.heading);
  const fy = Math.sin(racer.heading);
  return racer.vx * fx + racer.vy * fy;
}

function stepRacer(race, racer, input, dt) {
  const spec = racer.spec;
  const fx = Math.cos(racer.heading);
  const fy = Math.sin(racer.heading);
  let fwd = racer.vx * fx + racer.vy * fy;
  let lat = racer.vx * -fy + racer.vy * fx;

  const here = locate(racer.x, racer.y, racer.sample);
  racer.sample = here.index;
  racer.offTrack = Math.abs(here.lateral) > HALF_WIDTH + 3;

  // Steering: less at a standstill, less again at full speed — but
  // never zero while the driver is on the gas or the brake, so a car
  // nose-first in the grass can always be wriggled back around.
  const steerInput = (input.left ? -1 : 0) + (input.right ? 1 : 0);
  const speedRatio = clamp(Math.abs(fwd) / spec.topSpeed, 0, 1);
  let steerAuthority = clamp(Math.abs(fwd) / 42, 0, 1) * (1 - 0.34 * speedRatio);
  if (input.up || input.down) steerAuthority = Math.max(steerAuthority, 0.22);
  if (steerInput !== 0) {
    const direction = fwd < -1 ? -1 : 1;
    racer.heading += steerInput * spec.steerRate * steerAuthority * direction * dt
      * (input.drift ? 1.28 : 1);
  }

  // Engine, brakes, drag.
  if (input.up) {
    fwd += spec.acceleration * dt * (racer.offTrack ? 0.72 : 1);
  }
  if (input.down) {
    if (fwd > 4) fwd -= spec.braking * dt;
    else fwd = Math.max(fwd - 96 * dt, -88); // reverse
  }
  const drag = 0.0016 * fwd * Math.abs(fwd) + 9;
  fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), drag * dt * (input.up ? 0.4 : 1));
  if (racer.offTrack) {
    fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), 130 * dt);
    if (fwd > GRASS_LIMIT) fwd = Math.max(GRASS_LIMIT, fwd - 320 * dt);
  }
  const topNow = racer.offTrack ? Math.min(spec.topSpeed, GRASS_LIMIT + 60) : spec.topSpeed;
  if (fwd > topNow) fwd = topNow;

  // Grip: lateral velocity bleeds away; the handbrake lets it live,
  // which is what makes the car drift.
  racer.drifting = Boolean(input.drift) && Math.abs(fwd) > 60;
  const gripNow = racer.drifting ? spec.driftGrip : spec.grip;
  lat -= lat * Math.min(1, gripNow * dt);
  if (racer.drifting) fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), 26 * dt);

  const nfx = Math.cos(racer.heading);
  const nfy = Math.sin(racer.heading);
  racer.vx = nfx * fwd + -nfy * lat;
  racer.vy = nfy * fwd + nfx * lat;
  racer.slip = Math.atan2(lat, Math.max(20, Math.abs(fwd))) * Math.sign(fwd || 1);

  racer.x += racer.vx * dt;
  racer.y += racer.vy * dt;

  // Soft wall: the circuit edge pushes the car back in and cancels
  // only the velocity pointing out of the circuit, so a car scraping
  // the wall keeps its speed along it and can steer back in — killing
  // the whole velocity here would glue the car to the wall for good.
  const after = locate(racer.x, racer.y, racer.sample);
  if (Math.abs(after.lateral) > WALL_LATERAL) {
    const push = Math.abs(after.lateral) - WALL_LATERAL;
    const nx = -TRACK.tangent[after.index].y;
    const ny = TRACK.tangent[after.index].x;
    const side = Math.sign(after.lateral);
    racer.x -= nx * side * push;
    racer.y -= ny * side * push;
    const outward = (racer.vx * nx + racer.vy * ny) * side;
    if (outward > 0) {
      racer.vx -= nx * side * outward;
      racer.vy -= ny * side * outward;
    }
    racer.vx *= 0.985; // the scrape itself costs a little
    racer.vy *= 0.985;
  }

  // Progress and laps: unwrap the centreline distance so the finish
  // line only counts after a full loop — cutting the infield moves the
  // nearest sample backwards and gains nothing.
  const now = locate(racer.x, racer.y, racer.sample);
  racer.sample = now.index;
  let delta = now.distance - racer.lapDistance;
  if (delta < -TRACK.length / 2) delta += TRACK.length;
  if (delta > TRACK.length / 2) delta -= TRACK.length;
  if (delta > -70 && delta < 90) {
    racer.progress += delta;
    racer.lapDistance = now.distance;
  }
  const lapNow = Math.floor(racer.progress / TRACK.length) + 1;
  if (lapNow > racer.lap && !racer.finished) {
    const lapTime = race.clock - racer.lapStartedAt;
    if (racer.lap >= 1 && race.clock > 0) {
      racer.lapTimes.push(lapTime);
      if (lapTime < racer.bestLap) racer.bestLap = lapTime;
    }
    racer.lapStartedAt = race.clock;
    racer.lap = lapNow;
    if (racer.lap > TOTAL_LAPS) {
      racer.finished = true;
      racer.finishTime = race.clock;
      if (!race.winner) race.winner = racer;
    }
  }

  // Skid marks and drift smoke.
  const speed = Math.hypot(racer.vx, racer.vy);
  if ((racer.drifting && speed > 70) || (racer.offTrack && speed > 90)) {
    const bx = racer.x - nfx * 13;
    const by = racer.y - nfy * 13;
    if (Math.hypot(bx - racer.lastSkidX, by - racer.lastSkidY) > 7) {
      race.skids.push({ x1: racer.lastSkidX, y1: racer.lastSkidY, x2: bx, y2: by });
      if (race.skids.length > 900) race.skids.splice(0, race.skids.length - 900);
      racer.lastSkidX = bx;
      racer.lastSkidY = by;
    }
    if (racer.drifting && race.rng() < 0.5) {
      race.smoke.push({ x: bx, y: by, life: 0.7, max: 0.7, r: 5 + race.rng() * 6 });
    }
  } else {
    racer.lastSkidX = racer.x - nfx * 13;
    racer.lastSkidY = racer.y - nfy * 13;
  }
}

// --- rival AI ------------------------------------------------------

function aiInput(race, racer) {
  const d = racer.driver;
  const ahead = clamp(Math.abs(forwardSpeed(racer)) * 0.62, 42, 150);
  const here = locate(racer.x, racer.y, racer.sample);
  // Recovery first: a car flung wide of the asphalt aims back at the
  // centreline just ahead of where it is, not at its racing target —
  // chasing the far target across a hairpin is how cars get lost
  // between the two arms of the loop.
  const recovering = Math.abs(here.lateral) > HALF_WIDTH * 0.92;
  const target = recovering ? pointAt(here.distance + 34) : pointAt(racer.progress + ahead);
  const wobble = recovering ? 0 : Math.sin(racer.progress * 0.004 + d.phase) * d.wander;
  const tx = target.x + -target.ty * wobble;
  const ty = target.y + target.tx * wobble;
  const want = Math.atan2(ty - racer.y, tx - racer.x);
  let diff = want - racer.heading;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;

  const speed = Math.abs(forwardSpeed(racer));
  let limit = Infinity;
  for (const look of [30, 80, 140, 210]) {
    limit = Math.min(limit, cornerSpeedAt(racer.progress + look));
  }
  limit *= d.pace;
  // Traffic sense: a car close ahead in the same lane caps the speed,
  // so the field bunches up instead of shoving through each other.
  const fx = Math.cos(racer.heading);
  const fy = Math.sin(racer.heading);
  for (const other of race.racers) {
    if (other === racer) continue;
    const dx = other.x - racer.x;
    const dy = other.y - racer.y;
    const along = dx * fx + dy * fy;
    const across = Math.abs(dx * -fy + dy * fx);
    if (along > 2 && along < 54 && across < 24) {
      limit = Math.min(limit, Math.abs(forwardSpeed(other)) * 1.03 + 5);
    }
  }
  // Rubber band, gentle: a rival far behind the player finds a little
  // pace, one far ahead eases off, so the field stays a field.
  const gap = race.player.progress - racer.progress;
  if (gap > 260) limit *= 1.07;
  if (gap < -320) limit *= 0.94;
  if (racer.offTrack) limit = Math.min(limit, GRASS_LIMIT);

  return {
    up: speed < limit,
    down: speed > limit * 1.04,
    left: diff < -0.045,
    right: diff > 0.045,
    drift: Math.abs(diff) > 0.42 && Math.abs(diff) < 1.05 && speed > 215,
  };
}

// The autopilot drives the player's car with the same brain (used by
// the screenshot staging, never during a real race).
export function autopilotInput(race, racer) {
  const ghost = { ...racer, driver: { pace: 0.99, wander: 4, nerve: 0.95, phase: 1.7 } };
  return aiInput(race, ghost);
}

// --- race flow -----------------------------------------------------

export function standings(race) {
  return [...race.racers].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
}

export function playerPosition(race) {
  return standings(race).indexOf(race.player) + 1;
}

export function updateRace(race, dt, playerInput) {
  if (race.phase === 'countdown') {
    const before = Math.ceil(race.countdown);
    race.countdown -= dt;
    const after = Math.ceil(race.countdown);
    if (after < before && after >= 0) race.lightsShown = 3 - after;
    if (race.countdown <= 0) {
      race.phase = 'running';
      race.lightsShown = 4; // green
      for (const racer of race.racers) racer.lapStartedAt = 0;
    }
    return;
  }
  if (race.phase === 'running' || race.phase === 'over') {
    race.clock += dt;
    // The green light shows for a beat, then the gantry goes dark.
    if (race.lightsShown === 4) {
      race.greenAge = (race.greenAge ?? 0) + dt;
      if (race.greenAge > 0.9) race.lightsShown = 0;
    }
    for (const racer of race.racers) {
      if (racer.finished) {
        // Coast to a stop past the line under drag alone.
        stepRacer(race, racer, { up: false, down: false, left: false, right: false, drift: false }, dt);
        continue;
      }
      const input = racer.isPlayer && race.phase === 'running'
        ? playerInput
        : aiInput(race, racer);
      stepRacer(race, racer, input, dt);
    }
    // Car-to-car contact: separate the circles positionally and cancel
    // only the velocity component that is closing the gap, so a tap
    // costs a little speed once instead of taxing both cars every step
    // they run side by side.
    for (let i = 0; i < race.racers.length; i += 1) {
      for (let j = i + 1; j < race.racers.length; j += 1) {
        const a = race.racers[i];
        const b = race.racers[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.01 && dist < 30) {
          const push = (30 - dist) / 2;
          const ux = dx / dist;
          const uy = dy / dist;
          a.x -= ux * push; a.y -= uy * push;
          b.x += ux * push; b.y += uy * push;
          const closing = (a.vx - b.vx) * ux + (a.vy - b.vy) * uy;
          if (closing > 0) {
            const share = closing / 2 * 0.92;
            a.vx -= ux * share; a.vy -= uy * share;
            b.vx += ux * share; b.vy += uy * share;
          }
        }
      }
    }
    for (let i = race.smoke.length - 1; i >= 0; i -= 1) {
      race.smoke[i].life -= dt;
      race.smoke[i].r += dt * 16;
      if (race.smoke[i].life <= 0) race.smoke.splice(i, 1);
    }
    if (race.player.finished && race.phase === 'running') {
      race.phase = 'over';
    }
  }
}

export function playerSpeedKmh(race) {
  return Math.round(Math.abs(forwardSpeed(race.player)) * 0.62);
}

export { forwardSpeed };
export { CAR_TYPES };

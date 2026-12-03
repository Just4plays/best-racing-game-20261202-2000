// circuit.js — the Sirkuit Teluk Senja layout and everything measured
// from it: the sampled centreline, distances along it, corner curvature
// and a nearest-point lookup the physics and the lap counter share.
//
// The loop is a closed Catmull-Rom spline through hand-placed control
// points: a long southern main straight under the grandstand, a fast
// eastern sweeper climbing to a tight hairpin, northern S-curves, and a
// western infield bulge that dives back to the start. Travel runs in the
// order the points are listed.

import { clamp } from './rng.js';

export const HALF_WIDTH = 58; // asphalt half width, world units
export const WORLD = { w: 2560, h: 1640 };

const CONTROL_POINTS = [
  [400, 1330], [1000, 1385], [1600, 1360], [2050, 1285],
  [2285, 985], [2130, 610], [1925, 505], [1960, 320],
  [1650, 228], [1300, 332], [1082, 208], [762, 330],
  [522, 298], [332, 560], [472, 832], [302, 1082],
];

const SAMPLES_PER_SEGMENT = 26;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

function sampleCentreline() {
  const pts = [];
  const n = CONTROL_POINTS.length;
  for (let i = 0; i < n; i += 1) {
    const p0 = CONTROL_POINTS[(i + n - 1) % n];
    const p1 = CONTROL_POINTS[i];
    const p2 = CONTROL_POINTS[(i + 1) % n];
    const p3 = CONTROL_POINTS[(i + 2) % n];
    for (let j = 0; j < SAMPLES_PER_SEGMENT; j += 1) {
      const [x, y] = catmullRom(p0, p1, p2, p3, j / SAMPLES_PER_SEGMENT);
      pts.push({ x, y });
    }
  }
  return pts;
}

function buildTrack() {
  const sampled = sampleCentreline();
  const count = sampled.length;
  // The start/finish line sits one segment in, mid main straight in
  // front of the grandstand — not at the first control point, which is
  // the corner at the straight's end. Rotating the samples moves the
  // distance origin there; the painted shape does not change.
  const ROTATION = SAMPLES_PER_SEGMENT;
  const rotate = (arr) => arr.map((_, i) => arr[(i + ROTATION) % count]);
  const pts = rotate(sampled);
  const tangent = pts.map((p, i) => {
    const q = pts[(i + 1) % count];
    const r = pts[(i + count - 1) % count];
    const dx = q.x - r.x;
    const dy = q.y - r.y;
    const m = Math.hypot(dx, dy) || 1;
    return { x: dx / m, y: dy / m };
  });
  // Corner curvature: how fast the heading turns per sample, smoothed so
  // single noisy samples do not make the AI brake for ghosts.
  const raw = new Array(count).fill(0);
  for (let i = 0; i < count; i += 1) {
    const a = tangent[(i + count - 1) % count];
    const b = tangent[(i + 1) % count];
    raw[i] = Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y);
  }
  const bend = raw.map((_, i) => {
    let sum = 0;
    for (let k = -4; k <= 4; k += 1) sum += Math.abs(raw[(i + k + count) % count]);
    return sum / 9;
  });
  const cum = new Array(count + 1).fill(0);
  for (let i = 0; i < count; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % count];
    cum[i + 1] = cum[i] + Math.hypot(b.x - a.x, b.y - a.y);
  }
  const length = cum[count];
  return { pts, cum, length, tangent, bend, count };
}

export const TRACK = buildTrack();

// Position and heading at an exact distance along the centreline.
export function pointAt(distance) {
  const { pts, cum, length, tangent, count } = TRACK;
  let d = ((distance % length) + length) % length;
  let lo = 0;
  let hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid + 1] <= d) lo = mid + 1; else hi = mid;
  }
  const i = lo % count;
  const segLen = cum[i + 1] - cum[i] || 1;
  const t = clamp((d - cum[i]) / segLen, 0, 1);
  const a = pts[i];
  const b = pts[(i + 1) % count];
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    tx: tangent[i].x,
    ty: tangent[i].y,
    index: i,
  };
}

// Nearest centreline sample to a world point, searching outward from a
// hint index (a car's last known sample). Returns the sample index, the
// signed lateral offset (positive = left of travel) and the distance
// along the lap of that sample.
export function locate(x, y, hint) {
  const { pts, cum, tangent, count } = TRACK;
  let best = hint;
  let bestDist = Infinity;
  for (let k = -30; k <= 42; k += 1) {
    const i = (hint + k + count) % count;
    const dx = x - pts[i].x;
    const dy = y - pts[i].y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDist) {
      bestDist = d2;
      best = i;
    }
  }
  const p = pts[best];
  const t = tangent[best];
  const lateral = (x - p.x) * -t.y + (y - p.y) * t.x;
  return { index: best, lateral, distance: cum[best] };
}

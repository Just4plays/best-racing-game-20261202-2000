// draw.js — everything the player sees: the pre-rendered circuit
// scenery, the cars, the HUD with lap counter and speed readout, the
// minimap, and the title / countdown / results screens. The world is
// painted once onto an offscreen canvas; each frame blits the camera's
// view of it and draws the moving parts on top.

import { TRACK, HALF_WIDTH, WORLD, pointAt } from './circuit.js';
import { CAR_TYPES } from './cars.js';
import { TOTAL_LAPS, standings, playerPosition, playerSpeedKmh, forwardSpeed } from './race.js';
import { mulberry32, between, clamp, formatClock } from './rng.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;

// --- scenery (painted once) ----------------------------------------

function paintAsphalt(ctx) {
  const { pts, count } = TRACK;
  const trace = (width, style) => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i <= count; i += 1) ctx.lineTo(pts[i % count].x, pts[i % count].y);
    ctx.closePath();
    ctx.lineWidth = width;
    ctx.strokeStyle = style;
    ctx.lineJoin = 'round';
    ctx.stroke();
  };
  trace(HALF_WIDTH * 2 + 26, '#cfd4d8'); // pale edge / run-off paint
  trace(HALF_WIDTH * 2 + 10, '#b3392f'); // red border under the kerbs
  trace(HALF_WIDTH * 2, '#3d4148'); // the asphalt itself
  // Centre dashes.
  ctx.save();
  ctx.strokeStyle = 'rgba(240,240,235,0.5)';
  ctx.lineWidth = 3;
  ctx.setLineDash([26, 34]);
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i <= count; i += 1) ctx.lineTo(pts[i % count].x, pts[i % count].y);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function paintKerbs(ctx) {
  const { pts, tangent, bend, count } = TRACK;
  for (let i = 0; i < count; i += 3) {
    if (bend[i] < 0.055) continue;
    const p = pts[i];
    const t = tangent[i];
    for (const side of [-1, 1]) {
      const x = p.x + -t.y * side * (HALF_WIDTH + 4);
      const y = p.y + t.x * side * (HALF_WIDTH + 4);
      ctx.fillStyle = (i / 3) % 2 < 1 ? '#d8443c' : '#f2efe8';
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(t.y, t.x));
      ctx.fillRect(-9, -4, 18, 8);
      ctx.restore();
    }
  }
}

function paintStartLine(ctx) {
  const at = pointAt(0);
  const angle = Math.atan2(at.ty, at.tx);
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.rotate(angle);
  const rows = 3;
  const cols = 8;
  const cellW = 11;
  const cellH = (HALF_WIDTH * 2) / cols;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f5f5f0' : '#15161a';
      ctx.fillRect(-cellW * rows / 2 + r * cellW, -HALF_WIDTH + c * cellH, cellW, cellH);
    }
  }
  ctx.restore();
}

function paintScenery(ctx, rng) {
  // Base grass with mow bands.
  ctx.fillStyle = '#35703c';
  ctx.fillRect(0, 0, WORLD.w, WORLD.h);
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  for (let x = 0; x < WORLD.w; x += 128) ctx.fillRect(x, 0, 64, WORLD.h);

  // The bay: water along the east and south-east outside the loop.
  ctx.fillStyle = '#2d6f8e';
  ctx.beginPath();
  ctx.moveTo(2180, 1640);
  ctx.bezierCurveTo(2260, 1200, 2520, 1150, 2560, 900);
  ctx.lineTo(2560, 1640);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  for (let i = 0; i < 26; i += 1) {
    const x = between(rng, 2300, 2530);
    const y = between(rng, 980, 1600);
    ctx.fillRect(x, y, between(rng, 14, 40), 3);
  }

  // The infield lake.
  ctx.fillStyle = '#2d6f8e';
  ctx.beginPath();
  ctx.ellipse(1060, 830, 300, 170, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#c9b083';
  ctx.lineWidth = 14;
  ctx.stroke();

  // Sand traps on the outside of the hairpin and the S-curves.
  ctx.fillStyle = '#d9bd85';
  for (const [x, y, rx, ry] of [[2060, 430, 130, 84], [1200, 120, 150, 70], [420, 180, 120, 76], [2380, 700, 110, 120]]) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function nearTrack(x, y, margin) {
  const { pts, count } = TRACK;
  let best = Infinity;
  for (let i = 0; i < count; i += 4) {
    const d = Math.hypot(x - pts[i].x, y - pts[i].y);
    if (d < best) best = d;
  }
  return best < HALF_WIDTH + margin;
}

function paintDecorations(ctx, rng) {
  // Grandstand on the main straight, south side.
  ctx.fillStyle = '#8d9299';
  ctx.fillRect(760, 1478, 460, 54);
  ctx.fillStyle = '#5d6167';
  for (let r = 0; r < 4; r += 1) ctx.fillRect(760, 1478 + r * 13, 460, 5);
  ctx.fillStyle = '#e8e4da';
  ctx.fillRect(740, 1458, 500, 20);
  ctx.fillStyle = '#243447';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SIRKUIT TELUK SENJA', 990, 1473);

  // Tyre stacks guarding the corner outsides.
  for (let i = 0; i < TRACK.count; i += 2) {
    if (TRACK.bend[i] < 0.075) continue;
    const p = TRACK.pts[i];
    const t = TRACK.tangent[i];
    for (const side of [-1, 1]) {
      const x = p.x + -t.y * side * (HALF_WIDTH + 24);
      const y = p.y + t.x * side * (HALF_WIDTH + 24);
      ctx.fillStyle = '#22242a';
      ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#c9403d';
      ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Trees and palms, kept off the asphalt and out of the lake.
  for (let n = 0; n < 240; n += 1) {
    const x = between(rng, 30, WORLD.w - 30);
    const y = between(rng, 30, WORLD.h - 30);
    if (nearTrack(x, y, 34)) continue;
    if (Math.hypot((x - 1060) / 320, (y - 830) / 190) < 1) continue;
    const palm = x > 2050;
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath(); ctx.ellipse(x + 5, y + 7, 13, 6, 0, 0, Math.PI * 2); ctx.fill();
    if (palm) {
      ctx.strokeStyle = '#7a5c33';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(x, y + 8); ctx.quadraticCurveTo(x + 3, y, x + 6, y - 9); ctx.stroke();
      ctx.strokeStyle = '#3f8f4f';
      ctx.lineWidth = 3;
      for (let f = 0; f < 5; f += 1) {
        const a = (f / 5) * Math.PI * 2 + rng();
        ctx.beginPath();
        ctx.moveTo(x + 6, y - 9);
        ctx.lineTo(x + 6 + Math.cos(a) * 15, y - 9 + Math.sin(a) * 8 - 3);
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = rng() < 0.5 ? '#2a5c30' : '#3c7a3a';
      ctx.beginPath(); ctx.arc(x, y, between(rng, 10, 17), 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.beginPath(); ctx.arc(x - 4, y - 4, 6, 0, Math.PI * 2); ctx.fill();
    }
  }
}

export function buildWorldCanvas(seed) {
  const canvas = document.createElement('canvas');
  canvas.width = WORLD.w;
  canvas.height = WORLD.h;
  const ctx = canvas.getContext('2d');
  const rng = mulberry32(seed * 977 + 13);
  paintScenery(ctx, rng);
  paintAsphalt(ctx);
  paintKerbs(ctx);
  paintStartLine(ctx);
  paintDecorations(ctx, rng);
  return canvas;
}

// --- cars ------------------------------------------------------------

const CAR_SHAPE = {
  kancil: { length: 30, width: 16, spoiler: false, roof: 0.52 },
  garuda: { length: 33, width: 17, spoiler: true, roof: 0.46 },
  komodo: { length: 36, width: 18, spoiler: true, roof: 0.4 },
};

export function drawCar(ctx, racer) {
  const shape = CAR_SHAPE[racer.spec.id];
  const { length, width } = shape;
  ctx.save();
  ctx.translate(racer.x, racer.y);
  ctx.rotate(racer.heading + racer.slip * 0.55);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(3, 5, length * 0.55, width * 0.62, 0, 0, Math.PI * 2);
  ctx.fill();
  // Wheels.
  ctx.fillStyle = '#14151a';
  for (const [wx, wy] of [[length * 0.3, -width * 0.55], [length * 0.3, width * 0.55], [-length * 0.3, -width * 0.55], [-length * 0.3, width * 0.55]]) {
    ctx.fillRect(wx - 4.5, wy - 2.5, 9, 5);
  }
  // Body.
  ctx.fillStyle = racer.spec.body;
  ctx.beginPath();
  ctx.roundRect(-length / 2, -width / 2, length, width, 6);
  ctx.fill();
  ctx.fillStyle = racer.spec.trim;
  ctx.beginPath();
  ctx.roundRect(-length * shape.roof + 2, -width * 0.32, length * 0.42, width * 0.64, 4);
  ctx.fill();
  // Nose stripe and number roundel.
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillRect(length * 0.18, -1.6, length * 0.3, 3.2);
  ctx.beginPath();
  ctx.arc(-length * 0.05, 0, 5.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#15161a';
  ctx.font = 'bold 7.5px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(racer.number ?? (racer.isPlayer ? '7' : String(racer.name.length)), -length * 0.05, 0.4);
  if (shape.spoiler) {
    ctx.fillStyle = racer.spec.trim;
    ctx.fillRect(-length / 2 - 2, -width * 0.52, 4, width * 1.04);
  }
  ctx.restore();
  // A gold marker rides over the player's car so it can always be
  // picked out of the pack at a glance.
  if (racer.isPlayer && !racer.number) {
    ctx.fillStyle = '#ffd94d';
    ctx.strokeStyle = 'rgba(16,18,24,0.65)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(racer.x, racer.y - 26);
    ctx.lineTo(racer.x - 7, racer.y - 37);
    ctx.lineTo(racer.x + 7, racer.y - 37);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  // Name tag over rivals.
  if (!racer.isPlayer) {
    ctx.fillStyle = 'rgba(10,12,18,0.55)';
    const w = ctx.measureText(racer.name).width + 12;
    ctx.font = '11px system-ui, sans-serif';
    const tw = ctx.measureText(racer.name).width + 12;
    ctx.fillRect(racer.x - tw / 2, racer.y - 34, tw, 15);
    ctx.fillStyle = '#f2f0e8';
    ctx.textAlign = 'center';
    ctx.fillText(racer.name, racer.x, racer.y - 22.5);
    void w;
  }
}

// --- frame -----------------------------------------------------------

export function cameraFor(race, zoom) {
  const p = race.player;
  const look = 0.32;
  const cx = p.x + p.vx * look;
  const cy = p.y + p.vy * look;
  return {
    x: clamp(cx - VIEW_W / (2 * zoom), -80, WORLD.w - VIEW_W / zoom + 80),
    y: clamp(cy - VIEW_H / (2 * zoom), -80, WORLD.h - VIEW_H / zoom + 80),
    zoom,
  };
}

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(10,13,20,0.62)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
}

function drawMinimap(ctx, race) {
  const w = 216;
  const h = 142;
  const x0 = 18;
  const y0 = VIEW_H - h - 16;
  panel(ctx, x0 - 6, y0 - 6, w + 12, h + 12);
  const sx = w / WORLD.w;
  const sy = h / WORLD.h;
  ctx.strokeStyle = '#e8e6df';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  const { pts, count } = TRACK;
  ctx.moveTo(x0 + pts[0].x * sx, y0 + pts[0].y * sy);
  for (let i = 8; i <= count; i += 8) ctx.lineTo(x0 + pts[i % count].x * sx, y0 + pts[i % count].y * sy);
  ctx.closePath();
  ctx.stroke();
  for (const racer of race.racers) {
    ctx.fillStyle = racer.isPlayer ? '#ffd94d' : racer.spec.body;
    ctx.beginPath();
    ctx.arc(x0 + racer.x * sx, y0 + racer.y * sy, racer.isPlayer ? 4.4 : 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#10131c';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
}

function drawHud(ctx, race) {
  const pos = playerPosition(race);
  ctx.textBaseline = 'alphabetic';
  panel(ctx, 16, 14, 196, 86);
  ctx.fillStyle = '#f5f2e8';
  ctx.font = 'bold 27px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`LAP ${Math.min(race.player.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`, 30, 52);
  ctx.font = 'bold 19px system-ui, sans-serif';
  ctx.fillStyle = '#ffd94d';
  ctx.fillText(`POSISI ${pos}/4`, 30, 82);

  panel(ctx, VIEW_W - 236, 14, 220, 86);
  ctx.fillStyle = '#f5f2e8';
  ctx.font = 'bold 21px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(formatClock(race.clock), VIEW_W - 30, 48);
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillStyle = '#b9c2cc';
  const best = race.player.bestLap;
  ctx.fillText(best === Infinity ? 'LAP TERBAIK --:--.---' : `LAP TERBAIK ${formatClock(best)}`, VIEW_W - 30, 76);
  ctx.font = '12.5px system-ui, sans-serif';
  ctx.fillText(`${race.player.spec.name} · ${standings(race)[0].name} memimpin`, VIEW_W - 30, 94);

  // Speed readout, bottom right: the big number the bounty asks for.
  panel(ctx, VIEW_W - 208, VIEW_H - 128, 190, 112);
  ctx.fillStyle = '#f5f2e8';
  ctx.font = 'bold 56px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(String(playerSpeedKmh(race)), VIEW_W - 66, VIEW_H - 58);
  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.fillStyle = '#ffd94d';
  ctx.fillText('km/h', VIEW_W - 28, VIEW_H - 58);
  const ratio = clamp(Math.abs(forwardSpeed(race.player)) / race.player.spec.topSpeed, 0, 1);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(VIEW_W - 192, VIEW_H - 44, 158, 9);
  ctx.fillStyle = ratio > 0.86 ? '#e04b3a' : '#57c465';
  ctx.fillRect(VIEW_W - 192, VIEW_H - 44, 158 * ratio, 9);

  if (race.player.offTrack && race.phase === 'running') {
    ctx.font = 'bold 25px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb03a';
    ctx.fillText('KELUAR TREK!', VIEW_W / 2, 64);
  }
  drawMinimap(ctx, race);
}

function drawLights(ctx, race) {
  if (race.phase !== 'countdown' && race.lightsShown !== 4) return;
  const lit = race.phase === 'countdown' ? race.lightsShown : 4;
  panel(ctx, VIEW_W / 2 - 92, 96, 184, 64);
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.arc(VIEW_W / 2 - 46 + i * 46, 128, 19, 0, Math.PI * 2);
    ctx.fillStyle = lit > i ? (race.phase === 'countdown' ? '#e23b30' : '#3fae4a') : '#3a3f47';
    if (race.phase !== 'countdown') ctx.fillStyle = '#3fae4a';
    ctx.fill();
  }
  if (race.phase !== 'countdown') {
    ctx.fillStyle = '#f5f2e8';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('GAS!', VIEW_W / 2, 196);
  }
}

export function drawRace(ctx, race, world) {
  const cam = cameraFor(race, 1.22);
  ctx.save();
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);
  ctx.drawImage(world, 0, 0);
  // Skid marks.
  ctx.strokeStyle = 'rgba(18,18,20,0.5)';
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  for (const s of race.skids) {
    ctx.moveTo(s.x1, s.y1);
    ctx.lineTo(s.x2, s.y2);
  }
  ctx.stroke();
  // Smoke.
  for (const p of race.smoke) {
    ctx.fillStyle = `rgba(230,230,225,${0.26 * (p.life / p.max)})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  const order = [...race.racers].sort((a, b) => Number(a.isPlayer) - Number(b.isPlayer));
  for (const racer of order) drawCar(ctx, racer);
  ctx.restore();
  drawHud(ctx, race);
  drawLights(ctx, race);
}

// --- title and results ----------------------------------------------

export function drawTitle(ctx, world, selected) {
  // Backdrop: the start straight seen from above, cars on the grid.
  ctx.drawImage(world, -60, -980);
  ctx.fillStyle = 'rgba(16,14,26,0.45)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  // Dusk band.
  const grad = ctx.createLinearGradient(0, 0, 0, 250);
  grad.addColorStop(0, 'rgba(255,138,61,0.5)');
  grad.addColorStop(1, 'rgba(255,138,61,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW_W, 250);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd94d';
  ctx.font = 'bold 64px system-ui, sans-serif';
  ctx.fillText('SIRKUIT SENJA', VIEW_W / 2, 118);
  ctx.fillStyle = '#f5f2e8';
  ctx.font = '21px system-ui, sans-serif';
  ctx.fillText('Grand Prix Pesisir — 3 lap melawan Raka, Sinta & Bimo', VIEW_W / 2, 152);

  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.fillStyle = '#f5f2e8';
  ctx.fillText('PILIH MOBILMU', VIEW_W / 2, 208);
  CAR_TYPES.forEach((car, i) => {
    const w = 300;
    const h = 196;
    const x = VIEW_W / 2 + (i - 1) * (w + 28) - w / 2;
    const y = 228;
    panel(ctx, x, y, w, h);
    if (i === selected) {
      ctx.strokeStyle = '#ffd94d';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 10);
      ctx.stroke();
    }
    // The car itself, drawn big.
    ctx.save();
    ctx.translate(x + w / 2, y + 62);
    ctx.scale(2.6, 2.6);
    drawCar(ctx, { spec: car, isPlayer: true, x: 0, y: 0, heading: -0.5, slip: 0, name: '', number: String(i + 1) });
    ctx.restore();
    ctx.fillStyle = '#f5f2e8';
    ctx.font = 'bold 23px system-ui, sans-serif';
    ctx.fillText(car.name, x + w / 2, y + 128);
    ctx.font = '13.5px system-ui, sans-serif';
    ctx.fillStyle = '#c8cfd8';
    ctx.fillText(car.blurb, x + w / 2, y + 152);
    ctx.font = '12.5px system-ui, sans-serif';
    ctx.fillText(`Top ${Math.round(car.topSpeed * 0.62)} km/h · Grip ${car.grip.toFixed(1)}`, x + w / 2, y + 174);
  });

  ctx.fillStyle = '#f5f2e8';
  ctx.font = '16.5px system-ui, sans-serif';
  ctx.fillText('W/↑ gas · S/↓ rem · A D setir · SPASI drift · P jeda · M suara', VIEW_W / 2, 486);
  ctx.font = 'bold 21px system-ui, sans-serif';
  ctx.fillStyle = '#ffd94d';
  ctx.fillText('ENTER atau klik mobil untuk mulai balapan', VIEW_W / 2, 524);
}

export function drawResults(ctx, race, savedBest) {
  ctx.fillStyle = '#20222c';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const won = race.winner === race.player;
  ctx.textAlign = 'center';
  ctx.fillStyle = won ? '#ffd94d' : '#f5f2e8';
  ctx.font = 'bold 46px system-ui, sans-serif';
  ctx.fillText(won ? 'KAMU MENANG!' : `${race.winner.name.toUpperCase()} MENANG`, VIEW_W / 2, 92);
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillStyle = '#c8cfd8';
  ctx.fillText(`Posisi kamu: ${playerPosition(race)} dari 4 · Total ${formatClock(race.player.finishTime || race.clock)}`, VIEW_W / 2, 126);

  const rows = standings(race);
  const x = VIEW_W / 2 - 400;
  const w = 800;
  panel(ctx, x, 152, w, 66 + rows.length * 74);
  ctx.textAlign = 'left';
  rows.forEach((racer, i) => {
    const y = 196 + i * 74;
    ctx.fillStyle = racer.isPlayer ? '#ffd94d' : '#f5f2e8';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillText(`${i + 1}. ${racer.name}`, x + 28, y);
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillStyle = '#c8cfd8';
    ctx.fillText(racer.spec.name, x + 28, y + 26);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f5f2e8';
    ctx.font = 'bold 21px system-ui, sans-serif';
    ctx.fillText(racer.finished ? formatClock(racer.finishTime) : 'DNF', x + w - 28, y);
    ctx.font = '13.5px system-ui, sans-serif';
    ctx.fillStyle = '#9fb2a8';
    const laps = racer.lapTimes.map((t) => formatClock(t)).join('  ·  ');
    ctx.fillText(laps || '—', x + w - 28, y + 26);
    ctx.textAlign = 'left';
  });

  ctx.textAlign = 'center';
  ctx.font = '15.5px system-ui, sans-serif';
  ctx.fillStyle = '#c8cfd8';
  if (savedBest) ctx.fillText(`Rekor total terbaikmu: ${formatClock(savedBest)}`, VIEW_W / 2, 566);
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillStyle = '#ffd94d';
  ctx.fillText('ENTER — balapan lagi', VIEW_W / 2, 610);
}

export function drawPaused(ctx) {
  ctx.fillStyle = 'rgba(8,10,16,0.55)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.fillStyle = '#f5f2e8';
  ctx.font = 'bold 44px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('JEDA', VIEW_W / 2, VIEW_H / 2);
  ctx.font = '17px system-ui, sans-serif';
  ctx.fillText('P — lanjut · R — ulang dari grid', VIEW_W / 2, VIEW_H / 2 + 36);
}

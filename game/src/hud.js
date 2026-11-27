// Skycrest Ridge — the HUD and the screens.
// One job: every instrument and panel the pilot reads, plus the title,
// pause, briefing and end-of-sortie screens, all drawn on the same canvas.

import { VIEW_W, VIEW_H, GAME_NAME, PLANE_NAME, MISSIONS, FUEL, toKnots, toFeet, toHeadingDeg } from './config.js';
import { objectiveLine, distanceToTarget, currentTarget } from './missions.js';

const W = VIEW_W;
const H = VIEW_H;

function panel(ctx, x, y, w, h, alpha = 0.55) {
  ctx.fillStyle = `rgba(10, 16, 34, ${alpha})`;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 215, 106, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function text(ctx, s, x, y, size, color, align = 'left', font = 'bold') {
  ctx.fillStyle = color;
  ctx.font = `${font} ${size}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y);
}

function compassStrip(ctx, headingDeg) {
  const cx = W / 2;
  const y = 30;
  panel(ctx, cx - 190, y - 18, 380, 36, 0.5);
  ctx.save();
  ctx.beginPath();
  ctx.rect(cx - 190, y - 18, 380, 36);
  ctx.clip();
  const labels = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -180; d <= 180; d += 5) {
    const deg = (headingDeg + d + 360) % 360;
    const x = cx + d * 1.05;
    if (x < cx - 185 || x > cx + 185) continue;
    const major = deg % 45 === 0;
    const mid = deg % 15 === 0;
    ctx.strokeStyle = major ? '#ffd76a' : 'rgba(255,255,255,0.5)';
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(x, y + 8);
    ctx.lineTo(x, y + (major ? -4 : mid ? 0 : 4));
    ctx.stroke();
    if (major) text(ctx, labels[deg] ?? String(deg), x, y - 10, 12, '#ffd76a', 'center');
    else if (deg % 30 === 0) text(ctx, String(deg), x, y - 9, 10, 'rgba(255,255,255,0.75)', 'center');
  }
  ctx.restore();
  // Centre caret + readout.
  ctx.fillStyle = '#ffd76a';
  ctx.beginPath();
  ctx.moveTo(cx - 7, y + 16);
  ctx.lineTo(cx + 7, y + 16);
  ctx.lineTo(cx, y + 8);
  ctx.closePath();
  ctx.fill();
  text(ctx, String(headingDeg).padStart(3, '0') + '°', cx, y + 34, 13, '#ffd76a', 'center');
}

/** The attitude indicator: a lit round gauge with a real horizon line. */
function attitudeIndicator(ctx, plane) {
  const cx = 96;
  const cy = H - 96;
  const r = 62;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-plane.roll);
  const pitchPx = plane.pitch * 110;
  // Sky half / ground half, split by the horizon (which sits at pitchPx:
  // nose up pushes the horizon down and shows more sky).
  ctx.fillStyle = '#7fa8d8';
  ctx.fillRect(-r, -r, r * 2, pitchPx + r);
  ctx.fillStyle = '#7a5a3a';
  ctx.fillRect(-r, pitchPx, r * 2, r * 2);
  ctx.strokeStyle = '#fff3cf';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-r, pitchPx);
  ctx.lineTo(r, pitchPx);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.lineWidth = 1;
  for (const off of [-30, 30]) {
    ctx.beginPath();
    ctx.moveTo(-24, pitchPx + off);
    ctx.lineTo(24, pitchPx + off);
    ctx.stroke();
  }
  ctx.restore();
  // Fixed wings marker and bezel.
  ctx.strokeStyle = '#ffd76a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffd76a';
  ctx.beginPath();
  ctx.moveTo(cx - 26, cy);
  ctx.lineTo(cx - 8, cy);
  ctx.lineTo(cx + 8, cy);
  ctx.lineTo(cx + 26, cy);
  ctx.lineTo(cx + 20, cy + 5);
  ctx.lineTo(cx - 20, cy + 5);
  ctx.closePath();
  ctx.fill();
  text(ctx, 'ATT', cx, cy + r + 14, 11, 'rgba(255,255,255,0.7)', 'center');
}

function bar(ctx, x, y, w, h, frac, color, label, valueText) {
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 4);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(0, w * Math.min(1, Math.max(0, frac))), h, 4);
  ctx.fill();
  text(ctx, label, x, y - 10, 11, 'rgba(255,255,255,0.8)');
  text(ctx, valueText, x + w, y - 10, 11, '#fff', 'right');
}

/** Target direction arrow: points at the next ring or the runway. */
function targetArrow(ctx, plane, mission) {
  const target = currentTarget(mission);
  if (!target) return;
  const dx = target.x - plane.x;
  const dz = target.z - plane.z;
  const bearing = Math.atan2(dx, dz);
  let rel = bearing - plane.heading;
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel < -Math.PI) rel += Math.PI * 2;
  const cx = W / 2;
  const cy = H * 0.60;
  const radius = 118;
  const ax = cx + Math.sin(rel) * radius;
  const ay = cy - Math.cos(rel) * radius * 0.62;
  const dist = Math.round(Math.hypot(dx, dz, target.y - plane.y));
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(rel * 0.6);
  ctx.fillStyle = '#ffd76a';
  ctx.beginPath();
  ctx.moveTo(0, -12);
  ctx.lineTo(9, 8);
  ctx.lineTo(0, 3);
  ctx.lineTo(-9, 8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  text(ctx, `${target.label}  ·  ${dist} m`, ax, ay + 26, 13, '#ffd76a', 'center');
}

/** The full in-flight HUD. */
export function drawHud(ctx, plane, mission, time) {
  const headingDeg = toHeadingDeg(plane.heading);
  compassStrip(ctx, headingDeg);

  // Left cluster: speed, altitude, vertical speed.
  panel(ctx, 18, 18, 196, 108);
  text(ctx, 'AIRSPEED', 32, 36, 11, 'rgba(255,255,255,0.7)');
  text(ctx, `${toKnots(plane.speed)}`, 32, 62, 30, '#eaf6ff');
  text(ctx, 'KT', 118, 66, 12, 'rgba(255,255,255,0.7)');
  text(ctx, 'ALTITUDE', 32, 92, 11, 'rgba(255,255,255,0.7)');
  text(ctx, `${toFeet(plane.y)}`, 32, 112, 22, '#eaf6ff');
  text(ctx, 'FT', 118, 114, 12, 'rgba(255,255,255,0.7)');
  const vs = plane.vspeed;
  text(ctx, `V/S ${vs >= 0 ? '+' : ''}${(vs * 32).toFixed(0)} FT/M`, 228, 36, 12, vs < -6 ? '#ff9a7a' : '#eaf6ff');
  text(ctx, `THR ${Math.round(plane.throttle * 100)}%`, 228, 60, 12, '#eaf6ff');
  text(ctx, `GEAR ${plane.gearDown ? 'DOWN' : 'UP'}`, 228, 84, 12, plane.gearDown ? '#7dff9a' : '#ffb04e');

  // Right cluster: fuel, damage, throttle.
  panel(ctx, W - 214, 18, 196, 108);
  bar(ctx, W - 196, 52, 160, 12, plane.fuel / 100, plane.fuel < FUEL.lowWarning ? '#ff7a5a' : '#7dff9a', 'FUEL', `${Math.round(plane.fuel)}%`);
  bar(ctx, W - 196, 86, 160, 12, 1 - plane.damage / 100, plane.damage > 60 ? '#ff7a5a' : '#ffd76a', 'HULL', `${Math.round(100 - plane.damage)}%`);
  bar(ctx, W - 196, 118, 160, 12, plane.throttle, '#8ad2ff', 'THROTTLE', `${Math.round(plane.throttle * 100)}%`);

  // Attitude indicator, bottom left.
  attitudeIndicator(ctx, plane);

  // Mission panel, bottom right.
  panel(ctx, W - 330, H - 128, 312, 110);
  text(ctx, mission.def.name.toUpperCase(), W - 314, H - 106, 13, '#ffd76a');
  text(ctx, objectiveLine(mission), W - 314, H - 82, 13, '#fff');
  text(ctx, `SCORE ${mission.score}`, W - 314, H - 58, 13, '#eaf6ff');
  const t = Math.max(0, Math.ceil(mission.timeLeft));
  text(ctx, `TIME ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, W - 34, H - 58, 13, t < 30 ? '#ff9a7a' : '#eaf6ff', 'right');
  const dist = distanceToTarget(mission, plane);
  if (mission.state === 'flying' && dist > 0) {
    text(ctx, `TARGET ${Math.round(dist)} m`, W - 34, H - 82, 13, '#ffd76a', 'right');
  }

  // Centre flight-path marker.
  ctx.strokeStyle = 'rgba(255, 240, 200, 0.9)';
  ctx.lineWidth = 2;
  const cx = W / 2;
  const cy = H * 0.60;
  ctx.beginPath();
  ctx.arc(cx, cy, 12, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 20, cy);
  ctx.lineTo(cx - 13, cy);
  ctx.moveTo(cx + 13, cy);
  ctx.lineTo(cx + 20, cy);
  ctx.moveTo(cx, cy - 20);
  ctx.lineTo(cx, cy - 13);
  ctx.stroke();

  targetArrow(ctx, plane, mission);

  // Warnings, centre-top under the compass.
  const warnings = [];
  if (plane.stalled) warnings.push(['STALL — NOSE DOWN, FULL THROTTLE', '#ff7a5a']);
  if (plane.fuel < FUEL.lowWarning && plane.fuel > 0) warnings.push(['LOW FUEL', '#ffb04e']);
  if (plane.engineOut) warnings.push(['ENGINE OUT — GLIDE TO THE RUNWAY', '#ff7a5a']);
  if (plane.damage > 60) warnings.push(['HULL CRITICAL', '#ff7a5a']);
  if (mission.def.id === 'landing' && !plane.gearDown && plane.y < 20) warnings.push(['GEAR UP — PRESS G', '#ffb04e']);
  warnings.forEach(([msg, color], i) => {
    const blink = Math.floor(time * 2.4) % 2 === 0;
    if (!blink && i === 0) return;
    text(ctx, msg, W / 2, 96 + i * 24, 16, color, 'center');
  });

  // Controls hint, bottom centre.
  text(ctx, '↑↓ pitch · ←→ bank · Shift/Ctrl throttle · Q/E rudder · G gear · M mouse steer · P pause', W / 2, H - 16, 12, 'rgba(255,255,255,0.65)', 'center');
}

function dim(ctx, alpha) {
  ctx.fillStyle = `rgba(8, 12, 28, ${alpha})`;
  ctx.fillRect(0, 0, W, H);
}

/** Title screen: name, plane, missions, controls. Click a mission or press 1/2/3. */
export function drawTitle(ctx, time) {
  dim(ctx, 0.45);
  text(ctx, GAME_NAME, W / 2, 108, 64, '#ffd76a', 'center');
  text(ctx, 'A golden-hour valley sortie in the Kestrel K-7', W / 2, 158, 20, '#fff3cf', 'center');
  text(ctx, 'Fly the rings. Land the runway. Reach the beacon. Mind your fuel.', W / 2, 186, 15, 'rgba(255,255,255,0.8)', 'center');
  MISSIONS.forEach((m, i) => {
    const y = 252 + i * 92;
    panel(ctx, W / 2 - 330, y, 660, 76, 0.6);
    text(ctx, `${i + 1} — ${m.name}`, W / 2 - 310, y + 22, 22, '#ffd76a');
    text(ctx, m.blurb, W / 2 - 310, y + 52, 14, '#eaf6ff');
    text(ctx, `${m.timeLimit}s`, W / 2 + 296, y + 22, 15, 'rgba(255,255,255,0.75)', 'right');
  });
  text(ctx, 'Click a mission or press 1, 2 or 3 — then fly with the arrow keys.', W / 2, 556, 16, '#fff', 'center');
  text(ctx, 'Shift / Ctrl: throttle · G: landing gear · M: mouse steering · P: pause', W / 2, 584, 14, 'rgba(255,255,255,0.75)', 'center');
  const pulse = 0.6 + 0.4 * Math.sin(time * 3);
  text(ctx, '— an original game, built for make.fun —', W / 2, 632, 13, `rgba(255, 215, 106, ${pulse})`, 'center');
}

/** Pause overlay. */
export function drawPause(ctx) {
  dim(ctx, 0.55);
  text(ctx, 'PAUSED', W / 2, H / 2 - 30, 44, '#ffd76a', 'center');
  text(ctx, 'P or Esc to resume · R to restart the sortie · T for the title screen', W / 2, H / 2 + 22, 16, '#fff', 'center');
}

/** End-of-sortie screen: win or loss, score, what happened, what to do next. */
export function drawEnd(ctx, mission, plane) {
  dim(ctx, 0.6);
  const won = mission.state === 'complete';
  text(ctx, won ? mission.message : mission.message || 'Sortie over', W / 2, 190, 44, won ? '#7dff9a' : '#ff9a7a', 'center');
  text(ctx, mission.detail || '', W / 2, 244, 17, '#fff', 'center');
  panel(ctx, W / 2 - 210, 286, 420, 132, 0.6);
  text(ctx, mission.def.name, W / 2, 314, 18, '#ffd76a', 'center');
  text(ctx, `SCORE  ${mission.score}`, W / 2, 352, 26, '#fff', 'center');
  text(ctx, `Rings ${mission.ringsPassed} · Time ${Math.round(mission.elapsed)}s · Hull ${Math.round(100 - plane.damage)}%`, W / 2, 390, 14, 'rgba(255,255,255,0.85)', 'center');
  text(ctx, 'R restart sortie · T title screen · 1/2/3 another mission', W / 2, 470, 16, '#fff', 'center');
}

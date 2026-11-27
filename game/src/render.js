// Skycrest Ridge — everything the eye sees.
// One job: draw the sky, the voxel terrain, the rings, the runway approach
// lights and the Kestrel itself, chase-view, in one golden-hour style.

import { VIEW_W, VIEW_H, FOV_V_DEG, CHASE_DISTANCE, CHASE_HEIGHT, WORLD_SIZE, RUNWAY } from './config.js';
import { heightAt, terrainColor } from './terrain.js';

const W = VIEW_W;
const H = VIEW_H;
const FOCAL = (H / 2) / Math.tan((FOV_V_DEG * Math.PI) / 360);
const COLS = 320; // ray columns; each covers W / COLS screen pixels
const COL_W = W / COLS;
const HALF_FOV_H = Math.atan(Math.tan((FOV_V_DEG * Math.PI) / 360) * (W / H));

// Reused buffers so the terrain pass allocates nothing per frame.
const terrainCanvas = new OffscreenCanvas(W, H);
const terrainImage = terrainCanvas.getContext('2d');
const terrainData = terrainImage.createImageData(W, H);
const columnTop = new Float32Array(COLS);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Camera basis from heading (rad, 0 = north) and pitch. */
export function cameraBasis(heading, pitch) {
  const ch = Math.cos(heading);
  const sh = Math.sin(heading);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  return {
    forward: { x: sh * cp, y: sp, z: ch * cp },
    right: { x: ch, y: 0, z: -sh },
    up: { x: -sh * sp, y: cp, z: -ch * sp },
  };
}

/** Project a world point to screen space. Returns null when behind the camera. */
export function projectPoint(p, camPos, basis) {
  const dx = p.x - camPos.x;
  const dy = p.y - camPos.y;
  const dz = p.z - camPos.z;
  const cz = dx * basis.forward.x + dy * basis.forward.y + dz * basis.forward.z;
  if (cz < 0.6) return null;
  const cx = dx * basis.right.x + dy * basis.right.y + dz * basis.right.z;
  const cy = dx * basis.up.x + dy * basis.up.y + dz * basis.up.z;
  return {
    x: W / 2 + (cx / cz) * FOCAL,
    y: H / 2 - (cy / cz) * FOCAL,
    depth: cz,
  };
}

/** Chase camera: behind and above the plane, looking along its nose. */
export function chaseCamera(plane) {
  const fx = Math.sin(plane.heading);
  const fz = Math.cos(plane.heading);
  const camPos = {
    x: plane.x - fx * CHASE_DISTANCE,
    y: plane.y + CHASE_HEIGHT - Math.sin(plane.pitch) * 3,
    z: plane.z - fz * CHASE_DISTANCE,
  };
  const basis = cameraBasis(plane.heading, plane.pitch * 0.55);
  return { camPos, basis };
}

function drawSky(ctx, pitch, time) {
  const horizonY = H / 2 - pitch * FOCAL * 0.9;
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#1c2a52');
  sky.addColorStop(0.35, '#5a5f8f');
  sky.addColorStop(0.55, '#c97e5a');
  sky.addColorStop(0.62, '#f2a65e');
  sky.addColorStop(0.7, '#f7c489');
  sky.addColorStop(1, '#8a6a72');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  // Low golden sun, left of the nose.
  const sunX = W * 0.24;
  const sunY = horizonY - 46;
  const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 190);
  glow.addColorStop(0, 'rgba(255, 236, 180, 0.95)');
  glow.addColorStop(0.18, 'rgba(255, 196, 110, 0.75)');
  glow.addColorStop(1, 'rgba(255, 170, 90, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - 200, sunY - 200, 400, 400);
  ctx.fillStyle = '#fff3cf';
  ctx.beginPath();
  ctx.arc(sunX, sunY, 26, 0, Math.PI * 2);
  ctx.fill();
  // Slow clouds: soft warm puffs drifting across the sky band.
  ctx.fillStyle = 'rgba(255, 214, 178, 0.30)';
  for (let i = 0; i < 7; i++) {
    const cx = ((i * 197 + time * 6) % (W + 320)) - 160;
    const cy = 66 + (i % 3) * 44 + Math.sin(i * 2.4) * 10;
    const cw = 90 + (i % 3) * 45;
    const ch = 10 + (i % 2) * 5;
    ctx.beginPath();
    ctx.ellipse(cx, cy, cw, ch, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx - cw * 0.3, cy - ch * 0.9, cw * 0.55, ch * 0.9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx + cw * 0.35, cy - ch * 0.6, cw * 0.45, ch * 0.75, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // A few high stars fading in above the dusk.
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  for (let i = 0; i < 24; i++) {
    const sx = (i * 173.3) % W;
    const sy = (i * 97.7) % 120;
    ctx.fillRect(sx, sy, 1.6, 1.6);
  }
}

/**
 * Voxel terrain: one ray per column, stepping out from the camera, drawing
 * each newly visible strip of ground into an ImageData buffer. Haze warms
 * with distance so the valley reads as one golden-hour scene.
 */
function drawTerrain(camPos, pitch, heading) {
  const data = terrainData.data;
  data.fill(0); // transparent: the sky shows through
  const horizonY = H / 2 - pitch * FOCAL * 0.9;
  const camY = camPos.y;
  const focalOver = FOCAL;
  // The lowest screen line drawn so far per column starts at the bottom of
  // the screen: near ground fills from the bottom up, farther ground only
  // where it pokes above what is already drawn.
  for (let c = 0; c < COLS; c++) columnTop[c] = H;

  for (let c = 0; c < COLS; c++) {
    const screenX = (c + 0.5) * COL_W;
    const angle = ((screenX - W / 2) / W) * 2 * HALF_FOV_H;
    const rayHeading = heading + angle;
    const dx = Math.sin(rayHeading);
    const dz = Math.cos(rayHeading);
    let d = 2.2;
    while (d < 340) {
      const wx = camPos.x + dx * d;
      const wz = camPos.z + dz * d;
      if (wx < 0 || wx >= WORLD_SIZE || wz < 0 || wz >= WORLD_SIZE) break;
      const h = heightAt(wx, wz);
      const sy = horizonY - ((h - camY) / d) * focalOver;
      const top = columnTop[c];
      if (sy < top) {
        const [r, g, b] = terrainColor(wx, wz, h);
        // Distance haze toward the warm horizon colour.
        const haze = clamp((d - 60) / 260, 0, 0.72);
        const hr = 214, hg = 158, hb = 128;
        const cr = Math.round(r + (hr - r) * haze);
        const cg = Math.round(g + (hg - g) * haze);
        const cb = Math.round(b + (hb - b) * haze);
        const y0 = Math.max(0, Math.floor(sy));
        const y1 = Math.min(H, Math.ceil(top));
        const x0 = Math.floor(c * COL_W);
        const x1 = Math.min(W, Math.ceil((c + 1) * COL_W));
        for (let y = y0; y < y1; y++) {
          let idx = (y * W + x0) * 4;
          for (let x = x0; x < x1; x++) {
            data[idx] = cr;
            data[idx + 1] = cg;
            data[idx + 2] = cb;
            data[idx + 3] = 255;
            idx += 4;
          }
        }
        columnTop[c] = sy;
      }
      // Step grows with distance: near ground is detailed, far ground cheap.
      d += 0.55 + d * 0.028;
      if (columnTop[c] <= 0) break;
    }
  }
  terrainImage.putImageData(terrainData, 0, 0);
}

/** Draw one target ring as a glowing hoop facing the camera. */
function drawRing(ctx, ring, camPos, basis, time, isNext) {
  const centre = projectPoint(ring, camPos, basis);
  if (!centre) return;
  // Rim points: a circle in the plane perpendicular to the approach (Z axis).
  const pts = [];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const p = projectPoint({ x: ring.x + Math.cos(a) * ring.r, y: ring.y + Math.sin(a) * ring.r, z: ring.z }, camPos, basis);
    if (p) pts.push(p);
  }
  if (pts.length < 6) return;
  const pulse = 0.75 + 0.25 * Math.sin(time * 4);
  ctx.save();
  ctx.lineJoin = 'round';
  // Outer glow.
  ctx.strokeStyle = isNext ? `rgba(255, 196, 80, ${0.55 * pulse})` : 'rgba(120, 220, 255, 0.35)';
  ctx.lineWidth = isNext ? 10 : 6;
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.stroke();
  // Core hoop.
  ctx.strokeStyle = isNext ? '#ffd76a' : '#9fe8ff';
  ctx.lineWidth = isNext ? 4 : 3;
  ctx.stroke();
  // Centre marker for the next ring.
  if (isNext) {
    ctx.fillStyle = '#fff3cf';
    ctx.beginPath();
    ctx.arc(centre.x, centre.y, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Runway approach lights: two rows of dots guiding onto the strip. */
function drawApproachLights(ctx, camPos, basis, time) {
  const on = Math.floor(time * 2.4) % 2 === 0;
  ctx.fillStyle = on ? '#ffe9a8' : '#c9a24a';
  for (let i = 0; i < 5; i++) {
    for (const side of [-1, 1]) {
      const p = projectPoint(
        { x: RUNWAY.cx + side * (RUNWAY.width / 2 + 2.5), y: RUNWAY.elevation + 0.4, z: RUNWAY.cz - RUNWAY.length / 2 - 6 - i * 6 },
        camPos,
        basis,
      );
      if (p && p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

/** The Kestrel K-7, drawn as a built little jet banking with the roll. */
function drawPlane(ctx, plane, time) {
  const cx = W / 2;
  const cy = H * 0.60 + plane.pitch * 90;
  const s = 1.0;
  ctx.save();
  ctx.translate(cx, cy);
  // Chase view: the nose points up-screen, wings spread left-right; the
  // whole sprite rolls with the bank (right bank tilts the nose right).
  ctx.rotate(-Math.PI / 2 + plane.roll * 0.9);
  ctx.scale(s, s);
  // Engine glow.
  const flicker = 0.7 + 0.3 * Math.sin(time * 31);
  const glow = ctx.createRadialGradient(-58, 0, 2, -58, 0, 46);
  glow.addColorStop(0, `rgba(140, 210, 255, ${0.85 * flicker})`);
  glow.addColorStop(1, 'rgba(140, 210, 255, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(-58, 0, 46, 0, Math.PI * 2);
  ctx.fill();
  // Main wings (swept, shaded).
  ctx.fillStyle = '#5d6b84';
  ctx.beginPath();
  ctx.moveTo(28, -6);
  ctx.lineTo(-30, -64);
  ctx.lineTo(-44, -58);
  ctx.lineTo(-6, -2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#4a576e';
  ctx.beginPath();
  ctx.moveTo(28, 6);
  ctx.lineTo(-30, 64);
  ctx.lineTo(-44, 58);
  ctx.lineTo(-6, 2);
  ctx.closePath();
  ctx.fill();
  // Tail fins.
  ctx.fillStyle = '#6b7a94';
  ctx.beginPath();
  ctx.moveTo(-52, -4);
  ctx.lineTo(-78, -26);
  ctx.lineTo(-84, -20);
  ctx.lineTo(-60, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#55637a';
  ctx.beginPath();
  ctx.moveTo(-52, 4);
  ctx.lineTo(-78, 26);
  ctx.lineTo(-84, 20);
  ctx.lineTo(-60, 0);
  ctx.closePath();
  ctx.fill();
  // Fuselage: a long tapered body with a warm sunset stripe.
  const body = ctx.createLinearGradient(0, -10, 0, 10);
  body.addColorStop(0, '#dfe6ef');
  body.addColorStop(0.5, '#b9c4d4');
  body.addColorStop(1, '#7d8aa0');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(86, 0);
  ctx.quadraticCurveTo(40, -11, -30, -9);
  ctx.quadraticCurveTo(-72, -7, -82, -2);
  ctx.lineTo(-82, 2);
  ctx.quadraticCurveTo(-72, 7, -30, 9);
  ctx.quadraticCurveTo(40, 11, 86, 0);
  ctx.closePath();
  ctx.fill();
  // Sunset cheatline.
  ctx.strokeStyle = '#e8823c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(70, -3);
  ctx.quadraticCurveTo(10, -6, -60, -4);
  ctx.stroke();
  // Canopy, lit amber by the low sun.
  const canopy = ctx.createLinearGradient(30, -12, 62, -2);
  canopy.addColorStop(0, '#ffd98a');
  canopy.addColorStop(1, '#e8823c');
  ctx.fillStyle = canopy;
  ctx.beginPath();
  ctx.moveTo(64, -4);
  ctx.quadraticCurveTo(52, -13, 34, -10);
  ctx.quadraticCurveTo(30, -4, 40, -2);
  ctx.quadraticCurveTo(54, 0, 64, -4);
  ctx.closePath();
  ctx.fill();
  // Nose tip and wingtip lights.
  ctx.fillStyle = '#ff5a4e';
  ctx.beginPath();
  ctx.arc(-44, -61, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#7dff9a';
  ctx.beginPath();
  ctx.arc(-44, 61, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Render one frame of the flying view.
 * `shot` may pin the camera for screenshots (see main.js).
 */
export function renderWorld(ctx, plane, mission, time, shot = null) {
  const cam = chaseCamera(plane);
  drawSky(ctx, plane.pitch * 0.55, time);
  drawTerrain(cam.camPos, plane.pitch * 0.55, plane.heading);
  ctx.drawImage(terrainCanvas, 0, 0);
  drawApproachLights(ctx, cam.camPos, cam.basis, time);
  // Rings: next one bright, later ones dim, passed ones gone.
  if (mission && mission.def.rings) {
    mission.def.rings.forEach((ring, i) => {
      if (i < mission.nextRing) return;
      drawRing(ctx, ring, cam.camPos, cam.basis, time, i === mission.nextRing);
    });
  }
  // A marker over the runway when landing is the goal.
  if (mission && mission.def.id === 'landing') {
    const p = projectPoint({ x: RUNWAY.cx, y: RUNWAY.elevation + 6, z: RUNWAY.cz }, cam.camPos, cam.basis);
    if (p) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 215, 106, 0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 26 + 6 * Math.sin(time * 3), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
  drawPlane(ctx, plane, time);
  void shot;
}

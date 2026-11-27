// Skycrest Ridge — the game loop and the state machine.
// One job: own the screens (title / flying / paused / end), step the flight
// model and the mission, hand each frame to the renderer and the HUD, and
// offer scripted ?shot= setups so screenshots are reproducible renders.

import { VIEW_W, VIEW_H, MISSIONS, RUNWAY } from './config.js';
import { heightAt } from './terrain.js';
import { createInput } from './input.js';
import { createPlane, stepFlight } from './flight.js';
import { createMission, stepMission } from './missions.js';
import { renderWorld } from './render.js';
import { drawHud, drawTitle, drawPause, drawEnd } from './hud.js';
import { createAudio } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const input = createInput(canvas);
const audio = createAudio();

const params = new URLSearchParams(location.search);
const shot = params.get('shot'); // cover | play | land | title | null

let state = 'title'; // title | flying | paused | end
let plane = createPlane();
let mission = createMission(MISSIONS[0]);
let titlePlane = createPlane();
let lastTime = performance.now();
let time = 0;
let endReason = '';
let warnedLowFuel = false;
let warnedStall = false;

/** A slow cinematic orbit for the title screen backdrop. */
function updateTitleCamera(dt) {
  const a = time * 0.045;
  titlePlane.x = 256 + Math.sin(a) * 150;
  titlePlane.z = 256 + Math.cos(a) * 150;
  titlePlane.y = 44 + Math.sin(time * 0.11) * 6;
  titlePlane.heading = a + Math.PI / 2 + Math.PI;
  titlePlane.pitch = -0.04;
  titlePlane.roll = 0.12;
  titlePlane.speed = 42;
  titlePlane.throttle = 0.6;
  titlePlane.fuel = 80;
  titlePlane.damage = 0;
  void dt;
}

function startMission(index) {
  mission = createMission(MISSIONS[index]);
  plane = createPlane();
  if (MISSIONS[index].id === 'landing') {
    // Start on final approach, gear down, slow, clear of the ground —
    // far enough out for a real glide, not a dive.
    plane.x = RUNWAY.cx;
    plane.z = RUNWAY.cz + 190;
    plane.y = Math.max(RUNWAY.elevation + 10, heightAt(plane.x, plane.z) + 18);
    plane.heading = Math.PI; // toward the runway, north is -Z
    plane.speed = 32;
    plane.throttle = 0.35;
    plane.gearDown = true;
  }
  if (MISSIONS[index].id === 'beacon') {
    plane.y = 30;
    plane.throttle = 0.8;
  }
  state = 'flying';
  warnedLowFuel = false;
  warnedStall = false;
  audio.unlock();
  audio.click();
}

function toTitle() {
  state = 'title';
  plane = createPlane();
  mission = createMission(MISSIONS[0]);
}

function handleTitleKeys() {
  if (input.wasPressed('1')) startMission(0);
  else if (input.wasPressed('2')) startMission(1);
  else if (input.wasPressed('3')) startMission(2);
  if (input.mouse.down) {
    const mx = input.mouse.x * VIEW_W;
    const my = input.mouse.y * VIEW_H;
    MISSIONS.forEach((m, i) => {
      const y = 252 + i * 92;
      if (mx >= VIEW_W / 2 - 330 && mx <= VIEW_W / 2 + 330 && my >= y && my <= y + 76) startMission(i);
    });
    input.mouse.down = false;
  }
}

function handleFlyingKeys() {
  if (input.wasPressed('p') || input.wasPressed('Escape')) {
    state = 'paused';
    return;
  }
  if (input.wasPressed('m')) {
    const on = input.toggleMouseSteer();
    endReason = on ? 'Mouse steering on' : 'Mouse steering off';
  }
  if (input.wasPressed('r')) startMission(MISSIONS.indexOf(mission.def));
  if (input.wasPressed('t')) toTitle();
}

function handlePausedKeys() {
  if (input.wasPressed('p') || input.wasPressed('Escape')) state = 'flying';
  else if (input.wasPressed('r')) startMission(MISSIONS.indexOf(mission.def));
  else if (input.wasPressed('t')) toTitle();
}

function handleEndKeys() {
  if (input.wasPressed('r')) startMission(MISSIONS.indexOf(mission.def));
  else if (input.wasPressed('t')) toTitle();
  else if (input.wasPressed('1')) startMission(0);
  else if (input.wasPressed('2')) startMission(1);
  else if (input.wasPressed('3')) startMission(2);
}

function step(dt) {
  if (state === 'title') {
    updateTitleCamera(dt);
    handleTitleKeys();
    return;
  }
  if (state === 'paused') {
    handlePausedKeys();
    return;
  }
  if (state === 'end') {
    handleEndKeys();
    return;
  }
  // Flying.
  handleFlyingKeys();
  if (state !== 'flying') return;
  const prevRings = mission.ringsPassed;
  const prevFuel = plane.fuel;
  const events = stepFlight(plane, input, dt);
  stepMission(mission, plane, events, dt);
  if (mission.ringsPassed > prevRings) audio.ring();
  if (events.includes('crashed')) audio.crash();
  if (events.some((e) => e.startsWith('landed:'))) audio.land();
  if (events.includes('stall') && !warnedStall) {
    audio.warning();
    warnedStall = true;
  }
  if (plane.fuel < 25 && prevFuel >= 25 && !warnedLowFuel) {
    audio.warning();
    warnedLowFuel = true;
  }
  audio.update(plane);
  if (mission.state !== 'flying') {
    state = 'end';
    endReason = mission.message;
  }
}

const titleMission = createMission(MISSIONS[0]);

function render() {
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);
  if (state === 'title') {
    renderWorld(ctx, titlePlane, titleMission, time);
    drawTitle(ctx, time);
    return;
  }
  renderWorld(ctx, plane, mission, time);
  drawHud(ctx, plane, mission, time);
  if (state === 'paused') drawPause(ctx);
  if (state === 'end') drawEnd(ctx, mission, plane);
  void endReason;
}

function frame(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  time += dt;
  // In shot mode the scripted pose is the picture: time still animates the
  // sky and the rings, but the plane never flies away from its mark.
  if (!shot) step(dt);
  render();
  input.endFrame();
  requestAnimationFrame(frame);
}

/** Scripted setups for screenshots: real renders of the real game. */
function applyShot() {
  if (!shot) return;
  if (shot === 'title') {
    state = 'title';
    return;
  }
  if (shot === 'cover') {
    startMission(0);
    // Left of the ring line, so the first hoop shows clear of the jet.
    plane.x = 240;
    plane.y = 17;
    plane.z = 300;
    plane.heading = Math.PI - 0.06;
    plane.pitch = -0.02;
    plane.roll = 0.12;
    plane.speed = 44;
    plane.throttle = 0.72;
    plane.vspeed = -0.8;
    return;
  }
  if (shot === 'play') {
    startMission(0);
    mission.ringsPassed = 3;
    mission.nextRing = 3;
    mission.score = 1500;
    mission.timeLeft = 178;
    plane.x = 212;
    plane.y = 26;
    plane.z = 152;
    plane.heading = -2.7;
    plane.pitch = 0.02;
    plane.roll = -0.5;
    plane.speed = 46;
    plane.throttle = 0.78;
    plane.vspeed = 0.9;
    plane.fuel = 71;
    return;
  }
  if (shot === 'land') {
    startMission(1);
    // Low on final over the cleared approach corridor, runway ahead.
    plane.x = 256;
    plane.y = 14;
    plane.z = 400;
    plane.heading = Math.PI;
    plane.pitch = -0.06;
    plane.roll = 0.02;
    plane.speed = 30;
    plane.throttle = 0.34;
    plane.vspeed = -1.7;
    plane.gearDown = true;
    plane.fuel = 58;
    return;
  }
}

window.addEventListener('pointerdown', () => audio.unlock(), { once: true });
window.addEventListener('keydown', () => audio.unlock(), { once: true });

// Read-only handle for automated play-testing (screenshots, smoke tests).
window.__skycrest = {
  get state() {
    return state;
  },
  get plane() {
    return { x: plane.x, y: plane.y, z: plane.z, heading: plane.heading, pitch: plane.pitch, roll: plane.roll, speed: plane.speed, throttle: plane.throttle, fuel: plane.fuel, damage: plane.damage, crashed: plane.crashed, landed: plane.landed };
  },
  get mission() {
    return { id: mission.def.id, name: mission.def.name, state: mission.state, ringsPassed: mission.ringsPassed, score: mission.score, timeLeft: mission.timeLeft };
  },
};

applyShot();
requestAnimationFrame(frame);

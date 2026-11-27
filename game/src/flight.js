// Skycrest Ridge — the flight model.
// One job: move the Kestrel through the air. Throttle, pitch, roll and yaw in;
// position, speed, fuel, damage and events (stall, scrape, touchdown, crash) out.

import { FLIGHT, FUEL, DAMAGE, RUNWAY, WATER_LEVEL } from './config.js';
import { heightAt, onRunway } from './terrain.js';

export function createPlane() {
  // Start south of the airfield, already airborne, clear of the ground.
  const x = RUNWAY.cx;
  const z = RUNWAY.cz + 90;
  return {
    x,
    y: heightAt(x, z) + 20,
    z,
    heading: Math.PI, // north is -Z: fly from the south toward the runway and the rings
    pitch: 0.02,
    roll: 0,
    speed: FLIGHT.cruiseSpeed,
    throttle: 0.62,
    fuel: FUEL.capacity,
    damage: 0,
    gearDown: true,
    vspeed: 0,
    stalled: false,
    engineOut: false,
    crashed: false,
    landed: false,
    crashReason: '',
    scrapeTimer: 0,
  };
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Advance the plane one frame. `input` is the control state, `dt` seconds.
 * Returns a list of event strings for this frame (may be empty).
 */
export function stepFlight(plane, input, dt) {
  const events = [];
  if (plane.crashed || plane.landed) return events;

  // --- throttle -----------------------------------------------------------
  const tDelta = input.throttleDelta();
  if (tDelta !== 0 && !plane.engineOut) {
    plane.throttle = clamp(plane.throttle + tDelta * 0.55 * dt, 0, 1);
  }
  if (input.wasPressed('0')) plane.throttle = 0;
  if (input.wasPressed('9')) plane.throttle = 1;
  if (input.wasPressed('g')) plane.gearDown = !plane.gearDown;

  // --- fuel ---------------------------------------------------------------
  const burn = (FUEL.burnIdle + (FUEL.burnPerSecond - FUEL.burnIdle) * plane.throttle) * dt;
  plane.fuel = Math.max(0, plane.fuel - burn);
  if (plane.fuel <= 0 && !plane.engineOut) {
    plane.engineOut = true;
    plane.throttle = 0;
    events.push('fuel-empty');
  }

  // --- speed --------------------------------------------------------------
  const targetSpeed = plane.engineOut ? 0 : FLIGHT.maxSpeed * (0.25 + 0.75 * plane.throttle);
  const accel = plane.engineOut ? -FLIGHT.drag * 2.2 * plane.speed : FLIGHT.accel * (plane.throttle - 0.35);
  plane.speed += accel * dt;
  plane.speed -= plane.speed * FLIGHT.drag * dt * (0.4 + 0.6 * plane.throttle);
  // The throttle sets the speed: the plane eases toward its target speed
  // either way, so cutting power actually slows the plane down.
  plane.speed += (targetSpeed - plane.speed) * 0.35 * dt;
  plane.speed = clamp(plane.speed, 0, FLIGHT.maxSpeed * 1.12);

  // --- attitude -----------------------------------------------------------
  const controlAuthority = clamp(plane.speed / FLIGHT.stallSpeed, 0.25, 1);
  const pitchIn = input.pitchAxis();
  const rollIn = input.rollAxis();
  plane.pitch = clamp(plane.pitch + pitchIn * FLIGHT.pitchRate * controlAuthority * dt, -FLIGHT.maxPitch, FLIGHT.maxPitch);
  plane.roll = clamp(plane.roll + rollIn * FLIGHT.rollRate * controlAuthority * dt, -FLIGHT.maxRoll, FLIGHT.maxRoll);
  // Stick released: wings level themselves gently, pitch eases toward level.
  if (rollIn === 0) plane.roll *= Math.max(0, 1 - 0.9 * dt);
  if (pitchIn === 0) plane.pitch *= Math.max(0, 1 - 0.25 * dt);
  // Banked turn: heading follows the bank (right bank turns right);
  // rudder adds a flat yaw.
  plane.heading += (plane.roll * FLIGHT.turnRate + input.yawAxis() * 0.22) * dt;

  // --- vertical motion ------------------------------------------------------
  const stalled = plane.speed < FLIGHT.stallSpeed;
  if (stalled && !plane.stalled) events.push('stall');
  plane.stalled = stalled;
  let vspeed = Math.sin(plane.pitch) * plane.speed * FLIGHT.climbEfficiency;
  if (stalled) {
    vspeed -= FLIGHT.gravitySink * (1 - plane.speed / FLIGHT.stallSpeed);
    plane.pitch -= 0.35 * dt; // the nose drops
  }
  // Dragging the belly through trees costs speed — but not over the runway,
  // where a low final approach is the whole point of landing.
  const ground = heightAt(plane.x, plane.z);
  const clearance = plane.y - ground;
  if (clearance < 3 && plane.speed > 8 && !onRunway(plane.x, plane.z, 6)) {
    plane.speed -= 6 * dt;
    plane.damage = Math.min(DAMAGE.max, plane.damage + DAMAGE.scrapePerSecond * dt * 0.5);
    plane.scrapeTimer += dt;
    if (plane.scrapeTimer > 0.6) {
      events.push('scrape');
      plane.scrapeTimer = 0;
    }
  }
  plane.vspeed = vspeed;
  plane.y += vspeed * dt;

  // --- horizontal motion ----------------------------------------------------
  const fx = Math.sin(plane.heading);
  const fz = Math.cos(plane.heading);
  plane.x += fx * Math.cos(plane.pitch) * plane.speed * dt;
  plane.z += fz * Math.cos(plane.pitch) * plane.speed * dt;
  // Soft world edge: the valley walls push the plane back.
  if (plane.x < 12 || plane.x > 500 || plane.z < 12 || plane.z > 500) {
    plane.heading += Math.PI * dt * 0.8;
    events.push('edge');
  }

  // --- ground contact -------------------------------------------------------
  const newGround = heightAt(plane.x, plane.z);
  if (plane.y <= newGround + 0.4) {
    plane.y = newGround + 0.4;
    const impactV = -vspeed;
    const overRunway = onRunway(plane.x, plane.z, 1.5);
    if (overRunway && impactV < DAMAGE.crashVSpeed && plane.speed < 42) {
      // Touchdown on the strip: a steep-ish arrival is a rough landing,
      // not a crash — only a hard vertical slam breaks the plane.
      plane.landed = true;
      const centered = Math.abs(plane.x - RUNWAY.cx) < 3;
      const quality =
        impactV < 2.5 && centered && Math.abs(plane.pitch) < 0.15
          ? 'perfect'
          : impactV < 5.5
            ? 'good'
            : 'rough';
      events.push(`landed:${quality}`);
      if (quality === 'rough') plane.damage = Math.min(DAMAGE.max, plane.damage + DAMAGE.hardLanding * 0.5);
      if (!plane.gearDown) {
        plane.damage = Math.min(DAMAGE.max, plane.damage + DAMAGE.bellyLanding);
        events.push('belly');
      }
    } else if (overRunway) {
      plane.crashed = true;
      plane.crashReason = 'You slammed into the runway.';
      events.push('crashed');
    } else if (plane.y <= WATER_LEVEL + 0.4 && newGround < WATER_LEVEL) {
      plane.crashed = true;
      plane.crashReason = 'You ditched in the river.';
      events.push('crashed');
    } else {
      plane.crashed = true;
      plane.crashReason = plane.speed > 30 ? 'You flew into the mountainside.' : 'You stalled into the ground.';
      events.push('crashed');
    }
    if (plane.crashed) plane.speed = 0;
  }

  // --- damage ---------------------------------------------------------------
  if (plane.damage >= DAMAGE.max && !plane.crashed) {
    plane.crashed = true;
    plane.crashReason = 'The Kestrel broke apart in the air.';
    events.push('crashed');
  }
  return events;
}

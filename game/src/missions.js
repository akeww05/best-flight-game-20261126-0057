// Skycrest Ridge — missions and scoring.
// One job: hold the active sortie's goal, rings, timer and score, and decide
// when a mission is won, lost or still flying.

import { MISSIONS, SCORE, RUNWAY } from './config.js';

export function createMission(missionDef) {
  return {
    def: missionDef,
    ringsPassed: 0,
    nextRing: 0,
    timeLeft: missionDef.timeLimit,
    score: 0,
    state: 'flying', // flying | complete | failed
    message: '',
    detail: '',
    elapsed: 0,
  };
}

function distance3(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** The current objective: next ring, the runway, or the beacon gate. */
export function currentTarget(mission) {
  if (mission.def.id === 'landing') {
    return { x: RUNWAY.cx, y: RUNWAY.elevation + 2, z: RUNWAY.cz, r: RUNWAY.width, label: 'Ridgefield runway', kind: 'runway' };
  }
  const ring = mission.def.rings[mission.nextRing];
  if (!ring) return null;
  return { ...ring, label: mission.def.id === 'beacon' && mission.nextRing === 0 ? 'Peak beacon' : `Ring ${mission.nextRing + 1} of ${mission.def.rings.length}`, kind: 'ring' };
}

/**
 * Advance the mission one frame. `plane` is the flight state, `events` the
 * flight events of this frame. Returns nothing; mission.state changes on win/loss.
 */
export function stepMission(mission, plane, events, dt) {
  if (mission.state !== 'flying') return;
  mission.elapsed += dt;
  mission.timeLeft -= dt;
  if (mission.timeLeft <= 0) {
    mission.state = 'failed';
    mission.message = 'Out of time';
    mission.detail = 'The sortie window closed before the goal was met.';
    return;
  }

  // Rings: fly through the hoop (within its radius, close to its plane).
  const target = currentTarget(mission);
  if (target && target.kind === 'ring') {
    const d = distance3(plane, target);
    if (d < target.r) {
      mission.ringsPassed++;
      mission.nextRing++;
      if (mission.def.id === 'beacon' && mission.nextRing === 1) {
        mission.score += SCORE.beacon;
        mission.message = 'Beacon reached!';
      } else {
        mission.score += SCORE.ring;
      }
      mission.lastRingAt = mission.elapsed;
      if (mission.nextRing >= mission.def.rings.length) {
        mission.state = 'complete';
        const bonus = Math.round(mission.timeLeft) * SCORE.ringTimeBonusPerSecond;
        mission.score += bonus;
        mission.message = mission.def.id === 'beacon' ? 'Beacon run complete!' : 'Ring Run complete!';
        mission.detail = `All rings threaded with ${Math.round(mission.timeLeft)}s to spare (+${bonus} time bonus).`;
        return;
      }
    }
  }

  // Landing mission: the flight model reports the touchdown.
  if (mission.def.id === 'landing') {
    for (const e of events) {
      if (e.startsWith('landed:')) {
        const quality = e.split(':')[1];
        mission.state = 'complete';
        mission.score += quality === 'perfect' ? SCORE.landingPerfect : quality === 'good' ? SCORE.landingGood : SCORE.landingRough;
        mission.message = quality === 'perfect' ? 'Butter-smooth landing!' : quality === 'good' ? 'Wheels down, nicely done.' : 'Down — but the Kestrel felt that one.';
        mission.detail = `Touchdown at ${Math.round(plane.speed * 3.4)} kt, vertical speed ${Math.abs(plane.vspeed).toFixed(1)} u/s.`;
        return;
      }
    }
  }

  // Crash ends any mission.
  if (plane.crashed) {
    mission.state = 'failed';
    mission.message = 'Crashed';
    mission.detail = plane.crashReason;
  }
}

/** A short objective line for the HUD. */
export function objectiveLine(mission) {
  if (mission.state !== 'flying') return mission.message;
  if (mission.def.id === 'rings') return `Thread ring ${mission.nextRing + 1} of ${mission.def.rings.length}`;
  if (mission.def.id === 'landing') return 'Land on the runway';
  if (mission.def.id === 'beacon') {
    return mission.nextRing === 0 ? 'Reach the peak beacon ring' : 'Return through the finish gate';
  }
  return '';
}

/** Distance from the plane to the current target, in world units. */
export function distanceToTarget(mission, plane) {
  const target = currentTarget(mission);
  if (!target) return 0;
  return distance3(plane, target);
}

export { MISSIONS };

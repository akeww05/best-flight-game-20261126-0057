// Skycrest Ridge — shared tuning and mission data.
// One job: every number the rest of the game agrees on lives here.

export const GAME_NAME = 'Skycrest Ridge';
export const PLANE_NAME = 'Kestrel K-7';

// Canvas size the game is laid out for (the page scales it to the window).
export const VIEW_W = 1280;
export const VIEW_H = 720;

// World: a square valley, 1 unit ~ 10 m. Heightmap is WORLD_SIZE x WORLD_SIZE.
export const WORLD_SIZE = 512;
export const WORLD_SEED = 20261126;
export const MAX_TERRAIN_HEIGHT = 64;
export const WATER_LEVEL = 3.2;

// Camera and projection.
export const FOV_V_DEG = 62;
export const CHASE_DISTANCE = 9.5;
export const CHASE_HEIGHT = 2.6;

// Flight model (units are world units and seconds; display converts to kt / ft).
export const FLIGHT = {
  maxSpeed: 62, // at full throttle, level flight
  minSpeed: 16, // below this the wing stops flying
  stallSpeed: 20, // below this: nose drops, controls go soft
  cruiseSpeed: 42,
  accel: 9, // throttle response (units/s^2)
  drag: 0.055, // per-second speed bleed at full speed
  pitchRate: 0.85, // rad/s at full stick
  rollRate: 1.9, // rad/s at full stick
  maxRoll: 1.25, // rad of bank
  maxPitch: 0.62, // rad up / down
  turnRate: 0.62, // heading change per rad of bank per second
  gravitySink: 7.5, // extra sink when stalled (units/s^2)
  climbEfficiency: 0.94, // how much of sin(pitch)*speed becomes climb
};

// Fuel and damage.
export const FUEL = {
  capacity: 100,
  burnPerSecond: 0.55, // at full throttle
  burnIdle: 0.08,
  lowWarning: 25,
  empty: 0,
};
export const DAMAGE = {
  max: 100,
  hardLanding: 34, // damage from a firm touchdown
  bellyLanding: 55, // gear-up touchdown on the runway
  scrapePerSecond: 26, // brushing terrain / trees
  crashVSpeed: 9, // vertical speed that breaks the plane on touchdown
};

// Runway "Ridgefield Airfield": a flat strip on the valley floor.
export const RUNWAY = {
  // centre of the strip, length along Z, width along X.
  cx: 256,
  cz: 300,
  length: 64,
  width: 9,
  elevation: 4.6,
  headingDeg: 0,
};

// The beacon peak for the Peak Beacon mission.
export const BEACON = { x: 128, z: 96 };

// Missions: three sorties with different goals.
export const MISSIONS = [
  {
    id: 'rings',
    name: 'Ring Run',
    blurb: 'Thread all 8 valley rings in order. Smooth throttle, gentle banks — the clock is running.',
    timeLimit: 240,
    rings: [
      { x: 256, y: 20, z: 232, r: 7 },
      { x: 196, y: 20, z: 190, r: 7 },
      { x: 168, y: 30, z: 140, r: 7 },
      { x: 200, y: 34, z: 96, r: 7 },
      { x: 258, y: 38, z: 84, r: 7 },
      { x: 316, y: 32, z: 110, r: 7 },
      { x: 340, y: 24, z: 160, r: 7 },
      { x: 310, y: 21, z: 210, r: 7 },
    ],
  },
  {
    id: 'landing',
    name: 'Runway Landing',
    blurb: 'Bring the Kestrel home to Ridgefield. Gear down (G), slow under 34, flare over the numbers.',
    timeLimit: 300,
    rings: [],
  },
  {
    id: 'beacon',
    name: 'Peak Beacon',
    blurb: 'Climb to the beacon ring on the high peak, then dive back through the finish gate. Watch your fuel.',
    timeLimit: 300,
    rings: [
      { x: 128, y: 66, z: 96, r: 8 },
      { x: 256, y: 16, z: 300, r: 9 },
    ],
  },
];

// Scoring.
export const SCORE = {
  ring: 500,
  ringTimeBonusPerSecond: 12,
  landingPerfect: 1500,
  landingGood: 800,
  landingRough: 300,
  beacon: 1200,
  gate: 800,
};

// Display conversions.
export const toKnots = (speed) => Math.round(speed * 3.4);
export const toFeet = (altitude) => Math.round(altitude * 32);
export const toHeadingDeg = (heading) => ((Math.round((heading * 180) / Math.PI) % 360) + 360) % 360;

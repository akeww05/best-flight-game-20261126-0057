// Skycrest Ridge — the valley itself.
// One job: build the heightmap (mountains, river, fields, runway) and answer
// "how high is the ground here?" plus "what colour is it?".

import { WORLD_SIZE, WORLD_SEED, MAX_TERRAIN_HEIGHT, WATER_LEVEL, RUNWAY, BEACON } from './config.js';
import { makeNoise } from './random.js';

const SIZE = WORLD_SIZE;
const noise = makeNoise(WORLD_SEED);

// The river meanders down the valley: x as a function of z.
export function riverX(z) {
  return 150 + 46 * Math.sin(z * 0.011) + 18 * Math.sin(z * 0.027 + 1.7);
}

// Distance from (x, z) to the runway rectangle (0 when inside it).
function runwayDistance(x, z) {
  const dx = Math.max(Math.abs(x - RUNWAY.cx) - RUNWAY.width / 2, 0);
  const dz = Math.max(Math.abs(z - RUNWAY.cz) - RUNWAY.length / 2, 0);
  return Math.hypot(dx, dz);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(a, b, t) {
  const s = clamp((t - a) / (b - a), 0, 1);
  return s * s * (3 - 2 * s);
}

/** Build the heightmap once. Returns a Float32Array of SIZE*SIZE heights. */
export function buildHeightmap() {
  const h = new Float32Array(SIZE * SIZE);
  for (let z = 0; z < SIZE; z++) {
    for (let x = 0; x < SIZE; x++) {
      const nx = x / SIZE;
      const nz = z / SIZE;
      // Bowl: mountains rise toward the edges, valley floor in the middle.
      const edge = Math.max(Math.abs(nx - 0.5), Math.abs(nz - 0.5)) * 2; // 0 centre, 1 edge
      const bowl = Math.pow(edge, 2.2);
      // Rolling hills plus a craggy ridge.
      const hills = noise.fbm(x * 0.012, z * 0.012, 4);
      const crag = noise.fbm(x * 0.045 + 40, z * 0.045 + 40, 3);
      let height = 2 + bowl * 46 + hills * 14 + Math.pow(crag, 3) * 26 * bowl;
      // The beacon peak: a tall mountain at BEACON.
      const bd = Math.hypot(x - BEACON.x, z - BEACON.z);
      height += 26 * Math.exp(-(bd * bd) / (2 * 26 * 26));
      // The river carves a channel down to the water.
      const rd = Math.abs(x - riverX(z));
      const carve = smoothstep(16, 2, rd);
      height = height * (1 - carve) + (WATER_LEVEL - 1.2) * carve;
      // The southern approach corridor: a clear glide path into the runway,
      // so the landing approach is never hidden behind a ridge.
      const approachAlong = z - (RUNWAY.cz + RUNWAY.length / 2);
      if (approachAlong > 0 && approachAlong < 200) {
        const corridor = smoothstep(24, 9, Math.abs(x - RUNWAY.cx));
        const fade = 1 - smoothstep(160, 200, approachAlong);
        const w = corridor * fade;
        height = height * (1 - w) + (RUNWAY.elevation + 0.6) * w;
      }
      // The runway apron is dead flat.
      const rwd = runwayDistance(x, z);
      const flat = smoothstep(14, 3, rwd);
      height = height * (1 - flat) + RUNWAY.elevation * flat;
      h[z * SIZE + x] = clamp(height, 0, MAX_TERRAIN_HEIGHT);
    }
  }
  return h;
}

const HEIGHTS = buildHeightmap();

/** Bilinear ground height at any (x, z) in world units. */
export function heightAt(x, z) {
  const cx = clamp(x, 0, SIZE - 1.001);
  const cz = clamp(z, 0, SIZE - 1.001);
  const ix = Math.floor(cx);
  const iz = Math.floor(cz);
  const fx = cx - ix;
  const fz = cz - iz;
  const a = HEIGHTS[iz * SIZE + ix];
  const b = HEIGHTS[iz * SIZE + ix + 1];
  const c = HEIGHTS[(iz + 1) * SIZE + ix];
  const d = HEIGHTS[(iz + 1) * SIZE + ix + 1];
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

/** Is (x, z) on the runway strip (with a small margin)? */
export function onRunway(x, z, margin = 0) {
  return (
    Math.abs(x - RUNWAY.cx) <= RUNWAY.width / 2 + margin &&
    Math.abs(z - RUNWAY.cz) <= RUNWAY.length / 2 + margin
  );
}

/**
 * Terrain colour at (x, z, height), as [r, g, b].
 * One coherent golden-hour palette: warm grass, patchwork fields, dark pine,
 * grey rock, snow on the high peaks, blue river, grey runway with white marks.
 */
export function terrainColor(x, z, height) {
  // Water first: the river and any low basin.
  if (height < WATER_LEVEL) {
    const shimmer = noise.noise2(x * 0.3, z * 0.3) * 14;
    return [52 + shimmer, 104 + shimmer, 148 + shimmer];
  }
  // Runway asphalt with a dashed centreline and threshold bars.
  if (onRunway(x, z)) {
    const along = z - (RUNWAY.cz - RUNWAY.length / 2);
    const across = Math.abs(x - RUNWAY.cx);
    const dash = Math.floor(along / 4) % 2 === 0 && across < 0.45;
    const threshold = (along < 3 || along > RUNWAY.length - 3) && across < RUNWAY.width / 2 - 0.8;
    if (dash || threshold) return [232, 228, 214];
    const edge = across > RUNWAY.width / 2 - 0.7;
    if (edge) return [214, 206, 188];
    return [74, 74, 80];
  }
  // Patchwork fields on the valley floor: big noise cells alternate crop tones.
  const cell = noise.noise2(Math.floor(x / 26) * 1.7 + 3, Math.floor(z / 26) * 1.7 + 3);
  const fieldTone = cell > 0.62 ? 1 : cell > 0.38 ? 0 : -1;
  const grain = (noise.noise2(x * 0.22, z * 0.22) - 0.5) * 22;
  if (height < 10) {
    if (fieldTone === 1) return [196 + grain, 168 + grain * 0.7, 96 + grain * 0.4]; // wheat
    if (fieldTone === 0) return [122 + grain, 158 + grain * 0.7, 74 + grain * 0.4]; // pasture
    return [104 + grain, 138 + grain * 0.7, 66 + grain * 0.4]; // meadow
  }
  // Pine forest on the slopes.
  if (height < 24) {
    const pine = noise.noise2(x * 0.09 + 9, z * 0.09 + 9) > 0.52;
    if (pine) return [52 + grain * 0.5, 86 + grain * 0.5, 52 + grain * 0.4];
    return [110 + grain, 128 + grain * 0.7, 72 + grain * 0.4];
  }
  // Rock above the treeline.
  if (height < 40) {
    return [122 + grain, 104 + grain * 0.8, 92 + grain * 0.7];
  }
  // Snow on the high peaks.
  const snow = 226 + grain * 0.4;
  return [snow, snow - 4, snow - 12];
}

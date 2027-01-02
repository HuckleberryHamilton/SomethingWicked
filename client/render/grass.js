// @ts-check
// rev27, the Rich look: tufts of grass on the green ground near the camera.
// From the game's high camera the meadow is most of the screen, and a flat
// green sheet reads as a board; a few hundred small tufts a chunk make it a
// field. Each tuft is four blades (one triangle each) leaning apart, dark at
// the root and sunlit at the tip, with the tip in the wind. Only green
// ground grows them (not roads, banks, ash or rock), and never on a plot.

import { groundColor } from './models.js';
import { WATER_Y } from '../../shared/world.js';
import { inCaveSpace } from '../../shared/caves.js';

/** Metres between tufts (jittered). */
export const GRASS_STEP = 0.95;

/** A small, fast hash in [0, 1). */
function h2(x, z, s) {
  let n = Math.imul(Math.floor(x * 73.13) ^ Math.imul(Math.floor(z * 91.7), 2654435761), 1597334677) ^ s * 362437;
  n = Math.imul(n ^ (n >>> 15), 2246822519);
  n = Math.imul(n ^ (n >>> 13), 3266489917);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/**
 * The tufts for one chunk, as interleaved vertices (pos 3, normal 3, colour
 * 3, sway 1), or null if nothing grows there.
 * @param {any} world
 * @param {number} x0 @param {number} z0 @param {number} size
 * @param {{x:number, z:number, r:number}[]} bare circles where nothing grows (plots, camps, shrines)
 * @param {number[]} fwd the camera's forward axis: each blade is wound to face it, because
 *   the lit shader turns a back face's normal over, and an upturned blade reads black
 */
export function buildGrass(world, x0, z0, size, bare, fwd) {
  const H = world.heightAt;
  const n = Math.floor(size / GRASS_STEP);
  const out = new Float32Array(n * n * 12 * 10);
  let o = 0;
  const put = (x, y, z, c, sw) => {
    out[o++] = x; out[o++] = y; out[o++] = z;
    out[o++] = 0; out[o++] = 1; out[o++] = 0;
    out[o++] = c[0]; out[o++] = c[1]; out[o++] = c[2];
    out[o++] = sw;
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = x0 + (i + 0.15 + h2(i + x0, j + z0, 1) * 0.7) * GRASS_STEP;
      const z = z0 + (j + 0.15 + h2(i + x0, j + z0, 2) * 0.7) * GRASS_STEP;
      if (inCaveSpace(x)) continue;
      // thinner in patches, so the field is not a carpet
      const patch = h2(Math.floor(x / 7), Math.floor(z / 7), 3);
      if (h2(x, z, 4) > 0.5 + patch * 0.5) continue;
      let skip = false;
      for (const b of bare) if ((x - b.x) * (x - b.x) + (z - b.z) * (z - b.z) < b.r * b.r) { skip = true; break; }
      if (skip) continue;
      const y = H(x, z);
      if (y < WATER_Y + 0.5) continue;
      const g = groundColor(x, z, y, world.seed);
      // only where the ground is green
      if (!(g[1] > g[0] * 1.08 && g[1] > g[2] * 1.15)) continue;
      const tall = 0.42 + h2(x, z, 5) * 0.4 + patch * 0.2;
      const root = [g[0] * 0.9, g[1] * 0.92, g[2] * 0.85];
      const warm = h2(x, z, 6);
      const tip = [Math.min(1, g[0] * 1.3 + 0.07 + warm * 0.08), Math.min(1, g[1] * 1.24 + 0.06), Math.min(1, g[2] * 1.05 + 0.02)];
      const a0 = h2(x, z, 7) * 6.283;
      for (let b = 0; b < 4; b++) {
        const a = a0 + b * 1.571 + (h2(x, z, 20 + b) - 0.5) * 0.6;
        const ca = Math.cos(a), sa = Math.sin(a);
        // a blade: two root corners side by side, the tip leaning out
        const w = 0.085, lean = 0.18 + 0.16 * h2(x, z, 8 + b);
        const bx = x + ca * 0.05, bz = z + sa * 0.05;
        const ty = tall * (0.8 + 0.3 * h2(x, z, 11 + b));
        // the blade's face normal (cross of its two edges), against the view
        const ex = 2 * sa * w, ez = -2 * ca * w, fx = ca * lean + sa * w, fz = sa * lean - ca * w;
        const nx = ez * ty, ny = ex * fz - ez * fx, nz = -ex * ty;
        const flip = nx * fwd[0] + ny * fwd[1] + nz * fwd[2] < 0;
        put(bx - sa * w, y - 0.04, bz + ca * w, root, 0);
        if (flip) { put(bx + ca * lean, y + ty, bz + sa * lean, tip, 0.55); put(bx + sa * w, y - 0.04, bz - ca * w, root, 0); }
        else { put(bx + sa * w, y - 0.04, bz - ca * w, root, 0); put(bx + ca * lean, y + ty, bz + sa * lean, tip, 0.55); }
      }
    }
  }
  return o ? out.subarray(0, o) : null;
}

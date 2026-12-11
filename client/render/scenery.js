// @ts-check
// Scenery size variety and the see-through cutaway. Both are drawing-only:
// the world (and every rule built on it) never sees these numbers, so the
// server, the sim and the fingerprint tests are untouched. A prop's size is
// a hash of where it stands, so it is the same on every device and every
// rebuild, and only the "Scenery size" slider changes it.
import { hash2 } from '../../shared/rng.js';

/** The slider's range and default (0 = every prop at its world size). */
export const VARIETY_MAX = 1.5;
export const VARIETY_DEFAULT = 1;

/**
 * How each kind may grow. jit: everyday spread either side of 1. giant: the
 * share of them that grow tall at full variety. big: how big a giant gets at
 * full variety. Ground cover and things you read at a glance (fences, wells,
 * gibbets, bones) keep their size; trees, rocks and the strange things get
 * the fairy-tale treatment.
 * @type {Record<string, {jit:number, giant:number, big:number}>}
 */
export const SCALE_PROFILE = {
  tree: { jit: 0.14, giant: 0.12, big: 2.3 },
  pine: { jit: 0.14, giant: 0.12, big: 2.5 },
  deadtree: { jit: 0.12, giant: 0.12, big: 2.0 },
  rock: { jit: 0.2, giant: 0.1, big: 2.4 },
  bush: { jit: 0.15, giant: 0.05, big: 1.6 },
  fern: { jit: 0.15, giant: 0.08, big: 1.9 },
  bigshroom: { jit: 0.12, giant: 0.2, big: 2.2 },
  mushroom: { jit: 0.15, giant: 0.12, big: 3.2 },
  crystal: { jit: 0.15, giant: 0.18, big: 2.6 },
  ruin: { jit: 0.1, giant: 0.06, big: 1.5 },
  heather: { jit: 0.12, giant: 0, big: 1 },
  hedge: { jit: 0.08, giant: 0, big: 1 },
  menhir: { jit: 0.08, giant: 0, big: 1 },
  // blockers: the footprint is their collision circle and stays put; only
  // the height (and a tree's crown) grows
  oak: { jit: 0.1, giant: 0.2, big: 1.6 },
  bigpine: { jit: 0.1, giant: 0.2, big: 1.7 },
  spire: { jit: 0.12, giant: 0.18, big: 1.6 },
  outcrop: { jit: 0.1, giant: 0.1, big: 1.35 },
};

/**
 * The size multiplier for one prop at (x, z). Most stay within a few tens of
 * percent of their world size; a few, picked by hash, grow into giants.
 * @param {string} k prop kind @param {number} x @param {number} z
 * @param {number} variety 0..VARIETY_MAX
 */
export function sceneryScale(k, x, z, variety = VARIETY_DEFAULT) {
  const P = SCALE_PROFILE[k];
  const v = Math.max(0, Math.min(VARIETY_MAX, +variety || 0));
  if (!P || v <= 0) return 1;
  // whole-centimetre cells: positions in the world carry one decimal or so
  const ix = Math.round(x * 100), iz = Math.round(z * 100);
  const h1 = hash2(ix, iz, 71), h2 = hash2(iz, ix, 73), h3 = hash2(ix ^ 0x5bd1, iz, 79);
  let m = 1 + (h1 - 0.5) * 2 * P.jit * Math.min(1, v);
  // more giants as the slider climbs, and taller ones
  if (P.giant > 0 && h2 < P.giant * Math.min(1, v)) m *= 1 + (P.big - 1) * (0.45 + 0.55 * h3) * v;
  return m;
}

/**
 * A gentle per-prop colour shift (brightness and a warm or cool lean), so a
 * wood of stamped trees reads as many trees and not one tree many times.
 * Returns RGB multipliers near 1.
 * @param {number} x @param {number} z
 */
export function sceneryTint(x, z) {
  const ix = Math.round(x * 100), iz = Math.round(z * 100);
  const b = 0.92 + 0.16 * hash2(ix, iz, 83);
  const w = (hash2(iz, ix, 89) - 0.5) * 0.12;
  return [b * (1 + w), b * (1 + w * 0.3), b * (1 - w)];
}

/** Kinds tall enough to hide a body: these dissolve when they stand in front of you. */
export const CUTAWAY = new Set(['tree', 'pine', 'deadtree', 'bigshroom', 'gibbet', 'well', 'ruin', 'menhir', 'crystal', 'oak', 'bigpine', 'spire', 'outcrop', 'rock', 'bush', 'fern', 'hedge', 'mushroom', 'haystack']);

/**
 * The flag the vertex shader reads off the sway channel: sway + CUT_FLAG
 * marks a vertex that may dissolve. Real sway weights stay below 2.
 */
export const CUT_FLAG = 8;

/**
 * Does a sphere (a chunk's or a home's bounds) touch the cone from the camera
 * to the player? Only those draws pay for the dissolving shader.
 * @param {ArrayLike<number>} cam @param {ArrayLike<number>} focus
 * @param {number} bx @param {number} by @param {number} bz @param {number} br
 * @param {number} radius the cutaway's radius at the player
 */
export function sphereNearSight(cam, focus, bx, by, bz, br, radius) {
  const dx = focus[0] - cam[0], dy = focus[1] - cam[1], dz = focus[2] - cam[2];
  const L = Math.hypot(dx, dy, dz) || 1;
  const ux = dx / L, uy = dy / L, uz = dz / L;
  const px = bx - cam[0], py = by - cam[1], pz = bz - cam[2];
  const t = Math.max(0, Math.min(L, px * ux + py * uy + pz * uz));
  const d = Math.hypot(px - ux * t, py - uy * t, pz - uz * t);
  return d < br + radius * (t / L) + 0.5;
}

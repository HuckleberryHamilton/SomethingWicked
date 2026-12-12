// @ts-check
// Scenery size variety and the see-through cutaway. Both are drawing-only:
// the world (and every rule built on it) never sees these numbers, so the
// server, the sim and the fingerprint tests are untouched. A prop's size is
// a hash of where it stands, so it is the same on every device and every
// rebuild, and only the "Scenery size" slider changes it.
import { hash2 } from '../../shared/rng.js';

/** The slider's range and default (0 = every prop at its world size). */
export const VARIETY_MAX = 2;
export const VARIETY_DEFAULT = 1;

/**
 * How each kind may grow: a mythical wood, where every kind has its own
 * range. jit: everyday spread either side of 1. giant: the share that grow
 * into giants at full variety. big: how big a giant gets at full variety.
 * core: the trunk or body radius at size 1 (giants never grow into each
 * other's). crown: how far the prop spreads at size 1 (giants never spread
 * over the road, a bridge, a waystone, a town, a camp, a lair or a node).
 * slim: tall things grow up faster than out (exponent for the width).
 * Ground cover and things you read at a glance (fences, wells, gibbets,
 * bones) keep their size.
 * @type {Record<string, {jit:number, giant:number, big:number, core:number, crown:number, slim?:number}>}
 */
export const SCALE_PROFILE = {
  tree: { jit: 0.2, giant: 0.3, big: 3.6, core: 0.22, crown: 1.3 },
  pine: { jit: 0.2, giant: 0.32, big: 4.6, core: 0.17, crown: 1.0, slim: 0.72 },
  deadtree: { jit: 0.2, giant: 0.25, big: 3.4, core: 0.2, crown: 0.9, slim: 0.8 },
  rock: { jit: 0.25, giant: 0.2, big: 2.6, core: 0.55, crown: 0.65 },
  bush: { jit: 0.2, giant: 0.12, big: 2.2, core: 0.3, crown: 0.6 },
  fern: { jit: 0.2, giant: 0.18, big: 2.8, core: 0.2, crown: 0.55 },
  bigshroom: { jit: 0.15, giant: 0.4, big: 3.4, core: 0.25, crown: 1.1, slim: 0.9 },
  mushroom: { jit: 0.2, giant: 0.3, big: 5.5, core: 0.1, crown: 0.4 },
  crystal: { jit: 0.2, giant: 0.35, big: 4.2, core: 0.25, crown: 0.35, slim: 0.8 },
  ruin: { jit: 0.1, giant: 0.12, big: 1.8, core: 0.9, crown: 1.2 },
  menhir: { jit: 0.1, giant: 0.1, big: 1.6, core: 0.35, crown: 0.35, slim: 0.6 },
  heather: { jit: 0.15, giant: 0, big: 1, core: 0.2, crown: 0.3 },
  hedge: { jit: 0.08, giant: 0, big: 1, core: 0.3, crown: 0.4 },
  // blockers: the footprint is their collision circle and stays put; only
  // the height (and a tree's crown) grows. core 0: their trunk never grows.
  oak: { jit: 0.1, giant: 0.35, big: 2.4, core: 0, crown: 3.4 },
  bigpine: { jit: 0.1, giant: 0.35, big: 2.6, core: 0, crown: 2.3 },
  spire: { jit: 0.12, giant: 0.3, big: 2.5, core: 0, crown: 0 },
  outcrop: { jit: 0.1, giant: 0.2, big: 1.8, core: 0, crown: 0 },
};

/**
 * The size this prop would like at (x, z), before making room for its
 * neighbours. Most stay within a few tens of percent of their world size;
 * a share, picked by hash, grow into giants.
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
  // more giants as the slider climbs, and taller ones; the cube leans most
  // giants toward the middle of the range and leaves a few true titans
  if (P.giant > 0 && h2 < P.giant * Math.min(1, v)) m *= 1 + (P.big - 1) * (0.35 + 0.65 * h3 * h3) * v;
  return m;
}

/**
 * What a prop must keep clear of: [x, z, radius] circles from the world's
 * towns, camps, lairs, waystones, bridges, shrines, delve mouths, rocks and
 * resource nodes. The road is checked apart (it runs the whole valley).
 * @param {any} world
 */
export function clearZones(world) {
  /** @type {number[][]} */
  const out = [];
  for (const t of Object.values(world.towns || {})) out.push([t.x, t.z, 34]);
  for (const s of world.shrines || []) out.push([s.x, s.z, 8]);
  for (const b of world.bastions || []) out.push([b.x, b.z, 8]);
  for (const c of world.camps || []) out.push([c.x, c.z, (c.r || 8) + 3]);
  for (const w of world.ways || []) out.push([w.x, w.z, 3.5]);
  for (const b of world.bridges || []) out.push([b.x, b.z, (b.len || 8) / 2 + 2]);
  for (const l of world.lairs || []) out.push([l.x, l.z, (l.r || 6) + 3]);
  for (const d of world.delveSites || []) out.push([d.x, d.z, 6]);
  for (const b of world.blockers || []) out.push([b.x, b.z, b.r + 0.6]);
  for (const n of world.nodes || []) out.push([n.x, n.z, 1.6]);
  if (world.warren) out.push([world.warren.x, world.warren.z, (world.warren.r || 6) + 1]);
  return out;
}

/** Half the road's width plus a verge: giants keep their crowns off it. */
export const ROAD_CLEAR = 3.2;

/**
 * The size each prop is drawn at: what sceneryScale wants, cut back so a
 * giant never spreads over the road or a place people gather, and never
 * grows into its neighbour's trunk or stone. Returns one multiplier per
 * prop, in the order given. Deterministic: same world, same sizes.
 * @param {any} world @param {{k:string,x:number,z:number,s:number}[]} props
 * @param {number} variety @param {(z:number)=>number} [roadX]
 */
export function scenerySizes(world, props, variety = VARIETY_DEFAULT, roadX = undefined) {
  const n = props.length;
  const m = new Float32Array(n).fill(1);
  if (variety <= 0) return m;
  const zones = clearZones(world);
  // zones on a coarse grid, so each prop checks only the few near it
  const ZC = 32, zgrid = new Map();
  for (const zn of zones) {
    const R = zn[2] + 8;
    for (let i = Math.floor((zn[0] - R) / ZC); i <= Math.floor((zn[0] + R) / ZC); i++)
      for (let j = Math.floor((zn[1] - R) / ZC); j <= Math.floor((zn[1] + R) / ZC); j++) {
        const k = i * 100003 + j;
        let a = zgrid.get(k); if (!a) zgrid.set(k, (a = [])); a.push(zn);
      }
  }
  const PC = 6, pgrid = new Map();
  for (let i = 0; i < n; i++) {
    const p = props[i], P = SCALE_PROFILE[p.k];
    if (!P) continue;
    let want = sceneryScale(p.k, p.x, p.z, variety);
    if (want > 1 && P.crown > 0) {
      // room to spread: the nearest thing it must keep clear of
      // a blocker's s is its collision radius, so its crown is measured as is
      const reach = P.crown * (P.core === 0 ? 1 : p.s || 1);
      let clear = roadX ? Math.abs(p.x - roadX(p.z)) - ROAD_CLEAR : Infinity;
      for (const zn of zgrid.get(Math.floor(p.x / ZC) * 100003 + Math.floor(p.z / ZC)) || []) {
        if (zn[0] === p.x && zn[1] === p.z) continue; // a rock's own circle
        clear = Math.min(clear, Math.hypot(p.x - zn[0], p.z - zn[1]) - zn[2]);
      }
      const w = P.slim ? 1 / P.slim : 1; // a slim prop spreads by m^slim
      const cap = Math.pow(Math.max(1, clear / reach), w);
      want = Math.min(want, Math.max(1, cap));
    }
    m[i] = want;
    const k = Math.floor(p.x / PC) * 100003 + Math.floor(p.z / PC);
    let a = pgrid.get(k); if (!a) pgrid.set(k, (a = [])); a.push(i);
  }
  // no trunk through a trunk, no stone through a stone: of two that would
  // touch, the bigger one gives way (twice over, for chains of giants)
  const coreOf = (i) => { const p = props[i], P = SCALE_PROFILE[p.k]; return P.core * (p.s || 1) * (P.slim ? Math.pow(m[i], P.slim) : m[i]); };
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      if (m[i] <= 1) continue;
      const p = props[i], P = SCALE_PROFILE[p.k];
      if (!P || !P.core) continue;
      const gi = Math.floor(p.x / PC), gj = Math.floor(p.z / PC);
      for (let a = gi - 1; a <= gi + 1; a++) for (let b = gj - 1; b <= gj + 1; b++) {
        for (const j of pgrid.get(a * 100003 + b) || []) {
          if (j === i) continue;
          const q = props[j], Q = SCALE_PROFILE[q.k];
          if (!Q || !Q.core) continue;
          const d = Math.hypot(p.x - q.x, p.z - q.z);
          const over = coreOf(i) + coreOf(j) + 0.15 - d;
          if (over <= 0) continue;
          // shrink the bigger of the two until they part (never below 1)
          const big = m[i] >= m[j] ? i : j, small = big === i ? j : i;
          const B = SCALE_PROFILE[props[big].k];
          const room = (d - 0.15 - coreOf(small)) / (B.core * (props[big].s || 1));
          const fit = B.slim ? Math.pow(Math.max(0, room), 1 / B.slim) : room;
          m[big] = Math.max(1, Math.min(m[big], fit));
        }
      }
    }
  }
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

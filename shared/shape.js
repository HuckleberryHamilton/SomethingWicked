// @ts-check
// The valley's outline: an asymmetric pill. Pure functions of z (no seed), so
// the sim, the world generator, the renderer and the maps all agree on it.
//
//   centerX(z)  the meandering spine
//   coreHalf(z) half-width of the main valley (narrow contested waist,
//               wider frontiers and havens, rounded caps at both ends)
//   LOBES       side bulges; the two big ones are the Hinterlands
//   edges(z)    [left, right] walkable x-limits at z
import { VALLEY, WITCH, HUNTER } from './constants.js';

const gauss = (z, c, s) => Math.exp(-((z - c) * (z - c)) / (2 * s * s));
export const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Side bulges. side -1 is west (−x), +1 east. A lobe tagged with a faction is
 * that faction's Hinterland: warded like a haven, but with frontier monsters.
 * @type {{id:string, side:-1|1, z:number, s:number, w:number, name:string, faction?:'witch'|'hunter'}[]}
 */
export const LOBES = [
  { id: 'hollows', side: -1, z: -258, s: 78, w: 144, name: 'The Hagmoss Hollows', faction: WITCH },
  { id: 'reach', side: 1, z: 255, s: 81, w: 147, name: 'The Gallow Reach', faction: HUNTER },
  { id: 'meadow_w', side: 1, z: -528, s: 54, w: 51, name: 'Candlewick Meadow' },
  { id: 'meadow_h', side: -1, z: 504, s: 60, w: 57, name: 'Tallow Downs' },
  { id: 'ashfold', side: 1, z: -30, s: 36, w: 26, name: 'The Ashfold' },
  { id: 'gorbmouth', side: -1, z: 45, s: 33, w: 20, name: 'Gorbmouth' },
  // smaller coves that break up the long frontier walls
  { id: 'fen_cove', side: 1, z: -200, s: 30, w: 22, name: 'Mirefen Cove' },
  { id: 'crag_cove', side: -1, z: 196, s: 28, w: 20, name: 'Ironcrag Cove' },
];

/** Meandering spine of the valley. */
export function centerX(z) {
  return 22.5 * Math.sin(z * 0.00387 + 0.6) + 9 * Math.sin(z * 0.00873 - 0.8);
}

/** Half-width of the main valley body at z (before lobes). */
export function coreHalf(z) {
  const a = Math.abs(z), H = VALLEY.half;
  let w = 90 + 27 * smooth(105, 285, a) + 18 * smooth(375, 495, a);
  const cap = H - 165;
  if (a > cap) {
    const u = (a - cap) / (H - cap + 4.5);
    w *= Math.sqrt(Math.max(0.03, 1 - u * u));
  }
  return w;
}

/** Width a lobe adds at z. */
export const lobeAt = (L, z) => L.w * gauss(z, L.z, L.s);

/** @returns {[number, number]} walkable [left, right] x at z */
export function edges(z) {
  const c = centerX(z), w = coreHalf(z);
  let l = 0, r = 0;
  for (const L of LOBES) {
    const v = lobeAt(L, z);
    if (L.side < 0) l += v; else r += v;
  }
  // a little irregularity so the walls never read as ruled lines
  const wl = 4.6 * Math.sin(z * 0.03 + 1.1) + 2.6 * Math.sin(z * 0.073) + 1.4 * Math.sin(z * 0.19 + 0.3);
  const wr = 4 * Math.sin(z * 0.035 - 0.4) + 2.9 * Math.sin(z * 0.065 + 2) + 1.3 * Math.sin(z * 0.17 - 1);
  return [c - w - l + wl, c + w + r + wr];
}

/** Distance outside the walkable outline (negative inside). */
export function outside(x, z) {
  const [l, r] = edges(z);
  return Math.max(l - x, x - r, Math.abs(z) - (VALLEY.half - 2));
}

/** Hinterland lobes only, with the z-span where their ward line stands. */
export const HINTERLANDS = LOBES.filter((L) => L.faction).map((L) => {
  // the ward line runs where the lobe is at least 27 m deep
  const span = L.s * Math.sqrt(2 * Math.log(L.w / 27));
  // and only inside that faction's own frontier band
  const lo = L.z < 0 ? -VALLEY.havenEdge + 3 : VALLEY.frontierEdge + 3;
  const hi = L.z < 0 ? -VALLEY.frontierEdge - 3 : VALLEY.havenEdge - 3;
  return { ...L, z0: Math.max(lo, L.z - span), z1: Math.min(hi, L.z + span) };
});

/** x of a hinterland's ward line at z (the edge of the core valley, nudged out). */
export function wardX(H, z) {
  return centerX(z) + H.side * (coreHalf(z) + 3);
}

/** Which faction's Hinterland (x, z) lies in, or null. */
export function hinterlandAt(x, z) {
  for (const H of HINTERLANDS) {
    if (z < H.z0 || z > H.z1) continue;
    const wx = wardX(H, z);
    if (H.side < 0 ? x < wx : x > wx) return H.faction;
  }
  return null;
}

/** Hinterland record for a faction. */
export const hinterlandOf = (f) => HINTERLANDS.find((H) => H.faction === f);

/**
 * Outline polygon, for maps and minimaps: left edge going down z, then right
 * edge coming back. @param {number} step
 */
export function outlinePoly(step = 6) {
  const H = VALLEY.half - 2, L = [], R = [];
  for (let z = -H; z <= H + 0.001; z += step) {
    const [l, r] = edges(z);
    L.push([l, z]); R.push([r, z]);
  }
  return [...L, ...R.reverse()];
}

/** A random walkable point at z, `inset` metres from the walls. */
export function randomX(rng, z, inset = 5) {
  const [l, r] = edges(z);
  return rng.range(l + inset, Math.max(l + inset + 0.1, r - inset));
}

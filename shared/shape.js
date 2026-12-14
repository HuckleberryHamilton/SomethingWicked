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

/**
 * Distance outside the old (rev9) outline, negative inside. The world
 * generator places everything from this one, so the rev10 additions (flanks,
 * passes) left every lair, landmark, node, spawn and rock where it was.
 */
export function outsideCore(x, z) {
  const [l, r] = edges(z);
  return Math.max(l - x, x - r, Math.abs(z) - (VALLEY.half - 2));
}

// ── rev10: the wider middle ─────────────────────────────────────────────
/**
 * The flanks: two bulges that widen the contested middle past the old walls,
 * one each side. They fade out before the frontier edge, so all of their
 * ground is contested. Kept apart from LOBES so the generator never sees them.
 * @type {{id:string, side:-1|1, z:number, s:number, w:number, name:string, biome:string}[]}
 */
export const FLANKS = [
  { id: 'cinder', side: -1, z: -4, s: 56, w: 46, name: 'The Cinder Shelf', biome: 'ridge' },
  { id: 'smoulder', side: 1, z: 4, s: 56, w: 46, name: 'The Smoulder', biome: 'ashen' },
];

/** Width a flank adds at z (zero outside the contested band). */
export function flankAt(F, z) {
  const a = Math.abs(z);
  if (a >= VALLEY.frontierEdge) return 0;
  return F.w * gauss(z, F.z, F.s) * (1 - smooth(VALLEY.frontierEdge - 26, VALLEY.frontierEdge - 1, a));
}

/** @returns {[number, number]} walkable [left, right] x at z, flanks included */
export function edgesWide(z) {
  const [l, r] = edges(z);
  let fl = 0, fr = 0;
  for (const F of FLANKS) { const w = flankAt(F, z); if (F.side < 0) fl += w; else fr += w; }
  return [l - fl, r + fr];
}

/** x of the wall (flanks included) on one side at z. */
export const wallSideX = (side, z) => edgesWide(z)[side < 0 ? 0 : 1];

/** Distance outside the valley with its flanks (passes not counted). */
export function outsideWide(x, z) {
  const [l, r] = edgesWide(z);
  return Math.max(l - x, x - r, Math.abs(z) - (VALLEY.half - 2));
}

/** Which flank (x, z) stands in: past the old wall, inside the new one. */
export function flankOf(x, z) {
  if (Math.abs(z) >= VALLEY.frontierEdge) return null;
  const [l, r] = edges(z);
  for (const F of FLANKS) if (F.side < 0 ? x < l : x > r) return F;
  return null;
}

// ── rev10: the mountain passes ──────────────────────────────────────────
/** Height of a pass's summit above the valley floor, and of its lookout. */
export const PASS_SUMMIT_H = 34;
export const PASS_LOOKOUT_H = 26;
/** Trail half-width; and where the snow starts (fraction of the climb). */
export const PASS_HALF = 4;
export const SNOWLINE = 0.45;

/**
 * Each faction's pass, climbing out of its own haven into the mountains.
 * Points are (z, d): d metres out past that side's wall (negative = inside
 * the valley). r widens a point into a landing. The witch pass is the hunter
 * pass turned half round the valley. `spur` branches off the main trail at
 * point `from` and runs along the ridge to a lookout.
 */
const PASS_PLAN = {
  main: [
    { name: 'foot', z: 470, d: -8, r: 6 },
    { z: 482, d: 18 },
    { name: 'bend1', z: 505, d: 42, r: 7 },
    { z: 488, d: 66 },
    { name: 'bend2', z: 500, d: 92, r: 7 },
    { z: 530, d: 108 },
    { name: 'summit', z: 560, d: 118, r: 16 },
  ],
  from: 4,
  spur: [
    { z: 472, d: 104 },
    { z: 440, d: 110 },
    { name: 'lookout', z: 414, d: 100, r: 10 },
  ],
};

const wallX = (side, z) => edges(z)[side < 0 ? 0 : 1];

function buildPass(id, name, faction, s) {
  const side = /** @type {-1|1} */ (s);
  const pt = (q) => ({ x: wallX(side, s * q.z) + side * q.d, z: s * q.z, r: q.r || 0, name: q.name });
  const main = PASS_PLAN.main.map(pt);
  const spur = [main[PASS_PLAN.from], ...PASS_PLAN.spur.map(pt)];
  /** @type {{ax:number,az:number,bx:number,bz:number,s0:number,len:number,h0:number,h1:number,spur:boolean}[]} */
  const segs = [];
  let len = 0;
  for (let i = 1; i < main.length; i++) len += Math.hypot(main[i].x - main[i - 1].x, main[i].z - main[i - 1].z);
  // height along the main trail eases in at the foot and levels out at the top
  const hMain = (u) => 1.2 + (PASS_SUMMIT_H - 1.2) * (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u)) ;
  let acc = 0;
  for (let i = 1; i < main.length; i++) {
    const a = main[i - 1], b = main[i], l = Math.hypot(b.x - a.x, b.z - a.z);
    segs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, s0: acc, len: l, h0: hMain(acc / len), h1: hMain((acc + l) / len), spur: false });
    acc += l;
  }
  let sl = 0;
  for (let i = 1; i < spur.length; i++) sl += Math.hypot(spur[i].x - spur[i - 1].x, spur[i].z - spur[i - 1].z);
  const fromS = segs[PASS_PLAN.from - 1].s0 + segs[PASS_PLAN.from - 1].len;
  const hFrom = hMain(fromS / len);
  acc = 0;
  for (let i = 1; i < spur.length; i++) {
    const a = spur[i - 1], b = spur[i], l = Math.hypot(b.x - a.x, b.z - a.z);
    const k0 = acc / sl, k1 = (acc + l) / sl;
    segs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, s0: fromS + acc, len: l, h0: hFrom + (PASS_LOOKOUT_H - hFrom) * k0, h1: hFrom + (PASS_LOOKOUT_H - hFrom) * k1, spur: true });
    acc += l;
  }
  const pts = [...main, ...spur.slice(1)];
  /** @type {Record<string, {x:number,z:number,r:number}>} */
  const named = {};
  for (const p of pts) if (p.name) named[p.name] = { x: Math.round(p.x * 10) / 10, z: p.z, r: p.r };
  const pad = 40;
  const box = {
    x0: Math.min(...pts.map((p) => p.x)) - pad, x1: Math.max(...pts.map((p) => p.x)) + pad,
    z0: Math.min(...pts.map((p) => p.z)) - pad, z1: Math.max(...pts.map((p) => p.z)) + pad,
  };
  const landings = pts.filter((p) => p.r > 0);
  return { id, name, snowName: name.replace(' Pass', ' Snows'), faction, side, segs, landings, named, box, length: len, spurLength: sl };
}

/** The two passes: hunter on the east wall of its haven, witch on the west wall of its own. */
export const PASSES = [
  buildPass('crown_h', 'Gallowcrown Pass', HUNTER, 1),
  buildPass('crown_w', 'Hagcrown Pass', WITCH, -1),
];

/**
 * Where (x, z) sits relative to the nearest pass trail, if one is near.
 *   d      metres past the trail's edge (negative = on the trail)
 *   s      metres along the trail from the foot (the spur counts on from its fork)
 *   climb  0 at the foot, 1 at the summit (the lookout is a little lower)
 *   h      the trail's height here
 * @returns {{pass:any, d:number, s:number, climb:number, h:number, spur:boolean}|null}
 */
export function passAt(x, z) {
  for (const P of PASSES) {
    const b = P.box;
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
    let best = Infinity, bs = 0, bh = 0, bspur = false;
    for (const g of P.segs) {
      const vx = g.bx - g.ax, vz = g.bz - g.az;
      const t = Math.max(0, Math.min(1, ((x - g.ax) * vx + (z - g.az) * vz) / (g.len * g.len)));
      const px = g.ax + vx * t, pz = g.az + vz * t;
      const d = Math.hypot(x - px, z - pz) - PASS_HALF;
      if (d < best) { best = d; bs = g.s0 + g.len * t; bh = g.h0 + (g.h1 - g.h0) * t; bspur = g.spur; }
    }
    for (const L of P.landings) {
      const d = Math.hypot(x - L.x, z - L.z) - L.r;
      if (d < best) best = d; // a landing keeps the trail's height and place
    }
    if (best > 36) continue;
    return { pass: P, d: best, s: bs, climb: Math.max(0, Math.min(1, (bh - 1.2) / (PASS_SUMMIT_H - 1.2))), h: bh, spur: bspur };
  }
  return null;
}

/** The pass whose trail (x, z) is on, or null. */
export function onPass(x, z, margin = 0) {
  const P = passAt(x, z);
  return P && P.d <= -margin ? P : null;
}

/**
 * Distance outside everything walkable (negative inside): the valley, its
 * flanks and the pass trails.
 */
export function outside(x, z) {
  const o = outsideWide(x, z);
  if (o < 0) return o;
  const P = passAt(x, z);
  return P ? Math.min(o, P.d) : o;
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
export function outlinePoly(step = 6, wide = true) {
  const H = VALLEY.half - 2, L = [], R = [];
  for (let z = -H; z <= H + 0.001; z += step) {
    const [l, r] = wide ? edgesWide(z) : edges(z);
    L.push([l, z]); R.push([r, z]);
  }
  return [...L, ...R.reverse()];
}

/** A random walkable point at z, `inset` metres from the walls. */
export function randomX(rng, z, inset = 5) {
  const [l, r] = edges(z);
  return rng.range(l + inset, Math.max(l + inset + 0.1, r - inset));
}

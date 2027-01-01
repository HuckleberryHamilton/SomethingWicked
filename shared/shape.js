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
/**
 * Trail half-width where the plan gives none (rev23: most points give their
 * own `w`, 6 to 12, so the climb opens out and closes in); and where the snow
 * starts (fraction of the climb).
 */
export const PASS_HALF = 8;
export const SNOWLINE = 0.45;

/**
 * Each faction's pass, climbing out of its own haven into the mountains.
 * Points are (z, d): d metres out past that side's wall (negative = inside
 * the valley). r widens a point into a landing, w is the trail's half-width
 * there (it eases from point to point). The witch pass is the hunter
 * pass turned half round the valley. `spur` branches off the main trail at
 * point `from` and runs along the ridge to a lookout. `ledges` are the next
 * tier down: short side paths, one off each stretch of the climb and one off
 * the spur, each ending in a small place of its own (`rise`: metres it climbs
 * from where it leaves). `beck` is the meltwater stream: it comes down off
 * the mountain, crosses the main trail once between bend1 and bend2 (a
 * footbridge), and sinks into a tarn in the rocks below.
 */
const PASS_PLAN = {
  main: [
    { name: 'foot', z: 470, d: -8, r: 8, w: 7 },
    { z: 484, d: 26, w: 9 },
    { name: 'bend1', z: 512, d: 62, r: 12, w: 10 },
    { z: 488, d: 98, w: 7 },
    { name: 'bend2', z: 502, d: 138, r: 12, w: 11 },
    { z: 540, d: 164, w: 8 },
    { name: 'summit', z: 580, d: 182, r: 22, w: 12 },
  ],
  from: 4,
  spur: [
    { z: 464, d: 154, w: 8 },
    { z: 438, d: 168, w: 10 },
    { name: 'lookout', z: 421, d: 150, r: 14, w: 9 },
  ],
  ledges: [
    // the Foot: a sheltered fold below the scree
    { name: 'shieling', stretch: 'foot', at: { main: 1 }, rise: 2, pts: [{ z: 470, d: 44, w: 6 }, { z: 450, d: 54, r: 11, w: 7 }] },
    // the Scree: a shelf of cairns above the first bend
    { name: 'cairnfield', stretch: 'scree', at: { main: 2 }, rise: 5, pts: [{ z: 536, d: 58, w: 7 }, { z: 556, d: 70, r: 13, w: 8 }] },
    // the Snowline: an ice shelf under a frozen fall
    { name: 'icefall', stretch: 'snowline', at: { main: 3 }, rise: 3, pts: [{ z: 466, d: 106, w: 6 }, { z: 446, d: 118, r: 12, w: 7 }] },
    // the Crown: a tor above the summit plateau, the highest ground there is
    { name: 'tor', stretch: 'crown', at: { main: 6 }, rise: 5, pts: [{ z: 600, d: 210, w: 7 }, { z: 610, d: 232, r: 13, w: 8 }] },
    // off the spur: an eyrie out on the ridge, past the lookout's path
    { name: 'eyrie', stretch: 'lookout', at: { spur: 2 }, rise: 3, pts: [{ z: 434, d: 194, w: 6 }, { z: 420, d: 212, r: 12, w: 7 }] },
  ],
  beck: {
    course: [{ z: 550, d: 112 }, { z: 526, d: 100 }, { z: 512, d: 86 }, { z: 503, d: 77 }, { z: 492, d: 68 }, { z: 478, d: 72 }],
    tarn: { z: 478, d: 72, r: 7 },
    w: 2.6, // half-width of the channel
  },
};

const wallX = (side, z) => edges(z)[side < 0 ? 0 : 1];
/** Where segment p-q meets segment r-s, if it does. */
function meet(p, q, r, s) {
  const d = (q.x - p.x) * (s.z - r.z) - (q.z - p.z) * (s.x - r.x);
  if (Math.abs(d) < 1e-9) return null;
  const t = ((r.x - p.x) * (s.z - r.z) - (r.z - p.z) * (s.x - r.x)) / d;
  const u = ((r.x - p.x) * (q.z - p.z) - (r.z - p.z) * (q.x - p.x)) / d;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t, t, u } : null;
}

function buildPass(id, name, faction, s) {
  const side = /** @type {-1|1} */ (s);
  const pt = (q) => ({ x: wallX(side, s * q.z) + side * q.d, z: s * q.z, r: q.r || 0, w: q.w || PASS_HALF, name: q.name });
  const main = PASS_PLAN.main.map(pt);
  const spur = [main[PASS_PLAN.from], ...PASS_PLAN.spur.map(pt)];
  /** @type {{ax:number,az:number,bx:number,bz:number,s0:number,len:number,h0:number,h1:number,w0:number,w1:number,spur:boolean,ledge:string|null}[]} */
  const segs = [];
  let len = 0;
  for (let i = 1; i < main.length; i++) len += Math.hypot(main[i].x - main[i - 1].x, main[i].z - main[i - 1].z);
  // height along the main trail eases in at the foot and levels out at the top
  const hMain = (u) => 1.2 + (PASS_SUMMIT_H - 1.2) * (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u)) ;
  const mainS = [0], mainH = [hMain(0)];
  let acc = 0;
  for (let i = 1; i < main.length; i++) {
    const a = main[i - 1], b = main[i], l = Math.hypot(b.x - a.x, b.z - a.z);
    segs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, s0: acc, len: l, h0: hMain(acc / len), h1: hMain((acc + l) / len), w0: a.w, w1: b.w, spur: false, ledge: null });
    acc += l;
    mainS.push(acc); mainH.push(hMain(acc / len));
  }
  let sl = 0;
  for (let i = 1; i < spur.length; i++) sl += Math.hypot(spur[i].x - spur[i - 1].x, spur[i].z - spur[i - 1].z);
  const fromS = mainS[PASS_PLAN.from];
  const hFrom = mainH[PASS_PLAN.from];
  const spurS = [fromS], spurH = [hFrom];
  acc = 0;
  for (let i = 1; i < spur.length; i++) {
    const a = spur[i - 1], b = spur[i], l = Math.hypot(b.x - a.x, b.z - a.z);
    const k0 = acc / sl, k1 = (acc + l) / sl;
    segs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, s0: fromS + acc, len: l, h0: hFrom + (PASS_LOOKOUT_H - hFrom) * k0, h1: hFrom + (PASS_LOOKOUT_H - hFrom) * k1, w0: a.w, w1: b.w, spur: true, ledge: null });
    acc += l;
    spurS.push(fromS + acc); spurH.push(hFrom + (PASS_LOOKOUT_H - hFrom) * (acc / sl));
  }
  // the side ledges, the next tier down
  /** @type {{name:string, stretch:string, x:number, z:number, r:number, h:number, length:number}[]} */
  const ledges = [];
  /** @type {any[]} */
  const ledgePts = [];
  for (const L of PASS_PLAN.ledges) {
    const start = 'main' in L.at ? main[/** @type {number} */ (L.at.main)] : spur[/** @type {number} */ (L.at.spur)];
    const s0 = 'main' in L.at ? mainS[/** @type {number} */ (L.at.main)] : spurS[/** @type {number} */ (L.at.spur)];
    const h0 = 'main' in L.at ? mainH[/** @type {number} */ (L.at.main)] : spurH[/** @type {number} */ (L.at.spur)];
    const pts = [start, ...L.pts.map(pt)];
    let ll = 0;
    for (let i = 1; i < pts.length; i++) ll += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], l = Math.hypot(b.x - a.x, b.z - a.z);
      segs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, s0: s0 + acc, len: l, h0: h0 + (L.rise * acc) / ll, h1: h0 + (L.rise * (acc + l)) / ll, w0: i === 1 ? pts[1].w : a.w, w1: b.w, spur: !('main' in L.at), ledge: L.name });
      acc += l;
    }
    const end = pts[pts.length - 1];
    end.name = L.name;
    ledgePts.push(end);
    ledges.push({ name: L.name, stretch: L.stretch, x: Math.round(end.x * 10) / 10, z: end.z, r: end.r, h: Math.round((h0 + L.rise) * 10) / 10, length: Math.round(ll) });
  }
  const pts = [...main, ...spur.slice(1), ...ledgePts];
  /** @type {Record<string, {x:number,z:number,r:number,tier:number}>} */
  const named = {};
  for (const p of pts) if (p.name) named[p.name] = { x: Math.round(p.x * 10) / 10, z: p.z, r: p.r, tier: p.name === 'lookout' ? 1 : ledgePts.includes(p) ? 2 : 0 };
  // the beck: its course, where it crosses the main trail, and the footbridge there
  const B = PASS_PLAN.beck;
  const course = B.course.map(pt);
  /** @type {{x:number,z:number,dx:number,dz:number,len:number}|null} */
  let bridge = null;
  for (let i = 1; i < course.length && !bridge; i++) {
    for (const g of segs) {
      if (g.spur || g.ledge) continue;
      const m = meet(course[i - 1], course[i], { x: g.ax, z: g.az }, { x: g.bx, z: g.bz });
      if (m) { bridge = { x: Math.round(m.x * 10) / 10, z: Math.round(m.z * 10) / 10, dx: (g.bx - g.ax) / g.len, dz: (g.bz - g.az) / g.len, len: B.w * 2 + 3 }; break; }
    }
  }
  const tarn = pt(B.tarn);
  const beck = { course: course.map((p) => ({ x: Math.round(p.x * 10) / 10, z: p.z })), w: B.w, tarn: { x: Math.round(tarn.x * 10) / 10, z: tarn.z, r: tarn.r }, bridge, feature: faction === WITCH ? 'waterfall' : 'frozen pool' };
  const pad = 40;
  const all = [...pts, ...course];
  const box = {
    x0: Math.min(...all.map((p) => p.x)) - pad, x1: Math.max(...all.map((p) => p.x)) + pad,
    z0: Math.min(...all.map((p) => p.z)) - pad, z1: Math.max(...all.map((p) => p.z)) + pad,
  };
  const landings = pts.filter((p) => p.r > 0);
  return { id, name, snowName: name.replace(' Pass', ' Snows'), faction, side, segs, landings, named, ledges, beck, box, length: len, spurLength: sl, /** scratch for passAt: each segment's distance and height */ ds: new Float64Array(segs.length * 2) };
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
 *   ledge  the side ledge's name when on one (null on the main trail and spur)
 * reach is how far past the trail still counts (the mountainside asks further).
 * @returns {{pass:any, d:number, s:number, climb:number, h:number, spur:boolean, ledge:string|null}|null}
 */
export function passAt(x, z, reach = 36) {
  const more = Math.max(0, reach - 36);
  for (const P of PASSES) {
    const b = P.box;
    if (x < b.x0 - more || x > b.x1 + more || z < b.z0 - more || z > b.z1 + more) continue;
    // the edge wanders a little, so the trail never reads as a ruled ribbon
    const wob = 0.8 * Math.sin(x * 0.29 + z * 0.13) + 0.6 * Math.sin(z * 0.37 - x * 0.11);
    const ds = P.ds;
    let best = Infinity, bs = 0, bh = 0, bspur = false, bledge = null;
    for (let i = 0; i < P.segs.length; i++) {
      const g = P.segs[i], vx = g.bx - g.ax, vz = g.bz - g.az;
      const t = Math.max(0, Math.min(1, ((x - g.ax) * vx + (z - g.az) * vz) / (g.len * g.len)));
      const px = g.ax + vx * t, pz = g.az + vz * t;
      const d = Math.hypot(x - px, z - pz) - (g.w0 + (g.w1 - g.w0) * t) + wob;
      ds[i * 2] = d; ds[i * 2 + 1] = g.h0 + (g.h1 - g.h0) * t;
      if (d < best) { best = d; bs = g.s0 + g.len * t; bspur = g.spur; bledge = g.ledge; }
    }
    // where two paths part, the ground eases from one's height to the other's
    let wt = 0;
    for (let i = 0; i < ds.length; i += 2) { const k = Math.exp((best - ds[i]) / 2.5); wt += k; bh += k * ds[i + 1]; }
    bh /= wt;
    for (const L of P.landings) {
      const d = Math.hypot(x - L.x, z - L.z) - L.r + wob;
      if (d < best) best = d; // a landing keeps the trail's height and place
    }
    if (best > reach) continue;
    return { pass: P, d: best, s: bs, climb: Math.max(0, Math.min(1, (bh - 1.2) / (PASS_SUMMIT_H - 1.2))), h: bh, spur: bspur, ledge: bledge };
  }
  return null;
}

/**
 * Depth of a pass beck at (x, z): 0 on dry ground, up to 1 mid-channel
 * (the tarn it sinks into counts too).
 */
export function beckAt(x, z) {
  for (const P of PASSES) {
    const b = P.box, B = P.beck;
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
    let d = 0;
    for (let i = 1; i < B.course.length; i++) {
      const a = B.course[i - 1], c = B.course[i], vx = c.x - a.x, vz = c.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz)));
      const dd = Math.hypot(x - a.x - vx * t, z - a.z - vz * t);
      if (dd < B.w) d = Math.max(d, 1 - dd / B.w);
    }
    const dt = Math.hypot(x - B.tarn.x, z - B.tarn.z);
    if (dt < B.tarn.r) d = Math.max(d, 1 - dt / B.tarn.r);
    return d;
  }
  return 0;
}

/** On a beck's footbridge (2.4 m wide, along the trail)? */
export function onBeckBridge(x, z) {
  for (const P of PASSES) {
    const g = P.beck.bridge;
    if (!g) continue;
    const rx = x - g.x, rz = z - g.z, along = rx * g.dx + rz * g.dz, across = -rx * g.dz + rz * g.dx;
    if (Math.abs(along) < g.len / 2 + 0.5 && Math.abs(across) < 1.2) return true;
  }
  return false;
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
  const P = passAt(x, z, 80);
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

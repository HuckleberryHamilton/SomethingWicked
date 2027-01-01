// @ts-check
// Named regions, biomes and rivers. Pure functions of (x, z) with no seed, so
// the sim, the world generator, the renderer, the maps and the area banner
// all agree on where the Mirefen ends and Crookback Tors begins.
//
// A region is an anchor point with a biome. Ground belongs to the nearest
// anchor, measured through a gentle warp so borders wander instead of
// running in straight Voronoi lines. Hinterland lobes are always their own
// region, whatever the anchors say.
import { VALLEY, WITCH, HUNTER } from './constants.js';
import { centerX, coreHalf, LOBES, hinterlandAt, edges, outsideCore, passAt, flankOf, FLANKS, PASSES, SNOWLINE } from './shape.js';

/**
 * Biomes set the ground palette, the props, the shape of the land and the
 * monsters that like it there.
 * @type {Record<string, {ground:string, ground2:string, rough:number, hills:number, flat?:number, fog?:string, mote?:number[]}>}
 */
export const BIOMES = {
  meadow: { ground: '#5f9e4f', ground2: '#86b15a', rough: 0.7, hills: 0.8 },
  farmland: { ground: '#9aa24e', ground2: '#c0a55a', rough: 0.6, hills: 0.7 },
  forest: { ground: '#4a7d3f', ground2: '#3b6a3a', rough: 0.9, hills: 1.0, fog: '#7f9a8c' },
  pinewood: { ground: '#4f6b3c', ground2: '#5f5a3a', rough: 1.0, hills: 1.2, fog: '#7c8c90' },
  marsh: { ground: '#56704a', ground2: '#6d7a4a', rough: 0.25, hills: 0.15, flat: 0.35, fog: '#8a9a90', mote: [0.75, 1, 0.55] },
  tors: { ground: '#7d8452', ground2: '#8f8a6a', rough: 1.5, hills: 2.2 },
  heath: { ground: '#8a6f5a', ground2: '#9c7a8a', rough: 1.1, hills: 1.4, fog: '#a8949a' },
  crags: { ground: '#8a7a5e', ground2: '#9a9080', rough: 1.7, hills: 2.4, fog: '#a89c88' },
  ashen: { ground: '#6c6673', ground2: '#5a5258', rough: 1.9, hills: 1.3, fog: '#4c4552', mote: [1, 0.55, 0.3] },
  ridge: { ground: '#5e5866', ground2: '#77706a', rough: 2.2, hills: 2.0, fog: '#554c5a', mote: [1, 0.55, 0.3] },
  hollows: { ground: '#4d7c5a', ground2: '#3f6f60', rough: 1.4, hills: 1.3, fog: '#6f8f86', mote: [0.6, 1, 0.8] },
  reach: { ground: '#9a7a52', ground2: '#8a6a50', rough: 1.5, hills: 1.5, fog: '#b09676' },
  // rev10: the snow on the high passes
  alpine: { ground: '#dfe5ea', ground2: '#c3ccd6', rough: 1.2, hills: 1.0, fog: '#c8d2dc', mote: [0.9, 0.95, 1] },
};

/** @param {number} k fraction of the half-width (−1 west wall, +1 east wall) */
const at = (z, k) => ({ x: centerX(z) + k * coreHalf(z), z });

/**
 * Region anchors, witch haven (−z) to hunter haven (+z).
 * @type {{id:string, name:string, biome:string, side:'witch'|'hunter'|null, x:number, z:number, line:string}[]}
 */
export const REGIONS = [
  // ── the witch haven ──
  { id: 'hollowmere', name: 'Hollowmere', biome: 'meadow', side: WITCH, ...at(-560, 0), line: 'Home. The hearth never goes out.' },
  { id: 'thistle', name: 'Thistle Copse', biome: 'forest', side: WITCH, ...at(-470, -0.55), line: 'Old hazel and nettle; gorblets nest in the roots.' },
  { id: 'candlewick', name: 'Candlewick Meadow', biome: 'meadow', side: WITCH, ...at(-520, 0.95), line: 'Wildflowers, bees, and a stone that hums at dusk.' },
  { id: 'willowbrook', name: 'Willowbrook', biome: 'meadow', side: WITCH, ...at(-440, 0.35), line: 'Where the brook bends before the frontier.' },
  // ── the witch frontier ──
  { id: 'bramblewood', name: 'Bramblewood', biome: 'forest', side: WITCH, ...at(-350, -0.35), line: 'Thorn and shadow. The wolves know every path.' },
  { id: 'mirefen', name: 'The Mirefen', biome: 'marsh', side: WITCH, ...at(-235, 0.55), line: 'Black water and will-o’-wisps. Wade slowly.' },
  { id: 'crookback', name: 'Crookback Tors', biome: 'tors', side: WITCH, ...at(-150, -0.15), line: 'Broken hills where the witches keep watch.' },
  { id: 'saltmarsh', name: 'Rook’s Fen', biome: 'marsh', side: WITCH, ...at(-300, 0.15), line: 'Reeds taller than a man, and rooks above them.' },
  // ── the contested middle ──
  { id: 'ashenwaste', name: 'The Ashen Waste', biome: 'ashen', side: null, ...at(0, 0.1), line: 'Nothing grows here but the dead.' },
  { id: 'gallowsridge', name: 'Gallows Ridge', biome: 'ridge', side: null, ...at(-60, -0.55), line: 'Spires of black stone over the Warren.' },
  { id: 'emberfield', name: 'The Emberfield', biome: 'ashen', side: null, ...at(70, 0.5), line: 'The ground is warm. Do not ask why.' },
  // ── the hunter frontier ──
  { id: 'gibbetmoor', name: 'Gibbet Moor', biome: 'heath', side: HUNTER, ...at(150, 0.2), line: 'Heather, gallows and a wind that never stops.' },
  { id: 'ironcrag', name: 'Ironcrag Heights', biome: 'crags', side: HUNTER, ...at(215, -0.6), line: 'Iron in the stone and wolves in the clefts.' },
  { id: 'blackpine', name: 'Blackpine Wood', biome: 'pinewood', side: HUNTER, ...at(335, -0.2), line: 'Pine needles muffle every step. Every step.' },
  { id: 'harrowdown', name: 'Harrow Down', biome: 'heath', side: HUNTER, ...at(300, 0.45), line: 'The hunters’ old proving ground.' },
  // ── the hunter haven ──
  { id: 'gallowford', name: 'Gallowford', biome: 'farmland', side: HUNTER, ...at(560, 0), line: 'Home. Smoke from the lodge and bread in the oven.' },
  { id: 'tallow', name: 'Tallow Downs', biome: 'meadow', side: HUNTER, ...at(505, -0.95), line: 'Sheep, chalk and long views.' },
  { id: 'orchard', name: 'Harrow Orchard', biome: 'forest', side: HUNTER, ...at(470, 0.55), line: 'Apples, and gorblets stealing them.' },
  { id: 'millbrook', name: 'Millbrook', biome: 'farmland', side: HUNTER, ...at(440, -0.3), line: 'The mill wheel turns all night.' },
];

/** Hinterland lobes are regions of their own. */
export const HINTER_REGIONS = {
  witch: { id: 'hollows', name: 'The Hagmoss Hollows', biome: 'hollows', side: WITCH, line: 'Warded country. Only witches walk here.' },
  hunter: { id: 'reach', name: 'The Gallow Reach', biome: 'reach', side: HUNTER, line: 'Warded country. Only hunters walk here.' },
};

/**
 * rev10 ground past the old walls: the two flanks of the wider middle, and
 * each pass (crags low down, snow from the snowline up). These only ever
 * name ground outside the old outline, so nothing the generator placed
 * changes region.
 */
export const FLANK_REGIONS = Object.fromEntries(FLANKS.map((F) => [F.id, { id: F.id, name: F.name, biome: F.biome, side: null, line: F.side < 0 ? 'A shelf of cinders under the west wall. Cave mouths on either hand.' : 'The ground smoulders here. Cave mouths on either hand.' }]));
export const PASS_REGIONS = Object.fromEntries(PASSES.flatMap((P) => [
  [P.id, { id: P.id, name: P.name, biome: 'crags', side: P.faction, line: 'A trail cut into the mountain. It only gets colder.' }],
  [P.id + '_snow', { id: P.id + '_snow', name: P.snowName, biome: 'alpine', side: P.faction, line: 'Snow, wind, and the whole valley below.' }],
]));

export const REGION_BY_ID = Object.fromEntries([...REGIONS, ...Object.values(HINTER_REGIONS), ...Object.values(FLANK_REGIONS), ...Object.values(PASS_REGIONS)].map((r) => [r.id, r]));

/** Region pair for ground past the old walls, or null for the old valley. */
function outerPair(x, z, core) {
  const oc = outsideCore(x, z);
  if (oc <= 0) return null;
  const P = passAt(x, z, 80);
  if (P && P.d < Math.max(30, oc)) {
    const lo = PASS_REGIONS[P.pass.id], hi = PASS_REGIONS[P.pass.id + '_snow'];
    const k = Math.max(0, Math.min(1, (P.climb - (SNOWLINE - 0.07)) / 0.14));
    return k < 0.5 ? { a: lo, b: hi, t: k } : { a: hi, b: lo, t: 1 - k };
  }
  const F = flankOf(x, z);
  if (F) {
    const c = core();
    return { a: FLANK_REGIONS[F.id], b: c.a, t: 0.5 * Math.max(0, 1 - oc / 12) };
  }
  return null;
}

// cheap smooth warp so region borders meander
const warpX = (x, z) => x + 14 * Math.sin(z * 0.031 + 1.7) + 8 * Math.sin(x * 0.05 + z * 0.02);
const warpZ = (x, z) => z + 12 * Math.sin(x * 0.027 + 0.3) + 6 * Math.sin(z * 0.045 - x * 0.01);

/**
 * The two nearest regions and how far into the border between them (x, z)
 * lies: t = 0 deep in `a`, 0.5 on the line.
 */
export function regionPair(x, z) {
  const hl = hinterlandAt(x, z);
  if (hl) { const r = HINTER_REGIONS[hl]; return { a: r, b: r, t: 0 }; }
  return outerPair(x, z, () => regionPairCore(x, z)) || regionPairCore(x, z);
}

/** The old valley's regions only (what the world generator sees). */
export function regionPairCore(x, z) {
  const hl = hinterlandAt(x, z);
  if (hl) { const r = HINTER_REGIONS[hl]; return { a: r, b: r, t: 0 }; }
  const wx = warpX(x, z), wz = warpZ(x, z);
  let a = REGIONS[0], b = REGIONS[0], da = Infinity, db = Infinity;
  for (const r of REGIONS) {
    // z distances count a little more: the valley is long and narrow
    const dx = (wx - r.x) * 0.85, dz = wz - r.z;
    const d = dx * dx + dz * dz;
    if (d < da) { db = da; b = a; da = d; a = r; } else if (d < db) { db = d; b = r; }
  }
  const ra = Math.sqrt(da), rb = Math.sqrt(db);
  // 0 at the anchor side, 0.5 at the bisector; blend over ~18 m
  const t = 0.5 * Math.max(0, 1 - (rb - ra) / 18);
  return { a, b, t };
}

/** The region (x, z) belongs to. */
export function regionAt(x, z) { return regionPair(x, z).a; }
export const biomeAt = (x, z) => BIOMES[regionAt(x, z).biome];

// ── rivers ─────────────────────────────────────────────────────────────
/**
 * Rivers run across the valley, wall to wall. Anyone can wade them, slowly;
 * the road crosses on a bridge. Brooks are narrow and quick to ford.
 * z(x) = z0 + amp·sin(k·x + ph) + amp2·sin(k2·x)
 */
export const RIVERS = [
  { id: 'willow', name: 'Willow Brook', z0: -455, amp: 9, k: 0.031, ph: 0.4, amp2: 4, k2: 0.083, w: 2.2 },
  { id: 'mire', name: 'The Mire', z0: -290, amp: 16, k: 0.022, ph: 1.9, amp2: 6, k2: 0.061, w: 4.6 },
  { id: 'gallowrun', name: 'The Gallowrun', z0: 285, amp: 15, k: 0.024, ph: 0.2, amp2: 6, k2: 0.057, w: 4.4 },
  { id: 'mill', name: 'Millbrook Race', z0: 448, amp: 8, k: 0.034, ph: 2.6, amp2: 3, k2: 0.091, w: 2.0 },
];

export const riverZ = (R, x) => R.z0 + R.amp * Math.sin(R.k * x + R.ph) + R.amp2 * Math.sin(R.k2 * x);

/**
 * How deep in a river (x, z) is: 0 on dry land, rising to 1 mid-channel.
 * The z-distance is a fine stand-in for the true distance: these rivers
 * bend gently.
 */
export function riverDepth(x, z) {
  let best = 0;
  for (const R of RIVERS) {
    if (Math.abs(z - R.z0) > R.amp + R.amp2 + R.w + 2) continue;
    const d = Math.abs(z - riverZ(R, x));
    if (d < R.w) best = Math.max(best, 1 - d / R.w);
  }
  return best;
}

/** The river at (x, z), if any. */
export function riverAt(x, z) {
  for (const R of RIVERS) if (Math.abs(z - riverZ(R, x)) < R.w) return R;
  return null;
}

/** Where the road crosses each river: a bridge. */
export function bridgeOf(R, roadX) {
  // the road wanders, so walk along it until it meets the river
  let z = R.z0;
  for (let i = 0; i < 6; i++) z = riverZ(R, roadX(z));
  const x = roadX(z);
  return { x, z, river: R, len: R.w * 2 + 3, rot: Math.atan2(riverZ(R, x + 1) - riverZ(R, x - 1), 2) };
}

/** Is (x, z) on a bridge deck? Bridges are 4 m wide. */
export function onBridge(bridges, x, z) {
  for (const b of bridges) {
    if (Math.abs(z - b.z) > b.len) continue;
    // bridge runs along z (the road), perpendicular to the river
    if (Math.abs(x - b.x) < 2.2 && Math.abs(z - b.z) < b.len / 2) return true;
  }
  return false;
}

/** Band label for the banner, relative to the viewer. */
export function bandOf(z) {
  const a = Math.abs(z);
  return a >= VALLEY.havenEdge ? 'haven' : a >= VALLEY.frontierEdge ? 'frontier' : 'contested';
}

/** Sanity helper for tests: every anchor is inside the valley. */
export function anchorsInside() {
  return REGIONS.every((r) => { const [l, rr] = edges(r.z); return r.x > l && r.x < rr; });
}

void LOBES;

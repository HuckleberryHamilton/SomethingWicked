// @ts-check
// Deterministic valley layout. Client and server call buildWorld(seed) and get
// the same props, resource nodes, monster spawns, towns, landmarks, lairs,
// camps, waystones, rivers, bridges, rock blockers, delve sites and
// objectives, so only dynamic state goes over the wire.
import { RNG, fbm, vnoise, hash2 } from './rng.js';
import { VALLEY, TOWN_Z, WITCH, HUNTER } from './constants.js';
import { zoneAt, levelAt } from './zones.js';
import { centerX, coreHalf, edges, outsideCore, outsideWide, passAt, smooth, LOBES, HINTERLANDS, hinterlandAt, lobeAt } from './shape.js';
import { LAIR_KINDS } from './data/lairs.js';
import { BIOMES, REGIONS, HINTER_REGIONS, regionPair, regionPairCore, RIVERS, riverZ, bridgeOf } from './regions.js';
import { giantSizes, coreOf, widthOf, SOLID_GAP, SOLID_CORE, GIANT_MIN, GIANTS } from './scenery.js';
import { FLANKS, PASSES, flankAt, flankOf, edgesWide, outsideWide as outsideWideG, wallSideX, beckAt } from './shape.js';
import { buildCaves, dressOf } from './caves.js';
import { dressPasses } from './passworld.js';

/** Winding road from haven to haven, following the valley's spine. */
export const roadX = (z) => {
  // straight through the towns, then a long lazy meander with a few tight
  // bends, never more than about half-way to the walls
  const calm = smooth(39, 90, Math.abs(Math.abs(z) - TOWN_Z));
  const wind = 14 * Math.sin(z * 0.0105 + 0.4) + 7 * Math.sin(z * 0.023 + 1.3) + 2.5 * Math.sin(z * 0.061);
  const lim = coreHalf(z) * 0.5;
  return centerX(z) + calm * Math.max(-lim, Math.min(lim, wind));
};

/** Signed side of the valley a faction calls home (−1 witch, +1 hunter). */
export const sideOf = (f) => (f === WITCH ? -1 : 1);

const cx = (z) => Math.round(centerX(z) * 10) / 10;

export const WARREN = { x: cx(36) - 60, z: 36, r: 9, name: 'The Gorb Warren' };

export const SHRINES = [
  { id: 0, name: 'Thornwatch', x: cx(-69) - 42, z: -69 },
  { id: 1, name: 'Ashen Heart', x: cx(-3) + 60, z: -3 },
  { id: 2, name: 'Moonfall', x: cx(69) + 39, z: 69 },
];

const BZ = VALLEY.frontierEdge + 18;
export const BASTIONS = [
  { faction: WITCH, name: 'Hollowmere Ward', x: cx(-BZ), z: -BZ },
  { faction: HUNTER, name: 'Gallowford Watchfire', x: cx(BZ), z: BZ },
];

/** Hinterland camps: warded rest stops that bank your bag like home does. */
export const CAMPS = HINTERLANDS.map((H) => {
  const z = Math.round(H.z);
  const x = Math.round(centerX(z) + H.side * (coreHalf(z) + lobeAt(H, z) * 0.45));
  return { faction: H.faction, name: H.faction === WITCH ? 'Hagmoss Camp' : 'Reachwatch Camp', x, z, r: 9 };
});

/** Where the road crosses each river. */
export const BRIDGES = RIVERS.map((R) => bridgeOf(R, roadX));

/** Water surface height (rivers and marsh pools share one level). */
export const WATER_Y = -0.55;
/** Bridge deck height above the water. */
export const DECK_Y = 0.45;

/** @param {'witch'|'hunter'} f */
export function townOf(f) {
  const s = sideOf(f);
  const cz = s * TOWN_Z;
  const x0 = Math.round(centerX(cz));
  const plots = [];
  for (const px of [-18, -10.5, 10.5, 18]) {
    for (const dz of [-16, -6, 6, 16]) {
      plots.push({ x: x0 + px, z: cz + dz, rot: px < 0 ? Math.PI / 2 : -Math.PI / 2 });
    }
  }
  return {
    faction: f,
    x: x0,
    z: cz,
    hearth: { x: x0, z: cz },
    bench: { x: x0 + 4.5, z: cz - s * 4 },
    memorial: { x: x0 - 4.5, z: cz - s * 4 },
    board: { x: x0 + 2.5, z: cz - s * 7.5 },
    plots,
  };
}

/**
 * Waystones: fast travel inside your own warded country. The hearth is
 * always known; the rest are found by walking up to them.
 * @returns {{id:number, faction:'witch'|'hunter', name:string, x:number, z:number, hearth?:boolean}[]}
 */
export function waystones() {
  const out = [];
  const names = {
    witch: ['Hollowmere Hearth', 'Hollowmere Gate', 'Witchwood Crossing', 'Hagmoss Camp', 'Thornwatch Steps', 'Candlewick Stone', 'Mirefen Ferry', 'Hollowmere Mill'],
    hunter: ['Gallowford Hearth', 'Gallowford Gate', 'Moorcross', 'Reachwatch Camp', 'Gibbet Steps', 'Tallow Stone', 'Ironcrag Stair', 'Gallowford Mill'],
  };
  for (const f of /** @type {('witch'|'hunter')[]} */ ([WITCH, HUNTER])) {
    const s = sideOf(f);
    const t = townOf(f);
    const camp = CAMPS.find((c) => c.faction === f);
    const meadow = LOBES.find((L) => L.side === -s && Math.sign(L.z) === s && !L.faction && Math.abs(L.z) > VALLEY.havenEdge);
    const cove = LOBES.find((L) => Math.sign(L.z) === s && !L.faction && Math.abs(L.z) > VALLEY.frontierEdge && Math.abs(L.z) < VALLEY.havenEdge);
    const lobePt = (L, k) => ({ x: centerX(L.z) + L.side * (coreHalf(L.z) + L.w * k), z: L.z });
    const pts = [
      { x: t.hearth.x, z: t.hearth.z, hearth: true },
      { x: roadX(s * 426) + 6, z: s * 426 },
      { x: roadX(s * 316) - 6, z: s * 316 },
      camp ? { x: camp.x + 1, z: camp.z - 6.5 } : null,
      { x: roadX(s * 168) + 6, z: s * 168 },
      meadow ? lobePt(meadow, 0.35) : null,
      cove ? lobePt(cove, 0.2) : null,
      { x: roadX(s * 498) - 7, z: s * 498 },
    ];
    pts.forEach((p, i) => {
      if (!p) return;
      out.push({ id: out.length, faction: f, name: names[f][i], x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10, hearth: !!p.hearth });
    });
  }
  return out;
}

const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Terrain functions for a seed: ground height (what the terrain mesh shows),
 * walk height (bridges included), water depth, and biome blend.
 * @param {number} seed
 */
export function makeTerrain(seed) {
  const towns = [townOf(WITCH), townOf(HUNTER)];
  /** fixed places that must stay dry whatever the seed's pools do */
  const dry = [...waystones().map((w) => ({ x: w.x, z: w.z, r: 0 })), ...CAMPS.map((c) => ({ x: c.x, z: c.z, r: c.r }))];
  /** Marsh pools: dark water where the noise dips, inside marsh country. */
  function poolDepth(x, z, rp) {
    const wa = rp.a.biome === 'marsh' ? 1 - 2 * rp.t : rp.b.biome === 'marsh' ? 2 * rp.t - 1 : 0;
    if (wa <= 0) return 0;
    const n = fbm(x * 0.042, z * 0.042, seed + 21, 2);
    let d = Math.max(0, Math.min(1, (n - 0.55) / 0.07)) * Math.min(1, wa * 1.6);
    if (d > 0) for (const s of dry) { const k = Math.hypot(x - s.x, z - s.z) - (s.r || 0); if (k < 10) d *= Math.max(0, (k - 4) / 6); }
    return d;
  }
  /** 0 on dry ground, up to 1 mid-channel. Rivers and pools. */
  function waterAt(x, z) {
    if (Math.abs(x) > 1000) return 0;
    let d = 0;
    for (const R of RIVERS) {
      if (Math.abs(z - R.z0) > R.amp + R.amp2 + R.w + 2) continue;
      const dd = Math.abs(z - riverZ(R, x));
      if (dd < R.w) d = Math.max(d, 1 - dd / R.w);
    }
    if (d < 1) d = Math.max(d, poolDepth(x, z, regionPair(x, z)));
    // rev10: the meltwater becks on the passes (outside the old valley, so
    // nothing generated inside it sees them)
    if (d < 1 && Math.abs(z) > VALLEY.havenEdge && outsideCore(x, z) > 0) d = Math.max(d, beckAt(x, z));
    return d;
  }
  /** Ground height. Walls rise outside the outline. */
  function groundAt(x, z) {
    // delves live far outside the valley on a flat floor
    if (Math.abs(x) > 1000) return 0;
    const zi = zoneAt(z);
    const rp = regionPair(x, z);
    const A = BIOMES[rp.a.biome], B = BIOMES[rp.b.biome];
    const rough = lerp(A.rough, B.rough, rp.t);
    const hills = lerp(A.hills, B.hills, rp.t);
    let h = (fbm(x * 0.06, z * 0.06, seed, 3) - 0.5) * 2.2 * rough
      + (fbm(x * 0.016 + 40, z * 0.016, seed + 5, 2) - 0.5) * 6 * hills; // long rolling hills
    // tors and crags: ridged noise makes knuckled hills and saddles
    const ridgy = (rp.a.biome === 'tors' || rp.a.biome === 'crags' || rp.a.biome === 'ridge' ? 1 - 2 * rp.t : 0) + (rp.b.biome === 'tors' || rp.b.biome === 'crags' || rp.b.biome === 'ridge' ? 2 * rp.t - 1 : 0);
    if (ridgy > 0) {
      const rn = 1 - Math.abs(fbm(x * 0.035, z * 0.035, seed + 31, 3) * 2 - 1);
      h += rn * rn * 7 * Math.min(1, ridgy * 1.5);
    }
    if (zi === 2) h += (vnoise(x * 0.25, z * 0.25, seed + 3) - 0.5) * 0.6; // broken ash
    const flat = lerp(A.flat ?? 1, B.flat ?? 1, rp.t);
    h *= flat;
    // dry land never sinks below the water line (a soft floor, so hollows
    // stay hollows); only rivers and pools, carved below, hold water
    const floor = WATER_Y + 0.45;
    if (h < floor + 0.6) h = floor + 0.6 * Math.exp((h - floor - 0.6) / 0.6);
    // flatten the road, the towns and the camps
    const dr = Math.abs(x - roadX(z));
    if (dr < 5) h *= 0.3 + 0.7 * smooth(0, 5, dr);
    for (const t of towns) {
      const tz = Math.abs(z - t.z), tx = Math.abs(x - t.x);
      if (tz < 30 && tx < 24) h *= 0.25;
      else if (tz < 36 && tx < 30) h *= 0.25 + 0.75 * Math.max((tz - 30) / 6, (tx - 24) / 6, 0);
    }
    for (const c of CAMPS) {
      const d = Math.hypot(x - c.x, z - c.z);
      if (d < c.r + 5) h *= 0.3 + 0.7 * Math.max(0, (d - c.r) / 5);
    }
    // warren pit
    const wd = Math.hypot(x - WARREN.x, z - WARREN.z);
    if (wd < WARREN.r + 2) h -= 1.4 * (1 - Math.max(0, wd - WARREN.r + 2) / 4);
    // river channels with sloping banks
    for (const R of RIVERS) {
      if (Math.abs(z - R.z0) > R.amp + R.amp2 + R.w + 6) continue;
      const dd = Math.abs(z - riverZ(R, x));
      if (dd < R.w + 5) {
        const k = 1 - smooth(R.w * 0.55, R.w + 5, dd);
        h = lerp(h, WATER_Y - 0.9 - R.w * 0.08, k);
      }
    }
    // marsh pools
    const pd = poolDepth(x, z, rp);
    if (pd > 0) h = lerp(h, WATER_Y - 0.7, Math.min(1, pd * 1.4));
    else if (rp.a.biome === 'marsh' && rp.t < 0.25) h = Math.min(h, WATER_Y + 0.35 + Math.abs(h) * 0.2);
    // the walls of the valley (and of the flanks that widen its middle)
    const out = outsideWide(x, z) + 3;
    if (out > 0) {
      const wallK = rp.a.biome === 'crags' || rp.a.biome === 'tors' || rp.a.biome === 'ridge' || rp.a.biome === 'alpine' ? 1.1 : rp.a.biome === 'marsh' ? 0.8 : 1;
      // rev23: the mountains lean back. The camera looks down at about 55
      // degrees from behind the heir, so a wall on its side of them must rise
      // gentler than that or it hides them (and shows its own back): a lip to
      // mark the edge, then a long slope with soft spurs in it
      const spurs = (vnoise(x * 0.11, z * 0.11, seed + 9) - 0.35) * 0.3;
      const wall = (o) => ((o < 2.7 ? 0.35 * Math.pow(o, 1.5) : 1.55 + 0.85 * (o - 2.7)) + spurs * Math.min(o, 16)) * wallK;
      const base = h;
      h += wall(out);
      // a pass is a trail cut into the mountain: its own floor climbing to the
      // summit, with walls rising either side, wherever that is lower
      const P = passAt(x, z, 80);
      if (P) {
        const po = P.d + 3;
        const hp = P.h + base * 0.25 + (fbm(x * 0.11, z * 0.11, seed + 41, 2) - 0.5) * 0.9 + (po > 0 ? wall(po) : 0) - beckAt(x, z) * 0.7;
        if (hp < h) h = hp;
      }
    }
    return h;
  }
  /** Where feet stand: the ground, or a bridge deck over a river. */
  function heightAt(x, z) {
    const g = groundAt(x, z);
    for (const b of BRIDGES) {
      if (Math.abs(z - b.z) < b.len / 2 + 0.5 && Math.abs(x - b.x) < 2.4) return Math.max(g, WATER_Y + DECK_Y + 0.25);
    }
    return g;
  }
  return { groundAt, heightAt, waterAt, poolDepth };
}

/** Back-compat: the plain height function. */
export function makeHeight(seed) { return makeTerrain(seed).heightAt; }

/**
 * Wrap a height function with a tile cache (1 m samples, bilinear), so the
 * renderer can ask for heights hundreds of times a frame cheaply.
 * @param {(x:number,z:number)=>number} fn
 */
export function cachedHeight(fn) {
  const T = 16, N = T + 1;
  /** @type {Map<number, Float32Array>} */
  const tiles = new Map();
  const tile = (ti, tj) => {
    const key = (ti + 4096) * 8192 + (tj + 4096);
    let a = tiles.get(key);
    if (a) return a;
    a = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) a[j * N + i] = fn(ti * T + i, tj * T + j);
    if (tiles.size > 3000) tiles.clear();
    tiles.set(key, a);
    return a;
  };
  return (x, z) => {
    if (Math.abs(x) > 1000) return fn(x, z);
    const ti = Math.floor(x / T), tj = Math.floor(z / T);
    const a = tile(ti, tj);
    const fx = x - ti * T, fz = z - tj * T;
    const i = Math.min(T - 1, Math.floor(fx)), j = Math.min(T - 1, Math.floor(fz));
    const u = fx - i, v = fz - j;
    const h00 = a[j * N + i], h10 = a[j * N + i + 1], h01 = a[(j + 1) * N + i], h11 = a[(j + 1) * N + i + 1];
    return h00 + (h10 - h00) * u + (h01 - h00) * v + (h00 - h10 - h01 + h11) * u * v;
  };
}

/** Grid cells on a home plot (each cell 1 unit). */
export const PLOT_W = 6;
export const PLOT_D = 6;

const LANDMARK_KINDS = [
  { k: 'tree', n: 16, r: 7, kind: 'Grove', zones: [0, 1, 3, 4], names: ['Hagmoss', 'Elderbark', 'Whispering', 'Oakheart', 'Gloaming', 'Rookwood', 'Thistledown', 'Mossback', 'Owlhollow', 'Greenmantle', 'Yewshade', 'Hazelmere', 'Hollin', 'Mistletoe', 'Ladysmock', 'Barrowbeech'] },
  { k: 'ruin', n: 7, r: 6, kind: 'Chapel', zones: [1, 2, 3], names: ['Saint Ivo’s', 'Ashen', 'Forgotten', 'Grey Abbot’s', 'Roofless', 'Bellless', 'Candlemass', 'Pilgrim’s', 'Last Vespers', 'Saint Mab’s', 'Drowned', 'Hollow Saint’s'] },
  { k: 'bones', n: 11, r: 6, kind: 'Bone Field', zones: [1, 2, 3], names: ['Gnawed', 'Gorbfeast', 'Bleached', 'Picked', 'Rattling', 'Old Battle', 'Crow’s', 'Marrow', 'Knucklebone', 'Jawbone'] },
  { k: 'crystal', n: 8, r: 5, kind: 'Glimmer', zones: [1, 2, 3], names: ['Moonseep', 'Starfall', 'Pale', 'Shardmouth', 'Witchlight', 'Cold', 'Singing', 'Frostvein', 'Lantern'] },
  { k: 'menhir', n: 8, r: 5, kind: 'Stones', zones: [0, 1, 2, 3, 4], names: ['Nine Maidens', 'Hob’s', 'Crooked', 'Merry', 'Weeping', 'Hollow', 'Sleeping Giant’s', 'Drover’s', 'Lantern', 'Whistling', 'Fiddler’s', 'Kingstone'] },
  { k: 'mushroom', n: 12, r: 5, kind: 'Fairy Ring', zones: [0, 1, 3, 4], names: ['Puckmoss', 'Dewcap', 'Moonmilk', 'Toadstool', 'Bramblefoot', 'Nettle', 'Hobnail', 'Brightcap', 'Pixie'] },
  { k: 'gibbet', n: 3, r: 4, kind: 'Gibbet', zones: [2, 3], names: ['Black Tom’s', 'Creaking', 'Hangman’s', 'Old Meg’s', 'Three-Rope', 'Crowfeast'] },
  { k: 'well', n: 1, r: 4, kind: 'Well', zones: [0, 1, 3, 4], names: ['Wishing', 'Dry', 'Witch’s', 'Moss', 'Bucketless', 'Old Shepherd’s'] },
];

/** Props each biome scatters, by weight. */
const BIOME_PROPS = {
  meadow: [['tree', 0.24], ['bush', 0.18], ['flowers', 0.3], ['rock', 0.1], ['grass', 0.18]],
  farmland: [['wheat', 0.32], ['hedge', 0.12], ['tree', 0.14], ['flowers', 0.1], ['fence', 0.08], ['haystack', 0.06], ['grass', 0.18]],
  forest: [['tree', 0.52], ['bush', 0.16], ['mushroom', 0.08], ['deadtree', 0.05], ['fern', 0.12], ['rock', 0.07]],
  pinewood: [['pine', 0.58], ['fern', 0.12], ['rock', 0.1], ['deadtree', 0.06], ['mushroom', 0.04], ['bush', 0.1]],
  marsh: [['reeds', 0.42], ['deadtree', 0.16], ['bush', 0.1], ['mushroom', 0.08], ['lily', 0.1], ['rock', 0.04], ['grass', 0.1]],
  tors: [['rock', 0.36], ['heather', 0.2], ['menhir', 0.04], ['bush', 0.12], ['tree', 0.08], ['grass', 0.2]],
  heath: [['heather', 0.42], ['rock', 0.14], ['deadtree', 0.08], ['bush', 0.12], ['pine', 0.06], ['grass', 0.18]],
  crags: [['rock', 0.44], ['pine', 0.18], ['heather', 0.12], ['deadtree', 0.08], ['bush', 0.06], ['grass', 0.12]],
  ashen: [['deadtree', 0.3], ['rock', 0.22], ['ruin', 0.12], ['bones', 0.18], ['crystal', 0.06], ['ember', 0.12]],
  ridge: [['rock', 0.4], ['deadtree', 0.2], ['bones', 0.14], ['crystal', 0.06], ['ember', 0.2]],
  hollows: [['tree', 0.26], ['mushroom', 0.2], ['bigshroom', 0.08], ['rock', 0.12], ['bush', 0.14], ['crystal', 0.06], ['fern', 0.14]],
  reach: [['heather', 0.3], ['pine', 0.18], ['rock', 0.18], ['deadtree', 0.1], ['bush', 0.12], ['grass', 0.12]],
};
/** How thickly a biome is dressed (relative). */
const BIOME_DENSITY = { meadow: 0.8, farmland: 0.9, forest: 1.9, pinewood: 1.8, marsh: 1.1, tors: 0.9, heath: 0.9, crags: 0.9, ashen: 0.8, ridge: 0.8, hollows: 1.4, reach: 1.0 };

/** Monsters that favour a biome, swapped in for a share of the band's spawns. */
const BIOME_MONSTERS = {
  forest: 'thornling', pinewood: 'thornling', hollows: 'thornling',
  marsh: 'bog_wisp',
  ridge: 'skeleton', ashen: 'skeleton',
  crags: 'ashwolf', heath: 'ashwolf',
};
/** Weakest level each biome monster appears at. */
const BIOME_MONSTER_MIN = { thornling: 4, bog_wisp: 7, skeleton: 14, ashwolf: 4 };
/**
 * Later arrivals, by biome: [type, weakest level, pack size]. Rolled from a
 * hash of the spawn's spot, not the world's random stream, so adding them
 * left every spawn point, lair and landmark of the valley where it was.
 * @type {Record<string, [string, number, [number, number]]>}
 */
const BIOME_MONSTERS_2 = {
  meadow: ['bristleback', 3, [1, 2]], farmland: ['bristleback', 3, [1, 2]],
  tors: ['cairn_troll', 12, [1, 1]], crags: ['cairn_troll', 12, [1, 1]],
  hollows: ['carrion_crow', 6, [2, 4]], reach: ['carrion_crow', 6, [2, 4]],
  ashen: ['ghoul', 14, [1, 2]], ridge: ['ghoul', 14, [1, 2]],
};
/** Share of a biome's spawns the later arrivals take. */
const BIOME_MONSTERS_2_SHARE = 0.3;
/**
 * The content pass's arrivals (v0.4), for the country that still had none of
 * its own: [type, weakest level, pack size]. Rolled from a second hash, so
 * again no spawn point moves and the v0.3 arrivals keep their spots.
 * @type {Record<string, [string, number, [number, number]]>}
 */
const BIOME_MONSTERS_3 = {
  marsh: ['greenteeth', 7, [1, 2]],
  heath: ['black_shuck', 9, [1, 1]],
  forest: ['spriggan', 5, [2, 3]], pinewood: ['spriggan', 5, [2, 3]],
};
const BIOME_MONSTERS_3_SHARE = 0.28;

/**
 * Points sampled uniformly over the valley's area, between |z| aMin and aMax
 * on one side (side −1 / +1), or across the signed range when side is 0.
 */
function samplePoint(rng, aMin, aMax, inset, side = 0) {
  const zMin = side < 0 ? -aMax : aMin, zMax = side < 0 ? -aMin : aMax;
  for (let i = 0; i < 40; i++) {
    const z = rng.range(zMin, zMax);
    const x = rng.range(-VALLEY.maxX, VALLEY.maxX);
    if (outsideCore(x, z) < -inset) return { x, z };
  }
  const z = rng.range(zMin, zMax);
  const [l, r] = edges(z);
  return { x: (l + r) / 2, z };
}

/** Blocker cells for quick lookups (16 m). */
const BCELL = 16;
const bkey = (x, z) => (Math.floor(x / BCELL) + 256) * 4096 + (Math.floor(z / BCELL) + 2048);

/** @param {number} seed */
export function buildWorld(seed) {
  const rng = new RNG(seed);
  const terrain = makeTerrain(seed);
  const { groundAt, waterAt } = terrain;
  const heightAt = terrain.heightAt;
  const towns = { witch: townOf(WITCH), hunter: townOf(HUNTER) };
  const ways = waystones();

  /** @type {{x:number,z:number,r:number}[]} */
  const keepOut = [];
  for (const t of Object.values(towns)) keepOut.push({ x: t.x, z: t.z, r: 34 });
  for (const s of SHRINES) keepOut.push({ x: s.x, z: s.z, r: 8 });
  for (const b of BASTIONS) keepOut.push({ x: b.x, z: b.z, r: 8 });
  for (const c of CAMPS) keepOut.push({ x: c.x, z: c.z, r: c.r + 3 });
  for (const w of ways) keepOut.push({ x: w.x, z: w.z, r: 3.5 });
  for (const b of BRIDGES) keepOut.push({ x: b.x, z: b.z, r: b.len / 2 + 2 });
  keepOut.push({ x: WARREN.x, z: WARREN.z, r: WARREN.r + 1 });
  const blocked = (x, z, pad = 0) => {
    if (Math.abs(x - roadX(z)) < 2.6 + pad) return true;
    for (const k of keepOut) if (Math.abs(z - k.z) < k.r + pad && Math.hypot(x - k.x, z - k.z) < k.r + pad) return true;
    return false;
  };
  const wet = (x, z) => waterAt(x, z) > 0.02;
  const H = VALLEY.half;
  const HE = VALLEY.havenEdge, FE = VALLEY.frontierEdge;

  // ── lairs ─────────────────────────────────────────────────────────
  /** @type {{id:number,kind:string,name:string,x:number,z:number,r:number,lvl:number,faction:string,where:string}[]} */
  const lairs = [];
  const usedNames = new Set();
  const lairName = (kind) => {
    const d = LAIR_KINDS[kind];
    for (let i = 0; i < 20; i++) {
      const n = `${rng.pick(d.prefixes)} ${d.name}`;
      if (!usedNames.has(n)) { usedNames.add(n); return n; }
    }
    return `${d.prefixes[0]} ${d.name} ${lairs.length}`;
  };
  const placeLair = (f, where, kinds) => {
    const s = sideOf(f);
    for (let t = 0; t < 600; t++) {
      let p;
      if (where === 'haven') p = samplePoint(rng, HE + 20, H - 30, 16, s);
      else p = samplePoint(rng, FE + 20, HE - 20, 16, s);
      const z = p.z, x = p.x;
      const hl = hinterlandAt(x, z);
      if (where === 'hinterland' && hl !== f) continue;
      if (where === 'frontier' && hl) continue;
      if (blocked(x, z, 12) || wet(x, z)) continue;
      if (lairs.some((l) => Math.hypot(l.x - x, l.z - z) < 60)) continue;
      const lvl = Math.max(3, Math.min(17, Math.round(levelAt(z)) + 2));
      const ok = kinds.filter((k) => (LAIR_KINDS[k].minLvl || 0) <= lvl);
      const kind = ok[lairs.filter((l) => l.faction === f).length % ok.length];
      const lair = { id: lairs.length, kind, name: lairName(kind), x: Math.round(x), z: Math.round(z), r: 8, lvl, faction: f, where };
      lairs.push(lair);
      keepOut.push({ x: lair.x, z: lair.z, r: lair.r + 3 });
      return;
    }
  };
  for (const f of [WITCH, HUNTER]) {
    for (let i = 0; i < 4; i++) placeLair(f, 'haven', ['nest', 'den']);
    for (let i = 0; i < 6; i++) placeLair(f, 'hinterland', ['circle', 'barrow', 'den']);
    for (let i = 0; i < 4; i++) placeLair(f, 'frontier', ['circle', 'nest', 'den']);
  }

  // ── delve sites: where caves, crypts and glades can open ─────────
  /** @type {{id:number,x:number,z:number,side:number}[]} */
  const delveSites = [];
  const addSites = (n, aMin, aMax, side) => {
    let placed = 0;
    for (let t = 0; t < n * 60 && placed < n; t++) {
      const p = samplePoint(rng, aMin, aMax, 12, side);
      if (blocked(p.x, p.z, 10) || wet(p.x, p.z)) continue;
      if (delveSites.some((d) => Math.hypot(d.x - p.x, d.z - p.z) < 45)) continue;
      if (lairs.some((l) => Math.hypot(l.x - p.x, l.z - p.z) < 25)) continue;
      delveSites.push({ id: delveSites.length, x: Math.round(p.x), z: Math.round(p.z), side });
      keepOut.push({ x: p.x, z: p.z, r: 6 });
      placed++;
    }
  };
  for (const s of [-1, 1]) { addSites(5, HE - 120, HE + 60, s); addSites(8, FE + 15, HE - 100, s); }
  addSites(6, 0, FE - 12, 0);

  // ── rock blockers: outcrops and spires that shape the fights ─────
  /** @type {{x:number,z:number,r:number,k:string,s:number,rot:number}[]} */
  const blockers = [];
  const BLOCK_RATE = { tors: 0.9, crags: 1.1, ridge: 1.2, ashen: 0.3, heath: 0.25, forest: 0.12, pinewood: 0.15, hollows: 0.25, reach: 0.4, meadow: 0.06, farmland: 0.03, marsh: 0.04 };
  for (let i = 0; i < 2600 && blockers.length < 520; i++) {
    const { x, z } = samplePoint(rng, -H + 30, H - 30, 9);
    const rp = regionPairCore(x, z);
    const rate = BLOCK_RATE[rp.a.biome] ?? 0.1;
    if (!rng.chance(rate)) continue;
    if (blocked(x, z, 6) || wet(x, z) || waterAt(x + 4, z) > 0 || waterAt(x - 4, z) > 0) continue;
    if (lairs.some((l) => Math.hypot(l.x - x, l.z - z) < l.r + 6)) continue;
    if (delveSites.some((d) => Math.hypot(d.x - x, d.z - z) < 10)) continue;
    const big = rp.a.biome === 'crags' || rp.a.biome === 'ridge' || rp.a.biome === 'tors';
    const r = big ? rng.range(1.6, 3.4) : rng.range(1.1, 2.0);
    if (blockers.some((b) => Math.hypot(b.x - x, b.z - z) < b.r + r + 3.2)) continue;
    const k = rp.a.biome === 'ridge' || (rp.a.biome === 'crags' && rng.chance(0.45)) ? 'spire' : rp.a.biome === 'forest' || rp.a.biome === 'hollows' ? 'oak' : rp.a.biome === 'pinewood' ? 'bigpine' : 'outcrop';
    blockers.push({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, r: Math.round(r * 10) / 10, k, s: rng.range(0.85, 1.25), rot: rng.range(0, 6.28) });
    keepOut.push({ x, z, r: r + 1 });
  }
  // rev12: the cave mouths came later and may stand on an old rock; the rock
  // gives way (filtered after the loop, so every other rock keeps its place)
  const caveNets = buildCaves(seed);
  const caveMouths = caveNets.flatMap((n) => n.mouths);
  for (let i = blockers.length - 1; i >= 0; i--) {
    const b = blockers[i];
    if (caveMouths.some((m) => Math.hypot(b.x - m.x, b.z - m.z) < b.r + MOUTH_ROCK)) blockers.splice(i, 1);
  }
  /** @type {Map<number, any[]>} */
  const bgrid = new Map();
  // each rock goes in only the cells its circle (plus a body's width) touches
  for (const b of blockers) {
    const R = b.r + 1.5;
    for (let cx = Math.floor((b.x - R) / BCELL); cx <= Math.floor((b.x + R) / BCELL); cx++) {
      for (let cz = Math.floor((b.z - R) / BCELL); cz <= Math.floor((b.z + R) / BCELL); cz++) {
        const k = (cx + 256) * 4096 + (cz + 2048);
        let a = bgrid.get(k);
        if (!a) bgrid.set(k, (a = []));
        a.push(b);
      }
    }
  }
  /**
   * Push a circle of radius r at (x, z) out of any blocker. With the step it
   * just took (mx, mz), the push also slides it along the rock's face, so
   * walking straight at a spire walks you around it instead of stopping you.
   * Returns [x, z], or null when nothing was in the way.
   */
  const pushOut = (x, z, r = 0.5, mx = 0, mz = 0) => {
    const a = bgrid.get(bkey(x, z));
    if (!a) return null;
    let moved = false;
    for (const b of a) {
      const dx = x - b.x, dz = z - b.z, min = b.r + r;
      // nearly every rock is clear of you: leave before the square root
      if (dx * dx + dz * dz > min * min * 1.000001) continue;
      const d = Math.hypot(dx, dz);
      if (d >= min) continue;
      const nx = d < 0.001 ? 1 : dx / d, nz = d < 0.001 ? 0 : dz / d;
      x = b.x + nx * min; z = b.z + nz * min;
      const step = Math.hypot(mx, mz);
      if (step > 1e-4) {
        // tangent that agrees with the motion (ties break the same way every time)
        let tx = -nz, tz = nx;
        if (tx * mx + tz * mz < 0 || (Math.abs(tx * mx + tz * mz) < 1e-6 && hash2(Math.round(b.x), Math.round(b.z), 7) < 0.5)) { tx = -tx; tz = -tz; }
        x += tx * step * 0.8; z += tz * step * 0.8;
        // and stay on the outside of the curve
        const ex = x - b.x, ez = z - b.z, e = Math.hypot(ex, ez) || 1;
        if (e < min) { x = b.x + (ex / e) * min; z = b.z + (ez / e) * min; }
      }
      moved = true;
    }
    return moved ? [x, z] : null;
  };

  // ── landmarks: named places worth walking to ─────────────────────
  /** @type {{id:number,x:number,z:number,name:string,k:string}[]} */
  const landmarks = [];
  /** @type {{k:string,x:number,z:number,s:number,r:number,g?:number,hid?:number}[]} */
  const props = [];
  const used = new Map();
  for (let i = 0; i < 136; i++) {
    const def = LANDMARK_KINDS[i % LANDMARK_KINDS.length];
    for (let tries = 0; tries < 50; tries++) {
      const { x, z } = samplePoint(rng, -H + 30, H - 30, def.r + 6);
      if (!def.zones.includes(zoneAt(z)) || blocked(x, z, def.r + 2) || wet(x, z)) continue;
      if (landmarks.some((l) => Math.abs(l.z - z) < 36 && Math.hypot(l.x - x, l.z - z) < 36)) continue;
      const pool = def.names.filter((n) => !used.has(n + def.kind));
      const prefix = pool.length ? rng.pick(pool) : rng.pick(def.names);
      used.set(prefix + def.kind, 1);
      const name = def.kind === 'Glimmer' ? `${prefix} Glimmer` : def.kind === 'Stones' ? `${prefix} Stones` : `${prefix} ${def.kind}`;
      landmarks.push({ id: landmarks.length, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, name, k: def.k });
      keepOut.push({ x, z, r: def.r });
      if (def.k === 'gibbet' || def.k === 'well') props.push({ k: def.k, x, z, s: 1, r: rng.range(0, 6.28) });
      const kind = def.k === 'gibbet' ? 'bones' : def.k === 'well' ? 'flowers' : def.k;
      for (let j = 0; j < def.n; j++) {
        const a = rng.range(0, Math.PI * 2), d = def.k === 'mushroom' ? def.r * rng.range(0.8, 1) : rng.range(def.r * 0.3, def.r);
        props.push({ k: kind, x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, s: rng.range(0.9, 1.5), r: a });
      }
      break;
    }
  }

  // ── decorative props, dressed by biome ────────────────────────────
  const pickProp = (biome) => {
    const table = BIOME_PROPS[biome] || BIOME_PROPS.meadow;
    let r = rng.next(), k = table[0][0];
    for (const [name, w] of table) { if (r < w) { k = name; break; } r -= w; }
    return k;
  };
  // forests grow in clumps: a few seeds, each with a crowd around it
  for (let i = 0; i < 32000 && props.length < 21000; i++) {
    const { x, z } = samplePoint(rng, -H + 2, H - 2, 2);
    if (blocked(x, z, 1)) continue;
    const rp = regionPairCore(x, z);
    const biome = rp.t > 0.35 && rng.chance(rp.t) ? rp.b.biome : rp.a.biome;
    const dens = BIOME_DENSITY[biome] ?? 1;
    if (!rng.chance(Math.min(1, dens * 0.5))) continue;
    const w = waterAt(x, z);
    let k = pickProp(biome);
    if (w > 0.05) { if (biome === 'marsh' && w < 0.7 && rng.chance(0.5)) k = rng.chance(0.6) ? 'reeds' : 'lily'; else continue; }
    if ((k === 'reeds' || k === 'lily') && w <= 0.05 && biome !== 'marsh') k = 'grass';
    props.push({ k, x, z, s: rng.range(0.75, 1.35), r: rng.range(0, Math.PI * 2) });
    // clumps
    if ((k === 'tree' || k === 'pine') && rng.chance(0.55)) {
      for (let j = 0; j < 3; j++) {
        const a = rng.range(0, 6.28), d = rng.range(1.8, 3.6);
        const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
        if (!blocked(px, pz, 1) && !wet(px, pz)) props.push({ k, x: px, z: pz, s: rng.range(0.7, 1.2), r: rng.range(0, 6.28) });
      }
    }
  }
  // reeds along every river bank
  for (const R of RIVERS) {
    for (let x = -VALLEY.maxX; x < VALLEY.maxX; x += 1.3) {
      const zc = riverZ(R, x);
      if (outsideCore(x, zc) > -1) continue;
      for (const sgn of [-1, 1]) {
        if (!rng.chance(0.55)) continue;
        const z = zc + sgn * (R.w + rng.range(-0.6, 1.6));
        if (blocked(x, z, 0.5)) continue;
        props.push({ k: rng.chance(0.75) ? 'reeds' : 'bush', x: x + rng.range(-0.5, 0.5), z, s: rng.range(0.8, 1.3), r: rng.range(0, 6.28) });
      }
    }
  }
  // a thick fringe along the walls
  for (let i = 0; i < 4200; i++) {
    const z = rng.range(-H + 4, H - 4);
    const [l, r] = edges(z);
    const side = rng.chance(0.5) ? -1 : 1;
    const x = side < 0 ? l + rng.range(-5, 6) : r + rng.range(-6, 5);
    if (blocked(x, z, 1) || wet(x, z)) continue;
    const biome = regionPairCore(x, z).a.biome;
    let k = pickProp(biome);
    if (k === 'grass' || k === 'flowers' || k === 'wheat' || k === 'fence' || k === 'lily' || k === 'reeds') k = biome === 'ashen' || biome === 'ridge' ? 'rock' : biome === 'pinewood' || biome === 'crags' ? 'pine' : 'tree';
    props.push({ k, x, z, s: rng.range(0.75, 1.35) * 1.25, r: rng.range(0, Math.PI * 2) });
  }
  // a ring of standing stones around the warren, with an opening facing east
  for (let a = 0; a < 18; a++) {
    const ang = (a / 18) * Math.PI * 2;
    if (Math.abs(Math.atan2(Math.sin(ang), Math.cos(ang))) < 0.55) continue;
    props.push({ k: 'menhir', x: WARREN.x + Math.cos(ang) * (WARREN.r + 0.6), z: WARREN.z + Math.sin(ang) * (WARREN.r + 0.6), s: rng.range(0.9, 1.3), r: ang });
  }

  // ── resource nodes ────────────────────────────────────────────────
  /** @type {{id:number,k:string,x:number,z:number}[]} */
  const nodes = [];
  const addNodes = (count, zMin, zMax, kinds, only) => {
    for (const side of [-1, 1]) {
      let placed = 0;
      for (let tries = 0; placed < count && tries < count * 40; tries++) {
        const p = samplePoint(rng, zMin, zMax, 4, side);
        const x = p.x, z = p.z;
        if (only && only(x, z, side) === false) continue;
        if (blocked(x, z, 1.5) || wet(x, z) || pushOut(x, z, 1.5)) continue;
        if (nodes.some((n) => Math.abs(n.z - z) < 6 && Math.hypot(n.x - x, n.z - z) < 6)) continue;
        // biomes lean their nodes: timber in the woods, ore in the crags, herbs in the fen
        const b = regionPairCore(x, z).a.biome;
        let k = rng.pick(kinds);
        if ((b === 'forest' || b === 'pinewood') && rng.chance(0.35)) k = 'timber';
        else if ((b === 'crags' || b === 'tors' || b === 'ridge') && rng.chance(0.35)) k = kinds.includes('moonshard') && rng.chance(0.3) ? 'moonshard' : 'ore';
        else if ((b === 'marsh' || b === 'hollows') && rng.chance(0.35)) k = 'herb';
        nodes.push({ id: nodes.length, k, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 });
        placed++;
      }
    }
  };
  addNodes(150, HE + 2, H - 8, ['timber', 'timber', 'stone', 'herb', 'herb', 'ore']);
  addNodes(240, FE + 2, HE - 2, ['timber', 'stone', 'herb', 'ore', 'ore']);
  // hinterlands are rich: extra herbs, ore and a little moonshard
  addNodes(58, FE + 8, HE - 8, ['herb', 'ore', 'moonshard', 'timber'], (x, z, side) => hinterlandAt(x, z) === (side < 0 ? WITCH : HUNTER));
  addNodes(66, 4, FE - 2, ['ore', 'moonshard', 'moonshard', 'herb', 'stone']);

  // ── monster spawns ────────────────────────────────────────────────
  /** @type {{id:number,type:string,x:number,z:number,lvl:number,n:number,doorstep?:boolean}[]} */
  const spawns = [];
  const addSpawns = (count, zMin, zMax, table, oneSide = false, only = null) => {
    for (const side of oneSide ? [1] : [-1, 1]) {
      let placed = 0;
      for (let tries = 0; placed < count && tries < count * 50; tries++) {
        const p = samplePoint(rng, zMin, zMax, 5, oneSide ? 0 : side);
        const x = p.x, z = p.z;
        if (only && !only(x, z)) continue;
        if (blocked(x, z, 3) || pushOut(x, z, 2)) continue;
        if (spawns.some((s) => Math.abs(s.z - z) < 12 && Math.hypot(s.x - x, s.z - z) < 12)) continue;
        const roll = rng.next();
        let acc = 0, pick = table[0];
        for (const row of table) {
          acc += row.w;
          if (roll < acc) { pick = row; break; }
        }
        const bonus = hinterlandAt(x, z) ? 1 : 0;
        const lvl = Math.max(1, Math.min(25, Math.round(levelAt(z) + bonus + rng.range(-0.8, 0.8))));
        let type = pick.t, n = rng.int(pick.n[0], pick.n[1]);
        // the land's own creatures take a share of the spawns
        const fav = BIOME_MONSTERS[regionPairCore(x, z).a.biome];
        if (fav && lvl >= (BIOME_MONSTER_MIN[fav] || 1) && rng.chance(0.35)) { type = fav; n = fav === 'skeleton' ? rng.int(2, 3) : rng.int(1, 2); }
        spawns.push({ id: spawns.length, type, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, lvl, n });
        placed++;
      }
    }
  };
  // haven: soft country behind the towns, sharper toward the frontier
  addSpawns(44, 498, H - 8, [{ t: 'gorblet', w: 1, n: [1, 2] }]);
  addSpawns(66, HE + 3, 498, [
    { t: 'gorblet', w: 0.4, n: [1, 2] },
    { t: 'gorb', w: 0.3, n: [1, 1] },
    { t: 'ashwolf', w: 0.3, n: [1, 2] },
  ]);
  // frontier, back half
  addSpawns(100, 240, HE - 3, [
    { t: 'gorb', w: 0.45, n: [1, 2] },
    { t: 'ashwolf', w: 0.35, n: [2, 3] },
    { t: 'gorb_shaman', w: 0.2, n: [1, 1] },
  ]);
  // frontier, front half: brutes start showing up
  addSpawns(92, FE + 3, 240, [
    { t: 'gorb', w: 0.32, n: [1, 2] },
    { t: 'ashwolf', w: 0.25, n: [2, 3] },
    { t: 'gorb_shaman', w: 0.25, n: [1, 1] },
    { t: 'gorb_brute', w: 0.18, n: [1, 1] },
  ]);
  // contested middle, one pass across the whole band
  addSpawns(86, -FE + 4, FE - 4, [
    { t: 'gorb_brute', w: 0.28, n: [1, 1] },
    { t: 'barrow_wight', w: 0.27, n: [1, 2] },
    { t: 'gorb', w: 0.25, n: [2, 3] },
    { t: 'gorb_shaman', w: 0.2, n: [1, 2] },
  ], true);

  // the later arrivals take a share of their biomes' spawns
  for (const s of spawns) {
    const fav = BIOME_MONSTERS_2[regionPairCore(s.x, s.z).a.biome];
    if (!fav || s.lvl < fav[1] || s.type === 'barrow_wight') continue; // wights are few enough already
    const roll = hash2(Math.round(s.x * 10), Math.round(s.z * 10), seed ^ 0x2ea5);
    if (roll >= BIOME_MONSTERS_2_SHARE) continue;
    const [lo, hi] = fav[2];
    s.type = fav[0];
    s.n = lo + Math.floor((roll / BIOME_MONSTERS_2_SHARE) * (hi - lo + 1));
  }
  for (const s of spawns) {
    const fav = BIOME_MONSTERS_3[regionPairCore(s.x, s.z).a.biome];
    if (!fav || s.lvl < fav[1] || s.type === 'barrow_wight') continue;
    const roll = hash2(Math.round(s.x * 10), Math.round(s.z * 10), seed ^ 0x4c07);
    if (roll >= BIOME_MONSTERS_3_SHARE) continue;
    const [lo, hi] = fav[2];
    s.type = fav[0];
    s.n = lo + Math.floor((roll / BIOME_MONSTERS_3_SHARE) * (hi - lo + 1));
  }

  // the doorstep: lone gorblets just past each town, on the frontier side, so
  // a new heir meets a fight within a short walk. Own RNG stream, so adding
  // them leaves every other spawn where it was.
  {
    const drng = new RNG(seed ^ 0x5eed);
    for (const f of /** @type {const} */ ([WITCH, HUNTER])) {
      const t = townOf(f).hearth, out = f === WITCH ? 1 : -1;
      let placed = 0;
      for (let tries = 0; placed < 7 && tries < 800; tries++) {
        const a = drng.range(-1.3, 1.3), r = drng.range(34, 42);
        const x = t.x + Math.sin(a) * r, z = t.z + out * Math.cos(a) * r;
        if (blocked(x, z, 3) || pushOut(x, z, 2)) continue;
        if (spawns.some((s) => Math.hypot(s.x - x, s.z - z) < 9)) continue;
        spawns.push({ id: spawns.length, type: 'gorblet', x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, lvl: 1, n: 1, doorstep: true });
        placed++;
      }
    }
  }

  // named regions for the map and the area banner
  const regions = [
    ...REGIONS.map((r) => ({ id: r.id, name: r.name, x: Math.round(r.x), z: Math.round(r.z), faction: null, biome: r.biome, side: r.side })),
    ...HINTERLANDS.map((L) => {
      const x = centerX(L.z) + L.side * (coreHalf(L.z) + L.w * 0.55);
      const R = HINTER_REGIONS[/** @type {'witch'|'hunter'} */ (L.faction)];
      return { id: R.id, name: R.name, x: Math.round(x), z: L.z, faction: L.faction || null, biome: R.biome, side: L.faction };
    }),
  ];

  const world = {
    seed,
    heightAt,
    groundAt,
    waterAt,
    props,
    nodes,
    spawns,
    towns,
    shrines: SHRINES,
    bastions: BASTIONS,
    warren: WARREN,
    landmarks,
    lairs,
    camps: CAMPS,
    ways,
    regions,
    rivers: RIVERS,
    bridges: BRIDGES,
    blockers,
    pushOut,
    delveSites,
    /** solid giant trunks: [{x, z, r}] */
    trunks: /** @type {{x:number,z:number,r:number}[]} */ ([]),
  };

  // ── the giants of the wood: huge trees, toadstools and boulders ───
  // Worked out last, so they fit around everything else; their trunks join
  // the rocks in the collision grid, for players and monsters alike.
  const giants = giantSizes(world, props, roadX);
  const cutAtMouths = clearCaveMouths(props, giants, caveMouths);
  props.forEach((p, i) => {
    if (giants.m[i] > 1) p.g = Math.round(giants.m[i] * 1000) / 1000;
    if (giants.hidden[i]) p.hid = 1;
  });
  for (const t of giants.trunks) {
    const R = t.r + 1.5;
    for (let cx = Math.floor((t.x - R) / BCELL); cx <= Math.floor((t.x + R) / BCELL); cx++) {
      for (let cz = Math.floor((t.z - R) / BCELL); cz <= Math.floor((t.z + R) / BCELL); cz++) {
        const k = (cx + 256) * 4096 + (cz + 2048);
        let a = bgrid.get(k);
        if (!a) bgrid.set(k, (a = []));
        a.push(t);
      }
    }
  }
  world.trunks = giants.trunks;
  // only for addCaveNodes: where the cut giants stood before rev12, so the
  // glowcaps at the mouths keep the spots (and ids) they had
  /** @type {any} */ (world).cutAtMouths = cutAtMouths;
  addRev10(world, seed, props, blockers, bgrid, keepOut, caveNets);
  dressPasses(world, seed);
  delete world.addSolid;
  return world;
}

/** A cave mouth's own ground: no giant's crown or boulder within this (m). */
export const MOUTH_CLEAR = 7;
/** ...no rock blocker's edge within this (m)... */
export const MOUTH_ROCK = 5;
/** ...and no everyday prop stands within this of a mouth (the arch is ~5 m across). */
export const MOUTH_PROPS = 5.5;

/**
 * The rev10 cave mouths were placed after the old valley's giants, and some
 * landed under a giant tree or inside a giant boulder (Ham, Dec 14: "the cave
 * was buried"). Giants near a mouth are cut down to fit (only ever smaller, so
 * nothing else in the valley moves or grows), and everyday props standing on
 * a mouth are left out. Works on giantSizes' result in place. Returns the cut
 * giants' trunks as they were: [x, z, r].
 * @param {{k:string,x:number,z:number,s:number}[]} props
 * @param {{m:Float32Array, trunks:{x:number,z:number,r:number}[], hidden:Uint8Array}} giants
 * @param {{x:number,z:number}[]} mouths
 */
export function clearCaveMouths(props, giants, mouths) {
  /** @type {number[][]} */
  const cut = [];
  const gone = new Set();
  /** @type {Map<string, number>} */
  const resized = new Map();
  const key = (x, z) => Math.round(x * 100) / 100 + ',' + Math.round(z * 100) / 100;
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    let d = Infinity;
    for (const m of mouths) if (Math.abs(m.z - p.z) < 60) d = Math.min(d, Math.hypot(p.x - m.x, p.z - m.z));
    if (d > 60) continue;
    const G = GIANTS[p.k], s = p.s || 1;
    if (giants.m[i] > 1 && G) {
      // the crown (wider than the trunk for every kind) keeps MOUTH_CLEAR off
      const w = (d - MOUTH_CLEAR) / (G.crown * s);
      if (w >= widthOf(p.k, giants.m[i])) continue;
      const k = key(p.x, p.z);
      cut.push([p.x, p.z, coreOf(p, giants.m[i])]);
      let size = w > 0 ? Math.pow(w, 1 / G.slim) : 0;
      if (size < GIANT_MIN) size = 1;
      giants.m[i] = size;
      const r = size > 1 ? coreOf(p, size) : 0;
      if (r >= SOLID_CORE) resized.set(k, Math.round(r * 100) / 100); else gone.add(k);
    }
    if (giants.m[i] <= 1 && d < MOUTH_PROPS) giants.hidden[i] = 1;
  }
  if (!gone.size && !resized.size) return cut;
  giants.trunks = giants.trunks.filter((t) => !gone.has(key(t.x, t.z)));
  for (const t of giants.trunks) { const r = resized.get(key(t.x, t.z)); if (r !== undefined) t.r = r; }
  return cut;
}

/**
 * rev10: dress the new ground (the flanks of the wider middle and the two
 * mountain passes) and hand over the caves. Its own random stream, and run
 * after everything else, so every lair, landmark, node, spawn, rock and prop
 * of the old valley stays exactly where it was. What it adds goes after the
 * old lists (world.*Core counts mark where the old ones end).
 */
function addRev10(world, seed, props, blockers, bgrid, keepOut, caves = buildCaves(seed)) {
  const xr = new RNG((seed ^ 0x10a3b5) >>> 0);
  world.propsCore = props.length;
  world.blockersCore = blockers.length;
  world.trunksCore = world.trunks.length;
  world.regionsCore = world.regions.length;
  const mouths = caves.flatMap((n) => n.mouths);
  const nearMouth = (x, z, r) => mouths.some((m) => Math.abs(m.z - z) < r && Math.hypot(m.x - x, m.z - z) < r);
  const nearRock = (x, z, r) => blockers.some((b) => Math.abs(b.z - z) < b.r + r && Math.hypot(b.x - x, b.z - z) < b.r + r);
  // the old valley's giants and its places keep their room: a new rock never crowds them
  const solids = [];
  for (const p of props) if (p.g) solids.push([p.x, p.z, coreOf(p, p.g) + SOLID_GAP]);
  for (const n of world.nodes) solids.push([n.x, n.z, 2.2]);
  for (const s of world.spawns) solids.push([s.x, s.z, 4]);
  for (const l of world.landmarks) solids.push([l.x, l.z, 3]);
  const nearSolid = (x, z, r) => solids.some((c) => Math.abs(c[1] - z) < c[2] + r + 0.2 && Math.hypot(c[0] - x, c[1] - z) < c[2] + r + 0.2);
  const addBlocker = (b) => {
    blockers.push(b);
    const R = b.r + 1.5;
    for (let cx = Math.floor((b.x - R) / BCELL); cx <= Math.floor((b.x + R) / BCELL); cx++) {
      for (let cz = Math.floor((b.z - R) / BCELL); cz <= Math.floor((b.z + R) / BCELL); cz++) {
        const k = (cx + 256) * 4096 + (cz + 2048);
        let a = bgrid.get(k);
        if (!a) bgrid.set(k, (a = []));
        a.push(b);
      }
    }
  };
  const pick = (table) => {
    let r = xr.next(), k = table[0][0];
    for (const [name, w] of table) { if (r < w) { k = name; break; } r -= w; }
    return k;
  };
  const FE = VALLEY.frontierEdge;
  /** @type {{x:number,z:number,flank:string}[]} */
  const flankSpots = [];
  for (const F of FLANKS) {
    const table = BIOME_PROPS[F.biome];
    const inFlank = (x, z, inset) => flankOf(x, z) === F && outsideWideG(x, z) < -inset;
    const sample = (inset) => {
      for (let t = 0; t < 60; t++) {
        const z = xr.range(-FE, FE);
        const [l, r] = edgesWide(z), w = flankAt(F, z);
        if (w < inset * 2 + 2) continue;
        const x = F.side < 0 ? xr.range(l, l + w + 4) : xr.range(r - w - 4, r);
        if (inFlank(x, z, inset)) return { x, z };
      }
      return null;
    };
    // spires and outcrops: cover for the fights over the cave mouths
    for (let i = 0, n = 0; i < 400 && n < 16; i++) {
      const p = sample(8);
      if (!p || nearMouth(p.x, p.z, 14)) continue;
      const r = xr.range(1.6, 3.2);
      if (nearRock(p.x, p.z, r + 3.4) || nearSolid(p.x, p.z, r)) continue;
      addBlocker({ x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10, r: Math.round(r * 10) / 10, k: F.biome === 'ridge' || xr.chance(0.4) ? 'spire' : 'outcrop', s: xr.range(0.85, 1.25), rot: xr.range(0, 6.28) });
      n++;
    }
    // the ground's own litter
    for (let i = 0; i < 900; i++) {
      const p = sample(1.5);
      if (!p || nearMouth(p.x, p.z, 7) || nearRock(p.x, p.z, 0.8)) continue;
      if (!xr.chance(0.4)) continue;
      let k = pick(table);
      if (k === 'grass') k = 'rock';
      props.push({ k, x: p.x, z: p.z, s: xr.range(0.75, 1.35), r: xr.range(0, 6.28) });
    }
    // a fringe of dead trees and rock along the new wall
    for (let z = -FE + 4; z < FE - 4; z += 1.6) {
      if (flankAt(F, z) < 3 || !xr.chance(0.7)) continue;
      const wx = wallSideX(F.side, z);
      const x = wx - F.side * xr.range(-5, 5);
      if (nearMouth(x, z, 8)) continue;
      props.push({ k: xr.chance(0.55) ? 'rock' : 'deadtree', x, z, s: xr.range(0.75, 1.35) * 1.25, r: xr.range(0, 6.28) });
    }
    // open spots for whatever the middle's new ground holds (monsters, nodes)
    for (let i = 0; i < 300 && flankSpots.filter((s) => s.flank === F.id).length < 30; i++) {
      const p = sample(5);
      if (!p || nearMouth(p.x, p.z, 10) || nearRock(p.x, p.z, 3)) continue;
      if (flankSpots.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < 10)) continue;
      flankSpots.push({ x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10, flank: F.id });
    }
  }
  // the passes: scree and pines low down, bare rock and snow higher up, and
  // crags on the walls either side of the trail
  /** @type {{x:number,z:number,pass:string,ledge:string|null,s:number,climb:number,h:number}[]} */
  const passSpots = [];
  for (const P of PASSES) {
    for (const g of P.segs) {
      for (let k = 0; k < g.len; k += 2.2) {
        const t = k / g.len, cx = g.ax + (g.bx - g.ax) * t, cz = g.az + (g.bz - g.az) * t;
        const climb = Math.max(0, (g.h0 + (g.h1 - g.h0) * t - 1.2) / 32.8);
        const nx = -(g.bz - g.az) / g.len, nz = (g.bx - g.ax) / g.len;
        for (const sgn of [-1, 1]) {
          if (!xr.chance(0.55)) continue;
          const off = g.w0 + (g.w1 - g.w0) * t + 0.4 + xr.range(0, 12);
          const x = cx + nx * sgn * off, z = cz + nz * sgn * off;
          if (outsideWideG(x, z) < 2) continue; // not down in the valley itself
          const pa = passAt(x, z);
          if (pa && pa.d < 0.4) continue; // keep the trail clear
          const k2 = climb < 0.3 ? (xr.chance(0.5) ? 'pine' : 'rock') : climb < 0.6 ? (xr.chance(0.3) ? 'pine' : xr.chance(0.5) ? 'spire' : 'rock') : (xr.chance(0.55) ? 'spire' : 'rock');
          props.push({ k: k2, x, z, s: xr.range(0.8, 1.4) * (k2 === 'spire' ? 1.6 : 1.2), r: xr.range(0, 6.28) });
        }
      }
      // a spot every 12 m along the trail for whatever the climb holds
      for (let k = 6; k < g.len; k += 12) {
        const t = k / g.len, h = g.h0 + (g.h1 - g.h0) * t;
        // rev23: spread across the wider trail, not strung along its middle
        const off = xr.range(-0.6, 0.6) * Math.max(0, g.w0 + (g.w1 - g.w0) * t - 2.5);
        const x = g.ax + (g.bx - g.ax) * t - ((g.bz - g.az) / g.len) * off, z = g.az + (g.bz - g.az) * t + ((g.bx - g.ax) / g.len) * off;
        if (outsideWideG(x, z) < 0) continue;
        passSpots.push({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, pass: P.id, ledge: g.ledge, s: Math.round(g.s0 + k), climb: Math.round(((h - 1.2) / 32.8) * 100) / 100, h: Math.round(h * 10) / 10 });
      }
    }
  }
  // rev23: the trail is wide now, so boulders and spires break it up. The middle
  // stays open to walk, and so do the landings (fires, cairns and seats stand there).
  for (const P of PASSES) {
    const names = Object.values(P.named);
    for (const g of P.segs) {
      for (let k = 7; k < g.len - 4; k += 8.5) {
        const t = k / g.len, w = g.w0 + (g.w1 - g.w0) * t;
        if (w < 7 || g.s0 + k < 34 || !xr.chance(0.75)) continue;
        const r = xr.range(1, Math.min(2.3, w * 0.22)), sgn = xr.chance(0.5) ? 1 : -1;
        const off = sgn * xr.range(3 + r, Math.max(3.2 + r, w - r * 0.5));
        const x = g.ax + (g.bx - g.ax) * t - ((g.bz - g.az) / g.len) * off, z = g.az + (g.bz - g.az) * t + ((g.bx - g.ax) / g.len) * off;
        if (outsideWideG(x, z) < 3 || names.some((n) => Math.hypot(n.x - x, n.z - z) < n.r + r + 1.5)) continue;
        // never beside another stretch's middle, where the trail bends back on itself
        if (P.segs.some((q) => { const vx = q.bx - q.ax, vz = q.bz - q.az, u = Math.max(0, Math.min(1, ((x - q.ax) * vx + (z - q.az) * vz) / (q.len * q.len))); return Math.hypot(x - q.ax - vx * u, z - q.az - vz * u) < r + 2.6; })) continue;
        if (beckAt(x, z) > 0 || nearRock(x, z, r + 2.6) || nearSolid(x, z, r)) continue;
        addBlocker({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, r: Math.round(r * 10) / 10, k: xr.chance(0.35) ? 'spire' : 'rock', s: xr.range(0.85, 1.25), rot: xr.range(0, 6.28) });
      }
    }
  }
  // names on the map
  for (const F of FLANKS) {
    const z = F.z, x = wallSideX(F.side, z) - F.side * flankAt(F, z) * 0.45;
    world.regions.push({ id: F.id, name: F.name, x: Math.round(x), z, faction: null, biome: F.biome, side: null });
  }
  for (const P of PASSES) world.regions.push({ id: P.id, name: P.name, x: Math.round(P.named.summit.x), z: P.named.summit.z, faction: P.faction, biome: 'alpine', side: P.faction });
  world.flanks = FLANKS;
  world.passes = PASSES;
  world.caves = caves;
  world.flankSpots = flankSpots;
  world.passSpots = passSpots;
  // for dressPasses only: its huts are solid
  world.addSolid = addBlocker;
  addCaveNodes(world, seed);
  void keepOut;
}

/**
 * rev10 caves: what can be gathered in the Deeps and on the flanks, after
 * the old valley's nodes (world.nodesCore marks where those end, so every old
 * node keeps its id). Cave nodes stand in the sim's cave space (x + net.dx).
 */
function addCaveNodes(world, seed) {
  const nodes = world.nodes;
  world.nodesCore = nodes.length;
  const add = (k, x, z) => nodes.push({ id: nodes.length, k, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 });
  // a node in the valley keeps clear of the giants' trunks (as every node does)
  const giants = world.props.filter((p) => p.g);
  const was = world.cutAtMouths || [];
  const clear = (x, z) => giants.every((p) => Math.abs(p.x - x) > 30 || Math.abs(p.z - z) > 30 || coreOf(p, p.g) <= Math.hypot(p.x - x, p.z - z) - 2.3)
    && was.every((c) => c[2] <= Math.hypot(c[0] - x, c[1] - z) - 2.3);
  const addClear = (k, x, z) => {
    for (const [ox, oz] of [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5], [2.5, 2.5], [-2.5, -2.5]]) if (clear(x + ox, z + oz)) { add(k, x + ox, z + oz); return true; }
    return false;
  };
  for (const net of world.caves) {
    for (const n of dressOf(net, seed).nodes) add(n.k, n.x + net.dx, n.z);
    // the cave leaking out: two glowcaps on the valley floor at each mouth
    for (const m of net.mouths) {
      const out = net.side < 0 ? 1 : -1;
      addClear('glowcap', m.x + out * 3, m.z - 2.5);
      addClear('glowcap', m.x + out * 3.6, m.z + 2.5);
    }
  }
  // the flanks: a little moonshard and stone on the new ground (the first open spots of each)
  for (const F of FLANKS) {
    let i = 0;
    for (const s of world.flankSpots.filter((s) => s.flank === F.id).slice(0, 5)) if (clear(s.x, s.z)) { add(i < 2 ? 'moonshard' : 'stone', s.x, s.z); i++; }
  }
}

void hash2;

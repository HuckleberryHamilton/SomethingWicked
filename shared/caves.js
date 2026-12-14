// @ts-check
// rev10: the caves. Four long cave networks under the mountains beside the
// valley, two for each faction (Ham's sketch, Dec 13). Each runs from a mouth
// in its own faction's warded ground (haven or hinterland) down under the
// wall to a great hall beneath the contested middle, with a second mouth
// opening onto the flanks of the middle, so the other side can come in from
// there. A seal partway along lets only the owners through: the others find
// monsters and a closed way, never the owners' home.
//
// Where they live: a cave is a grid of 2 m tiles, like a delve's, but shared
// and lasting. In the sim it sits far west of the valley at x + net.dx, with
// z unchanged, so a cave's own z is the z of the ground above it and the
// band rules (zones.js) hold below ground with no mapping. Subtract net.dx to
// draw a cave on the map right where it lies.
//
// The layout is a pure function of the world seed, built on its own random
// stream, so it never disturbs anything else the seed places.
import { RNG } from './rng.js';
import { VALLEY, WITCH, HUNTER } from './constants.js';
import { edgesWide, edges, HINTERLANDS } from './shape.js';

/** Metres per tile. */
export const CTILE = 2;
/** Each network gets its own patch of cave space, 1000 m apart, far west. */
export const CAVE_ORIGIN_X = -4000;
export const CAVE_SLOT = 1000;
/** Is a world x inside cave space? */
export const inCaveSpace = (x) => x < CAVE_ORIGIN_X + 600;

/**
 * The four networks. home: where the owners' mouth is ('haven' wall at z, or
 * their hinterland lobe). contested: the z of the mouth on the flank. seal:
 * the z past which only the owners may go. deep: the z of the great hall.
 * @type {{id:string, name:string, owner:'witch'|'hunter', side:-1|1, home:{z:number, kind:'haven'|'hinterland'}, contested:number, seal:number, deep:number}[]}
 */
export const CAVE_PLAN = [
  { id: 'crowdeep', name: 'The Crowdeep', owner: HUNTER, side: -1, home: { z: 470, kind: 'haven' }, contested: 62, seal: 150, deep: 40 },
  { id: 'reachdeep', name: 'The Reachdeep', owner: HUNTER, side: 1, home: { z: 255, kind: 'hinterland' }, contested: 62, seal: 150, deep: 40 },
  { id: 'hagdeep', name: 'The Hagdeep', owner: WITCH, side: -1, home: { z: -258, kind: 'hinterland' }, contested: -62, seal: -150, deep: -40 },
  { id: 'candledeep', name: 'The Candledeep', owner: WITCH, side: 1, home: { z: -480, kind: 'haven' }, contested: -62, seal: -150, deep: -40 },
];

const wall = (side, z) => edgesWide(z)[side < 0 ? 0 : 1];

/**
 * @typedef {{id:number, x:number, z:number, r:number, depth:number, section:'home'|'deep', kind:'chamber'|'gallery'|'hall'|'mouth'}} Chamber
 * @typedef {{id:string, kind:'home'|'contested', x:number, z:number, cx:number, cz:number}} Mouth
 * @typedef {{id:string, name:string, owner:'witch'|'hunter', side:-1|1, slot:number, dx:number, x0:number, z0:number, N:number, Nz:number, tiles:Uint8Array, chambers:Chamber[], mouths:Mouth[], seal:{x:number, z:number}, hall:{x:number, z:number}, spots:{x:number, z:number, depth:number, section:'home'|'deep', chamber:number}[], spine:{x:number,z:number}[]}} CaveNet
 */

/**
 * Build one network. Everything is in surface coordinates (x as on the map);
 * add net.dx for where it stands in the sim.
 * @returns {CaveNet}
 */
function buildNet(seed, plan, slot) {
  const rng = new RNG((seed ^ Math.imul(slot + 7, 0x2c1b3c6d) ^ 0x0cafe5) >>> 0);
  const { side, home, deep } = plan;
  const dir = Math.sign(deep - home.z); // which way along z the cave runs, home to hall
  // the main tunnel hugs the mountain a little way past the wall
  const ph = rng.range(0, 6.28);
  /** @type {{x:number,z:number}[]} */
  const spine = [];
  const steps = Math.ceil(Math.abs(deep - home.z) / 4);
  for (let i = 0; i <= steps; i++) {
    const z = home.z + ((deep - home.z) * i) / steps;
    const gap = 30 + 9 * Math.sin(z * 0.021 + ph) + 5 * Math.sin(z * 0.057 + ph * 2);
    spine.push({ x: wall(side, z) + side * gap, z });
  }
  // smooth the spine so the wall's own bulges read as long bends
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 1; i < spine.length - 1; i++) spine[i].x = (spine[i - 1].x + spine[i].x * 2 + spine[i + 1].x) / 4;
  }
  const spineLen = spine.length - 1;
  const depthAtZ = (z) => Math.max(0, Math.min(1, (z - home.z) / (deep - home.z)));
  const ownSide = (z) => (plan.owner === HUNTER ? z > plan.seal : z < plan.seal);

  // mouths, in the valley just inside its wall
  const homeZ = home.z;
  let homeX;
  if (home.kind === 'hinterland') {
    const H = HINTERLANDS.find((L) => L.faction === plan.owner);
    homeX = edges(homeZ)[side < 0 ? 0 : 1] - side * 7;
    void H;
  } else homeX = wall(side, homeZ) - side * 7;
  const conZ = plan.contested;
  const conX = wall(side, conZ) - side * 6;

  // shapes to carve: discs along paths, ellipses for chambers
  /** @type {{x:number,z:number,r:number}[]} */
  const discs = [];
  const tunnel = (pts, r0, r1, wig) => {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], l = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(l);
      for (let k = 0; k <= n; k++) {
        const t = k / n, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        const w = wig ? Math.sin((a.z + z) * 0.13 + ph) * wig : 0;
        discs.push({ x: x + w, z, r: r0 + (r1 - r0) * rng.next() });
      }
    }
  };
  tunnel(spine, 3.2, 4.6, 1.2);
  /** @type {Chamber[]} */
  const chambers = [];
  const addChamber = (x, z, r, kind) => {
    const c = { id: chambers.length, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, r: Math.round(r * 10) / 10, depth: Math.round(depthAtZ(z) * 100) / 100, section: /** @type {'home'|'deep'} */ (ownSide(z) ? 'home' : 'deep'), kind };
    chambers.push(c);
    // a ragged ellipse of overlapping discs
    const n = Math.round(r * 1.3);
    discs.push({ x, z, r: r * 0.75 });
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, 6.28), d = rng.range(0.2, 0.6) * r;
      discs.push({ x: x + Math.cos(a) * d, z: z + Math.sin(a) * d * 1.2, r: r * rng.range(0.35, 0.55) });
    }
    return c;
  };
  // the mouths' rooms and the tunnels up to them
  const nearest = (z) => spine.reduce((b, p) => (Math.abs(p.z - z) < Math.abs(b.z - z) ? p : b), spine[0]);
  addChamber(homeX, homeZ, 6, 'mouth');
  tunnel([{ x: homeX, z: homeZ }, { x: (homeX + nearest(homeZ).x) / 2, z: homeZ + dir * 4 }, nearest(homeZ + dir * 8)], 2.6, 3.4, 0.8);
  const cs = nearest(conZ);
  addChamber(conX, conZ, 6, 'mouth');
  tunnel([{ x: conX, z: conZ }, { x: (conX + cs.x) / 2, z: conZ - dir * 3 }, cs], 2.6, 3.4, 0.8);
  // the great hall at the deep end
  const end = spine[spineLen];
  const hall = addChamber(end.x, end.z + dir * 6, 17, 'hall');
  // chambers along the way, never across the seal
  let z = home.z + dir * rng.range(30, 45);
  while (Math.abs(z - home.z) < Math.abs(deep - home.z) - 34) {
    if (Math.abs(z - plan.seal) > 18 && Math.abs(z - conZ) > 14) {
      const p = nearest(z);
      const off = rng.range(-8, 8);
      addChamber(p.x + off, z, rng.range(10, 16), 'chamber');
      // now and then a gallery off into the mountain, ending in a dead end
      if (rng.chance(0.45)) {
        const len = rng.range(22, 38), bend = rng.range(-14, 14);
        const g1 = { x: p.x + side * len * 0.55, z: z + bend * 0.5 };
        const g2 = { x: p.x + side * len, z: z + bend };
        tunnel([{ x: p.x + off, z }, g1, g2], 2.2, 3.0, 0.6);
        addChamber(g2.x, g2.z, rng.range(6, 9), 'gallery');
      }
    }
    z += dir * rng.range(42, 62);
  }

  // rasterise into a tile grid around everything carved
  const pad = 6;
  const minX = Math.min(...discs.map((d) => d.x - d.r)) - pad, maxX = Math.max(...discs.map((d) => d.x + d.r)) + pad;
  const minZ = Math.min(...discs.map((d) => d.z - d.r)) - pad, maxZ = Math.max(...discs.map((d) => d.z + d.r)) + pad;
  const x0 = Math.floor(minX / CTILE) * CTILE, z0 = Math.floor(minZ / CTILE) * CTILE;
  const N = Math.ceil((maxX - x0) / CTILE), Nz = Math.ceil((maxZ - z0) / CTILE);
  const tiles = new Uint8Array(N * Nz);
  for (const d of discs) {
    const i0 = Math.max(1, Math.floor((d.x - d.r - x0) / CTILE)), i1 = Math.min(N - 2, Math.floor((d.x + d.r - x0) / CTILE));
    const j0 = Math.max(1, Math.floor((d.z - d.r - z0) / CTILE)), j1 = Math.min(Nz - 2, Math.floor((d.z + d.r - z0) / CTILE));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const cx = x0 + (i + 0.5) * CTILE, cz = z0 + (j + 0.5) * CTILE;
      if (Math.hypot(cx - d.x, cz - d.z) <= d.r) tiles[j * N + i] = 1;
    }
  }
  // the seal: where the main tunnel crosses its z
  const sp = nearest(plan.seal);
  /** @type {Mouth[]} */
  const mouths = [
    { id: plan.id + ':home', kind: 'home', x: Math.round(homeX * 10) / 10, z: homeZ, cx: 0, cz: homeZ },
    { id: plan.id + ':contested', kind: 'contested', x: Math.round(conX * 10) / 10, z: conZ, cx: 0, cz: conZ },
  ];
  const dx = CAVE_ORIGIN_X - slot * CAVE_SLOT;
  for (const m of mouths) m.cx = Math.round((m.x + dx) * 10) / 10;
  const net = {
    id: plan.id, name: plan.name, owner: plan.owner, side, slot, dx, x0, z0, N, Nz, tiles, chambers, mouths,
    seal: { x: Math.round(sp.x * 10) / 10, z: plan.seal }, hall: { x: hall.x, z: hall.z },
    spots: /** @type {CaveNet['spots']} */ ([]),
    spine: spine.filter((_, i) => i % 3 === 0).map((p) => ({ x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 })),
  };
  // floor spots for monsters, nodes and the like: a few per chamber
  for (const c of chambers) {
    if (c.kind === 'mouth') continue;
    const want = c.kind === 'hall' ? 8 : c.kind === 'gallery' ? 2 : 3;
    for (let t = 0, got = 0; t < 60 && got < want; t++) {
      const a = rng.range(0, 6.28), d = rng.range(0, c.r * 0.7);
      const x = c.x + Math.cos(a) * d, zz = c.z + Math.sin(a) * d;
      if (!caveFloor(net, x, zz) || ownSide(zz) !== ownSide(c.z)) continue;
      if (net.spots.some((s) => Math.hypot(s.x - x, s.z - zz) < 5)) continue;
      net.spots.push({ x: Math.round(x * 10) / 10, z: Math.round(zz * 10) / 10, depth: c.depth, section: c.section, chamber: c.id });
      got++;
    }
  }
  return net;
}

/** Is surface point (x, z) on the floor of this network? */
export function caveFloor(net, x, z) {
  const i = Math.floor((x - net.x0) / CTILE), j = Math.floor((z - net.z0) / CTILE);
  return i >= 0 && j >= 0 && i < net.N && j < net.Nz && net.tiles[j * net.N + i] === 1;
}

/** Only the owners may stand past the seal. */
export function caveWarded(net, z) {
  return net.owner === HUNTER ? z > net.seal.z : z < net.seal.z;
}

/** May a faction stand at surface point (x, z) of this network? */
export function caveWalkable(net, x, z, faction) {
  return caveFloor(net, x, z) && (faction === net.owner || !caveWarded(net, z));
}

/** The network a sim position (cave space) is in, if any. */
export function caveOf(caves, x) {
  for (const n of caves) if (x >= n.dx + n.x0 && x < n.dx + n.x0 + n.N * CTILE) return n;
  return null;
}

/** Floor area of a network, m². */
export const caveArea = (net) => net.tiles.reduce((a, t) => a + t, 0) * CTILE * CTILE;

/** @type {Map<number, CaveNet[]>} */
const memo = new Map();
/**
 * All four networks for a world seed.
 * @param {number} seed
 * @returns {CaveNet[]}
 */
export function buildCaves(seed) {
  let c = memo.get(seed);
  if (!c) {
    c = CAVE_PLAN.map((p, i) => buildNet(seed, p, i));
    if (memo.size > 4) memo.clear();
    memo.set(seed, c);
  }
  return c;
}

void VALLEY;

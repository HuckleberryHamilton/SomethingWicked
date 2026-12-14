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
import { edgesWide, edges, outsideWide } from './shape.js';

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
  { id: 'crowdeep', name: 'Crow Deep', owner: HUNTER, side: -1, home: { z: 470, kind: 'haven' }, contested: 62, seal: 150, deep: 40 },
  { id: 'reachdeep', name: 'Gallow Deep', owner: HUNTER, side: 1, home: { z: 255, kind: 'hinterland' }, contested: 62, seal: 150, deep: 40 },
  { id: 'hagdeep', name: 'Hagmoss Deep', owner: WITCH, side: -1, home: { z: -258, kind: 'hinterland' }, contested: -62, seal: -150, deep: -40 },
  { id: 'candledeep', name: 'Candle Deep', owner: WITCH, side: 1, home: { z: -480, kind: 'haven' }, contested: -62, seal: -150, deep: -40 },
];

const wall = (side, z) => edgesWide(z)[side < 0 ? 0 : 1];
/** How far past the valley wall a web may reach, metres (the frontier horns of Ham's sketch). */
export const WEB_OUT = 110;

/**
 * @typedef {{id:number, x:number, z:number, r:number, depth:number, section:'home'|'deep', kind:'chamber'|'gallery'|'hall'|'mouth'}} Chamber
 * @typedef {{id:string, kind:'home'|'contested', x:number, z:number, cx:number, cz:number}} Mouth
 * @typedef {{id:string, name:string, owner:'witch'|'hunter', side:-1|1, slot:number, dx:number, x0:number, z0:number, N:number, Nz:number, tiles:Uint8Array, chambers:Chamber[], mouths:Mouth[], seal:{x:number, z:number, gates:{x:number, z:number}[]}, hall:{x:number, z:number}, spots:{x:number, z:number, depth:number, section:'home'|'deep', chamber:number}[], links:{a:number, b:number, gate:boolean}[]}} CaveNet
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
  const ph = rng.range(0, 6.28);
  const ownSide = (z) => (plan.owner === HUNTER ? z > plan.seal : z < plan.seal);
  // the web stays under the mountain on its owners' side: between its home
  // mouth and the deep hall, and from the wall out to WEB_OUT metres
  const zA = Math.min(home.z, deep), zB = Math.max(home.z, deep);
  const offAt = (x, z) => side * (x - wall(side, z)); // metres past the wall
  const inside = (x, z) => outsideWide(x, z) >= 8 && offAt(x, z) <= WEB_OUT && z >= zA - 8 && z <= zB + 8;

  // mouths, in the valley just inside its wall
  const homeZ = home.z;
  const homeX = (home.kind === 'hinterland' ? edges(homeZ)[side < 0 ? 0 : 1] : wall(side, homeZ)) - side * 7;
  const conZ = plan.contested;
  const conX = wall(side, conZ) - side * 6;

  // the web's knots: mouths, the junctions behind them, the hall, and
  // chambers scattered under the mountain
  /** @type {{x:number,z:number,r:number,kind:Chamber['kind']}[]} */
  const knots = [];
  const knot = (x, z, r, kind) => { knots.push({ x, z, r, kind }); return knots.length - 1; };
  const kHome = knot(homeX, homeZ, 6, 'mouth');
  const kCon = knot(conX, conZ, 6, 'mouth');
  const jz = homeZ + dir * 10;
  const kHomeJ = knot(wall(side, jz) + side * 26, jz, rng.range(8, 10), 'chamber');
  const kConJ = knot(wall(side, conZ) + side * 28, conZ, rng.range(8, 10), 'chamber');
  const kHall = knot(wall(side, deep) + side * 46, deep, 17, 'hall');
  const want = Math.round(Math.abs(deep - home.z) / 24);
  const fixed = knots.length;
  for (let t = 0; t < 3000 && knots.length - fixed < want; t++) {
    const z = rng.range(zA + 10, zB - 10);
    const x = wall(side, z) + side * rng.range(28, WEB_OUT - 12);
    if (Math.abs(z - plan.seal) < 16 || !inside(x, z)) continue;
    if (knots.some((k) => Math.hypot(k.x - x, k.z - z) < k.r + 30)) continue;
    knot(x, z, rng.range(7, 12), 'chamber');
  }

  // links: a spanning tree inside each section, one or two gates through
  // the seal, then extra links that close loops (a web, not a line)
  /** @type {{a:number,b:number,gate:boolean}[]} */
  const links = [];
  const seg = (i, j) => [knots[i], knots[j]];
  const crosses = (i, j) => links.some((l) => {
    if (l.a === i || l.a === j || l.b === i || l.b === j) return false;
    const [p, q] = seg(i, j), [r, s] = seg(l.a, l.b);
    const o = (a, b, c) => Math.sign((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
    return o(p, q, r) !== o(p, q, s) && o(r, s, p) !== o(r, s, q);
  });
  const grazes = (i, j) => {
    const [a, b] = seg(i, j), vx = b.x - a.x, vz = b.z - a.z, L2 = vx * vx + vz * vz;
    for (let k = 0; k < knots.length; k++) {
      if (k === i || k === j) continue;
      const c = knots[k], t = Math.max(0, Math.min(1, ((c.x - a.x) * vx + (c.z - a.z) * vz) / L2));
      if (Math.hypot(a.x + vx * t - c.x, a.z + vz * t - c.z) < c.r + 6) return true;
    }
    // stays under the mountain all the way
    const n = Math.ceil(Math.sqrt(L2) / 4);
    for (let s = 1; s < n; s++) { const x = a.x + (vx * s) / n, z = a.z + (vz * s) / n; if (!inside(x, z)) return true; }
    return false;
  };
  const pairs = [];
  for (let i = 0; i < knots.length; i++) for (let j = i + 1; j < knots.length; j++) {
    if (i === kHome || j === kHome || i === kCon || j === kCon) continue;
    const d = Math.hypot(knots[i].x - knots[j].x, knots[i].z - knots[j].z);
    if (d < 110) pairs.push({ i, j, d, cross: ownSide(knots[i].z) !== ownSide(knots[j].z) });
  }
  pairs.sort((p, q) => p.d - q.d);
  const root = knots.map((_, i) => i);
  const find = (i) => (root[i] === i ? i : (root[i] = find(root[i])));
  const link = (i, j, gate = false) => { links.push({ a: i, b: j, gate }); root[find(i)] = find(j); };
  link(kHome, kHomeJ);
  link(kCon, kConJ);
  for (const p of pairs) if (!p.cross && find(p.i) !== find(p.j) && !crosses(p.i, p.j) && !grazes(p.i, p.j)) link(p.i, p.j);
  // a knot nothing could reach without crossing (rare): link it to its nearest same-side knot anyway
  for (const p of pairs) if (!p.cross && find(p.i) !== find(p.j) && !grazes(p.i, p.j)) link(p.i, p.j);
  // gates through the seal: the shortest that fit, at least 12 m apart along the seal
  const gates = Math.abs(deep - home.z) > 300 ? 2 : 1 + (rng.chance(0.5) ? 1 : 0);
  /** @type {{x:number,z:number}[]} */
  const gatePts = [];
  for (const p of pairs) {
    if (!p.cross || gatePts.length >= gates || crosses(p.i, p.j) || grazes(p.i, p.j)) continue;
    const a = knots[p.i], b = knots[p.j], t = (plan.seal - a.z) / (b.z - a.z), gx = a.x + (b.x - a.x) * t;
    if (gatePts.some((g) => Math.abs(g.x - gx) < 12)) continue;
    link(p.i, p.j, true);
    gatePts.push({ x: Math.round(gx * 10) / 10, z: plan.seal });
  }
  if (!gatePts.length) { // never happens with these sizes, but a cave must open
    const p = /** @type {any} */ (pairs.find((q) => q.cross));
    const a = knots[p.i], b = knots[p.j], t = (plan.seal - a.z) / (b.z - a.z);
    link(p.i, p.j, true);
    gatePts.push({ x: Math.round((a.x + (b.x - a.x) * t) * 10) / 10, z: plan.seal });
  }
  // loops
  const loopsWant = Math.max(2, Math.round((knots.length - 2) * 0.4));
  let loops = 0;
  for (const p of pairs) {
    if (loops >= loopsWant) break;
    if (p.cross || p.d > 75 || links.some((l) => (l.a === p.i && l.b === p.j) || (l.a === p.j && l.b === p.i))) continue;
    if (crosses(p.i, p.j) || grazes(p.i, p.j) || !rng.chance(0.6)) continue;
    links.push({ a: p.i, b: p.j, gate: false });
    loops++;
  }

  // carve: discs along each link (bent a little), ellipses for the knots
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
  for (const l of links) {
    const a = knots[l.a], b = knots[l.b], len = Math.hypot(b.x - a.x, b.z - a.z);
    const mouth = a.kind === 'mouth' || b.kind === 'mouth';
    let bend = mouth || l.gate ? 0 : rng.range(-1, 1) * Math.min(12, len * 0.2);
    let mx = (a.x + b.x) / 2 - ((b.z - a.z) / len) * bend, mz = (a.z + b.z) / 2 + ((b.x - a.x) / len) * bend;
    if (Math.abs(mz - plan.seal) < 10 && !l.gate) { mx = (a.x + b.x) / 2; mz = (a.z + b.z) / 2; }
    if (l.gate) tunnel([a, { x: mx, z: mz }, b], 2.4, 3.0, 0.4); // a squeeze through the wardstones
    else if (mouth) tunnel([a, { x: mx, z: mz }, b], 2.6, 3.4, 0.8);
    else tunnel([a, { x: mx, z: mz }, b], 2.8, 4.2, 1.0);
  }
  const deg = knots.map((_, i) => links.filter((l) => l.a === i || l.b === i).length);
  // depth: how far a knot is from the home mouth by tunnel, the hall being 1
  const dist = knots.map(() => Infinity);
  dist[kHome] = 0;
  for (let changed = true; changed;) {
    changed = false;
    for (const l of links) {
      const w = Math.hypot(knots[l.a].x - knots[l.b].x, knots[l.a].z - knots[l.b].z);
      if (dist[l.a] + w < dist[l.b]) { dist[l.b] = dist[l.a] + w; changed = true; }
      if (dist[l.b] + w < dist[l.a]) { dist[l.a] = dist[l.b] + w; changed = true; }
    }
  }
  /** @type {Chamber[]} */
  const chambers = [];
  for (const [i, k] of knots.entries()) {
    const kind = k.kind === 'chamber' && deg[i] === 1 ? 'gallery' : k.kind;
    const r = kind === 'gallery' ? Math.min(k.r, 9) : k.r;
    chambers.push({ id: i, x: Math.round(k.x * 10) / 10, z: Math.round(k.z * 10) / 10, r: Math.round(r * 10) / 10, depth: Math.round(Math.min(1, dist[i] / dist[kHall]) * 100) / 100, section: ownSide(k.z) ? 'home' : 'deep', kind });
    const n = Math.round(r * 1.3);
    discs.push({ x: k.x, z: k.z, r: r * 0.75 });
    for (let m = 0; m < n; m++) {
      const a = rng.range(0, 6.28), d = rng.range(0.2, 0.6) * r;
      discs.push({ x: k.x + Math.cos(a) * d, z: k.z + Math.sin(a) * d * 1.2, r: r * rng.range(0.35, 0.55) });
    }
  }
  const hall = chambers[kHall];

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
  /** @type {Mouth[]} */
  const mouths = [
    { id: plan.id + ':home', kind: 'home', x: Math.round(homeX * 10) / 10, z: homeZ, cx: 0, cz: homeZ },
    { id: plan.id + ':contested', kind: 'contested', x: Math.round(conX * 10) / 10, z: conZ, cx: 0, cz: conZ },
  ];
  const dx = CAVE_ORIGIN_X - slot * CAVE_SLOT;
  for (const m of mouths) m.cx = Math.round((m.x + dx) * 10) / 10;
  const net = {
    id: plan.id, name: plan.name, owner: plan.owner, side, slot, dx, x0, z0, N, Nz, tiles, chambers, mouths,
    seal: { x: gatePts[0].x, z: plan.seal, gates: gatePts }, hall: { x: hall.x, z: hall.z },
    spots: /** @type {CaveNet['spots']} */ ([]),
    links: links.map((l) => ({ a: l.a, b: l.b, gate: l.gate })),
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

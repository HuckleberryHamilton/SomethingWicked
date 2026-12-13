// @ts-check
// Delves: caves, crypts, hidden glades and old mines that open somewhere in
// the valley for a while, then collapse and open somewhere else. Walking in
// takes your party into a procedurally built underground (or hidden) place:
// rooms joined by passages, monsters in every room, a keeper in the last,
// a chest, and a portal home.
//
// The layout is a pure function of (seed, kind), so the server and every
// client build the same rooms and walls from a few numbers on the wire.
import { RNG } from './rng.js';

/** Tiles across a layout, and metres per tile. */
export const DTILES = 44;
export const DTILE = 2;
/** Instances sit far east of the valley, one slot every 200 m. */
export const DELVE_ORIGIN_X = 2400;
export const DELVE_SLOT = 200;
export const DELVE_SLOTS = 48;

/**
 * Kinds of delve. Each lists the bands it opens in, its monsters, its keeper,
 * what the chest holds, and how it looks.
 * @type {Record<string, {name:string, names:string[], bands:string[], mobs:[string, number][], keeper:string, guards:string, chest:Record<string, [number, number]>, look:{floor:string, floor2:string, wall:string, wall2:string, light:number[], fog:string, wallH:number}, round?:boolean}>}
 */
export const DELVE_KINDS = {
  cave: {
    name: 'Cave', names: ['Dripping', 'Gloomwater', 'Hollow Tooth', 'Batwing', 'Echoing', 'Mossmouth', 'Gnawbone'],
    bands: ['haven', 'frontier', 'hinterland'],
    mobs: [['ashwolf', 3], ['gorb', 2], ['gorblet', 2], ['thornling', 1], ['gloomweaver', 3]], keeper: 'ash_matriarch', guards: 'ashwolf',
    chest: { hide: [3, 6], ore: [2, 4], stone: [2, 4] },
    look: { floor: '#4e463e', floor2: '#5d5348', wall: '#3a3430', wall2: '#504840', light: [1, 0.68, 0.38], fog: '#0c0a0a', wallH: 1.8 },
    round: true,
  },
  crypt: {
    name: 'Crypt', names: ['Saint Ivo’s', 'Forgotten', 'Lantern', 'Weeping', 'Hushed', 'Old King’s', 'Candlemass'],
    bands: ['frontier', 'contested', 'hinterland'],
    mobs: [['skeleton', 3], ['barrow_wight', 2], ['bog_wisp', 1], ['ghoul', 2]], keeper: 'barrow_king', guards: 'skeleton',
    chest: { dust: [3, 6], moonshard: [1, 3], stone: [2, 4] },
    look: { floor: '#5a5660', floor2: '#6a6570', wall: '#45424c', wall2: '#5a5662', light: [0.62, 0.8, 1], fog: '#08080c', wallH: 1.6 },
  },
  glade: {
    name: 'Hidden Glade', names: ['Moonlit', 'Fey', 'Thornmother’s', 'Whispering', 'Dewdrop', 'Starlit', 'Bramble'],
    bands: ['haven', 'frontier', 'hinterland'],
    mobs: [['thornling', 3], ['ashwolf', 2], ['bog_wisp', 1], ['spriggan', 2]], keeper: 'thorn_mother', guards: 'thornling',
    chest: { herb: [4, 8], timber: [3, 5], moonshard: [0, 2] },
    look: { floor: '#3f6a3a', floor2: '#4f7d45', wall: '#2c4a2c', wall2: '#3a5a34', light: [0.6, 1, 0.75], fog: '#0a140e', wallH: 1.4 },
    round: true,
  },
  mine: {
    name: 'Old Mine', names: ['Rusty', 'Collapsed', 'Deepvein', 'Gorbdug', 'Blackdamp', 'Saint Agnes’'],
    bands: ['frontier', 'contested'],
    mobs: [['gorb', 3], ['gorb_shaman', 2], ['gorb_brute', 1], ['gorblet', 2], ['knocker', 3]], keeper: 'broodkeeper', guards: 'gorb',
    chest: { ore: [4, 8], stone: [3, 6], moonshard: [0, 2] },
    look: { floor: '#5a4a3a', floor2: '#6b5844', wall: '#43382e', wall2: '#5a4b3c', light: [1, 0.8, 0.45], fog: '#0b0907', wallH: 1.8 },
  },
};
export const DELVE_KIND_LIST = Object.keys(DELVE_KINDS);

/** How long a delve stays open (seconds). */
export const DELVE_LIFE = [10 * 60, 20 * 60];

/**
 * Build a delve's layout: rooms carved out of rock, joined by passages
 * (a spanning tree plus one loop), the entrance nearest the bottom and the
 * keeper's hall farthest from it.
 * @param {number} seed @param {string} kind
 */
export function genLayout(seed, kind) {
  const rng = new RNG(seed);
  const N = DTILES;
  const K = DELVE_KINDS[kind] || DELVE_KINDS.cave;
  const tiles = new Uint8Array(N * N);
  /** @type {{x:number,z:number,w:number,h:number,cx:number,cz:number}[]} */
  const rooms = [];
  for (let t = 0; t < 400 && rooms.length < 9; t++) {
    const w = rng.int(5, 9), h = rng.int(5, 9);
    const x = rng.int(2, N - w - 2), z = rng.int(2, N - h - 2);
    if (rooms.some((r) => x < r.x + r.w + 2 && x + w + 2 > r.x && z < r.z + r.h + 2 && z + h + 2 > r.z)) continue;
    rooms.push({ x, z, w, h, cx: x + w / 2, cz: z + h / 2 });
  }
  // the entrance is the room nearest the bottom edge; the keeper's hall the
  // farthest from it, grown to at least 9 tiles across
  let entrance = 0;
  rooms.forEach((r, i) => { if (r.cz < rooms[entrance].cz) entrance = i; });
  const E = rooms[entrance];
  let keeper = entrance === 0 ? 1 : 0;
  rooms.forEach((r, i) => { if (i !== entrance && Math.hypot(r.cx - E.cx, r.cz - E.cz) > Math.hypot(rooms[keeper].cx - E.cx, rooms[keeper].cz - E.cz)) keeper = i; });
  const Kr = rooms[keeper];
  while (Kr.w < 9 && Kr.x + Kr.w < N - 2) Kr.w++;
  while (Kr.w < 9 && Kr.x > 2) { Kr.x--; Kr.w++; }
  while (Kr.h < 9 && Kr.z + Kr.h < N - 2) Kr.h++;
  while (Kr.h < 9 && Kr.z > 2) { Kr.z--; Kr.h++; }
  Kr.cx = Kr.x + Kr.w / 2; Kr.cz = Kr.z + Kr.h / 2;

  const set = (x, z) => { if (x > 0 && z > 0 && x < N - 1 && z < N - 1) tiles[z * N + x] = 1; };
  for (const r of rooms) {
    for (let z = r.z; z < r.z + r.h; z++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (K.round) {
          // caves and glades: rounded rooms with a ragged rim
          const dx = (x + 0.5 - r.cx) / (r.w / 2), dz = (z + 0.5 - r.cz) / (r.h / 2);
          if (dx * dx + dz * dz > 1.05 + (rng.next() - 0.5) * 0.3) continue;
        }
        set(x, z);
      }
    }
  }
  // passages: Prim's spanning tree over room centres, plus one loop
  const inTree = new Set([entrance]);
  /** @type {[number, number][]} */
  const edges = [];
  while (inTree.size < rooms.length) {
    let best = null, bd = Infinity;
    for (const i of inTree) for (let j = 0; j < rooms.length; j++) {
      if (inTree.has(j)) continue;
      const d = Math.hypot(rooms[i].cx - rooms[j].cx, rooms[i].cz - rooms[j].cz);
      if (d < bd) { bd = d; best = [i, j]; }
    }
    if (!best) break;
    edges.push(/** @type {[number, number]} */ (best));
    inTree.add(best[1]);
  }
  if (rooms.length > 4) {
    const a = rng.int(0, rooms.length - 1), b = rng.int(0, rooms.length - 1);
    if (a !== b && a !== keeper && b !== keeper) edges.push([a, b]);
  }
  for (const [i, j] of edges) {
    const A = rooms[i], B = rooms[j];
    let x = Math.floor(A.cx), z = Math.floor(A.cz);
    const tx = Math.floor(B.cx), tz = Math.floor(B.cz);
    const xFirst = rng.chance(0.5);
    const wide = K.round ? 1 : 0;
    const dig = () => { set(x, z); set(x + 1, z); set(x, z + 1); set(x + 1, z + 1); if (wide && rng.chance(0.4)) set(x - 1, z); };
    const walkX = () => { while (x !== tx) { dig(); x += Math.sign(tx - x); if (K.round && rng.chance(0.15)) z += rng.chance(0.5) ? 1 : -1; z = Math.max(2, Math.min(N - 3, z)); } };
    const walkZ = () => { while (z !== tz) { dig(); z += Math.sign(tz - z); if (K.round && rng.chance(0.15)) x += rng.chance(0.5) ? 1 : -1; x = Math.max(2, Math.min(N - 3, x)); } };
    if (xFirst) { walkX(); walkZ(); } else { walkZ(); walkX(); }
    // the wiggles can leave the corridor short of the target: finish straight
    while (x !== tx || z !== tz) { dig(); if (x !== tx) x += Math.sign(tx - x); else z += Math.sign(tz - z); }
    dig();
  }
  const floor = (x, z) => x >= 0 && z >= 0 && x < N && z < N && tiles[z * N + x] === 1;
  // torches on floor tiles that touch a wall, a few per room
  /** @type {{x:number,z:number}[]} */
  const torches = [];
  /** @type {{k:string,x:number,z:number,r:number}[]} */
  const props = [];
  /** @type {{x:number,z:number,room:number}[]} */
  const spawns = [];
  rooms.forEach((r, ri) => {
    const cells = [];
    for (let z = r.z; z < r.z + r.h; z++) for (let x = r.x; x < r.x + r.w; x++) if (floor(x, z)) cells.push([x, z]);
    const rim = cells.filter(([x, z]) => !floor(x + 1, z) || !floor(x - 1, z) || !floor(x, z + 1) || !floor(x, z - 1));
    rng.shuffle(rim);
    for (let i = 0; i < Math.min(rim.length, ri === keeper ? 4 : 2); i++) torches.push({ x: (rim[i][0] + 0.5) * DTILE, z: (rim[i][1] + 0.5) * DTILE });
    for (let i = 0; i < Math.min(rim.length - 4, 3 + (rng.next() * 3 | 0)); i++) {
      const c = rim[(i + 4) % rim.length];
      props.push({ k: kind, x: (c[0] + 0.5) * DTILE, z: (c[1] + 0.5) * DTILE, r: rng.range(0, 6.28) });
    }
    if (ri === entrance) return;
    const inner = cells.filter((c) => !rim.includes(c));
    rng.shuffle(inner);
    const n = ri === keeper ? 1 : rng.int(2, 3);
    for (let i = 0; i < Math.min(n, inner.length); i++) spawns.push({ x: (inner[i][0] + 0.5) * DTILE, z: (inner[i][1] + 0.5) * DTILE, room: ri });
  });
  const ctr = (r) => ({ x: r.cx * DTILE, z: r.cz * DTILE });
  return { N, tiles, rooms, entrance, keeper, torches, props, spawns, start: ctr(E), hall: ctr(Kr) };
}

/** Is local point (lx, lz) on a floor tile? */
export function walkable(layout, lx, lz) {
  const x = Math.floor(lx / DTILE), z = Math.floor(lz / DTILE), N = layout.N;
  return x >= 0 && z >= 0 && x < N && z < N && layout.tiles[z * N + x] === 1;
}

/** World origin of an instance slot. */
export const slotOrigin = (slot) => ({ x: DELVE_ORIGIN_X + slot * DELVE_SLOT, z: -DTILES * DTILE / 2 });

/** A delve's display name: "the Weeping Crypt". */
export const delveName = (kind, n) => `${DELVE_KINDS[kind].names[n % DELVE_KINDS[kind].names.length]} ${DELVE_KINDS[kind].name}`;

/** Is a world x inside the delve band (east of the valley)? */
export const inDelveSpace = (x) => x > DELVE_ORIGIN_X - 100;

/** How far you can see down a passage below ground, in metres. */
export const SIGHT = 10;

/**
 * Fog of war below ground: mark what you can see from local point (lx, lz).
 * You see floor tiles within `r` metres that nothing blocks, the walls that
 * edge them, and the whole of any room you are standing in. `seen` is one
 * byte per tile and only ever gains marks: once explored, always explored.
 * @param {{N:number, tiles:Uint8Array, rooms:{x:number,z:number,w:number,h:number}[]}} layout
 * @param {Uint8Array} seen @param {number} lx @param {number} lz
 * @returns {number} how many tiles were newly seen
 */
export function reveal(layout, seen, lx, lz, r = SIGHT) {
  const N = layout.N, T = layout.tiles;
  const ox = lx / DTILE, oz = lz / DTILE;
  const tx = Math.floor(ox), tz = Math.floor(oz);
  if (tx < 0 || tz < 0 || tx >= N || tz >= N) return 0;
  let added = 0;
  const mark = (x, z) => {
    if (x < 0 || z < 0 || x >= N || z >= N) return;
    const i = z * N + x;
    if (!seen[i]) { seen[i] = 1; added++; }
  };
  // a floor tile seen shows the rock around it too
  const markFloor = (x, z) => { for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) mark(x + dx, z + dz); };
  // standing in a room: the whole room, rim and all
  for (const rm of layout.rooms) {
    if (tx >= rm.x && tx < rm.x + rm.w && tz >= rm.z && tz < rm.z + rm.h) {
      for (let z = rm.z - 1; z <= rm.z + rm.h; z++) for (let x = rm.x - 1; x <= rm.x + rm.w; x++) mark(x, z);
    }
  }
  markFloor(tx, tz);
  // down passages: a ray to every tile in reach, stopped by rock
  const R = Math.ceil(r / DTILE);
  for (let z = tz - R; z <= tz + R; z++) {
    for (let x = tx - R; x <= tx + R; x++) {
      if (x < 0 || z < 0 || x >= N || z >= N) continue;
      const cx = x + 0.5, cz = z + 0.5;
      const d = Math.hypot(cx - ox, cz - oz);
      if (d * DTILE > r) continue;
      const steps = Math.ceil(d * 3);
      let clear = true;
      for (let s = 1; s < steps; s++) {
        const k = s / steps;
        const sx = Math.floor(ox + (cx - ox) * k), sz = Math.floor(oz + (cz - oz) * k);
        if ((sx !== x || sz !== z) && T[sz * N + sx] !== 1) { clear = false; break; }
      }
      if (!clear) continue;
      if (T[z * N + x] === 1) markFloor(x, z); else mark(x, z);
    }
  }
  return added;
}

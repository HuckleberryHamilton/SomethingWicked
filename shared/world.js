// @ts-check
// Deterministic valley layout. Client and server call buildWorld(seed) and get
// the same props, resource nodes, monster spawns, towns, landmarks, lairs,
// camps, waystones and objectives, so only dynamic state goes over the wire.
import { RNG, fbm, vnoise } from './rng.js';
import { VALLEY, TOWN_Z, WITCH, HUNTER } from './constants.js';
import { zoneAt, levelAt } from './zones.js';
import { centerX, coreHalf, edges, outside, smooth, LOBES, HINTERLANDS, hinterlandAt, lobeAt } from './shape.js';
import { LAIR_KINDS } from './data/lairs.js';

/** Winding road from haven to haven, following the valley's spine. */
export const roadX = (z) => {
  const calm = smooth(26, 60, Math.abs(Math.abs(z) - TOWN_Z));
  return centerX(z) + calm * (5 * Math.sin(z * 0.031) + 2.5 * Math.sin(z * 0.013 + 1.3));
};

/** Signed side of the valley a faction calls home (−1 witch, +1 hunter). */
export const sideOf = (f) => (f === WITCH ? -1 : 1);

const cx = (z) => Math.round(centerX(z) * 10) / 10;

export const WARREN = { x: cx(24) - 40, z: 24, r: 9, name: 'The Gorb Warren' };

export const SHRINES = [
  { id: 0, name: 'Thornwatch', x: cx(-46) - 28, z: -46 },
  { id: 1, name: 'Ashen Heart', x: cx(-2) + 44, z: -2 },
  { id: 2, name: 'Moonfall', x: cx(46) + 26, z: 46 },
];

const BZ = VALLEY.frontierEdge + 12;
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
    witch: ['Hollowmere Hearth', 'Hollowmere Gate', 'Witchwood Crossing', 'Hagmoss Camp', 'Thornwatch Steps', 'Candlewick Stone'],
    hunter: ['Gallowford Hearth', 'Gallowford Gate', 'Moorcross', 'Reachwatch Camp', 'Gibbet Steps', 'Tallow Stone'],
  };
  for (const f of /** @type {('witch'|'hunter')[]} */ ([WITCH, HUNTER])) {
    const s = sideOf(f);
    const t = townOf(f);
    const camp = CAMPS.find((c) => c.faction === f);
    const meadow = LOBES.find((L) => L.side === -s && Math.sign(L.z) === s && !L.faction);
    const pts = [
      { x: t.hearth.x, z: t.hearth.z, hearth: true },
      { x: roadX(s * 284) + 5, z: s * 284 },
      { x: roadX(s * 205) - 5, z: s * 205 },
      camp ? { x: camp.x + 1, z: camp.z - 6.5 } : null,
      { x: roadX(s * 112) + 5, z: s * 112 },
      meadow ? { x: centerX(meadow.z) + meadow.side * (coreHalf(meadow.z) + meadow.w * 0.35), z: meadow.z } : null,
    ];
    pts.forEach((p, i) => {
      if (!p) return;
      out.push({ id: out.length, faction: f, name: names[f][i], x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10, hearth: !!p.hearth });
    });
  }
  return out;
}

/** @param {number} seed */
export function makeHeight(seed) {
  const towns = [townOf(WITCH), townOf(HUNTER)];
  /** Ground height. Walls rise outside the outline. */
  return function heightAt(x, z) {
    const zi = zoneAt(z);
    const hl = hinterlandAt(x, z) ? 1.45 : 1;
    const rough = (zi === 2 ? 1.9 : zi === 1 || zi === 3 ? 1.1 : 0.75) * hl;
    let h = (fbm(x * 0.06, z * 0.06, seed, 3) - 0.5) * 2.2 * rough
      + (fbm(x * 0.021 + 40, z * 0.021, seed + 5, 2) - 0.5) * 5.5 * rough; // long rolling hills
    // flatten the road, the towns and the camps
    const dr = Math.abs(x - roadX(z));
    if (dr < 4) h *= 0.35 + 0.65 * (dr / 4);
    for (const t of towns) {
      const tz = Math.abs(z - t.z), tx = Math.abs(x - t.x);
      if (tz < 30 && tx < 24) h *= 0.25;
      else if (tz < 34 && tx < 28) h *= 0.25 + 0.75 * Math.max((tz - 30) / 4, (tx - 24) / 4, 0);
    }
    for (const c of CAMPS) {
      const d = Math.hypot(x - c.x, z - c.z);
      if (d < c.r + 4) h *= 0.3 + 0.7 * Math.max(0, (d - c.r) / 4);
    }
    // warren pit
    const wd = Math.hypot(x - WARREN.x, z - WARREN.z);
    if (wd < WARREN.r + 2) h -= 1.4 * (1 - Math.max(0, wd - WARREN.r + 2) / 4);
    // the walls of the valley
    const out = outside(x, z) + 3;
    if (out > 0) h += Math.pow(out, 1.55) * 0.75 + vnoise(x * 0.3, z * 0.3, seed + 9) * out * 0.5;
    return h;
  };
}

/** Grid cells on a home plot (each cell 1 unit). */
export const PLOT_W = 6;
export const PLOT_D = 6;

const LANDMARK_KINDS = [
  { k: 'tree', n: 16, r: 7, kind: 'Grove', zones: [0, 1, 3, 4], names: ['Hagmoss', 'Elderbark', 'Whispering', 'Oakheart', 'Gloaming', 'Rookwood', 'Thistledown', 'Mossback', 'Owlhollow', 'Greenmantle', 'Yewshade', 'Hazelmere'] },
  { k: 'ruin', n: 7, r: 6, kind: 'Chapel', zones: [1, 2, 3], names: ['Saint Ivo’s', 'Ashen', 'Forgotten', 'Grey Abbot’s', 'Roofless', 'Bellless', 'Candlemass', 'Pilgrim’s', 'Last Vespers'] },
  { k: 'bones', n: 11, r: 6, kind: 'Bone Field', zones: [1, 2, 3], names: ['Gnawed', 'Gorbfeast', 'Bleached', 'Picked', 'Rattling', 'Old Battle', 'Crow’s'] },
  { k: 'crystal', n: 8, r: 5, kind: 'Glimmer', zones: [1, 2, 3], names: ['Moonseep', 'Starfall', 'Pale', 'Shardmouth', 'Witchlight', 'Cold', 'Singing'] },
  { k: 'menhir', n: 8, r: 5, kind: 'Stones', zones: [0, 1, 2, 3, 4], names: ['Nine Maidens', 'Hob’s', 'Crooked', 'Merry', 'Weeping', 'Hollow', 'Sleeping Giant’s', 'Drover’s', 'Lantern'] },
  { k: 'mushroom', n: 12, r: 5, kind: 'Fairy Ring', zones: [0, 1, 3, 4], names: ['Puckmoss', 'Dewcap', 'Moonmilk', 'Toadstool', 'Bramblefoot', 'Nettle'] },
];

/**
 * Points sampled uniformly over the valley's area, between |z| aMin and aMax
 * on one side (side −1 / +1), or across the signed range when side is 0.
 */
function samplePoint(rng, aMin, aMax, inset, side = 0) {
  const zMin = side < 0 ? -aMax : aMin, zMax = side < 0 ? -aMin : aMax;
  for (let i = 0; i < 40; i++) {
    const z = rng.range(zMin, zMax);
    const x = rng.range(-VALLEY.maxX, VALLEY.maxX);
    if (outside(x, z) < -inset) return { x, z };
  }
  const z = rng.range(zMin, zMax);
  const [l, r] = edges(z);
  return { x: (l + r) / 2, z };
}

/** @param {number} seed */
export function buildWorld(seed) {
  const rng = new RNG(seed);
  const heightAt = makeHeight(seed);
  const towns = { witch: townOf(WITCH), hunter: townOf(HUNTER) };
  const ways = waystones();

  /** @type {{x:number,z:number,r:number}[]} */
  const keepOut = [];
  for (const t of Object.values(towns)) keepOut.push({ x: t.x, z: t.z, r: 27 });
  for (const s of SHRINES) keepOut.push({ x: s.x, z: s.z, r: 7 });
  for (const b of BASTIONS) keepOut.push({ x: b.x, z: b.z, r: 7 });
  for (const c of CAMPS) keepOut.push({ x: c.x, z: c.z, r: c.r + 2 });
  for (const w of ways) keepOut.push({ x: w.x, z: w.z, r: 3 });
  keepOut.push({ x: WARREN.x, z: WARREN.z, r: WARREN.r + 1 });
  const blocked = (x, z, pad = 0) => {
    if (Math.abs(x - roadX(z)) < 2.6 + pad) return true;
    for (const k of keepOut) if (Math.abs(z - k.z) < k.r + pad && Math.hypot(x - k.x, z - k.z) < k.r + pad) return true;
    return false;
  };
  const H = VALLEY.half;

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
    for (let t = 0; t < 400; t++) {
      let p;
      if (where === 'haven') p = samplePoint(rng, VALLEY.havenEdge + 18, H - 20, 14, s);
      else p = samplePoint(rng, VALLEY.frontierEdge + 16, VALLEY.havenEdge - 16, 14, s);
      const z = p.z, x = p.x;
      const hl = hinterlandAt(x, z);
      if (where === 'hinterland' && hl !== f) continue;
      if (where === 'frontier' && hl) continue;
      if (blocked(x, z, 12)) continue;
      if (lairs.some((l) => Math.hypot(l.x - x, l.z - z) < 50)) continue;
      const lvl = Math.max(3, Math.min(17, Math.round(levelAt(z)) + 2));
      const ok = kinds.filter((k) => (LAIR_KINDS[k].minLvl || 0) <= lvl);
      const kind = ok[lairs.filter((l) => l.faction === f).length % ok.length];
      const lair = { id: lairs.length, kind, name: lairName(kind), x: Math.round(x), z: Math.round(z), r: 8, lvl, faction: f, where };
      lairs.push(lair);
      keepOut.push({ x: lair.x, z: lair.z, r: lair.r + 2 });
      return;
    }
  };
  for (const f of [WITCH, HUNTER]) {
    for (let i = 0; i < 3; i++) placeLair(f, 'haven', ['nest', 'den']);
    for (let i = 0; i < 4; i++) placeLair(f, 'hinterland', ['circle', 'barrow', 'den']);
    for (let i = 0; i < 2; i++) placeLair(f, 'frontier', ['circle', 'nest', 'den']);
  }

  // ── landmarks: named places worth walking to ─────────────────────
  /** @type {{id:number,x:number,z:number,name:string,k:string}[]} */
  const landmarks = [];
  /** @type {{k:string,x:number,z:number,s:number,r:number}[]} */
  const props = [];
  const used = new Map();
  for (let i = 0; i < 72; i++) {
    const def = LANDMARK_KINDS[i % LANDMARK_KINDS.length];
    for (let tries = 0; tries < 40; tries++) {
      const { x, z } = samplePoint(rng, -H + 24, H - 24, def.r + 6);
      if (!def.zones.includes(zoneAt(z)) || blocked(x, z, def.r + 2)) continue;
      if (landmarks.some((l) => Math.abs(l.z - z) < 34 && Math.hypot(l.x - x, l.z - z) < 34)) continue;
      const pool = def.names.filter((n) => !used.has(n + def.kind));
      const prefix = pool.length ? rng.pick(pool) : rng.pick(def.names);
      used.set(prefix + def.kind, 1);
      const name = def.kind === 'Glimmer' ? `${prefix} Glimmer` : def.kind === 'Stones' ? `${prefix} Stones` : `${prefix} ${def.kind}`;
      landmarks.push({ id: landmarks.length, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, name, k: def.k });
      keepOut.push({ x, z, r: def.r });
      for (let j = 0; j < def.n; j++) {
        const a = rng.range(0, Math.PI * 2), d = def.k === 'mushroom' ? def.r * rng.range(0.8, 1) : rng.range(def.r * 0.3, def.r);
        props.push({ k: def.k, x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, s: rng.range(0.9, 1.5), r: a });
      }
      break;
    }
  }

  // ── decorative props ──────────────────────────────────────────────
  const propAt = (x, z, edge) => {
    const zi = zoneAt(z);
    const hl = hinterlandAt(x, z);
    const r = rng.next();
    let k;
    if (zi === 2) k = r < 0.35 ? 'deadtree' : r < 0.6 ? 'rock' : r < 0.75 ? 'ruin' : r < 0.9 ? 'bones' : 'crystal';
    else if (hl) k = r < 0.38 ? (zi === 1 ? 'pine' : 'tree') : r < 0.5 ? 'mushroom' : r < 0.66 ? 'rock' : r < 0.8 ? 'bush' : r < 0.9 ? 'deadtree' : 'crystal';
    else if (zi === 0 || zi === 4) k = r < 0.45 ? 'tree' : r < 0.62 ? 'bush' : r < 0.85 ? 'flowers' : 'rock';
    else k = r < 0.5 ? (zi === 1 ? 'pine' : 'tree') : r < 0.62 ? 'deadtree' : r < 0.8 ? 'rock' : r < 0.92 ? 'bush' : 'mushroom';
    props.push({ k, x, z, s: rng.range(0.75, 1.35) * (edge ? 1.25 : 1), r: rng.range(0, Math.PI * 2) });
  };
  // the open valley
  for (let i = 0; i < 9000 && props.length < 6200; i++) {
    const { x, z } = samplePoint(rng, -H + 2, H - 2, 2);
    if (blocked(x, z, 1)) continue;
    propAt(x, z, false);
  }
  // a thick fringe along the walls
  for (let i = 0; i < 2600; i++) {
    const z = rng.range(-H + 4, H - 4);
    const [l, r] = edges(z);
    const side = rng.chance(0.5) ? -1 : 1;
    const x = side < 0 ? l + rng.range(-5, 6) : r + rng.range(-6, 5);
    if (blocked(x, z, 1)) continue;
    propAt(x, z, true);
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
        if (blocked(x, z, 1.5)) continue;
        if (nodes.some((n) => Math.abs(n.z - z) < 6 && Math.hypot(n.x - x, n.z - z) < 6)) continue;
        nodes.push({ id: nodes.length, k: rng.pick(kinds), x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 });
        placed++;
      }
    }
  };
  const HE = VALLEY.havenEdge, FE = VALLEY.frontierEdge;
  addNodes(70, HE + 2, H - 6, ['timber', 'timber', 'stone', 'herb', 'herb', 'ore']);
  addNodes(110, FE + 2, HE - 2, ['timber', 'stone', 'herb', 'ore', 'ore']);
  // hinterlands are rich: extra herbs, ore and a little moonshard
  addNodes(26, FE + 8, HE - 8, ['herb', 'ore', 'moonshard', 'timber'], (x, z, side) => hinterlandAt(x, z) === (side < 0 ? WITCH : HUNTER));
  addNodes(30, 4, FE - 2, ['ore', 'moonshard', 'moonshard', 'herb', 'stone']);

  // ── monster spawns ────────────────────────────────────────────────
  /** @type {{id:number,type:string,x:number,z:number,lvl:number,n:number}[]} */
  const spawns = [];
  const addSpawns = (count, zMin, zMax, table, oneSide = false, only = null) => {
    for (const side of oneSide ? [1] : [-1, 1]) {
      let placed = 0;
      for (let tries = 0; placed < count && tries < count * 50; tries++) {
        const p = samplePoint(rng, zMin, zMax, 5, oneSide ? 0 : side);
        const x = p.x, z = p.z;
        if (only && !only(x, z)) continue;
        if (blocked(x, z, 3)) continue;
        if (spawns.some((s) => Math.abs(s.z - z) < 11 && Math.hypot(s.x - x, s.z - z) < 11)) continue;
        const roll = rng.next();
        let acc = 0, pick = table[0];
        for (const row of table) {
          acc += row.w;
          if (roll < acc) { pick = row; break; }
        }
        const bonus = hinterlandAt(x, z) ? 1 : 0;
        const lvl = Math.max(1, Math.min(25, Math.round(levelAt(z) + bonus + rng.range(-0.8, 0.8))));
        spawns.push({ id: spawns.length, type: pick.t, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, lvl, n: rng.int(pick.n[0], pick.n[1]) });
        placed++;
      }
    }
  };
  // haven: soft country behind the towns, sharper toward the frontier
  addSpawns(20, 332, H - 6, [{ t: 'gorblet', w: 1, n: [1, 2] }]);
  addSpawns(30, HE + 3, 332, [
    { t: 'gorblet', w: 0.4, n: [1, 2] },
    { t: 'gorb', w: 0.3, n: [1, 1] },
    { t: 'ashwolf', w: 0.3, n: [1, 2] },
  ]);
  // frontier, back half
  addSpawns(46, 160, HE - 3, [
    { t: 'gorb', w: 0.45, n: [1, 2] },
    { t: 'ashwolf', w: 0.35, n: [2, 3] },
    { t: 'gorb_shaman', w: 0.2, n: [1, 1] },
  ]);
  // frontier, front half: brutes start showing up
  addSpawns(42, FE + 3, 160, [
    { t: 'gorb', w: 0.32, n: [1, 2] },
    { t: 'ashwolf', w: 0.25, n: [2, 3] },
    { t: 'gorb_shaman', w: 0.25, n: [1, 1] },
    { t: 'gorb_brute', w: 0.18, n: [1, 1] },
  ]);
  // contested middle, one pass across the whole band
  addSpawns(40, -FE + 4, FE - 4, [
    { t: 'gorb_brute', w: 0.28, n: [1, 1] },
    { t: 'barrow_wight', w: 0.27, n: [1, 2] },
    { t: 'gorb', w: 0.25, n: [2, 3] },
    { t: 'gorb_shaman', w: 0.2, n: [1, 2] },
  ], true);

  // named regions for the map
  const regions = LOBES.map((L) => {
    const x = centerX(L.z) + L.side * (coreHalf(L.z) + L.w * 0.55);
    return { name: L.name, x: Math.round(x), z: L.z, faction: L.faction || null };
  });

  return {
    seed,
    heightAt,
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
  };
}

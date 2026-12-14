// @ts-check
// rev10: the Deeps, in play. The four cave networks of shared/caves.js are
// shared, lasting places: every heir down in Crow Deep is in the same Crow
// Deep. A network stands in the sim far west of the valley, at its surface x
// plus net.dx with the surface z, so the band rules (zones.js) hold below
// ground with no mapping, and "is this entity below?" is only "is its x in
// cave space?". Nothing is stored on an entity to say so.
//
// This file: going in and out by the mouths, keeping heirs and monsters on
// the cave floor and the enemy on their side of the seal, and finding a way
// through the tunnels.
import { CTILE, inCaveSpace, caveOf, caveFloor, caveWarded } from '../caves.js';
import { levelAt } from '../zones.js';
import { RNG } from '../rng.js';
import { spawnOne } from './monsters.js';

/** How near a mouth you must stand to go in, and to climb out from inside. */
export const ENTER_R = 6;
export const LEAVE_R = 4;

/** Is this entity below ground in the Deeps? */
export const below = (e) => inCaveSpace(e.x);

/** The network a sim position is in. @returns {import('../caves.js').CaveNet|null} */
export function netAt(sim, x) {
  return inCaveSpace(x) ? caveOf(sim.world.caves || [], x) : null;
}

/** The network with this id. */
export const netById = (sim, id) => (sim.world.caves || []).find((n) => n.id === id) || null;

/**
 * The mouth a player can use from where they stand: from the valley, one
 * they're near and may enter (a home mouth is its owners' alone); from
 * below, the one they can climb out of.
 * @returns {{net:any, mouth:any, out:boolean}|null}
 */
export function mouthAt(sim, p) {
  if (below(p)) {
    const net = netAt(sim, p.x);
    if (!net) return null;
    for (const m of net.mouths) if (Math.hypot(p.x - m.cx, p.z - m.cz) < LEAVE_R) return { net, mouth: m, out: true };
    return null;
  }
  for (const net of sim.world.caves || []) {
    for (const m of net.mouths) {
      if (Math.abs(p.z - m.z) > ENTER_R || Math.hypot(p.x - m.x, p.z - m.z) > ENTER_R) continue;
      if (m.kind === 'home' && p.faction !== net.owner) continue;
      return { net, mouth: m, out: false };
    }
  }
  return null;
}

/** A free floor spot near (sx, sz) in sim space, for arriving below. */
function landNear(net, sx, sz, faction, rng) {
  for (let i = 0; i < 12; i++) {
    const x = sx + (i ? rng.range(-1.5, 1.5) : 0), z = sz + (i ? rng.range(-1.5, 1.5) : 0);
    if (fits(net, x, z, 0.45, faction, null)) return { x, z };
  }
  return { x: sx, z: sz };
}

/** Go down into a network by the mouth you stand at. */
export function enter(sim, p, mouthId) {
  if (p.inst) return { ok: false, msg: 'You are already below' };
  if (below(p)) return { ok: false, msg: 'You are already below' };
  const at = mouthAt(sim, p);
  if (!at || (mouthId && at.mouth.id !== mouthId)) return { ok: false, msg: 'Walk to the cave mouth to go in' };
  if (sim.time - p.lastHit < 3) return { ok: false, msg: 'Not while you are under attack' };
  const { net, mouth } = at;
  const to = landNear(net, mouth.cx, mouth.cz, p.faction, sim.rng);
  sim.arrive(p, { x: to.x, z: to.z }, `You go down into ${net.name}`);
  sim.emit({ e: 'fx', k: 'arrive', id: p.id, x: p.x, z: p.z });
  // the first time the other side goes in by the flank, the valley hears of it
  if (net.owner !== p.faction) {
    const seen = (sim.caveRaided ||= new Set());
    if (!seen.has(net.id)) {
      seen.add(net.id);
      sim.feedLine(`${p.faction === 'witch' ? 'Witches have' : 'Hunters have'} gone down into ${net.name}`, 'delve');
    }
  }
  return { ok: true, msg: `You go down into ${net.name}` };
}

/** Climb out by the mouth you stand under. */
export function leave(sim, p) {
  const at = mouthAt(sim, p);
  if (!at || !at.out) return { ok: false, msg: 'Find a way out first' };
  const { net, mouth } = at;
  // step out a little into the valley, away from the wall
  const step = net.side < 0 ? 1.8 : -1.8;
  sim.arrive(p, { x: mouth.x + step + sim.rng.range(-0.6, 0.6), z: mouth.z + sim.rng.range(-1, 1) }, `You climb out of ${net.name}`);
  sim.emit({ e: 'fx', k: 'arrive', id: p.id, x: p.x, z: p.z });
  return { ok: true, msg: `You climb out of ${net.name}` };
}

/** Which side may an entity stand on: a heir's faction, a pet's owner's. */
const sideOf = (e) => (e.t === 'p' ? e.faction : e.ally ? e.ally.faction : null);

/**
 * May an entity of this side stand at sim point (x, z)? A monster never
 * crosses the seal from the side it was born on, either way: the seal
 * holds the deep things in as well as the raiders out.
 */
function fits(net, x, z, r, faction, homeWarded) {
  const sx = x - net.dx;
  const ok = (a, b) => {
    if (!caveFloor(net, a, b)) return false;
    if (faction) return faction === net.owner || !caveWarded(net, b);
    if (homeWarded != null) return caveWarded(net, b) === homeWarded;
    return true;
  };
  return ok(sx - r, z - r) && ok(sx + r, z - r) && ok(sx - r, z + r) && ok(sx + r, z + r);
}

/**
 * Keep an entity on the cave floor and on its side of the seal: if it
 * walked into rock (or into the cold light), keep whichever axis still
 * holds, as the delves do.
 */
export function clamp(sim, e, ox, oz) {
  const net = netAt(sim, ox) || netAt(sim, e.x);
  if (!net) return;
  const r = Math.min(0.45, (e.r || 0.5) * 0.7);
  const fac = sideOf(e);
  const hw = fac ? null : e.home ? caveWarded(net, e.home.z) : null;
  const ok = (x, z) => fits(net, x, z, r, fac, hw);
  if (ok(e.x, e.z)) return;
  if (ok(e.x, oz)) e.z = oz;
  else if (ok(ox, e.z)) e.x = ox;
  else if (ok(ox, oz)) { e.x = ox; e.z = oz; }
  else {
    // stuck in the rock already (set down a little off the floor): step to the nearest open tile
    const X0 = net.x0 + net.dx, i0 = Math.floor((ox - X0) / CTILE), j0 = Math.floor((oz - net.z0) / CTILE);
    for (let R = 1; R < 5; R++) for (let j = j0 - R; j <= j0 + R; j++) for (let i = i0 - R; i <= i0 + R; i++) {
      const x = X0 + (i + 0.5) * CTILE, z = net.z0 + (j + 0.5) * CTILE;
      if (ok(x, z)) { e.x = x; e.z = z; return; }
    }
    e.x = ox; e.z = oz;
  }
}

/** Is the straight line between two sim points walkable for this side? */
function clearLine(net, ax, az, bx, bz, fac, hw) {
  const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / (CTILE * 0.4));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (!fits(net, ax + (bx - ax) * t, az + (bz - az) * t, 0.4, fac, hw)) return false;
  }
  return true;
}

/** How many tiles around the start a path search may look (a network is up to ~240 tiles long). */
const WIN = 48;

/**
 * Where an entity below should head to reach (tx, tz): straight there if
 * the way is clear, else the next corner of a breadth-first path over the
 * tiles near it. Cached for half a second per entity.
 * @returns {{x:number, z:number}|null}
 */
export function steer(sim, e, tx, tz) {
  const net = netAt(sim, e.x);
  if (!net) return null;
  const fac = sideOf(e);
  const hw = fac ? null : e.home ? caveWarded(net, e.home.z) : null;
  if (clearLine(net, e.x, e.z, tx, tz, fac, hw)) return { x: tx, z: tz };
  const c = e.steerC;
  if (c && c.t > sim.time && Math.abs(c.tx - tx) < 1.5 && Math.abs(c.tz - tz) < 1.5) return c.p;
  const X0 = net.x0 + net.dx, Z0 = net.z0;
  const N = net.N, Nz = net.Nz;
  const sx = Math.floor((e.x - X0) / CTILE), sz = Math.floor((e.z - Z0) / CTILE);
  let gx = Math.floor((tx - X0) / CTILE), gz = Math.floor((tz - Z0) / CTILE);
  // search a window round the start; a goal beyond it is aimed at through its edge
  const wx0 = Math.max(0, sx - WIN), wz0 = Math.max(0, sz - WIN), wx1 = Math.min(N - 1, sx + WIN), wz1 = Math.min(Nz - 1, sz + WIN);
  gx = Math.max(wx0, Math.min(wx1, gx)); gz = Math.max(wz0, Math.min(wz1, gz));
  const W = wx1 - wx0 + 1, Hh = wz1 - wz0 + 1;
  const open = (i, j) => {
    if (net.tiles[j * N + i] !== 1) return false;
    const z = Z0 + (j + 0.5) * CTILE;
    if (fac) return fac === net.owner || !caveWarded(net, z);
    if (hw != null) return caveWarded(net, z) === hw;
    return true;
  };
  // the goal tile may be rock (aiming at a wall-hugger): take the nearest open one
  if (!open(gx, gz)) {
    let best = -1, bd = 1e9;
    for (let j = Math.max(wz0, gz - 3); j <= Math.min(wz1, gz + 3); j++) for (let i = Math.max(wx0, gx - 3); i <= Math.min(wx1, gx + 3); i++) {
      const d = (i - gx) ** 2 + (j - gz) ** 2;
      if (d < bd && open(i, j)) { bd = d; best = j * N + i; }
    }
    if (best < 0) return { x: tx, z: tz };
    gx = best % N; gz = (best / N) | 0;
  }
  const L = (i, j) => (j - wz0) * W + (i - wx0);
  const from = new Int32Array(W * Hh).fill(-1);
  const q = new Int32Array(W * Hh);
  let h = 0, tl = 0;
  const g = L(gx, gz), start = L(Math.max(wx0, Math.min(wx1, sx)), Math.max(wz0, Math.min(wz1, sz)));
  from[g] = g; q[tl++] = g;
  while (h < tl) {
    const k = q[h++];
    if (k === start) break;
    const i = (k % W) + wx0, j = ((k / W) | 0) + wz0;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + di, nj = j + dj;
      if (ni < wx0 || nj < wz0 || ni > wx1 || nj > wz1) continue;
      const nk = L(ni, nj);
      if (from[nk] >= 0 || !open(ni, nj)) continue;
      from[nk] = k; q[tl++] = nk;
    }
  }
  if (from[start] < 0) return { x: tx, z: tz };
  // walk the path and aim for the farthest tile still in plain sight
  const pos = (k) => ({ x: X0 + ((k % W) + wx0 + 0.5) * CTILE, z: Z0 + (((k / W) | 0) + wz0 + 0.5) * CTILE });
  let k = start, aim = from[start];
  for (let i = 0; i < 12 && k !== g; i++) {
    k = from[k];
    const P = pos(k);
    if (clearLine(net, e.x, e.z, P.x, P.z, fac, hw)) aim = k; else break;
  }
  const p = pos(aim);
  e.steerC = { t: sim.time + 0.5, tx, tz, p };
  return p;
}

// ── who lives down there ─────────────────────────────────────────────

/**
 * The level of the Deeps at a spot: always a step harder than the ground
 * above, and harder the deeper you go (content plan C2). depth runs 0 at
 * the home mouth to 1 at the deep hall.
 */
export function levelBelow(z, depth) {
  return Math.max(1, Math.min(25, Math.round(levelAt(z)) + 1 + Math.round(2 * depth)));
}

/** The networks with the underground river in them (the long ones). */
export const FLOODED = new Set(['crowdeep', 'candledeep']);

/**
 * What lives at a spot, by level and by whether the network is wet. The
 * Deeps' own monsters join these once they land (content plan C4).
 * @returns {[string, number][]} [type, weight]
 */
export function poolAt(net, lvl, depth) {
  const wet = FLOODED.has(net.id);
  /** @type {[string, number][]} */
  const P = [];
  if (depth < 0.35) P.push(['thornling', 2]);
  if (lvl >= 8) P.push(['gloomweaver', 3]);
  if (lvl >= 10 && !wet) P.push(['knocker', 3]);
  if (wet) P.push(['greenteeth', 2]);
  if (lvl >= 14) P.push(['skeleton', 2]);
  if (lvl >= 18) P.push(['ghoul', 2]);
  if (!P.length || lvl < 6) P.push(['ashwolf', 2]);
  return P;
}

/**
 * Fill the Deeps with their monsters, on their own random stream so the
 * old valley's spawns, and the sim's own dice, are untouched.
 */
export function initCaves(sim) {
  const nets = sim.world.caves || [];
  const rng = new RNG(((sim.opts.seed >>> 0) ^ 0xdee9) >>> 0);
  sim.caveSpawns = [];
  const keep = sim.rng;
  sim.rng = rng; // spawnOne throws its own dice for where round the spot a monster stands
  try {
    for (const net of nets) {
      for (const s of net.spots) {
        const lvl = levelBelow(s.z, s.depth);
        const pool = poolAt(net, lvl, s.depth).flatMap(([t, w]) => Array(w).fill(t));
        const n = lvl < 8 ? 1 : rng.int(1, 2);
        const sp = { type: rng.pick(pool), x: s.x + net.dx, z: s.z, lvl, n, cave: net.id };
        sim.caveSpawns.push(sp);
        for (let i = 0; i < n; i++) {
          const m = spawnOne(sim, sp, lvl, { spread: rng.range(0, 1.5) });
          if (!fits(net, m.x, m.z, 0.45, null, null)) { m.x = sp.x; m.z = sp.z; }
        }
      }
    }
  } finally {
    sim.rng = keep;
  }
}
// ── hooks the sim calls through shared/sim/specials.js ───────────────

/** Monster behaviours by key (`special` in shared/data/monsters_caves.js). @type {Record<string, any>} */
export const SPECIAL = {};

export function tick(sim) { void sim; }
export function tickPlayer(sim, p) { void sim; void p; }
export function onBlow(sim, src, byP, tgt, amt, o) { void sim; void src; void byP; void tgt; void amt; void o; }
/** @returns {Record<string, any>} */
export function view(sim, p) { void sim; void p; return {}; }
/** The 'area' command (cmd.k names what to do): a result, or null when it isn't this half's. @returns {any} */
export function command(sim, p, cmd) {
  switch (cmd.k) {
    case 'cave': return enter(sim, p, String(cmd.id || ''));
    case 'cave_exit': return leave(sim, p);
  }
  return null;
}
/** @returns {boolean} */
export function botBrain(sim, p, B) { void sim; void p; void B; return false; }

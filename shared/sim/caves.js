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
import { CTILE, inCaveSpace, caveOf, caveFloor, caveWarded, dressOf, caveWet, FLOODED } from '../caves.js';
import { levelAt, levelAtXZ, deathRulingAt } from '../zones.js';
import { RNG } from '../rng.js';
import { DT } from '../constants.js';
import { MONSTERS } from '../data/monsters.js';
import { spawnOne } from './monsters.js';
import { damage, beguile } from './combat.js';
import { furious } from './fury.js';
import { keeperTrophy } from './economy.js';
import * as fires from './fires.js';
import * as hazards from './hazards.js';

export { FLOODED };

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

/**
 * A heir knocked out below (under their own haven or frontier, where it is
 * "fallen, not slain") wakes just outside their network's home mouth, wounded;
 * the bag stays down in the dark where they fell. Elsewhere: null.
 * @returns {{x:number, z:number, name:string}|null}
 */
export function wakeAt(sim, p) {
  if (!below(p)) return null;
  const net = netAt(sim, p.x);
  if (!net) return null;
  const own = net.owner === p.faction ? net : (sim.world.caves || []).find((n) => n.owner === p.faction && n.side === net.side) || null;
  const m = own?.mouths.find((x) => x.kind === 'home');
  if (!m) return null;
  return { x: m.x + (own.side < 0 ? 1.8 : -1.8) + sim.rng.range(-0.6, 0.6), z: m.z + sim.rng.range(-1, 1), name: own.name };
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

/**
 * What lives at a spot, by level and by whether the network is wet: the
 * valley's cave-dwellers and the Deeps' own (content plan C4).
 * @returns {[string, number][]} [type, weight]
 */
export function poolAt(net, lvl, depth) {
  const wet = FLOODED.has(net.id);
  /** @type {[string, number][]} */
  const P = [];
  if (depth < 0.35) P.push(['thornling', 2]);
  if (lvl >= 6) P.push(['lampmoth', 1]);
  if (lvl >= 8) P.push(['gloomweaver', 2]);
  if (lvl >= 9) P.push(['hushhob', 3]);
  if (lvl >= 10 && !wet) P.push(['knocker', 2]);
  if (wet) P.push(['greenteeth', 2]);
  if (lvl >= 14) P.push(['skeleton', 2]);
  if (lvl >= 16 && depth >= 0.5) P.push(['blindworm', 2]);
  if (lvl >= 18) P.push(['ghoul', 2]);
  if (!P.length || lvl < 6) P.push(['ashwolf', 2]);
  return P;
}

/** The keeper of a network's deep hall: the Knucker where the river runs, Old Hob in the dry. */
export const keeperOf = (net) => (FLOODED.has(net.id) ? 'knucker' : 'old_hob');
/** Keepers' level, and how long until one comes back after it falls (halved on Raid Night). */
export const KEEPER_LVL = 24, KEEPER_RESPAWN = 600;

/** The flanks' share of the contested middle's monsters (content plan C8b). */
const FLANK_POOL = [['gorb_brute', 3], ['barrow_wight', 2], ['gorb', 3], ['gorb_shaman', 2], ['skeleton', 3]];

const seedOf = (sim) => sim.world.seed >>> 0;

/**
 * Fill the Deeps: their monsters, their keepers, their fires, and the
 * flanks' monsters, on their own random stream so the old valley's spawns,
 * and the sim's own dice, are untouched.
 */
export function initCaves(sim) {
  const nets = sim.world.caves || [];
  const rng = new RNG((seedOf(sim) ^ 0xdee9) >>> 0);
  sim.caveSpawns = [];
  sim.caveKeepers = [];
  const keep = sim.rng;
  sim.rng = rng; // spawnOne throws its own dice for where round the spot a monster stands
  try {
    for (const net of nets) {
      for (const s of net.spots) {
        const lvl = levelBelow(s.z, s.depth);
        const pool = poolAt(net, lvl, s.depth).flatMap(([t, w]) => Array(w).fill(t));
        const type = rng.pick(pool);
        const n = type === 'lampmoth' ? rng.int(4, 6) : lvl < 8 ? 1 : rng.int(1, 2);
        const sp = { type, x: s.x + net.dx, z: s.z, lvl, n, cave: net.id };
        sim.caveSpawns.push(sp);
        for (let i = 0; i < n; i++) {
          const m = spawnOne(sim, sp, lvl, { spread: rng.range(0, type === 'lampmoth' ? 2.5 : 1.5) });
          if (!fits(net, m.x, m.z, 0.45, null, null)) { m.x = sp.x; m.z = sp.z; }
        }
      }
      // the keeper of the deep hall
      const hall = net.chambers.find((c) => c.kind === 'hall');
      if (hall) {
        const type = keeperOf(net);
        const sp = { type, x: hall.x + net.dx, z: hall.z, lvl: KEEPER_LVL, n: 1, cave: net.id, keeper: type, respawn: KEEPER_RESPAWN };
        sim.caveKeepers.push(sp);
        const m = spawnOne(sim, sp, KEEPER_LVL, { spread: 0, leash: 26 });
        m.keeper = type;
      }
    }
    // the flanks, the contested ground round the enemy's way in
    const byFlank = new Map();
    for (const s of sim.world.flankSpots || []) { const k = s.flank ?? s.id ?? 'flank'; if (!byFlank.has(k)) byFlank.set(k, []); byFlank.get(k).push(s); }
    const pool = FLANK_POOL.flatMap(([t, w]) => Array(w).fill(t));
    for (const spots of byFlank.values()) {
      for (const s of spots.slice(5, 13)) {
        const lvl = Math.max(1, Math.min(25, Math.round(levelAtXZ(s.x, s.z))));
        const type = rng.pick(pool);
        const sp = { type, x: s.x, z: s.z, lvl, n: 1, flank: true };
        sim.caveSpawns.push(sp);
        spawnOne(sim, sp, lvl, { spread: rng.range(0, 1.5) });
      }
    }
  } finally {
    sim.rng = keep;
  }
  // braziers and old miners' lamps, cold until someone lights them
  for (const net of nets) {
    for (const f of dressOf(net, seedOf(sim)).fires) {
      fires.add(sim, { x: f.x + net.dx, z: f.z, kind: f.kind, name: f.name, warm: 0, light: f.kind === 'brazier' ? 9 : 7, burn: 300, tag: { cave: net.id } });
    }
  }
}

// ── light and the dark (content plan C3) ─────────────────────────────

/** Metres a heir sees below with the lantern lit, and in the dark (night-eye). */
export const LIT_SIGHT = { hunter: 12, witch: 11 }, DARK_SIGHT = { witch: 6, hunter: 3 };
/** How far off monsters notice a heir below: lit, and in the dark. */
export const NOTICE_LIT = 16, NOTICE_DARK = 4;
/** How far lamp-moths come from to a light. */
export const MOTH_DRAW = 20;
/** A light near enough a blackdamp pocket that the flame shrinks (the old miners' warning). */
const DAMP_WARN = 4;

const dressFor = (sim, net) => dressOf(net, seedOf(sim));

/** Is a sim point inside one of a network's pockets (blackdamp, firedamp, weak roof)? */
function inPocket(net, list, x, z, pad = 0) {
  const sx = x - net.dx;
  for (const k of list) if (Math.hypot(sx - k.x, z - k.z) <= k.r + pad) return k;
  return null;
}

/** Is a monster in a spot lit by a heir's lantern or a fire? */
function inLight(sim, x, z) {
  if (fires.near(sim, x, z, 9).some((f) => Math.hypot(f.x - x, f.z - z) <= f.light)) return true;
  for (const p of sim.players) if (!p.dead && p.lit && Math.abs(p.x - x) < 8 && Math.hypot(p.x - x, p.z - z) <= 6) return true;
  return false;
}

/**
 * How near a monster that has a heir in its sights notices them below
 * (called from monsters.js for every heir below with a notice radius set).
 * Blind things don't care for light; moths come to it from far off; the
 * rest see a lit heir from NOTICE_LIT and a dark one only from NOTICE_DARK.
 */
export function noticeAt(d, r, p) {
  if (d.blind) return r;
  if (d.special === 'lightdraw') return p.lit ? MOTH_DRAW : Math.min(r, NOTICE_DARK);
  if (p.lit) return r >= d.aggro ? Math.max(r, NOTICE_LIT) : r;
  return Math.min(r, NOTICE_DARK);
}

/** Below ground monsters look this far for a heir, and give up the chase beyond this. */
export const SEARCH_R = MOTH_DRAW, GIVE_UP_R = 24;

/** Below ground, black water slows like a river; elsewhere null (the valley's own water rules). */
export function wetAt(sim, e) {
  const net = netAt(sim, e.x);
  if (!net) return 0;
  return caveWet(net, seedOf(sim), e.x - net.dx, e.z) ? 0.6 : 0;
}

/** The light a heir carries below and how far they see, every tick. */
function lightOf(sim, p, net) {
  const t = sim.time;
  if (p.lamp == null) p.lamp = p.faction === 'hunter';
  const lampOn = !!p.lamp && !(p.snuffUntil > t);
  const fury = furious(sim, p);
  p.lit = lampOn || fury || p.glowUntil > t || p.flashUntil > t;
  const fac = p.faction === 'witch' ? 'witch' : 'hunter';
  let sight = (lampOn ? LIT_SIGHT[fac] : DARK_SIGHT[fac]) + (p.gearDark || 0);
  if (fury) sight = Math.max(sight, 9);
  if (p.glowUntil > t) sight = Math.max(sight, 5);
  if (p.flashUntil > t) sight = Math.max(sight, 9);
  for (const f of fires.near(sim, p.x, p.z, 12)) if (Math.hypot(f.x - p.x, f.z - p.z) <= f.light) sight = Math.max(sight, 10);
  // the flame shrinks at the edge of bad air
  p.dampNear = !!inPocket(net, dressFor(sim, net).damp, p.x, p.z, DAMP_WARN);
  if (p.dampNear && lampOn) sight = Math.max(3, sight - 4);
  p.caveSight = sight;
  p.noticeR = p.lit ? NOTICE_LIT : NOTICE_DARK;
}

/** Clear the cave state when a heir is back in the daylight. */
function surface(p) {
  if (p.noticeR == null && !p.lit) return;
  p.lit = false; p.noticeR = null; p.caveSight = 0; p.dampNear = false;
}

// ── noise (the hush-hobs and Old Hob hunt by ear) ─────────────────────

/** How long a noise lingers to be heard. */
const NOISE_T = 2;

/** Something made a noise below: a blow, a dodge, a fire going up. */
function noise(sim, x, z, id) {
  const list = (sim.caveNoise ||= []);
  list.push({ x, z, id, until: sim.time + NOISE_T });
  if (list.length > 64) list.splice(0, list.length - 64);
  // a cracked roof comes down on a fight beneath it
  const net = netAt(sim, x);
  if (!net) return;
  const roof = inPocket(net, dressFor(sim, net).roofs, x, z);
  if (!roof) return;
  const cd = (sim.roofCd ||= {}), key = `${net.id}:${roof.x}:${roof.z}`;
  if ((cd[key] || 0) > sim.time) return;
  cd[key] = sim.time + 45;
  hazards.rockfall(sim, roof.x + net.dx, roof.z, roof.r, 1.2, 0.18);
}

/** The loudest heir a listener can hear from where it stands, or null. */
function heard(sim, m, R) {
  let best = null, bd = R;
  for (const n of sim.caveNoise || []) {
    if (n.until < sim.time) continue;
    const d = Math.hypot(n.x - m.x, n.z - m.z);
    if (d > bd) continue;
    const e = sim.ents.get(n.id);
    if (!e || e.dead || e.t !== 'p' || !below(e) || e.veilUntil > sim.time) continue;
    bd = d; best = e;
  }
  return best;
}

// ── the Deeps' own monsters ──────────────────────────────────────────

/** A step toward (x, z) for a monster taking its own tick (the passages, the rock, the seal). */
function step(sim, m, x, z, speed) {
  if (m.rootT > 0) return;
  const w = steer(sim, m, x, z);
  if (w) { x = w.x; z = w.z; }
  const dx = x - m.x, dz = z - m.z, d = Math.hypot(dx, dz);
  if (d < 0.05) { m.moving = false; return; }
  const s = Math.min(d, speed * DT);
  const ox = m.x, oz = m.z;
  m.x += (dx / d) * s; m.z += (dz / d) * s;
  sim.unblock(m, ox, oz);
  m.rot = Math.atan2(dx, dz);
  m.moving = true;
}

/**
 * Under the floor (the blindworm) or under the black water (the Knucker):
 * it can't be struck, only a ripple shows, and it comes up under its
 * target with a telegraphed slam. True while it is down there.
 */
function underway(sim, m, d, tgt) {
  const t = sim.time;
  if (!(m.under > t)) {
    if (m.under) { m.under = 0; m.veilUntil = 0; }
    return false;
  }
  if (tgt && !tgt.dead) step(sim, m, tgt.x, tgt.z, d.speed * 2.2);
  if (m.under - t < DT * 1.5 || (tgt && Math.hypot(tgt.x - m.x, tgt.z - m.z) < 1)) {
    // surface under them with the red ring
    m.under = 0; m.veilUntil = 0;
    if (tgt && !tgt.dead && d.slam) { m.wind = d.slam.wind; m.wx = tgt.x; m.wz = tgt.z; m.atkCd = Math.max(m.atkCd, d.atk); }
  }
  return true;
}

function sink(sim, m, secs) {
  m.under = sim.time + secs; m.veilUntil = m.under; m.wind = 0; m.moving = true;
  sim.emit({ e: 'fx', k: 'fade', id: m.id, x: m.x, z: m.z });
}

const live = (sim, id) => { const e = id != null ? sim.ents.get(id) : null; return e && !e.dead ? e : null; };

/** Monster behaviours by key (`special` in shared/data/monsters_caves.js). @type {Record<string, any>} */
export const SPECIAL = {
  // lamp-moths: come to any light; three on one heir put the lantern out
  lightdraw: {
    think(sim, m) {
      if (m.target != null || (sim.tickN + m.id) % 10) return false;
      // a lit fire draws the idle ones to circle it
      const f = fires.closest(sim, m.x, m.z, MOTH_DRAW);
      if (f && fires.isLit(sim, f) && Math.hypot(f.x - m.home.x, f.z - m.home.z) < m.leashR - 2) { m.wx2 = f.x + sim.rng.range(-1.5, 1.5); m.wz2 = f.z + sim.rng.range(-1.5, 1.5); m.wanderAt = sim.time + 3; }
      return false;
    },
    onHit(sim, m, tgt) {
      if (tgt.t !== 'p' || !tgt.lamp || tgt.snuffUntil > sim.time) return;
      let n = 0;
      for (const x of sim.monsters) if (!x.dead && x.type === 'lampmoth' && x.target === tgt.id && Math.hypot(x.x - tgt.x, x.z - tgt.z) < 3) n++;
      if (n < 3) return;
      tgt.snuffUntil = sim.time + 5;
      sim.toast(tgt, 'The moths have put your lantern out', 'warn');
    },
  },
  // hush-hobs and Old Hob: blind, they come to noise, and the hobs keep out of the light
  hearing: {
    think(sim, m, d) {
      const t = sim.time;
      if (d.scream && !m.screamed && m.hp < m.maxHp * 0.5) {
        m.screamed = true;
        for (const e of sim.near(m.x, m.z, 6)) if (e.t === 'p' && !e.dead && Math.hypot(e.x - m.x, e.z - m.z) <= 6) beguile(sim, e, 1.5);
        sim.emit({ e: 'fx', k: 'enrage', id: m.id, x: m.x, z: m.z });
      }
      if (m.wind > 0 || m.leash) return false;
      const tgt = live(sim, m.target);
      if (!tgt && (sim.tickN + m.id) % 5 === 0) {
        const e = heard(sim, m, d.hear || 14);
        if (e && Math.hypot(e.x - m.home.x, e.z - m.home.z) < m.leashR + 4) { m.target = e.id; return false; }
      }
      // light-shy: a hush-hob won't come into the light unless struck from it
      if (tgt && !m.keeper && !(m.provoked > t) && inLight(sim, tgt.x, tgt.z)) {
        const dd = Math.hypot(tgt.x - m.x, tgt.z - m.z);
        if (dd < 7) { m.moving = false; m.rot = Math.atan2(tgt.x - m.x, tgt.z - m.z); }
        else step(sim, m, tgt.x, tgt.z, d.speed * 0.6);
        m.atkCd = Math.max(0, m.atkCd - DT);
        return true;
      }
      return false;
    },
  },
  // the blindworm: under the floor between bites
  burrow: {
    think(sim, m, d) {
      const tgt = live(sim, m.target);
      if (underway(sim, m, d, tgt)) return true;
      if (!tgt || m.wind > 0 || m.leash) return false;
      if (sim.time > (m.burrowAt || 0) && Math.hypot(tgt.x - m.x, tgt.z - m.z) > 4) {
        m.burrowAt = sim.time + 8;
        sink(sim, m, Math.min(4, 0.6 + Math.hypot(tgt.x - m.x, tgt.z - m.z) / (d.speed * 2.2)));
        return true;
      }
      return false;
    },
  },
  // the Knucker: under the black water every 14 s, then up under a heir
  dive: {
    think(sim, m, d) {
      const tgt = live(sim, m.target);
      if (underway(sim, m, d, tgt)) return true;
      if (!tgt || m.wind > 0 || m.leash) return false;
      if (!m.diveAt) m.diveAt = sim.time + 14;
      if (sim.time > m.diveAt) { m.diveAt = sim.time + 14; sink(sim, m, 3); return true; }
      return false;
    },
    onKill: keeperFell,
  },
  // the mining crew's foreman: a keeper woken for one House
  foreman: { onKill: keeperFell },
};
SPECIAL.hearing.onKill = keeperFell;

/** A keeper of the Deeps falls: its trophy, now and then, and the valley hears. */
function keeperFell(sim, m, p) {
  if (!m.keeper || !p) return;
  keeperTrophy(sim, p, m.keeper, m.level, m.keeper === 'foremans_bones' ? 1 : 0.12);
  const net = netAt(sim, m.x);
  const d = MONSTERS[m.type];
  if (net) sim.feedLine(`${p.name} slew ${d.name.startsWith('The ') ? d.name.replace('The ', 'the ') : d.name} in ${net.name}`, 'delve');
}

// ── hazards (content plan C5) ────────────────────────────────────────

/** Fire that sets off firedamp: what the plan names, by its fx. */
const FIRE_FX = new Set(['hexfire', 'doom', 'holywater', 'wrath', 'zeal', 'flare']);
const BLAST_FRAC = 0.4, BLAST_R = 5, BLAST_CD = 120;

/** Set off a firedamp pocket: everything within 5 m, the one who lit it too. */
function blast(sim, net, k) {
  const cd = (sim.dampCd ||= {}), key = `${net.id}:${k.x}:${k.z}`;
  if ((cd[key] || 0) > sim.time) return;
  cd[key] = sim.time + BLAST_CD;
  const x = k.x + net.dx, z = k.z;
  for (const e of sim.near(x, z, BLAST_R + 1)) {
    if (e.dead || (e.t !== 'p' && e.t !== 'm') || e.boss || Math.hypot(e.x - x, e.z - z) > BLAST_R + (e.r || 0)) continue;
    damage(sim, null, e, e.maxHp * BLAST_FRAC, { raw: true });
  }
  sim.emit({ e: 'fx', k: 'slam', x, z, r: BLAST_R });
  sim.emit({ e: 'fx', k: 'firedamp', x, z, r: BLAST_R });
}

/** Read this tick's new events for fire below: firedamp, light flashes, noise. */
function watchFire(sim) {
  const ev = sim.events;
  if (ev !== sim.cvEv) { sim.cvEv = ev; sim.cvI = 0; }
  for (let i = sim.cvI; i < ev.length; i++) {
    const e = ev[i];
    if (e.e !== 'fx' || !FIRE_FX.has(e.k) || !inCaveSpace(e.x)) continue;
    const net = netAt(sim, e.x);
    if (!net) continue;
    const k = inPocket(net, dressFor(sim, net).firedamp, e.x, e.z, e.r || 0);
    if (k) blast(sim, net, k);
    // a burst of fire lights the caster up for a moment (and draws moths)
    const p = e.id != null ? sim.ents.get(e.id) : null;
    if (p && p.t === 'p') p.flashUntil = sim.time + 1;
    else for (const q of sim.near(e.x, e.z, 4)) if (q.t === 'p') q.flashUntil = sim.time + 1;
    noise(sim, e.x, e.z, p?.t === 'p' ? p.id : null);
  }
  sim.cvI = ev.length;
  // Rain of Cinders burning in a pocket
  if (sim.tickN % 10 === 0) for (const z of sim.zones) {
    if (z.k !== 'cinders' || !inCaveSpace(z.x)) continue;
    const net = netAt(sim, z.x);
    const k = net && inPocket(net, dressFor(sim, net).firedamp, z.x, z.z, z.r || 0);
    if (k) blast(sim, net, k);
  }
}

/** Bad air: AP and health drain each second inside; a canary goes quiet near it. */
function breathe(sim, p, net) {
  if (sim.tickN % 20 !== p.id % 20) return;
  const D = dressFor(sim, net).damp;
  if (inPocket(net, D, p.x, p.z)) {
    p.ap = Math.max(0, (p.ap || 0) - 4);
    damage(sim, null, p, p.maxHp * 0.005, { raw: true, dot: true });
    if (!(p.dampToast > sim.time)) { p.dampToast = sim.time + 20; sim.toast(p, 'Bad air: you can barely breathe', 'warn'); }
  } else if (p.equip?.trinket && p.equip.trinket.k === 'canary_cage' && inPocket(net, D, p.x, p.z, 8) && !(p.canaryAt > sim.time)) {
    p.canaryAt = sim.time + 30;
    sim.toast(p, 'Your canary has gone quiet', 'warn');
  }
}

// ── the Sump, the Names Wall, lost packs and named places (C7, C8) ───

/** How near you stand to read the Names Wall or search a pack. */
export const READ_R = 4;

/** The thing a heir below stands at that the context button can use, or null. */
export function featureAt(sim, p) {
  const net = netAt(sim, p.x);
  if (!net) return null;
  const D = dressFor(sim, net), sx = p.x - net.dx;
  if (Math.hypot(sx - D.wall.x, p.z - D.wall.z) < READ_R) return { k: 'names', net };
  for (const k of D.packs) if (Math.hypot(sx - k.x, p.z - k.z) < READ_R) return { k: 'pack', net, pack: k };
  return null;
}

/** The names cut into a network's wall: this season's fallen of its side who died below. */
export function namesOn(sim, net) {
  return (sim.memorial || []).filter((r) => r.season === sim.season.n && r.cave && r.faction === net.owner).map((r) => r.heir);
}

/** Lines the lost packs hold, one for each pack in a network. */
const PACK_LORE = [
  'A dented lamp, its glass blacked with soot. "Vane" is scratched on the base.',
  'A tally board: forty marks for the shift, and a last one cut deep, then nothing.',
];

function readWall(sim, p, net) {
  const names = namesOn(sim, net);
  if (!names.length) return { ok: true, msg: `The wall in ${net.name} is bare. No ${net.owner === 'witch' ? 'witch' : 'hunter'} has fallen below this season.` };
  const shown = names.slice(-6);
  return { ok: true, msg: `Cut into the rock: ${shown.join(', ')}${names.length > shown.length ? `, and ${names.length - shown.length} more` : ''}.` };
}

function searchPack(sim, p, net, pack) {
  const L = p.ledger;
  const got = (L.packs ||= []);
  if (got.includes(pack.id)) return { ok: false, msg: 'You have searched this pack already' };
  got.push(pack.id);
  const gold = 10 + p.level * 3;
  p.bag.gold += gold; L.gold += gold;
  const i = +pack.id.slice(-1) || 0;
  sim.emit({ e: 'gain', to: p.id, gold, got: [], x: p.x, z: p.z });
  // the lamp and the tally both found: the foreman rises in the Sump for this House
  const both = got.filter((g) => g.startsWith(net.id + ':pack')).length >= 2;
  if (both) wakeForeman(sim, p, net);
  return { ok: true, msg: `${PACK_LORE[i % PACK_LORE.length]} (+${gold} gold)${both ? ' Something stirs down in the Sump.' : ''}` };
}

/** The Last Shift's end: the crew's foreman, risen in the Sump for the House that found their things. */
function wakeForeman(sim, p, net) {
  const hall = net.chambers.find((c) => c.kind === 'hall');
  if (!hall) return;
  for (const m of sim.monsters) if (m.type === 'foremans_bones' && !m.dead && m.owners?.has(p.houseId)) return;
  const lvl = Math.max(12, Math.min(25, p.level + 1));
  const sp = { type: 'foremans_bones', x: hall.x + net.dx, z: hall.z + (net.owner === 'witch' ? 4 : -4), lvl, n: 1, once: true };
  const m = spawnOne(sim, sp, lvl, { owners: new Set([p.houseId]), leash: 30, spread: 0 });
  m.keeper = 'foremans_bones';
  clamp(sim, m, sp.x, sp.z);
}

/** Toast a named place below the first time a heir walks into it. */
function discover(sim, p, net) {
  if (sim.tickN % 10 !== p.id % 10 || p.bot) return;
  const sx = p.x - net.dx;
  for (const pl of dressFor(sim, net).places) {
    if (Math.hypot(sx - pl.x, p.z - pl.z) > pl.r) continue;
    const seen = (p.ledger.places ||= []);
    if (seen.includes(pl.id)) return;
    seen.push(pl.id);
    sim.toast(p, `Discovered ${pl.name}`, 'good');
    return;
  }
}

// ── hooks the sim calls through shared/sim/specials.js ───────────────

export function tick(sim) {
  if (!(sim.world.caves || []).length) return;
  watchFire(sim);
  if (sim.tickN % 20 === 0) {
    if (sim.caveNoise) sim.caveNoise = sim.caveNoise.filter((n) => n.until > sim.time);
    // a keeper back from the dead is a keeper again; on Raid Night "the Deeps stir" and they come back sooner
    const raid = !!sim.season?.raid;
    for (const r of sim.respawns) {
      if (!r.sp.keeper) continue;
      if (raid && !r.halved) { r.halved = true; r.at = sim.time + (r.at - sim.time) / 2; }
    }
    for (const sp of sim.caveKeepers || []) {
      if (sp.m && !sp.m.dead) continue;
      sp.m = null;
      for (const m of sim.monsters) if (m.spawn === sp && !m.dead) { m.keeper = sp.keeper; sp.m = m; break; }
    }
  }
}

export function tickPlayer(sim, p) {
  // a heir who lived through the blow keeps no wall line and no deep blaze
  const L = p.ledger;
  if (!p.dead && L && (L.cave || (L.deepBlaze && !L.blaze))) { delete L.cave; L.deepBlaze = 0; }
  if (p.dead || p.inst || !below(p)) { surface(p); return; }
  const net = netAt(sim, p.x);
  if (!net) { surface(p); return; }
  // a glowcap picked makes you glow for a minute
  const caps = p.bag?.res?.glowcap || 0;
  if (caps > (p.capsHad ?? caps)) p.glowUntil = sim.time + 60;
  p.capsHad = caps;
  lightOf(sim, p, net);
  breathe(sim, p, net);
  discover(sim, p, net);
  if (p.dashT > 0 && !p.dashNoise) { p.dashNoise = true; noise(sim, p.x, p.z, p.id); }
  else if (!(p.dashT > 0)) p.dashNoise = false;
  // the deepest the heir has gone, by the level of the ground under them
  const lvl = levelBelow(p.z, depthAt(net, p.x - net.dx, p.z));
  if (lvl > (p.ledger.deepest || 0)) p.ledger.deepest = lvl;
}

/** The depth of the chamber nearest a surface point (0 at the home mouth, 1 at the deep hall). */
function depthAt(net, x, z) {
  let best = 0, bd = Infinity;
  for (const c of net.chambers) { const d = Math.hypot(c.x - x, c.z - z) - c.r; if (d < bd) { bd = d; best = c.depth; } }
  return best;
}

export function onBlow(sim, src, byP, tgt, amt, o) {
  void amt; void o;
  if (!tgt || !below(tgt)) return;
  // every blow below is heard
  const loud = byP && byP.t === 'p' ? byP : tgt.t === 'p' ? tgt : null;
  noise(sim, tgt.x, tgt.z, loud ? loud.id : null);
  // struck from the light, a light-shy hob comes on anyway
  if (tgt.t === 'm' && byP && byP.t === 'p') tgt.provoked = sim.time + 6;
  if (tgt.t !== 'p' || tgt.hp > 0) return;
  // a heir falls below: the Names Wall reads its memorial, the Sump keeps the blaze
  const L = tgt.ledger;
  if (deathRulingAt(tgt.faction, tgt.x, tgt.z) !== 'slain') return;
  const net = netAt(sim, tgt.x);
  if (!net) return;
  L.cave = net.name;
  const hall = net.chambers.find((c) => c.kind === 'hall');
  if (hall && L.blaze && Math.hypot(tgt.x - net.dx - hall.x, tgt.z - hall.z) <= hall.r + 4) L.deepBlaze = 1;
}

/** @returns {Record<string, any>} */
export function view(sim, p) {
  if (p.inst || !below(p)) return {};
  const net = netAt(sim, p.x);
  return net ? { cv: net.id, dk: Math.round((p.caveSight || 0) * 10) / 10 } : {};
}

/** The 'area' command (cmd.k names what to do): a result, or null when it isn't this half's. @returns {any} */
export function command(sim, p, cmd) {
  switch (cmd.k) {
    case 'cave': return enter(sim, p, String(cmd.id || ''));
    case 'cave_exit': return leave(sim, p);
    case 'lamp': {
      if (!below(p)) return { ok: false, msg: 'You need no lantern up here' };
      p.lamp = cmd.on != null ? !!cmd.on : !p.lamp;
      return { ok: true, msg: p.lamp ? 'You light your lantern' : 'You put your lantern out' };
    }
    case 'names': case 'pack': {
      const f = featureAt(sim, p);
      if (!f || f.k !== cmd.k) return { ok: false, msg: cmd.k === 'names' ? 'Walk up to the wall to read it' : 'Nothing to search here' };
      return f.k === 'names' ? readWall(sim, p, f.net) : searchPack(sim, p, f.net, f.pack);
    }
  }
  return null;
}

/**
 * Bots below: keep the lantern as their side carries it, and leave the rest
 * to their usual brain (the seal and the rock hold them like anyone).
 * @returns {boolean}
 */
export function botBrain(sim, p, B) { void B; if (below(p) && p.lamp == null) p.lamp = p.faction === 'hunter'; return false; }

// @ts-check
// Delves in the sim: which ones are open where, the instances parties are
// fighting through, the walls they walk between, and the keeper's chest.
//
// A delve opens at one of the valley's delve sites for 10-20 minutes, then
// collapses (throwing anyone inside back out at its mouth) and another opens
// somewhere else. Each party that walks in gets its own instance: a layout
// built from a seed, placed in its own slot far east of the valley, where the
// interest radius keeps it apart from everyone else.
import { VALLEY } from '../constants.js';
import { DELVE_KINDS, DELVE_KIND_LIST, DELVE_LIFE, DELVE_SLOTS, DTILE, genLayout, walkable, slotOrigin, delveName } from '../delves.js';
import { levelAt } from '../zones.js';
import { regionAt } from '../regions.js';
import { hinterlandAt } from '../shape.js';
import { xpToNext, RELICS } from '../data/progression.js';
import { MONSTERS } from '../data/monsters.js';
import * as eco from './economy.js';
import * as quests from './quests.js';
import * as daily from './daily.js';
import * as talk from './talk.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
/** Delves open at once, by band of the valley. */
const TARGET = { haven: 4, frontier: 5, hinterland: 2, contested: 2 };
/** A site rests this long after a delve there collapses. */
const SITE_REST = 8 * 60;
/** Walk this close to a delve's mouth to enter. */
export const ENTER_R = 6;
/** An instance nobody is in collapses after this long. */
const EMPTY_CLOSE = 45;

export function bandOfSite(s) {
  if (hinterlandAt(s.x, s.z)) return 'hinterland';
  const a = Math.abs(s.z);
  return a >= VALLEY.havenEdge ? 'haven' : a >= VALLEY.frontierEdge ? 'frontier' : 'contested';
}

export function initDelves(sim) {
  /** @type {Map<number, any>} */ sim.delves = new Map();
  /** @type {Map<number, any>} */ sim.instances = new Map();
  sim.delveN = 1;
  sim.instN = 1;
  /** bumped on any open / close, so snapshots resend the list only then */
  sim.delveVer = 1;
  /** @type {Map<number, number>} site id → time it may open again */
  sim.siteRest = new Map();
  for (const s of sim.world.delveSites) s.band = bandOfSite(s);
  fill(sim, true);
}

/** Open delves until each band has its share. */
function fill(sim, quiet) {
  const t = sim.time;
  const count = { haven: 0, frontier: 0, hinterland: 0, contested: 0 };
  const busy = new Set();
  for (const d of sim.delves.values()) { count[d.band]++; busy.add(d.site); }
  for (const band of Object.keys(TARGET)) {
    while (count[band] < TARGET[band]) {
      const free = sim.world.delveSites.filter((s) => s.band === band && !busy.has(s.id) && (sim.siteRest.get(s.id) || 0) <= t);
      if (!free.length) break;
      const site = sim.rng.pick(free);
      open(sim, site, quiet);
      busy.add(site.id);
      count[band]++;
    }
  }
}

function open(sim, site, quiet) {
  const kinds = DELVE_KIND_LIST.filter((k) => DELVE_KINDS[k].bands.includes(site.band));
  const kind = sim.rng.pick(kinds);
  const lvl = Math.max(2, Math.min(25, Math.round(levelAt(site.z) + (site.band === 'hinterland' ? 2 : 1))));
  const t = sim.time;
  // the first delves of a season are already part-way through their lives
  const life = sim.rng.range(DELVE_LIFE[0], DELVE_LIFE[1]) * (quiet ? sim.rng.range(0.4, 1) : 1);
  const d = {
    id: sim.delveN++, site: site.id, x: site.x, z: site.z, band: site.band, kind, lvl,
    name: delveName(kind, sim.rng.int(0, 99)), seed: sim.rng.int(1, 2 ** 30), opened: t, closes: t + life,
    region: regionAt(site.x, site.z).name, insts: new Set(),
  };
  sim.delves.set(d.id, d);
  sim.delveVer++;
  if (!quiet) sim.feedLine(`The ${d.name} has opened in ${d.region} (level ${d.lvl})`, 'delve');
}

function collapse(sim, d) {
  const had = d.insts.size;
  for (const id of [...d.insts]) { const inst = sim.instances.get(id); if (inst) closeInstance(sim, inst, 'collapse'); }
  sim.delves.delete(d.id);
  sim.siteRest.set(d.site, sim.time + SITE_REST);
  sim.delveVer++;
  quests.onDelveGone(sim, d);
  if (had) sim.feedLine(`The ${d.name} has collapsed`, 'delve');
}

/** Once a second: collapse the expired, close the abandoned, open new ones. */
export function tick(sim) {
  if (sim.tickN % 20 !== 3) return;
  const t = sim.time;
  for (const d of [...sim.delves.values()]) if (t >= d.closes) collapse(sim, d);
  for (const inst of [...sim.instances.values()]) {
    let here = 0;
    for (const p of sim.players) if (p.inst === inst.id && !p.dead) here++;
    inst.here = here;
    inst.emptyFor = here ? 0 : (inst.emptyFor || 0) + 1;
    if (inst.emptyFor > EMPTY_CLOSE) closeInstance(sim, inst, 'empty');
    else if (here) talk.tickKnocks(sim, inst);
  }
  fill(sim, false);
}

/** The delve whose mouth a player stands at, if any. */
export function delveAt(sim, p) {
  if (p.inst) return null;
  for (const d of sim.delves.values()) if (Math.abs(d.z - p.z) < ENTER_R && dist(d, p) < ENTER_R) return d;
  return null;
}

/** Walk in. Your party shares one instance; a new party gets its own. */
export function enter(sim, p, id) {
  const d = sim.delves.get(id);
  if (!d) return { ok: false, msg: 'That delve has collapsed' };
  if (p.inst) return { ok: false, msg: 'You are already below' };
  if (dist(d, p) > ENTER_R + 1) return { ok: false, msg: 'Walk to its mouth to go in' };
  if (sim.time - p.lastHit < 3) return { ok: false, msg: 'Not while you are under attack' };
  const kin = new Set(sim.partyMembers(p).map((m) => m.houseId));
  let inst = null;
  for (const iid of d.insts) {
    const x = sim.instances.get(iid);
    if (x && [...x.party].some((h) => kin.has(h))) { inst = x; break; }
  }
  if (!inst) {
    const used = new Set([...sim.instances.values()].map((x) => x.slot));
    let slot = -1;
    for (let i = 0; i < DELVE_SLOTS; i++) if (!used.has(i)) { slot = i; break; }
    if (slot < 0) return { ok: false, msg: 'The way down is crowded. Try again shortly.' };
    inst = makeInstance(sim, d, slot);
  }
  inst.party.add(p.houseId);
  p.inst = inst.id;
  p.instFrom = { x: d.x + sim.rng.range(-1.5, 1.5), z: d.z + (p.faction === 'witch' ? -2.5 : 2.5) };
  p.target = null; p.manual = false; p.moveTo = null; p.approach = null; p.recallT = 0; p.travelTo = null; p.dashT = 0;
  p.x = inst.ox + inst.layout.start.x + sim.rng.range(-1, 1);
  p.z = inst.oz + inst.layout.start.z + sim.rng.range(-1, 1);
  sim.emit({ e: 'fx', k: 'arrive', id: p.id, x: p.x, z: p.z });
  sim.emit({ e: 'delve', to: p.id, name: d.name, kind: d.kind, lvl: d.lvl, left: Math.round(d.closes - sim.time), say: talk.delveLine(sim, d.kind) });
  p.ledger.delvesEntered = (p.ledger.delvesEntered || 0) + 1;
  p.invDirty = true;
  return { ok: true, msg: `You enter the ${d.name}` };
}

function makeInstance(sim, d, slot) {
  const seed = (d.seed ^ Math.imul(slot + 1, 0x9e3779b1)) >>> 0;
  const layout = genLayout(seed, d.kind);
  const o = slotOrigin(slot);
  const inst = {
    id: sim.instN++, delve: d.id, kind: d.kind, name: d.name, lvl: d.lvl, slot, seed, layout,
    ox: o.x, oz: o.z, ez: d.z, ex: d.x, closes: d.closes, party: new Set(), cleared: false, keeperId: null, emptyFor: 0, here: 0,
  };
  sim.instances.set(inst.id, inst);
  d.insts.add(inst.id);
  const K = DELVE_KINDS[d.kind];
  const pool = K.mobs.flatMap(([t, w]) => Array(w).fill(t));
  for (const sp of layout.spawns) {
    const x = inst.ox + sp.x, z = inst.oz + sp.z;
    if (sp.room === layout.keeper) {
      // tuning pass 2 (npm run delves): young keepers come at the delve's own
      // level with one guard; from level 10 they are a level up with two
      const young = d.lvl < (d.kind === 'crypt' ? 13 : 10); // the Barrow King drains: crypts stay gentle longer
      const k = spawn(sim, inst, K.keeper, x, z, d.lvl + (young ? (d.kind === 'crypt' ? -1 : 0) : 1), 0.5);
      k.keeper = true;
      inst.keeperId = k.id;
      for (let i = 0; i < (young ? 1 : 2); i++) spawn(sim, inst, K.guards, x, z, d.lvl, 3);
    } else {
      // rooms below level 8 hold one foe per spot, not up to two
      const n = d.lvl < 8 ? 1 : sim.rng.int(1, 2);
      for (let i = 0; i < n; i++) {
        let type = sim.rng.pick(pool);
        if (MONSTERS[type].hp > 150 && d.lvl < 10) type = K.guards; // no brutes for the young
        if (MONSTERS[type].ranged && MONSTERS[type].drain && d.lvl < 12) type = K.guards; // nor wights
        if (MONSTERS[type].drain && !MONSTERS[type].ranged && d.lvl < 9) type = K.guards; // nor ghouls, yet
        spawn(sim, inst, type, x, z, Math.max(1, d.lvl + sim.rng.int(-1, 0)), 1.6);
      }
    }
  }
  return inst;
}

function spawn(sim, inst, type, x, z, lvl, spread) {
  const m = sim.spawnMonster({ type, x, z, lvl, n: 1 }, lvl, { owners: inst.party, leash: 30, spread });
  m.inst = inst.id;
  m.home = { x: m.x, z: m.z };
  if (!walkableWorld(inst, m.x, m.z)) { m.x = x; m.z = z; m.home = { x, z }; }
  return m;
}

function walkableWorld(inst, x, z) { return walkable(inst.layout, x - inst.ox, z - inst.oz); }

/**
 * Keep an entity inside the instance's floor: test a small square around it,
 * and if it walked into rock, keep whichever axis is still on floor.
 */
export function clamp(sim, e, ox, oz) {
  const inst = sim.instances.get(e.inst);
  if (!inst) return;
  const r = Math.min(0.45, (e.r || 0.5) * 0.7);
  const ok = (x, z) => walkableWorld(inst, x - r, z - r) && walkableWorld(inst, x + r, z - r) && walkableWorld(inst, x - r, z + r) && walkableWorld(inst, x + r, z + r);
  if (ok(e.x, e.z)) return;
  if (ok(e.x, oz)) e.z = oz;
  else if (ok(ox, e.z)) e.x = ox;
  else { e.x = ox; e.z = oz; }
}

/** Is the straight line between two local points on floor all the way? */
function clearLine(L, ax, az, bx, bz) {
  const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / (DTILE * 0.4));
  for (let i = 1; i < n; i++) {
    const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    if (!walkable(L, x, z) || !walkable(L, x + 0.4, z) || !walkable(L, x - 0.4, z) || !walkable(L, x, z + 0.4) || !walkable(L, x, z - 0.4)) return false;
  }
  return true;
}

/**
 * Where an entity below ground should head to reach (tx, tz): straight there
 * if the way is clear, else the next corner of a breadth-first path over the
 * tiles. Cached for half a second per entity.
 */
export function steer(sim, e, tx, tz) {
  const inst = sim.instances.get(e.inst);
  if (!inst) return null;
  const L = inst.layout, ox = inst.ox, oz = inst.oz;
  const ax = e.x - ox, az = e.z - oz, bx = tx - ox, bz = tz - oz;
  if (clearLine(L, ax, az, bx, bz)) return { x: tx, z: tz };
  const c = e.steerC;
  if (c && c.t > sim.time && Math.abs(c.tx - tx) < 1.5 && Math.abs(c.tz - tz) < 1.5) return c.p;
  const N = L.N;
  const sx = Math.floor(ax / DTILE), sz = Math.floor(az / DTILE), gx = Math.floor(bx / DTILE), gz = Math.floor(bz / DTILE);
  if (gx < 0 || gz < 0 || gx >= N || gz >= N || !L.tiles[gz * N + gx]) return { x: tx, z: tz };
  // breadth-first from the goal, so each tile knows its next step toward it
  const from = new Int16Array(N * N).fill(-1);
  const q = new Int16Array(N * N);
  let h = 0, tl = 0;
  const g = gz * N + gx;
  from[g] = g; q[tl++] = g;
  const start = sz * N + sx;
  while (h < tl) {
    const k = q[h++];
    if (k === start) break;
    const x = k % N, z = (k / N) | 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
      const nk = nz * N + nx;
      if (from[nk] >= 0 || !L.tiles[nk]) continue;
      from[nk] = k; q[tl++] = nk;
    }
  }
  if (from[start] < 0) return { x: tx, z: tz };
  // walk the path and aim for the farthest tile still in plain sight
  let k = start, aim = from[start];
  for (let i = 0; i < 12 && k !== g; i++) {
    k = from[k];
    const kx = (k % N + 0.5) * DTILE, kz = (((k / N) | 0) + 0.5) * DTILE;
    if (clearLine(L, ax, az, kx, kz)) aim = k; else break;
  }
  const p = { x: ox + (aim % N + 0.5) * DTILE, z: oz + (((aim / N) | 0) + 0.5) * DTILE };
  e.steerC = { t: sim.time + 0.5, tx, tz, p };
  return p;
}

/** Leave by the portal you came in through (or the keeper's, once it falls). */
export function leave(sim, p) {
  const inst = sim.instances.get(p.inst);
  if (!inst) { p.inst = null; return { ok: false }; }
  const atStart = Math.hypot(p.x - (inst.ox + inst.layout.start.x), p.z - (inst.oz + inst.layout.start.z)) < 3.5;
  const atHall = inst.cleared && Math.hypot(p.x - (inst.ox + inst.layout.hall.x), p.z - (inst.oz + inst.layout.hall.z)) < 3.5;
  if (!atStart && !atHall) return { ok: false, msg: 'Find the portal to leave' };
  exit(sim, p, null);
  return { ok: true, msg: `You climb out of the ${inst.name}` };
}

/** Put a player back out at the delve's mouth (sim.arrive clears p.inst). */
export function exit(sim, p, msg) {
  const to = p.instFrom || { x: 0, z: 0 };
  sim.arrive(p, { x: to.x, z: to.z }, msg);
}

function closeInstance(sim, inst, why) {
  for (const p of sim.players) {
    if (p.inst !== inst.id || p.dead) continue;
    exit(sim, p, why === 'collapse' ? `The ${inst.name} collapses! You scramble out.` : null);
  }
  for (const m of [...sim.monsters]) if (m.inst === inst.id) sim.despawnMonster(m);
  for (const set of [sim.caches, sim.traps, sim.projs, sim.zones]) for (const e of [...set]) if (e.x > inst.ox - 10 && e.x < inst.ox + 100) { sim.ents.delete(e.id); set.delete(e); }
  sim.instances.delete(inst.id);
  const d = sim.delves.get(inst.delve);
  if (d) d.insts.delete(inst.id);
}

/** A monster below died: the keeper's death opens the chest and the way home. */
export function onMobDeath(sim, m) {
  const inst = sim.instances.get(m.inst);
  if (!inst || !m.keeper || inst.cleared) return;
  inst.cleared = true;
  for (const x of [...sim.monsters]) if (x.inst === inst.id && x.summoner === m.id) sim.despawnMonster(x);
  const crew = [...sim.players].filter((p) => p.inst === inst.id && !p.dead);
  for (const p of crew) reward(sim, p, inst);
  const hall = { x: inst.ox + inst.layout.hall.x, z: inst.oz + inst.layout.hall.z };
  sim.emit({ e: 'fx', k: 'chest', x: hall.x, z: hall.z });
  sim.emit({ e: 'fx', k: 'portal', x: hall.x, z: hall.z });
  if (crew.length) sim.feedLine(`${crew[0].name}${crew.length > 1 ? ' and company' : ''} cleared the ${inst.name}`, 'lair');
}

function reward(sim, p, inst) {
  const lvl = inst.lvl;
  const K = DELVE_KINDS[inst.kind];
  const gold = Math.round((40 + lvl * 11) * sim.rng.range(0.9, 1.2));
  p.bag.gold += gold;
  p.ledger.gold += gold;
  const res = {};
  for (const [k, [a, b]] of Object.entries(K.chest)) {
    const n = sim.rng.int(a, b) + Math.floor(lvl / 8);
    if (n > 0) { res[k] = n; p.bag.res[k] = (p.bag.res[k] || 0) + n; }
  }
  const it = eco.rewardGear(sim, p, lvl, sim.rng.chance(0.35) ? 2 : 1);
  eco.keeperTrophy(sim, p, K.keeper, lvl, 0.12);
  sim.grantXp(p, xpToNext(Math.min(p.level, 24)) * 0.5);
  p.ledger.delves = (p.ledger.delves || 0) + 1;
  p.house.renown += 2;
  p.invDirty = true;
  quests.onDelve(sim, p, inst);
  // now and then the keeper hoarded a relic page: the House learns it for good,
  // years before its heirs would come to it on their own
  const relics = (p.house.relics ||= []);
  const pages = RELICS.filter((r) => !relics.includes(r.key) && r.lvl > p.level);
  const page = pages.length && sim.rng.chance(0.25) ? sim.rng.pick(pages) : null;
  if (page) { relics.push(page.key); sim.feedLine(`House ${p.house.name} found the page for ${page.name}`, 'lair'); }
  daily.onDelve(sim, p, inst);
  sim.emit({ e: 'chest', to: p.id, lair: inst.name, gold, res, item: it, delve: true, relic: page ? page.key : undefined });
}

/** Open delves for the snapshot: [id, x, z, kind, lvl, closesAt, name]. */
export function list(sim) {
  return [...sim.delves.values()].map((d) => [d.id, d.x, d.z, DELVE_KIND_LIST.indexOf(d.kind), d.lvl, Math.round(d.closes), d.name]);
}

/** The instance a player is in, for their snapshot. */
export function mine(sim, p) {
  const inst = p.inst ? sim.instances.get(p.inst) : null;
  if (!inst) return null;
  const k = sim.ents.get(inst.keeperId);
  return { id: inst.id, kind: inst.kind, seed: inst.seed, ox: inst.ox, oz: inst.oz, lvl: inst.lvl, name: inst.name, closes: Math.round(inst.closes), cleared: inst.cleared, keeper: k && !k.dead ? Math.round((k.hp / k.maxHp) * 100) : 0 };
}

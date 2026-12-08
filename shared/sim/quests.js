// @ts-check
// Miniquests ("errands"): small, level-fitted tasks an heir can carry three
// at a time. Hunt a kind of monster, gather a resource, find a named place,
// clear a lair, or (later on) take enemy heads. They pay XP, gold and now and
// then gear, and every one goes on the ledger.
import { MONSTERS } from '../data/monsters.js';
import { RESOURCES } from '../data/items.js';
import { LAIR_KINDS } from '../data/lairs.js';
import { xpToNext } from '../data/progression.js';
import { levelAt, wardAt, relZone } from '../zones.js';
import * as eco from './economy.js';

export const MAX_ACTIVE = 3;
const OFFERS = 3;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Monster types a heir of level L would meet out there, with quest copy. */
const HUNTS = [
  { t: 'gorblet', lo: 1, hi: 6, verb: 'Cull', noun: 'gorblets', n: [6, 10] },
  { t: 'gorb', lo: 4, hi: 16, verb: 'Thin out', noun: 'gorbs', n: [5, 9] },
  { t: 'ashwolf', lo: 4, hi: 14, verb: 'Hunt', noun: 'ashwolves', n: [5, 8] },
  { t: 'gorb_shaman', lo: 8, hi: 20, verb: 'Silence', noun: 'gorb shamans', n: [3, 6] },
  { t: 'gorb_brute', lo: 11, hi: 25, verb: 'Fell', noun: 'gorb brutes', n: [2, 4] },
  { t: 'barrow_wight', lo: 15, hi: 25, verb: 'Lay to rest', noun: 'barrow wights', n: [3, 5] },
];
const GATHERS = [
  { k: 'timber', lo: 1, hi: 25, n: [6, 10], why: 'for the palisade' },
  { k: 'herb', lo: 1, hi: 25, n: [6, 10], why: 'for the healers' },
  { k: 'stone', lo: 1, hi: 25, n: [5, 9], why: 'for the well' },
  { k: 'ore', lo: 5, hi: 25, n: [5, 9], why: 'for the smith' },
  { k: 'moonshard', lo: 13, hi: 25, n: [2, 4], why: 'for the ward-stones' },
];

export function blank() {
  return { active: [], offers: [], done: 0, nextId: 1, refreshAt: 0 };
}

const reward = (sim, p, k, mult = 1) => ({
  xp: Math.round(xpToNext(Math.min(p.level, 24)) * { hunt: 0.22, gather: 0.18, explore: 0.25, lair: 0.35, bounty: 0.5 }[k] * mult),
  gold: Math.round((14 + p.level * 5) * { hunt: 1, gather: 0.8, explore: 0.9, lair: 1.4, bounty: 2 }[k] * mult),
  gear: k === 'lair' || k === 'bounty' || sim.rng.chance(0.2),
});

/** Is a spot one this heir may sensibly be sent to? */
function reachable(p, x, z, lvlSlack) {
  const w = wardAt(x, z);
  if (w && w !== p.faction) return false;
  if (relZone(p.faction, z) >= 3) return false;
  return levelAt(z) <= p.level + lvlSlack;
}

/** Make one quest offer suited to the heir, avoiding duplicates. */
function makeOffer(sim, p, taken) {
  const rng = sim.rng;
  const L = p.level;
  const kinds = ['hunt', 'hunt', 'gather', 'explore', 'explore', 'lair', 'lair'];
  if (L >= 14) kinds.push('bounty');
  for (let tries = 0; tries < 12; tries++) {
    const k = rng.pick(kinds);
    let q = null;
    if (k === 'hunt') {
      const opts = HUNTS.filter((h) => L >= h.lo - 1 && L <= h.hi && !taken.has('hunt:' + h.t));
      if (!opts.length) continue;
      const h = rng.pick(opts);
      const n = rng.int(h.n[0], h.n[1]);
      const sp = sim.world.spawns.filter((s) => s.type === h.t && reachable(p, s.x, s.z, 2)).sort((a, b) => dist(a, p) - dist(b, p))[0];
      q = { k, key: 'hunt:' + h.t, type: h.t, need: n, title: `${h.verb} the ${h.noun}`, desc: `Slay ${n} ${MONSTERS[h.t].name.toLowerCase()}${n === 1 ? '' : 's'} near your level.`, x: sp?.x, z: sp?.z };
    } else if (k === 'gather') {
      const opts = GATHERS.filter((g) => L >= g.lo && !taken.has('gather:' + g.k));
      if (!opts.length) continue;
      const g = rng.pick(opts);
      const n = rng.int(g.n[0], g.n[1]);
      const nd = sim.world.nodes.filter((x) => x.k === g.k && reachable(p, x.x, x.z, 2)).sort((a, b) => dist(a, p) - dist(b, p))[0];
      q = { k, key: 'gather:' + g.k, res: g.k, need: n, title: `${RESOURCES[g.k].name} ${g.why}`, desc: `Gather ${n} ${RESOURCES[g.k].name.toLowerCase()}.`, x: nd?.x, z: nd?.z };
    } else if (k === 'explore') {
      const seen = new Set(p.ledger.seen || []);
      const opts = sim.world.landmarks.filter((l) => !seen.has(l.id) && !taken.has('explore:' + l.id) && reachable(p, l.x, l.z, 3) && dist(l, p) < 260);
      if (!opts.length) continue;
      opts.sort((a, b) => dist(a, p) - dist(b, p));
      const l = opts[Math.min(opts.length - 1, rng.int(0, 3))];
      q = { k, key: 'explore:' + l.id, lm: l.id, need: 1, title: `Find ${l.name}`, desc: `Walk to ${l.name} and see it with your own eyes.`, x: l.x, z: l.z };
    } else if (k === 'lair') {
      const opts = sim.lairs.filter((x) => reachable(p, x.x, x.z, 4) && x.lvl <= L + 4 && x.lvl >= L - 5 && !taken.has('lair:' + x.id));
      if (!opts.length) continue;
      const x = rng.pick(opts);
      q = { k, key: 'lair:' + x.id, lair: x.id, need: 1, title: `Clear ${x.name}`, desc: `Rouse ${x.name} (level ${x.lvl}) and put down its ${MONSTERS[LAIR_KINDS[x.kind].keeper].name.toLowerCase()}.`, x: x.x, z: x.z };
    } else if (k === 'bounty') {
      if (taken.has('bounty')) continue;
      const n = rng.int(1, 3);
      q = { k, key: 'bounty', need: n, title: 'A bounty on their heads', desc: `Defeat ${n} enemy heir${n === 1 ? '' : 's'} your level or above, anywhere.` };
    }
    if (!q) continue;
    taken.add(q.key);
    return { id: p.quests.nextId++, have: 0, lvl: L, rw: reward(sim, p, k), ...q };
  }
  return null;
}

/** Fill the offer board up to three. */
export function refreshOffers(sim, p, force = false) {
  if (p.bot) return;
  const Q = (p.quests ||= blank());
  if (!force && Q.offers.length >= OFFERS && sim.time < Q.refreshAt) return;
  if (force || sim.time >= Q.refreshAt) Q.offers = [];
  const taken = new Set([...Q.active, ...Q.offers].map((q) => q.key));
  while (Q.offers.length < OFFERS) {
    const o = makeOffer(sim, p, taken);
    if (!o) break;
    Q.offers.push(o);
  }
  Q.refreshAt = sim.time + 150;
  p.invDirty = true;
}

/**
 * The very first heir of a new House walks out with one errand already in
 * hand: a few gorblets just past the hearth. It gives the first minutes a goal
 * and a marker to walk toward, and teaches errands by doing one.
 */
export function starter(sim, p) {
  const Q = (p.quests ||= blank());
  const h = p.house;
  if (p.bot || Q.done > 0 || Q.active.length || p.level > 2 || (h.heirs?.length || 0) > 0 || h.gen > 1) return;
  const sp = sim.world.spawns.filter((s) => s.type === 'gorblet' && reachable(p, s.x, s.z, 1)).sort((a, b) => dist(a, p) - dist(b, p))[0];
  Q.active.push({
    id: Q.nextId++, have: 0, lvl: p.level, rw: { ...reward(sim, p, 'hunt', 1.5), gear: true },
    k: 'hunt', key: 'hunt:gorblet', type: 'gorblet', need: 3, first: true,
    title: 'First blood', desc: 'Slay 3 gorblets just outside the haven. Walk toward one: your heir fights on their own once it is in sight.',
    x: sp?.x, z: sp?.z,
  });
  Q.offers = Q.offers.filter((q) => q.key !== 'hunt:gorblet');
  p.invDirty = true;
}

/** On level-up, offers that no longer fit the heir are replaced. */
export function onLevel(sim, p) {
  const Q = p.quests;
  if (!Q || p.bot) return;
  const before = Q.offers.length;
  Q.offers = Q.offers.filter((q) => q.lvl >= p.level - 2);
  if (Q.offers.length === before) return;
  const taken = new Set([...Q.active, ...Q.offers].map((q) => q.key));
  while (Q.offers.length < OFFERS) {
    const o = makeOffer(sim, p, taken);
    if (!o) break;
    Q.offers.push(o);
  }
  p.invDirty = true;
}

/** Boards stand at home and in camp: new offers are only posted there. */
export const atBoard = (p) => p.rel === 0 || !!p.atCamp;

export function take(sim, p, id) {
  const Q = (p.quests ||= blank());
  const i = Q.offers.findIndex((q) => q.id === id);
  if (i < 0) return { ok: false, msg: 'That errand is gone' };
  if (Q.active.length >= MAX_ACTIVE) return { ok: false, msg: `You can carry ${MAX_ACTIVE} errands at once` };
  const q = Q.offers[i];
  // a place found while the offer sat on the board is no errand at all
  if (q.k === 'explore' && (p.ledger.seen || []).includes(q.lm)) {
    Q.offers.splice(i, 1);
    p.invDirty = true;
    return { ok: false, msg: 'You have already found that place' };
  }
  Q.offers.splice(i, 1);
  Q.active.push(q);
  // the board only posts a fresh offer where a board stands, so taking and
  // dropping out in the field cannot reroll errands
  if (atBoard(p)) {
    const o = makeOffer(sim, p, new Set([...Q.active, ...Q.offers].map((x) => x.key)));
    if (o) Q.offers.push(o);
  }
  p.invDirty = true;
  checkDone(sim, p);
  return { ok: true, msg: `Errand taken: ${q.title}` };
}

/** A place was found: offers to go and find it are struck off the board. */
export function onFound(sim, p, lm) {
  const Q = p.quests;
  if (!Q) return;
  const before = Q.offers.length;
  Q.offers = Q.offers.filter((q) => !(q.k === 'explore' && q.lm === lm.id));
  if (Q.offers.length !== before) p.invDirty = true;
}

export function drop(sim, p, id) {
  const Q = (p.quests ||= blank());
  const i = Q.active.findIndex((q) => q.id === id);
  if (i < 0) return { ok: false };
  Q.active.splice(i, 1);
  p.invDirty = true;
  return { ok: true, msg: 'Errand abandoned' };
}

function bump(sim, p, pred, n = 1) {
  const Q = p.quests;
  if (!Q || !Q.active.length) return;
  let hit = false;
  for (const q of Q.active) if (q.have < q.need && pred(q)) { q.have = Math.min(q.need, q.have + n); hit = true; }
  if (hit) { p.invDirty = true; checkDone(sim, p); }
}

function checkDone(sim, p) {
  const Q = p.quests;
  for (const q of [...Q.active]) {
    if (q.have < q.need) continue;
    Q.active.splice(Q.active.indexOf(q), 1);
    Q.done++;
    p.ledger.quests = (p.ledger.quests || 0) + 1;
    p.bag.gold += q.rw.gold;
    p.ledger.gold += q.rw.gold;
    let item = null;
    if (q.rw.gear) item = eco.rewardGear(sim, p, p.level, q.k === 'bounty' ? 2 : 1);
    sim.grantXp(p, q.rw.xp);
    p.house.renown += 0.5;
    sim.emit({ e: 'quest', to: p.id, title: q.title, gold: q.rw.gold, xp: q.rw.xp, item: !!item });
    p.invDirty = true;
  }
}

export function onKill(sim, p, m) {
  if (m.level < p.level - 6) return;
  bump(sim, p, (q) => q.k === 'hunt' && (q.type === m.type || (m.summoned && q.type === m.type)));
}
export function onGather(sim, p, k, amt) { bump(sim, p, (q) => q.k === 'gather' && q.res === k, amt); }
export function onVisit(sim, p, lm) { bump(sim, p, (q) => q.k === 'explore' && q.lm === lm.id); }
export function onLair(sim, p, L) { bump(sim, p, (q) => q.k === 'lair' && q.lair === L.id); }
export function onPk(sim, p, victim) { if (victim.level >= p.level - 1) bump(sim, p, (q) => q.k === 'bounty'); }

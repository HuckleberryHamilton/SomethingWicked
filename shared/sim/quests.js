// @ts-check
// Miniquests ("errands"): small, level-fitted tasks an heir can carry three
// at a time. Hunt a kind of monster, gather a resource, find a named place,
// clear a lair, or (later on) take enemy heads. They pay XP, gold and now and
// then gear, and every one goes on the ledger.
import { MONSTERS } from '../data/monsters.js';
import { RESOURCES } from '../data/items.js';
import { LAIR_KINDS } from '../data/lairs.js';
import { xpToNext } from '../data/progression.js';
import { levelAtXZ, wardAt, relZone } from '../zones.js';
import { PASSES } from '../shape.js';
import { DELVE_KINDS } from '../delves.js';
import { regionAt, REGION_BY_ID } from '../regions.js';
import { ITEMS, lootable } from '../data/items.js';
import * as eco from './economy.js';
import { omenIs, OMEN_K } from './omens.js';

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
  { t: 'bristleback', lo: 3, hi: 10, verb: 'Drive off', noun: 'bristlebacks', n: [3, 5] },
  { t: 'carrion_crow', lo: 8, hi: 18, verb: 'Scatter', noun: 'carrion crows', n: [6, 10] },
  { t: 'cairn_troll', lo: 12, hi: 22, verb: 'Topple', noun: 'cairn trolls', n: [2, 3] },
  { t: 'ghoul', lo: 15, hi: 25, verb: 'Put down', noun: 'barrow ghouls', n: [3, 5] },
  { t: 'greenteeth', lo: 7, hi: 16, verb: 'Drag out', noun: 'greenteeth', n: [3, 5] },
  { t: 'black_shuck', lo: 9, hi: 18, verb: 'Run down', noun: 'black shucks', n: [2, 3] },
  { t: 'spriggan', lo: 5, hi: 14, verb: 'Chase off', noun: 'spriggans', n: [5, 8] },
  // rev10: the passes
  { t: 'frost_wolf', lo: 11, hi: 18, verb: 'Hunt down', noun: 'frost wolves', n: [4, 6] },
  { t: 'frostling', lo: 10, hi: 17, verb: 'Melt', noun: 'frostlings', n: [4, 7] },
];
const GATHERS = [
  { k: 'timber', lo: 1, hi: 25, n: [6, 10], why: 'for the palisade' },
  { k: 'herb', lo: 1, hi: 25, n: [6, 10], why: 'for the healers' },
  { k: 'stone', lo: 1, hi: 25, n: [5, 9], why: 'for the well' },
  { k: 'ore', lo: 5, hi: 25, n: [5, 9], why: 'for the smith' },
  { k: 'moonshard', lo: 13, hi: 25, n: [2, 4], why: 'for the ward-stones' },
  { k: 'frostwort', lo: 11, hi: 25, n: [4, 7], why: 'for the winter salves' },
];

/** What a region calls its resources, by biome: "reeds from the Mirefen". */
const WARES = {
  marsh: { herb: 'reeds', timber: 'alder', stone: 'bog-stone' },
  forest: { herb: 'nettle', timber: 'hazel' },
  pinewood: { timber: 'pine', herb: 'resin-moss' },
  meadow: { herb: 'wildflowers', timber: 'willow' },
  farmland: { herb: 'barley', timber: 'apple wood' },
  tors: { stone: 'tor-stone', ore: 'red iron' },
  crags: { ore: 'crag iron', stone: 'granite' },
  heath: { herb: 'heather', stone: 'flint' },
  ashen: { ore: 'cinder ore', moonshard: 'ember-glass' },
  ridge: { stone: 'black stone', moonshard: 'gallows-glass' },
  hollows: { herb: 'hagmoss', moonshard: 'hollow-glass' },
  reach: { timber: 'reach oak', ore: 'reach iron' },
  alpine: { herb: 'saxifrage', timber: 'krummholz', stone: 'scree', ore: 'fell iron' },
};

/**
 * rev10: deeds on your own pass. 'fires' is an errand of its own; the rest are
 * the Lost Shepherd's steps (shared/sim/pass.js calls onDeed when one is done).
 * place: which spot of world.passKit[pass].places the marker points at.
 */
const DEEDS = {
  fires: { lo: 8, need: 3, title: 'Keep the fires', desc: (P) => `Light 3 of the fire stops on ${P.name}.`, place: null },
  gate: { lo: 9, need: 1, title: 'The open gate', desc: (P) => `The fold gate stands open on the Shieling of ${P.name}. Shut it and look for tracks.`, place: 'gate' },
  ned: { lo: 9, need: 1, title: 'A frozen shepherd', desc: (P) => `Tracks lead up into the Weeping Scree of ${P.name}. Find who made them.`, place: 'ned' },
  crook: { lo: 9, need: 1, title: "Old Greymuzzle's den", desc: (P) => `Ned's crook was dragged off to the Eyrie of ${P.name}. Put down Old Greymuzzle and take it back.`, place: 'den' },
  stone: { lo: 9, need: 1, title: 'A stone for Ned', desc: (P) => `Carry a stone to the summit cairn of ${P.name} for Ned Harrow.`, place: 'cairn' },
};
/** A heir's own pass. */
const ownPass = (p) => PASSES.find((P) => P.faction === p.faction);

/**
 * Errand chains: three linked errands, one after another, ending in a named
 * piece of gear with its own story. Each step is a kind the board can make.
 * @type {{id:string, name:string, lo:number, hi:number, steps:string[], prize:{slot:string, noun:string, item?:string}, line:string}[]}
 */
export const CHAINS = [
  { id: 'lantern', name: 'The Drowned Lantern', lo: 3, hi: 14, steps: ['region', 'delve', 'hunt'], prize: { slot: 'trinket', noun: 'Lantern' }, line: 'A lantern-keeper went into the wet country and did not come back.' },
  { id: 'oath', name: 'The Broken Oath', lo: 5, hi: 25, steps: ['explore', 'lair', 'delve'], prize: { slot: 'weapon', noun: 'Oathblade' }, line: 'Someone swore on the old stones, and broke it.' },
  { id: 'hearthstone', name: 'Stones for the Hearth', lo: 1, hi: 12, steps: ['gather', 'region', 'explore'], prize: { slot: 'armor', noun: 'Hearthmantle' }, line: 'The elders want the hearth rebuilt with stone from every corner.' },
  { id: 'hunt', name: 'The Long Hunt', lo: 8, hi: 25, steps: ['hunt', 'delve', 'lair'], prize: { slot: 'weapon', noun: 'Huntsbane' }, line: 'Something old is walking the valley. Track it to its den.' },
  // rev10: four steps on your own pass, ending in one fixed piece
  { id: 'shepherd', name: 'The Lost Shepherd', lo: 9, hi: 16, steps: ['deed:gate', 'deed:ned', 'deed:crook', 'deed:stone'], prize: { slot: 'hat', noun: 'Shepherd Hood', item: 'shepherd_hood' }, line: 'Ned Harrow took his flock up the pass at the first snow and never came down.' },
];

export function blank() {
  return { active: [], offers: [], done: 0, nextId: 1, refreshAt: 0 };
}

const reward = (sim, p, k, mult = 1) => ({
  xp: Math.round(xpToNext(Math.min(p.level, 24)) * { hunt: 0.22, gather: 0.18, explore: 0.25, lair: 0.35, bounty: 0.5, delve: 0.4, region: 0.22, deed: 0.3 }[k] * mult),
  gold: Math.round((14 + p.level * 5) * { hunt: 1, gather: 0.8, explore: 0.9, lair: 1.4, bounty: 2, delve: 1.6, region: 1, deed: 1.2 }[k] * mult),
  gear: k === 'lair' || k === 'bounty' || k === 'delve' || sim.rng.chance(0.2),
});

/** Is a spot one this heir may sensibly be sent to? */
function reachable(p, x, z, lvlSlack) {
  const w = wardAt(x, z);
  if (w && w !== p.faction) return false;
  if (relZone(p.faction, z) >= 3) return false;
  return levelAtXZ(x, z) <= p.level + lvlSlack;
}

/** Make one quest offer suited to the heir, avoiding duplicates. */
/** @returns {any} */
function makeOffer(sim, p, taken, want = null) {
  const rng = sim.rng;
  const L = p.level;
  const kinds = ['hunt', 'hunt', 'gather', 'explore', 'explore', 'lair', 'lair', 'delve', 'region', 'region'];
  if (L >= 14) kinds.push('bounty');
  if (L >= DEEDS.fires.lo && sim.world.passKit) kinds.push('deed:fires');
  for (let tries = 0; tries < 12; tries++) {
    const k = want || rng.pick(kinds);
    let q = null;
    if (k === 'hunt') {
      const opts = HUNTS.filter((h) => L >= h.lo - 1 && L <= h.hi && !taken.has('hunt:' + h.t));
      if (!opts.length) continue;
      const h = rng.pick(opts);
      const n = rng.int(h.n[0], h.n[1]);
      const sp = sim.world.spawns.filter((s) => s.type === h.t && reachable(p, s.x, s.z, 2)).sort((a, b) => dist(a, p) - dist(b, p))[0];
      // some creatures keep to one side's country: don't send an heir after one they can't reach
      if (!sp) continue;
      q = { k, key: 'hunt:' + h.t, type: h.t, need: n, title: `${h.verb} the ${h.noun}`, desc: `Slay ${n} ${n === 1 ? MONSTERS[h.t].name.toLowerCase() : h.noun} near your level.`, x: sp.x, z: sp.z };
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
    } else if (k === 'delve') {
      // delves come and go: the errand is for a kind, pointed at one open now
      const opts = [...(sim.delves?.values() || [])].filter((d) => reachable(p, d.x, d.z, 3) && d.lvl <= L + 3 && d.lvl >= L - 5 && !taken.has('delve:' + d.kind) && d.closes - sim.time > 240);
      if (!opts.length) continue;
      opts.sort((a, b) => dist(a, p) - dist(b, p));
      const d = opts[Math.min(opts.length - 1, rng.int(0, 1))];
      const K = DELVE_KINDS[d.kind];
      const noun = K.name.toLowerCase();
      q = { k, key: 'delve:' + d.kind, dkind: d.kind, need: 1, title: `Clear ${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}`, desc: `Go down into any ${noun} near your level and put down its keeper. The ${d.name} is open in ${d.region} (level ${d.lvl}).`, x: d.x, z: d.z };
    } else if (k === 'region') {
      // bring something back from a named place: harder country pays more
      const opts = GATHERS.filter((g) => L >= g.lo);
      const g = rng.pick(opts);
      const nodes = sim.world.nodes.filter((x) => x.k === g.k && reachable(p, x.x, x.z, 1));
      if (!nodes.length) continue;
      const nd = rng.pick(nodes.sort((a, b) => dist(a, p) - dist(b, p)).slice(0, 40));
      const R = regionAt(nd.x, nd.z);
      if (taken.has('region:' + R.id)) continue;
      const ware = WARES[R.biome]?.[g.k] || RESOURCES[g.k].name.toLowerCase();
      const n = Math.max(2, Math.round(rng.int(g.n[0], g.n[1]) * 0.7));
      const band = Math.max(0, relZone(p.faction, nd.z));
      q = { k, key: 'region:' + R.id, res: g.k, region: R.id, need: n, band, title: `Bring ${ware} from ${R.name}`, desc: `Gather ${n} ${RESOURCES[g.k].name.toLowerCase()} in ${R.name}${ware !== RESOURCES[g.k].name.toLowerCase() ? ` (${ware}, they call it there)` : ''}. Only what is gathered there counts.`, x: nd.x, z: nd.z };
    } else if (k === 'bounty') {
      if (taken.has('bounty')) continue;
      const n = rng.int(1, 3);
      q = { k, key: 'bounty', need: n, title: 'A bounty on their heads', desc: `Defeat ${n} enemy heir${n === 1 ? '' : 's'} your level or above, anywhere.` };
    } else if (k.startsWith('deed:')) {
      const id = k.slice(5), D = DEEDS[id], P = ownPass(p), kit = P && sim.world.passKit?.[P.id];
      if (!D || !kit || taken.has(k)) { if (want) return null; continue; }
      const at = D.place ? kit.places[D.place] : kit.fires[0];
      q = { k: 'deed', key: k, deed: id, need: D.need, title: D.title, desc: D.desc(P), x: at?.x, z: at?.z };
    }
    if (!q) continue;
    taken.add(q.key);
    return { id: p.quests.nextId++, have: 0, lvl: L, rw: reward(sim, p, q.k, k === 'region' ? 1 + 0.15 * (q.band || 0) : 1), ...q };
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
  // now and then the first step of a chain goes up, if none is under way
  if (!Q.offers.length && !hasChain(Q) && sim.rng.chance(0.35)) {
    const o = chainStart(sim, p, taken);
    if (o) Q.offers.push(o);
  }
  while (Q.offers.length < OFFERS) {
    const o = makeOffer(sim, p, taken);
    if (!o) break;
    Q.offers.push(o);
  }
  Q.refreshAt = sim.time + 150;
  p.invDirty = true;
}

const hasChain = (Q) => [...Q.active, ...Q.offers].some((q) => q.chain);

/** The first errand of a chain that fits the heir, or null. */
function chainStart(sim, p, taken) {
  const fits = CHAINS.filter((c) => p.level >= c.lo && p.level <= c.hi && !(p.quests.chains || []).includes(c.id));
  if (!fits.length) return null;
  return chainStep(sim, p, sim.rng.pick(fits), 0, taken);
}

/** Step `i` of a chain, made like any errand and labelled as part of it. */
function chainStep(sim, p, c, i, taken) {
  const o = makeOffer(sim, p, taken, c.steps[i]) || (c.steps[i].startsWith('deed:') ? null : makeOffer(sim, p, taken));
  if (!o) return null;
  o.chain = { id: c.id, name: c.name, step: i, of: c.steps.length };
  o.title = `${c.name} (${i + 1}/${c.steps.length}): ${o.title}`;
  if (i === 0) o.desc = `${c.line} ${o.desc}`;
  o.rw.xp = Math.round(o.rw.xp * (1 + 0.15 * i));
  return o;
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
    // rev16 omen, Crows' Gossip: errands pay more on the day
    const crow = omenIs(sim, 'crows') ? OMEN_K.crows : 1;
    const gold = Math.round(q.rw.gold * crow), xp = Math.round(q.rw.xp * crow);
    p.bag.gold += gold;
    p.ledger.gold += gold;
    let item = null;
    if (q.rw.gear) item = eco.rewardGear(sim, p, p.level, q.k === 'bounty' ? 2 : 1);
    sim.grantXp(p, xp);
    p.house.renown += 0.5;
    sim.emit({ e: 'quest', to: p.id, title: q.title, gold, xp, item: !!item });
    if (q.chain) chainNext(sim, p, q);
    p.invDirty = true;
  }
}

/** A chain step is done: the next one goes straight into hand, or the prize does. */
function chainNext(sim, p, q) {
  const c = CHAINS.find((x) => x.id === q.chain.id);
  if (!c) return;
  const Q = p.quests;
  const i = q.chain.step + 1;
  if (i < c.steps.length) {
    const nx = chainStep(sim, p, c, i, new Set([...Q.active, ...Q.offers].map((x) => x.key)));
    if (nx) { Q.active.push(nx); return; }
  }
  // the end of the chain: a named piece with a story of its own
  (Q.chains ||= []).push(c.id);
  const it = chainPrize(sim, p, c);
  p.house.renown += 3;
  sim.feedLine(`${p.name} finished ${c.name} and earned ${it.hn}`, 'quest');
  sim.emit({ e: 'quest', to: p.id, title: `${c.name}: complete`, gold: 0, xp: 0, item: true, prize: it.hn });
}

function chainPrize(sim, p, c) {
  if (c.prize.item && ITEMS[c.prize.item]) return givePrize(sim, p, c, eco.makeItem(sim, c.prize.item, p.level, 2));
  const want = Object.entries(ITEMS).filter(([, d]) => lootable(d) && d.slot === c.prize.slot && (!d.fac || d.fac === p.faction));
  const tier = p.level <= 8 ? 1 : p.level <= 16 ? 2 : 3;
  const pool = want.filter(([, d]) => d.tier === tier);
  const [k] = sim.rng.pick(pool.length ? pool : want);
  return givePrize(sim, p, c, eco.makeItem(sim, k, p.level, 2));
}

function givePrize(sim, p, c, it) {
  it.hn = `${p.house.name}’s ${c.prize.noun}`;
  it.lore = `Earned by ${p.name} at the end of ${c.name}.`;
  // a prize is never salvaged for a full bag: it waits in the stash instead
  if (p.bag.items.length >= eco.bagCap(p)) { p.house.stash.items.push(it); sim.toast(p, `${it.hn} waits for you in the stash`, 'good'); }
  else eco.giveItem(sim, p, it);
  return it;
}

export function onKill(sim, p, m) {
  if (m.level < p.level - 6) return;
  bump(sim, p, (q) => q.k === 'hunt' && (q.type === m.type || (m.summoned && q.type === m.type)));
}
export function onGather(sim, p, k, amt, node = null) {
  const rid = node ? regionAt(node.x, node.z).id : null;
  bump(sim, p, (q) => (q.k === 'gather' && q.res === k) || (q.k === 'region' && q.res === k && q.region === rid), amt);
}
/** A delve's keeper fell with this heir below. */
export function onDelve(sim, p, inst) { if (inst.lvl >= p.level - 5) bump(sim, p, (q) => q.k === 'delve' && q.dkind === inst.kind); }

/** A delve closed: errands pointing at it point at another of its kind, if one is open. */
export function onDelveGone(sim, d) {
  for (const p of sim.players) {
    const Q = p.quests;
    if (!Q || p.bot) continue;
    for (const q of [...Q.active, ...Q.offers]) {
      if (q.k !== 'delve' || q.x !== d.x || q.z !== d.z) continue;
      const nx = [...sim.delves.values()].filter((x) => x.kind === q.dkind && x !== d).sort((a, b) => dist(a, p) - dist(b, p))[0];
      if (nx) { q.x = nx.x; q.z = nx.z; } else { q.x = undefined; q.z = undefined; }
      p.invDirty = true;
    }
  }
}
void REGION_BY_ID;
export function onVisit(sim, p, lm) { bump(sim, p, (q) => q.k === 'explore' && q.lm === lm.id); }
export function onLair(sim, p, L) { bump(sim, p, (q) => q.k === 'lair' && q.lair === L.id); }
/** rev10: a deed done on the pass ('fires', 'gate', 'ned', 'crook', 'stone'). */
export function onDeed(sim, p, deed) { bump(sim, p, (q) => q.k === 'deed' && q.deed === deed); }
export function onPk(sim, p, victim) { if (victim.level >= p.level - 1) bump(sim, p, (q) => q.k === 'bounty'); }

// @ts-check
// Daily events: a fresh set of small contests every day, with a ranking.
//
// Each day (the server's own midnight, the same clock as the House Well) the
// valley draws four events from the day number and the valley seed: one hunt,
// one gathering, one below ground, and one more (lairs or enemy heirs). Every
// heir who scores is ranked by the first name of their House's line and their
// portrait, never an account. The rows live on the sim and are saved with the
// shard's meta, so a restart or an update keeps the day's board. The day runs
// on its own plain clock, apart from the season, so a change to how long a
// season lasts never moves it.
//
// When a day closes, its final boards are written down for good (the top ten
// of each event and every player's own place, in the shard's meta under
// `dailyday:<day>`), so prizes can be paid out for past days if they come
// later. Each House also keeps a tally of its ribbons: firsts, seconds and
// thirds, shown as a chip wherever heirs see each other. Bots win no ribbons.
import { RNG } from '../rng.js';
import { MONSTERS } from '../data/monsters.js';
import { RESOURCES } from '../data/items.js';
import { DELVE_KINDS } from '../delves.js';
import { inCaveSpace } from '../caves.js';
import { dayOf, msToRefill } from './well.js';
import { omenKey } from './omens.js';

/** How many heirs a board keeps; the lowest drop off past this. */
export const DAILY_KEEP = 300;
/** How many rows the ranking view lists before your own. */
export const DAILY_TOP = 10;
/** How often the boards are re-sorted, in game seconds. */
const SORT_EVERY = 1;

/**
 * The kinds of event: their group (cat), name and how they score, given the
 * day's pick (a: a monster, family, resource or delve kind).
 * @type {Record<string, {cat:string, name:(a:any)=>string, blurb:(a:any)=>string, unit:string}>}
 */
export const DAILY_KINDS = {
  cull: { cat: 'hunt', name: (a) => `${MONSTERS[a]?.name || 'Monster'} Cull`, blurb: (a) => `Slay ${plural(MONSTERS[a]?.name || 'monster')}. One point each.`, unit: 'slain' },
  family: { cat: 'hunt', name: (a) => FAMILY[a]?.name || 'The Hunt', blurb: (a) => `Slay any ${FAMILY[a]?.what || 'monster'}. One point each.`, unit: 'slain' },
  biggame: { cat: 'hunt', name: () => 'Big Game', blurb: () => 'Every monster slain scores its level. Keepers score double.', unit: 'points' },
  harvest: { cat: 'gather', name: (a) => HARVEST[a] || `${RESOURCES[a]?.name || 'Great'} Harvest`, blurb: (a) => `Gather ${(RESOURCES[a]?.name || 'it').toLowerCase()}. Every piece counts.`, unit: 'gathered' },
  forage: { cat: 'gather', name: () => 'Forager’s Fair', blurb: () => 'Every node you gather scores a point, whatever it holds.', unit: 'nodes' },
  below: { cat: 'delve', name: () => 'Down Below', blurb: () => 'Monsters slain below ground score a point. A cleared delve scores 10.', unit: 'points' },
  crawl: { cat: 'delve', name: (a) => `${DELVE_KINDS[a]?.name || 'Delve'} Crawl`, blurb: (a) => `Clear delves: 10 points each, 25 for any ${DELVE_KINDS[a]?.name || 'delve'}. Monsters below score 1.`, unit: 'points' },
  lairs: { cat: 'lair', name: () => 'Lair Breakers', blurb: () => 'Break a lair for 10 points. Its monsters score 1 each.', unit: 'points' },
  feud: { cat: 'feud', name: () => 'Blood Feud', blurb: () => 'Beat enemy heirs. 5 points each, more if they outrank you.', unit: 'points' },
};

/** What a harvest of each resource is called. */
const HARVEST = /** @type {Record<string, string>} */ ({ timber: 'Timber Felling', stone: 'Stone Haul', herb: 'Herb Harvest', ore: 'Ore Rush', hide: 'Hide Gathering', gel: 'Gel Skimming', dust: 'Dust Sifting', moonshard: 'Moonshard Rush' });

/** The families a hunt can name. */
const FAMILY = /** @type {Record<string, {name:string, what:string}>} */ ({
  gorb: { name: 'Gorb Purge', what: 'gorb' },
  beast: { name: 'Beast Hunt', what: 'beast' },
  undead: { name: 'Bone Breaking', what: 'restless dead' },
});

/** Each day draws one event from each of these, in this order. */
const SLOTS = [['cull', 'cull', 'family', 'biggame'], ['harvest', 'harvest', 'forage'], ['below', 'crawl'], ['lairs', 'feud']];

const plural = (s) => (/s$/.test(s) ? s : /y$/.test(s) && !/[aeiou]y$/.test(s) ? s.slice(0, -1) + 'ies' : s + 's');

/** The monsters a cull can name: common out in the valley, never a boss or a creature. */
export function cullTargets(world) {
  /** @type {Map<string, number>} */
  const n = new Map();
  // the old valley's own creatures (rev10's passes and caves leave the day's draw as it was)
  for (const s of (world?.spawns || []).slice(0, world?.spawnsCore ?? world?.spawns?.length)) n.set(s.type, (n.get(s.type) || 0) + 1);
  const out = [...n].filter(([t, c]) => c >= 10 && MONSTERS[t] && MONSTERS[t].family !== 'boss').map(([t]) => t).sort();
  return out.length ? out : ['gorb', 'ashwolf'];
}

/** The resources a harvest can name: those the valley's nodes hold. */
export function harvestTargets(world) {
  // rev10: the passes' and the Deeps' nodes are too few for a harvest day: the valley's own nodes only
  const ks = new Set((world?.nodes || []).slice(0, world?.nodesCore ?? world?.nodes?.length).map((x) => x.k));
  const out = [...ks].filter((k) => RESOURCES[k]).sort();
  return out.length ? out : ['timber', 'herb'];
}

/**
 * The day's events, the same for any shard on the same day in the same valley.
 * @param {number} day @param {number} seed @param {any} world
 * @returns {{id:string, k:string, a:any}[]}
 */
export function drawEvents(day, seed, world) {
  const rng = new RNG(((day * 2654435761) ^ (seed >>> 0) ^ 0x5eed) >>> 0);
  rng.next();
  const culls = cullTargets(world), crops = harvestTargets(world);
  return SLOTS.map((pool, i) => {
    const k = rng.pick(pool);
    const a = k === 'cull' ? rng.pick(culls) : k === 'family' ? rng.pick(Object.keys(FAMILY)) : k === 'harvest' ? rng.pick(crops) : k === 'crawl' ? rng.pick(Object.keys(DELVE_KINDS)) : null;
    return { id: `${day}.${i}`, k, a };
  });
}

/** A fresh day: its events and empty boards. */
export function newDay(sim, day) {
  return { day, evs: drawEvents(day, sim.opts.seed, sim.world).map((e) => ({ ...e, rows: new Map() })), dirty: true };
}

/** The first name of an heir's line ("Piggy" of "Piggy II"), never an account. */
export function firstName(p) {
  const g = typeof p.house?.given === 'string' && p.house.given ? p.house.given : String(p.name || '').split(' ')[0];
  return g.slice(0, 24);
}

/** The day the sim is on, rolling over (and naming yesterday's winners) at midnight. */
export function today(sim) {
  const d = dayOf(sim.clock());
  let D = sim.daily;
  if (!D || D.day !== d) {
    if (D && D.day < d) {
      const rec = closeDay(sim, D);
      if (d - D.day === 1) {
        sim.dailyPrev = prevOf(rec);
        for (const e of sim.dailyPrev.evs) {
          const w = e.top[0];
          if (w && w.s > 0) sim.feedLine(`${w.n} won yesterday’s ${e.name} with ${w.s}`, 'feed');
        }
      }
    }
    D = sim.daily = newDay(sim, d);
  }
  return D;
}

/** Score points for an heir in each of today's events: `pts` says how many for each (0 for none). */
function score(sim, p, pts) {
  if (!p || !p.house || !p.house.id) return;
  const D = today(sim);
  for (const e of D.evs) {
    const n = pts(e);
    if (!(n > 0)) continue;
    const key = p.house.id;
    let r = e.rows.get(key);
    if (!r) { r = { n: firstName(p), f: p.faction === 'hunter' ? 'hunter' : 'witch', lk: p.house.look ?? 0, s: 0, b: !!p.bot }; e.rows.set(key, r); }
    r.n = firstName(p);
    r.lk = p.house.look ?? 0;
    r.s += n;
    D.dirty = true;
  }
}

/** A monster slain, credited to one heir (each of a party that shared it). */
export function onKill(sim, p, m) {
  if (!m || m.summoned || m.ally) return;
  const d = MONSTERS[m.type];
  if (!d) return;
  score(sim, p, (e) => {
    switch (e.k) {
      case 'cull': return m.type === e.a ? 1 : 0;
      case 'family': return d.family === e.a ? 1 : 0;
      case 'biggame': return Math.max(1, m.level | 0) * (m.keeper || m.elite || m.boss ? 2 : 1);
      // rev10: the Deeps count as below ground too
      case 'below': case 'crawl': return m.inst != null || inCaveSpace(m.x) ? 1 : 0;
      case 'lairs': return m.lairId != null ? 1 : 0;
      default: return 0;
    }
  });
}

/** A node gathered: amt pieces of k. */
export function onGather(sim, p, k, amt) {
  score(sim, p, (e) => (e.k === 'harvest' ? (k === e.a ? amt : 0) : e.k === 'forage' ? 1 : 0));
}

/** A delve cleared (its chest opened). */
export function onDelve(sim, p, inst) {
  score(sim, p, (e) => (e.k === 'below' ? 10 : e.k === 'crawl' ? (inst?.kind === e.a ? 25 : 10) : 0));
}

/** A lair broken (its chest opened). */
export function onLair(sim, p) {
  score(sim, p, (e) => (e.k === 'lairs' ? 10 : 0));
}

/** An enemy heir beaten: 5, and one more for each level they had over you (up to 10). */
export function onPk(sim, p, victim) {
  score(sim, p, (e) => (e.k === 'feud' ? 5 + Math.max(0, Math.min(5, (victim?.level || 0) - (p.level || 0))) : 0));
}

/** The boards, sorted. Re-sorted at most once a game second, and only when something scored. */
export function boards(sim) {
  const D = today(sim);
  if (D.sorted && (!D.dirty || sim.time - D.sortedAt < SORT_EVERY)) return D.sorted;
  D.sorted = D.evs.map((e) => {
    const rows = [...e.rows].map(([key, r]) => ({ key, ...r }));
    rows.sort((a, b) => b.s - a.s || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0) || (a.key < b.key ? -1 : 1));
    // a long day keeps only the top of the board, so the save stays small
    if (rows.length > DAILY_KEEP) for (const r of rows.splice(DAILY_KEEP)) e.rows.delete(r.key);
    /** @type {Map<string, number>} */
    const idx = new Map();
    rows.forEach((r, i) => idx.set(r.key, i));
    return { e, rows, idx };
  });
  D.dirty = false;
  D.sortedAt = sim.time;
  return D.sorted;
}

/** An event's display name. */
export const eventName = (e) => DAILY_KINDS[e.k].name(e.a);

/**
 * One heir's line for the banner: [name, score, place, of, group] for each of
 * today's events (place 0: not on the board yet), and ms until new events.
 * rev16: `om` is today's omen and `day` the day it belongs to.
 * @returns {{ev:[string, number, number, number, string][], in:number, om:string, day:number}}
 */
export function dailyLine(sim, p) {
  const B = boards(sim);
  const key = p?.house?.id;
  return {
    om: omenKey(sim),
    day: today(sim).day,
    ev: B.map((b) => {
      const i = b.idx.get(key);
      return [eventName(b.e), i === undefined ? 0 : b.rows[i].s, i === undefined ? 0 : i + 1, b.rows.length, DAILY_KINDS[b.e.k].cat];
    }),
    in: Math.round(msToRefill(sim.clock())),
  };
}

/** One board row for the wire: place, first name, portrait, score and the House's ribbons. */
const rowOut = (sim, r, i) => ({ p: i + 1, n: r.n, f: r.f, lk: r.lk, s: r.s, b: r.b || undefined, t: r.b ? undefined : ribbonsOf(sim, r.key) });

/** The ranking view: each event with its top rows and your own. Names and portraits only. */
export function dailyView(sim, p) {
  const B = boards(sim);
  const key = p?.house?.id;
  return {
    q: 'daily',
    om: omenKey(sim),
    in: Math.round(msToRefill(sim.clock())),
    evs: B.map((b) => {
      const i = b.idx.get(key);
      return {
        k: b.e.k, cat: DAILY_KINDS[b.e.k].cat, name: eventName(b.e), blurb: DAILY_KINDS[b.e.k].blurb(b.e.a), unit: DAILY_KINDS[b.e.k].unit,
        of: b.rows.length, top: b.rows.slice(0, DAILY_TOP).map((r, j) => rowOut(sim, r, j)),
        me: i === undefined ? null : { ...rowOut(sim, b.rows[i], i), you: true },
      };
    }),
    prev: sim.dailyPrev || null,
    mine: key ? ribbonsOf(sim, key) || null : null,
  };
}

/** How many of each event's top rows the permanent record keeps (every player's own row is kept as well). */
export const RECORD_TOP = 10;

/** The day's rows for one event, final order. */
function finalRows(e) {
  return [...e.rows].map(([key, r]) => ({ key, ...r })).sort((a, b) => b.s - a.s || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0) || (a.key < b.key ? -1 : 1));
}

/**
 * Close a finished day: write its final boards down for good and hand out
 * ribbons to the players who placed in the top three. A day is only ever
 * tallied once (the tally remembers the last day it counted), so closing it
 * again after a restart never pays twice.
 * @returns {{v:number, day:number, evs:{id:string, k:string, a:any, name:string, rows:[string, string, string, number, number, number, number][]}[]}}
 *   rows: [House id, first name, people, look, score, place, bot 1/0]
 */
export function closeDay(sim, D) {
  const T = tallyOf(sim);
  const evs = D.evs.filter((e) => DAILY_KINDS[e.k]).map((e) => {
    const rows = finalRows(e).map((r, i) => /** @type {[string, string, string, number, number, number, number]} */ ([r.key, r.n, r.f, r.lk, r.s, i + 1, r.b ? 1 : 0]));
    return { id: e.id, k: e.k, a: e.a, name: eventName(e), rows: rows.filter((r) => r[5] <= RECORD_TOP || !r[6]) };
  });
  const rec = { v: 1, day: D.day, evs };
  if (D.day > T.last) {
    for (const ev of evs) {
      const cat = DAILY_KINDS[ev.k].cat;
      for (const r of ev.rows) if (!r[6] && r[5] <= 3 && r[4] > 0) ribbon(T, r[0], r[5] - 1, cat);
    }
    T.last = D.day;
  }
  // the shard writes the record to its store; nobody in the valley is sent it
  sim.emit({ e: 'daily_day', to: -1, record: rec });
  return rec;
}

/** Yesterday's winners, from a closed day's record: each event's name and its top three. */
export function prevOf(rec) {
  return { day: rec.day, evs: rec.evs.map((e) => ({ name: e.name, top: e.rows.filter((r) => r[5] <= 3).map((r) => ({ p: r[5], n: r[1], f: r[2], lk: r[3], s: r[4], b: r[6] ? true : undefined })) })) };
}

/** The shard's ribbon tally: { last: the last day counted, h: { House id: { r: [firsts, seconds, thirds], c: { group: [..] } } } }. */
export function tallyOf(sim) {
  if (!sim.dailyTally || typeof sim.dailyTally !== 'object') sim.dailyTally = { last: -1, h: {} };
  return sim.dailyTally;
}

function ribbon(T, id, place, cat) {
  const t = (T.h[id] ||= { r: [0, 0, 0], c: {} });
  t.r[place]++;
  (t.c[cat] ||= [0, 0, 0])[place]++;
}

/** A House's ribbons for the wire: [firsts, seconds, thirds], or undefined for none. */
export function ribbonsOf(sim, houseId) {
  const t = sim.dailyTally?.h?.[houseId];
  return t && t.r.some((n) => n > 0) ? [...t.r] : undefined;
}

// ── saving ─────────────────────────────────────────────────────────

/** The day's boards as plain data for the shard's meta (or a local save). */
export function dailyState(sim) {
  const D = today(sim);
  return {
    v: 1,
    day: D.day,
    evs: D.evs.map((e) => ({ id: e.id, k: e.k, a: e.a, rows: [...e.rows].map(([key, r]) => [key, r.n, r.f, r.lk, r.s, r.b ? 1 : 0]) })),
    prev: sim.dailyPrev || null,
    tally: tallyOf(sim),
  };
}

/**
 * Put a saved day back. A save from another day only brings back yesterday's
 * winners; anything malformed or unknown is skipped, never trusted.
 */
export function restoreDaily(sim, s) {
  if (!s || typeof s !== 'object') return;
  const d = dayOf(sim.clock());
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  /** @param {any} r */
  const cleanRow = (r) => ({ n: str(r?.n, 24), f: r?.f === 'hunter' ? 'hunter' : 'witch', lk: Math.max(0, Math.floor(num(r?.lk))), s: Math.max(0, Math.floor(num(r?.s))), b: r?.b ? true : undefined, p: Math.max(1, Math.floor(num(r?.p))) });
  // ribbons first, so a stale day closed below never counts twice
  if (s.tally && typeof s.tally === 'object') {
    const T = { last: Number.isInteger(s.tally.last) ? s.tally.last : -1, h: /** @type {Record<string, any>} */ ({}) };
    /** @param {any} v */
    const trip = (v) => [0, 1, 2].map((i) => (Array.isArray(v) && Number.isInteger(v[i]) && v[i] > 0 ? v[i] : 0));
    const h = s.tally.h && typeof s.tally.h === 'object' ? s.tally.h : {};
    for (const id of Object.keys(h).slice(0, 5000)) {
      const t = h[id];
      if (!t || typeof t !== 'object') continue;
      /** @type {Record<string, number[]>} */
      const c = {};
      for (const cat of ['hunt', 'gather', 'delve', 'lair', 'feud']) if (t.c && Array.isArray(t.c[cat])) c[cat] = trip(t.c[cat]);
      T.h[id.slice(0, 40)] = { r: trip(t.r), c };
    }
    sim.dailyTally = T;
  }
  if (s.prev && Array.isArray(s.prev.evs)) {
    sim.dailyPrev = { day: num(s.prev.day), evs: s.prev.evs.slice(0, 8).map((e) => ({ name: str(e?.name, 40), top: (Array.isArray(e?.top) ? e.top : []).slice(0, 3).map(cleanRow) })) };
  }
  if (s.day !== d || !Array.isArray(s.evs)) {
    // the server slept through midnight: close the saved day for good, and
    // if it was yesterday it becomes yesterday's winners
    if (Number.isInteger(s.day) && s.day < d && Array.isArray(s.evs)) {
      const D = { day: s.day, evs: s.evs.filter((e) => DAILY_KINDS[e?.k]).map((e) => ({ id: str(e.id, 20), k: e.k, a: e.a, rows: rowsOf(e.rows) })) };
      const rec = closeDay(sim, D);
      if (s.day === d - 1) sim.dailyPrev = prevOf(rec);
    }
    return;
  }
  const D = newDay(sim, d);
  for (const e of s.evs) {
    const mine = D.evs.find((x) => x.id === e?.id && x.k === e?.k);
    if (mine) mine.rows = rowsOf(e.rows);
  }
  sim.daily = D;
}

/** @returns {Map<string, any>} */
function rowsOf(list) {
  /** @type {Map<string, any>} */
  const m = new Map();
  for (const r of Array.isArray(list) ? list.slice(0, DAILY_KEEP) : []) {
    if (!Array.isArray(r) || typeof r[0] !== 'string' || typeof r[1] !== 'string') continue;
    const s = typeof r[4] === 'number' && Number.isFinite(r[4]) ? Math.max(0, Math.floor(r[4])) : 0;
    if (!s) continue;
    m.set(r[0].slice(0, 40), { n: r[1].slice(0, 24), f: r[2] === 'hunter' ? 'hunter' : 'witch', lk: Number.isInteger(r[3]) && r[3] >= 0 ? r[3] : 0, s, b: !!r[5] });
  }
  return m;
}

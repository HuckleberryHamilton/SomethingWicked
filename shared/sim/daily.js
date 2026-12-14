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
import { RNG } from '../rng.js';
import { MONSTERS } from '../data/monsters.js';
import { RESOURCES } from '../data/items.js';
import { DELVE_KINDS } from '../delves.js';
import { dayOf, msToRefill } from './well.js';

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
  for (const s of world?.spawns || []) n.set(s.type, (n.get(s.type) || 0) + 1);
  const out = [...n].filter(([t, c]) => c >= 10 && MONSTERS[t] && MONSTERS[t].family !== 'boss').map(([t]) => t).sort();
  return out.length ? out : ['gorb', 'ashwolf'];
}

/** The resources a harvest can name: those the valley's nodes hold. */
export function harvestTargets(world) {
  const ks = new Set((world?.nodes || []).map((x) => x.k));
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
      sim.dailyPrev = summary(D);
      for (const e of sim.dailyPrev.evs) {
        const w = e.top[0];
        if (w && w.s > 0 && d - D.day === 1) sim.feedLine(`${w.n} won yesterday’s ${e.name} with ${w.s}`, 'feed');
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
      case 'below': case 'crawl': return m.inst != null ? 1 : 0;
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
 * @returns {{ev:[string, number, number, number, string][], in:number}}
 */
export function dailyLine(sim, p) {
  const B = boards(sim);
  const key = p?.house?.id;
  return {
    ev: B.map((b) => {
      const i = b.idx.get(key);
      return [eventName(b.e), i === undefined ? 0 : b.rows[i].s, i === undefined ? 0 : i + 1, b.rows.length, DAILY_KINDS[b.e.k].cat];
    }),
    in: Math.round(msToRefill(sim.clock())),
  };
}

const rowOut = (r, i) => ({ p: i + 1, n: r.n, f: r.f, lk: r.lk, s: r.s, b: r.b || undefined });

/** The ranking view: each event with its top rows and your own. Names and portraits only. */
export function dailyView(sim, p) {
  const B = boards(sim);
  const key = p?.house?.id;
  return {
    q: 'daily',
    in: Math.round(msToRefill(sim.clock())),
    evs: B.map((b) => {
      const i = b.idx.get(key);
      return {
        k: b.e.k, cat: DAILY_KINDS[b.e.k].cat, name: eventName(b.e), blurb: DAILY_KINDS[b.e.k].blurb(b.e.a), unit: DAILY_KINDS[b.e.k].unit,
        of: b.rows.length, top: b.rows.slice(0, DAILY_TOP).map(rowOut),
        me: i === undefined ? null : { ...rowOut(b.rows[i], i), you: true },
      };
    }),
    prev: sim.dailyPrev || null,
  };
}

/** Yesterday, as kept: each event's name and its top three. */
export function summary(D) {
  const evs = D.evs.map((e) => {
    const rows = [...e.rows.values()].sort((a, b) => b.s - a.s || (a.n < b.n ? -1 : 1));
    return { name: eventName(e), top: rows.slice(0, 3).map(rowOut) };
  });
  return { day: D.day, evs };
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
  if (s.prev && Array.isArray(s.prev.evs)) {
    sim.dailyPrev = { day: num(s.prev.day), evs: s.prev.evs.slice(0, 8).map((e) => ({ name: str(e?.name, 40), top: (Array.isArray(e?.top) ? e.top : []).slice(0, 3).map(cleanRow) })) };
  }
  if (s.day !== d || !Array.isArray(s.evs)) {
    // the server slept through midnight: the saved day becomes yesterday
    if (s.day === d - 1 && Array.isArray(s.evs)) {
      const D = { day: s.day, evs: s.evs.filter((e) => DAILY_KINDS[e?.k]).map((e) => ({ id: str(e.id, 20), k: e.k, a: e.a, rows: rowsOf(e.rows) })) };
      sim.dailyPrev = summary(D);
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

// @ts-check
// Raid Night at set times of day, and the build-up to it.
//
// On a server whose seasons follow the calendar, Raid Night falls at set
// local times (SEASON_DEFAULTS.raidAt, server env RAID_TIMES) instead of on a
// timer, so everyone in the valley knows when to be there. The hour before it
// builds: the feed counts it down, heirs answer the rally (and the sheet shows
// who has), and at dawn the feed says which side took the night and whose
// heir earned the most. Offline play keeps the old every-few-minutes timer.
import { FACTION_INFO } from '../constants.js';
import { dayOf } from './well.js';

const DAY_MS = 86400000;
/** How long before a Raid Night the feed says so, in minutes. */
export const RAID_WARNINGS = [60, 15, 5, 1];

/** "12:30" -> 750 (minutes after local midnight); bad entries are dropped. */
export function parseRaidTimes(s) {
  if (typeof s !== 'string') return [];
  const out = [];
  for (const part of s.split(',')) {
    const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(part);
    if (!m) continue;
    const h = +m[1], mi = +m[2];
    if (h < 24 && mi < 60) out.push(h * 60 + mi);
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

/** Wall-clock ms when local day `d` (dayOf) starts. */
const dayStart = (d, ms) => d * DAY_MS + new Date(ms).getTimezoneOffset() * 60000;

/**
 * The Raid Night starts around a moment, from set times of day.
 * @param {number} ms wall clock
 * @param {number[]} times minutes after local midnight, sorted
 * @param {number} lenSec how long a Raid Night lasts
 * @returns {{on:boolean, start:number, end:number, next:number, after:number}}
 *   on: one is under way; start/end: that one (or the next one) in ms;
 *   next: when the next one starts (ms, after any under way); after: the one after that.
 */
export function raidWindow(ms, times, lenSec) {
  const today = dayOf(ms);
  /** @type {number[]} */
  const starts = [];
  for (let d = today - 1; d <= today + 2; d++) for (const m of times) starts.push(dayStart(d, ms) + m * 60000);
  starts.sort((a, b) => a - b);
  const len = lenSec * 1000;
  const cur = starts.find((s) => s <= ms && ms < s + len);
  const ahead = starts.filter((s) => s > ms);
  if (cur != null) return { on: true, start: cur, end: cur + len, next: ahead[0], after: ahead[1] };
  return { on: false, start: ahead[0], end: ahead[0] + len, next: ahead[0], after: ahead[1] };
}

/**
 * Keep Raid Night on the wall clock (once a second): start it, end it, warn
 * ahead of it. Only when the season config sets raidAt.
 * @param {any} sim
 * @param {{start:(sim:any)=>void, end:(sim:any)=>void}} hooks
 */
export function syncRaid(sim, hooks) {
  const s = sim.season;
  const c = sim.seasonCfg;
  const now = sim.clock();
  const w = raidWindow(now, c.raidAt, c.raidLength);
  const t = sim.time;
  s.nextRaid = t + Math.max(0, (w.next - now) / 1000);
  s.after = t + Math.max(0, (w.after - now) / 1000);
  if (w.on) s.raidEnd = t + Math.max(0, (w.end - now) / 1000);
  if (w.on && !s.raid && !s.over) { s.raidAt = w.start; hooks.start(sim); }
  else if (!w.on && s.raid) hooks.end(sim);
  if (w.on) return;
  // the build-up: the feed counts down, and the rally is for this one
  const mins = (w.start - now) / 60000;
  const R = rallyFor(sim, w.start);
  for (const m of RAID_WARNINGS) {
    if (mins > m || R.warned.includes(m) || mins < m - 1) continue;
    R.warned.push(m);
    const n = R.who.size;
    const when = m === 60 ? 'in an hour' : m === 1 ? 'in a minute' : `in ${m} minutes`;
    sim.feedLine(`Raid Night falls ${when}. ${n ? `${n} heir${n === 1 ? ' has' : 's have'} answered the rally.` : 'Answer the rally on the Season page.'}`, 'raid');
    if (m <= 5) sim.emit({ e: 'raidsoon', all: true, m, n });
    // bots drift in as it nears, so a quiet valley still gathers
    for (const p of sim.players) if (p.bot && !p.dead && sim.rng.next() < 0.3) setRally(sim, p, true);
  }
}

/** The rally for the Raid Night starting at `start` (a new one starts fresh). */
export function rallyFor(sim, start) {
  if (!sim.rally || sim.rally.at !== start) sim.rally = { at: start, /** @type {Map<string, {n:string, f:string}>} */ who: new Map(), warned: [] };
  return sim.rally;
}

/** Answer (or stand down from) the rally for the next Raid Night. */
export function setRally(sim, p, on) {
  const s = sim.season;
  if (!sim.seasonCfg.raidAt) return { ok: false, msg: 'Raid Night comes on its own here' };
  if (s.raid) return { ok: false, msg: 'Raid Night is already here: to the shrines!' };
  const R = rallyFor(sim, raidWindow(sim.clock(), sim.seasonCfg.raidAt, sim.seasonCfg.raidLength).start);
  if (on) R.who.set(p.house.id, { n: p.name, f: p.faction });
  else R.who.delete(p.house.id);
  return { ok: true, msg: on ? 'You answered the rally. Be at the shrines when night falls.' : 'You stood down from the rally' };
}

/** What the Season page shows of the rally: [witchCount, hunterCount, mine 0|1, witchNames, hunterNames]. */
export function rallyView(sim, p) {
  const R = sim.rally;
  if (!sim.seasonCfg.raidAt || !R) return [0, 0, 0, [], []];
  const w = [], h = [];
  for (const r of R.who.values()) (r.f === 'witch' ? w : h).push(r.n);
  return [w.length, h.length, R.who.has(p.house.id) ? 1 : 0, w.slice(0, 6), h.slice(0, 6)];
}

/** At the start of a Raid Night: mark the score it starts from, and greet those who rallied. */
export function raidBegins(sim) {
  const s = sim.season;
  s.raidBase = { ...s.score };
  s.raidBreach = [];
  const R = sim.rally && sim.rally.at === s.raidAt ? sim.rally : null;
  if (!R) return;
  for (const p of sim.players) if (!p.dead && R.who.has(p.house.id)) sim.toast(p, 'You answered the rally. The night is yours to take.');
}

/**
 * At dawn: which side took the night, and whose heir earned the most.
 * @param {any} sim
 * @param {any[]} rows the Raid Night standings (standings.board) as it closes
 */
export function raidEnds(sim, rows) {
  const s = sim.season;
  const base = s.raidBase || { witch: 0, hunter: 0 };
  const got = { witch: s.score.witch - base.witch, hunter: s.score.hunter - base.hunter };
  const won = got.witch === got.hunter ? null : got.witch > got.hunter ? 'witch' : 'hunter';
  const top = rows && rows[0] && rows[0].score > 0 ? rows[0] : null;
  s.lastRaid = { n: s.raidN || 0, got, won, top: top ? [top.name, top.score, top.key?.faction || ''] : null, breach: s.raidBreach || [] };
  s.raidBase = null;
  sim.rally = null;
  const side = won ? `The ${FACTION_INFO[won].name} took Raid Night, ${got[won]} to ${got[won === 'witch' ? 'hunter' : 'witch']}.` : `Raid Night ends even, ${got.witch} each.`;
  return `Dawn breaks. ${side}${top ? ` ${top.name} earned the most renown.` : ''} The bastions are rebuilt.`;
}

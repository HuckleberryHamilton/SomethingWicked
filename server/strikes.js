// @ts-check
// Strikes: how the keeper deals with a player who spoils it for others.
//   1st: shadow mute for an hour. They play on and see their own lines; nobody else does.
//   2nd: the same for a day.
//   3rd and on: off the online valley until the first turn of the season at
//        least two days away. The House and its saves are kept.
// Strikes clear after four clean weeks. They are only given with
// tools/strike.js on the server: nothing sent from the game can cause one.
//
// Stored in the store's meta table under "strikes":
//   { "p:<player key>": [{ at, by, why, kind: 'mute'|'season', until }] }
import { calendarAt } from '../shared/sim/calendar.js';

const META = 'strikes';
const HOUR = 3600 * 1000, DAY = 24 * HOUR;
export const MUTES = [HOUR, DAY];
export const CLEAR_MS = 28 * DAY;
export const MIN_BAN_MS = 2 * DAY;

/** When a season ban given now ends: the first season turn at least two days off. @param {number} now */
export function banEnd(now) {
  let end = now;
  while (end - now < MIN_BAN_MS) end += (calendarAt(end + 1000).left + 1) * 1000;
  return end;
}

export class Strikes {
  /** @param {{getMeta:(k:string)=>any, setMeta:(k:string,v:any)=>void}} store @param {() => number} [now] */
  constructor(store, now = Date.now) { this.store = store; this.now = now; }

  all() { return this.store.getMeta(META) || {}; }

  /** A player's strikes that still count, oldest first. @param {string} player @returns {any[]} */
  of(player, all = this.all()) {
    const l = Object.hasOwn(all, 'p:' + player) ? all['p:' + player] : [];
    const last = l[l.length - 1];
    return last && this.now() - Math.max(last.at, last.until) < CLEAR_MS ? l : [];
  }

  /** What holds for a player right now. @param {string} player @returns {{muted:boolean, until:number}} until: end of a season ban, or 0 */
  state(player) {
    const now = this.now(), l = this.of(player).filter((s) => s.until > now);
    return { muted: l.some((s) => s.kind === 'mute'), until: Math.max(0, ...l.filter((s) => s.kind === 'season').map((s) => s.until)) };
  }

  /** @param {string} player @param {string} why @param {string} by */
  give(player, why, by) {
    const all = this.all(), l = this.of(player, all), now = this.now();
    const ms = MUTES[l.length];
    const s = { at: now, by, why, kind: ms ? 'mute' : 'season', until: ms ? now + ms : banEnd(now) };
    this.store.setMeta(META, { ...all, ['p:' + player]: [...l, s] });
    return { n: l.length + 1, ...s };
  }

  /** Take the newest strike back, and what it did. @param {string} player */
  undo(player) {
    const all = this.all(), l = this.of(player, all);
    if (!l.length) return null;
    this.store.setMeta(META, { ...all, ['p:' + player]: l.slice(0, -1) });
    return l[l.length - 1];
  }
}

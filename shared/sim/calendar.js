// @ts-check
// The valley's year: spring, summer, autumn and winter, a real week long.
//
// It follows the real clock, so a day of spring is a day of your life. On a
// server (SEASON_DEFAULTS.calendar, on unless SEASON_CLOCK=fixed) each
// numbered Season is one part of this year: Season 5 might be "Spring, year 2",
// ending when summer comes, and heirs retire then. Offline play and most tests
// keep fixed-length seasons of game time instead. Either way the calendar sets
// the look of the valley (light, ground, snow, autumn leaves).
//
// A normal year: spring 2 days, summer 2, autumn 2, winter 1.
// A long freeze year: spring 1, summer 2, autumn 1, winter 3.
// Each year rolls for a long freeze (CALENDAR.longFreezeChance), but never two
// years running, so with a 1 in 4 roll about one week in five is a long freeze.
// Every server and every phone works out the same calendar from the date alone,
// so nothing about it needs saving.
import { CALENDAR } from '../constants.js';
import { dayOf } from './well.js';

const DAY_MS = 86400000;

/** @typedef {'spring'|'summer'|'autumn'|'winter'} SeasonKey */
/** @typedef {typeof CALENDAR} CalendarCfg */

export const SEASONS_OF_YEAR = /** @type {const} */ ({
  spring: { name: 'Spring' },
  summer: { name: 'Summer' },
  autumn: { name: 'Autumn' },
  winter: { name: 'Winter' },
});

/** The order and length (in days) of each part of a year. */
export const YEAR_SHAPES = {
  normal: /** @type {[SeasonKey, number][]} */ ([['spring', 2], ['summer', 2], ['autumn', 2], ['winter', 1]]),
  freeze: /** @type {[SeasonKey, number][]} */ ([['spring', 1], ['summer', 2], ['autumn', 1], ['winter', 3]]),
};
export const YEAR_DAYS = 7;

/** A fixed roll in [0, 1) for a year, the same everywhere. */
export function yearRoll(year, salt = CALENDAR.salt) {
  let h = (Math.imul(year | 0, 0x9e3779b1) ^ Math.imul(salt | 0, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

/** @type {Map<string, boolean>} */
const freezeMemo = new Map();

/**
 * Is this year a long freeze? It rolls, but a long freeze never follows
 * another, and year 1 is always a plain one.
 * @param {number} year
 * @param {CalendarCfg} [cfg]
 */
export function isLongFreeze(year, cfg = CALENDAR) {
  if (year <= 1) return false;
  const key = `${cfg.salt}:${cfg.longFreezeChance}:${year}`;
  const hit = freezeMemo.get(key);
  if (hit != null) return hit;
  // walk forward from the last year we know (or year 1), so it never recurses deep
  let y = year - 1;
  while (y > 1 && !freezeMemo.has(`${cfg.salt}:${cfg.longFreezeChance}:${y}`)) y--;
  let prev = y <= 1 ? false : /** @type {boolean} */ (freezeMemo.get(`${cfg.salt}:${cfg.longFreezeChance}:${y}`));
  for (let k = y + 1; k <= year; k++) {
    prev = !prev && yearRoll(k, cfg.salt) < cfg.longFreezeChance;
    freezeMemo.set(`${cfg.salt}:${cfg.longFreezeChance}:${k}`, prev);
  }
  return prev;
}

/** Days since the calendar began (day 0 is the first day of year 1). */
function dayIndex(ms, cfg) {
  if (cfg.dayMs >= DAY_MS) return dayOf(ms) - cfg.epochDay;
  // sped up for testing: no midnights, just short days from a fixed start
  return Math.floor(ms / cfg.dayMs);
}

/** When day `d` (a dayIndex) begins, in wall-clock ms. */
function dayStart(d, ms, cfg) {
  if (cfg.dayMs >= DAY_MS) return (d + cfg.epochDay) * DAY_MS + new Date(ms).getTimezoneOffset() * 60000;
  return d * cfg.dayMs;
}

/**
 * Where the valley's year stands at a wall-clock moment.
 * @param {number} ms
 * @param {CalendarCfg} [cfg]
 */
export function calendarAt(ms, cfg = CALENDAR) {
  const d = dayIndex(ms, cfg);
  const year = Math.floor(d / YEAR_DAYS) + 1;
  const doy = d - (year - 1) * YEAR_DAYS; // 0..6
  const freeze = isLongFreeze(year, cfg);
  const shape = freeze ? YEAR_SHAPES.freeze : YEAR_SHAPES.normal;
  let first = 0, i = 0;
  while (i < shape.length - 1 && doy >= first + shape[i][1]) { first += shape[i][1]; i++; }
  const [k, days] = shape[i];
  const endDay = (year - 1) * YEAR_DAYS + first + days;
  // what comes after this part of the year (the next year may be a long freeze)
  const next = i < shape.length - 1 ? shape[i + 1][0] : (isLongFreeze(year + 1, cfg) ? YEAR_SHAPES.freeze : YEAR_SHAPES.normal)[0][0];
  return {
    year,
    /** @type {SeasonKey} */ k,
    name: SEASONS_OF_YEAR[k].name,
    /** 1-based day within this part of the year, and how many days it has */
    day: doy - first + 1,
    days,
    freeze,
    /** @type {SeasonKey} */ next,
    /** whole seconds until the next part of the year begins */
    left: Math.max(0, Math.round((dayStart(endDay, ms, cfg) - ms) / 1000)),
  };
}

/** The compact form sent in each snapshot: [year, key, day, days, freeze 0|1, secondsLeft, nextKey]. */
export function calendarWire(c) {
  return [c.year, c.k, c.day, c.days, c.freeze ? 1 : 0, c.left, c.next];
}

/** What the feed says when a new part of the year begins. */
export function seasonLine(c) {
  if (c.k === 'winter') return c.freeze ? 'The long freeze sets in. Three days of winter grip the valley.' : 'Winter comes to the valley for a day.';
  if (c.k === 'spring') return c.freeze ? 'A short spring. The old folk say a long freeze is coming this year.' : 'Spring comes to the valley. The brooks run high.';
  if (c.k === 'summer') return 'Summer settles over the valley.';
  return c.freeze ? 'Autumn comes early and goes quickly. The cold is close.' : 'Autumn turns the leaves.';
}

/**
 * Keep the sim's calendar current, about once a second, and say so in the
 * feed when the valley turns to a new part of the year. Starting up (or
 * waking after a sleep) never announces; only a turn seen while running does.
 * @param {any} sim
 */
export function tickCalendar(sim) {
  const c = calendarAt(sim.clock(), sim.calendarCfg);
  const was = sim.calendar;
  sim.calendar = c;
  // when seasons follow the calendar, the season's end says it instead (objectives.js)
  if (was && !sim.seasonCfg.calendar && (was.k !== c.k || was.year !== c.year)) sim.feedLine(seasonLine(c), 'season');
}

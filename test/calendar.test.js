// The valley's year: a real week of spring, summer, autumn and winter, with long freeze years.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendarAt, isLongFreeze, YEAR_SHAPES, YEAR_DAYS, calendarWire } from '../shared/sim/calendar.js';
import { dayOf } from '../shared/sim/well.js';
import { CALENDAR } from '../shared/constants.js';
import { Sim } from '../shared/sim/sim.js';
import { buildSnapshot, newSession } from '../shared/protocol.js';
import { yearLine } from '../client/ui/hud.js';

const DAY = 86400000;
/** Noon (server local time) of calendar day d (0 = first day of year 1). */
const noonOf = (d) => {
  const guess = (CALENDAR.epochDay + d) * DAY + DAY / 2;
  return guess + new Date(guess).getTimezoneOffset() * 60000;
};
const shapeOf = (year) => {
  const out = [];
  for (let i = 0; i < YEAR_DAYS; i++) out.push(calendarAt(noonOf((year - 1) * YEAR_DAYS + i)).k);
  return out;
};

test('both kinds of year last seven days', () => {
  for (const shape of Object.values(YEAR_SHAPES)) assert.equal(shape.reduce((n, [, d]) => n + d, 0), YEAR_DAYS);
});

test('a plain year: two days each of spring, summer and autumn, then one of winter', () => {
  assert.equal(isLongFreeze(1), false);
  assert.deepEqual(shapeOf(1), ['spring', 'spring', 'summer', 'summer', 'autumn', 'autumn', 'winter']);
  assert.equal(dayOf(noonOf(0)), CALENDAR.epochDay, 'year 1 starts on its epoch day');
  const c = calendarAt(noonOf(3));
  assert.equal(c.year, 1); assert.equal(c.k, 'summer'); assert.equal(c.day, 2); assert.equal(c.days, 2);
});

test('a long freeze year: one spring, two summer, one autumn, three winter', () => {
  let y = 2;
  while (!isLongFreeze(y)) y++;
  assert.deepEqual(shapeOf(y), ['spring', 'summer', 'summer', 'autumn', 'winter', 'winter', 'winter']);
  const w = calendarAt(noonOf((y - 1) * YEAR_DAYS + 5));
  assert.equal(w.freeze, true); assert.equal(w.k, 'winter'); assert.equal(w.day, 2); assert.equal(w.days, 3);
});

test('long freezes come now and then, never two years running', () => {
  let n = 0;
  for (let y = 1; y <= 400; y++) {
    const f = isLongFreeze(y);
    if (f) { n++; assert.equal(isLongFreeze(y - 1), false, `years ${y - 1} and ${y}`); }
  }
  // a 1 in 4 roll that skips a year after a freeze lands near one year in five
  assert.ok(n > 50 && n < 110, `${n} long freezes in 400 years`);
  // the same answer however it is asked
  assert.equal(isLongFreeze(337, { ...CALENDAR }), isLongFreeze(337));
});

test('the first week after it goes live is a plain year and the next a long freeze', () => {
  assert.equal(isLongFreeze(2), false);
  assert.equal(isLongFreeze(3), true);
});

test('time left counts down to the next part of the year, across the end of the year', () => {
  const last = noonOf(6); // winter of year 1
  const c = calendarAt(last);
  assert.equal(c.k, 'winter');
  assert.equal(c.next, 'spring');
  assert.ok(Math.abs(c.left - 12 * 3600) <= 3600, `about half a day left, got ${c.left}`);
  const after = calendarAt(last + c.left * 1000 + 1000);
  assert.equal(after.year, 2); assert.equal(after.k, 'spring'); assert.equal(after.day, 1);
});

test('short test days run the same year', () => {
  const cfg = { ...CALENDAR, dayMs: 60000 };
  const ks = [];
  for (let i = 0; i < 7; i++) ks.push(calendarAt(i * 60000 + 30000, cfg).k);
  assert.deepEqual(ks, ['spring', 'spring', 'summer', 'summer', 'autumn', 'autumn', 'winter']);
});

test('the sim keeps the calendar, says when it turns, and sends it in each snapshot', () => {
  const clock = { t: noonOf(1) }; // spring, day 2
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 1, clock: () => clock.t });
  assert.equal(sim.calendar.k, 'spring');
  for (let i = 0; i < 40; i++) sim.step();
  assert.ok(!sim.feed.some((l) => l.kind === 'season'), 'starting up says nothing');
  clock.t = noonOf(2); // summer
  for (let i = 0; i < 40; i++) sim.step();
  assert.equal(sim.calendar.k, 'summer');
  assert.equal(sim.feed.filter((l) => l.kind === 'season').length, 1);
  assert.match(sim.feed.at(-1).msg, /Summer/);
  // the competitive season is its own clock and does not move
  assert.equal(sim.season.n, 1);
  const h = sim.createHouse({ name: 'TAda', given: 'Ada', faction: 'witch', human: true });
  const p = sim.spawnHeir(h, { human: true });
  const snap = buildSnapshot(sim, p, newSession());
  assert.deepEqual(snap.obj.se.cal, calendarWire(sim.calendar));
  assert.equal(yearLine(snap.obj.se.cal), 'Summer · day 1 of 2');
});

test('the HUD line for a long freeze and a one-day season', () => {
  assert.equal(yearLine([3, 'winter', 2, 3, 1, 100, 'spring']), 'Long freeze · winter day 2 of 3');
  assert.equal(yearLine([2, 'winter', 1, 1, 0, 100, 'spring']), 'Winter · one day');
  assert.equal(yearLine([3, 'spring', 1, 1, 1, 100, 'summer']), 'Spring · one day');
  assert.equal(yearLine(undefined), '');
});

// Raid Night at set times of day, with a rally and a build-up to it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { buildSnapshot, invData, newSession } from '../shared/protocol.js';
import { parseRaidTimes, raidWindow, rallyView } from '../shared/sim/raids.js';
import { dayOf } from '../shared/sim/well.js';
import { worldState, restoreWorld } from '../server/shard.js';

const DAY = 86400000;
const D0 = dayOf(Date.UTC(2026, 11, 15, 12));
/** Local wall clock at hh:mm on day D0 + plus. */
const at = (hh, mm, plus = 0) => {
  const guess = (D0 + plus) * DAY + (hh * 60 + mm) * 60000;
  return guess + new Date(guess).getTimezoneOffset() * 60000;
};
const TIMES = [12 * 60 + 30, 20 * 60];
const SEASON = { calendar: true, raidAt: TIMES, raidLength: 20 * 60 };
const run = (sim, n = 30) => { for (let i = 0; i < n; i++) sim.step(); };
function setup(t) {
  const clock = { t };
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 1, clock: () => clock.t, season: SEASON });
  return { sim, clock };
}
const heir = (sim, given, faction) => sim.spawnHeir(sim.createHouse({ name: 'T' + given, given, faction, human: true }), { human: true });

test('raid times read from the server setting', () => {
  assert.deepEqual(parseRaidTimes('12:30,20:00'), TIMES);
  assert.deepEqual(parseRaidTimes(' 20:00 , 7:05,bad,25:00,12:30'), [425, 750, 1200]);
  assert.deepEqual(parseRaidTimes(undefined), []);
});

test('Raid Night falls at the set times, twice a day', () => {
  let w = raidWindow(at(11, 0), TIMES, 1200);
  assert.equal(w.on, false);
  assert.equal(w.next, at(12, 30));
  assert.equal(w.after, at(20, 0));
  w = raidWindow(at(12, 40), TIMES, 1200);
  assert.equal(w.on, true);
  assert.equal(w.end, at(12, 50));
  assert.equal(w.next, at(20, 0));
  w = raidWindow(at(23, 0), TIMES, 1200);
  assert.equal(w.next, at(12, 30, 1), 'tomorrow lunchtime');
  assert.equal(w.after, at(20, 0, 1));
});

test('the build-up, the rally, the night, and dawn with a result', () => {
  const { sim, clock } = setup(at(11, 0));
  const a = heir(sim, 'Ada', 'witch'), b = heir(sim, 'Bel', 'hunter');
  run(sim);
  assert.equal(sim.season.raid, false);
  let se = buildSnapshot(sim, a, newSession()).obj.se;
  assert.ok(Math.abs(se.rn[0] - 90 * 60) <= 2, 'an hour and a half to go');
  assert.ok(Math.abs(se.rn[1] - 9 * 3600) <= 2);
  assert.equal(se.rlen, 1200);
  // answer the rally
  assert.equal(sim.command(a, { c: 'rally', on: true }).ok, true);
  assert.deepEqual(rallyView(sim, a).slice(0, 3), [1, 0, 1]);
  assert.deepEqual(invData(sim, b).raid.rally.slice(0, 3), [1, 0, 0]);
  assert.deepEqual(invData(sim, b).raid.rally[3], [a.name]);
  // the hour before: the feed says so
  clock.t = at(11, 30, 0) + 10000;
  run(sim);
  assert.ok(sim.feed.some((l) => /falls in an hour\. 1 heir has answered the rally/.test(l.msg)), sim.feed.map((l) => l.msg).join(' | '));
  clock.t = at(12, 25) + 10000;
  run(sim);
  const ev = sim.takeEvents();
  assert.ok(ev.some((e) => e.e === 'raidsoon' && e.m === 5));
  // night falls
  clock.t = at(12, 30) + 1000;
  run(sim);
  sim.takeEvents();
  assert.equal(sim.season.raid, true);
  assert.equal(sim.season.raidN, 1);
  se = buildSnapshot(sim, a, newSession()).obj.se;
  assert.ok(Math.abs(se.rl - 20 * 60) <= 3, 'twenty minutes until dawn');
  assert.equal(sim.command(b, { c: 'rally', on: true }).ok, false, 'no rally once it has begun');
  sim.season.score.witch += 40;
  sim.season.score.hunter += 10;
  // dawn
  clock.t = at(12, 50) + 1000;
  run(sim);
  assert.equal(sim.season.raid, false);
  const last = sim.season.lastRaid;
  assert.equal(last.won, 'witch');
  assert.deepEqual(last.got, { witch: 40, hunter: 10 });
  assert.ok(sim.feed.some((l) => /^Dawn breaks\. The Witches took Raid Night, 40 to 10\./.test(l.msg)));
  assert.deepEqual(invData(sim, a).raid.last.got, { witch: 40, hunter: 10 });
  assert.equal(rallyView(sim, a)[0], 0, 'the next rally starts empty');
  se = buildSnapshot(sim, a, newSession()).obj.se;
  assert.ok(Math.abs(se.rl - (7 * 3600 + 10 * 60)) <= 3, 'next at 8 PM');
});

test('a restart keeps the rally and a Raid Night under way', () => {
  const { sim, clock } = setup(at(19, 30));
  const a = heir(sim, 'Ada', 'witch');
  run(sim);
  sim.command(a, { c: 'rally', on: true });
  const w1 = JSON.parse(JSON.stringify(worldState(sim)));
  const s2 = setup(clock.t).sim;
  restoreWorld(s2, w1);
  const a2 = heir(s2, 'Ada', 'witch');
  a2.house.id = a.house.id;
  assert.deepEqual(rallyView(s2, a2).slice(0, 3), [1, 0, 1]);
  // mid-raid
  clock.t = at(20, 5);
  run(sim);
  assert.equal(sim.season.raid, true);
  sim.season.score.hunter += 7;
  const w2 = JSON.parse(JSON.stringify(worldState(sim)));
  const s3 = setup(clock.t).sim;
  restoreWorld(s3, w2);
  assert.equal(s3.season.raid, true);
  assert.deepEqual(s3.season.raidBase, sim.season.raidBase);
  s3.season.score = { ...sim.season.score };
  run(s3);
  assert.equal(s3.season.raid, true, 'still night after the restart');
  s3.clock = () => at(20, 21);
  run(s3);
  assert.equal(s3.season.raid, false);
  assert.deepEqual(s3.season.lastRaid.got, { witch: 0, hunter: 7 });
});

test('offline play keeps Raid Night on its timer and has no rally', () => {
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 1 });
  const a = heir(sim, 'Ada', 'witch');
  assert.equal(sim.command(a, { c: 'rally', on: true }).ok, false);
  const snap = buildSnapshot(sim, a, newSession());
  assert.equal(snap.obj.se.rn, undefined);
  assert.equal(invData(sim, a).raid, null);
});

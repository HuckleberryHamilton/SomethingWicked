// The roll-up banners' standings and the House Well.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { buildSnapshot, invData, newSession } from '../shared/protocol.js';
import { standingFor, board } from '../shared/sim/standings.js';
import { BUCKETS, dayOf, wellState, keepsakes, msToRefill } from '../shared/sim/well.js';
import { DECOR } from '../shared/data/items.js';

const DAY = 86400000;
// noon on a fixed day, so a test never straddles a real midnight
const NOON = dayOf(Date.UTC(2026, 11, 12, 12)) * DAY + new Date(Date.UTC(2026, 11, 12, 12)).getTimezoneOffset() * 60000 + DAY / 2;

function setup() {
  const clock = { t: NOON };
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 1, clock: () => clock.t });
  return { sim, clock };
}
function heir(sim, name = 'Aric', faction = 'witch') {
  const h = sim.createHouse({ name: 'T' + name, given: name, faction, human: true });
  return sim.spawnHeir(h, { human: true });
}

test('standings rank this season\'s heirs by renown, with the ones just ahead and behind', () => {
  const { sim } = setup();
  const a = heir(sim, 'Ada'), b = heir(sim, 'Bel', 'hunter'), c = heir(sim, 'Cyr');
  a.ledger.peak = 10; b.ledger.peak = 6; c.ledger.peak = 2;
  sim._st = null;
  const st = standingFor(sim, b);
  assert.equal(st[0], 's');
  assert.equal(st[2], 2, 'second place');
  assert.equal(st[3], 3);
  assert.equal(st[4], a.ledger.heir, 'Ada is ahead');
  assert.equal(st[6], c.ledger.heir, 'Cyr is behind');
  assert.ok(st[5] > st[1] && st[1] > st[7]);
  // the leader has no one ahead, the last no one behind
  assert.equal(standingFor(sim, a)[4], '');
  assert.equal(standingFor(sim, c)[6], '');
});

test('the board is cached for a moment, then follows new renown', () => {
  const { sim } = setup();
  const a = heir(sim, 'Ada'), b = heir(sim, 'Bel');
  a.ledger.peak = 5; b.ledger.peak = 1;
  sim._st = null;
  assert.equal(standingFor(sim, b)[2], 2);
  b.ledger.peak = 20;
  assert.equal(standingFor(sim, b)[2], 2, 'not re-sorted on every snapshot');
  sim.time += 3;
  assert.equal(standingFor(sim, b)[2], 1);
});

test('Raid Night counts only renown gained since the raid began', () => {
  const { sim } = setup();
  const a = heir(sim, 'Ada'), b = heir(sim, 'Bel');
  a.ledger.peak = 20; b.ledger.peak = 2;
  sim.season.raid = true; sim.season.raidN = 1; sim._st = null;
  board(sim);
  assert.equal(standingFor(sim, a)[1], 0, 'a raid starts at zero');
  b.ledger.caps += 4; // four shrine caps: 12 renown
  sim.time += 3;
  const st = standingFor(sim, b);
  assert.equal(st[0], 'r');
  assert.equal(st[1], 12);
  assert.equal(st[2], 1, 'the low-level heir leads the raid');
  // the next raid starts fresh
  sim.season.raidN = 2; sim.time += 3;
  assert.equal(standingFor(sim, b)[1], 0);
});

test('every snapshot carries a standing line for the event banner', () => {
  const { sim } = setup();
  const p = heir(sim);
  const snap = buildSnapshot(sim, p, newSession());
  assert.equal(snap.obj.se.st.length, 8);
  assert.equal(snap.obj.se.st[2], 1);
});

test('the House Well: one bucket a day, each day in a row a better one', () => {
  const { sim, clock } = setup();
  const p = heir(sim);
  const h = p.house;
  const gold0 = h.stash.gold;
  assert.deepEqual(wellState(h, clock.t), { ready: true, step: 0, draws: 0, slip: 0 });
  assert.ok(sim.command(p, { c: 'well' }).ok);
  assert.equal(h.stash.gold, gold0 + BUCKETS[0].gold, 'the gift goes to the stash');
  const ev = sim.takeEvents().find((e) => e.e === 'well');
  assert.ok(ev && ev.to === p.id && ev.gift.step === 0 && ev.next === 1);
  const again = sim.command(p, { c: 'well' });
  assert.equal(again.ok, false, 'only once a day');
  assert.match(again.msg, /midnight/);
  assert.equal(invData(sim, p).house.well.r, false);
  assert.ok(invData(sim, p).house.well.in > 0);
  // the next day: bucket two
  clock.t += DAY;
  const herb0 = h.stash.res.herb || 0;
  assert.ok(sim.command(p, { c: 'well' }).ok);
  assert.equal(h.stash.res.herb, herb0 + 4);
  assert.equal(h.well.step, 2);
});

test('a missed day slips the rope back one bucket, never below the first', () => {
  const { sim, clock } = setup();
  const p = heir(sim);
  const h = p.house;
  for (let d = 0; d < 4; d++) { assert.ok(sim.command(p, { c: 'well' }).ok); clock.t += DAY; }
  assert.equal(h.well.step, 4);
  clock.t += DAY; // missed one day
  const st = wellState(h, clock.t);
  assert.equal(st.slip, 1);
  assert.equal(st.step, 3);
  clock.t += 20 * DAY; // gone for weeks
  assert.equal(wellState(h, clock.t).step, 0);
  assert.ok(sim.command(p, { c: 'well' }).ok);
});

test('the seventh bucket brings a keepsake for the home, then the rope starts over', () => {
  const { sim, clock } = setup();
  const p = heir(sim, 'Osk', 'hunter');
  const h = p.house;
  const renown0 = h.renown;
  for (let d = 0; d < 7; d++) { assert.ok(sim.command(p, { c: 'well' }).ok); clock.t += DAY; }
  assert.equal(h.renown, renown0 + 5);
  const keeps = Object.entries(h.stash.decor).filter(([, n]) => n > 0).map(([k]) => k);
  assert.equal(keeps.length, 1);
  assert.ok(!DECOR[keeps[0]].fac || DECOR[keeps[0]].fac === 'hunter', 'a keepsake of their own people');
  assert.equal(h.well.step, 0);
  assert.equal(h.well.draws, 7);
  for (const k of keepsakes('witch')) assert.ok(!DECOR[k].trophy && DECOR[k].fac !== 'hunter');
});

test('the well refills at midnight, and survives a save', () => {
  const { sim, clock } = setup();
  const p = heir(sim);
  sim.command(p, { c: 'well' });
  const left = msToRefill(clock.t);
  assert.ok(left > 0 && left <= DAY);
  clock.t += left - 1;
  assert.equal(wellState(p.house, clock.t).ready, false);
  clock.t += 2;
  assert.equal(wellState(p.house, clock.t).ready, true);
  const saved = JSON.parse(JSON.stringify(p.house));
  assert.deepEqual(saved.well, p.house.well);
});

test('bots never draw from the well', () => {
  const sim = new Sim({ seed: 7, bots: 2, rngSeed: 1 });
  const bot = [...sim.players].find((p) => p.bot);
  assert.ok(bot);
  assert.equal(sim.command(bot, { c: 'well' }).ok, false);
});

test('the standing banner says how to climb, the deed that passes the heir ahead first', async () => {
  const { climbTips } = await import('../shared/sim/standings.js');
  const season = climbTips(false, 'witch', 0);
  assert.equal(season[0][0], 'Slay the Gorb Mother');
  assert.ok(season.some(([t]) => t === 'Beat a Hunter'));
  // two behind: a shrine (+3) is the smallest deed that passes them
  assert.equal(climbTips(false, 'witch', 2)[0][0], 'Take a shrine');
  assert.equal(climbTips(false, 'hunter', 5)[0][0], 'Beat a Witch');
  // on Raid Night only that night's deeds are offered, and it says so
  const raid = climbTips(true, 'witch', 0);
  assert.ok(raid.some(([t]) => /tonight/.test(t)));
  assert.ok(!raid.some(([t]) => /level|Gorb/.test(t)));
  assert.equal(climbTips(true, 'witch', 40)[0][0], 'Breach their bastion');
});

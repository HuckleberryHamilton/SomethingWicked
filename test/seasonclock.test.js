// Seasons on the calendar: each numbered Season is one part of the valley's
// week-long year, and a live valley saved under 12-hour seasons carries on.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../server/store.js';
import { Shard } from '../server/shard.js';
import { Accounts } from '../server/auth.js';
import { PROTOCOL, buildSnapshot, newSession } from '../shared/protocol.js';
import { Sim } from '../shared/sim/sim.js';
import { CALENDAR } from '../shared/constants.js';
import { calendarAt } from '../shared/sim/calendar.js';
import { seasonLabel } from '../client/ui/hud.js';
import { unpacker } from './unpack.js';

const FX = JSON.parse(readFileSync(new URL('./fixtures/save-rev5.json', import.meta.url), 'utf8'));
const PASS = 'hexfire9';
const COST = { N: 1024, r: 8, p: 1 };
const DAY = 86400000;
const quiet = () => {};
const temps = [];
after(() => { for (const d of temps) { try { rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* left for the OS */ } } });

/** Noon (local) of calendar day d (0 = first day of year 1). */
const noonOf = (d) => {
  const guess = (CALENDAR.epochDay + d) * DAY + DAY / 2;
  return guess + new Date(guess).getTimezoneOffset() * 60000;
};
const SEASON = { calendar: true, length: 720 * 60, firstRaid: 20 * 60, raidEvery: 45 * 60, raidLength: 600 };
const run = (sim, n = 40) => { for (let i = 0; i < n; i++) { sim.step(); sim.takeEvents(); } };

test('a calendar season ends when its part of the year does, and the next heirs begin', () => {
  const clock = { t: noonOf(7) }; // year 2, spring day 1
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 1, clock: () => clock.t, season: SEASON });
  assert.equal(sim.season.name, 'Spring, year 2');
  assert.equal(sim.xpRate(), 0.1, 'XP paces as the 12-hour seasons did');
  const h = sim.createHouse({ name: 'TAda', given: 'Ada', faction: 'witch', human: true });
  const p = sim.spawnHeir(h, { human: true });
  const first = p.ledger.heir;
  // the next day is still spring: nothing ends
  clock.t = noonOf(8);
  run(sim);
  assert.equal(sim.season.n, 1);
  let snap = buildSnapshot(sim, p, newSession());
  assert.equal(snap.obj.se.cm, 1);
  assert.ok(Math.abs(snap.obj.se.left - 12 * 3600) <= 3600, 'ends at midnight');
  assert.equal(seasonLabel(snap.obj.se), 'Spring');
  // summer comes: the season ends, Ada's heir retires, the next takes up the line
  clock.t = noonOf(9);
  run(sim);
  assert.equal(sim.season.n, 2);
  assert.equal(sim.season.name, 'Summer, year 2');
  assert.ok(sim.memorial.some((r) => r.heir === first && r.status === 'retired'));
  const now = [...sim.players].find((o) => o.house === h && !o.dead);
  assert.ok(now && now.ledger.heir !== first, 'a new heir');
  const lines = sim.feed.filter((l) => l.kind === 'season').map((l) => l.msg);
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^Season 1 ends/);
  assert.match(lines[1], /Summer/);
  snap = buildSnapshot(sim, now, newSession());
  assert.equal(snap.obj.se.n, 2);
});

test('a long freeze winter is one three-day season', () => {
  const clock = { t: noonOf(14 + 4) }; // year 3 is a long freeze: winter is days 5 to 7
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 1, clock: () => clock.t, season: SEASON });
  assert.equal(sim.calendar.freeze, true);
  assert.equal(sim.season.ck, 'winter');
  for (const d of [19, 20]) { clock.t = noonOf(d); run(sim); }
  assert.equal(sim.season.n, 1, 'still the same winter');
  const se = buildSnapshot(sim, sim.spawnHeir(sim.createHouse({ name: 'TBel', given: 'Bel', faction: 'hunter', human: true }), { human: true }), newSession()).obj.se;
  assert.equal(seasonLabel(se), 'Long freeze');
  clock.t = noonOf(21); // year 4, spring
  run(sim);
  assert.equal(sim.season.n, 2);
  assert.equal(sim.season.name, 'Spring, year 4');
});

test('offline play keeps fixed seasons', () => {
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 1, clock: () => noonOf(3) });
  assert.equal(sim.seasonCfg.calendar, false);
  assert.equal(sim.season.ck, '');
  assert.equal(seasonLabel({ n: 3, cm: 0, cal: [1, 'summer', 2, 2, 0, 9, 'autumn'] }), 'Season 3');
});

/** A json store in a temp folder, holding the frozen rev5 save as the live server left it. */
async function liveStore() {
  const dir = mkdtempSync(path.join(tmpdir(), 'wh-seasonclock-'));
  temps.push(dir);
  writeFileSync(path.join(dir, 'meta.json'), '{}');
  const store = await openStore(dir);
  const fx = structuredClone(FX);
  store.saveHouse(fx.house, fx.heir);
  store.setMeta('player:' + fx.player, fx.house.token);
  store.setMeta('season', { ...fx.season, n: 4 });
  fx.heir.season = 4;
  store.saveHouse(fx.house, fx.heir);
  await new Accounts(store, { cost: COST }).create(fx.player, PASS);
  return { store, fx };
}
function fakeConn() {
  const on = {}, open = unpacker();
  return {
    open: true, ip: '203.0.113.9', backlog: 0, sent: [],
    send(s) { this.sent.push(open(s)); },
    close(code) { if (!this.open) return; this.open = false; this.code = code; on.close?.(); },
    on(ev, fn) { on[ev] = fn; },
    say(m) { on.message(JSON.stringify(m)); },
  };
}
async function enter(shard, t) {
  const conn = fakeConn();
  t.after(() => conn.close(1000));
  shard.onConn(conn);
  conn.say({ t: 'hello', v: PROTOCOL, player: 'Morwen', pass: PASS });
  for (let i = 0; i < 400 && !conn.sent.some((m) => m.t === 'welcome'); i++) await new Promise((r) => setTimeout(r, 5));
  const w = conn.sent.find((m) => m.t === 'welcome');
  assert.ok(w, 'welcomed');
  return shard.sim.ents.get(w.you);
}

test('the 12-hour season running at the update carries on to the end of its part of the year, and no one is wiped', async (t) => {
  const { store, fx } = await liveStore();
  const clock = { t: noonOf(6) }; // winter, year 1
  const shard = new Shard({ store, seed: 20261204, bots: 0, season: SEASON, log: quiet, authCost: COST, clock: () => clock.t });
  const sim = shard.sim;
  assert.equal(sim.season.n, 4, 'still Season 4');
  assert.deepEqual(sim.season.score, fx.season.score, 'its score kept');
  assert.equal(sim.season.ck, 'winter');
  assert.equal(sim.season.name, 'Winter, year 1');
  const p = await enter(shard, t);
  assert.equal(p.ledger.heir, fx.heir.ledger.heir, 'the same heir, not retired');
  assert.equal(p.house.gen, fx.house.gen);
  shard.saveAll();
  assert.deepEqual(store.getMeta('season').cal, [1, 'winter']);
  assert.equal(store.getMeta('season').name, 'Winter, year 1');
  // midnight: spring of year 2 is Season 5, and Morwen's next heir takes up the line
  clock.t = noonOf(7);
  run(sim);
  assert.equal(sim.season.n, 5);
  assert.ok(sim.memorial.some((r) => r.heir === fx.heir.ledger.heir && r.status === 'retired'));
  assert.equal(p.house.gen, fx.house.gen + 1);
  shard.saveAll();
  assert.deepEqual(store.getMeta('season').cal, [2, 'spring']);
});

test('a season saved before the server slept through the turn ends on waking', async () => {
  const { store } = await liveStore();
  store.setMeta('season', { n: 6, name: 'Spring, year 2', elapsed: 9000, score: { witch: 3, hunter: 9 }, nextRaidIn: 200, cal: [2, 'spring'] });
  const clock = { t: noonOf(7 + 2) }; // summer of year 2
  const shard = new Shard({ store, seed: 20261204, bots: 0, season: SEASON, log: quiet, authCost: COST, clock: () => clock.t });
  const sim = shard.sim;
  assert.equal(sim.season.n, 6);
  assert.equal(sim.season.name, 'Spring, year 2', 'its own name until it closes');
  run(sim, 2);
  assert.equal(sim.season.n, 7);
  assert.equal(sim.season.name, 'Summer, year 2');
  assert.equal(sim.lastSeason.n, 6);
  assert.equal(sim.lastSeason.winner, 'hunter');
  assert.equal(calendarAt(clock.t).k, 'summer');
});

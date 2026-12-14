// Daily events: what each day draws, how heirs score, the boards, and that
// the day's boards survive a save, a restart and midnight.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Sim } from '../shared/sim/sim.js';
import { buildSnapshot, newSession, answerQuery } from '../shared/protocol.js';
import { drawEvents, today, boards, dailyLine, dailyView, dailyState, restoreDaily, onKill, onGather, onDelve, onLair, onPk, firstName, DAILY_KINDS, DAILY_TOP, cullTargets, closeDay, ribbonsOf, RECORD_TOP } from '../shared/sim/daily.js';
import { invData, slotSummary } from '../shared/protocol.js';
import { ribbonChip, ribbonWords, heirCard } from '../client/ui/roster.js';
import { dayOf } from '../shared/sim/well.js';
import { MONSTERS } from '../shared/data/monsters.js';
import { openStore } from '../server/store.js';
import { Shard } from '../server/shard.js';

const DAY = 86400000;
// noon on a fixed day, so a test never straddles a real midnight
const NOON = dayOf(Date.UTC(2026, 11, 12, 12)) * DAY + new Date(Date.UTC(2026, 11, 12, 12)).getTimezoneOffset() * 60000 + DAY / 2;

const temps = [];
after(() => { for (const d of temps) { try { rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* left for the OS */ } } });

function setup() {
  const clock = { t: NOON };
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 1, clock: () => clock.t });
  return { sim, clock };
}
function heir(sim, name = 'Aric', faction = 'witch', look = 0) {
  const h = sim.createHouse({ name: 'T' + name, given: name, faction, human: true, look });
  return sim.spawnHeir(h, { human: true });
}
/** Today's event of a kind, forced in for a test. */
function force(sim, i, k, a = null) {
  const D = today(sim);
  D.evs[i] = { id: `${D.day}.${i}`, k, a, rows: new Map() };
  D.dirty = true;
  return D.evs[i];
}
const mob = (type, extra = {}) => ({ type, level: 4, ...extra });

test('each day draws a hunt, a gathering, a delve event and one more, the same in every shard', () => {
  const { sim } = setup();
  const d = dayOf(NOON);
  const a = drawEvents(d, 7, sim.world), b = drawEvents(d, 7, sim.world);
  assert.deepEqual(a, b, 'same day, same valley, same events');
  assert.equal(a.length, 4);
  assert.deepEqual(a.slice(0, 3).map((e) => DAILY_KINDS[e.k].cat), ['hunt', 'gather', 'delve']);
  assert.ok(['lair', 'feud'].includes(DAILY_KINDS[a[3].k].cat));
  // over a few weeks the days differ, and every kind turns up
  const seen = new Set();
  let same = 0;
  for (let i = 1; i < 60; i++) {
    const e = drawEvents(d + i, 7, sim.world);
    for (const x of e) seen.add(x.k);
    if (JSON.stringify(e.map((x) => [x.k, x.a])) === JSON.stringify(a.map((x) => [x.k, x.a]))) same++;
  }
  assert.ok(same < 6, 'days are not all alike');
  for (const k of Object.keys(DAILY_KINDS)) assert.ok(seen.has(k), `${k} turns up`);
  // a cull only names monsters that are common out in the valley
  for (const t of cullTargets(sim.world)) { assert.ok(MONSTERS[t]); assert.notEqual(MONSTERS[t].family, 'boss'); }
});

test('heirs score in the events their deeds fit, and the board ranks them', () => {
  const { sim } = setup();
  const a = heir(sim, 'Ada'), b = heir(sim, 'Bel', 'hunter', 2), c = heir(sim, 'Cyr');
  const cull = force(sim, 0, 'cull', 'gorb');
  const crop = force(sim, 1, 'harvest', 'herb');
  const below = force(sim, 2, 'crawl', 'crypt');
  const feud = force(sim, 3, 'feud');
  onKill(sim, a, mob('gorb')); onKill(sim, a, mob('gorb')); onKill(sim, a, mob('ashwolf'));
  onKill(sim, b, mob('gorb'));
  onKill(sim, c, mob('gorb', { summoned: true })); // a summoned add is worth nothing
  onKill(sim, c, mob('gorb', { ally: { ownerId: 1 } })); // nor is someone's creature
  onGather(sim, b, 'herb', 3); onGather(sim, c, 'herb', 2); onGather(sim, a, 'timber', 4);
  onKill(sim, c, mob('skeleton', { inst: 1 })); // below ground
  onDelve(sim, b, { kind: 'cave' }); onDelve(sim, c, { kind: 'crypt' });
  b.level = 5; a.level = 8;
  onPk(sim, b, a); // a higher heir beaten is worth more
  c.level = 1;
  onPk(sim, c, b);
  const B = boards(sim);
  const names = (i) => B[i].rows.map((r) => [r.n, r.s]);
  assert.deepEqual(names(0), [['Ada', 2], ['Bel', 1]]);
  assert.deepEqual(names(1), [['Bel', 3], ['Cyr', 2]]);
  assert.deepEqual(names(2), [['Cyr', 26], ['Bel', 10]]);
  assert.deepEqual(names(3), [['Cyr', 9], ['Bel', 8]], 'Cyr (level 1) beat Bel (level 5): 5 + 4');
  void cull; void crop; void below; void feud;
  // the banner's line: name, score, place, of, group
  const line = dailyLine(sim, a);
  assert.deepEqual(line.ev[0], ['Gorb Cull', 2, 1, 2, 'hunt']);
  assert.deepEqual(line.ev[1].slice(1, 4), [0, 0, 2], 'not on the gathering board');
  assert.ok(line.in > 0 && line.in <= DAY);
});

test('big game, lair breaking and down below score by what was slain and where', () => {
  const { sim } = setup();
  const a = heir(sim, 'Ada');
  force(sim, 0, 'biggame');
  force(sim, 2, 'below');
  force(sim, 3, 'lairs');
  onKill(sim, a, mob('gorb', { level: 6 }));
  onKill(sim, a, mob('broodkeeper', { level: 5, keeper: true, lairId: 3 }));
  onKill(sim, a, mob('gorblet', { level: 2, inst: 4 }));
  onLair(sim, a);
  onDelve(sim, a, { kind: 'mine' });
  const B = boards(sim);
  assert.equal(B[0].rows[0].s, 6 + 10 + 2);
  assert.equal(B[2].rows[0].s, 1 + 10);
  assert.equal(B[3].rows[0].s, 1 + 10);
});

test('the ranking view shows first names and portraits, the top ten, and your own row below them', () => {
  const { sim } = setup();
  const heirs = [];
  for (let i = 0; i < 14; i++) heirs.push(heir(sim, 'H' + String.fromCharCode(97 + i), i % 2 ? 'hunter' : 'witch', i % 4));
  force(sim, 0, 'cull', 'gorb');
  heirs.forEach((p, i) => { for (let k = 0; k < 20 - i; k++) onKill(sim, p, mob('gorb')); });
  const last = heirs[13];
  const v = /** @type {any} */ (answerQuery(sim, last, 'daily'));
  assert.equal(v.q, 'daily');
  const ev = v.evs[0];
  assert.equal(ev.name, 'Gorb Cull');
  assert.equal(ev.top.length, DAILY_TOP);
  assert.deepEqual(ev.top[0], { p: 1, n: 'Ha', f: 'witch', lk: 0, s: 20, b: undefined, t: undefined });
  assert.equal(ev.me.p, 14);
  assert.equal(ev.me.you, true);
  assert.equal(ev.of, 14);
  // first names and looks only: no House token, account, player name or House id in what goes out
  const json = JSON.stringify(v);
  for (const p of heirs) { assert.ok(!json.includes(p.house.token)); assert.ok(!json.includes(p.house.id)); }
  assert.equal(firstName(heirs[0]), 'Ha');
  // the view of someone with nothing yet
  const fresh = heir(sim, 'Zed');
  assert.equal(dailyView(sim, fresh).evs[0].me, null);
});

test('the snapshot carries your line when it changes, not every time', () => {
  const { sim } = setup();
  const a = heir(sim, 'Ada');
  force(sim, 0, 'cull', 'gorb');
  const s = newSession();
  const got = [];
  for (let i = 0; i < 6; i++) got.push(buildSnapshot(sim, a, s, []).dy);
  const sent = got.filter(Boolean);
  assert.equal(sent.length, 1, 'once, then quiet while nothing changes');
  assert.equal(sent[0].ev.length, 4);
  onKill(sim, a, mob('gorb'));
  sim.time += 2;
  const next = [buildSnapshot(sim, a, s, []).dy, buildSnapshot(sim, a, s, []).dy].find(Boolean);
  assert.ok(next, 'sent again once you scored');
  assert.equal(next.ev[0][1], 1);
  assert.equal(next.ev[0][2], 1);
});

test('midnight brings new events and names yesterday’s winners', () => {
  const { sim, clock } = setup();
  const a = heir(sim, 'Ada');
  const D0 = today(sim);
  force(sim, 0, 'cull', 'gorb');
  onKill(sim, a, mob('gorb')); onKill(sim, a, mob('gorb'));
  clock.t += DAY;
  for (let i = 0; i < 20; i++) sim.step();
  const D1 = today(sim);
  assert.equal(D1.day, D0.day + 1);
  assert.ok(D1.evs.every((e) => e.rows.size === 0), 'a fresh board');
  assert.equal(sim.dailyPrev.evs[0].name, 'Gorb Cull');
  assert.deepEqual(sim.dailyPrev.evs[0].top[0].n, 'Ada');
  assert.ok(sim.feed.some((l) => l.msg.includes('Ada won yesterday’s Gorb Cull')));
  assert.equal(dailyView(sim, a).prev.evs[0].top[0].s, 2);
});

test('the day’s boards survive a save, and a save from yesterday keeps only its winners', () => {
  const { sim, clock } = setup();
  const a = heir(sim, 'Ada'), b = heir(sim, 'Bel', 'hunter', 3);
  const cull = today(sim).evs[0];
  // score in whatever today drew, through the hooks the sim calls
  for (const e of today(sim).evs) {
    e.rows.set(a.house.id, { n: 'Ada', f: 'witch', lk: 0, s: 7, b: false });
    e.rows.set(b.house.id, { n: 'Bel', f: 'hunter', lk: 3, s: 4, b: false });
  }
  today(sim).dirty = true;
  const saved = JSON.parse(JSON.stringify(dailyState(sim)));

  // the same day, after a restart: the boards come back as they were
  const again = new Sim({ seed: 7, bots: 0, rngSeed: 2, clock: () => clock.t });
  restoreDaily(again, saved);
  const B = boards(again);
  assert.equal(B[0].e.k, cull.k);
  assert.deepEqual(B[0].rows.map((r) => [r.key, r.n, r.f, r.lk, r.s]), [[a.house.id, 'Ada', 'witch', 0, 7], [b.house.id, 'Bel', 'hunter', 3, 4]]);

  // the next day: new events, and yesterday's winners from the save
  const tomorrow = new Sim({ seed: 7, bots: 0, rngSeed: 3, clock: () => clock.t + DAY });
  restoreDaily(tomorrow, saved);
  assert.ok(boards(tomorrow).every((x) => x.rows.length === 0));
  assert.equal(tomorrow.dailyPrev.evs.length, 4);
  assert.equal(tomorrow.dailyPrev.evs[0].top[0].n, 'Ada');

  // a week-old save brings nothing back
  const later = new Sim({ seed: 7, bots: 0, rngSeed: 4, clock: () => clock.t + 7 * DAY });
  restoreDaily(later, { ...saved, prev: null });
  assert.equal(later.dailyPrev, null);
  assert.ok(boards(later).every((x) => x.rows.length === 0));
});

test('a broken or hostile daily save is skipped, never trusted', () => {
  const { sim } = setup();
  const d = dayOf(NOON);
  for (const bad of [null, 5, 'x', [], { day: d }, { day: d, evs: 'no' }, { day: d, evs: [{ id: `${d}.0`, k: 'nope', rows: [] }] }]) {
    const s = new Sim({ seed: 7, bots: 0, rngSeed: 1, clock: () => NOON });
    assert.doesNotThrow(() => restoreDaily(s, bad));
    assert.ok(boards(s).every((x) => x.rows.length === 0));
  }
  const id = today(sim).evs[0].id, k = today(sim).evs[0].k;
  const s = new Sim({ seed: 7, bots: 0, rngSeed: 1, clock: () => NOON });
  restoreDaily(s, { day: d, evs: [{ id, k, rows: [['h1', 'A'.repeat(200), 'hunter', 2, 5], ['h2', 'Bo', 'elf', -3, 9], ['h3', 'Cy', 'witch', 0, -4], [7, 'X', 'witch', 0, 3], 'junk', ['h4', 'Di', 'witch', 0, 'lots']] }], prev: { day: d - 1, evs: [{ name: 5, top: [{ n: '<b>', s: 'x' }] }] } });
  const rows = boards(s)[0].rows;
  assert.deepEqual(rows.map((r) => [r.key, r.n.length, r.f, r.lk, r.s]), [['h2', 2, 'witch', 0, 9], ['h1', 24, 'hunter', 2, 5]]);
  assert.equal(s.dailyPrev.evs[0].name, '');
  assert.equal(s.dailyPrev.evs[0].top[0].s, 0);
});

test('a shard saves the day’s boards and a restart on the same day keeps them', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sw-daily-'));
  temps.push(dir);
  const quiet = () => {};
  const store = await openStore(dir);
  const shard = new Shard({ store, seed: 20261204, bots: 0, season: { length: 720 * 60 }, log: quiet });
  const sim = shard.sim;
  const h = sim.createHouse({ name: 'Wychwood', given: 'Piggy', faction: 'witch', human: true });
  const p = sim.spawnHeir(h, { human: true });
  const day = dayOf(Date.now());
  for (const e of today(sim).evs) e.rows.set(h.id, { n: firstName(p), f: 'witch', lk: 0, s: 12, b: false });
  today(sim).dirty = true;
  shard.saveAll();
  store.close();

  const store2 = await openStore(dir);
  const shard2 = new Shard({ store: store2, seed: 20261204, bots: 0, season: { length: 720 * 60 }, log: quiet });
  if (dayOf(Date.now()) === day) {
    const B = boards(shard2.sim);
    assert.ok(B.every((x) => x.rows[0]?.n === 'Piggy' && x.rows[0].s === 12), 'the boards came back');
  } else {
    assert.equal(shard2.sim.dailyPrev.evs[0].top[0].n, 'Piggy', 'midnight passed: yesterday’s winner');
  }
  store2.close();
});

/** Fill today's first event with heirs and their scores (highest first). */
function fillBoard(sim, rows) {
  const e = today(sim).evs[0];
  for (const [p, sc] of rows) e.rows.set(p.house.id, { n: firstName(p), f: p.faction, lk: p.house.look ?? 0, s: sc, b: !!p.bot });
  today(sim).dirty = true;
  return e;
}

test('midnight writes the day down for good and gives the top three ribbons, once', () => {
  const { sim, clock } = setup();
  const [a, b, c, d] = ['Ada', 'Bel', 'Cyr', 'Dov'].map((n) => heir(sim, n));
  const bot = heir(sim, 'Bot');
  bot.bot = true;
  fillBoard(sim, [[bot, 99], [a, 9], [b, 7], [c, 5], [d, 3]]);
  const day = today(sim).day;
  sim.takeEvents();
  clock.t += DAY;
  for (let i = 0; i < 20; i++) sim.step();
  // the record went out for the shard to keep, and reached no one
  const recs = sim.takeEvents().filter((e) => e.e === 'daily_day');
  assert.equal(recs.length, 1);
  assert.equal(recs[0].to, -1);
  const rec = recs[0].record;
  assert.equal(rec.day, day);
  assert.equal(rec.evs.length, 4);
  assert.deepEqual(rec.evs[0].rows.map((r) => [r[1], r[4], r[5], r[6]]), [['Bot', 99, 1, 1], ['Ada', 9, 2, 0], ['Bel', 7, 3, 0], ['Cyr', 5, 4, 0], ['Dov', 3, 5, 0]]);
  assert.equal(rec.evs[0].rows[1][0], a.house.id, 'each row names its House, for paying out later');
  assert.ok(!JSON.stringify(rec).includes('token'));
  // bots win nothing, so the top three heirs by place get second and third
  assert.equal(ribbonsOf(sim, bot.house.id), undefined);
  assert.deepEqual(ribbonsOf(sim, a.house.id), [0, 1, 0]);
  assert.deepEqual(ribbonsOf(sim, b.house.id), [0, 0, 1]);
  assert.equal(ribbonsOf(sim, c.house.id), undefined, 'fourth wins nothing');
  assert.deepEqual(sim.dailyTally.h[a.house.id].c[DAILY_KINDS[rec.evs[0].k].cat], [0, 1, 0]);
  // closing the same day again (a restart) never pays twice
  closeDay(sim, { day, evs: [{ id: `${day}.0`, k: rec.evs[0].k, a: rec.evs[0].a, rows: new Map([[a.house.id, { n: 'Ada', f: 'witch', lk: 0, s: 50, b: false }]]) }] });
  assert.deepEqual(ribbonsOf(sim, a.house.id), [0, 1, 0]);
  // the ranking view shows each row's ribbons and your own
  fillBoard(sim, [[a, 4], [d, 2]]);
  const v = dailyView(sim, a);
  assert.deepEqual(v.mine, [0, 1, 0]);
  assert.deepEqual(v.evs[0].top[0].t, [0, 1, 0]);
  assert.equal(v.evs[0].top[1].t, undefined);
});

test('the permanent record keeps the top ten and every heir, but not a crowd of bots', () => {
  const { sim } = setup();
  const e = today(sim).evs[0];
  for (let i = 0; i < 40; i++) e.rows.set('bot' + i, { n: 'B' + i, f: 'witch', lk: 0, s: 100 + i, b: true });
  const me = heir(sim, 'Ada');
  e.rows.set(me.house.id, { n: 'Ada', f: 'witch', lk: 0, s: 1, b: false });
  const rec = closeDay(sim, today(sim));
  const rows = rec.evs[0].rows;
  assert.equal(rows.length, RECORD_TOP + 1);
  assert.deepEqual(rows.at(-1).slice(1, 7), ['Ada', 'witch', 0, 1, 41, 0], 'your own place is kept, however low');
});

test('ribbons survive a save, a restart and a stale save closed late, without counting twice', () => {
  const { sim, clock } = setup();
  const a = heir(sim, 'Ada');
  fillBoard(sim, [[a, 5]]);
  clock.t += DAY;
  for (let i = 0; i < 20; i++) sim.step();
  assert.deepEqual(ribbonsOf(sim, a.house.id), [1, 0, 0]);
  fillBoard(sim, [[a, 3]]);
  const saved = JSON.parse(JSON.stringify(dailyState(sim)));
  assert.deepEqual(saved.tally.h[a.house.id].r, [1, 0, 0]);

  // a restart the same day: the tally is back, today's board too
  const same = new Sim({ seed: 7, bots: 0, rngSeed: 2, clock: () => clock.t });
  restoreDaily(same, saved);
  assert.deepEqual(ribbonsOf(same, a.house.id), [1, 0, 0]);

  // the server slept through midnight: the saved day is closed on waking
  const next = new Sim({ seed: 7, bots: 0, rngSeed: 3, clock: () => clock.t + DAY });
  restoreDaily(next, saved);
  assert.deepEqual(ribbonsOf(next, a.house.id), [2, 0, 0]);
  assert.equal(next.takeEvents().filter((e) => e.e === 'daily_day').length, 1, 'and written down');
  // restored from that older save once more, it still counts once
  const again = new Sim({ seed: 7, bots: 0, rngSeed: 4, clock: () => clock.t + DAY });
  restoreDaily(again, JSON.parse(JSON.stringify(dailyState(next))));
  assert.deepEqual(ribbonsOf(again, a.house.id), [2, 0, 0]);

  // a save from before ribbons (no tally) still loads, with none
  const old = new Sim({ seed: 7, bots: 0, rngSeed: 5, clock: () => clock.t });
  const { tally, ...before } = saved;
  restoreDaily(old, before);
  assert.equal(ribbonsOf(old, a.house.id), undefined);
  assert.ok(boards(old)[0].rows.length === 1);
  // a hostile tally is cleaned
  const bad = new Sim({ seed: 7, bots: 0, rngSeed: 6, clock: () => clock.t });
  restoreDaily(bad, { ...saved, tally: { last: 'x', h: { [a.house.id]: { r: [2, -5, 'x'], c: { hunt: [1, 0, 0], evil: [9] } }, junk: 5 } } });
  assert.deepEqual(ribbonsOf(bad, a.house.id), [2, 0, 0]);
  assert.equal(bad.dailyTally.last, -1);
  assert.deepEqual(Object.keys(bad.dailyTally.h[a.house.id].c), ['hunt']);
});

test('ribbons show wherever heirs see each other: party, kin nearby, your own House and the login slots', () => {
  const { sim, clock } = setup();
  const a = heir(sim, 'Ada'), b = heir(sim, 'Bel');
  b.x = a.x + 2; b.z = a.z;
  fillBoard(sim, [[b, 5], [a, 2]]);
  clock.t += DAY;
  for (let i = 0; i < 20; i++) sim.step();
  const near = answerQuery(sim, a, 'nearby').list.find((o) => o.n === b.name);
  assert.deepEqual(near.dt, [1, 0, 0]);
  assert.deepEqual(invData(sim, a).house.dt, [0, 1, 0]);
  assert.deepEqual(slotSummary(1, b.house, b, null, ribbonsOf(sim, b.house.id)).dt, [1, 0, 0]);
  assert.equal(slotSummary(1, b.house, b).dt, undefined, 'none without ribbons');
  // and the card draws it in plain words
  assert.equal(ribbonWords([2, 0, 1]), '2 firsts, 1 third');
  assert.equal(ribbonChip(null), '');
  assert.equal(ribbonChip([0, 0, 0]), '');
  assert.match(heirCard({ name: 'Bel', faction: 'witch', level: 3, ribbons: [1, 0, 0] }), /hc-rib.*Daily event ribbons: 1 first/s);
});

test('a shard keeps each closed day in its store for good', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sw-daily-'));
  temps.push(dir);
  const quiet = () => {};
  const store = await openStore(dir);
  const shard = new Shard({ store, seed: 20261204, bots: 0, season: { length: 720 * 60 }, log: quiet });
  const sim = shard.sim;
  const h = sim.createHouse({ name: 'Wychwood', given: 'Piggy', faction: 'witch', human: true });
  const p = sim.spawnHeir(h, { human: true });
  const D = today(sim);
  D.evs[0].rows.set(h.id, { n: firstName(p), f: 'witch', lk: 0, s: 12, b: false });
  closeDay(sim, { ...D, day: D.day - 1 });
  shard.tick();
  shard.saveAll();
  const rec = store.getMeta('dailyday:' + (D.day - 1));
  assert.equal(rec.evs[0].rows[0][1], 'Piggy');
  assert.equal(rec.evs[0].rows[0][5], 1);
  store.close();
  const store2 = await openStore(dir);
  const shard2 = new Shard({ store: store2, seed: 20261204, bots: 0, season: { length: 720 * 60 }, log: quiet });
  assert.deepEqual(ribbonsOf(shard2.sim, h.id), [1, 0, 0], 'the tally came back after a restart');
  assert.equal(store2.getMeta('dailyday:' + (D.day - 1)).day, D.day - 1);
  store2.close();
});

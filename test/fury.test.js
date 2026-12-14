// Wrath and Zeal: the second ribbon on the vial. It fills from blows landed,
// kills and hits taken, wakes at level 5, cools when the fighting stops, and
// once full unleashes twenty seconds of mayhem (thirty in the blaze of glory).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { damage } from '../shared/sim/combat.js';
import * as fury from '../shared/sim/fury.js';
import { epitaph } from '../shared/sim/lineage.js';
import { buildSnapshot, newSession, F } from '../shared/protocol.js';

const quiet = () => new Sim({ seed: 7, bots: 0, rngSeed: 1 });
function heir(sim, faction = 'witch', level = 10) {
  const h = sim.createHouse({ name: 'Test', given: 'Aric', faction, human: true });
  const p = sim.spawnHeir(h, { human: true });
  p.level = level;
  return p;
}
/** Monsters parked near the heir, out in the frontier where nothing is warded. */
function foesNear(sim, p, n = 1, spread = 2) {
  p.x = 0; p.z = -200; p.rel = 1;
  const ms = [...sim.monsters].filter((x) => !x.boss && !x.owners && !x.ally && !x.dead).slice(0, n);
  ms.forEach((m, i) => {
    m.x = p.x + (i - (n - 1) / 2) * spread; m.z = p.z + 3; m.hp = m.maxHp = 5000; m.armor = 0;
    m.home = { x: m.x, z: m.z };
  });
  sim.wake = null;
  sim.step(); sim.step(); sim.takeEvents();
  return ms;
}
const bolts = (sim, p) => [...sim.projs].filter((pr) => pr.owner === p).length;

test('the ribbon fills from blows landed, kills and hits taken', () => {
  const sim = quiet();
  const p = heir(sim);
  const [m] = foesNear(sim, p);
  p.fury = 0;
  damage(sim, p, m, 10, { raw: true });
  assert.equal(p.fury, fury.GAIN.hit);
  damage(sim, p, m, 10, { raw: true, crit: true });
  assert.ok(Math.abs(p.fury - (fury.GAIN.hit * 2 + fury.GAIN.crit)) < 1e-9);
  const before = p.fury;
  damage(sim, p, m, m.hp + 10, { raw: true });
  assert.ok(m.dead);
  assert.ok(Math.abs(p.fury - (before + fury.GAIN.hit + fury.GAIN.kill)) < 1e-9);
  // taking half a health bar of hits fills a tenth of it
  const was = p.fury;
  const [m2] = foesNear(sim, p);
  p.iframes = 0;
  damage(sim, m2, p, p.maxHp * 0.5, { raw: true });
  assert.ok(Math.abs(p.fury - (was + fury.GAIN.taken / 2)) < 0.5, `${p.fury}`);
  // rot does not count
  const dot = p.fury;
  damage(sim, p, m2, 10, { raw: true, dot: true });
  assert.equal(p.fury, dot);
});

test('the ribbon sleeps until level 5, and the snapshot leaves it out until then', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 4);
  const [m] = foesNear(sim, p);
  damage(sim, p, m, 10, { raw: true });
  assert.equal(p.fury, 0);
  assert.equal(buildSnapshot(sim, p, newSession(), []).me.fu, undefined);
  p.level = 5;
  damage(sim, p, m, 10, { raw: true });
  assert.ok(p.fury > 0);
  assert.equal(buildSnapshot(sim, p, newSession(), []).me.fu, Math.floor(p.fury));
});

test('it unleashes only when full, then burns for twenty seconds and fills no more', () => {
  const sim = quiet();
  const p = heir(sim);
  const [m] = foesNear(sim, p);
  p.fury = 99;
  sim.setInput(p, { fury: 1 });
  sim.step(); sim.takeEvents();
  assert.ok(!fury.furious(sim, p), 'not yet');
  p.fury = 100;
  sim.setInput(p, { fury: 1 });
  sim.step();
  assert.ok(fury.furious(sim, p));
  assert.equal(p.fury, 0);
  assert.equal(p.ledger.furies, 1);
  const s = buildSnapshot(sim, p, newSession(), []);
  assert.ok(s.me.fut > 19 && s.me.fut <= 20 && s.me.fud === 20 && s.me.fu === 0, JSON.stringify(s.me));
  damage(sim, p, m, 10, { raw: true });
  assert.equal(p.fury, 0, 'no filling while it burns');
  for (let i = 0; i < 21 * 20; i++) { sim.step(); sim.takeEvents(); }
  assert.ok(!fury.furious(sim, p));
  assert.equal(p.furyUntil, 0);
});

test('others can see a burning heir', () => {
  const sim = quiet();
  const p = heir(sim);
  const q = heir(sim, 'hunter');
  p.x = 0; p.z = -200; q.x = 2; q.z = -200;
  sim.step(); sim.step(); sim.takeEvents();
  p.fury = 100;
  fury.unleash(sim, p);
  const row = buildSnapshot(sim, q, newSession(), []).ents.find((e) => e[0] === p.id);
  assert.ok(row, 'the witch is in the hunter\'s view');
  assert.ok(row[6] & F.FURY);
});

test('Wrath opens with a ring of witchfire that roots, then burns and drinks', () => {
  const sim = quiet();
  const p = heir(sim, 'witch');
  const ms = foesNear(sim, p, 3);
  p.fury = 100;
  fury.unleash(sim, p);
  const evs = sim.takeEvents();
  assert.ok(evs.some((e) => e.e === 'fx' && e.k === 'wrath' && e.id === p.id));
  for (const m of ms) { assert.ok(m.hp < m.maxHp, 'ring hits every foe near'); assert.ok(m.rootT > 0, 'and roots it'); }
  p.hp = p.maxHp / 2;
  const hp = p.hp, dots = (ms[0].dots || []).length;
  damage(sim, p, ms[0], 100, { raw: true });
  assert.ok((ms[0].dots || []).length > dots, 'the blow sets it burning');
  assert.ok(p.hp > hp, 'and drinks some life back');
  assert.ok(fury.outMul(sim, p, ms[0]) > 1 && fury.hasteMul(sim, p) > 1);
});

test('Zeal looses silver at every foe in sight, shakes off roots, echoes and wards', () => {
  const sim = quiet();
  const p = heir(sim, 'hunter');
  const ms = foesNear(sim, p, 3, 1.5);
  p.rootT = 3;
  p.fury = 100;
  const b0 = bolts(sim, p);
  fury.unleash(sim, p);
  const evs = sim.takeEvents();
  assert.ok(evs.some((e) => e.e === 'fx' && e.k === 'zeal'));
  assert.equal(p.rootT, 0);
  const volley = bolts(sim, p) - b0;
  assert.ok(volley >= 3 && volley <= fury.FURY.hunter.volley.n, `a bolt for each foe, at most six (${volley})`);
  assert.ok(fury.takenMul(sim, p) < 1, 'blows land softer');
  const b1 = bolts(sim, p);
  fury.echo(sim, p, ms[0], 50);
  assert.equal(bolts(sim, p), b1 + 1, 'a shot is echoed at the foe beside it');
});

test('a ribbon left alone cools, slowly', () => {
  const sim = quiet();
  const p = heir(sim);
  p.fury = 50;
  p.inCombat = p.lastHit = sim.time - (fury.CALM - 1);
  for (let i = 0; i < 20; i++) fury.tick(sim, p);
  assert.equal(p.fury, 50, 'not while the fight is fresh');
  p.inCombat = p.lastHit = sim.time - (fury.CALM + 1);
  for (let i = 0; i < 10 * 20; i++) fury.tick(sim, p);
  assert.ok(Math.abs(p.fury - (50 - fury.COOL * 10)) < 0.01, `cooled to ${p.fury}`);
  p.level = 24; p.fury = 50;
  for (let i = 0; i < 10 * 20; i++) fury.tick(sim, p);
  assert.ok(Math.abs(p.fury - (50 - fury.COOL * 5)) < 0.01, 'half as fast in the blaze of glory');
});

test('the blaze of glory: longer, faster to fill, and remembered on the stone', () => {
  const sim = quiet();
  const p = heir(sim, 'hunter', 24);
  const [m] = foesNear(sim, p);
  p.fury = 0;
  damage(sim, p, m, 10, { raw: true });
  assert.ok(Math.abs(p.fury - fury.GAIN.hit * fury.GAIN.blaze) < 1e-9);
  p.fury = 100; p.ap = 0;
  fury.unleash(sim, p);
  assert.equal(p.furyDur, 30);
  assert.equal(p.ap, p.maxAp, 'opens with full AP');
  p.iframes = 0; p.boons.second_wind = 0;
  damage(sim, m, p, p.hp + p.maxHp * 2, { raw: true });
  assert.ok(p.dead);
  assert.equal(p.ledger.blaze, 'Zeal');
  assert.match(epitaph(p.ledger, sim.time), /Went out in a blaze of Zeal\./);
});

test('bots unleash theirs too', () => {
  const sim = new Sim({ seed: 20261204, bots: 16, rngSeed: 5 });
  let n = 0;
  for (let i = 0; i < 10 * 60 * 20 && !n; i++) {
    sim.step();
    for (const e of sim.takeEvents()) if (e.e === 'fx' && (e.k === 'wrath' || e.k === 'zeal')) n++;
  }
  assert.ok(n > 0);
});

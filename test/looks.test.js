// House looks: the four default faces per faction, chosen at founding, kept
// with the House and sent to everyone so the 3D heir and the portrait match.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { buildSnapshot, newSession, invData } from '../shared/protocol.js';
import { LOOKS, LOOK_COUNT, cleanLook, lookOf } from '../shared/data/looks.js';
import { portraitSVG } from '../client/ui/portrait.js';

test('each faction has four looks, two men and two women', () => {
  for (const f of ['witch', 'hunter']) {
    assert.equal(LOOKS[f].length, LOOK_COUNT);
    assert.equal(LOOKS[f].filter((L) => L.sex === 'f').length, 2);
    assert.equal(LOOKS[f].filter((L) => L.sex === 'm').length, 2);
  }
});

test('a bad look falls back to a stable one from the House id', () => {
  assert.equal(cleanLook(2, 'x'), 2);
  for (const bad of [-1, 4, 1.5, '2', null, undefined, NaN]) {
    const v = cleanLook(bad, 'h-abc');
    assert.ok(Number.isInteger(v) && v >= 0 && v < LOOK_COUNT);
    assert.equal(v, cleanLook(bad, 'h-abc'));
  }
  assert.ok(LOOKS.hunter.includes(lookOf('hunter', 9)));
  assert.equal(lookOf('hunter', 2), LOOKS.hunter[2]);
});

test('the chosen look is kept with the House and sent in meta and inventory', () => {
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 1 });
  const h = sim.createHouse({ name: 'Hale', given: 'Jorl', faction: 'hunter', look: 3, human: true });
  assert.equal(h.look, 3);
  const p = sim.spawnHeir(h, { human: true });
  // a second heir of the same side stands beside them and sees their look
  const o = sim.spawnHeir(sim.createHouse({ name: 'Vane', given: 'Ash', faction: 'hunter', look: 1, human: true }), { human: true });
  o.x = p.x + 2; o.z = p.z;
  sim.step();
  const snap = buildSnapshot(sim, o, newSession(), []);
  assert.equal(snap.meta[p.id]?.lk, 3);
  assert.equal(snap.meta[o.id]?.lk, 1);
  assert.equal(invData(sim, p).house.look, 3);
  // older Houses without a look still get one
  const old = sim.createHouse({ name: 'Old', given: 'Ada', faction: 'witch', human: true });
  assert.ok(old.look >= 0 && old.look < LOOK_COUNT);
});

test('every portrait draws, with its own gradient ids', () => {
  const a = portraitSVG('witch', 0), b = portraitSVG('witch', 0);
  assert.match(a, /^<svg/);
  const id = (s) => /id="([^"]+)"/.exec(s)?.[1];
  assert.notEqual(id(a), id(b));
  for (const f of ['witch', 'hunter']) for (let i = 0; i < LOOK_COUNT; i++) assert.ok(portraitSVG(f, i).length > 500);
});

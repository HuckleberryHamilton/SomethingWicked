// rev10 shared groundwork: the rules both the pass and the caves stand on.
// Death is final above the snowline and anywhere under the mountain, even
// inside your own haven; fires are lit by hand; rockfalls hit what's under them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { PASSES, passAt, SNOWLINE } from '../shared/shape.js';
import { deathRuling, deathRulingAt, levelAtXZ, levelAt } from '../shared/zones.js';
import * as fires from '../shared/sim/fires.js';
import * as hazards from '../shared/sim/hazards.js';
import { buildSnapshot, newSession, F } from '../shared/protocol.js';
import { PROTOCOL } from '../shared/protocol.js';

const quiet = () => new Sim({ seed: 7, bots: 0, rngSeed: 1 });
function heir(sim, faction = 'witch') {
  const h = sim.createHouse({ name: 'Test', given: 'Aric', faction, human: true });
  return sim.spawnHeir(h, { human: true });
}

test('the old valley keeps its rulings; above the snowline and under your own ground you fall, not die; under the middle death is final', () => {
  for (const z of [-600, -300, 0, 300, 600]) for (const f of ['witch', 'hunter']) assert.equal(deathRulingAt(f, 0, z), deathRuling(f, z));
  for (const P of PASSES) {
    const foot = P.named.foot, top = P.named.summit;
    const a = passAt(foot.x, foot.z), b = passAt(top.x, top.z);
    assert.ok(a && a.climb < SNOWLINE && b && b.climb >= SNOWLINE, `${P.id} foot below, summit above the snowline`);
    assert.equal(deathRulingAt(P.faction, foot.x, foot.z), deathRuling(P.faction, foot.z), `${P.id} foot keeps the valley's ruling`);
    assert.equal(deathRulingAt(P.faction, top.x, top.z), 'fallen', `${P.id} summit is past shelter`);
    assert.ok(levelAtXZ(top.x, top.z) > levelAtXZ(foot.x, foot.z), 'the pass gets harder as it climbs');
  }
  assert.equal(deathRulingAt('witch', -4500, -600), 'fallen', 'under the mountain, even below your own haven');
  assert.equal(deathRulingAt('witch', -4500, -300), 'fallen', 'under your own frontier');
  assert.equal(deathRulingAt('witch', -4500, 0), 'slain', 'under the contested middle, final');
  assert.equal(deathRulingAt('hunter', -4500, 600), 'fallen', 'the hunters below their own haven');
  for (const z of [-500, 0, 500]) assert.equal(levelAtXZ(0, z), levelAt(z));
});

test('a fire is lit by standing at it for a moment, and a blow puts the flame out', () => {
  const sim = quiet(), p = heir(sim);
  const f = fires.add(sim, { x: p.x + 1, z: p.z, kind: 'brazier', name: 'Test brazier' });
  assert.equal(fires.isLit(sim, f), false);
  assert.equal(sim.command(p, { c: 'fire', id: f.id }).ok, true);
  assert.ok(/** @type {any} */ (buildSnapshot(sim, p, newSession()).me).lg !== undefined, 'lighting shows as progress');
  for (let i = 0; i < 50; i++) sim.step();
  assert.equal(fires.isLit(sim, f), true);
  assert.equal(p.ledger.fires, 1);
  assert.equal(sim.command(p, { c: 'fire', id: f.id }).ok, false, 'a fresh fire needs no tending');
  const g = fires.add(sim, { x: p.x - 1, z: p.z, kind: 'brazier' });
  sim.command(p, { c: 'fire', id: g.id });
  sim.step();
  p.lastHit = sim.time;
  for (let i = 0; i < 50; i++) sim.step();
  assert.equal(fires.isLit(sim, g), false, 'a blow broke the lighting');
  const fi = /** @type {any} */ (buildSnapshot(sim, p, newSession()).me).fi;
  assert.ok(fi && fi.some((r) => r[0] === f.id && r[3] > 0));
});

test('a rockfall warns, then hits whoever is inside the ring and no one outside it', () => {
  const sim = quiet(), p = heir(sim), q = heir(sim);
  p.x = 0; p.z = -600; q.x = 30; q.z = -600; p.iframes = q.iframes = 0;
  sim.step(); sim.takeEvents();
  const hp = p.hp, hq = q.hp;
  hazards.rockfall(sim, 0, -600, 3, 1, 0.2);
  assert.ok(sim.takeEvents().some((e) => e.e === 'tele'));
  for (let i = 0; i < 30; i++) sim.step();
  assert.ok(p.hp < hp, 'the heir under it was hit');
  assert.equal(q.hp, hq, 'the heir outside it was not');
  assert.equal(sim.rockfalls.length, 0);
});

test('the area command answers even before either half claims it, and the protocol moved to 10', () => {
  const sim = quiet(), p = heir(sim);
  const r = sim.command(p, { c: 'area', k: 'nothing' });
  assert.equal(r.ok, false);
  assert.equal(PROTOCOL, 10);
  assert.ok(F.LIT > 0);
});

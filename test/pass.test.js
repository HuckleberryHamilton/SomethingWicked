// rev10 passes: the fire stops, the cold, the wind, the sleeping keepers,
// the beacon, the summit cairn and the Lost Shepherd's deeds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { PASSES, passAt } from '../shared/shape.js';
import * as pass from '../shared/sim/pass.js';
import * as fires from '../shared/sim/fires.js';

const quiet = () => new Sim({ seed: 7, bots: 0, rngSeed: 1 });
function heir(sim, faction = 'witch') {
  const h = sim.createHouse({ name: 'Test', given: 'Aric', faction, human: true });
  const p = sim.spawnHeir(h, { human: true });
  p.iframes = 0;
  return p;
}
const own = (f) => /** @type {any} */ (PASSES.find((P) => P.faction === f));
const kit = (sim, f) => sim.world.passKit[own(f).id];
const put = (p, o) => { p.x = o.x; p.z = o.z; p.moveTo = null; };
const steps = (sim, n) => { for (let i = 0; i < n; i++) sim.step(); };
/** Clear the valley's own beasts so they don't interrupt a test. */
const calm = (sim) => { sim.step(); sim.monsters.clear(); };

test('each pass is dressed: fire stops on the trail, places for every deed, a keeper seat', () => {
  const sim = quiet();
  for (const P of PASSES) {
    const K = sim.world.passKit[P.id];
    assert.ok(K, `${P.id} has a kit`);
    assert.ok(K.fires.length >= 4, `${P.id} has fire stops`);
    for (const f of K.fires) assert.ok(passAt(f.x, f.z), `${P.id} fire ${f.name} is on the pass`);
    for (const k of ['beacon', 'cairn', 'seat', 'gate', 'ned', 'nest', 'den']) assert.ok(K.places[k], `${P.id} has a ${k}`);
    assert.ok(K.gusts.length && K.lanes.length && K.climbers.length);
  }
  steps(sim, 1);
  const tagged = sim.fires.filter((f) => f.tag?.pass);
  assert.equal(tagged.length, PASSES.reduce((n, P) => n + sim.world.passKit[P.id].fires.length, 0), 'every stop is a fire you can light');
});

test('the cold builds on the summit and a lit fire thaws it', () => {
  const sim = quiet(), p = heir(sim);
  calm(sim);
  const K = kit(sim, 'witch');
  put(p, own('witch').named.summit);
  steps(sim, 20 * 20);
  assert.ok(p.chill > 0.05, `chill built to ${p.chill}`);
  const f = sim.fires.find((x) => x.tag?.pass === K.id);
  put(p, f);
  p.chill = 0.6;
  assert.equal(sim.command(p, { c: 'fire', id: f.id }).ok, true);
  steps(sim, 50);
  assert.ok(fires.isLit(sim, f));
  const before = p.chill;
  steps(sim, 40);
  assert.ok(p.chill < before, 'the fire warms you');
});

test('a gust shoves you down the trail unless you hold on behind a lee stone', () => {
  const sim = quiet(), p = heir(sim), q = heir(sim);
  steps(sim, 1);
  const K = kit(sim, 'witch'), G = K.gusts[0];
  put(p, G);
  const [lx, lz] = G.lee[0];
  put(q, { x: lx, z: lz });
  p.chill = q.chill = 0;
  const qx = q.x, qz = q.z;
  /** @type {any} */ (sim)._pass.gusts.push({ G, at: sim.time, pass: K.id });
  steps(sim, 1);
  assert.ok(p.chill >= 0.09, 'the wind bit the heir in the open');
  assert.ok(Math.hypot(q.x - qx, q.z - qz) < 0.5 && (q.chill || 0) < 0.05, 'the heir by the lee stone held on');
});

test('the keepers sleep until winter or Raid Night', () => {
  const sim = quiet();
  steps(sim, 25);
  const keepers = [...sim.monsters].filter((m) => m.spawn?.keeper === true);
  assert.equal(keepers.length, 2, 'one keeper per pass');
  for (const m of keepers) assert.equal(!!m.dormant, !pass.keepersAwake(sim));
  // the Deeps' keepers in their halls don't sleep with the summit keepers
  const deep = [...sim.monsters].filter((m) => m.spawn?.keeper && m.spawn.keeper !== true);
  assert.ok(deep.length > 0, 'the deep halls have keepers');
  if (!pass.keepersAwake(sim)) for (const m of deep) assert.equal(!!m.dormant, false, `${m.type} stays awake below`);
  sim.season.raid = true; sim.season.raidEnd = sim.time + 999;
  steps(sim, 25);
  for (const m of [...sim.monsters].filter((m) => m.spawn?.keeper === true)) assert.equal(!!m.dormant, false, 'Raid Night wakes them');
});

test('the beacon takes five seconds to catch, then shows enemies on your own ground', () => {
  const sim = quiet(), p = heir(sim, 'witch'), e = heir(sim, 'hunter');
  calm(sim);
  const K = kit(sim, 'witch');
  put(p, K.places.beacon);
  assert.equal(pass.view(sim, p).bc, undefined);
  assert.equal(sim.command(p, { c: 'area', k: 'beacon', id: 0 }).ok, true);
  steps(sim, 20 * 5 + 5);
  e.x = 0; e.z = -300;
  const v = pass.view(sim, p);
  assert.ok(v.bcl > 0, 'the beacon burns');
  assert.ok(v.bc.some(([x, z]) => x === 0 && z === -300), 'the hunter in our frontier shows');
  assert.equal(sim.command(p, { c: 'area', k: 'beacon', id: 0 }).ok, false, 'once lit it needs no more');
});

test('a stone on the summit cairn counts once a season', () => {
  const sim = quiet(), p = heir(sim);
  calm(sim);
  put(p, kit(sim, 'witch').places.cairn);
  assert.equal(sim.command(p, { c: 'area', k: 'cairn', id: 0 }).ok, true);
  assert.equal(p.ledger.summits, 1);
  assert.equal(sim.command(p, { c: 'area', k: 'cairn', id: 0 }).ok, false);
  assert.equal(p.ledger.summits, 1);
});

test('shutting the fold gate moves the Lost Shepherd on', () => {
  const sim = quiet(), p = heir(sim);
  steps(sim, 1);
  const q = { id: 'tq', k: 'deed', deed: 'gate', have: 0, need: 2, rw: { gold: 0, xp: 0 } };
  p.quests.active.push(q);
  put(p, kit(sim, 'witch').places.gate);
  assert.equal(sim.command(p, { c: 'area', k: 'gate', id: 0 }).ok, true);
  assert.equal(q.have, 1);
});

test('a heir knocked down above the snowline wakes at the Bothy fire', () => {
  const sim = quiet();
  calm(sim);
  for (const f of ['witch', 'hunter']) {
    const p = heir(sim, f), K = kit(sim, f);
    put(p, K.places.cairn);
    sim.kill(p, null);
    assert.ok(!p.dead, `${f}: fallen, not slain`);
    const bothy = K.fires.find((x) => x.at === 'foot');
    assert.ok(Math.hypot(p.x - bothy.x, p.z - bothy.z) < 4, `${f}: at ${bothy.name}`);
    assert.ok(p.wounded > 0, `${f}: wounded`);
  }
});

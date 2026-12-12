// A live update can grow a giant trunk or boulder where an heir was saved.
// They must wake beside it, not inside it, and walk off freely.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { WORLD_GEN } from '../shared/constants.js';

const inside = (sim, p) =>
  sim.world.trunks.some((t) => Math.hypot(p.x - t.x, p.z - t.z) < t.r + 0.3) ||
  sim.world.blockers.some((b) => Math.hypot(p.x - b.x, p.z - b.z) < b.r + 0.3);

test('an heir saved where a solid now stands wakes outside it and can walk away', () => {
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 1 });
  const spots = [
    ...sim.world.trunks.slice(0, 12).flatMap((t) => [[t.x, t.z], [t.x + t.r * 0.5, t.z - t.r * 0.3]]),
    ...sim.world.blockers.slice(0, 6).map((b) => [b.x, b.z]),
  ];
  for (const [i, [x, z]] of spots.entries()) {
    // a side whose own ground this is, so the ward line does not hold them back
    const faction = sim.inEnemyHinterland({ faction: 'witch' }, x, z) ? 'hunter' : 'witch';
    const h = sim.createHouse({ name: 'H' + i, given: 'Jorl', faction, human: true });
    const st = sim.restoreHeirState({ x, z, wg: WORLD_GEN, level: 3, xp: 0, ledger: { born: 0 } });
    const p = sim.spawnHeir(h, { human: true, state: st });
    p.autoOn = false;
    assert.ok(!inside(sim, p), 'woke inside a solid');
    const sx = p.x, sz = p.z;
    for (let k = 0; k < 20; k++) { p.input = { mx: 0.6, mz: -0.8 }; p.manual = true; p.manualT = sim.time; sim.step(); }
    assert.ok(!inside(sim, p), 'walked back into a solid');
    assert.ok(Math.hypot(p.x - sx, p.z - sz) > 1, 'could not walk away');
    sim.removePlayer(p);
  }
});

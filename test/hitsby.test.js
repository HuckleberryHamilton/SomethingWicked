// Hit events name the heir who landed the blow and mark the killing one, so
// that heir's XP ribbon can flap on a hit and shine on a kill.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { damage } from '../shared/sim/combat.js';

test('a hit carries who landed it, and the blow that kills is marked', () => {
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 1 });
  const h = sim.createHouse({ name: 'TAda', given: 'Ada', faction: 'witch', human: true });
  const p = sim.spawnHeir(h, { human: true });
  const m = [...sim.monsters].find((x) => !x.ally && !x.dead);
  assert.ok(m, 'a monster to hit');
  sim.takeEvents();
  damage(sim, p, m, 1, { raw: true });
  let ev = sim.takeEvents().find((e) => e.e === 'hit' && e.id === m.id);
  assert.equal(ev.by, p.id);
  assert.equal(ev.k, undefined);
  damage(sim, p, m, m.hp + 50, { raw: true });
  ev = sim.takeEvents().find((e) => e.e === 'hit' && e.id === m.id);
  assert.equal(ev.by, p.id);
  assert.equal(ev.k, 1);
  // a monster's blow on the heir names no heir
  const m2 = [...sim.monsters].find((x) => !x.ally && !x.dead);
  p.iframes = 0;
  damage(sim, m2, p, 1, { raw: true });
  ev = sim.takeEvents().find((e) => e.e === 'hit' && e.id === p.id);
  assert.equal(ev.by, undefined);
});

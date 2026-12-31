// The quick button (casting abilities that are not on the bar) and auto-gather.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { spareAbilities, loadoutOf } from '../shared/sim/combat.js';
import { buildSnapshot, newSession } from '../shared/protocol.js';

function heir() {
  const sim = new Sim({ rngSeed: 3, bots: 0 });
  const house = sim.createHouse({ name: 'T', given: 'Ada', faction: 'witch', human: true });
  const p = sim.spawnHeir(house, { human: true });
  p.autoOn = false;
  return { sim, p };
}

test('a spare ability casts by name, cools down, and keeps its cooldown into a slot', () => {
  const { sim, p } = heir();
  p.level = 11; p.ap = p.maxAp = 500;
  assert.deepEqual(spareAbilities(p).map((a) => a.key), ['soul_leech', 'crow_step', 'frailty', 'widdershins', 'crow_murder', 'evil_eye', 'poppet']);
  sim.setInput(p, { key: 'crow_step' });
  const cd = p.spare.crow_step;
  assert.ok(cd > 0);
  const ap = p.ap;
  sim.setInput(p, { key: 'crow_step' });
  assert.equal(p.ap, ap, 'cooling, so it does not fire again');
  sim.step();
  assert.ok(p.spare.crow_step < cd);
  // slot it away from home: the first ability leaves with its own timer
  p.rel = 2; p.cds[0] = 5;
  sim.command(p, { c: 'loadout', slot: 0, key: 'crow_step' });
  assert.equal(loadoutOf(p)[0].key, 'crow_step');
  assert.equal(p.spare.hexfire, 5);
  assert.ok(p.cds[0] > 0);
  assert.ok(buildSnapshot(sim, p, newSession(), []).me.sp.some((x) => x[0] === 'hexfire' && x[1] === 5));
});

test('abilities not yet learned cannot be cast by name', () => {
  const { sim, p } = heir();
  const ap = p.ap;
  sim.setInput(p, { key: 'frailty' });
  sim.setInput(p, { key: 'no_such_thing' });
  assert.equal(p.ap, ap);
});

test('auto-gather walks to nodes and keeps working while idle; off, it stays put', () => {
  const { sim, p } = heir();
  // out in the witch frontier: at home the haul is banked straight out of the bag
  const node = sim.nodes.filter((n) => n.z < -200 && n.z > -500)[7];
  const held = () => Object.values(p.bag.res).reduce((a, n) => a + n, 0);
  const stand = () => { p.x = node.x + 5; p.z = node.z; p.hp = p.maxHp = 1e9; };
  // this is about gathering, not fighting: clear the wood of anything that
  // would interrupt it (spriggans live among the timber since v0.4)
  for (const m of [...sim.monsters]) if (Math.hypot(m.x - node.x, m.z - node.z) < 40) sim.despawnMonster(m);
  const run = (s) => { for (let i = 0; i < s * 20; i++) sim.step(); };
  stand();
  const x = p.x;
  run(4);
  assert.equal(p.x, x);
  sim.command(p, { c: 'autogather', on: true });
  p.lastAct = -1000;
  let most = 0;
  for (let i = 0; i < 60 && !most; i++) { run(1); most = held(); }
  run(40);
  assert.ok(p.idle, 'no input for a long while');
  assert.ok(most > 0, 'and still gathering');
  assert.equal(sim.heirState(p).gatherOn, true);
});

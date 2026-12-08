// Yard decor: fences join, pieces turn and move.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { decorLinks, LINK } from '../shared/data/items.js';

const Q = Math.PI / 2;
function home() {
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 1 });
  const h = sim.createHouse({ name: 'Test', given: 'Aric', faction: 'witch', human: true });
  const p = sim.spawnHeir(h, { human: true });
  p.rel = 0;
  h.home.tier = 2; // room for a run of fences
  h.stash.decor.fence = 10;
  h.stash.decor.bench = 2;
  return { sim, h, p, cmd: (c) => sim.command(p, c) };
}
const at = (h, cx, cz) => h.home.decor.find((d) => d.cx === cx && d.cz === cz);

test('four fences in a row all run the same way', () => {
  const { h, cmd } = home();
  for (let cx = 0; cx < 4; cx++) assert.ok(cmd({ c: 'place', k: 'fence', cx, cz: 0 }).ok);
  const rots = [0, 1, 2, 3].map((cx) => at(h, cx, 0).rot);
  assert.deepEqual(rots, [0, 0, 0, 0]);
  assert.equal(decorLinks(h.home.decor, at(h, 1, 0)), LINK.E | LINK.W);
  assert.equal(decorLinks(h.home.decor, at(h, 0, 0)), LINK.E);
});

test('a fence placed beside a north-south fence turns to meet it, and so does the first', () => {
  const { h, cmd } = home();
  cmd({ c: 'place', k: 'fence', cx: 0, cz: 0 });
  cmd({ c: 'place', k: 'fence', cx: 0, cz: 1 });
  assert.equal(at(h, 0, 0).rot, Q);
  assert.equal(at(h, 0, 1).rot, Q);
  // a corner: the corner piece links both ways
  cmd({ c: 'place', k: 'fence', cx: 1, cz: 0 });
  assert.equal(decorLinks(h.home.decor, at(h, 0, 0)), LINK.N | LINK.E);
});

test('pieces take the rotation chosen, turn a quarter at a time, and move', () => {
  const { h, cmd } = home();
  assert.ok(cmd({ c: 'place', k: 'bench', cx: 5, cz: 0, rot: Q }).ok);
  const i = h.home.decor.findIndex((d) => d.k === 'bench');
  assert.equal(h.home.decor[i].rot, Q);
  cmd({ c: 'turn', i }); cmd({ c: 'turn', i }); cmd({ c: 'turn', i });
  assert.equal(h.home.decor[i].rot, 0);
  assert.ok(cmd({ c: 'move', i, cx: 5, cz: 1 }).ok);
  assert.equal(at(h, 5, 1)?.k, 'bench');
  assert.equal(cmd({ c: 'move', i, cx: 2, cz: 4 }).ok, false, 'not onto the house');
});

test('a bench is not a fence: it does not bend fences beside it', () => {
  const { h, cmd } = home();
  cmd({ c: 'place', k: 'fence', cx: 0, cz: 0, rot: Q });
  cmd({ c: 'place', k: 'bench', cx: 1, cz: 0 });
  assert.equal(at(h, 0, 0).rot, Q);
});

test('a new House can make one thing at the workbench straight away', () => {
  const { h } = home();
  assert.ok(h.stash.res.timber >= 5 && h.stash.res.herb >= 2 && h.stash.gold >= 15, 'enough for a tier-1 weapon');
});

test('the first heir of a new House starts with one errand toward nearby gorblets', () => {
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 1 });
  const h = sim.createHouse({ name: 'New', given: 'Bram', faction: 'hunter', human: true });
  const p = sim.spawnHeir(h, { human: true });
  assert.equal(p.quests.active.length, 1);
  const q = p.quests.active[0];
  assert.equal(q.type, 'gorblet');
  assert.ok(q.x != null, 'it points somewhere');
  assert.ok(Math.hypot(q.x - p.x, q.z - p.z) < 120, 'and somewhere close');
});

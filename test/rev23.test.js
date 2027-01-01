// rev23: a wider pass with open side chambers, mountains that lean back out of
// the camera's way, bothies that shelter, rockfall that says what it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { buildWorld } from '../shared/world.js';
import { PASSES, passAt } from '../shared/shape.js';
import { BOTHY_R } from '../shared/sim/pass.js';
import * as hazards from '../shared/sim/hazards.js';
import { node } from '../client/render/models.js';

const world = buildWorld(20261204);

test('the pass is well wider than the old 8 m everywhere, and uneven', () => {
  for (const P of PASSES) {
    const w = P.segs.flatMap((g) => [g.w0, g.w1]);
    assert.ok(Math.min(...w) >= 6, `${P.id}: narrowest half-width ${Math.min(...w)}`);
    assert.ok(Math.max(...w) >= 10 && Math.max(...w) - Math.min(...w) >= 3, `${P.id} varies`);
  }
});

test('the follow camera sees the heir nearly everywhere on the pass, side chambers included', () => {
  for (const P of PASSES) {
    const yaw = P.faction === 'witch' ? 0.52 : Math.PI + 0.52, D = 38, cp = Math.cos(0.96), sp = Math.sin(0.96);
    let n = 0, hidden = 0;
    for (let x = P.box.x0; x < P.box.x1; x += 5) for (let z = P.box.z0; z < P.box.z1; z += 5) {
      const at = passAt(x, z);
      if (!at || at.d > -0.5) continue;
      n++;
      const y = world.heightAt(x, z) + 1;
      for (let t = 0.05; t < 1; t += 0.03) if (world.heightAt(x - Math.sin(yaw) * cp * D * t, z - Math.cos(yaw) * cp * D * t) > y + sp * D * t) { hidden++; break; }
    }
    assert.ok(n > 300 && hidden <= n * 0.01, `${P.id}: ${hidden} of ${n} hidden`);
  }
});

test('every kind of node in the world has a model (a missing one stopped the whole frame)', () => {
  for (const k of new Set(world.nodes.map((n) => n.k))) assert.ok(node(k).count > 0, k);
});

test('a bothy is solid, stands clear of its fire, and mends whoever shelters by it', () => {
  const sim = new Sim({ seed: 20261204, bots: 0 });
  for (const P of PASSES) {
    const K = sim.world.passKit[P.id];
    assert.equal(K.bothies.length, 2, P.id);
    const fire = K.fires.find((f) => f.at === 'foot');
    for (const b of K.bothies) {
      assert.ok(sim.world.pushOut(b.x + 0.3, b.z, 0.5), 'you cannot stand inside it');
      assert.ok(Math.hypot(b.x - fire.x, b.z - fire.z) > 4.5);
    }
  }
  const h = sim.createHouse({ name: 'T', given: 'T', faction: 'hunter', human: true });
  const p = sim.spawnHeir(h, { human: true });
  const b = sim.world.passKit.crown_h.bothies[1];
  for (const m of [...sim.monsters]) if (Math.hypot(m.x - b.x, m.z - b.z) < 60) sim.despawnMonster(m);
  p.x = b.x; p.z = b.z + 3; sim.clampPlayer(p, p.x, p.z);
  assert.ok(Math.hypot(p.x - b.x, p.z - b.z) < BOTHY_R);
  p.autoOn = false; p.chill = 0.8; p.hp = p.maxHp * 0.3; p.inCombat = sim.time - 60;
  const hp = p.hp;
  for (let i = 0; i < 20 * 5; i++) sim.step();
  assert.ok(p.chill < 0.6, `chill ${p.chill}`);
  assert.ok(p.hp > hp + p.maxHp * 0.05, `hp ${hp} to ${p.hp}`);
});

test('falling rock is marked as rock, both as it warns and as it lands', () => {
  const sim = new Sim({ seed: 20261204, bots: 0 });
  const seen = [];
  const emit = sim.emit.bind(sim);
  sim.emit = (e) => { seen.push(e); return emit(e); };
  hazards.rockfall(sim, 0, 0, 3, 0.1, 0.1);
  for (let i = 0; i < 5; i++) sim.step();
  assert.ok(seen.some((e) => e.e === 'tele' && e.rock) && seen.some((e) => e.k === 'slam' && e.rock));
});

test('an heir saved where the old trail ran can walk out onto the new one', () => {
  const sim = new Sim({ seed: 20261204, bots: 0 });
  const h = sim.createHouse({ name: 'T', given: 'T', faction: 'hunter', human: true });
  const p = sim.spawnHeir(h, { human: true });
  let stuck = 0, n = 0;
  for (const P of PASSES) for (let x = P.box.x0 + 20; x < P.box.x1 - 20; x += 23) for (let z = P.box.z0 + 30; z < P.box.z1 - 30; z += 23) {
    const at = passAt(x, z, 80);
    if (!at || at.d < 1 || at.d > 12) continue;
    n++;
    p.x = x; p.z = z;
    for (let i = 0; i < 60; i++) { const ox = p.x, oz = p.z; p.x += 0.05; sim.clampPlayer(p, ox, oz); }
    const a = passAt(p.x, p.z);
    if (!(a && a.d < 1) && Math.abs(p.x) > 200) stuck++;
  }
  assert.ok(n > 5); assert.equal(stuck, 0, `${stuck} of ${n}`);
});

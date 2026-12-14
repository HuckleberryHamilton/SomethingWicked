// rev10: the Deeps in play. Going in and out by the mouths, the cave floor
// and the seal holding, paths through the tunnels, monsters sleeping and
// waking below, and heirs who log out down there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import * as caves from '../shared/sim/caves.js';
import { caveWarded, caveFloor, CTILE } from '../shared/caves.js';
import { placeBelow } from '../shared/save.js';

const SEED = 20261204;
const quiet = () => new Sim({ seed: SEED, bots: 0, rngSeed: 1 });
function heir(sim, faction, level = 20, at = {}) {
  const h = sim.createHouse({ name: 'Test' + sim.nextId, given: 'Aric', faction, human: true, persona: 'steady' });
  return sim.spawnHeir(h, { human: true, state: { level, ...at } });
}
const mouth = (net, kind) => net.mouths.find((m) => m.kind === kind);
/** Walk a player toward a sim point for up to `secs`, by the sim's own pathing. */
function walk(sim, p, x, z, secs = 60) {
  for (let i = 0; i < secs * 20; i++) {
    p.moveTo = { x, z };
    sim.step();
    if (Math.hypot(p.x - x, p.z - z) < 1) return true;
  }
  return false;
}

test('an owner goes down by the home mouth and climbs back out', () => {
  const sim = quiet();
  for (const net of sim.world.caves) {
    const m = mouth(net, 'home');
    const p = heir(sim, net.owner, 10, { x: m.x, z: m.z });
    sim.step();
    assert.ok(caves.mouthAt(sim, p), `${net.name}: the mouth is in reach`);
    const r = sim.command(p, { c: 'area', k: 'cave', id: m.id });
    assert.ok(r.ok, `${net.name}: ${r.msg}`);
    assert.ok(caves.below(p) && caves.netAt(sim, p.x) === net, `${net.name}: below in the right network`);
    assert.ok(caveFloor(net, p.x - net.dx, p.z), 'landed on the floor');
    const out = sim.command(p, { c: 'area', k: 'cave_exit' });
    assert.ok(out.ok, out.msg);
    assert.ok(!caves.below(p) && Math.hypot(p.x - m.x, p.z - m.z) < 4, 'back in the valley at the mouth');
    sim.removePlayer(p);
  }
});

test('the other side cannot use a home mouth, but can go in by the flank', () => {
  const sim = quiet();
  const net = sim.world.caves.find((n) => n.owner === 'witch');
  const raider = heir(sim, 'hunter', 20, { x: mouth(net, 'contested').x, z: mouth(net, 'contested').z });
  sim.step();
  assert.ok(sim.command(raider, { c: 'area', k: 'cave', id: mouth(net, 'contested').id }).ok);
  assert.ok(caves.below(raider));
  assert.ok(!caves.mouthAt(sim, { ...raider, x: mouth(net, 'home').x, z: mouth(net, 'home').z, faction: 'hunter' }), 'no home mouth for the enemy');
});

test('the seal holds the enemy back and lets the owners through', () => {
  const sim = quiet();
  for (const net of sim.world.caves) {
    const enemy = net.owner === 'witch' ? 'hunter' : 'witch';
    // each gate tunnel joins a chamber on the deep side to one on the home side
    for (const l of net.links.filter((x) => x.gate)) {
      let [a, b] = [net.chambers[l.a], net.chambers[l.b]];
      if (caveWarded(net, a.z)) [a, b] = [b, a];
      for (const [fac, through] of [[enemy, false], [net.owner, true]]) {
        const p = heir(sim, fac, 20, { x: a.x + net.dx, z: a.z });
        p.iframes = 1e9;
        sim.step();
        assert.ok(caves.below(p), 'starts below');
        walk(sim, p, b.x + net.dx, b.z, 40);
        assert.equal(caveWarded(net, p.z), through, `${net.name} ${fac}: ${through ? 'should' : 'should not'} pass the seal (at z ${p.z.toFixed(1)})`);
        assert.ok(caveFloor(net, p.x - net.dx, p.z), 'stays on the floor');
        sim.removePlayer(p);
      }
    }
  }
});

test('the tunnels can be walked from the home mouth to the deep hall and out of the flank', () => {
  const sim = quiet();
  for (const net of sim.world.caves) {
    const p = heir(sim, net.owner, 20, { x: mouth(net, 'home').cx, z: mouth(net, 'home').cz });
    p.iframes = 1e9; // nothing gets in the way
    sim.step();
    // the path finder looks a window ahead, so walk chamber to chamber along the links
    const ch = net.chambers;
    const hall = ch.find((c) => c.kind === 'hall');
    const con = ch.find((c) => c.kind === 'mouth' && c.section === 'deep');
    // route over the link graph, home mouth -> hall -> contested mouth
    const adj = new Map(ch.map((c) => [c.id, []]));
    for (const l of net.links) { adj.get(l.a).push(l.b); adj.get(l.b).push(l.a); }
    const route = (a, b) => {
      const prev = new Map([[a, a]]), q = [a];
      while (q.length) { const k = q.shift(); if (k === b) break; for (const n of adj.get(k)) if (!prev.has(n)) { prev.set(n, k); q.push(n); } }
      const out = []; for (let k = b; k !== a; k = prev.get(k)) out.unshift(k); return out;
    };
    for (const id of [...route(0, hall.id), ...route(hall.id, con.id)]) {
      const c = ch[id];
      const ok = walk(sim, p, c.x + net.dx, c.z, 90);
      assert.ok(ok, `${net.name}: walked to chamber ${id} (${c.kind}) from ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
    }
    assert.ok(caves.mouthAt(sim, p)?.out, `${net.name}: at the flank mouth, a way out`);
    sim.removePlayer(p);
  }
});

test('monsters below stay on the floor, keep to their side of the seal, and sleep when nobody is near', () => {
  const sim = quiet();
  const net = sim.world.caves[0];
  const deep = net.chambers.find((c) => c.kind === 'hall');
  const m = sim.spawnMonster({ type: 'ghoul', x: deep.x + net.dx, z: deep.z, lvl: 20, n: 1 }, 20, {});
  for (let i = 0; i < 25; i++) sim.step();
  assert.ok(m.asleep, 'asleep with nobody near');
  const p = heir(sim, net.owner, 25, { x: deep.x + net.dx + 6, z: deep.z });
  p.iframes = 1e9;
  for (let i = 0; i < 60; i++) sim.step();
  assert.ok(!m.asleep, 'awake once someone is near');
  // lead it toward the seal: it must stop at it
  const gate = net.seal.gates[0];
  const hw = caveWarded(net, m.home.z);
  for (let i = 0; i < 400; i++) {
    p.x = gate.x + net.dx; p.z = gate.z + (net.owner === 'hunter' ? 4 : -4);
    sim.step();
    assert.ok(caveFloor(net, m.x - net.dx, m.z), 'on the floor');
    assert.equal(caveWarded(net, m.z), hw, 'its own side of the seal');
  }
});

test('an heir who logs out below wakes there, or outside a mouth if the spot is gone', () => {
  const sim = quiet();
  const net = sim.world.caves.find((n) => n.owner === 'hunter');
  const c = net.chambers.find((x) => x.kind === 'chamber' && x.section === 'home');
  const p = heir(sim, 'hunter', 12, { x: c.x + net.dx, z: c.z });
  const st = sim.heirState(p);
  assert.equal(st.cave, net.id, 'the save names the network');
  const back = sim.restoreHeirState(JSON.parse(JSON.stringify(st)), p.house);
  assert.equal(back.x, p.x); assert.equal(back.z, p.z);
  assert.ok(!('cave' in back), 'the cave key is read, not carried');
  // a spot that is rock now: out at the home mouth
  const moved = placeBelow({ x: net.x0 + net.dx + 0.5, z: net.z0 + 0.5, cave: net.id }, sim.world.caves, 'hunter');
  const hm = mouth(net, 'home');
  assert.ok(!caves.below(moved) && Math.hypot(moved.x - hm.x, moved.z - hm.z) < 3, 'woke at the home mouth');
  // the enemy past where they may stand: out at the flank mouth
  const raid = placeBelow({ x: c.x + net.dx, z: c.z, cave: net.id }, sim.world.caves, 'witch');
  const cm = mouth(net, 'contested');
  assert.ok(Math.hypot(raid.x - cm.x, raid.z - cm.z) < 3, 'a raider wakes at the flank mouth');
  // a save from before the Deeps is untouched
  const old = placeBelow({ x: 10, z: 20 }, sim.world.caves, 'witch');
  assert.deepEqual(old, { x: 10, z: 20 });
  void CTILE;
});

test('the Deeps are full of monsters, a step harder than the ground above and harder deeper down', () => {
  const sim = quiet();
  const below = [...sim.monsters].filter((m) => caves.below(m));
  assert.ok(below.length > 120, `monsters below: ${below.length}`);
  for (const m of below) {
    const net = caves.netAt(sim, m.x);
    assert.ok(net && caveFloor(net, m.x - net.dx, m.z), `${m.type} on the floor`);
    assert.ok(m.level >= 2 && m.level <= 25);
  }
  assert.ok(caves.levelBelow(450, 0) < caves.levelBelow(150, 0.5), 'deeper is harder');
  assert.equal(caves.levelBelow(40, 1), 25, 'the Sump is 25');
  // the same seed fills them the same way, and the valley's own monsters are as they were
  const again = quiet();
  const sig = (s) => [...s.monsters].filter((m) => caves.below(m)).map((m) => `${m.type}${m.level}@${m.x.toFixed(2)},${m.z.toFixed(2)}`).join('|');
  assert.equal(sig(again), sig(sim));
});

test('an heir can fight below', () => {
  const sim = quiet();
  const net = sim.world.caves.find((n) => n.owner === 'witch');
  const m = [...sim.monsters].find((x) => caves.netAt(sim, x.x) === net && caveWarded(net, x.z));
  assert.ok(m, 'a monster on the home side');
  const p = heir(sim, 'witch', 25, { x: m.x, z: m.z });
  p.autoOn = true;
  p.iframes = 1e9;
  let dead = false;
  for (let i = 0; i < 20 * 90 && !dead; i++) { sim.step(); dead = m.dead; }
  assert.ok(dead, `${m.type} lvl ${m.level} fell`);
});

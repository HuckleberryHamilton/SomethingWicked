// The bigger valley: its outline, hinterland wards, camps, waystones, lairs,
// errands, discovery, heirlooms and sleeping monsters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { hostile } from '../shared/sim/combat.js';
import { edges, outside, hinterlandAt, hinterlandOf, wardX, centerX, coreHalf, outlinePoly } from '../shared/shape.js';
import { buildWorld } from '../shared/world.js';
import { wardAt } from '../shared/zones.js';
import { VALLEY } from '../shared/constants.js';
import { xpToNext } from '../shared/data/progression.js';

const quiet = () => new Sim({ seed: 7, bots: 0, rngSeed: 1 });
function heir(sim, faction = 'witch', given = 'Aric', level = 1) {
  const h = sim.createHouse({ name: 'Test' + given, given, faction, human: true });
  return sim.spawnHeir(h, { human: true, state: level > 1 ? { level } : undefined });
}
const run = (sim, sec) => { for (let i = 0; i < sec * 20; i++) { sim.step(); sim.takeEvents(); } };
const at = (p, x, z) => { p.x = x; p.z = z; };

test('the valley is an asymmetric pill, 1260 m long and about nine times the 0.1 corridor', () => {
  let area = 0;
  for (let z = -VALLEY.half; z < VALLEY.half; z += 2) { const [l, r] = edges(z); area += (r - l) * 2; }
  assert.ok(VALLEY.half * 2 === 1260);
  assert.ok(area > 320000, `area ${area}`);
  // narrow at the ends, wide in the middle bands
  const w = (z) => { const [l, r] = edges(z); return r - l; };
  assert.ok(w(-VALLEY.half + 3) < w(-558) / 2 && w(VALLEY.half - 3) < w(558) / 2, 'rounded caps');
  // not mirror-symmetric: the big lobes sit on opposite sides
  const [lw] = edges(-258), [, rh] = edges(255);
  assert.ok(lw < -210 && rh > 225);
  assert.notEqual(Math.round(edges(-258)[0]), -Math.round(edges(258)[1]));
  assert.ok(outlinePoly(10).length > 100);
});

test('each faction has a hinterland inside its own frontier', () => {
  for (const f of ['witch', 'hunter']) {
    const H = hinterlandOf(f);
    const z = H.z;
    const x = wardX(H, z) + H.side * 20;
    assert.equal(hinterlandAt(x, z), f);
    assert.equal(wardAt(x, z), f);
    assert.equal(hinterlandAt(centerX(z), z), null, 'the core valley is open ground');
    assert.ok(outside(x, z) < 0, 'and it is walkable');
    assert.ok(Math.abs(z) > VALLEY.frontierEdge && Math.abs(z) < VALLEY.havenEdge);
    assert.ok(Math.abs(x - centerX(z)) > coreHalf(z));
  }
});

test('walls hold: you cannot walk out of the valley', () => {
  const sim = quiet();
  const p = heir(sim);
  sim.world.pushOut = () => null; // this test is about the walls, not the rocks
  for (const m of [...sim.monsters]) { sim.ents.delete(m.id); sim.monsters.delete(m); }
  at(p, centerX(-150), -150);
  p.input.mx = 1;
  run(sim, 30);
  const [, r] = edges(p.z);
  assert.ok(p.x <= r, 'stopped at the east wall');
  assert.ok(p.x > r - 2);
});

test('hinterlands are warded: enemies slide along the line, kin walk in', () => {
  const sim = quiet();
  const H = hinterlandOf('witch');
  const z = H.z;
  const line = wardX(H, z);
  const foe = heir(sim, 'hunter', 'Bram', 12);
  at(foe, line + 6, z);
  foe.input.mx = -1;
  run(sim, 6);
  assert.ok(foe.x >= line - 0.01, `hunter stopped at the witch ward (${foe.x} vs ${line})`);
  const kin = heir(sim, 'witch', 'Ada', 12);
  at(kin, line + 6, z);
  kin.input.mx = -1;
  run(sim, 6);
  assert.ok(kin.x < line - 10, 'witch walked into her own hinterland');
  assert.equal(hinterlandAt(kin.x, kin.z), 'witch');
});

test('no PvP on hinterland ground', () => {
  const sim = quiet();
  const H = hinterlandOf('witch');
  const a = heir(sim, 'witch', 'Ada', 10), b = heir(sim, 'hunter', 'Bram', 10);
  at(a, wardX(H, H.z) - 5, H.z); at(b, wardX(H, H.z) + 2, H.z);
  assert.equal(sim.canPvp(a, b), false);
  at(a, centerX(H.z), H.z); at(b, centerX(H.z) + 2, H.z);
  assert.equal(sim.canPvp(a, b), true);
});

test('hinterland camps bank your bag and let you craft', () => {
  const sim = quiet();
  for (const m of [...sim.monsters]) sim.despawnMonster(m);
  const p = heir(sim, 'witch', 'Ada', 9);
  const camp = sim.world.camps.find((c) => c.faction === 'witch');
  at(p, camp.x + 20, camp.z);
  p.rel = 1;
  p.bag.gold = 55; p.bag.res.herb = 4;
  p.moveTo = { x: camp.x, z: camp.z };
  run(sim, 6);
  assert.equal(p.atCamp, true);
  assert.equal(p.bag.gold, 0);
  assert.equal(p.house.stash.gold >= 55, true);
  assert.equal(sim.command(p, { c: 'craft', id: 'draught' }).ok, true);
});

test('waystones are found by walking up to them, then travelled between', () => {
  const sim = quiet();
  const p = heir(sim);
  const gate = sim.world.ways.find((w) => w.faction === 'witch' && !w.hearth);
  assert.equal(sim.command(p, { c: 'travel', id: gate.id }).ok, false, 'not found yet');
  at(p, gate.x + 1, gate.z);
  run(sim, 1);
  assert.ok(p.house.ways.includes(gate.id));
  const hearth = sim.world.ways.find((w) => w.faction === 'witch' && w.hearth);
  assert.equal(sim.command(p, { c: 'travel', id: hearth.id }).ok, true);
  run(sim, 3);
  assert.ok(Math.hypot(p.x - hearth.x, p.z - hearth.z) < 4, 'arrived at the hearth');
  const enemy = sim.world.ways.find((w) => w.faction === 'hunter');
  assert.equal(sim.command(p, { c: 'travel', id: enemy.id }).ok, false);
});

test('landmarks are discovered once and pay a little XP', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 'Ada', 5);
  const lm = sim.world.landmarks.find((l) => l.z < -VALLEY.havenEdge) || sim.world.landmarks[0];
  const xp0 = p.xp;
  at(p, lm.x, lm.z);
  run(sim, 1);
  assert.ok(p.ledger.seen.includes(lm.id));
  assert.ok(p.xp > xp0 || p.level > 5);
  const n = p.ledger.seen.length;
  run(sim, 1);
  assert.equal(p.ledger.seen.length, n);
});

test('a roused lair is yours: outsiders cannot touch its monsters, and clearing it pays', () => {
  const sim = quiet();
  for (const m of [...sim.monsters]) sim.despawnMonster(m);
  const L = sim.lairs.find((x) => x.faction === 'witch' && x.where === 'haven');
  const p = heir(sim, 'witch', 'Ada', L.lvl + 6);
  const other = heir(sim, 'witch', 'Bea', L.lvl + 6);
  at(p, L.x, L.z); at(other, L.x + 2, L.z);
  assert.equal(sim.command(p, { c: 'rouse', id: L.id }).ok, true);
  assert.equal(sim.command(other, { c: 'rouse', id: L.id }).ok, false, 'already claimed');
  const mob = sim.ents.get([...L.mobs][0]);
  assert.equal(hostile(sim, p, mob), true);
  assert.equal(hostile(sim, other, mob), false);
  // let the owner fight it out
  const gold0 = p.bag.gold;
  for (let i = 0; i < 20 * 120 && L.state === 'active'; i++) {
    p.lastAct = sim.time; other.lastAct = sim.time;
    if (p.hp < p.maxHp * 0.5) p.hp = p.maxHp;
    sim.step(); sim.takeEvents();
  }
  assert.equal(L.state, 'idle');
  assert.equal(p.ledger.lairs, 1);
  assert.ok(p.bag.gold > gold0);
  assert.ok(p.bag.items.length >= 1, 'the chest holds gear');
  assert.equal(other.ledger.lairs || 0, 0);
  assert.equal(sim.command(p, { c: 'rouse', id: L.id }).ok, false, 'House cooldown');
});

test('errands: take one, do it, get paid', () => {
  const sim = quiet();
  for (const m of [...sim.monsters]) sim.despawnMonster(m);
  const p = heir(sim, 'witch', 'Ada', 6);
  assert.ok(p.quests.offers.length >= 2, 'the board has offers');
  // force a gather errand we can finish
  p.quests.offers.unshift({ id: 999, k: 'gather', key: 'gather:herb', res: 'herb', need: 2, have: 0, title: 'Herbs', desc: '', lvl: 6, rw: { xp: 50, gold: 30, gear: false } });
  assert.equal(sim.command(p, { c: 'qtake', id: 999 }).ok, true);
  const node = sim.nodes.find((n) => n.k === 'herb' && n.z < -VALLEY.havenEdge);
  at(p, node.x + 0.5, node.z);
  const g0 = p.bag.gold;
  sim.command(p, { c: 'gather', id: node.id });
  run(sim, 3);
  assert.equal(p.quests.active.find((q) => q.id === 999), undefined, 'done and removed');
  assert.ok(p.bag.gold >= g0 + 30);
  assert.equal(p.ledger.quests, 1);
  // three at most
  while (p.quests.active.length < 3 && p.quests.offers.length) sim.command(p, { c: 'qtake', id: p.quests.offers[0].id });
  if (p.quests.offers.length) assert.equal(sim.command(p, { c: 'qtake', id: p.quests.offers[0].id }).ok, false);
});

test('errand XP is sized to the level', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 'Ada', 10);
  for (const q of p.quests.offers) assert.ok(q.rw.xp > xpToNext(10) * 0.1 && q.rw.xp < xpToNext(10) * 0.7);
});

test('heirlooms get a name and remember who carried them', () => {
  const sim = quiet();
  const p = heir(sim, 'hunter', 'Bram', 16);
  p.house.perks.heirloom = 1;
  at(p, 0, 0);
  sim.kill(p, null);
  const it = p.house.heirloom.weapon;
  assert.match(it.hn, /^Bram I’s /);
  assert.equal(it.hh[0].n, 'Bram I');
  const next = sim.raiseHeir(p);
  assert.equal(next.equip.weapon.hn, it.hn);
});

test('far-off monsters sleep and wake when someone comes', () => {
  const sim = quiet();
  run(sim, 2);
  assert.ok([...sim.monsters].every((m) => m.asleep || m.boss), 'an empty valley sleeps');
  const p = heir(sim, 'witch', 'Ada', 18);
  at(p, 0, 0);
  run(sim, 2);
  const near = [...sim.monsters].filter((m) => Math.hypot(m.x - p.x, m.z - p.z) < 40);
  assert.ok(near.length > 0 && near.every((m) => !m.asleep));
});

test('every seed builds a valley with lairs, camps and waystones on both sides', () => {
  for (const seed of [1, 2, 3, 99, 20261204]) {
    const w = buildWorld(seed);
    for (const f of ['witch', 'hunter']) {
      assert.ok(w.lairs.filter((l) => l.faction === f).length >= 6, `${seed} ${f} lairs`);
      assert.ok(w.lairs.some((l) => l.faction === f && l.where === 'hinterland'), `${seed} ${f} hinterland lair`);
      assert.equal(w.ways.filter((x) => x.faction === f).length, 8);
    }
    for (const l of w.lairs) assert.ok(outside(l.x, l.z) < -8, 'lairs sit well inside the walls');
    for (const s of w.spawns) {
      const ward = wardAt(s.x, s.z);
      assert.ok(outside(s.x, s.z) < 0);
      void ward;
    }
    assert.ok(w.landmarks.length >= 50);
  }
});

test('an heir saved in the old valley wakes at the hearth, not in the wilds', () => {
  const sim = quiet();
  const h = sim.createHouse({ name: 'Old', given: 'Ivo', faction: 'witch', human: true });
  // a 0.1 save: no world generation tag, standing where the old town was
  const st = sim.restoreHeirState({ level: 7, xp: 0, x: 0, z: -205, ledger: { born: -60 } });
  assert.equal(st.x, undefined);
  const p = sim.spawnHeir(h, { human: true, state: st });
  const t = sim.world.towns.witch;
  assert.ok(Math.hypot(p.x - t.hearth.x, p.z - t.hearth.z) < 6);
  assert.equal(p.level, 7);
  // a current save keeps its place
  const cur = sim.restoreHeirState(sim.heirState(p));
  assert.equal(cur.x, p.x);
});

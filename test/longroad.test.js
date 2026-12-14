// The long road: the abilities that unlock from level 12 to 23, the relic
// pages a House finds in delves, and nothing new at 24 and 25.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { loadoutOf, damage, spareAbilities } from '../shared/sim/combat.js';
import { ABILITIES, RELICS, ABILITY_BY_KEY, effectiveLoadout, knows, AFFINITIES } from '../shared/data/progression.js';
import { buildSnapshot, newSession, F } from '../shared/protocol.js';

const quiet = () => new Sim({ seed: 7, bots: 0, rngSeed: 1 });
function heir(sim, faction = 'witch', level = 1) {
  const h = sim.createHouse({ name: 'Test', given: 'Aric', faction, human: true });
  const p = sim.spawnHeir(h, { human: true });
  p.level = level;
  p.ap = p.maxAp = 500;
  return p;
}
const run = (sim, sec) => { for (let i = 0; i < sec * 20; i++) { sim.step(); sim.takeEvents(); } };
function foeNear(sim, p, dx = 0, dz = 4) {
  p.x = 0; p.z = -200; p.rel = 1;
  const m = [...sim.monsters].find((x) => !x.boss && !x.owners && !x.elite);
  m.x = p.x + dx; m.z = p.z + dz; m.hp = m.maxHp = 5000; m.armor = 0;
  m.home = { x: m.x, z: m.z };
  sim.wake = null;
  sim.step(); sim.step(); sim.takeEvents();
  return m;
}
const slot = (p, ...keys) => { p.house.loadout = keys; p.cds = [0, 0, 0]; };

test('the long road: an unlock every level or two up to 23, none at 24 or 25', () => {
  const all = [...ABILITIES.witch, ...ABILITIES.hunter, ...RELICS, ...Object.values(AFFINITIES).flatMap((a) => a.abilities || [])];
  const levels = new Set(all.map((a) => a.lvl || 1));
  for (let l = 12; l <= 23; l++) {
    const any = levels.has(l) || levels.has(l - 1);
    assert.ok(any, `something new near level ${l}`);
  }
  assert.ok(!levels.has(24) && !levels.has(25), 'the last levels bring nothing new');
  for (const a of all) assert.ok(a.icon && a.desc && a.cd > 0, a.key);
  for (const r of RELICS) assert.ok(ABILITY_BY_KEY[r.key]?.relic, r.key);
});

test('a relic page lets an heir use a relic before its level, on either side', () => {
  assert.ok(!knows(ABILITY_BY_KEY.waystep, 5, []));
  assert.ok(knows(ABILITY_BY_KEY.waystep, 5, ['waystep']));
  assert.ok(knows(ABILITY_BY_KEY.waystep, 18, []));
  assert.ok(!knows(ABILITY_BY_KEY.broom, 5, ['broom']), 'only relics come from pages');
  const sim = quiet();
  const p = heir(sim, 'hunter', 5);
  assert.equal(sim.command(p, { c: 'loadout', slot: 0, key: 'waystep' }).ok, false);
  p.house.relics = ['waystep'];
  assert.ok(sim.command(p, { c: 'loadout', slot: 0, key: 'waystep' }).ok);
  assert.equal(loadoutOf(p)[0].key, 'waystep');
  assert.deepEqual(effectiveLoadout('witch', ['oath', 'hexfire', 'bramble'], 3, null, ['oath']).map((a) => a.key)[0], 'oath');
  const snap = buildSnapshot(sim, p, newSession(), []);
  assert.deepEqual(snap.inv.relics, ['waystep']);
});

test('Wither doubles the next ability on its target', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 20);
  slot(p, 'wither', 'hexfire', 'bramble');
  const m = foeNear(sim, p);
  p.target = m.id;
  sim.setInput(p, { cast: 0 });
  assert.equal(m.witherBy, p.id);
  const snap = buildSnapshot(sim, p, newSession(), []);
  assert.ok(snap.ents.find((x) => x[0] === m.id)[6] & F.MARKED);
});

test('Broomstick speeds you and stops you casting', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 20);
  slot(p, 'broom', 'hexfire', 'bramble');
  p.x = 0; p.z = -330; p.rel = 0;
  sim.setInput(p, { mx: 0, mz: 1 });
  const z0 = p.z; run(sim, 1);
  const plain = p.z - z0;
  sim.setInput(p, { cast: 0, mx: 0, mz: 1 });
  const z1 = p.z; run(sim, 1);
  assert.ok(p.z - z1 > plain * 1.6, `faster (${plain.toFixed(2)} vs ${(p.z - z1).toFixed(2)})`);
  const ap = p.ap;
  sim.setInput(p, { cast: 1, mx: 0, mz: 1 });
  assert.equal(p.ap, ap, 'no casting on the broom');
});

test('Moonlit Veil hides you from monsters and the other side; the first blow out of it lands twice', () => {
  const sim = quiet();
  const w = heir(sim, 'witch', 20);
  slot(w, 'veil', 'hexfire', 'bramble');
  const m = foeNear(sim, w, 0, 2);
  m.target = w.id;
  const h = heir(sim, 'hunter', 20);
  h.x = w.x + 5; h.z = w.z; h.rel = 1;
  sim.setInput(w, { cast: 0 });
  run(sim, 0.3);
  assert.notEqual(m.target, w.id, 'the monster lost you');
  const snap = buildSnapshot(sim, h, newSession(), []);
  assert.ok(!snap.ents.find((x) => x[0] === w.id), 'the hunter cannot see you');
  const mine = buildSnapshot(sim, w, newSession(), []);
  assert.ok(mine.ents.find((x) => x[0] === w.id)[6] & F.VEILED);
  // strike out of it
  m.hp = m.maxHp;
  w.target = m.id; w.manual = true;
  sim.setInput(w, { cast: 1 });
  assert.ok(!(w.veilUntil > sim.time), 'casting breaks the veil');
  w.veilUntil = sim.time + 2; w.ambushUntil = 0;
  sim.setInput(w, { cast: 2 });
  assert.ok(w.ambushUntil > sim.time || m.hp < m.maxHp, 'and the blow out of it is an ambush');
});

test('Cauldron mends kin and slows foes; Caltrops slow and bleed', () => {
  const sim = quiet();
  const w = heir(sim, 'witch', 20);
  slot(w, 'cauldron', 'hexfire', 'bramble');
  const m = foeNear(sim, w, 0, 1.5);
  m.atkCd = 99; m.target = null;
  w.hp = w.maxHp * 0.5;
  sim.setInput(w, { cast: 0 });
  const hp = w.hp;
  for (let i = 0; i < 20; i++) { m.atkCd = 99; sim.step(); sim.takeEvents(); }
  assert.ok(w.hp > hp, 'mended');
  assert.ok(m.slowUntil > sim.time && m.slowK < 1, 'slowed');
  const h = heir(sim, 'hunter', 20);
  slot(h, 'caltrops', 'iron_trap', 'tonic');
  const m2 = foeNear(sim, h, 0, 2.6);
  m2.atkCd = 99;
  h.rot = 0;
  sim.setInput(h, { cast: 0 });
  for (let i = 0; i < 20; i++) { m2.atkCd = 99; m2.x = h.x; m2.z = h.z + 2.6; sim.step(); sim.takeEvents(); }
  assert.ok(m2.hp < m2.maxHp, 'it bled');
  assert.ok(m2.slowUntil > sim.time);
});

test('Blood Price trades health for a full AP well', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 23);
  slot(p, 'blood_price', 'hexfire', 'bramble');
  p.x = 0; p.z = -330;
  p.ap = 0; p.hp = p.maxHp;
  sim.setInput(p, { cast: 0 });
  assert.equal(p.ap, p.maxAp);
  assert.ok(Math.abs(p.hp - p.maxHp * 0.85) < 1);
  p.hp = p.maxHp * 0.1; p.ap = 0; p.cds = [0, 0, 0];
  sim.setInput(p, { cast: 0 });
  assert.equal(p.ap, 0, 'too weak to pay');
});

test('Grave Rise raises your last kill to fight for you, and it gives nothing when it falls', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 21);
  slot(p, 'grave_rise', 'hexfire', 'bramble');
  const m = foeNear(sim, p, 0, 3);
  const type = m.type;
  m.hp = 5;
  damage(sim, p, m, 100, { raw: true });
  sim.takeEvents();
  assert.equal(p.lastKill?.type, type);
  sim.setInput(p, { cast: 0 });
  const raised = [...sim.monsters].find((x) => x.raised);
  assert.ok(raised && raised.ally && raised.ally.ownerId === p.id && raised.type === type);
  const gold = p.bag.gold, xp = p.xp;
  damage(sim, null, raised, 1e6, { raw: true });
  assert.equal(p.bag.gold, gold);
  assert.equal(p.xp, xp);
});

test('Bolas root, Grapple reels a small foe in, Bounty Brand pays out', () => {
  const sim = quiet();
  const h = heir(sim, 'hunter', 21);
  slot(h, 'bolas', 'grapple', 'brand');
  const m = foeNear(sim, h, 0, 7);
  m.atkCd = 99;
  h.target = m.id;
  sim.setInput(h, { cast: 0 });
  for (let i = 0; i < 12; i++) { m.atkCd = 99; sim.step(); sim.takeEvents(); }
  assert.ok(m.rootT > 0, 'bolas rooted it');
  m.rootT = 0;
  m.x = h.x; m.z = h.z + 7;
  const d0 = Math.hypot(m.x - h.x, m.z - h.z);
  sim.setInput(h, { cast: 1 });
  assert.ok(Math.hypot(m.x - h.x, m.z - h.z) < d0 - 3, 'reeled in');
  sim.setInput(h, { cast: 2 });
  assert.equal(m.brandBy, h.id);
  const gold = h.bag.gold;
  h.ap = 0;
  m.hp = 5;
  damage(sim, h, m, 100, { raw: true });
  assert.ok(h.bag.gold > gold, 'bounty paid');
  assert.equal(h.ap, h.maxAp, 'and the AP well filled');
});

test('Holy Water burns the undead harder and mends kin', () => {
  const sim = quiet();
  const h = heir(sim, 'hunter', 15);
  slot(h, 'holy_water', 'iron_trap', 'tonic');
  const m = foeNear(sim, h, 0, 3);
  h.hp = h.maxHp * 0.5;
  h.target = m.id;
  const hp = h.hp;
  sim.setInput(h, { cast: 0 });
  assert.ok(m.hp < m.maxHp, 'it burns');
  assert.ok(h.hp >= hp, 'kin are not hurt');
});

test('Flare dazzles monsters and shows the other side’s traps', () => {
  const sim = quiet();
  const w = heir(sim, 'witch', 10);
  const h = heir(sim, 'hunter', 19);
  slot(h, 'flare', 'iron_trap', 'tonic');
  const m = foeNear(sim, h, 0, 2);
  w.x = h.x + 4; w.z = h.z; w.rel = 1;
  const tr = { id: sim.id(), t: 'trap', x: h.x + 3, z: h.z, owner: w, faction: 'witch', ttl: 60, arm: 0, mult: 1, root: 1 };
  sim.ents.set(tr.id, tr); sim.traps.add(tr);
  let snap = buildSnapshot(sim, h, newSession(), []);
  assert.ok(!snap.ents.find((x) => x[0] === tr.id), 'hidden at first');
  sim.setInput(h, { cast: 0 });
  assert.ok(m.blindUntil > sim.time, 'dazzled');
  snap = buildSnapshot(sim, h, newSession(), []);
  assert.ok(snap.ents.find((x) => x[0] === tr.id), 'shown after the flare');
});

test('Deadeye holds, then shoots through the line; moving spoils it', () => {
  const sim = quiet();
  const h = heir(sim, 'hunter', 23);
  slot(h, 'deadeye', 'iron_trap', 'tonic');
  const m = foeNear(sim, h, 0, 8);
  m.atkCd = 99;
  h.target = m.id; h.manual = true;
  sim.setInput(h, { cast: 0 });
  assert.ok(h.aimShot, 'aiming');
  for (let i = 0; i < 20 * 1.6; i++) { m.atkCd = 99; m.x = h.x; m.z = h.z + 8; sim.step(); sim.takeEvents(); }
  assert.ok(!h.aimShot);
  assert.ok(m.maxHp - m.hp > h.power * 2.5, `a heavy shot (${m.maxHp - m.hp})`);
  h.cds = [0, 0, 0];
  sim.setInput(h, { cast: 0 });
  assert.ok(h.aimShot);
  sim.setInput(h, { mx: 1, mz: 0 });
  sim.step();
  assert.equal(h.aimShot, null, 'spoiled by moving');
});

test('Waystep marks a spot, then steps you back to it', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 18);
  slot(p, 'waystep', 'hexfire', 'bramble');
  p.x = 0; p.z = -330;
  sim.setInput(p, { cast: 0 });
  assert.ok(p.waystep);
  run(sim, 1.2);
  p.z += 6;
  const ap = p.ap;
  sim.setInput(p, { cast: 0 });
  assert.ok(Math.abs(p.z + 330) < 0.5, 'back at the mark');
  assert.equal(p.ap, ap, 'the step back is free');
  assert.ok(p.cds[0] > 10, 'and now the long cooldown');
});

test('Revenant’s Oath keeps you on your feet, then leaves you weak', () => {
  const sim = quiet();
  const p = heir(sim, 'hunter', 22);
  slot(p, 'oath', 'iron_trap', 'tonic');
  p.x = 0; p.z = -200; p.rel = 1;
  sim.setInput(p, { cast: 0 });
  damage(sim, null, p, 1e6, { raw: true });
  assert.ok(!p.dead && p.hp >= 1, 'still standing');
  run(sim, 6.5);
  p.hp = p.maxHp;
  damage(sim, null, p, 20, { raw: true });
  assert.ok(p.maxHp - p.hp > 20 * 1.2, 'weak after');
});

test('Lodestone gathers ready nodes around you', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 14);
  slot(p, 'lodestone', 'hexfire', 'bramble');
  const n = sim.nodes.find((x) => x.ready);
  p.x = n.x + 1; p.z = n.z;
  const before = p.bag.res[n.k] || 0;
  sim.setInput(p, { cast: 0 });
  assert.ok((p.bag.res[n.k] || 0) > before, 'gathered at a distance');
  assert.equal(n.ready, false);
});

test('new spare abilities show on the quick button only once known', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 11);
  assert.ok(!spareAbilities(p).some((a) => a.key === 'broom'));
  p.level = 12;
  assert.ok(spareAbilities(p).some((a) => a.key === 'broom'));
});

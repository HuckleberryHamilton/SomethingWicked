// Ability loadouts: the House remembers the arc, swaps are checked by the sim,
// and the new ability kinds (drain, snipe, blink, mark) do what they say.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { loadoutOf, damage } from '../shared/sim/combat.js';
import { ABILITIES, cleanLoadout, effectiveLoadout, defaultLoadout } from '../shared/data/progression.js';
import { buildSnapshot, newSession, F } from '../shared/protocol.js';

const quiet = () => new Sim({ seed: 7, bots: 0, rngSeed: 1 });
function heir(sim, faction = 'witch', level = 1) {
  const h = sim.createHouse({ name: 'Test', given: 'Aric', faction, human: true });
  const p = sim.spawnHeir(h, { human: true });
  p.level = level;
  return p;
}
const run = (sim, sec) => { for (let i = 0; i < sec * 20; i++) { sim.step(); sim.takeEvents(); } };

/** A monster parked next to the heir, out in the frontier where nothing is warded. */
function foeNear(sim, p, dx = 0, dz = 4) {
  p.x = 0; p.z = -200; p.rel = 1;
  const m = [...sim.monsters].find((x) => !x.boss && !x.owners);
  m.x = p.x + dx; m.z = p.z + dz; m.hp = m.maxHp = 5000; m.armor = 0;
  m.home = { x: m.x, z: m.z };
  sim.wake = null; // re-mark the awake cells around the heir's new spot
  sim.step(); sim.step(); sim.takeEvents();
  return m;
}

test('every faction has thirteen abilities, three to start, all with an icon', () => {
  for (const f of ['witch', 'hunter']) {
    assert.equal(ABILITIES[f].length, 13);
    assert.deepEqual(defaultLoadout(f), ABILITIES[f].slice(0, 3).map((a) => a.key));
    for (const a of ABILITIES[f]) assert.ok(a.icon && a.cd > 0 && a.lvl >= 1, a.key);
  }
  assert.deepEqual(cleanLoadout('witch', ['volley', 'hexfire', 'bramble']), defaultLoadout('witch'), 'other faction rejected');
  assert.deepEqual(cleanLoadout('witch', ['hexfire', 'hexfire', 'bramble']), defaultLoadout('witch'), 'duplicates rejected');
});

test('a fresh heir of a veteran House still gets a full arc', () => {
  const ab = effectiveLoadout('witch', ['frailty', 'crow_step', 'hexfire'], 1).map((a) => a.key);
  assert.equal(new Set(ab).size, 3);
  assert.ok(ab.includes('hexfire'));
  assert.ok(!ab.includes('frailty') && !ab.includes('crow_step'));
});

test('loadout swaps: locked abilities refused, swaps trade cooldowns, the field costs a cooldown', () => {
  const sim = quiet();
  const p = heir(sim, 'hunter', 3);
  assert.equal(sim.command(p, { c: 'loadout', slot: 0, key: 'silver_stake' }).ok, false, 'level 4 ability at level 3');
  p.level = 12;
  p.cds = [5, 0, 0];
  assert.ok(sim.command(p, { c: 'loadout', slot: 2, key: 'volley' }).ok);
  assert.deepEqual(p.house.loadout, ['tonic', 'iron_trap', 'volley']);
  assert.deepEqual(p.cds, [0, 0, 5], 'cooldowns follow the ability');
  // at home a new ability is ready at once; in the field it attunes
  p.rel = 0;
  sim.command(p, { c: 'loadout', slot: 0, key: 'silver_stake' });
  assert.equal(p.cds[0], 0);
  p.rel = 1;
  sim.command(p, { c: 'loadout', slot: 1, key: 'mark' });
  assert.ok(p.cds[1] > 10);
  assert.equal(sim.command(p, { c: 'loadout', slot: 1, key: 'hexfire' }).ok, false, 'not a hunter ability');
  const snap = buildSnapshot(sim, p, newSession(), []);
  assert.deepEqual(snap.me.ab, ['silver_stake', 'mark', 'volley']);
  assert.equal(snap.me.cdm[1], 14);
});

test('Soul Leech heals the caster', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 10);
  p.house.loadout = ['soul_leech', 'bramble', 'ward_shell'];
  const m = foeNear(sim, p);
  p.hp = p.maxHp * 0.4;
  const before = p.hp;
  m.target = null; m.atkCd = 99;
  sim.setInput(p, { cast: 0 });
  assert.ok(p.cds[0] > 0);
  for (let i = 0; i < 20; i++) { m.atkCd = 99; sim.step(); sim.takeEvents(); }
  assert.ok(m.hp < m.maxHp, 'it hurt');
  assert.ok(p.hp > before, 'and healed');
});

test('Hunter\u2019s Mark makes a foe take more harm and shows on the wire', () => {
  const sim = quiet();
  const p = heir(sim, 'hunter', 12);
  p.house.loadout = ['mark', 'iron_trap', 'tonic'];
  const m = foeNear(sim, p);
  m.hp = m.maxHp;
  damage(sim, null, m, 100, { raw: true });
  const plain = m.maxHp - m.hp;
  sim.setInput(p, { cast: 0 });
  assert.ok(m.markUntil > sim.time, 'marked');
  m.hp = m.maxHp;
  damage(sim, null, m, 100, { raw: true });
  const marked = m.maxHp - m.hp;
  assert.ok(Math.abs(marked / plain - 1.25) < 0.01, `+25% (${plain} -> ${marked})`);
  const snap = buildSnapshot(sim, p, newSession(), []);
  const e = snap.ents.find((x) => x[0] === m.id);
  assert.ok(e[6] & F.MARKED);
  run(sim, 7);
  assert.ok(!(m.markUntil > sim.time), 'and it wears off');
});

test('Crow Step and Smoke Step move you and stay inside the walls', () => {
  const sim = quiet();
  const w = heir(sim, 'witch', 10);
  w.house.loadout = ['crow_step', 'bramble', 'ward_shell'];
  w.x = 0; w.z = -330; w.rot = 0;
  const z0 = w.z;
  sim.setInput(w, { cast: 0 });
  run(sim, 0.5);
  assert.ok(w.z - z0 > 4, `stepped forward (${(w.z - z0).toFixed(2)})`);
  const h = heir(sim, 'hunter', 10);
  h.house.loadout = ['smoke_step', 'iron_trap', 'tonic'];
  const m = foeNear(sim, h, 0, 2);
  h.target = m.id;
  const d0 = Math.hypot(m.x - h.x, m.z - h.z);
  sim.setInput(h, { cast: 0 });
  assert.ok(m.rootT > 0, 'the smoke roots the foe');
  run(sim, 0.5);
  assert.ok(Math.hypot(m.x - h.x, m.z - h.z) > d0 + 3, 'leapt away');
});

test('Silver Stake lands one heavy bolt', () => {
  const sim = quiet();
  const p = heir(sim, 'hunter', 10);
  p.house.loadout = ['silver_stake', 'iron_trap', 'tonic'];
  const m = foeNear(sim, p, 0, 6);
  m.hp = m.maxHp;
  sim.setInput(p, { cast: 0 });
  assert.equal(loadoutOf(p)[0].key, 'silver_stake');
  const bolt = [...sim.ents.values()].find((e) => e.t === 'proj' && e.kind === 'stake');
  assert.ok(bolt, 'a stake is in the air');
  assert.ok(bolt.raw > p.power * 2.9);
});

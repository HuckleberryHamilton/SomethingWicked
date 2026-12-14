// Hats and boots: two new worn slots with clear jobs (hats: crit and AP back;
// boots: move speed and a quicker dodge), dyed robes the player can pick, and
// the gear-look every other client needs to dress the heir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Sim } from '../shared/sim/sim.js';
import { ITEMS, RECIPES, gearStats, recipeAllowed } from '../shared/data/items.js';
import { EQUIP_SLOTS } from '../shared/sim/guard.js';
import { upgradeHeir } from '../shared/save.js';
import { buildSnapshot, newSession, invData, gearLook } from '../shared/protocol.js';
import { DYES, ARMOR_DYE, HAT_LOOK, BOOT_LOOK, dyeOf, cleanDye } from '../shared/data/looks.js';
import { DODGE } from '../shared/data/progression.js';

const quiet = (o = {}) => new Sim({ seed: 7, bots: 0, rngSeed: 3, ...o });
function heir(sim, faction = 'witch', given = 'Mira') {
  const h = sim.createHouse({ name: 'Thorne', given, faction, human: true });
  return sim.spawnHeir(h, { human: true });
}
const HATS = Object.entries(ITEMS).filter(([, d]) => d.slot === 'hat');
const BOOTS = Object.entries(ITEMS).filter(([, d]) => d.slot === 'boots');

test('each side has hats and boots to find and to craft, and each has a look', () => {
  assert.deepEqual(EQUIP_SLOTS, ['weapon', 'armor', 'trinket', 'hat', 'boots']);
  for (const fac of ['witch', 'hunter']) {
    for (const name of ['hats', 'boots']) {
      const mine = (name === 'hats' ? HATS : BOOTS).filter(([, d]) => d.fac === fac);
      assert.ok(mine.length >= 4, `${fac} ${name}`);
      assert.ok(new Set(mine.map(([, d]) => d.tier)).size >= 3, `${fac} ${name} span the tiers`);
      for (const [k] of mine) assert.ok(RECIPES.some((r) => r.out.item === k && recipeAllowed(r, fac)), `${k} can be crafted`);
    }
  }
  for (const [k] of HATS) assert.ok(HAT_LOOK[k], `${k} has a hat look`);
  for (const [k] of BOOTS) assert.ok(BOOT_LOOK[k], `${k} has a boot look`);
  assert.ok(ITEMS.feathercap && ITEMS.red_slippers && ITEMS.red_riding_boots, 'feathercaps and red boots');
});

test('a hat gives AP back faster, boots give a quicker dodge, both stay under their caps', () => {
  for (const [k] of HATS) { const s = gearStats({ k, q: 4, il: 30 }); assert.ok(s.wit > 0 && s.wit <= 0.35, k); }
  for (const [k] of BOOTS) { const s = gearStats({ k, q: 4, il: 30 }); assert.ok(s.swift > 0 || s.nimble > 0, k); assert.ok(s.pow === 0, `${k} adds no power`); }
  const sim = quiet();
  const p = heir(sim);
  const base = { speed: p.speed, apr: p.apRegen || 1, dodge: p.dodgeMax || DODGE.cd };
  p.rel = 0;
  p.bag.items.push({ k: 'starwoven_hat', q: 2, il: 20, u: 801 }, { k: 'moonstep_boots', q: 2, il: 20, u: 802 });
  assert.ok(sim.command(p, { c: 'equip', u: 801 }).ok);
  assert.ok(sim.command(p, { c: 'equip', u: 802 }).ok);
  assert.equal(p.equip.hat.k, 'starwoven_hat');
  assert.equal(p.equip.boots.k, 'moonstep_boots');
  assert.ok(p.apRegen > base.apr, 'the hat brings AP back faster');
  assert.ok(p.dodgeMax < base.dodge, 'the boots make the dodge come back sooner');
  assert.ok(p.speed > base.speed, 'the boots are fleet');
  // the wrong side's hat won't go on
  p.bag.items.push({ k: 'capotain', q: 0, il: 5, u: 803 });
  assert.ok(!sim.command(p, { c: 'equip', u: 803 }).ok, "a witch can't wear a witchfinder's hat");
  // unequip puts it back in the bag
  assert.ok(sim.command(p, { c: 'unequip', slot: 'hat' }).ok);
  assert.equal(p.equip.hat, null);
});

test('an old heir saved before hats and boots loads with empty slots', () => {
  const FX = JSON.parse(readFileSync(new URL('./fixtures/save-rev5.json', import.meta.url), 'utf8'));
  assert.ok(!('hat' in FX.heir.equip), 'the fixture is from before hats');
  const st = upgradeHeir(structuredClone(FX.heir));
  assert.equal(st.equip.hat, null);
  assert.equal(st.equip.boots, null);
  assert.equal(st.equip.weapon?.k, FX.heir.equip.weapon?.k, 'the weapon is still there');
});

test('the robe takes its colour from the armor unless the player picks one, and the choice saves', () => {
  for (const k of Object.keys(ARMOR_DYE)) assert.ok(ITEMS[k]?.slot === 'armor', `${k} is armor`);
  assert.equal(dyeOf('witch', null, undefined), 0);
  assert.equal(dyeOf('hunter', null, undefined), 1);
  assert.equal(dyeOf('witch', null, 'starlit_vestments'), ARMOR_DYE.starlit_vestments);
  assert.equal(dyeOf('witch', 4, 'starlit_vestments'), 4, 'a pick beats the gear');
  assert.equal(cleanDye(99), null);
  assert.equal(cleanDye('3'), null);
  const sim = quiet();
  const p = heir(sim);
  assert.ok(sim.command(p, { c: 'dye', i: 4 }).ok);
  assert.equal(invData(sim, p).dye, 4);
  assert.equal(gearLook(p)[2], 4);
  assert.equal(sim.heirState(p).dye, 4, 'the pick is saved with the heir');
  sim.command(p, { c: 'dye', i: 'red' });
  assert.equal(p.dye, null, 'junk resets to the gear colour');
  assert.ok(DYES.length >= 10);
});

test('everyone nearby sees the hat, boots, dye and trinket in the snapshot', () => {
  const sim = quiet();
  const p = heir(sim);
  const q = heir(sim, 'witch', 'Ada');
  q.x = p.x + 2; q.z = p.z;
  q.rel = 0;
  q.bag.items.push({ k: 'pointed_hat', q: 0, il: 3, u: 812 }, { k: 'red_slippers', q: 0, il: 3, u: 813 });
  sim.command(q, { c: 'equip', u: 812 });
  sim.command(q, { c: 'equip', u: 813 });
  sim.step();
  const snap = buildSnapshot(sim, p, newSession(), []);
  const row = snap.ents.find((e) => e[0] === q.id);
  assert.ok(row, 'the other heir is in view');
  const gl = row[10];
  assert.equal(gl[0], 'pointed_hat');
  assert.equal(gl[1], 'red_slippers');
  assert.equal(gl[2], 0, 'a patched robe reads hedge violet');
});

// rev27: gear above the heir's level plus GEAR_BUFFER works as that level,
// and grows into its full strength as the heir levels (Ham, Jan 2: option 1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import * as eco from '../shared/sim/economy.js';
import { gearStats, worksAt, GEAR_BUFFER } from '../shared/data/items.js';

const quiet = () => new Sim({ seed: 7, bots: 0, rngSeed: 1 });
function heir(sim, level) {
  const h = sim.createHouse({ name: 'TestLv' + level, given: 'Ada', faction: 'witch', human: true });
  return sim.spawnHeir(h, { human: true, state: { level } });
}

test('worksAt holds a piece to the wearer level plus the buffer', () => {
  const it = { k: 'hawthorn_wand', il: 16, q: 0 };
  assert.equal(GEAR_BUFFER, 5);
  assert.equal(worksAt(it, 1), 6);
  assert.equal(worksAt(it, 11), 16);
  assert.equal(worksAt(it, 20), 16);
  assert.equal(worksAt(it), 16, 'no wearer: its own level');
  assert.ok(gearStats(it, 1).pow < gearStats(it).pow);
  assert.equal(gearStats(it, 1).pow, gearStats({ ...it, il: 6 }).pow);
});

test('a level 1 heir with a level 16 wand hits like level 6 gear, and grows into it', () => {
  const sim = quiet();
  const low = heir(sim, 1);
  const wand = eco.makeItem(sim, 'hawthorn_wand', 16, 0);
  const six = eco.makeItem(sim, 'hawthorn_wand', 6, 0);
  low.bag.items.push(six);
  assert.equal(sim.command(low, { c: 'equip', u: six.u }).ok, true);
  const p6 = low.power;
  low.bag.items.push(wand);
  assert.equal(sim.command(low, { c: 'equip', u: wand.u }).ok, true, 'it can still be worn');
  assert.equal(low.power, p6, 'but only as strong as level 6');
  // level up to 11: full strength
  const full = heir(sim, 11);
  const wand2 = eco.makeItem(sim, 'hawthorn_wand', 16, 0);
  full.bag.items.push(wand2);
  sim.command(full, { c: 'equip', u: wand2.u });
  const base11 = heir(sim, 11);
  assert.ok(full.power - base11.power > p6 - heir(sim, 1).power, 'more from the same wand at 11');
  // levelling recalculates as you go
  const before = low.power;
  sim.grantXp(low, 500);
  assert.ok(low.level > 1 && low.power > before);
});

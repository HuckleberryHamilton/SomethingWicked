// Loot on the ground: a kill's loot falls where the monster died and waits
// for its earner a while; gear dropped from the bag or stash lies for anyone
// to tap and take. Never duplicated, never in two places.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import * as eco from '../shared/sim/economy.js';
import { onDeath } from '../shared/sim/monsters.js';
import { buildSnapshot, newSession } from '../shared/protocol.js';

const quiet = () => new Sim({ seed: 7, bots: 0, rngSeed: 1 });
function heir(sim, faction = 'witch', given = 'Aric', level = 5) {
  const h = sim.createHouse({ name: 'Test' + given, given, faction, human: true });
  return sim.spawnHeir(h, { human: true, state: { level } });
}
const step = (sim, n = 1) => { for (let i = 0; i < n; i++) { sim.step(); sim.takeEvents(); } };
const at = (p, x, z) => { p.x = x; p.z = z; };
const piles = (sim) => [...sim.caches].filter((c) => sim.ents.has(c.id));
const clear = (sim) => { for (const m of [...sim.monsters]) sim.despawnMonster(m); };
/** Every place an item with this id could be. */
function wheres(sim, u) {
  const out = [];
  for (const p of sim.players) {
    if (p.bag.items.some((i) => i.u === u)) out.push(p.name + ' bag');
    if (Object.values(p.equip).some((i) => i && i.u === u)) out.push(p.name + ' worn');
  }
  for (const h of sim.houses.values()) if (h.stash.items.some((i) => i.u === u)) out.push(h.name + ' stash');
  for (const c of piles(sim)) if (c.loot.items.some((i) => i.u === u)) out.push('ground');
  return out;
}
function kill(sim, p, where) {
  const m = sim.spawnMonster({ type: 'gorblet', x: where.x, z: where.z, lvl: 3 }, 3, { spread: 0 });
  onDeath(sim, m, p);
  return m;
}

test("a kill's loot falls to the ground, not into the bag, and is the killer's for a while", () => {
  const sim = quiet(); clear(sim);
  const p = heir(sim, 'witch', 'Ada'), o = heir(sim, 'witch', 'Bea');
  p.autoOn = false; o.autoOn = false;
  at(p, p.x, p.z); at(o, p.x + 30, p.z);
  const g0 = p.bag.gold;
  kill(sim, p, { x: p.x + 8, z: p.z });
  assert.equal(p.bag.gold, g0, 'nothing handed over');
  const [c] = piles(sim);
  assert.ok(c && c.kind === eco.PILE.KILL && c.loot.gold > 0, 'a pile of kill loot');
  // another kill close by adds to the same pile
  kill(sim, p, { x: p.x + 9, z: p.z });
  assert.equal(piles(sim).length, 1);
  // someone else walks over it: not theirs yet
  at(o, c.x, c.z); step(sim, 8);
  assert.ok(sim.ents.has(c.id), 'still there');
  assert.equal(sim.command(o, { c: 'take', id: c.id }).ok, false);
  // the killer walks over it and scoops it up
  at(o, p.x + 30, p.z);
  const gold = c.loot.gold;
  at(p, c.x + 0.5, c.z); step(sim, 8);
  assert.equal(p.bag.gold, g0 + gold);
  assert.ok(!sim.ents.has(c.id), 'gone once taken');
});

test("after a minute unclaimed kill loot is anyone's, and it fades in the end", () => {
  const sim = quiet(); clear(sim);
  const p = heir(sim, 'witch', 'Ada'), o = heir(sim, 'witch', 'Bea');
  p.autoOn = false; o.autoOn = false;
  at(o, p.x + 30, p.z);
  kill(sim, p, { x: p.x + 8, z: p.z });
  const [c] = piles(sim);
  step(sim, 20 * (eco.LOOT_KEEP + 1));
  assert.equal(eco.mayTake(sim, o, c), true);
  at(o, c.x, c.z); step(sim, 8);
  assert.ok(!sim.ents.has(c.id), 'taken by the passer-by');
  kill(sim, p, { x: p.x + 8, z: p.z });
  const [c2] = piles(sim);
  step(sim, 20 * (eco.LOOT_TTL + 1));
  assert.ok(!sim.ents.has(c2.id), 'faded');
});

test('a party shares its kill loot', () => {
  const sim = quiet(); clear(sim);
  const p = heir(sim, 'witch', 'Ada'), o = heir(sim, 'witch', 'Bea');
  p.autoOn = false; o.autoOn = false;
  sim.command(p, { c: 'invite', id: o.id }); sim.command(o, { c: 'accept' });
  assert.ok(p.partyId && p.partyId === o.partyId);
  kill(sim, p, { x: p.x + 8, z: p.z });
  const [c] = piles(sim);
  assert.equal(eco.mayTake(sim, o, c), true);
});

test('with a full bag, gear stays on the ground and the rest is taken', () => {
  const sim = quiet(); clear(sim);
  const p = heir(sim);
  p.autoOn = false;
  while (p.bag.items.length < eco.bagCap(p)) p.bag.items.push(eco.makeItem(sim, 'hawthorn_wand', 3, 0));
  const it = eco.makeItem(sim, 'hawthorn_wand', 5, 2);
  const c = { id: sim.id(), t: 'cache', kind: eco.PILE.KILL, x: p.x + 5, z: p.z, ttl: 100, loot: { gold: 12, res: { herb: 2 }, items: [it], draughts: 0 }, from: 'Gorblet', owner: p.id, party: null, open: sim.time + 60, inst: null };
  sim.ents.set(c.id, c); sim.caches.add(c);
  const g0 = p.bag.gold;
  at(p, c.x, c.z); step(sim, 8);
  assert.equal(p.bag.gold, g0 + 12);
  assert.ok(sim.ents.has(c.id) && c.loot.items[0] === it, 'the gear waits on the ground');
  assert.deepEqual(wheres(sim, it.u), ['ground']);
  p.bag.items.pop();
  step(sim, 8);
  assert.ok(!sim.ents.has(c.id));
  assert.deepEqual(wheres(sim, it.u), [p.name + ' bag']);
});

test('drop gear from the bag: it lies on the ground until someone taps it, and is never in two places', () => {
  const sim = quiet(); clear(sim);
  const p = heir(sim, 'witch', 'Ada'), o = heir(sim, 'witch', 'Bea');
  p.autoOn = false; o.autoOn = false;
  at(p, p.x + 1, p.z + 1); at(o, p.x + 20, p.z);
  const it = eco.makeItem(sim, 'hawthorn_wand', 4, 1);
  p.bag.items.push(it);
  sim.saveSoon.clear();
  const r = sim.command(p, { c: 'drop', u: it.u });
  assert.equal(r.ok, true);
  assert.ok(sim.saveSoon.has(p.house), 'the House is saved at once');
  assert.deepEqual(wheres(sim, it.u), ['ground']);
  const [c] = piles(sim);
  assert.equal(c.kind, eco.PILE.DROP);
  // dropping twice does nothing
  assert.equal(sim.command(p, { c: 'drop', u: it.u }).ok, false);
  // walking over it does not pick it up: it takes a tap
  at(o, c.x, c.z); step(sim, 10);
  assert.deepEqual(wheres(sim, it.u), ['ground']);
  // a tap from across the way walks over and takes it
  at(o, c.x + 10, c.z);
  assert.equal(sim.command(o, { c: 'take', id: c.id }).ok, true);
  step(sim, 20 * 4);
  assert.ok(!sim.ents.has(c.id));
  const w = wheres(sim, it.u);
  assert.equal(w.length, 1, w.join(', '));
  assert.ok(/Bea/.test(w[0]), 'the friend has it');
  // a second tap on the gone pile fails
  assert.equal(sim.command(p, { c: 'take', id: c.id }).ok, false);
});

test('stash gear drops only at home or camp; a friend who takes it at home has it sent to their stash', () => {
  const sim = quiet(); clear(sim);
  const p = heir(sim, 'witch', 'Ada'), o = heir(sim, 'witch', 'Bea');
  p.autoOn = false; o.autoOn = false;
  const it = eco.makeItem(sim, 'hawthorn_wand', 4, 1);
  p.house.stash.items.push(it);
  const rel = p.rel;
  p.rel = 2;
  assert.equal(sim.command(p, { c: 'drop', u: it.u }).ok, false, 'not from out in the wilds');
  p.rel = rel;
  assert.equal(p.rel, 0, 'heirs start at home');
  assert.equal(sim.command(p, { c: 'drop', u: it.u }).ok, true);
  const [c] = piles(sim);
  at(o, c.x + 1, c.z);
  assert.equal(o.rel, 0);
  assert.equal(sim.command(o, { c: 'take', id: c.id }).ok, true);
  assert.deepEqual(wheres(sim, it.u), [o.house.name + ' stash']);
});

test('dropped gear fades after five minutes', () => {
  const sim = quiet(); clear(sim);
  const p = heir(sim);
  p.autoOn = false;
  const it = eco.makeItem(sim, 'hawthorn_wand', 4, 1);
  p.bag.items.push(it);
  sim.command(p, { c: 'drop', u: it.u });
  const [c] = piles(sim);
  step(sim, 20 * (eco.DROP_TTL - 5));
  assert.ok(sim.ents.has(c.id));
  step(sim, 20 * 6);
  assert.ok(!sim.ents.has(c.id));
  assert.deepEqual(wheres(sim, it.u), []);
});

test('autobattle walks to your own kill loot once the fight is done, never to gear someone dropped', () => {
  const sim = quiet(); clear(sim);
  const p = heir(sim, 'witch', 'Ada'), o = heir(sim, 'witch', 'Bea');
  p.autoOn = true; o.autoOn = false;
  at(o, p.x + 40, p.z);
  const it = eco.makeItem(sim, 'hawthorn_wand', 4, 1);
  o.bag.items.push(it);
  at(o, p.x - 6, p.z);
  sim.command(o, { c: 'drop', u: it.u });
  at(o, p.x + 40, p.z);
  kill(sim, p, { x: p.x + 7, z: p.z });
  const mine = piles(sim).find((c) => c.kind === eco.PILE.KILL);
  const g0 = p.bag.gold;
  for (let i = 0; i < 20 * 8; i++) { p.lastAct = sim.time; step(sim); }
  assert.ok(!sim.ents.has(mine.id), 'walked over and took it');
  assert.ok(p.bag.gold > g0);
  assert.deepEqual(wheres(sim, it.u), ['ground'], 'the dropped gear is left alone');
});

test('the snapshot tells the pile kind and whether you may take it', () => {
  const sim = quiet(); clear(sim);
  const p = heir(sim, 'witch', 'Ada'), o = heir(sim, 'witch', 'Bea');
  p.autoOn = false; o.autoOn = false;
  at(o, p.x + 3, p.z);
  kill(sim, p, { x: p.x + 4, z: p.z });
  const [c] = piles(sim);
  const row = (who) => buildSnapshot(sim, who, newSession(), []).ents.find((e) => e[0] === c.id);
  assert.deepEqual([row(p)[5], row(p)[6]], [eco.PILE.KILL, 1]);
  assert.deepEqual([row(o)[5], row(o)[6]], [eco.PILE.KILL, 0]);
});

test('bots go and pick up their own kill loot', () => {
  const sim = new Sim({ seed: 7, bots: 2, rngSeed: 3 });
  clear(sim);
  const b = [...sim.players].find((x) => x.bot);
  b.target = null;
  kill(sim, b, { x: b.x + 6, z: b.z });
  const [c] = piles(sim);
  const g0 = b.bag.gold;
  let took = false;
  for (let i = 0; i < 20 * 15 && !took; i++) { step(sim); took = !sim.ents.has(c.id); }
  assert.ok(took, 'the bot took it');
  assert.ok(b.bag.gold >= g0);
});

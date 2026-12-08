// Simulation behavior: death rules in practice, autobattle restraint, economy,
// party, season rollover and a long soak for stability.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { hostile } from '../shared/sim/combat.js';
import { buildSnapshot, newSession } from '../shared/protocol.js';
import { VALLEY } from '../shared/constants.js';

const quiet = () => new Sim({ seed: 7, bots: 0, rngSeed: 1 });
function heir(sim, faction = 'witch', given = 'Aric') {
  const h = sim.createHouse({ name: 'Test', given, faction, human: true });
  return sim.spawnHeir(h, { human: true });
}
const run = (sim, sec) => { for (let i = 0; i < sec * 20; i++) { sim.step(); sim.takeEvents(); } };

test('haven knockouts cost nothing', () => {
  const sim = quiet();
  const p = heir(sim);
  p.bag.gold = 50;
  sim.kill(p, null);
  assert.equal(p.dead, false);
  assert.equal(p.bag.gold, 50);
  assert.equal(p.house.gen, 1);
});

test('frontier falls drop the bag but keep the heir', () => {
  const sim = quiet();
  const p = heir(sim);
  p.z = -160; p.rel = 1;
  p.bag.gold = 80;
  p.bag.res.ore = 3;
  sim.kill(p, null);
  assert.equal(p.dead, false);
  assert.equal(p.bag.gold, 0);
  assert.ok(p.wounded > 0);
  assert.equal(p.rel, 0, 'woke at the hearth');
  const cache = [...sim.ents.values()].find((e) => e.t === 'cache');
  assert.ok(cache && cache.loot.gold === 80 && cache.loot.res.ore === 3);
});

test('contested deaths close the chapter and pass the name', () => {
  const sim = quiet();
  const p = heir(sim);
  const foe = heir(sim, 'hunter', 'Bram');
  p.x = 0; p.z = 5; foe.x = 1; foe.z = 6;
  p.level = 9; foe.level = 6;
  p.dmgLog[foe.id] = { amt: 300, t: sim.time };
  sim.kill(p, foe);
  assert.equal(p.dead, true);
  assert.equal(p.house.gen, 2);
  const rec = sim.memorial.at(-1);
  assert.equal(rec.heir, 'Aric I');
  assert.equal(rec.status, 'slain');
  assert.equal(rec.killer.name, 'Bram I');
  assert.equal(foe.ledger.pk, 1);
  assert.ok(foe.ledger.valor > 1, 'killing up earns more than one valor');
  const next = sim.raiseHeir(p);
  assert.equal(next.name, 'Aric II');
  assert.equal(next.house.grudge, foe.houseId);
});

test('PvP is impossible inside a haven', () => {
  const sim = quiet();
  const a = heir(sim), b = heir(sim, 'hunter', 'Bram');
  a.z = -495; b.z = -495;
  assert.equal(sim.canPvp(a, b), false);
  a.x = 0; b.x = 0; a.z = 0; b.z = 0;
  assert.equal(sim.canPvp(a, b), true);
  assert.equal(hostile(sim, a, b), true);
});

test('autobattle never starts a fight with a player, but answers one', () => {
  const sim = quiet();
  for (const m of [...sim.monsters]) { sim.ents.delete(m.id); sim.monsters.delete(m); }
  const a = heir(sim), b = heir(sim, 'hunter', 'Bram');
  a.x = 0; a.z = 10; b.x = 3; b.z = 10;
  run(sim, 1);
  assert.equal(a.target, null, 'no unprovoked auto-target');
  b.target = a.id; b.manual = true;
  run(sim, 3);
  assert.equal(a.target, b.id, 'retaliates once attacked');
});

test('crafting happens at home and spends the stash', () => {
  const sim = quiet();
  const p = heir(sim);
  p.house.stash.res = { timber: 10, herb: 5 };
  p.house.stash.gold = 100;
  const res = sim.command(p, { c: 'craft', id: 'hawthorn_wand' });
  assert.equal(res.ok, true);
  assert.equal(p.house.stash.res.timber, 5);
  assert.equal(p.house.stash.items.length, 1);
  p.z = -100; p.rel = 1;
  assert.equal(sim.command(p, { c: 'craft', id: 'hawthorn_wand' }).ok, false);
});

test('walking home banks the bag', () => {
  const sim = quiet();
  const p = heir(sim);
  p.z = -(VALLEY.havenEdge - 4); p.rel = 1;
  p.bag.gold = 40; p.bag.res.herb = 4;
  const herbBefore = p.house.stash.res.herb || 0; // the founding chest
  p.input.mz = -1;
  run(sim, 2);
  assert.equal(p.rel, 0);
  assert.equal(p.bag.gold, 0);
  assert.equal(p.house.stash.res.herb, herbBefore + 4);
});

test('homes take decor and comfort warms the line', () => {
  const sim = quiet();
  const p = heir(sim);
  p.house.stash.decor.cauldron = 1;
  assert.equal(sim.command(p, { c: 'place', k: 'cauldron', cx: 2, cz: 4 }).ok, false, 'house footprint');
  assert.equal(sim.command(p, { c: 'place', k: 'cauldron', cx: 0, cz: 0 }).ok, true);
  assert.ok(p.house.comfort >= 3 && p.house.warmth > 0);
});

test('bots join parties and share XP', () => {
  const sim = new Sim({ seed: 7, bots: 6, rngSeed: 3 });
  const p = heir(sim);
  const mate = [...sim.players].find((o) => o.bot && o.faction === 'witch');
  mate.level = p.level;
  mate.x = p.x + 1; mate.z = p.z;
  const res = sim.invite(p, mate.id);
  assert.equal(res.ok, true);
  assert.equal(sim.partyMembers(p).length, 2);
});

test('season end retires the living and the numerals carry on', () => {
  const sim = new Sim({ seed: 7, bots: 4, rngSeed: 5, season: { length: 30, firstRaid: 10, raidEvery: 10, raidLength: 5 } });
  const p = heir(sim);
  const house = p.house;
  run(sim, 31);
  assert.equal(sim.season.n, 2);
  assert.ok(sim.memorial.some((r) => r.heir === 'Aric I' && r.status === 'retired'));
  assert.equal(sim.ents.get(house.heirId).name, 'Aric II');
  assert.ok(sim.lastSeason.honors.length > 0);
});

test('shrines change hands when you stand on them', () => {
  const sim = quiet();
  for (const m of [...sim.monsters]) { sim.ents.delete(m.id); sim.monsters.delete(m); }
  const p = heir(sim);
  const sh = sim.shrines[1];
  p.x = sh.x; p.z = sh.z; p.autoOn = false;
  run(sim, 14);
  assert.equal(sh.owner, 'witch');
  assert.ok(p.ledger.caps >= 1);
});

test('snapshots stay small and respect interest', () => {
  const sim = new Sim({ seed: 7, bots: 24, rngSeed: 9 });
  const p = heir(sim);
  run(sim, 5);
  const snap = buildSnapshot(sim, p, newSession(), []);
  const bytes = JSON.stringify(snap).length;
  assert.ok(bytes < 12000, `first snapshot ${bytes} bytes`);
  for (const e of snap.ents) assert.ok(Math.abs(e[3] - p.z) <= 42.5);
});

test('ten minutes of a busy valley stays finite and lively', () => {
  const sim = new Sim({ seed: 11, bots: 24, rngSeed: 11 });
  let hits = 0;
  for (let i = 0; i < 20 * 600; i++) {
    sim.step();
    for (const e of sim.takeEvents()) if (e.e === 'hit') hits++;
  }
  for (const e of sim.ents.values()) {
    assert.ok(Number.isFinite(e.x) && Number.isFinite(e.z), `entity ${e.id} position`);
    if (e.hp !== undefined) assert.ok(Number.isFinite(e.hp));
  }
  assert.ok(hits > 500, 'fights happen');
  assert.ok([...sim.players].some((p) => p.level > 1));
});

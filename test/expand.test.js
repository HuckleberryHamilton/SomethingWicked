// The expand pass: bots below ground, the delve balance tool, errands for
// delves and regions, errand chains with named prizes, item histories, and
// grudges on the map.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import * as quests from '../shared/sim/quests.js';
import { pickDelve } from '../shared/sim/bots.js';
import { regionAt } from '../shared/regions.js';
import { answerQuery, invData } from '../shared/protocol.js';
import { trial } from '../tools/delves.js';

const quiet = (seed = 7) => new Sim({ seed, bots: 0, rngSeed: 1 });
function heir(sim, faction = 'witch', level = 1, o = {}) {
  const h = sim.createHouse({ name: o.name || 'Test', given: o.given || 'Aric', faction, human: !o.bot, persona: 'steady' });
  const p = sim.spawnHeir(h, { human: !o.bot, bot: !!o.bot, state: { level, ...(o.at || {}) } });
  return p;
}

test('a bot picks an open delve near its level and on its own side', () => {
  const sim = quiet();
  const d = [...sim.delves.values()].find((x) => x.z < 0 && x.band !== 'contested');
  assert.ok(d, 'a witch-side delve is open');
  d.closes = sim.time + 900;
  const p = heir(sim, 'witch', d.lvl, { bot: true, at: { x: d.x + 10, z: d.z } });
  const pick = pickDelve(sim, p);
  assert.ok(pick, 'found a delve');
  assert.ok(pick.lvl <= p.level + 1 && pick.lvl >= p.level - 4);
});

test('a bot party goes down together and clears a delve', () => {
  const r = trial('cave', 12, 3021, 2);
  assert.ok(r.won, 'the keeper fell');
  assert.ok(r.secs > 0 && r.secs < 400, `took ${r.secs}s`);
});

test('a bot below ground leaves by the hall portal once the keeper falls', () => {
  const sim = quiet(7);
  const d = [...sim.delves.values()][0];
  Object.assign(d, { kind: 'glade', lvl: 13, closes: 1e9 });
  const p = heir(sim, d.z < 0 ? 'witch' : 'hunter', 12, { bot: true, at: { x: d.x, z: d.z } });
  assert.ok(sim.command(p, { c: 'delve', id: d.id }).ok);
  const inst = sim.instances.get(p.inst);
  for (const m of [...sim.monsters]) if (m.inst === inst.id && !m.keeper) sim.despawnMonster(m);
  const k = [...sim.monsters].find((m) => m.inst === inst.id && m.keeper);
  sim.kill(k, p);
  assert.ok(inst.cleared);
  for (let i = 0; i < 20 * 90 && p.inst; i++) { sim.step(); sim.takeEvents(); }
  assert.equal(p.inst, null, 'climbed out');
});

test('delve and region errands are offered and completed', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 9);
  const seen = new Set();
  for (let i = 0; i < 200 && seen.size < 2; i++) {
    quests.refreshOffers(sim, p, true);
    for (const q of p.quests.offers) if (q.k === 'delve' || q.k === 'region') seen.add(q.k);
  }
  assert.ok(seen.has('region'), 'region errand');
  assert.ok(seen.has('delve'), 'delve errand');

  // a region errand only counts what is gathered in that region
  let q = null;
  for (let i = 0; i < 200 && !q; i++) { quests.refreshOffers(sim, p, true); q = p.quests.offers.find((x) => x.k === 'region'); }
  quests.take(sim, p, q.id);
  const inR = sim.world.nodes.find((n) => n.k === q.res && regionAt(n.x, n.z).id === q.region);
  const outR = sim.world.nodes.find((n) => n.k === q.res && regionAt(n.x, n.z).id !== q.region);
  quests.onGather(sim, p, q.res, 1, outR);
  assert.equal(q.have, 0, 'elsewhere does not count');
  quests.onGather(sim, p, q.res, 1, inR);
  assert.equal(q.have, 1);

  // a delve errand completes when a keeper of that kind falls with the heir below
  const dq = { id: 999, k: 'delve', key: 'delve:crypt', dkind: 'crypt', need: 1, have: 0, lvl: 9, rw: { xp: 1, gold: 1, gear: false }, title: 'x', desc: '' };
  p.quests.active = [dq];
  quests.onDelve(sim, p, { kind: 'cave', lvl: 9 });
  assert.equal(p.quests.active.length, 1);
  quests.onDelve(sim, p, { kind: 'crypt', lvl: 9 });
  assert.equal(p.quests.active.length, 0, 'done');
});

test('an errand chain runs three steps and ends in a named prize', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 9);
  let c = null;
  for (let i = 0; i < 300 && !c; i++) { quests.refreshOffers(sim, p, true); c = p.quests.offers.find((q) => q.chain); }
  assert.ok(c, 'a chain is offered');
  assert.equal(c.chain.step, 0);
  quests.take(sim, p, c.id);
  for (let s = 0; s < 3; s++) {
    const q = p.quests.active.find((x) => x.chain);
    assert.ok(q, `step ${s + 1} in hand`);
    assert.equal(q.chain.step, s);
    q.k = 'bounty'; q.need = 1; q.have = 0; // finish it whatever it was
    quests.onPk(sim, p, { level: 99 });
  }
  assert.ok(!p.quests.active.some((x) => x.chain), 'chain over');
  const prize = [...p.bag.items, ...p.house.stash.items].find((i) => i.hn && i.lore);
  assert.ok(prize, 'named prize');
  assert.ok(prize.hn.includes('Test'));
  assert.ok(p.quests.chains.includes(c.chain.id), 'the same chain is not offered again');
});

test('a weapon remembers its kills, its carriers and its great deeds', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 10);
  p.house.perks.heirloom = 1;
  const w = p.equip.weapon;
  w.hn = 'Aric I’s Wand';
  const m = sim.spawnMonster({ type: 'gorb', x: p.x + 2, z: p.z, lvl: 10, n: 1 }, 10, {});
  m.elite = true;
  sim.kill(m, p);
  assert.equal(w.kc, 1);
  assert.equal(w.hd.length, 1);
  assert.match(w.hd[0].d, /^slew a /);
  sim.passHeirloom(p, 'slain');
  assert.equal(w.hh.at(-1).k, 1, 'carrier tally');
  assert.equal(w.ck, 0);
});

test('a grudge shows on the map when its heir is near, and settling it pays', () => {
  const sim = quiet();
  const a = heir(sim, 'witch', 15, { name: 'Ash', given: 'Ada' });
  const b = heir(sim, 'hunter', 15, { name: 'Birch', given: 'Bo' });
  a.house.grudge = b.houseId;
  // put both out in the contested middle, close together
  const z = 0, x = sim.world.shrines[0].x;
  Object.assign(a, { x, z }); Object.assign(b, { x: x + 20, z: z + 5 });
  let m = answerQuery(sim, a, 'map');
  assert.ok(m.grudge, 'marked');
  assert.equal(m.grudge.h, 'Birch');
  assert.equal(invData(sim, a).house.grudgeName, 'Birch');
  b.x = x + 500;
  m = answerQuery(sim, a, 'map');
  assert.equal(m.grudge, null, 'not when far');
  b.x = x + 3;
  const r0 = a.house.renown;
  sim.kill(b, a);
  assert.equal(a.house.grudge, null, 'settled');
  assert.equal(a.house.renown, r0 + 5);
});

test('boons for a skill are only offered to heirs who can use that skill (in the arc or the quick fan)', async () => {
  const { BOONS } = await import('../shared/data/progression.js');
  const { offerBoons } = await import('../shared/sim/economy.js');
  const { loadoutOf, spareAbilities } = await import('../shared/sim/combat.js');
  const sim = quiet();
  for (const [faction, aff, level] of /** @type {[string, string|null, number][]} */ ([['witch', null, 2], ['witch', 'druid', 5], ['hunter', 'tracker', 12], ['hunter', null, 9]])) {
    const p = heir(sim, faction, level, { name: 'B' + faction + level });
    p.affinity = aff;
    const usable = new Set([...loadoutOf(p), ...spareAbilities(p)].map((a) => a.key));
    for (let i = 0; i < 150; i++) {
      offerBoons(sim, p);
      for (const k of p.boonOffer) {
        const b = BOONS[k];
        if (b.skill) assert.ok(b.skill.some((x) => usable.has(x)), `${k} offered without ${b.skill} (can use ${[...usable]})`);
      }
    }
  }
  // a level-5 Templar has Challenge (level 3) but not Judgement (level 8), slotted or not
  const p = heir(sim, 'hunter', 5, { name: 'Templar' });
  p.affinity = 'templar';
  p.house.loadout = ['volley', 'iron_trap', 'tonic'];
  const seen = new Set();
  for (let i = 0; i < 300; i++) { offerBoons(sim, p); p.boonOffer.forEach((k) => seen.add(k)); }
  assert.ok(seen.has('bulwark') && seen.has('trapper'), 'Challenge waits in the fan, so its boon is offered');
  assert.ok(!seen.has('crusader'), [...seen].join());
  // and no other calling's boons
  assert.ok(!seen.has('grace') && !seen.has('barbs') && !seen.has('packleader'));
});

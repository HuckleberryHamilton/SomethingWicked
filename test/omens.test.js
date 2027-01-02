// rev16: the day's omen, and revenants switched on and given a voice.
// Ham, Dec 30: "Lets go 1 and 5" (revenants on; a daily omen).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { OMENS, OMEN_K, omenFor, omenKey, omenPool } from '../shared/sim/omens.js';
import { dayOf } from '../shared/sim/well.js';
import { damage } from '../shared/sim/combat.js';
import * as eco from '../shared/sim/economy.js';
import { REVENANT_LIFE, RENOWN_KIN, RENOWN_HUNT } from '../shared/sim/revenants.js';
import { answerQuery, buildSnapshot, newSession } from '../shared/protocol.js';
import { dailyLine } from '../shared/sim/daily.js';
import { DODGE } from '../shared/data/progression.js';
import { RNG } from '../shared/rng.js';

const mk = (o = {}) => new Sim({ seed: 7, bots: 0, rngSeed: 3, ...o });
function heir(sim, faction = 'witch', given = 'Mira', name = 'Thorne') {
  const h = sim.createHouse({ name, given, faction, human: true });
  const p = sim.spawnHeir(h, { human: true });
  p.autoOn = false;
  return p;
}
const clear = (sim) => { for (const m of [...sim.monsters]) sim.despawnMonster(m); };
/** Fix today's omen. */
const under = (sim, k) => { sim.omenDay = { day: dayOf(sim.clock()), k, at: sim.tickN }; };

test('every omen has words and an icon in the sprite', async () => {
  const fs = await import('node:fs');
  const html = fs.readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  for (const [k, O] of Object.entries(OMENS)) {
    assert.ok(O.name && O.line, k);
    assert.ok(html.includes(`id="i-${O.icon}"`), `${k}: icon i-${O.icon}`);
  }
});

test('the omen is the same for everyone on a day, never two days running, and every one comes up', () => {
  const seen = new Set();
  for (let d = 20000; d < 20400; d++) {
    const k = omenFor(d, 20261204);
    assert.equal(k, omenFor(d, 20261204), 'seeded');
    assert.notEqual(k, omenFor(d - 1, 20261204), `day ${d} repeats`);
    seen.add(k);
  }
  assert.deepEqual([...seen].sort(), Object.keys(OMENS).sort());
  // no Gravesday where the dead stay down
  assert.ok(!omenPool(false).includes('gravesday'));
  for (let d = 20000; d < 20100; d++) assert.notEqual(omenFor(d, 1, false), 'gravesday');
});

test('omens are off unless switched on, so the plain numbers hold in tests and tools', () => {
  const sim = mk();
  assert.equal(omenKey(sim), '');
  const p = heir(sim);
  assert.equal(dailyLine(sim, p).om, '');
  const on = mk({ omens: true });
  assert.ok(OMENS[omenKey(on)], 'switched on, there is always one');
  assert.ok(OMENS[dailyLine(on, heir(on)).om], 'and it reaches the banner');
});

test('Thin Veil: the dash comes back sooner', () => {
  const sim = mk({ omens: true });
  const p = heir(sim);
  under(sim, 'thinveil');
  sim.setInput(p, { dodge: [1, 0] });
  assert.ok(Math.abs(p.dodgeCd - (p.dodgeMax || DODGE.cd) * OMEN_K.veil) < 1e-9);
  const q = heir(sim, 'witch', 'Ada', 'Vane');
  under(sim, 'crows');
  sim.setInput(q, { dodge: [1, 0] });
  assert.equal(q.dodgeCd, q.dodgeMax || DODGE.cd);
});

test('Fair Winds: heirs walk a little quicker', () => {
  const walk = (k) => {
    const sim = mk({ omens: true });
    clear(sim);
    const p = heir(sim);
    under(sim, k);
    const x0 = p.x;
    sim.setInput(p, { mx: 1, mz: 0 });
    for (let i = 0; i < 10; i++) { sim.step(); clear(sim); }
    return p.x - x0;
  };
  const plain = walk('crows'), windy = walk('fairwinds');
  assert.ok(Math.abs(windy / plain - OMEN_K.wind) < 0.02, `${windy} vs ${plain}`);
});

test('Blood Moon: monster blows bite harder past the havens, never at home, and monsters carry more gold', () => {
  const sim = mk({ omens: true });
  clear(sim);
  const p = heir(sim);
  p.maxHp = p.hp = 100000;
  const m = sim.spawnMonster({ type: 'gorblet', x: p.x + 2, z: p.z, lvl: 3 }, 3, { spread: 0 });
  const blow = (k, rel) => { under(sim, k); p.rel = rel; p.iframes = 0; return damage(sim, m, p, 20, { raw: true }); };
  const plain = blow('crows', 2), moon = blow('bloodmoon', 2), home = blow('bloodmoon', 0);
  assert.ok(Math.abs(moon / plain - OMEN_K.bloodDmg) < 1e-6, `${moon} vs ${plain}`);
  assert.ok(Math.abs(home - plain) < 1e-6, 'the haven is safe from it');
  const gold = (k) => { under(sim, k); sim.rng = new RNG(9); for (const c of [...sim.caches]) { sim.ents.delete(c.id); sim.caches.delete(c); } eco.monsterLoot(sim, p, m); return [...sim.caches].reduce((a, c) => a + c.loot.gold, 0); };
  assert.ok(gold('bloodmoon') > gold('crows'));
});

test("Green Man's Day: every gather brings up at least one more", () => {
  const sim = mk({ omens: true });
  const p = heir(sim);
  const n = sim.nodes.find((x) => x.k === 'timber') || sim.nodes[0];
  const take = (k) => { under(sim, k); n.ready = true; sim.rng = new RNG(5); const a = p.bag.res[n.k] || 0; eco.harvest(sim, p, n); return (p.bag.res[n.k] || 0) - a; };
  const plain = take('crows'), green = take('greenman');
  assert.ok(green >= plain + 1, `${green} vs ${plain}`);
});

/** An heir slain for good in the middle, with a foe from the other side beside them. */
function slay(sim) {
  const p = heir(sim);
  const foe = heir(sim, 'hunter', 'Bram', 'Harrow');
  clear(sim);
  p.x = 0; p.z = 5; foe.x = 1; foe.z = 6; p.level = 8;
  p.dmgLog[foe.id] = { amt: 300, t: sim.time };
  sim.kill(p, foe);
  return { p, foe };
}

test('a rise is news for the whole valley, with where it happened, and the risen show on everyone\'s map', () => {
  const sim = mk({ revenants: true });
  const { p, foe } = slay(sim);
  const ev = sim.takeEvents().find((e) => e.e === 'risen');
  assert.ok(ev, 'risen event');
  assert.equal(ev.all, true);
  assert.equal(ev.n, p.name);
  assert.equal(ev.f, 'witch');
  assert.ok(typeof ev.where === 'string' && ev.where.length > 0);
  const far = heir(sim, 'hunter', 'Ned', 'Vane');
  far.x = 300; far.z = -400;
  assert.ok(sim.visibleTo(ev, far), 'heard far away');
  const map = answerQuery(sim, foe, 'map');
  assert.equal(map.risen.length, 1);
  assert.equal(map.risen[0][2], `${p.name}, risen`);
});

test('the House a revenant came from earns the most for laying its own to rest', () => {
  const sim = mk({ revenants: true });
  const { p } = slay(sim);
  sim.takeEvents();
  const r = [...sim.monsters].find((m) => m.rname);
  const next = sim.spawnHeir(p.house, { human: true });
  const before = p.house.renown;
  r.hp = 1;
  damage(sim, next, r, 999, { raw: true });
  assert.ok(r.dead);
  assert.equal(p.house.renown - before, RENOWN_KIN);
  assert.ok(sim.takeEvents().some((e) => e.e === 'rested' && e.id === r.id), 'gone from the map');
});

test('Gravesday: the risen walk twice as long and pay double', () => {
  const sim = mk({ revenants: true, omens: true });
  under(sim, 'gravesday');
  const { foe } = slay(sim);
  const r = [...sim.monsters].find((m) => m.rname);
  assert.ok(Math.abs(r.expires - sim.time - REVENANT_LIFE * OMEN_K.graveLife) < 1);
  const before = foe.house.renown;
  r.hp = 1;
  damage(sim, foe, r, 999, { raw: true });
  assert.equal(foe.house.renown - before, RENOWN_HUNT * OMEN_K.graveRenown);
  void buildSnapshot; void newSession;
});

// @ts-check
// The Hexguard (witch tank) and the Slayer (hunter damage), and the guard
// that keeps the callings, abilities, boons and relics from stepping on each
// other: one of each role a side, no name used twice, no boon for nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Sim } from '../shared/sim/sim.js';
import { AFFINITIES, ABILITIES, RELICS, BOONS, PERKS, ROLE_WORD, ABILITY_BY_KEY, AFFINITY_OF, affinityKeys } from '../shared/data/progression.js';
import { damage, addBleed, bleedingFrom, cast } from '../shared/sim/combat.js';

const quiet = (seed = 7) => new Sim({ seed, bots: 0, rngSeed: 1 });
function heir(sim, faction = 'witch', level = 10, aff = null) {
  const h = sim.createHouse({ name: 'Test', given: 'Aric', faction, human: true });
  const p = sim.spawnHeir(h, { human: true });
  p.level = level;
  if (aff) assert.ok(sim.command(p, { c: 'affinity', key: aff }).ok);
  p.x = 30; p.z = -560; p.rel = 0;
  return p;
}
const run = (sim, sec) => { for (let i = 0; i < sec * 20; i++) { sim.step(); sim.takeEvents(); } };
/** A wild monster beside the heir, too tough to die in a test, and no crits to muddy the sums. */
function foe(sim, p, dx = 1, dz = 2) {
  const m = [...sim.monsters].find((x) => !x.boss && !x.owners && !x.ally && !x.elite);
  m.x = p.x + dx; m.z = p.z + dz; m.home = { x: m.x, z: m.z };
  // wake it and let the sim see where everyone stands
  sim.wake = null; sim.step(); sim.step(); sim.takeEvents();
  m.x = p.x + dx; m.z = p.z + dz; m.hp = m.maxHp = 9000; m.armor = 0;
  return m;
}

// ── the guard ──────────────────────────────────────────────────────────
test('each side has one calling of each role, each with a look, three abilities and two boons', () => {
  const icons = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  for (const f of ['witch', 'hunter']) {
    const keys = affinityKeys(f);
    assert.deepEqual(keys.map((k) => AFFINITIES[k].role).sort(), Object.keys(ROLE_WORD).sort(), `${f}: one healer, damage, tank, control and creatures`);
    for (const k of keys) {
      const A = AFFINITIES[k];
      assert.match(A.color, /^#[0-9a-f]{6}$/i, `${k} colour`);
      assert.ok(icons.includes(`id="i-${A.icon}"`), `${k} icon ${A.icon}`);
      assert.deepEqual(A.abilities.map((a) => a.lvl), [3, 8, 16], `${k} abilities at 3, 8 and 16`);
      for (const a of A.abilities) assert.ok(icons.includes(`id="i-${a.icon}"`), `${a.key} icon ${a.icon}`);
      const boons = Object.values(BOONS).filter((b) => b.aff === k);
      assert.equal(boons.length, 2, `${k} has two boons`);
    }
    // no two callings of a side wear the same colour
    assert.equal(new Set(keys.map((k) => AFFINITIES[k].color)).size, keys.length);
  }
});

test('no name is used twice across abilities, relics, callings, boons and perks', () => {
  const names = [
    ...Object.values(ABILITIES).flat(), ...RELICS, ...Object.values(AFFINITIES).flatMap((A) => A.abilities),
    ...Object.values(AFFINITIES), ...Object.values(BOONS), ...Object.values(PERKS),
  ].map((x) => x.name);
  // the ribbons are named too: Wrath and Zeal
  names.push('Wrath', 'Zeal');
  const seen = new Set();
  for (const n of names) { assert.ok(!seen.has(n), `"${n}" is used twice`); seen.add(n); }
  // and ability keys are unique
  const keys = [...Object.values(ABILITIES).flat(), ...RELICS, ...Object.values(AFFINITIES).flatMap((A) => A.abilities)].map((a) => a.key);
  assert.equal(new Set(keys).size, keys.length);
});

test('every boon that improves an ability names a real one its side or calling can carry', () => {
  for (const [k, b] of Object.entries(BOONS)) {
    if (b.aff) assert.ok(AFFINITIES[b.aff], `${k}: calling ${b.aff}`);
    for (const s of b.skill || []) {
      const ab = ABILITY_BY_KEY[s];
      assert.ok(ab, `${k}: ability ${s}`);
      if (b.aff) assert.equal(AFFINITY_OF[s], b.aff, `${k} improves ${s}, which is the ${b.aff}'s`);
      if (b.fac) assert.ok(ABILITIES[b.fac].includes(ab), `${k} is a ${b.fac} boon for a ${b.fac} ability`);
    }
  }
});

// ── the Hexguard ───────────────────────────────────────────────────────
test('the Hexguard takes less harm the more foes are on them, and far less under the Cursed Mantle', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 10, 'hexguard');
  const m = foe(sim, p);
  m.target = null;
  p.hp = p.maxHp; p.armor = 0;
  const hit = () => { const before = p.hp; damage(sim, m, p, 100, { raw: true }); const got = before - p.hp; p.hp = p.maxHp; return got; };
  const alone = hit();
  m.target = p.id;
  const pressed = hit();
  assert.ok(Math.abs(pressed - alone * 0.96) < 0.5, `one foe on you: 4% less (${alone} -> ${pressed})`);
  p.house.loadout = ['cursed_mantle', 'reckoning', 'hexfire'];
  p.target = m.id; p.ap = 200; p.maxAp = 200;
  sim.setInput(p, { cast: 0 }); sim.step();
  assert.ok(p.mantleUntil > sim.time, 'the mantle is on');
  m.dots = []; m.mantleRotT = -9;
  const mantled = hit();
  assert.ok(mantled < pressed * 0.75, `the mantle turns harm (${pressed} -> ${mantled})`);
  assert.ok(m.dots.length > 0, 'and whatever struck it rots');
});

test('Black Reckoning hits back with what the Hexguard soaked, and mends a third of it', () => {
  const sim = quiet();
  const p = heir(sim, 'witch', 10, 'hexguard');
  const m = foe(sim, p);
  p.house.loadout = ['reckoning', 'cursed_mantle', 'hexfire'];
  p.ap = 200; p.maxAp = 200; p.crit = 0;
  // a fresh reckoning, nothing soaked
  cast(sim, p, 0);
  const bare = 9000 - m.hp;
  assert.ok(bare > 0, 'it hits');
  m.hp = 9000; p.cds[0] = 0; p.ap = 200;
  damage(sim, m, p, 60, { raw: true });
  const low = p.hp;
  cast(sim, p, 0);
  assert.ok(9000 - m.hp > bare + 20, `soaked harm comes back (${bare} -> ${9000 - m.hp})`);
  assert.ok(p.hp > low, 'and some of it mends');
  assert.deepEqual(p.soak, [], 'the soak is spent');
});

// ── the Slayer ─────────────────────────────────────────────────────────
test('Serrated Bolt bleeds, and the Slayer presses what bleeds', () => {
  const sim = quiet();
  const p = heir(sim, 'hunter', 10, 'slayer');
  const m = foe(sim, p);
  p.house.loadout = ['serrated', 'execute', 'volley'];
  p.target = m.id; p.ap = 200; p.maxAp = 200; p.crit = 0;
  sim.setInput(p, { cast: 0 }); run(sim, 1);
  assert.ok(bleedingFrom(sim, m, p), 'it bleeds');
  assert.ok(m.dots.some((d) => d.src === p), 'over time');
  const tick = 9000 - m.hp;
  run(sim, 3);
  assert.ok(9000 - m.hp > tick, 'the bleed keeps cutting');
});

test('Executioner’s Shot is twice as hard on a foe that is low', () => {
  const shot = (frac) => {
    const sim = quiet();
    const p = heir(sim, 'hunter', 10, 'slayer');
    const m = foe(sim, p);
    p.house.loadout = ['execute', 'serrated', 'volley'];
    p.target = m.id; p.ap = 200; p.maxAp = 200; p.crit = 0;
    m.hp = m.maxHp * frac;
    p.atkCd = 999;
    // the shot's own hit, not the bow's
    let big = 0;
    cast(sim, p, 0);
    for (let i = 0; i < 12; i++) { sim.step(); for (const e of sim.takeEvents()) if (e.e === 'hit' && e.id === m.id) big = Math.max(big, e.amt); }
    return big;
  };
  const full = shot(1), low = shot(0.2);
  assert.ok(low > full * 1.9, `low foe: ${full} -> ${low}`);
});

test('a Slayer’s critical hit opens a bleed; a Warlock’s does not', () => {
  for (const [f, aff, bleeds] of /** @type {const} */ ([['hunter', 'slayer', true], ['witch', 'warlock', false]])) {
    const sim = quiet();
    const p = heir(sim, f, 10, aff);
    const m = foe(sim, p);
    m.dots = [];
    damage(sim, p, m, 100, { crit: true });
    assert.equal(bleedingFrom(sim, m, p), bleeds, aff);
  }
  // a bleed from someone else is not yours to press
  const sim = quiet();
  const a = heir(sim, 'hunter', 10, 'slayer'), b = heir(sim, 'hunter', 10, 'slayer');
  const m = foe(sim, a);
  addBleed(sim, m, 50, 4, b);
  assert.ok(!bleedingFrom(sim, m, a) && bleedingFrom(sim, m, b));
});


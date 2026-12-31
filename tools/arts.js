// What each ability is worth, cast alone in a quiet corner of the valley.
//   node tools/arts.js [level=20]
// For every ability of both sides and all ten callings: the harm one cast
// does (in units of the caster's power) to one tough foe and to a knot of
// five, the health it gives back (in per cents of the caster's), and both per
// ten seconds of cooldown, so the two sides and old and new can be compared.
import { Sim } from '../shared/sim/sim.js';
import { castKey, recalc } from '../shared/sim/combat.js';
import { ABILITIES, AFFINITIES, apCost } from '../shared/data/progression.js';

const level = +(process.argv[2] || 20);

/** @param {"witch"|"hunter"} faction @param {string|null} aff @param {any} ab @param {number} n */
function trial(faction, aff, ab, n) {
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 5 });
  const h = sim.createHouse({ name: 'T', given: 'T', faction, human: true });
  const p = sim.spawnHeir(h, { human: true });
  p.level = level;
  if (aff) sim.command(p, { c: 'affinity', key: aff });
  recalc(sim, p);
  p.crit = 0; p.x = 0; p.z = faction === 'witch' ? -200 : 200; p.rel = 1; p.autoOn = false; p.atkCd = 1e9;
  p.maxHp = 100000; p.hp = 50000;
  const all = [...sim.monsters].filter((m) => !m.boss && !m.owners && !m.elite);
  const dir = faction === 'witch' ? 1 : -1;
  const foes = all.splice(0, n);
  for (const m of all) { m.dead = true; sim.ents.delete(m.id); sim.monsters.delete(m); }
  foes.forEach((m, i) => {
    m.type = 'gorb'; m.family = 'gorb'; m.r = 0.7; m.hp = m.maxHp = 1e7; m.armor = 0; m.dmg = 0.001;
    const a = i * 1.26;
    m.at = { x: i ? Math.cos(a) * 1.6 : 0, z: p.z + dir * (3.2 + (i ? Math.sin(a) * 1.6 : 0)) };
    m.x = m.at.x; m.z = m.at.z; m.home = { x: m.x, z: m.z }; m.target = p.id;
  });
  const hold = () => { for (const m of foes) if (m.fearUntil !== undefined || true) { m.rootT = 9; } };
  hold(); sim.wake = null; sim.step(); sim.step(); sim.takeEvents();
  foes.forEach((m) => { m.x = m.at.x; m.z = m.at.z; });
  p.target = foes[0].id; p.ap = p.maxAp = 1e6; p.lastHit = 1e9;
  p.hp = 50000;
  castKey(sim, p, ab.key);
  let hp = p.hp;
  const secs = Math.min(ab.cd, 20);
  for (let i = 0; i < secs * 20; i++) { p.atkCd = 1e9; p.lastHit = 1e9; hold(); if (!p.aimShot) p.target = foes[0].id; sim.step(); sim.takeEvents(); }
  hp = p.hp - 50000;
  return { dmg: foes.reduce((s, m) => s + 1e7 - m.hp, 0) / p.power, heal: hp / 1000, shield: p.shield };
}

const rows = [];
const add = (f, aff, ab) => {
  const one = trial(f, aff, ab, 1), five = trial(f, aff, ab, 5);
  const per = 10 / ab.cd;
  rows.push({ side: aff || f, lvl: ab.lvl, ability: ab.name, cd: ab.cd, ap: apCost(ab), one: +one.dmg.toFixed(2), five: +five.dmg.toFixed(2), 'one/10s': +(one.dmg * per).toFixed(2), 'five/10s': +(five.dmg * per).toFixed(2), 'mend%': +five.heal.toFixed(1) });
};
for (const f of ['witch', 'hunter']) for (const ab of ABILITIES[f]) add(f, null, ab);
for (const [k, A] of Object.entries(AFFINITIES)) for (const ab of A.abilities) add(A.faction, k, ab);
console.table(rows);
for (const f of ['witch', 'hunter']) {
  const mine = rows.filter((r) => r.side === f);
  const best = (key, n) => mine.map((r) => r[key]).sort((a, b) => b - a).slice(0, n).reduce((s, v) => s + v, 0).toFixed(2);
  console.log(`${f}: best three on one foe ${best('one/10s', 3)}, on five ${best('five/10s', 3)} (power per 10 s)`);
}

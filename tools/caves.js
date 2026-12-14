// The Deeps at a glance, the way `npm run delves` measures delves: for each
// network, its size, who lives where by level, its keeper, fires, nodes and
// hazards; then a keeper fight: a party of geared level 24 heirs (lit and
// in the dark) against each keeper, on the plain auto-attack, reporting how
// often the keeper falls and how long it takes.
//
//   npm run caves            report, then 6 keeper fights per network, party of 3
//   npm run caves -- 12 2    12 fights each, party of 2
import { Sim } from '../shared/sim/sim.js';
import { dressOf, caveArea } from '../shared/caves.js';
import * as caves from '../shared/sim/caves.js';
import { ITEMS, TIER_CAP } from '../shared/data/items.js';
import { makeItem } from '../shared/sim/economy.js';
import { recalc } from '../shared/sim/combat.js';

const RUNS = +(process.argv[2] || 6);
const PARTY = +(process.argv[3] || 3);
const pool = ['vigor', 'fury', 'haste', 'keen', 'leech', 'stonehide', 'focus', 'swift'];

/** Gear an heir for their level, as `npm run delves` does. */
function gearUp(sim, p, L) {
  const tier = L <= TIER_CAP[1] ? 1 : L <= TIER_CAP[2] ? 2 : 3;
  const pick = (slot) => Object.entries(ITEMS).find(([, d]) => d.slot === slot && d.fac === p.faction && d.tier === tier && (slot !== 'weapon' || d.kind === 'ranged'))[0];
  p.equip.weapon = makeItem(sim, pick('weapon'), L, 1);
  p.equip.armor = makeItem(sim, pick('armor'), L, 1);
  p.equip.trinket = makeItem(sim, 'hag_stone', L - 1, 0);
  p.boons = {};
  for (let l = 1; l < L; l++) { const k = sim.rng.pick(pool); p.boons[k] = (p.boons[k] || 0) + 1; }
  recalc(sim, p);
  p.hp = p.maxHp;
}
const SEED = 20261204;

const sim = new Sim({ seed: SEED, bots: 0, rngSeed: 1 });
for (const net of sim.world.caves) {
  const D = dressOf(net, SEED);
  const ms = [...sim.monsters].filter((m) => caves.netAt(sim, m.x) === net);
  const byType = {};
  for (const m of ms) byType[m.type] = (byType[m.type] || 0) + 1;
  const lv = ms.map((m) => m.level);
  console.log(`\n${net.name} (${net.id}, ${net.owner}, ${caves.FLOODED.has(net.id) ? 'flooded' : 'dry'}): ${Math.round(caveArea(net))} m², ${net.chambers.length} chambers`);
  console.log(`  monsters ${ms.length}, levels ${Math.min(...lv)}..${Math.max(...lv)}: ${Object.entries(byType).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  console.log(`  fires ${D.fires.length}, nodes ${D.nodes.length} (${[...new Set(D.nodes.map((n) => n.k))].join(', ')}), bad air ${D.damp.length}, firedamp ${D.firedamp.length}, weak roofs ${D.roofs.length}, packs ${D.packs.length}`);
  console.log(`  places: ${D.places.map((p) => p.name).join(', ')}`);
}

console.log(`\nKeeper fights, ${RUNS} runs each, a party of ${PARTY} level 24 heirs:`);
for (const net of sim.world.caves) {
  for (const lit of [true, false]) {
    let wins = 0, secs = 0, falls = 0, left = 0;
    for (let r = 0; r < RUNS; r++) {
      const s = new Sim({ seed: SEED, bots: 0, rngSeed: 100 + r });
      const n = s.world.caves.find((x) => x.id === net.id);
      const hall = n.chambers.find((c) => c.kind === 'hall');
      const k = [...s.monsters].find((m) => m.keeper && caves.netAt(s, m.x) === n);
      // clear the hall of everything but the keeper
      for (const m of [...s.monsters]) if (m !== k && Math.hypot(m.x - k.x, m.z - k.z) < 40) { s.monsters.delete(m); s.ents.delete(m.id); }
      const ps = [];
      for (let i = 0; i < PARTY; i++) {
        const h = s.createHouse({ name: 'Run' + r + i, given: 'Aric', faction: n.owner, human: true, persona: 'steady' });
        const p = s.spawnHeir(h, { human: true, state: { level: 24 } });
        gearUp(s, p, 24);
        p.x = hall.x + n.dx + 6 + i; p.z = hall.z + i;
        caves.clamp(s, p, hall.x + n.dx, hall.z);
        p.lamp = lit;
        ps.push(p);
      }
      let t = 0;
      for (; t < 20 * 240 && !k.dead && ps.some((p) => !p.dead); t++) { for (const p of ps) { p.target = k.id; p.lastAct = s.time; } s.step(); s.takeEvents(); }
      if (k.dead) { wins++; secs += t / 20; } else { if (ps.every((p) => p.dead)) falls++; left += k.hp / k.maxHp; }
    }
    console.log(`  ${net.name.padEnd(14)} ${lit ? 'lit ' : 'dark'}: keeper fell ${wins}/${RUNS}${wins ? `, ${Math.round(secs / wins)} s on average` : ''}${wins < RUNS ? `; the party fell ${falls}, keeper left at ${Math.round((100 * left) / (RUNS - wins))}%` : ''}`);
  }
}

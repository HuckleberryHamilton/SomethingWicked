// Headless lair balance: drop a geared heir of a given level into a lair of
// about that level, play it the way an attentive player would (abilities on
// cooldown, a draught when low, dodge the telegraphs), and report how often
// the lair is cleared, how long it takes and how much health is left.
//
//   npm run lairs                 all lair kinds, levels 5..15, 12 runs each
//   npm run lairs -- 20 2         20 runs, party of 2
import { Sim } from '../shared/sim/sim.js';
import { ITEMS, TIER_CAP } from '../shared/data/items.js';
import { makeItem } from '../shared/sim/economy.js';
import { recalc } from '../shared/sim/combat.js';
import { LAIR_KINDS } from '../shared/data/lairs.js';

const RUNS = +(process.argv[2] || 12);
const PARTY = +(process.argv[3] || 1);
const pool = ['vigor', 'fury', 'haste', 'keen', 'leech', 'stonehide', 'focus', 'swift'];

function gearUp(sim, p, L) {
  const tier = L <= TIER_CAP[1] ? 1 : L <= TIER_CAP[2] ? 2 : 3;
  const pick = (slot) => Object.entries(ITEMS).find(([, d]) => d.slot === slot && d.fac === p.faction && d.tier === tier && (slot !== 'weapon' || d.kind === 'ranged'))[0];
  p.equip.weapon = makeItem(sim, pick('weapon'), L, 1);
  p.equip.armor = makeItem(sim, pick('armor'), L, 1);
  p.equip.trinket = L >= 6 ? makeItem(sim, 'hag_stone', L - 1, 0) : null;
  for (let l = 1; l < L; l++) { const k = sim.rng.pick(pool); p.boons[k] = (p.boons[k] || 0) + 1; }
  recalc(sim, p);
  p.hp = p.maxHp;
  p.bag.draughts = 3;
}

/** What an attentive player does each half second. */
function play(sim, p) {
  if (p.dead) return;
  sim.setInput(p, { mx: 0, mz: 0 });
  for (let i = 0; i < 3; i++) if (p.cds[i] <= 0 && p.target != null) sim.setInput(p, { cast: i, act: true });
  if (p.hp / p.maxHp < 0.4 && p.bag.draughts > 0 && !p.hot) sim.command(p, { c: 'use' });
  // step out of a slam circle
  for (const m of sim.monsters) {
    if (m.wind > 0 && Math.hypot(m.wx - p.x, m.wz - p.z) < 4) { sim.setInput(p, { dodge: true, mx: Math.sign(p.x - m.wx) || 1, mz: 0, act: true }); break; }
  }
}

function trial(kind, L, seed) {
  const sim = new Sim({ seed: 20261204, bots: 0, rngSeed: seed });
  for (const m of [...sim.monsters]) sim.despawnMonster(m);
  const lair = sim.lairs[0];
  // a real lair site: placed clear of rocks and water by the world builder
  Object.assign(lair, { kind, lvl: L + 1 });
  const ps = [];
  for (let i = 0; i < PARTY; i++) {
    const h = sim.createHouse({ name: 'T' + i, given: 'A' + i, faction: 'witch', human: true });
    h.perks.old_blood = 0;
    const p = sim.spawnHeir(h, { human: true, state: { level: L, x: lair.x + i, z: lair.z } });
    gearUp(sim, p, L);
    ps.push(p);
  }
  for (let i = 1; i < ps.length; i++) sim.invite(ps[0], ps[i].id) && sim.acceptInvite(ps[i]);
  const r = sim.command(ps[0], { c: 'rouse', id: lair.id });
  if (!r.ok) return { won: false, why: r.msg };
  const t0 = sim.time;
  let deaths = 0;
  for (let tick = 0; tick < 20 * 200; tick++) {
    if (tick % 10 === 0) for (const p of ps) { play(sim, p); if (p.hp <= 0 || p.wounded > 59) deaths++; }
    for (const p of ps) p.lastAct = sim.time;
    sim.step();
    sim.takeEvents();
    if (lair.state !== 'active') break;
  }
  const won = ps.some((p) => (p.ledger.lairs || 0) > 0);
  return { won, secs: sim.time - t0, hp: ps.reduce((a, p) => a + p.hp / p.maxHp, 0) / ps.length, falls: ps.reduce((a, p) => a + p.ledger.falls, 0) };
}

console.log(`lair balance · ${RUNS} runs · party of ${PARTY}`);
for (const kind of Object.keys(LAIR_KINDS)) {
  const rows = [];
  for (const L of [5, 8, 11, 14]) {
    if ((LAIR_KINDS[kind].minLvl || 0) > L + 1) continue;
    let wins = 0, secs = 0, hp = 0, falls = 0;
    for (let i = 0; i < RUNS; i++) {
      const r = trial(kind, L, 1000 + i * 7);
      if (r.won) { wins++; secs += r.secs; hp += r.hp; }
      falls += r.falls || 0;
    }
    rows.push(`L${L}: ${Math.round((100 * wins) / RUNS)}% clear${wins ? `, ${Math.round(secs / wins)}s, ${Math.round((100 * hp) / wins)}% hp left` : ''}, ${(falls / RUNS).toFixed(2)} falls/run`);
  }
  console.log(`${kind.padEnd(7)} ${rows.join(' | ')}`);
}

// Headless delve balance, the way `npm run lairs` measures lairs: open a
// delve of a given kind and level, send in geared heirs of about that level
// driven by the bot brain (which now runs delves room by room), and report
// how often the keeper falls, how long it takes, how much health is left and
// how often an heir is knocked out on the way.
//
//   npm run delves                all delve kinds, levels 4..20, 8 runs each
//   npm run delves -- 16 2        16 runs, party of 2
//   npm run delves -- 8 1 crypt   one kind only
import { Sim } from '../shared/sim/sim.js';
import { ITEMS, TIER_CAP } from '../shared/data/items.js';
import { DELVE_KINDS } from '../shared/delves.js';
import { makeItem } from '../shared/sim/economy.js';
import { recalc } from '../shared/sim/combat.js';

const RUNS = +(process.argv[2] || 8);
const PARTY = +(process.argv[3] || 1);
const ONLY = process.argv[4] || null;
const LEVELS = [4, 8, 12, 16, 20];
const pool = ['vigor', 'fury', 'haste', 'keen', 'leech', 'stonehide', 'focus', 'swift'];

function gearUp(sim, p, L) {
  const tier = L <= TIER_CAP[1] ? 1 : L <= TIER_CAP[2] ? 2 : 3;
  const pick = (slot) => Object.entries(ITEMS).find(([, d]) => d.slot === slot && d.fac === p.faction && d.tier === tier && (slot !== 'weapon' || d.kind === 'ranged'))[0];
  p.equip.weapon = makeItem(sim, pick('weapon'), L, 1);
  p.equip.armor = makeItem(sim, pick('armor'), L, 1);
  p.equip.trinket = L >= 6 ? makeItem(sim, 'hag_stone', L - 1, 0) : null;
  p.boons = {};
  for (let l = 1; l < L; l++) { const k = sim.rng.pick(pool); p.boons[k] = (p.boons[k] || 0) + 1; }
  recalc(sim, p);
  p.hp = p.maxHp;
  p.bag.draughts = 3;
}

/** One run: returns whether the keeper fell, how long it took and what it cost. */
export function trial(kind, L, seed, party = PARTY) {
  const sim = new Sim({ seed: 20261204, bots: 0, rngSeed: seed });
  for (const m of [...sim.monsters]) sim.despawnMonster(m);
  // reuse a real open delve's mouth (placed clear of rocks and water), retuned
  const d = [...sim.delves.values()].find((x) => x.band === 'frontier') || [...sim.delves.values()][0];
  Object.assign(d, { kind, lvl: L + 1, seed: (seed * 2654435761) >>> 0, closes: 1e9 });
  const ps = [];
  for (let i = 0; i < party; i++) {
    const faction = d.z < 0 ? 'witch' : 'hunter';
    const h = sim.createHouse({ name: 'T' + i, given: 'A' + i, faction, persona: 'steady' });
    h.perks.old_blood = 0;
    const p = sim.spawnHeir(h, { bot: true, state: { level: L, x: d.x + i * 0.5, z: d.z } });
    gearUp(sim, p, L);
    p.house.persona = 'steady';
    ps.push(p);
  }
  for (let i = 1; i < ps.length; i++) sim.invite(ps[0], ps[i].id) && sim.acceptInvite(ps[i]);
  for (const p of ps) {
    const r = sim.command(p, { c: 'delve', id: d.id });
    if (!r.ok) return { won: false, why: r.msg };
    p.brain = { goal: null, until: 1e9, hunt: false, retreat: false, nextCraft: 1e9, nextParty: 1e9, nextGather: 1e9, lair: null, delve: null, delveT: sim.time };
  }
  const inst = sim.instances.get(ps[0].inst);
  const t0 = sim.time;
  let outs = 0, cleared = 0;
  const wasIn = new Set(ps.map((p) => p.id));
  for (let tick = 0; tick < 20 * 600; tick++) {
    for (const p of ps) p.lastAct = sim.time;
    sim.step();
    sim.takeEvents();
    for (const p of ps) {
      if (wasIn.has(p.id) && p.inst !== inst.id) { wasIn.delete(p.id); if (!inst.cleared) outs++; }
    }
    if (inst.cleared && !cleared) cleared = sim.time - t0;
    if (!wasIn.size || !sim.instances.has(inst.id)) break;
  }
  const alive = ps.filter((p) => !p.dead);
  return {
    won: inst.cleared, secs: cleared, outs,
    hp: alive.reduce((a, p) => a + p.hp / p.maxHp, 0) / Math.max(1, alive.length),
    rooms: inst.layout.rooms.length,
  };
}

const main = import.meta.url === `file://${process.argv[1]}`;
if (main) {
  console.log(`delve balance · ${RUNS} runs · party of ${PARTY} · bot brain`);
  for (const kind of Object.keys(DELVE_KINDS)) {
    if (ONLY && kind !== ONLY) continue;
    const rows = [];
    for (const L of LEVELS) {
      let wins = 0, secs = 0, hp = 0, outs = 0;
      for (let i = 0; i < RUNS; i++) {
        const r = trial(kind, L, 3000 + i * 13 + L);
        if (r.won) { wins++; secs += r.secs; hp += r.hp; }
        outs += r.outs || 0;
      }
      rows.push(`L${L}: ${Math.round((100 * wins) / RUNS)}%${wins ? ` ${Math.round(secs / wins)}s ${Math.round((100 * hp) / wins)}%hp` : ''} ${(outs / RUNS).toFixed(2)}ko`);
    }
    console.log(`${kind.padEnd(6)} ${rows.join(' | ')}`);
  }
}

// Headless balance runner for the tune-and-temper pass.
//   node tools/simulate.js [minutes=30] [bots=24] [seed]
// Runs a valley full of bots at full speed and prints what a season of it
// looked like: levels, deaths by cause, PvP, shrines, raids and honors.
import { Sim } from '../shared/sim/sim.js';

const minutes = +(process.argv[2] || 30);
const bots = +(process.argv[3] || 24);
const seed = +(process.argv[4] || Date.now() % 100000);

const sim = new Sim({ seed: 20261204, bots, rngSeed: seed, season: { length: (minutes + 1) * 60 } });
const t0 = performance.now();
const counts = { hits: 0, crits: 0, falls: 0, slain: 0, pvp: 0, breaches: 0, shrineFlips: 0, boss: 0 };
for (let i = 0; i < minutes * 60 * 20; i++) {
  sim.step();
  for (const e of sim.takeEvents()) {
    if (e.e === 'hit') { counts.hits++; if (e.crit) counts.crits++; }
    if (e.e === 'feed') {
      if (e.kind === 'pvp') counts.pvp++;
      if (/breached/.test(e.msg)) counts.breaches++;
      if (/raised a ward|lit a watchfire/.test(e.msg)) counts.shrineFlips++;
      if (/struck down the Gorb Mother/.test(e.msg)) counts.boss++;
    }
  }
}
const ms = performance.now() - t0;
const recs = sim.seasonRecords();
const slain = recs.filter((r) => r.status === 'slain');
const byCause = {};
for (const r of slain) { const k = r.killer?.kind === 'player' ? 'player' : r.killer?.name || 'unknown'; byCause[k] = (byCause[k] || 0) + 1; }
const lv = [...sim.players].map((p) => p.level).sort((a, b) => a - b);
const pct = (q) => lv[Math.floor((lv.length - 1) * q)];

console.log(`\n${minutes} sim-minutes with ${bots} bots in ${(ms / 1000).toFixed(1)}s (${(ms / (minutes * 1200)).toFixed(3)} ms/tick), rng seed ${seed}`);
console.log(`score: witches ${sim.season.score.witch} · hunters ${sim.season.score.hunter}`);
console.log(`levels now: min ${lv[0]} · p25 ${pct(0.25)} · median ${pct(0.5)} · p75 ${pct(0.75)} · max ${lv.at(-1)}`);
console.log(`heirs slain: ${slain.length} · player kills: ${recs.reduce((a, r) => a + r.pk, 0)} · knockdowns in feed: ${counts.pvp}`);
console.log('slain by:', Object.entries(byCause).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ') || 'none');
console.log(`shrine captures: ${counts.shrineFlips} · bastion breaches: ${counts.breaches} · Gorb Mother kills: ${counts.boss}`);
console.log(`hits: ${counts.hits} (crit ${((counts.crits / Math.max(1, counts.hits)) * 100).toFixed(1)}%)`);
console.log('\nhonors:');
for (const h of sim.honors()) console.log(`  ${h.name.padEnd(28)} ${h.heir ? `${h.heir} of ${h.house} (${h.value})` : '-'}`);
console.log('\nrecent epitaphs:');
for (const r of sim.memorial.slice(-5)) console.log(`  ${r.heir} (${r.faction}, lvl ${r.peak}): ${r.epitaph}`);

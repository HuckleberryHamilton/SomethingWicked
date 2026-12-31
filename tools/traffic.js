// @ts-check
// How many bytes the shard sends, and what each tick costs it.
//   node tools/traffic.js [minutes=4] [players=12] [bots=20] [seed=7]
// Runs a real Shard at full speed with pretend sockets on `players` heirs that
// bots play, counts every message sent to them, and prints bytes per player
// per second by kind. Raid Night falls half way, so crowds are measured too.
import { Shard } from '../server/shard.js';
import { addBot } from '../shared/sim/bots.js';
import { RNG } from '../shared/rng.js';
import { DT } from '../shared/constants.js';

const minutes = +(process.argv[2] || 4), players = +(process.argv[3] || 12), bots = +(process.argv[4] || 20), seed = +(process.argv[5] || 7);

/** A store that keeps nothing. */
const store = { kind: 'none', getMeta: () => null, setMeta() {}, recentMemorial: () => [], appendMemorial() {}, saveHouse() {}, loadHouse: () => null, close() {} };
const shard = new Shard({ store, seed: 20261204, bots: 0, season: { length: 7200, firstRaid: minutes * 30, raidEvery: 1e6, raidLength: 600 }, log: (lvl, msg, f) => { if (lvl === 'error') console.log(lvl, msg, f); }, revenants: true, omens: true });
const sim = shard.sim;
sim.rng = new RNG(seed);
shard.backfill = () => {};

/** @type {Record<string, {n:number, b:number, max:number}>} */ const kinds = {};
let sizes = [];
/** What a socket would put on the wire: the payload and its frame header. */
const wire = (n) => n + (n < 126 ? 2 : n < 65536 ? 4 : 10);
const count = (kind, n) => { const k = (kinds[kind] ||= { n: 0, b: 0, max: 0 }); k.n++; k.b += n; k.max = Math.max(k.max, n); if (kind === 'snap') sizes.push(n); };
/** @type {((s:any, d:any) => void)|null} hook for scratch experiments */
let tap = null;
if (process.env.TAP) tap = (await import(process.env.TAP)).tap;

/** sent this tick; counted after the clock stops */
/** @type {any[]} */ let sent = [];
const tally = () => {
  for (const [s, d] of sent) {
    const text = typeof d === 'string';
    count(text ? JSON.parse(d).t : 'snap', wire(text ? Buffer.byteLength(d) : d.length));
    if (tap) tap(s, d);
  }
  sent = [];
};

const sessions = [];
for (let i = 0; i < players + bots; i++) {
  const p = addBot(sim, i % 2 ? 'hunter' : 'witch') || [...sim.players].at(-1);
  if (i >= players) continue;
  p.human = true;
  p.house.human = true;
  const conn = { open: true, ip: '1', backlog: 0, on() {}, close() {}, send(/** @type {any} */ d) {
    sent.push([s, d]);
  } };
  shard.onConn(conn);
  const s = [...shard.sessions].at(-1);
  s.house = p.house;
  sessions.push(s);
}

const ticks = Math.round(minutes * 60 / DT);
const warm = 200; // the first seconds carry the hello and warm the code up
let ms = 0, worst = 0;
for (let i = 0; i < ticks + warm; i++) {
  if (i === warm) { tally(); for (const k in kinds) delete kinds[k]; sizes = []; }
  const t0 = performance.now();
  shard.tick();
  const d = performance.now() - t0;
  tally();
  if (i >= warm) { ms += d; worst = Math.max(worst, d); }
}

const secs = ticks * DT * players;
sizes.sort((a, b) => a - b);
const q = (f) => sizes[Math.floor((sizes.length - 1) * f)];
let total = 0;
console.log(`${minutes} min, ${players} players, ${bots} bots, seed ${seed}, ${sim.monsters.size} monsters`);
for (const [k, v] of Object.entries(kinds).sort((a, b) => b[1].b - a[1].b)) {
  total += v.b;
  console.log(`  ${k.padEnd(8)} ${(v.b / secs).toFixed(0).padStart(7)} B/s per player   ${(v.b / v.n).toFixed(0).padStart(6)} B each   ${(v.n / secs).toFixed(2)} /s   largest ${v.max}`);
}
console.log(`  total    ${(total / secs).toFixed(0).padStart(7)} B/s per player`);
console.log(`  snapshot size: median ${q(0.5)}, 95% ${q(0.95)}, 99% ${q(0.99)}, largest ${q(1)} B; over one packet (1400 B): ${(sizes.filter((x) => x > 1400).length / sizes.length * 100).toFixed(2)}%`);
console.log(`  server: ${(ms / ticks).toFixed(2)} ms a tick, worst ${worst.toFixed(1)} ms`);
if (process.env.TAP) (await import(process.env.TAP)).done?.(secs);
process.exit(0);

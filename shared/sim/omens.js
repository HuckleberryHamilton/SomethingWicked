// @ts-check
// rev16: the day's omen. Each real day (the same midnight as the House Well and
// the daily events) the valley draws one omen from the day number and its
// seed, so every heir on the shard lives under the same sky. An omen is one
// small, plain twist to the day's numbers, never a new rule to learn: monsters
// a little fiercer and richer, gathering a little kinder, the dash back
// sooner. The omens come round in shuffled runs and two days running never
// share one.
//
// Switched on with the Sim option `omens: true` (the server and the offline
// valley do; OMENS=0 turns them off on a server). Off, there is no omen, so
// tests and tools keep the plain numbers whatever the date.
import { RNG } from '../rng.js';
import { dayOf } from './well.js';

/**
 * The omens. `line` is what the player reads; the numbers are the twist.
 * @type {Record<string, {name:string, line:string, icon:string, risen?:boolean}>}
 */
export const OMENS = {
  bloodmoon: { name: 'Blood Moon', line: 'Monsters beyond the havens hit harder, and carry more gold.', icon: 'moon' },
  greenman: { name: 'Green Man’s Day', line: 'Every gather brings up a little more.', icon: 'mat-herb' },
  gravesday: { name: 'Gravesday', line: 'The risen walk twice as long, and laying them down pays double renown.', icon: 'ws-grave-rise', risen: true },
  fairwinds: { name: 'Fair Winds', line: 'Every heir walks a little quicker.', icon: 'wg-moonstep-boots' },
  thinveil: { name: 'Thin Veil', line: 'The dash comes back sooner.', icon: 'ws-veil' },
  crows: { name: 'Crows’ Gossip', line: 'Errands pay a quarter more gold and XP.', icon: 'crow' },
};

/** How strong each twist is. */
export const OMEN_K = {
  /** Blood Moon: monster blows on heirs outside their haven, and monster gold */
  bloodDmg: 1.15, bloodGold: 1.3,
  /** Green Man's Day: resources from a gather (rounded, at least one more) */
  green: 1.25,
  /** Gravesday: a revenant's time above ground, and the renown for putting one down */
  graveLife: 2, graveRenown: 2,
  /** Fair Winds: walking speed */
  wind: 1.08,
  /** Thin Veil: the dash's cooldown */
  veil: 0.7,
  /** Crows' Gossip: errand gold and XP */
  crows: 1.25,
};

/** The omens a valley can draw: Gravesday only where the dead can rise. @param {boolean} risen */
export const omenPool = (risen) => Object.keys(OMENS).filter((k) => risen || !OMENS[k].risen);

/** One run of the omens in a seeded order (each run lasts as many days as there are omens). */
function run(b, seed, n) {
  const rng = new RNG(((b * 2246822519) ^ (seed >>> 0) ^ 0x0e1e) >>> 0);
  rng.next();
  const order = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  return order;
}

/**
 * The omen for a day: seeded, so every shard on the same seed agrees. The
 * omens come round in shuffled runs, so each one shows up every week or so,
 * and a run never starts with the omen the last one ended on.
 * @param {number} day @param {number} seed @param {boolean} [risen] may the dead rise here
 */
export function omenFor(day, seed, risen = true) {
  const pool = omenPool(risen), n = pool.length;
  const b = Math.floor(day / n), cur = run(b, seed, n);
  if (cur[0] === run(b - 1, seed, n)[n - 1]) [cur[0], cur[1]] = [cur[1], cur[0]];
  return pool[cur[day - b * n]];
}

/**
 * Today's omen key for this sim, or '' with omens off. Asked every blow and
 * every step, so the clock is read only about once a second of game time.
 * @param {any} sim @returns {string}
 */
export function omenKey(sim) {
  if (!sim.opts?.omens) return '';
  const O = sim.omenDay, n = sim.tickN ?? 0;
  if (O && n - O.at < 20 && n >= O.at) return O.k;
  const d = dayOf(sim.clock());
  if (!O || O.day !== d) sim.omenDay = { day: d, k: omenFor(d, sim.opts?.seed ?? 0, !!sim.opts?.revenants), at: n };
  else O.at = n;
  return sim.omenDay.k;
}

/** Is this the omen today? @param {any} sim @param {string} k */
export const omenIs = (sim, k) => omenKey(sim) === k;

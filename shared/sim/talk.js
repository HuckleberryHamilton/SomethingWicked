// @ts-check
// Dialogue: monsters that mutter when they spot you, keepers that speak when
// you reach their hall, knocking in the old mines, and the elder at each
// hearth who greets heirs coming home and tells a new heir who came before.
//
// Everything here is an event ({e:'say'}) and nothing is saved, so it costs
// old saves nothing. A line with an `id` floats over that creature; a line
// with `who` comes from someone at the hearth; a line with neither is the
// valley itself talking.
import { BARKS, BARK_CHANCE, KEEPER_LINES, DELVE_LINES, KNOCKS, ELDERS, HOME_LINES, HEIR_LINES, fill } from '../data/lines.js';
import { MONSTERS } from '../data/monsters.js';
import { ZONES } from '../constants.js';

/** A player hears a mutter at most this often (seconds), so a pack is not a choir. */
const BARK_GAP = 7;
/** Away this long before the elder bothers to say hello (seconds). */
const AWAY_MIN = 50;
/** And no more than once in this long. */
const GREET_GAP = 200;
/** Seconds between knocks in the mines, per instance. */
const KNOCK_EVERY = [35, 70];

const keeperKey = (type) => (type === 'revenant_w' || type === 'revenant_h' ? 'revenant' : type);

/**
 * A monster has just picked a player to go for: maybe say something.
 * Keepers, elites and the Mother always speak, once a life.
 */
export function onSpot(sim, m, tgt) {
  if (!tgt || tgt.t !== 'p' || m.said || m.ally) return;
  const d = MONSTERS[m.type];
  const big = m.keeper || m.boss || d.elite;
  const pool = big ? KEEPER_LINES[keeperKey(m.type)] : BARKS[m.type];
  if (!pool) return;
  m.said = true;
  if (!big) {
    if ((tgt.heardAt ?? -99) > sim.time - BARK_GAP || !sim.rng.chance(BARK_CHANCE)) return;
    tgt.heardAt = sim.time;
  }
  const text = fill(sim.rng.pick(pool), { name: m.rname || d.name, house: m.rhouse || '' });
  sim.emit({ e: 'say', id: m.id, x: m.x, z: m.z, text, big: big ? 1 : 0 });
}

/** One line for the party going below. */
export function delveLine(sim, kind) {
  const pool = DELVE_LINES[kind];
  return pool ? sim.rng.pick(pool) : '';
}

/** Once a second from the delve tick: something knocks in the mines. */
export function tickKnocks(sim, inst) {
  if (inst.kind !== 'mine' || inst.cleared) return;
  const t = sim.time;
  if (!inst.knockAt) { inst.knockAt = t + sim.rng.range(KNOCK_EVERY[0] * 0.5, KNOCK_EVERY[1] * 0.5); return; }
  if (t < inst.knockAt) return;
  inst.knockAt = t + sim.rng.range(KNOCK_EVERY[0], KNOCK_EVERY[1]);
  const text = sim.rng.pick(KNOCKS);
  for (const p of sim.players) if (p.inst === inst.id && !p.dead && !p.bot) sim.emit({ e: 'say', to: p.id, text });
}

/** Heading out: note the time, so the elder knows how long you were gone. */
export function onLeaveHome(sim, p) {
  p.leftHomeAt = sim.time;
}

/** Coming home: the elder at the hearth has a word, now and then. */
export function onComeHome(sim, p) {
  if (p.bot || p.dead) return;
  const t = sim.time;
  if (p.leftHomeAt == null || t - p.leftHomeAt < AWAY_MIN) return;
  if ((p.greetAt ?? -1e9) > t - GREET_GAP) return;
  p.greetAt = t;
  const lines = HOME_LINES[p.faction];
  const items = p.bag.items.length + Object.values(p.bag.res || {}).reduce((a, b) => a + b, 0) / 8;
  const mood = p.hp < p.maxHp * 0.4 || p.wounded > 0 ? 'hurt' : p.bag.gold >= 60 || items >= 3 ? 'haul' : 'plain';
  sim.emit({ e: 'say', to: p.id, who: ELDERS[p.faction], text: sim.rng.pick(lines[mood]) });
}

/** How the last heir went, in a few words: "fell to a Black Shuck in Witchwood Frontier". */
export function howTheyWent(L) {
  const k = L.killer;
  let how = 'was lost to the valley';
  if (k?.kind === 'player') how = `was slain by ${k.name}`;
  else if (k?.kind === 'ward') how = `fell to the ${k.name}`;
  else if (k?.name) how = `fell to ${k.name.startsWith('The ') ? k.name : (/^[AEIOU]/.test(k.name) ? 'an ' : 'a ') + k.name}`;
  const where = L.delve ? `the ${L.delve}` : ZONES[L.zone]?.name;
  return where ? `${how} in ${where}` : how;
}

/**
 * The next of the line steps up: the elder names the one who came before.
 * Sent to the old heir's id, which the client is still listening on.
 * @param {any} sim @param {any} prev the fallen heir @param {any} next the new one
 */
export function onNewHeir(sim, prev, next) {
  if (!prev.human || !prev.ledger || prev.ledger.status !== 'slain') return;
  const text = fill(sim.rng.pick(HEIR_LINES[prev.faction]), { prev: prev.name, how: howTheyWent(prev.ledger), name: next.name });
  sim.emit({ e: 'say', to: prev.id, who: ELDERS[prev.faction], text });
}

// Monsters that give up a chase run home with the wounds they have. Running
// back is not a heal; the slow mend of an idle monster is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWorld } from '../shared/world.js';
import { Sim } from '../shared/sim/sim.js';
import { think } from '../shared/sim/monsters.js';
import { TICK_HZ } from '../shared/constants.js';

const SEED = 20261204;
const world = buildWorld(SEED);

/** A wounded gorb some way from home, already running back. */
function runaway(opts = {}) {
  const sim = new Sim({ seed: SEED, bots: 0, world });
  const at = world.spawns.find((s) => s.type === 'gorb');
  const m = sim.spawnMonster({ type: 'gorb', x: at.x, z: at.z, lvl: 5, n: 1 }, 5, { spread: 0, ...opts });
  m.home = { x: m.x, z: m.z };
  m.x += 6;
  m.hp = m.maxHp * 0.3;
  m.leash = true;
  m.asleep = false;
  m.threat = { 1: 10 };
  m.lastHit = sim.time;
  return { sim, m };
}
/** Let just this monster live for some seconds. */
function live(sim, m, secs, until = () => false) {
  for (let i = 0; i < secs * TICK_HZ && !until(); i++) { sim.time += 1 / TICK_HZ; sim.tickN++; think(sim, m); }
}

test('a monster that runs home arrives with its wounds and forgets the fight', () => {
  const { sim, m } = runaway();
  live(sim, m, 10, () => !m.leash);
  assert.equal(m.leash, false, 'it got home');
  assert.ok(Math.abs(m.hp - m.maxHp * 0.3) < 0.01, `still wounded, not healed: ${m.hp} of ${m.maxHp}`);
  assert.deepEqual(m.threat, {}, 'the fight is over');
});

test('at home a wild monster mends bit by bit, and only after a quiet spell', () => {
  const { sim, m } = runaway();
  live(sim, m, 10, () => !m.leash);
  m.lastHit = sim.time;
  live(sim, m, 5);
  assert.ok(m.hp < m.maxHp * 0.31, 'not while the blow is fresh');
  live(sim, m, 5);
  assert.ok(m.hp > m.maxHp * 0.4 && m.hp < m.maxHp * 0.95, `part way back: ${m.hp} of ${m.maxHp}`);
  live(sim, m, 15);
  assert.equal(m.hp, m.maxHp, 'whole again in the end');
});

test('a lair monster that runs home still keeps its wounds for good', () => {
  const { sim, m } = runaway({ owners: new Set(['h1']), leash: 20 });
  live(sim, m, 25);
  assert.ok(Math.abs(m.hp - m.maxHp * 0.3) < 0.01, 'no mending in a lair');
});

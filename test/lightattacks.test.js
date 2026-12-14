// rev11: plain weapon blows are marked on their hit events, so the screen can
// keep them small (a streak and the weapon's shape, no spark burst) and save
// the big effects for abilities. And the frame meter's figures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { autoAttack, damage, fire, tickProjectiles } from '../shared/sim/combat.js';
import { frameStats } from '../client/ui/meter.js';

function setup() {
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 1 });
  const h = sim.createHouse({ name: 'TAda', given: 'Ada', faction: 'witch', human: true });
  const p = sim.spawnHeir(h, { human: true });
  const m = [...sim.monsters].find((x) => !x.ally && !x.dead && !x.owners);
  assert.ok(m, 'a monster to hit');
  m.hp = m.maxHp = 1e6;
  m.x = p.x + 1; m.z = p.z;
  p.target = m.id; p.atkCd = 0;
  sim.takeEvents();
  return { sim, p, m };
}

/** @param {Sim} sim @param {number} id */
function hitOn(sim, id) { return sim.takeEvents().find((e) => e.e === 'hit' && e.id === id); }

test('a melee blow from the weapon is marked plain', () => {
  const { sim, p, m } = setup();
  p.kind = 'melee'; p.range = 2;
  autoAttack(sim, p);
  const ev = hitOn(sim, m.id);
  assert.ok(ev, 'the blow landed');
  assert.equal(ev.b, 1);
});

test('a plain shot is marked plain when it lands; an ability shot is not', () => {
  const { sim, p, m } = setup();
  p.kind = 'ranged'; p.range = 9;
  autoAttack(sim, p);
  let ev;
  for (let i = 0; i < 40 && !ev; i++) { tickProjectiles(sim); ev = hitOn(sim, m.id); }
  assert.ok(ev, 'the shot landed');
  assert.equal(ev.b, 1);
  fire(sim, p, m, 5, 'stake', { ability: true });
  ev = undefined;
  for (let i = 0; i < 40 && !ev; i++) { tickProjectiles(sim); ev = hitOn(sim, m.id); }
  assert.ok(ev, 'the ability shot landed');
  assert.equal(ev.b, undefined);
});

test('ability blows and ticks keep their full effects', () => {
  const { sim, p, m } = setup();
  damage(sim, p, m, 5, { raw: true });
  assert.equal(hitOn(sim, m.id).b, undefined);
  damage(sim, p, m, 5, { raw: true, dot: true });
  assert.equal(hitOn(sim, m.id).b, undefined);
});

test('frame meter: average, 1% low and worst frame', () => {
  // 99 smooth frames at 30 fps and one hitch of 100 ms
  const gaps = [...Array(99).fill(1000 / 30), 100];
  const s = frameStats(gaps);
  assert.ok(Math.abs(s.ms - (99 * 1000 / 30 + 100) / 100) < 1e-6);
  assert.equal(Math.round(s.worst), 100);
  assert.equal(Math.round(s.low1), 10);
  assert.deepEqual(frameStats([]), { fps: 0, ms: 0, low1: 0, worst: 0 });
});

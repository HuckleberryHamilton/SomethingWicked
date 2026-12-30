// The dash goes where you aim it: the held stick, a flick, or with no thumb a
// step back from your foe (else straight ahead). Ham, Dec 30: "my dash seems
// to be acting odd, going backwards". A dash button press arrived as its own
// message with no stick in it, the server read that as "stick let go", and
// with no stick the old fallback stepped backwards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { dodgeDir } from '../shared/sim/combat.js';
import { DODGE } from '../shared/data/progression.js';
import { DashPredict, DASH_HOLD, DASH_GIVE_UP } from '../client/dashpred.js';

function heir() {
  const sim = new Sim({ rngSeed: 3, bots: 0 });
  const house = sim.createHouse({ name: 'T', given: 'Ada', faction: 'witch', human: true });
  const p = sim.spawnHeir(house, { human: true });
  p.autoOn = false;
  p.target = null;
  return { sim, p };
}

/** Run the dash out and return how far the heir went. */
function runDash(sim, p) {
  const x0 = p.x, z0 = p.z;
  for (let i = 0; i < 20 && (p.dashT > 0 || i === 0); i++) sim.step();
  return [p.x - x0, p.z - z0];
}

test('pressing the dash button while steering dashes the way you steer, not backwards', () => {
  const { sim, p } = heir();
  sim.setInput(p, { mx: 0, mz: 1, act: true });
  for (let i = 0; i < 5; i++) sim.step();
  // the button sends only the dodge, no stick
  sim.setInput(p, { dodge: true, act: true });
  assert.equal(p.input.mz, 1, 'the dash button does not let go of the stick');
  assert.ok(p.dashVz > 0, `dash heads along the stick (vz ${p.dashVz})`);
  const [, dz] = runDash(sim, p);
  assert.ok(dz > DODGE.dist * 0.8, `went forward ${dz}`);
});

test('a cast, a tap or a target change never lets go of the stick', () => {
  const { sim, p } = heir();
  sim.setInput(p, { mx: 1, mz: 0 });
  sim.setInput(p, { cast: 0, act: true });
  sim.setInput(p, { key: 'no_such_thing' });
  sim.setInput(p, { tgt: null });
  assert.equal(p.input.mx, 1);
  // a real stick message still moves it, and letting go still stops
  sim.setInput(p, { mx: 0, mz: 0 });
  assert.equal(p.input.mx, 0);
});

test('a flick (or the stick sent with the dash) wins over the stick on the server', () => {
  const { sim, p } = heir();
  sim.setInput(p, { mx: 1, mz: 0 });
  sim.setInput(p, { dodge: [0, -1], act: true });
  assert.ok(p.dashVz < 0 && Math.abs(p.dashVx) < 1e-9);
});

test('standing still with no foe, the dash goes the way the heir faces', () => {
  const { sim, p } = heir();
  p.rot = Math.PI / 2; // facing +x
  sim.setInput(p, { dodge: true, act: true });
  assert.ok(p.dashVx > 0, `forward, not backwards (vx ${p.dashVx})`);
});

test('dodgeDir: thumb first, then away from the foe, then ahead', () => {
  const me = { x: 0, z: 0 };
  assert.deepEqual(dodgeDir(0, 2, 0, me), [0, 1]);
  const [ax, az] = dodgeDir(0, 0, 0, me, { x: 3, z: 0 });
  assert.ok(ax < -0.99 && Math.abs(az) < 1e-9, 'a step back from the foe');
  const [fx, fz] = dodgeDir(0, 0, Math.PI, me);
  assert.ok(Math.abs(fx) < 1e-9 && fz < -0.99, 'ahead the way it faces');
  // a foe standing right on top of you gives no way: fall back to facing
  const [ox, oz] = dodgeDir(0.05, 0, 0, me, { x: 0, z: 0 });
  assert.ok(Math.abs(ox) < 1e-9 && oz > 0.99);
});

test('the client plays the full dash, then holds for the server', () => {
  const d = new DashPredict();
  d.start(1, 0);
  let x = 0;
  for (let i = 0; i < 30; i++) x += d.step(1 / 60)[0];
  assert.ok(Math.abs(x - DODGE.dist) < 1e-6, `covered the dash distance (${x})`);
  assert.ok(!d.running && d.active, 'holding for the server');
  assert.equal(d.settle(2), false, 'server still behind: keep holding');
  assert.ok(d.active);
  assert.equal(d.settle(0.3), false);
  assert.ok(!d.active, 'caught up: back to normal');
});

test('the client gives up on a dash the server refused, and stops holding in time', () => {
  const d = new DashPredict();
  d.start(0, 1);
  assert.equal(d.settle(DASH_GIVE_UP + 1), true);
  assert.ok(!d.active);
  d.start(0, 1);
  for (let t = 0; t < DODGE.dur + DASH_HOLD + 0.05; t += 1 / 60) d.step(1 / 60);
  assert.ok(!d.active, 'never holds forever');
});

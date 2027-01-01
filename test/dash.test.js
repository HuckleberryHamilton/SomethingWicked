// The dash goes where you aim it: the held stick, a flick, or with no thumb a
// step back from your foe (else straight ahead). Ham, Dec 30: "my dash seems
// to be acting odd, going backwards". A dash button press arrived as its own
// message with no stick in it, the server read that as "stick let go", and
// with no stick the old fallback stepped backwards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { dodgeDir, blinkDir, castKey } from '../shared/sim/combat.js';
import { DODGE, ABILITY_BY_KEY } from '../shared/data/progression.js';
import { DashPredict, blinkFlight, DASH_HOLD, DASH_GIVE_UP, DASH_TRAIL } from '../client/dashpred.js';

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

// rev24: Crow Step waited for the server while the dash did not, so on a phone
// the press seemed to do nothing. It now plays at once, like the dash.
test('Crow Step played on screen lands where the server puts the heir', () => {
  const { sim, p } = heir();
  p.level = 20; p.ap = p.maxAp = 500; p.x = 0; p.z = -250; p.rot = 0;
  for (const m of [...sim.monsters]) if (Math.hypot(m.x, m.z + 250) < 40) sim.despawnMonster(m);
  const ab = ABILITY_BY_KEY.crow_step, d = new DashPredict();
  const [dx, dz] = blinkDir(ab, 0, 0, p.rot, p);
  d.start(dx, dz, blinkFlight(ab));
  // the server has not heard yet: even the whole way ahead is not a refusal
  let z = 0;
  for (let i = 0; i < 20; i++) z += d.step(1 / 60)[1];
  assert.equal(d.settle(z), false);
  assert.ok(d.active, 'holding for the server');
  castKey(sim, p, 'crow_step');
  const [gx, gz] = runDash(sim, p);
  assert.ok(Math.abs(gx) < 1e-6 && Math.abs(gz - z) < 0.05, `screen ${z}, server ${gz}`);
  d.settle(Math.abs(gz - z));
  assert.ok(!d.active, 'and it lets go once they agree');
});

test('blinkDir: the thumb first; Crow Step ahead, Smoke Step away from the foe or straight back', () => {
  const me = { x: 0, z: 0 }, foe = { x: 3, z: 0 }, crow = ABILITY_BY_KEY.crow_step, smoke = ABILITY_BY_KEY.smoke_step;
  const near = (a, b) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9, `${a} is not ${b}`);
  for (const ab of [crow, smoke]) near(blinkDir(ab, 0, 2, 1, me, foe), [0, 1]);
  near(blinkDir(crow, 0, 0, 0, me, foe), [0, 1]);
  near(blinkDir(smoke, 0, 0, 0, me, foe), [-1, 0]);
  near(blinkDir(smoke, 0, 0, 0, me), [0, -1]);
});

test('a dash stays where it landed until the late path on screen has come up behind it', () => {
  const d = new DashPredict();
  d.start(0, 1);
  for (let i = 0; i < 20; i++) { d.step(1 / 60); d.trailing(0, 1 / 60); }
  d.settle(0.1);
  assert.ok(!d.active, 'the server agrees');
  assert.ok(d.trailing(4.6, 1 / 60), 'but the path on screen is still where the dash began');
  assert.ok(!d.trailing(0.1, 1 / 60), 'there now: back to normal');
  d.start(0, 1);
  let t = 0;
  while (t < 9 && (d.step(1 / 60), d.trailing(5, 1 / 60))) t += 1 / 60;
  assert.ok(t < DODGE.dur + DASH_TRAIL + 0.1, 'never for ever');
});

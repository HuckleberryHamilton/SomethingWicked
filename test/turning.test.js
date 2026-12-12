// Smooth turning and where the target frame hangs (pure helpers, no DOM or WebGL).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wrapAngle, easeAngle, selfFacing, TURN_RATE, SELF_TURN_RATE } from '../client/render/turn.js';
import { intake } from '../client/render/views.js';
import { targetSpot } from '../client/ui/hang.js';

const near = (a, b, eps = 1e-6) => Math.abs(wrapAngle(a - b)) < eps;

test('angles wrap into (-π, π]', () => {
  assert.ok(near(wrapAngle(3 * Math.PI), Math.PI));
  assert.ok(Math.abs(wrapAngle(0.5 + 4 * Math.PI) - 0.5) < 1e-9);
  assert.ok(Math.abs(wrapAngle(-0.5 - 6 * Math.PI) + 0.5) < 1e-9);
});

test('easing turns the short way round, across the ±π seam', () => {
  const from = Math.PI - 0.1, to = -Math.PI + 0.1;
  const r = easeAngle(from, to, TURN_RATE, 1 / 60);
  // a short step forward through π, not a long swing back through 0
  assert.ok(Math.abs(wrapAngle(r - from)) < 0.2);
  assert.ok(wrapAngle(r - from) > 0);
});

test('easing is smooth: same result in one long frame or many short ones, and never overshoots', () => {
  let a = 0;
  for (let i = 0; i < 10; i++) a = easeAngle(a, 1, TURN_RATE, 0.01);
  const b = easeAngle(0, 1, TURN_RATE, 0.1);
  assert.ok(Math.abs(a - b) < 1e-9);
  assert.ok(b > 0 && b < 1);
  assert.ok(near(easeAngle(0, 1, TURN_RATE, 10), 1, 1e-6));
  assert.ok(Math.abs(easeAngle(0.3, 1, TURN_RATE, 0) - 0.3) < 1e-12);
});

test('a monster keeps turning through the whole snapshot interval instead of snapping and holding', () => {
  const views = new Map();
  const ent = (rot) => [7, 'm', 0, 0, rot, 100, 0, 3, 'gorb', 0];
  intake(views, [ent(0)], 0, 100);
  intake(views, [ent(Math.PI / 2)], 100, 100);
  const v = views.get(7);
  const seen = [];
  for (let f = 0; f < 6; f++) { v.rot = easeAngle(v.rot, v.trot, TURN_RATE, 1 / 60); seen.push(v.rot); }
  // still moving at the end of the interval: each frame turns a little further
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i] > seen[i - 1]);
  assert.ok(seen[5] < Math.PI / 2);
});

test('your own facing follows the stick, unless the server says you face a foe', () => {
  assert.ok(near(selfFacing(0, [1, 0], false), Math.PI / 2));
  assert.ok(near(selfFacing(0, [0, -1], false), Math.PI));
  assert.equal(selfFacing(1.2, [1, 0], true), 1.2, 'in a fight the server aims');
  assert.equal(selfFacing(1.2, [0.05, 0.05], false), 1.2, 'stick at rest: the server');
  assert.ok(SELF_TURN_RATE > TURN_RATE);
});

// a 390-wide phone: card 0–150, standing banner 154–254, map banner 259–359, buttons 362–390
const card = { left: 8, right: 150, top: 8, bottom: 160 };
const evbRolled = { left: 154, right: 254, top: 8, bottom: 48 };
const evbOpen = { ...evbRolled, bottom: 190 };
const locbRolled = { left: 259, right: 359, top: 8, bottom: 48 };
const locbOpen = { ...locbRolled, bottom: 240 };
const btns = { left: 362, right: 390, top: 8, bottom: 100 };

test('the target frame hangs under the standing banner, in the gap between card and map', () => {
  const s = targetSpot(evbRolled, [card, locbRolled, btns], 390);
  assert.equal(s.top, evbRolled.bottom + 4);
  assert.ok(s.x - s.w / 2 >= card.right, 'clear of the card');
  assert.ok(s.x + s.w / 2 <= locbRolled.left, 'clear of the map banner');
  assert.ok(s.w > 0 && s.w <= 240);
});

test('the frame follows the standing banner rolled or unrolled', () => {
  const up = targetSpot(evbRolled, [card, locbRolled, btns], 390);
  const down = targetSpot(evbOpen, [card, locbRolled, btns], 390);
  assert.equal(down.top - up.top, evbOpen.bottom - evbRolled.bottom);
  assert.equal(down.x, up.x);
});

test('the map banner rolled or unrolled never moves the frame', () => {
  const a = targetSpot(evbRolled, [card, locbRolled, btns], 390);
  const b = targetSpot(evbRolled, [card, locbOpen, btns], 390);
  assert.deepEqual(a, b);
});

test('on a wide window the frame stays under the banner, at most 240 wide', () => {
  const evb = { left: 190, right: 420, top: 10, bottom: 60 };
  const s = targetSpot(evb, [{ left: 10, right: 186, top: 10, bottom: 200 }, { left: 1000, right: 1230, top: 10, bottom: 60 }], 1280);
  assert.equal(s.w, 240);
  assert.equal(s.x, 310, 'centred under the banner, slid just clear of the card');
});

test('the snapshot says whether you are squared up to a foe', async () => {
  const { Sim } = await import('../shared/sim/sim.js');
  const { buildSnapshot, newSession } = await import('../shared/protocol.js');
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 1 });
  const h = sim.createHouse({ name: 'TAda', given: 'Ada', faction: 'witch', human: true });
  const p = sim.spawnHeir(h, { human: true });
  const snap = buildSnapshot(sim, p, newSession(), []);
  assert.equal(snap.me.fc, 0, 'no foe, no aim');
});

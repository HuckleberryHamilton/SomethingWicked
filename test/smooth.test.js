// Over the tunnel snapshots land unevenly; bodies on screen must not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SnapClock, intake, walk } from '../client/render/views.js';
import { RNG } from '../shared/rng.js';

const SPEED = 8.4;
/** a body walking a circle at SPEED, ten snapshots a second, each landing `late(i)` ms after its time */
function run(late, secs = 40) {
  const at = (t) => [Math.cos(t / 1000 * SPEED / 12) * 12, Math.sin(t / 1000 * SPEED / 12) * 12];
  const views = new Map(), clock = new SnapClock();
  let landed = 0;
  const line = Array.from({ length: secs * 10 }, (_, i) => (landed = Math.max(landed, i * 100 + 40 + late(i))));
  const speeds = [];
  let k = 0, was = null;
  for (let now = 0; now < secs * 1000 - 500; now += 1000 / 60) {
    for (; k < line.length && line[k] <= now; k++) {
      const [x, z] = at(k * 100);
      intake(views, [[1, 'm', x, z, 0, 100, 1, 1, 'gorb', '']], line[k], 100, 0, clock.due(k * 100, line[k]));
    }
    const v = views.get(1);
    if (!v) continue;
    walk(v, now, 1 / 60);
    if (was && now > 6000) speeds.push(Math.hypot(v.x - was[0], v.z - was[1]) * 60);
    was = [v.x, v.z];
  }
  speeds.sort((a, b) => a - b);
  return { slow: speeds[Math.floor(speeds.length * 0.01)], fast: /** @type {number} */ (speeds.at(-1)), margin: clock.margin };
}

test('on an even line others walk at their true pace, with nothing held back', () => {
  const r = run(() => 0);
  assert.ok(r.slow > SPEED * 0.97 && r.fast < SPEED * 1.03, JSON.stringify(r));
  assert.ok(r.margin < 1);
});

test('snapshots landing in bunches no longer make bodies stop and hop', () => {
  const rng = new RNG(3);
  const r = run((i) => (i % 4 === 0 ? rng.range(90, 130) : rng.range(0, 20)));
  assert.ok(r.fast < SPEED * 1.35, `fastest step ${r.fast}`);
  assert.ok(r.slow > SPEED * 0.25, `slowest step ${r.slow}`);
  assert.ok(r.margin <= 150);
});

test('after a long stall a body slides back to its place instead of jumping there', () => {
  const r = run((i) => (i % 80 === 79 ? 500 : 0));
  assert.ok(r.fast < SPEED * 6, `a stall hides four metres; no frame covers more than ${(SPEED * 6 / 60).toFixed(1)} m (${(r.fast / 60).toFixed(2)})`);
});

test('a teleport still snaps', () => {
  const views = new Map(), ent = (x) => [[1, 'p', x, 0, 0, 100, 0, 1, 'witch', '', null]];
  intake(views, ent(0), 0, 100);
  intake(views, ent(0.5), 100, 100);
  intake(views, ent(90), 200, 100);
  const v = views.get(1);
  walk(v, 201, 1 / 60);
  assert.equal(v.x, 90);
});

test('a bolt on an uneven line is drawn to the end of its flight', () => {
  const views = new Map(), bolt = (x) => [[9, 'j', x, 0, 0, 0, 0, 0, 'bolt']];
  intake(views, bolt(0), 0, 100, 0, 250);
  intake(views, bolt(2), 100, 100, 0, 350);
  intake(views, [], 200, 100, 0, 450);
  assert.ok(views.has(9), 'still flying on screen');
  walk(views.get(9), 340, 1 / 60);
  assert.ok(views.get(9).x > 1.7);
  intake(views, [], 400, 100, 0, 650);
  intake(views, [], 500, 100, 0, 750);
  assert.equal(views.has(9), false);
});

test('a phone waking from sleep starts its clock over', () => {
  const c = new SnapClock();
  for (let i = 0; i < 30; i++) c.due(i * 100, i * 100 + 50);
  const due = c.due(60000, 90000);
  assert.ok(Math.abs(due - 90100) < 1, String(due));
});

// The XP ribbon on the vessel: it sways every frame without freezing or
// jumping, a heavy hit flutters it to a new spot, and any other hit has a
// one-in-five chance to flutter it where it hangs.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// just enough of a browser for the vessel to draw into nothing
const noop = () => {};
const grad = { addColorStop: noop };
const ctx = new Proxy({}, { get: (_, k) => (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : noop), set: () => true });
const store = new Map();
Object.assign(globalThis, {
  window: { devicePixelRatio: 2 },
  sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
});
const { Vessel, SHIVER_CHANCE } = await import('../client/ui/vessel.js');

function vessel() {
  const canvas = { width: 0, height: 0, getContext: () => ctx, getBoundingClientRect: () => ({ width: 86, height: 114 }) };
  const v = new Vessel(/** @type {any} */ (canvas), 'witch');
  v.set(1, 0, 1, 0.4, '');
  return v;
}
const DT = 1 / 60;
/** @param {any} v @param {number} secs @param {(v: any) => void} [each] */
const run = (v, secs, each = noop) => { for (let i = 0; i < Math.round(secs / DT); i++) { v.frame(DT); each(v); } };

test('the ribbon draws every frame, even when nothing else moves', () => {
  const v = vessel();
  run(v, 5); // let the brew settle
  let draws = 0;
  const draw = v.draw.bind(v);
  v.draw = (G) => { draws++; draw(G); };
  const ph = v.swayPh;
  run(v, 2);
  assert.equal(draws, 120);
  assert.ok(Math.abs(v.swayPh - ph - 2 * 1.2) < 1e-6, 'the idle sway keeps a steady pace');
});

test('a big hit long into a session flutters smoothly: no reversing, racing or snapping', () => {
  const v = vessel();
  run(v, 600); // ten minutes in, where the old wave raced backwards at hundreds of turns a second
  v.set(0.7, 0, 1, 0.4, '');
  let { swayPh: ps, twistPh: pt, flare: pf } = v;
  let peak = 0;
  run(v, 2.5, (w) => {
    const ds = w.swayPh - ps, dtw = w.twistPh - pt, df = Math.abs(w.flare - pf);
    assert.ok(ds > 0 && ds <= DT * (1.2 + 9) + 1e-9, `sway steps ${ds}`);
    assert.ok(dtw > 0 && dtw <= DT * (0.6 + 5) + 1e-9, `twist steps ${dtw}`);
    assert.ok(df < 0.2, `flutter jumps by ${df} in one frame`);
    peak = Math.max(peak, w.flare);
    ps = w.swayPh; pt = w.twistPh; pf = w.flare;
  });
  assert.equal(peak, 1);
  assert.equal(v.flutter, 0, 'and it dies away');
});

test('one hit in five, too light to move the ribbon, flutters it in place', () => {
  const v = vessel();
  const spot = v.spot;
  v.rand = () => SHIVER_CHANCE + 0.01;
  v.set(0.95, 0, 1, 0.4, '');
  run(v, 0.2);
  assert.equal(v.flutter, 0, 'a roll over the chance does nothing');
  v.rand = () => SHIVER_CHANCE - 0.01;
  v.set(0.9, 0, 1, 0.4, '');
  run(v, 0.2);
  assert.ok(v.flutter > 0.4 && v.flutter < 0.6, 'a roll under it flutters, softer than a big hit');
  assert.equal(v.spot, spot, 'and the ribbon stays where it hangs');
  assert.equal(SHIVER_CHANCE, 0.2);
});

test('hits in a row never stack or cut a big flutter short', () => {
  const v = vessel();
  v.rand = () => 0;
  v.set(0.95, 0, 1, 0.4, '');
  run(v, 0.1);
  const f = v.flutter;
  v.set(0.9, 0, 1, 0.4, ''); // another light hit while it is still fluttering
  assert.equal(v.kick, 0);
  run(v, DT);
  assert.ok(v.flutter < f, 'the second hit is ignored');
  // a big hit on top still flutters it fully and moves it
  const spot = v.spot;
  v.set(0.5, 0, 1, 0.4, '');
  assert.notEqual(v.spot, spot);
  while (v.kick > 0) run(v, DT);
  assert.equal(v.flutter, 1);
  v.set(0.45, 0, 1, 0.4, ''); // and a light hit right after doesn't drag it back down
  run(v, DT);
  assert.ok(v.flutter > 1 - DT, 'it keeps dying away at its own pace');
});

test('about a fifth of light hits flutter the ribbon', () => {
  const v = vessel();
  let seed = 9;
  v.rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let hp = 1, n = 0;
  for (let i = 0; i < 2000; i++) {
    hp = hp > 0.5 ? hp - 0.02 : 1; // light hits, with a heal when low
    v.set(hp, 0, 1, 0.4, '');
    if (v.kick > 0) n++;
    run(v, 2); // let each flutter finish
  }
  // the refill steps up don't count as hits; about 1 in 26 sets is a heal
  assert.ok(n > 300 && n < 470, `${n} flutters`);
});

test('a blow you land flaps the tail out and lets it settle, with no jumps', () => {
  const v = vessel();
  v.spot = 2; v.ribX = v.spotX(2);
  run(v, 1);
  let prev = v.tail, peak = 0;
  v.flick();
  run(v, 2, (w) => {
    assert.ok(Math.abs(w.tail - prev) < 0.1, "moves a little each frame");
    peak = Math.max(peak, w.tail); prev = w.tail;
  });
  assert.ok(peak > 0.15, `flaps out to the right, away from the glass (${peak})`);
  assert.ok(Math.abs(v.tail) < 0.01 && Math.abs(v.tailV) < 0.05, 'and settles');
  // fast blows keep it flapping but never fling it off
  for (let i = 0; i < 40; i++) { v.flick(); run(v, 0.15); assert.ok(Math.abs(v.tail) < 0.5); }
  // on the left spot it flaps out to the left
  const u = vessel(); u.spot = 0; u.flick(); run(u, 0.15);
  assert.ok(u.tail < -0.1);
});

test('a blow you land and a hit you take play together without fighting', () => {
  const v = vessel();
  v.rand = () => 0;
  v.flick();
  v.set(0.5, 0, 1, 0.4, ''); // a big hit while the tail is out
  let prev = v.tail;
  run(v, 1, (w) => { assert.ok(Math.abs(w.tail - prev) < 0.1); prev = w.tail; });
  assert.ok(v.flutter > 0, 'the big flutter still runs its course');
});

test('a kill runs one shine down the ribbon; kills close together queue another', () => {
  const v = vessel();
  assert.equal(v.glint(0.5), 0);
  v.shine();
  run(v, 0.35);
  assert.ok(v.glint(0.5) > 0.5, 'halfway down at half time');
  assert.ok(v.glint(0.05) < 0.1, 'and already past the knot');
  v.shine(); v.shine(); // two more kills: only one more shine waits
  run(v, 0.4);
  assert.ok(v.gleam >= 0 && v.gleam < 0.2, 'the next shine starts from the knot');
  run(v, 0.8);
  assert.equal(v.gleam, -1, 'and then it rests');
});

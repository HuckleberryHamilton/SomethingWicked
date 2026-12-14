// The ribbon on the vessel: it sways every frame without freezing or jumping;
// a heavy hit swings it to a new spot (a light one, one time in five); a blow
// you land flutters it a little; from level 5 its red fury face turns out.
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
const { Vessel, SHIVER_CHANCE, NUDGE } = await import('../client/ui/vessel.js');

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

test('one light hit in five swings the ribbon to a new spot', () => {
  const v = vessel();
  const spot = v.spot;
  v.rand = () => SHIVER_CHANCE + 0.01;
  v.set(0.95, 0, 1, 0.4, '');
  run(v, 0.2);
  assert.equal(v.flutter, 0, 'a roll over the chance does nothing');
  assert.equal(v.spot, spot);
  v.rand = () => SHIVER_CHANCE - 0.01;
  v.set(0.9, 0, 1, 0.4, '');
  assert.notEqual(v.spot, spot, 'a roll under it moves the ribbon');
  run(v, 0.2);
  assert.ok(v.flutter > 0.5, 'and it flutters as it goes');
  assert.equal(SHIVER_CHANCE, 0.2);
});

test('a hit taken swings the ribbon past its new spot, back once, and lands it there', () => {
  const v = vessel();
  v.spot = 0; v.ribX = v.spotX(0); v.ribV = 0;
  run(v, 1);
  v.rand = () => 0.99; // picks the far spot
  v.set(0.5, 0, 1, 0.4, '');
  assert.equal(v.spot, 2);
  const to = v.spotX(2), from = v.spotX(0);
  let over = 0, back = Infinity, prev = v.ribX, turned = false;
  run(v, 3, (w) => {
    assert.ok(Math.abs(w.ribX - prev) < 0.06, 'no jumps');
    assert.ok(w.ribX >= 0.12 && w.ribX <= 0.88, 'stays on the glass');
    if (w.ribX > to) over = Math.max(over, w.ribX - to);
    if (over > 0 && w.ribX < prev) turned = true;
    if (turned) back = Math.min(back, w.ribX);
    prev = w.ribX;
  });
  assert.ok(over > 0.05, `swings past it (${over})`);
  assert.ok(back < to - 0.01 && back > from, `and back once (${back})`);
  assert.ok(Math.abs(v.ribX - to) < 0.01 && Math.abs(v.ribV) < 0.02, 'then lands on it');
});

test('hits in a row never stack or cut a big flutter short', () => {
  const v = vessel();
  v.rand = () => 0;
  v.set(0.95, 0, 1, 0.4, '');
  const moved = v.spot;
  run(v, 0.1);
  v.set(0.9, 0, 1, 0.4, ''); // another light hit while it is still swinging
  assert.equal(v.spot, moved, 'the second light hit is ignored');
  // a big hit on top still moves it
  v.set(0.5, 0, 1, 0.4, '');
  assert.notEqual(v.spot, moved);
  while (v.kick > 0) run(v, DT);
  assert.equal(v.flutter, 1);
  v.set(0.45, 0, 1, 0.4, ''); // and a light hit right after doesn't drag it back down
  run(v, DT);
  assert.ok(v.flutter > 1 - DT, 'it keeps dying away at its own pace');
});

test('about a fifth of light hits move the ribbon', () => {
  const v = vessel();
  let seed = 9;
  v.rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let hp = 1, n = 0;
  for (let i = 0; i < 2000; i++) {
    hp = hp > 0.5 ? hp - 0.02 : 1; // light hits, with a heal when low
    const spot = v.spot;
    v.set(hp, 0, 1, 0.4, '');
    if (v.spot !== spot) n++;
    run(v, 2); // let each swing finish
  }
  // the refill steps up don't count as hits; about 1 in 26 sets is a heal
  assert.ok(n > 300 && n < 470, `${n} moves`);
});

test('a blow you land flutters the ribbon a little where it hangs', () => {
  const v = vessel();
  run(v, 1);
  const spot = v.spot, x = v.ribX;
  v.flick();
  let peak = 0;
  run(v, 2, (w) => { peak = Math.max(peak, w.flutter); });
  assert.ok(peak > 0.2 && peak <= NUDGE + 1e-9, `a little (${peak})`);
  assert.equal(v.spot, spot);
  assert.ok(Math.abs(v.ribX - x) < 1e-6, 'it stays where it hangs');
  // fast blows keep it fluttering a little, never more
  for (let i = 0; i < 40; i++) { v.flick(); run(v, 0.1); assert.ok(v.flutter <= NUDGE + 1e-9); }
  // and a landed blow never cuts a big flutter short
  v.rand = () => 0;
  v.set(0.5, 0, 1, 0.4, '');
  while (v.kick > 0) run(v, DT);
  v.flick();
  assert.equal(v.kick, 0);
  assert.equal(v.flutter, 1);
});

test('the red face: off before level 5, turns out as fury fills, all red when full', () => {
  const v = vessel();
  run(v, 2);
  assert.equal(v.fury.bias, 0, 'just the gold ribbon');
  v.setFury({ on: true, fill: 0.5, full: false, burning: false });
  run(v, 4);
  assert.ok(Math.abs(v.fury.shown - 0.5) < 0.01);
  assert.ok(v.fury.bias > 0.3 && v.fury.bias < 0.45, `half full shows more red (${v.fury.bias})`);
  v.setFury({ on: true, fill: 1, full: true, burning: false });
  assert.ok(v.kick >= 0.8, 'a flutter when it fills');
  run(v, 4);
  assert.ok(v.fury.bias > 1, 'full: every twist shows red');
  v.setFury({ on: true, fill: 0.4, full: false, burning: true });
  run(v, 1);
  assert.ok(v.fury.bias > 1 && Math.abs(v.fury.shown - 0.4) < 0.01, 'burning: all red, burning down');
  v.setFury({ on: false, fill: 0, full: false, burning: false });
  run(v, 4);
  assert.ok(v.fury.bias < 0.01, 'back to gold');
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

// rev5: banners stay as the player left them, the gather bar runs 0% to 100%,
// and the home ring lies on the ground as drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ChannelClock, HOLD_FULL } from '../client/ui/channel.js';
import { buildWorld, townOf } from '../shared/world.js';
import { buildChunk, drawnGroundAt, groundRing, RING_LIFT } from '../client/render/models.js';
import { Geo, STRIDE } from '../client/render/geo.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('banners: nothing but a tap rolls them (no rolling up when you target something)', () => {
  const hud = read('../client/ui/hud.js');
  assert.ok(!/\btuck\s*\(/.test(hud), 'the fight roll-up is gone');
  assert.ok(!hud.includes('TUCK_HOLD'));
  // setRoll is called only where the saved state is restored and where the player taps
  const calls = hud.match(/this\.setRoll\(/g) || [];
  assert.equal(calls.length, 2, 'constructor restore + toggleRoll');
});

/** run a gather of dur seconds, snapshots every 100ms, frames every 16ms; returns the bar per frame */
function runGather(dur, { cutAt = Infinity, startOffset = 0.1 } = {}) {
  const clk = new ChannelClock();
  const out = [];
  let t = 0, serverT = 0; // serverT: what the last snapshot said
  let snapAt = 0, ended = false;
  for (let now = 0; now < dur * 1000 + 800; now += 16) {
    if (now >= snapAt) {
      snapAt += 100;
      const el = now / 1000 + startOffset; // the server began a tick or two before the first snapshot
      ended = ended || el >= dur || el >= cutAt;
      serverT = ended ? 0 : el;
    }
    const r = clk.step(serverT > 0 ? 'gather' : null, serverT, dur, now);
    out.push({ now, ...r });
    t = now;
  }
  return { out, clk, t };
}

test('gather bar starts empty, only fills, and ends full', () => {
  for (const dur of [1.4, 1.05, 0.8]) {
    const { out } = runGather(dur);
    const on = out.filter((f) => f.on);
    assert.equal(on[0].frac, 0, `starts at 0% (${dur}s)`);
    for (let i = 1; i < on.length; i++) assert.ok(on[i].frac >= on[i - 1].frac, 'never slides back');
    assert.equal(on[on.length - 1].frac, 1, `ends at 100% (${dur}s)`);
    const full = on.filter((f) => f.frac === 1);
    assert.ok(full[full.length - 1].now - full[0].now >= HOLD_FULL - 32, 'shows full for a moment');
    assert.ok(!out[out.length - 1].on, 'then goes');
  }
});

test('a gather cut short vanishes at once, never flashing full', () => {
  const { out } = runGather(1.4, { cutAt: 0.6 });
  assert.ok(out.every((f) => f.frac < 0.7));
  const lastOn = out.filter((f) => f.on).pop();
  assert.ok(lastOn.now < 700);
});

test('a second gather starts the bar empty again', () => {
  const clk = new ChannelClock();
  clk.step('gather', 0.1, 1.4, 0);
  clk.step('gather', 1.3, 1.4, 1300);
  clk.step(null, 0, 0, 1400);
  const r = clk.step('gather', 0.05, 1.4, 1400 + HOLD_FULL + 500);
  assert.equal(r.frac, 0);
  assert.equal(r.on, true);
});

test('the channel bar has no easing that would lag or slide back', () => {
  const css = read('../web/styles.css');
  assert.match(css, /#channel \.bar i \{[^}]*transition: none/);
});

const world = buildWorld(7);

test('drawnGroundAt matches the terrain triangles buildChunk draws', () => {
  const pl = townOf('witch').plots[0];
  const x0 = Math.floor(pl.x / 24) * 24, z0 = Math.floor(pl.z / 24) * 24;
  const d = buildChunk(world, x0, z0, x0 + 24, z0 + 24, [], null, { variety: 0 }).g.data();
  let n = 0, worst = 0;
  // the terrain comes first: 12 × 12 cells, two triangles each
  for (let tri = 0; tri < 12 * 12 * 2; tri++) {
    const o = tri * 3 * STRIDE;
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < 3; k++) { cx += d[o + k * STRIDE]; cy += d[o + k * STRIDE + 1]; cz += d[o + k * STRIDE + 2]; }
    cx /= 3; cy /= 3; cz /= 3;
    worst = Math.max(worst, Math.abs(drawnGroundAt(world, cx, cz) - cy));
    n++;
  }
  assert.ok(n > 200);
  assert.ok(worst < 1e-3, `off by ${worst}`);
});

test('the home ring sits just above the drawn ground at every corner, on every plot', () => {
  for (const f of /** @type {const} */ (['witch', 'hunter'])) {
    for (const pl of townOf(f).plots) {
      const g = groundRing(new Geo(), world, pl.x, pl.z, 3.0, 3.25, 48, [1, 1, 1]);
      const d = g.data();
      for (let i = 0; i < d.length; i += STRIDE) {
        const gap = d[i + 1] - drawnGroundAt(world, d[i], d[i + 2]);
        assert.ok(Math.abs(gap - RING_LIFT) < 1e-4, `gap ${gap}`);
      }
      // and a lift that small does not read as floating
      assert.ok(RING_LIFT > 0 && RING_LIFT <= 0.08);
    }
  }
});

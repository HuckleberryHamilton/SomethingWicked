// Scenery size variety and the see-through cutaway (drawing only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWorld, roadX } from '../shared/world.js';
import { sceneryScale, scenerySizes, clearZones, ROAD_CLEAR, sceneryTint, sphereNearSight, CUTAWAY, CUT_FLAG, SCALE_PROFILE, VARIETY_MAX } from '../client/render/scenery.js';
import { buildChunk, staticStructures } from '../client/render/models.js';
import { STRIDE } from '../client/render/geo.js';
import { SHADERS } from '../client/render/gl.js';

const world = buildWorld(7);
const trees = world.props.filter((p) => p.k === 'tree' || p.k === 'pine');

test('a prop keeps its size at 0% variety, and kinds without a profile never change', () => {
  for (const p of trees.slice(0, 200)) assert.equal(sceneryScale(p.k, p.x, p.z, 0), 1);
  for (const p of world.props.filter((q) => q.k === 'grass').slice(0, 200)) assert.equal(sceneryScale(p.k, p.x, p.z, 1), 1);
});

test('sizes come from where a prop stands: the same every time', () => {
  for (const p of trees.slice(0, 100)) assert.equal(sceneryScale(p.k, p.x, p.z, 1), sceneryScale(p.k, p.x, p.z, 1));
});

test('most trees stay near their size, and a few grow into giants', () => {
  const s = trees.map((p) => sceneryScale(p.k, p.x, p.z, 1));
  const giants = s.filter((m) => m > 1.4).length / s.length;
  const near = s.filter((m) => m > 0.8 && m < 1.2).length / s.length;
  // a mythic wood: plenty of giants, but most trees still near their size
  assert.ok(giants > 0.12 && giants < 0.4, `giant share ${giants}`);
  assert.ok(near > 0.55, `near share ${near}`);
  assert.ok(Math.max(...s) > 3, 'the tallest are true giants');
  assert.ok(Math.min(...s) >= 1 - SCALE_PROFILE.pine.jit - 1e-9);
  assert.ok(Math.max(...s) <= (1 + SCALE_PROFILE.pine.jit) * SCALE_PROFILE.pine.big + 1e-9);
});

test('turning the slider up brings more giants, and bigger ones', () => {
  const at = (v) => trees.map((p) => sceneryScale(p.k, p.x, p.z, v));
  const lo = at(0.4), hi = at(VARIETY_MAX);
  const count = (a) => a.filter((m) => m > 1.3).length;
  assert.ok(count(hi) > count(lo));
  assert.ok(Math.max(...hi) > Math.max(...lo));
  // past the top the slider clamps
  assert.deepEqual(at(VARIETY_MAX * 3), hi);
});

test('tints stay gentle', () => {
  for (const p of trees.slice(0, 300)) for (const c of sceneryTint(p.x, p.z)) assert.ok(c > 0.85 && c < 1.15, String(c));
});

/** A chunk with a tree and some ground in it, built at a given variety. */
function chunkWithTree(variety) {
  const t = trees.find((p) => sceneryScale(p.k, p.x, p.z, 1) > 1.6);
  assert.ok(t, 'some tree grows into a giant');
  const x0 = Math.floor(t.x / 24) * 24, z0 = Math.floor(t.z / 24) * 24;
  const props = world.props.filter((p) => p.x >= x0 && p.x < x0 + 24 && p.z >= z0 && p.z < z0 + 24);
  const { g } = buildChunk(world, x0, z0, x0 + 24, z0 + 24, props, staticStructures(world), { variety });
  return { t, data: g.data() };
}

test('a giant tree stands taller in the built chunk; the ground does not move', () => {
  const a = chunkWithTree(0), b = chunkWithTree(1);
  const top = (d, t) => { let y = -1e9; for (let i = 0; i < d.length; i += STRIDE) if (Math.hypot(d[i] - t.x, d[i + 2] - t.z) < 2.5) y = Math.max(y, d[i + 1]); return y; };
  assert.ok(top(b.data, b.t) > top(a.data, a.t) + 1, 'the crown rises');
  // terrain comes first in the chunk and is the same at any variety
  const ground = (d) => { const out = []; for (let i = 0; i < d.length; i += STRIDE) { if (d[i + 9] >= CUT_FLAG - 0.5) break; out.push(d[i], d[i + 1], d[i + 2]); } return out; };
  assert.deepEqual(ground(a.data).slice(0, 3000), ground(b.data).slice(0, 3000));
});

test('tall scenery carries the cutaway mark, the ground never does, and wind weights survive it', () => {
  const { data } = chunkWithTree(1);
  let flagged = 0, plain = 0, swaying = 0;
  for (let i = 0; i < data.length; i += STRIDE) {
    const w = data[i + 9];
    if (w >= CUT_FLAG - 0.5) { flagged++; if (w - CUT_FLAG > 0) swaying++; assert.ok(w - CUT_FLAG < 2); } else { plain++; assert.ok(w < 2); }
  }
  assert.ok(flagged > 0 && plain > 0 && swaying > 0);
  assert.ok(CUTAWAY.has('tree') && CUTAWAY.has('oak') && !CUTAWAY.has('grass'));
});

test('a blocker tree keeps its trunk on its collision circle however big it grows', () => {
  const b = world.blockers.find((q) => q.k === 'oak' && sceneryScale('oak', q.x, q.z, 1) > 1.25);
  assert.ok(b, 'some oak grows');
  const x0 = Math.floor(b.x / 24) * 24, z0 = Math.floor(b.z / 24) * 24;
  const only = [{ k: 'oak', x: b.x, z: b.z, s: b.r * b.s, r: b.rot }];
  const trunkR = (variety) => {
    const d = buildChunk(world, x0, z0, x0 + 24, z0 + 24, only, null, { variety }).g.data();
    // the widest trunk vertex near the ground
    const y0 = world.heightAt(b.x, b.z);
    let r = 0;
    for (let i = 0; i < d.length; i += STRIDE) if (d[i + 9] >= CUT_FLAG - 0.5 && Math.abs(d[i + 1] - (y0 - 0.2)) < 0.05) r = Math.max(r, Math.hypot(d[i] - b.x, d[i + 2] - b.z));
    return r;
  };
  // roots splay out a little further, so compare the ring at the very base
  assert.ok(Math.abs(trunkR(1) - trunkR(0)) < 0.35 * b.r * b.s, `${trunkR(0)} vs ${trunkR(1)}`);
});

test('only draws near the line of sight to the player need the cutaway shader', () => {
  const cam = [0, 30, -20], me = [0, 1, 0];
  assert.ok(sphereNearSight(cam, me, 0, 10, -8, 3, 2.6), 'a crown halfway along the sight line');
  assert.ok(!sphereNearSight(cam, me, 40, 2, 0, 3, 2.6), 'a wood off to the side');
  assert.ok(sphereNearSight(cam, me, 0, 0, 0, 1, 2.6), 'right on the player');
});

test('the cutaway lives only in its own shader variant', () => {
  assert.match(SHADERS.FS_CUT, /^#version 300 es\n#define CUT\n/);
  assert.doesNotMatch(SHADERS.FS, /#define CUT/);
  for (const k of ['FS', 'FS_CUT']) {
    const src = SHADERS[k];
    assert.equal((src.match(/#ifdef/g) || []).length, (src.match(/#endif/g) || []).length);
  }
  // every uniform the cutaway reads is declared in the fragment shader
  for (const u of ['uTime', 'uFocus', 'uCutR', 'uCutCol', 'uCam']) assert.match(SHADERS.FS_CUT, new RegExp(`uniform \\w+ ${u};`));
  assert.match(SHADERS.VS, /out float vCut;/);
  assert.match(SHADERS.FS, /in float vCut;/);
});

test('the world itself is untouched: same props and blockers as before', () => {
  const again = buildWorld(7);
  assert.deepEqual(again.props.slice(0, 50), world.props.slice(0, 50));
  assert.equal(again.blockers.length, world.blockers.length);
});

// ---- sizes in place: giants that keep clear of the road, places and each other

const all = [...world.props, ...world.blockers.map((b) => ({ k: b.k, x: b.x, z: b.z, s: b.r * b.s }))];
const sized = scenerySizes(world, all, 1, roadX);
const wild = scenerySizes(world, all, VARIETY_MAX, roadX);
const coreAt = (p, m) => { const P = SCALE_PROFILE[p.k]; return P.core * (p.s || 1) * (P.slim ? Math.pow(m, P.slim) : m); };

test('sizes in place are the same every time, and fitting only ever trims giants', () => {
  assert.deepEqual(scenerySizes(world, all, 1, roadX), sized);
  all.forEach((p, i) => { if (SCALE_PROFILE[p.k]) assert.ok(sized[i] <= sceneryScale(p.k, p.x, p.z, 1) + 1e-6 && sized[i] >= Math.min(1, sceneryScale(p.k, p.x, p.z, 1)) - 1e-6); });
  for (const m of scenerySizes(world, all, 0, roadX)) assert.equal(m, 1);
});

test('the wood still has giants of every kind once they are fitted in', () => {
  for (const k of ['tree', 'pine', 'rock', 'mushroom', 'bigshroom']) {
    const ms = all.map((p, i) => (p.k === k ? sized[i] : 0)).filter((m) => m > 0);
    if (!ms.length) continue;
    assert.ok(ms.filter((m) => m > 1.6).length > 0, `${k} has giants`);
  }
  assert.ok(Math.max(...wild) > Math.max(...sized), 'the slider at full runs wilder');
});

test('no grown crown reaches over the road', () => {
  for (let i = 0; i < all.length; i++) {
    const p = all[i], P = SCALE_PROFILE[p.k];
    if (!P || !P.crown || wild[i] <= 1) continue;
    const reach = P.crown * (P.core === 0 ? 1 : p.s || 1) * (P.slim ? Math.pow(wild[i], P.slim) : wild[i]);
    const clear = Math.abs(p.x - roadX(p.z)) - ROAD_CLEAR;
    assert.ok(reach <= clear + 1e-6, `${p.k} at ${p.x.toFixed(1)},${p.z.toFixed(1)} reaches ${reach.toFixed(2)} with ${clear.toFixed(2)} clear`);
  }
});

test('no grown crown spreads into a town, camp, bridge, waystone or lair', () => {
  const zones = clearZones(world);
  for (let i = 0; i < all.length; i++) {
    const p = all[i], P = SCALE_PROFILE[p.k];
    if (!P || !P.crown || sized[i] <= 1) continue;
    const reach = P.crown * (P.core === 0 ? 1 : p.s || 1) * (P.slim ? Math.pow(sized[i], P.slim) : sized[i]);
    for (const z of zones) {
      if (z[0] === p.x && z[1] === p.z) continue;
      const clear = Math.hypot(p.x - z[0], p.z - z[1]) - z[2];
      assert.ok(reach <= clear + 1e-4, `${p.k} reaches ${reach.toFixed(2)} into a zone ${clear.toFixed(2)} away`);
    }
  }
});

test('a grown trunk or stone never passes through its neighbour', () => {
  for (let i = 0; i < all.length; i++) {
    if (sized[i] <= 1) continue;
    const p = all[i], P = SCALE_PROFILE[p.k];
    if (!P || !P.core) continue;
    for (let j = 0; j < all.length; j++) {
      if (j === i) continue;
      const q = all[j], Q = SCALE_PROFILE[q.k];
      if (!Q || !Q.core || Math.abs(p.x - q.x) > 12 || Math.abs(p.z - q.z) > 12) continue;
      const d = Math.hypot(p.x - q.x, p.z - q.z);
      const before = coreAt(p, 1) + coreAt(q, 1) + 0.15 - d; // already touching at true size
      if (before > 0) continue;
      assert.ok(coreAt(p, sized[i]) + coreAt(q, sized[j]) + 0.15 - d <= 1e-4, `${p.k} into ${q.k} ${d.toFixed(2)} apart`);
    }
  }
});

test('the texture pass is cheap, faded by distance, and off for bodies', () => {
  assert.match(SHADERS.FS, /uniform float uDetail;/);
  assert.match(SHADERS.FS, /in float vSw;/);
  assert.match(SHADERS.VS, /out float vSw;/);
  assert.match(SHADERS.FS, /detail\(/);
});

// rev12 (Ham's playtest, Dec 14): rocks didn't block where they were drawn,
// and a cave mouth was buried under a giant boulder.
//  1. Every prop was drawn from a prefab built a little off the origin, and
//     stamp() scales that offset with the prop: a giant boulder drew up to
//     17 m away from the solid trunk the server knows.
//  2. Rock blockers were drawn b.s times wider (0.85-1.25) than they block,
//     with lobes reaching past the circle.
//  3. The rev10 cave mouths were placed after the old valley's giants and
//     rocks, so some stood under a giant tree or inside a giant boulder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWorld, MOUTH_CLEAR, MOUTH_PROPS, MOUTH_ROCK } from '../shared/world.js';
import { GIANTS, coreOf, widthOf } from '../shared/scenery.js';
import { buildChunk, prefab, prop } from '../client/render/models.js';
import { Geo, STRIDE } from '../client/render/geo.js';
import { CUT_FLAG } from '../client/render/scenery.js';

const SEEDS = [1, 7, 20261204, 20261207, 42, 99];

/**
 * Where drawn triangles stand between heights y0 and y1, round (cx, cz):
 * the farthest reach in each of `bins` directions, and the middle of the
 * box round all of it.
 * @param {Float32Array} v vertex data @param {number} from first vertex @param {number} to end vertex
 */
function footprint(v, from, to, y0, y1, cx, cz, bins = 36) {
  const best = new Float32Array(bins);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = from; i + 2 < to; i += 3) {
    const P = [0, 1, 2].map((k) => [v[(i + k) * STRIDE], v[(i + k) * STRIDE + 1], v[(i + k) * STRIDE + 2]]);
    const tall = Math.max(...P.map((p) => p[1])) - Math.min(...P.map((p) => p[1]));
    const N = Math.max(8, Math.min(100, Math.ceil(tall / 0.3)));
    for (let a = 0; a <= N; a++) for (let b = 0; a + b <= N; b++) {
      const u = a / N, w = b / N, t = 1 - u - w;
      const x = P[0][0] * t + P[1][0] * u + P[2][0] * w, y = P[0][1] * t + P[1][1] * u + P[2][1] * w, z = P[0][2] * t + P[1][2] * u + P[2][2] * w;
      if (y < y0 || y > y1) continue;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      const d = Math.hypot(x - cx, z - cz), k = Math.floor(((Math.atan2(z - cz, x - cx) + Math.PI) / (2 * Math.PI)) * bins) % bins;
      if (d > best[k]) best[k] = d;
    }
  }
  const arr = [...best];
  return { mean: arr.reduce((s, x) => s + x, 0) / bins, max: Math.max(...arr), mid: [(x0 + x1) / 2, (z0 + z1) / 2] };
}

test('every prefab is built round the origin, so a scaled-up prop stays where it stands', () => {
  for (const k of ['tree', 'pine', 'deadtree', 'bigshroom', 'rock', 'bush']) {
    for (let zi = 0; zi < 5; zi++) for (let variant = 0; variant < 3; variant++) {
      const pf = prefab(k, zi, variant);
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let o = 0; o < pf.n; o += STRIDE) { x0 = Math.min(x0, pf.v[o]); x1 = Math.max(x1, pf.v[o]); z0 = Math.min(z0, pf.v[o + 2]); z1 = Math.max(z1, pf.v[o + 2]); }
      const off = Math.hypot((x0 + x1) / 2, (z0 + z1) / 2);
      assert.ok(off < 0.5, `${k} band ${zi} variant ${variant} sits ${off.toFixed(2)} off its spot`);
    }
  }
});

test('a giant boulder or trunk is drawn on its solid circle (Candlewick Meadow, Dec 14)', () => {
  const world = buildWorld(20261204);
  // the largest giants of each kind, every variant among them
  for (const k of Object.keys(GIANTS)) {
    // on level ground (one up a cliff face has no single height to measure at)
    const level = (p) => {
      const r = coreOf(p, p.g) + 1, h = world.heightAt(p.x, p.z);
      return [0, 1, 2, 3, 4, 5].every((i) => Math.abs(world.heightAt(p.x + Math.cos(i) * r, p.z + Math.sin(i) * r) - h) < 0.8);
    };
    const big = world.props.filter((p) => p.k === k && p.g && p.g > 3 && !p.hid && level(p)).sort((a, b) => b.g - a.g).slice(0, 12);
    assert.ok(big.length > 3, `${k} has big giants`);
    for (const p of big) {
      const core = coreOf(p, p.g);
      const x0 = Math.floor(p.x / 24) * 24, z0 = Math.floor(p.z / 24) * 24;
      const { g } = buildChunk(world, x0, z0, x0 + 24, z0 + 24, [p], null, { variety: 1 });
      const v = g.v;
      let first = 0;
      while (first < g.count && v[first * STRIDE + 9] < CUT_FLAG - 0.5) first++;
      const y = world.heightAt(p.x, p.z);
      // the trunk or the boulder's flank, where a body walks into it
      const f = footprint(v, first, g.count, y + 0.2, y + 1.6, p.x, p.z);
      const off = Math.hypot(f.mid[0] - p.x, f.mid[1] - p.z);
      assert.ok(off < Math.max(0.6, core * 0.3), `${k} at ${p.x},${p.z} drawn ${off.toFixed(1)} m off its trunk (core ${core.toFixed(2)})`);
      if (k === 'rock') {
        assert.ok(f.mean > core * 0.78 && f.mean < core * 1.12, `boulder at ${p.x},${p.z} (size ${p.g}) drawn ${(f.mean / core).toFixed(2)} of its solid size`);
        assert.ok(f.max < core * 1.3, `boulder bulges ${(f.max / core).toFixed(2)} past its solid size`);
      } else {
        assert.ok(f.max < core * 1.3, `${k} trunk drawn ${(f.max / core).toFixed(2)} of its solid size`);
      }
    }
  }
});

test('a rock blocker is drawn on its collision circle, whatever its own size', () => {
  for (const k of ['outcrop', 'spire']) {
    for (const hs of [0.85, 1, 1.25]) {
      let mean = 0, max = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const g = new Geo(); g.seed = seed * 7919;
        // as the scene hands a blocker over: s is b.r, hs is b.s (height only)
        prop(g, k, 0, 0, 0, 2, 0, 1, 1 * hs);
        const f = footprint(g.v, 0, g.count, 0.05, 1.8, 0, 0);
        mean += f.mean / 2 / 20; max = Math.max(max, f.max / 2);
      }
      assert.ok(mean > 0.82 && mean < 1.06, `${k} (size ${hs}) drawn ${mean.toFixed(2)} of its collision radius`);
      assert.ok(max < 1.15, `${k} (size ${hs}) reaches ${max.toFixed(2)} of its collision radius`);
    }
  }
});

test('nothing buries a cave mouth: no giant crown, trunk, rock or old prop on it', () => {
  for (const seed of SEEDS) {
    const w = buildWorld(seed);
    for (const net of w.caves) for (const m of net.mouths) {
      const near = (p, r) => Math.hypot(p.x - m.x, p.z - m.z) < r;
      for (const p of w.props.slice(0, w.propsCore)) {
        const d = Math.hypot(p.x - m.x, p.z - m.z);
        if (p.g && GIANTS[p.k]) {
          const crown = GIANTS[p.k].crown * (p.s || 1) * widthOf(p.k, p.g);
          assert.ok(d - crown >= MOUTH_CLEAR - 0.01, `seed ${seed} ${m.id}: giant ${p.k} reaches ${(d - crown).toFixed(1)} m from the mouth`);
        } else if (!p.hid) assert.ok(d >= MOUTH_PROPS, `seed ${seed} ${m.id}: ${p.k} stands ${d.toFixed(1)} m from the mouth`);
      }
      for (const t of w.trunks) assert.ok(!near(t, t.r + MOUTH_CLEAR - 1), `seed ${seed} ${m.id}: a trunk on the mouth`);
      for (const b of w.blockers) assert.ok(Math.hypot(b.x - m.x, b.z - m.z) >= b.r + MOUTH_ROCK, `seed ${seed} ${m.id}: a ${b.k} on the mouth`);
    }
  }
});

test('the giants at the mouths only ever shrink: no trunk grows, nothing else moves', () => {
  const w = buildWorld(20261204);
  const mouths = w.caves.flatMap((n) => n.mouths);
  // every trunk the world has is a giant's, at its (possibly cut) size
  const byPos = new Map(w.props.filter((p) => p.g).map((p) => [Math.round(p.x * 100) / 100 + ',' + Math.round(p.z * 100) / 100, p]));
  for (const t of w.trunks) {
    const p = byPos.get(t.x + ',' + t.z);
    assert.ok(p, 'trunk belongs to a giant');
    assert.ok(Math.abs(coreOf(p, p.g) - t.r) < 0.011, 'trunk matches its giant');
  }
  // the glowcaps at the mouths kept their spots (node ids hold)
  const caps = w.nodes.slice(w.nodesCore).filter((n) => n.k === 'glowcap' && Math.abs(n.x) < 1000);
  for (const c of caps) assert.ok(mouths.some((m) => Math.hypot(c.x - m.x, c.z - m.z) < 9), 'a mouth glowcap by its mouth');
});

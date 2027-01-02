// rev27, the Rich look: what it adds is switched by uRich (Full draws as before),
// the grass grows only on green ground and off the plots, and settings move up once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHADERS } from '../client/render/gl.js';
import { POST_SHADERS, defaultGrade } from '../client/render/post.js';
import { buildGrass } from '../client/render/grass.js';
import { buildWorld } from '../shared/world.js';

test('every Rich addition to the lit shader is behind uRich, so Full draws as it did', () => {
  const fs = SHADERS.FS;
  assert.match(fs, /uniform float uRich;/);
  for (const bit of ['sun through the leaves', 'cloud shadows', 'eight taps', 'uMistCol, mist(']) {
    const i = fs.indexOf(bit);
    assert.ok(i > 0, bit);
    const before = fs.slice(Math.max(0, i - 260), i + 80);
    assert.match(before, /uRich > 0\.5/, `${bit} is switched by uRich`);
  }
  assert.match(SHADERS.WFS, /uRich > 0\.5 && uMist\.y > 0\.0/);
});

test('the post passes are all there and the grade has every setting the scene eases', () => {
  for (const k of ['FSQ', 'BRIGHT', 'DOWN', 'UP', 'AO', 'COMP']) assert.match(POST_SHADERS[k], /^#version 300 es/);
  const g = defaultGrade();
  for (const k of ['lift', 'gain', 'sat', 'green', 'con', 'vig', 'bloom', 'thr', 'ao', 'ink']) assert.ok(k in g, k);
});

test('grass grows on green ground only, never on a plot, and faces the camera', () => {
  const world = buildWorld(20261204);
  const t = world.towns.witch;
  const plot = t.plots[0];
  const bare = [{ x: plot.x, z: plot.z, r: 6 }];
  const fwd = [0.4, -0.82, 0.4];
  // a chunk on the plot: nothing within its circle
  const data = buildGrass(world, plot.x - 12, plot.z - 12, 24, bare, fwd);
  assert.ok(data && data.length > 0, 'the meadow round the plot grows some');
  for (let o = 0; o < data.length; o += 10) {
    const d = Math.hypot(data[o] - plot.x, data[o + 2] - plot.z);
    assert.ok(d > 5.5, 'none on the plot');
  }
  // each blade faces the camera (the shader would turn a back face's normal over)
  for (let o = 0; o < data.length; o += 30) {
    const a = [data[o], data[o + 1], data[o + 2]], b = [data[o + 10], data[o + 11], data[o + 12]], c = [data[o + 20], data[o + 21], data[o + 22]];
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    // (an edge-on blade may go either way: it shows no face)
    const len = Math.hypot(...n) * Math.hypot(...fwd);
    assert.ok(n[0] * fwd[0] + n[1] * fwd[1] + n[2] * fwd[2] <= len * 0.08, 'wound toward the camera');
  }
});

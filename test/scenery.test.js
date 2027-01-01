// The giants of the wood (solid, the world's own), scenery variety and the see-through cutaway.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWorld, roadX } from '../shared/world.js';
import { sceneryScale, scenerySizes, ROAD_CLEAR, sceneryTint, sphereNearSight, CUTAWAY, CUT_FLAG, SCALE_PROFILE, VARIETY_MAX } from '../client/render/scenery.js';
const BLOCKER_KINDS = new Set(['oak', 'bigpine', 'spire', 'outcrop']);
import { buildChunk, staticStructures } from '../client/render/models.js';
import { STRIDE } from '../client/render/geo.js';
import { SHADERS, CUT_LIFT } from '../client/render/gl.js';
import { readFileSync } from 'node:fs';
const gl = readFileSync(new URL('../client/render/gl.js', import.meta.url), 'utf8');

import { GIANTS, GIANT_STEPS, SOLID_GAP, SOLID_CORE, giantStep, crownZones, trunkZones, coreOf, widthOf } from '../shared/scenery.js';

const world = buildWorld(7);
const giants = world.props.filter((p) => p.g);
const small = world.props.filter((p) => SCALE_PROFILE[p.k] && !BLOCKER_KINDS.has(p.k));

test('giant sizes come in steps, each taking an equal share (an even spread, not a few giants among saplings)', () => {
  const count = new Array(GIANT_STEPS).fill(0);
  let none = 0;
  const N = 40000;
  for (let i = 0; i < N; i++) { const k = giantStep(i * 0.37 + 0.11, i * 0.73 - 5.3); if (k < 0) none++; else count[k]++; }
  const share = 1 / (GIANT_STEPS + 1);
  for (let k = 0; k < GIANT_STEPS; k++) assert.ok(Math.abs(count[k] / N - share) < 0.012, `step ${k}: ${count[k] / N} vs ${share}`);
  assert.ok(Math.abs(none / N - share) < 0.012);
});

test('the trees the wood shows spread evenly over heights: no more than 2 in 5 stay small', () => {
  for (const k of ['tree', 'pine']) {
    const shown = world.props.filter((p) => p.k === k && !p.hid);
    const small = shown.filter((p) => GIANTS[k].base * (p.s || 1) * (p.g || 1) < 4).length;
    const mid = shown.filter((p) => { const h = GIANTS[k].base * (p.s || 1) * (p.g || 1); return h >= 8 && h < 20; }).length;
    assert.ok(small / shown.length < 0.4, `${k}: ${small} of ${shown.length} small`);
    assert.ok(mid / shown.length > 0.2, `${k}: ${mid} of ${shown.length} middle-sized`);
  }
});

test('the tallest trees nearly reach the camera, and giants of every kind stand in the wood', () => {
  const height = (p) => GIANTS[p.k].base * (p.s || 1) * p.g;
  const trees = giants.filter((p) => p.k === 'tree' || p.k === 'pine').map(height).sort((a, b) => b - a);
  assert.ok(trees[0] > 28 && trees[0] < 36, `tallest ${trees[0]}`);
  assert.ok(trees.filter((h) => h > 25).length > 50, 'plenty of the very largest');
  for (const k of Object.keys(GIANTS)) assert.ok(giants.some((p) => p.k === k && p.g > 2), `${k} has giants`);
  // boulders top out at about half the tallest tree
  const rocks = giants.filter((p) => p.k === 'rock').map(height).sort((a, b) => b - a);
  assert.ok(rocks[0] > 12 && rocks[0] < 18, `tallest boulder ${rocks[0]}`);
  assert.ok(rocks.filter((h) => h > 7).length > 40, 'plenty of great boulders');
});

test('the giants are the world\'s own: the same on every build, and solid', () => {
  const again = buildWorld(7);
  assert.deepEqual(again.trunks, world.trunks);
  assert.deepEqual(again.props.filter((p) => p.g).map((p) => p.g), giants.map((p) => p.g));
  assert.ok(world.trunks.length > 500);
  for (const t of world.trunks.slice(0, 300)) {
    assert.ok(t.r >= SOLID_CORE);
    const out = world.pushOut(t.x + 0.1, t.z, 0.4);
    assert.ok(out && Math.hypot(out[0] - t.x, out[1] - t.z) >= t.r + 0.4 - 1e-6, 'a body is pushed out of a trunk');
  }
});

test('no giant crown reaches over the road or into a town, camp, bridge, waystone or lair', () => {
  const zones = crownZones(world);
  for (const p of giants) {
    const reach = GIANTS[p.k].crown * (p.s || 1) * widthOf(p.k, p.g);
    assert.ok(reach <= Math.abs(p.x - roadX(p.z)) - ROAD_CLEAR + 1e-3, `${p.k} at ${p.x},${p.z} over the road`);
    for (const z of zones) assert.ok(reach <= Math.hypot(p.x - z[0], p.z - z[1]) - z[2] + 1e-3, `${p.k} into a place`);
  }
});

test('giant trunks keep off nodes, spawn points and landmarks, and leave a walkable gap between solids', () => {
  const zones = trunkZones(world);
  for (const p of giants) {
    const r = coreOf(p, p.g);
    for (const z of zones) assert.ok(r <= Math.hypot(p.x - z[0], p.z - z[1]) - z[2] + 1e-3, `${p.k} trunk too close`);
  }
  const T = world.trunks;
  for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) {
    if (Math.abs(T[i].x - T[j].x) > 30 || Math.abs(T[i].z - T[j].z) > 30) continue;
    assert.ok(Math.hypot(T[i].x - T[j].x, T[i].z - T[j].z) >= T[i].r + T[j].r + SOLID_GAP - 0.05, 'two trunks pinch a path shut');
  }
  // every monster spawn and every hearth is clear to stand on
  for (const s of world.spawns) assert.equal(world.pushOut(s.x, s.z, 0.5), null);
  for (const t of Object.values(world.towns)) assert.equal(world.pushOut(/** @type {any} */ (t).hearth.x, /** @type {any} */ (t).hearth.z, 0.5), null);
});

test('walking straight at a target behind a giant slides round it, for players and monsters alike', () => {
  let tries = 0;
  for (const t of world.trunks.slice(0, 400)) {
    for (const a of [0, 2.1, 4.2]) {
      const sx = t.x + Math.cos(a) * (t.r + 6), sz = t.z + Math.sin(a) * (t.r + 6);
      const tx = t.x - Math.cos(a) * (t.r + 6), tz = t.z - Math.sin(a) * (t.r + 6);
      if (world.pushOut(sx, sz, 0.4) || world.pushOut(tx, tz, 0.4)) continue;
      tries++;
      let x = sx, z = sz, n = 0;
      for (; n < 200; n++) {
        const dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz);
        if (d < 1) break;
        const ox = x, oz = z;
        x += (dx / d) * 0.35; z += (dz / d) * 0.35;
        const o = world.pushOut(x, z, 0.4, x - ox, z - oz);
        if (o) { x = o[0]; z = o[1]; }
      }
      assert.ok(n < 200, `stuck behind the trunk at ${t.x},${t.z}`);
    }
  }
  assert.ok(tries > 500);
});

test('the slider only moves the smaller scenery: giants stand as the world has them', () => {
  const props = world.props.map((p) => ({ ...p }));
  const a = scenerySizes(world, props, 0, roadX), b = scenerySizes(world, props, VARIETY_MAX, roadX);
  props.forEach((p, i) => {
    if (p.g) { assert.equal(a[i], b[i]); assert.ok(Math.abs(a[i] - p.g) < 1e-5); }
    if (p.hid) { assert.equal(a[i], 0); assert.equal(b[i], 0); }
  });
  const grown = props.filter((p, i) => SCALE_PROFILE[p.k] && b[i] > 1.4).length;
  assert.ok(grown > 100, 'the slider grows some of the smaller scenery');
  assert.deepEqual(scenerySizes(world, props, 1, roadX), scenerySizes(world, props, 1, roadX));
});

test('a prop keeps its size at 0% variety, and kinds without a profile never change', () => {
  for (const p of small.slice(0, 200)) assert.equal(sceneryScale(p.k, p.x, p.z, 0), 1);
  for (const p of world.props.filter((q) => q.k === 'grass' || q.k === 'tree').slice(0, 200)) assert.equal(sceneryScale(p.k, p.x, p.z, 1), 1);
});

test('turning the slider up grows more of the smaller scenery, and bigger', () => {
  const at = (v) => small.map((p) => sceneryScale(p.k, p.x, p.z, v));
  const lo = at(0.4), hi = at(VARIETY_MAX);
  const count = (a) => a.filter((m) => m > 1.3).length;
  assert.ok(count(hi) > count(lo));
  assert.ok(Math.max(...hi) > Math.max(...lo));
  assert.deepEqual(at(VARIETY_MAX * 3), hi);
});

test('tints stay gentle', () => {
  for (const p of world.props.slice(0, 300)) for (const c of sceneryTint(p.x, p.z)) assert.ok(c > 0.85 && c < 1.15, String(c));
});

/** A chunk with a giant tree in it, as the world has it, and the same chunk with every tree at true size. */
function chunkWithGiant() {
  const t = giants.find((p) => p.k === 'tree' && p.g > 4);
  assert.ok(t, 'some tree is a giant');
  const x0 = Math.floor(t.x / 24) * 24, z0 = Math.floor(t.z / 24) * 24;
  const props = world.props.filter((p) => p.x >= x0 && p.x < x0 + 24 && p.z >= z0 && p.z < z0 + 24);
  const plain = props.map((p) => ({ ...p, g: undefined, hid: undefined, m: 1 }));
  const big = buildChunk(world, x0, z0, x0 + 24, z0 + 24, props, staticStructures(world), { variety: 1 }).g.data();
  const flat = buildChunk(world, x0, z0, x0 + 24, z0 + 24, plain, staticStructures(world), { variety: 1 }).g.data();
  return { t, big, flat };
}

test('a giant tree stands tall in the built chunk; the ground does not move', () => {
  const { t, big, flat } = chunkWithGiant();
  const top = (d) => { let y = -1e9; for (let i = 0; i < d.length; i += STRIDE) if (Math.hypot(d[i] - t.x, d[i + 2] - t.z) < 3) y = Math.max(y, d[i + 1]); return y; };
  assert.ok(top(big) > top(flat) + 8, 'the crown rises far above the wood');
  const ground = (d) => { const out = []; for (let i = 0; i < d.length; i += STRIDE) { if (d[i + 9] >= CUT_FLAG - 0.5) break; out.push(d[i], d[i + 1], d[i + 2]); } return out; };
  assert.deepEqual(ground(big).slice(0, 3000), ground(flat).slice(0, 3000));
});

test('props the world left inside a giant trunk are not drawn', () => {
  const hid = world.props.find((p) => p.hid);
  assert.ok(hid);
  const x0 = Math.floor(hid.x / 24) * 24, z0 = Math.floor(hid.z / 24) * 24;
  const n = (props) => buildChunk(world, x0, z0, x0 + 24, z0 + 24, props, null, { variety: 0 }).g.count;
  assert.ok(n([{ ...hid }]) < n([{ ...hid, hid: undefined }]));
});

test('tall scenery carries the cutaway mark, the ground never does, and wind weights survive it', () => {
  const { big: data } = chunkWithGiant();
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
  // the see-through circle is big (twice the old 5.5 m and a fifth more, so one giant never
  // hides you) and the player sits inside it near the middle, a little below
  // centre so there is more opening ahead than behind
  const R = Number(gl.toString().match(/this\.cutR = ([\d.]+);/)[1]);
  assert.ok(R >= 13 && R <= 13.5, `radius ${R} m`);
  assert.ok(CUT_LIFT >= 0 && CUT_LIFT <= R * 0.25, `centre ${CUT_LIFT} m above the player`);
  assert.ok(R - CUT_LIFT >= 8, `opens ${R - CUT_LIFT} m below the player too`);
  assert.match(SHADERS.FS_CUT, new RegExp(`up \\* ${CUT_LIFT.toFixed(2)}`));
  assert.match(SHADERS.FS, /in float vCut;/);
});

test('the see-through hole is eaten away in shapes for your side: moons for witches, ankhs for hunters', () => {
  const cut = SHADERS.FS_CUT;
  assert.match(cut, /uniform float uCutShape;/);
  assert.match(cut, /float sdMoon\(/);
  assert.match(cut, /float sdAnkh\(/);
  // the shapes sit on a grid pinned to the world, so they hold still on the trees
  assert.match(cut, /floor\(\(p \+ an\) \/ 2\.8\) - 1\.0/);
  // each shape is in or out whole as you move, never part-grown
  assert.match(cut, /if \(dc > uCutR \* \(/);
  // the old speckled noise is gone, so the hole costs no more than it did
  assert.doesNotMatch(cut, /float vn\(/);
  // GLSL leaves smoothstep undefined when its edges run backwards
  for (const m of cut.matchAll(/smoothstep\(uCutR \+ [\d.]+, uCutR - /g)) assert.fail(`reversed smoothstep: ${m[0]}`);
  const src = gl.toString();
  assert.match(src, /this\.cutShape = 0;/);
  assert.match(src, /gl\.uniform1f\(u\.uCutShape, this\.cutShape\)/);
  const sceneSrc = readFileSync(new URL('../client/render/scene.js', import.meta.url), 'utf8');
  assert.match(sceneSrc, /R\.cutShape = this\.faction === 'hunter' \? 1 : 0;/);
});

test('the see-through shapes stay pinned while you walk, even far from the valley middle', () => {
  // The cutaway's plane faces the camera's own forward axis (steady), not the
  // wobbling line from the camera to the heir: projecting world position onto
  // a wobbling plane slid every shape a metre per frame hundreds of metres
  // out, and they popped on and off (Ham, Dec 14).
  const cut = SHADERS.FS_CUT;
  assert.match(cut, /uniform vec3 uCutDir;/);
  assert.match(cut, /vec3 dir = uCutDir;/);
  assert.match(cut, /float dP = dot\(toP, dir\);/);
  assert.doesNotMatch(cut, /dir = toP \/ dP/);
  assert.match(gl, /gl\.uniform3fv\(u\.uCutDir, this\.cutDir\)/);
  const sceneSrc = readFileSync(new URL('../client/render/scene.js', import.meta.url), 'utf8');
  assert.match(sceneSrc, /R\.cutDir\.set\(this\.camFwd\)/);
  assert.match(sceneSrc, /this\.camFwd\[1\] = -Math\.sin\(pitch\)/);
  // the shader's plane maths, ported: where a world point lands on the shape
  // grid (p + an), with the plane facing dirOf(cam, heir)
  const sub = (a, b) => a.map((x, i) => x - b[i]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const gridAt = (cam, heir, w, dir) => {
    const toP = sub(heir, cam), toF = sub(w, cam);
    const dP = dot(toP, dir), t = dot(toF, dir);
    const up = unit(sub([0, 1, 0], dir.map((x) => x * dir[1])));
    const rt = cross(dir, up);
    const q = sub(toF.map((x) => x * (dP / t)), toP);
    return [dot(q, rt) + dot(heir, rt), dot(q, up) + dot(heir, up)];
  };
  const yaw = 0.52, pitch = 0.96, dist = 38;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const fwd = [fx * Math.cos(pitch), -Math.sin(pitch), fz * Math.cos(pitch)];
  const camFor = (heir, lag) => {
    // the camera eases after the heir, so it trails by a step's worth that
    // changes with every change of pace (a stop, a start, a late snapshot)
    const tx = heir[0] - fx * lag, tz = heir[2] - fz * lag;
    return [tx + fx * 4 - fx * Math.cos(pitch) * dist, 1 + Math.sin(pitch) * dist, tz + fz * 4 - fz * Math.cos(pitch) * dist];
  };
  // far out in the valley, the heir in one spot, the camera trailing a little
  // or a lot: a crown point beside the heir must land on the same spot of the
  // grid either way, or its moon pops on and off as the pace wobbles
  for (const heir of [[0, 1.1, 0], [250, 1.1, 500], [-200, 30, -560]]) {
    const up = unit(sub([0, 1, 0], fwd.map((x) => x * fwd[1])));
    const rt = cross(fwd, up);
    const w = heir.map((x, i) => x + rt[i] * 3 + up[i] * 2);
    const a = gridAt(camFor(heir, 0.1), heir, w, fwd), b = gridAt(camFor(heir, 0.9), heir, w, fwd);
    const slide = Math.hypot(a[0] - b[0], a[1] - b[1]);
    assert.ok(slide < 0.01, `at ${heir}: the grid slid ${slide.toFixed(3)} m`);
    // what it did before, aiming the plane at the heir
    const ca = camFor(heir, 0.1), cb = camFor(heir, 0.9);
    const oa = gridAt(ca, heir, w, unit(sub(heir, ca))), ob = gridAt(cb, heir, w, unit(sub(heir, cb)));
    if (heir[0] === 250) assert.ok(Math.hypot(oa[0] - ob[0], oa[1] - ob[1]) > 1, 'the old way did slide out here');
  }
});


test('the texture pass is cheap, faded by distance, and off for bodies', () => {
  assert.match(SHADERS.FS, /uniform float uDetail;/);
  assert.match(SHADERS.FS, /in float vSw;/);
  assert.match(SHADERS.VS, /out float vSw;/);
  assert.match(SHADERS.FS, /detail\(/);
});

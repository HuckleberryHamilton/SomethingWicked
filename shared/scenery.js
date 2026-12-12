// @ts-check
// The giants of the wood. A share of the valley's trees, toadstools and
// boulders grow huge, and these are part of the world: client and server
// both work them out from the seed, the same way, and their trunks are as
// solid as any rock, for players and monsters alike.
//
// Sizes come in steps: 100%, 90%, 80% ... 20% of the very largest height,
// plus a share that keeps its everyday size, each step taking an equal share
// (Ham asked for an even spread of sizes, not lots of small trees and a few
// huge ones; the older 1-in-10 ladder left about 3 in 4 trees small). Each giant is then fitted
// to where it stands: it keeps its crown off the road and out of towns,
// camps, bridges, waystones, shrines and lairs, keeps its trunk off nodes,
// spawn points and landmarks, and leaves a gap a body can walk through
// between its trunk and any other solid thing.
import { hash2 } from './rng.js';

/**
 * Each kind that can grow into a solid giant.
 * top: the height (m) of the very largest. base: its height at size 1.
 * core: trunk radius at size 1. crown: how far it spreads at size 1.
 * slim: tall things grow up faster than out (exponent for the width).
 * @type {Record<string, {top:number, base:number, core:number, crown:number, slim:number}>}
 */
export const GIANTS = {
  tree: { top: 30, base: 2.85, core: 0.22, crown: 1.3, slim: 0.8 },
  pine: { top: 32, base: 2.95, core: 0.17, crown: 1.0, slim: 0.72 },
  deadtree: { top: 20, base: 2.2, core: 0.2, crown: 0.9, slim: 0.8 },
  bigshroom: { top: 14, base: 2.22, core: 0.25, crown: 1.1, slim: 0.9 },
  // boulders top out at about half the tallest tree, and grow up faster than out
  rock: { top: 15, base: 0.48, core: 0.55, crown: 0.65, slim: 0.75 },
};

/** Kinds whose crowded saplings are thinned out under a giant's crown. */
const TREE_KINDS = new Set(['tree', 'pine', 'deadtree']);

/** Steps below the top: 100%, 90%, ... 20% of the largest height. */
export const GIANT_STEPS = 9;
/** Below this the prop just keeps its world size. */
export const GIANT_MIN = 1.4;
/** A trunk this thick or thicker is solid: you walk around it. */
export const SOLID_CORE = 0.5;
/** The gap left between two solid things, wide enough for a body. */
export const SOLID_GAP = 2.6;
/** Half the road's width plus a verge: giants keep their crowns off it. */
export const ROAD_CLEAR = 3.2;

/**
 * Which step a prop at (x, z) falls on: 0 is the very largest, -1 is none
 * (it keeps its everyday size). The steps and "none" take equal shares.
 * @param {number} x @param {number} z
 */
export function giantStep(x, z) {
  const ix = Math.round(x * 100), iz = Math.round(z * 100);
  const k = Math.floor(hash2(ix, iz, 101) * (GIANT_STEPS + 1));
  return k < GIANT_STEPS ? k : -1;
}

/**
 * The size a prop would like before it is fitted to where it stands.
 * @param {{k:string,x:number,z:number,s:number}} p
 */
export function giantWant(p) {
  const G = GIANTS[p.k];
  if (!G) return 1;
  const k = giantStep(p.x, p.z);
  if (k < 0) return 1;
  // a small wobble inside each step, so a stand of giants is not all one height
  const wob = 1 + (hash2(Math.round(p.z * 100), Math.round(p.x * 100), 103) - 0.5) * 0.06;
  const m = (G.top * (1 - 0.1 * k) * wob) / (G.base * (p.s || 1));
  return m >= GIANT_MIN ? m : 1;
}

/** Width multiplier for a size (slim things grow up faster than out). */
export const widthOf = (k, m) => Math.pow(m, GIANTS[k]?.slim ?? 1);
/** Trunk radius of a prop at size m. */
export const coreOf = (p, m) => (GIANTS[p.k]?.core ?? 0) * (p.s || 1) * widthOf(p.k, m);

/**
 * Places a crown must keep clear of: [x, z, radius] circles for towns,
 * camps, lairs, waystones, bridges, shrines, bastions, delve mouths and the
 * warren. The road is checked apart (it runs the whole valley).
 * @param {any} world
 */
export function crownZones(world) {
  /** @type {number[][]} */
  const out = [];
  for (const t of Object.values(world.towns || {})) out.push([t.x, t.z, 34]);
  for (const s of world.shrines || []) out.push([s.x, s.z, 8]);
  for (const b of world.bastions || []) out.push([b.x, b.z, 8]);
  for (const c of world.camps || []) out.push([c.x, c.z, (c.r || 8) + 3]);
  for (const w of world.ways || []) out.push([w.x, w.z, 3.5]);
  for (const b of world.bridges || []) out.push([b.x, b.z, (b.len || 8) / 2 + 2]);
  for (const l of world.lairs || []) out.push([l.x, l.z, (l.r || 6) + 3]);
  for (const d of world.delveSites || []) out.push([d.x, d.z, 6]);
  if (world.warren) out.push([world.warren.x, world.warren.z, (world.warren.r || 6) + 1]);
  return out;
}

/**
 * Places a trunk must keep clear of, with the gap to leave: [x, z, radius].
 * Rock blockers count as solid (a body's gap is left); resource nodes,
 * monster spawn points and landmarks need room to stand at.
 * @param {any} world
 */
export function trunkZones(world) {
  /** @type {number[][]} */
  const out = [];
  for (const b of world.blockers || []) out.push([b.x, b.z, b.r + SOLID_GAP]);
  for (const n of world.nodes || []) out.push([n.x, n.z, 2.2]);
  for (const s of world.spawns || []) out.push([s.x, s.z, 4]);
  for (const l of world.landmarks || []) out.push([l.x, l.z, 3]);
  return out;
}

// How far a lookup grid pads each circle: past the widest crown and the
// thickest trunk (plus the walking gap) any giant can have.
const PAD_CROWN = 20, PAD_TRUNK = 12;

/** A grid of circles for quick nearby lookups. */
class CircleGrid {
  /** @param {number} cell */
  constructor(cell) { this.cell = cell; /** @type {Map<number, number[][]>} */ this.m = new Map(); }
  /** @param {number[]} c [x, z, r, ...] @param {number} pad */
  add(c, pad = 0) {
    const C = this.cell, R = c[2] + pad;
    for (let i = Math.floor((c[0] - R) / C); i <= Math.floor((c[0] + R) / C); i++)
      for (let j = Math.floor((c[1] - R) / C); j <= Math.floor((c[1] + R) / C); j++) {
        const k = i * 100003 + j;
        let a = this.m.get(k); if (!a) this.m.set(k, (a = [])); a.push(c);
      }
  }
  /** @param {number} x @param {number} z */
  at(x, z) { return this.m.get(Math.floor(x / this.cell) * 100003 + Math.floor(z / this.cell)) || []; }
}

/**
 * Fit the giants into the world. Returns, per prop, the size it stands at
 * (1 for all but giants), the solid trunks [{x, z, r}], and which ordinary
 * props stand where a giant's trunk now is (those are left out).
 * Deterministic: same world, same giants. Fitted in a hashed order, so sizes
 * stay evenly spread instead of the tallest crowding everything else small.
 * @param {any} world
 * @param {{k:string,x:number,z:number,s:number}[]} props
 * @param {(z:number)=>number} [roadX]
 */
export function giantSizes(world, props, roadX) {
  const n = props.length;
  const m = new Float32Array(n).fill(1);
  const hidden = new Uint8Array(n);
  /** @type {{x:number,z:number,r:number}[]} */
  const trunks = [];
  const crowns = new CircleGrid(32);
  for (const c of crownZones(world)) crowns.add(c, PAD_CROWN);
  const keep = new CircleGrid(16);
  for (const c of trunkZones(world)) keep.add(c, PAD_TRUNK);
  // trunks already placed, as [x, z, r, solid]
  const placed = new CircleGrid(8);

  const order = [];
  for (let i = 0; i < n; i++) {
    const w = giantWant(props[i]);
    if (w > 1) order.push([hash2(Math.round(props[i].x * 100), Math.round(props[i].z * 100), 107), i, w]);
  }
  // a hashed order, not biggest first: biggest first let each giant crowd its
  // neighbours back to everyday size (lots of small trees, a few huge ones);
  // this way a crowded tree is fitted to whatever room is left and lands at a
  // middle height. Ties by position, so the order never depends on the sort.
  order.sort((a, b) => a[0] - b[0] || props[a[1]].x - props[b[1]].x || props[a[1]].z - props[b[1]].z);

  for (const [, i, want] of order) {
    const p = props[i], G = GIANTS[p.k];
    const s = p.s || 1;
    let w = widthOf(p.k, want); // width multiplier we would like
    // crown off the road and out of the places people gather
    let room = roadX ? Math.abs(p.x - roadX(p.z)) - ROAD_CLEAR : Infinity;
    for (const c of crowns.at(p.x, p.z)) room = Math.min(room, Math.hypot(p.x - c[0], p.z - c[1]) - c[2]);
    w = Math.min(w, room / (G.crown * s));
    // trunk off nodes, spawn points, landmarks and rock blockers
    for (const c of keep.at(p.x, p.z)) w = Math.min(w, (Math.hypot(p.x - c[0], p.z - c[1]) - c[2]) / (G.core * s));
    // and off the giants already standing, with a walkable gap between solids
    for (let pass = 0; pass < 2; pass++) {
      for (const c of placed.at(p.x, p.z)) {
        const d = Math.hypot(p.x - c[0], p.z - c[1]);
        const mine = G.core * s * w;
        const gap = mine >= SOLID_CORE && c[3] ? SOLID_GAP : 0.15;
        if (mine + c[2] + gap > d) w = Math.min(w, (d - c[2] - gap) / (G.core * s));
      }
    }
    let size = w > 0 ? Math.pow(w, 1 / G.slim) : 0;
    if (size < GIANT_MIN) size = 1;
    m[i] = size;
    if (size <= 1) continue;
    const r = coreOf(p, size);
    const solid = r >= SOLID_CORE;
    const c = [p.x, p.z, r, solid ? 1 : 0];
    placed.add(c, PAD_TRUNK);
    if (solid) trunks.push({ x: Math.round(p.x * 100) / 100, z: Math.round(p.z * 100) / 100, r: Math.round(r * 100) / 100 });
  }

  // ordinary props that would stand inside (or poke out of) a giant's trunk
  const solidGrid = new CircleGrid(8);
  for (let i = 0; i < n; i++) if (m[i] > 1) solidGrid.add([props[i].x, props[i].z, coreOf(props[i], m[i]), i], 3);
  // and the crowns of the giant trees, for thinning the stand beneath them
  const canopy = new CircleGrid(16);
  for (let i = 0; i < n; i++) if (m[i] > 1 && TREE_KINDS.has(props[i].k)) canopy.add([props[i].x, props[i].z, GIANTS[props[i].k].crown * (props[i].s || 1) * widthOf(props[i].k, m[i]) * 1.1, i], 0);
  for (let i = 0; i < n; i++) {
    if (m[i] > 1) continue;
    const p = props[i];
    const own = (GIANTS[p.k] ? GIANTS[p.k].crown * 0.7 : 0.3) * (p.s || 1);
    for (const c of solidGrid.at(p.x, p.z)) {
      if (c[3] === i) continue;
      if (Math.hypot(p.x - c[0], p.z - c[1]) < c[2] + own) { hidden[i] = 1; break; }
    }
    // a tree left at everyday size within reach of a giant's crown is left
    // out (Ham: sparse the forests as needed). Otherwise the wood is mostly
    // saplings with a few giants, not an even spread of heights.
    if (!hidden[i] && TREE_KINDS.has(p.k)) {
      for (const c of canopy.at(p.x, p.z)) if (Math.hypot(p.x - c[0], p.z - c[1]) < c[2]) { hidden[i] = 1; break; }
    }
  }
  return { m, trunks, hidden };
}

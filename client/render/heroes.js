// @ts-check
// The heirs themselves (rev18): bodies with folds, seams and faces in place of
// the first cones and boxes. The House's look (shared/data/looks.js) sets the
// skin, hair, beard and the band colour; gear sets the dye, the hat, the boots
// and what is in the hand. The HUD portrait reads the same tables, so the two
// always match.
//
// An heir is drawn as a body (garb, head and hat in one mesh), two arms, two
// legs, a cape that swings, and a weapon. heirMesh builds each combination the
// first time somebody wears it.
import { Geo, hex, shade, mix, STRIDE } from './geo.js';
import { lookOf, DYES, FACTION_DYE, HAT_LOOK, BOOT_LOOK } from '../../shared/data/looks.js';

const TAU = Math.PI * 2;
const P = {
  gold: hex('#d9b45c'), goldDark: hex('#a07c34'), silver: hex('#d5dbe6'), steel: hex('#aeb7c6'), iron: hex('#5d6472'),
  leather: hex('#5a3d28'), leatherDark: hex('#38261a'), strap: hex('#7a5535'), boots: hex('#2f231b'), trousers: hex('#4a4038'),
  linen: hex('#e6dcc6'), white: hex('#f6f1ea'), black: hex('#17131a'), pupil: hex('#1a1418'), wood: hex('#7a5638'), darkwood: hex('#4a3426'),
  witchHat: hex('#33264a'), hunterHat: hex('#4a3a2c'), bone: hex('#eadfc4'), violet: hex('#b88cff'), moon: hex('#c9ecff'), berry: hex('#d8413a'), storm: hex('#7fd0ff'),
};

/**
 * @typedef {{ y:number, rx:number, rz?:number, cx?:number, cz?:number, c:number[] }} Ring
 */

/**
 * A skin stretched over rings: cloth, flesh, hats. Angles run from the front
 * (+z) round by the right hand (+x).
 * @param {any} g @param {Ring[]} rings bottom to top
 * @param {{ n?:number, a0?:number, a1?:number, fold?:(a:number, j:number)=>number, lift?:(a:number, j:number)=>number,
 *   paint?:(a:number, j:number, c:number[])=>number[], sway?:(j:number, a:number)=>number, skip?:(a:number, j:number)=>boolean, top?:boolean, bottom?:boolean }} [o]
 */
export function loft(g, rings, o = {}) {
  const { n = 14, a0 = 0, a1 = TAU, fold, lift, paint, sway, skip, top = false, bottom = false } = o;
  const sw0 = g.sway < 0 ? g.sway : 0;
  const rows = rings.map((r, j) => {
    const row = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n, f = fold ? fold(a, j) : 1;
      row.push({
        p: [(r.cx || 0) + Math.sin(a) * r.rx * f, r.y + (lift ? lift(a, j) : 0), (r.cz || 0) + Math.cos(a) * (r.rz ?? r.rx) * f],
        c: paint ? paint(a, j, r.c) : r.c, s: sway ? sway(j, a) : sw0,
      });
    }
    return row;
  });
  for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < n; i++) {
    if (skip && skip(a0 + ((a1 - a0) * (i + 0.5)) / n, j)) continue;
    const A = rows[j][i], B = rows[j][i + 1], C = rows[j + 1][i + 1], D = rows[j + 1][i];
    face(g, A, B, C); face(g, A, C, D);
  }
  const lid = (row, up) => {
    const m = { p: [0, 0, 0], c: row[0].c, s: row[0].s };
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) m.p[k] += row[i].p[k] / n;
    for (let i = 0; i < n; i++) if (up) face(g, m, row[i], row[i + 1]); else face(g, m, row[i + 1], row[i]);
  };
  if (top) lid(rows[rows.length - 1], true);
  if (bottom) lid(rows[0], false);
}

/** One triangle with a colour and a sway for each corner. */
export function face(g, A, B, C) {
  const a = A.p, b = B.p, c = C.p;
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz);
  if (l < 1e-9) return;
  nx /= l; ny /= l; nz /= l;
  g.put(a, nx, ny, nz, A.c, A.s); g.put(b, nx, ny, nz, B.c, B.s); g.put(c, nx, ny, nz, C.c, C.s);
}

/** Turn everything added since vertex `from` about a point: pitch (x) then roll (z). */
export function tip(g, from, rx, rz, py, pz = 0) {
  const c = Math.cos(rx), s = Math.sin(rx), C = Math.cos(rz), S = Math.sin(rz), v = g.v;
  for (let o = from * STRIDE; o < g.n; o += STRIDE) for (const k of [0, 3]) {
    const off = k ? 0 : 1;
    let x = v[o + k], y = v[o + k + 1] - py * off, z = v[o + k + 2] - pz * off;
    const y1 = y * c - z * s; z = y * s + z * c;
    const x1 = x * C - y1 * S; y = x * S + y1 * C; x = x1;
    v[o + k] = x; v[o + k + 1] = y + py * off; v[o + k + 2] = z + pz * off;
  }
}
const count = (g) => g.n / STRIDE;
/** How far an angle is from the front, 0..π. */
export const off = (a) => { a = ((a % TAU) + TAU) % TAU; return a > Math.PI ? TAU - a : a; };
export const light = (c, k) => mix(c, [1, 1, 1], k);

// ── garb ─────────────────────────────────────────────────────────────

/**
 * The robe: a skirt of deep folds over a lighter underskirt, a sash with
 * things hung on it, a ragged capelet and a standing collar.
 * @param {number} [dye] @param {number} [look] its band colour is the sash
 */
export function witchGarb(dye = FACTION_DYE.witch, look = 0, g = new Geo()) {
  const D = DYES[dye] || DYES[FACTION_DYE.witch];
  const a = shade(hex(D.a), 1.18), b = shade(hex(D.b), 1.12), band = hex(lookOf('witch', look).band);
  const under = mix(light(b, 0.18), P.linen, 0.25), trim = mix(P.gold, b, 0.15);
  g.seed = 11;
  // the skirt: eight folds that deepen toward the hem, open at the front
  const wave = (t, d) => 1 + d * Math.cos(t * 8 + Math.PI);
  const depth = [0.09, 0.085, 0.07, 0.045, 0.015, 0];
  loft(g, [
    { y: 0.02, rx: 0.47, rz: 0.46, c: trim }, { y: 0.075, rx: 0.455, rz: 0.445, c: trim }, { y: 0.08, rx: 0.455, rz: 0.445, c: shade(a, 0.86) },
    { y: 0.34, rx: 0.355, rz: 0.34, c: a }, { y: 0.62, rx: 0.255, rz: 0.235, c: a }, { y: 0.84, rx: 0.2, rz: 0.17, c: shade(a, 0.82) },
  ], {
    n: 24, fold: (t, j) => wave(t, depth[j]), sway: (j) => [0.42, 0.38, 0.38, 0.16, 0, 0][j],
    paint: (t, j, c) => (off(t) < 0.42 && j > 1 ? shade(under, 0.86 + 0.14 * Math.cos(off(t) * 5)) : shade(c, 0.84 + 0.2 * (0.5 - 0.5 * Math.cos(t * 8)))),
  });
  // two lapping edges beside the underskirt
  for (const s of [-1, 1]) loft(g, [{ y: 0.03, rx: 0.49, rz: 0.48, c: trim }, { y: 0.34, rx: 0.37, rz: 0.355, c: trim }, { y: 0.62, rx: 0.268, rz: 0.248, c: trim }, { y: 0.84, rx: 0.205, rz: 0.178, c: trim }], { n: 1, a0: s * 0.46 - 0.05, a1: s * 0.46 + 0.05, sway: (j) => (j ? 0 : 0.4) });
  // the bodice, laced
  loft(g, [{ y: 0.84, rx: 0.195, rz: 0.165, c: shade(a, 0.9) }, { y: 0.98, rx: 0.225, rz: 0.185, c: a }, { y: 1.1, rx: 0.215, rz: 0.165, c: a }, { y: 1.17, rx: 0.12, rz: 0.11, c: a }], { n: 16, paint: (t, _j, c) => (off(t) < 0.35 ? under : c) });
  for (let i = 0; i < 3; i++) g.box(0, 0.93 + i * 0.045, 0.186, 0.09 - i * 0.012, 0.012, 0.014, trim);
  // the sash, its knot and two tails
  loft(g, [{ y: 0.79, rx: 0.222, rz: 0.195, c: shade(band, 0.75) }, { y: 0.83, rx: 0.226, rz: 0.2, c: band }, { y: 0.89, rx: 0.212, rz: 0.184, c: shade(band, 0.9) }], { n: 16 });
  g.ball(-0.17, 0.83, 0.13, 0.05, band, { detail: 0 });
  g.sway = 0;
  g.quad([-0.23, 0.5, 0.25], [-0.15, 0.52, 0.29], [-0.14, 0.82, 0.17], [-0.19, 0.82, 0.15], shade(band, 0.85));
  g.quad([-0.29, 0.58, 0.2], [-0.22, 0.56, 0.25], [-0.17, 0.82, 0.15], [-0.21, 0.82, 0.12], band);
  // at her other hip: a pouch and two stoppered vials
  g.ball(0.2, 0.74, 0.13, 0.068, P.strap, { sy: 1.1 }); g.box(0.2, 0.79, 0.15, 0.09, 0.03, 0.06, P.leatherDark);
  for (const [x, z, c] of [[0.265, 0.03, '#8ff0c0'], [0.26, -0.06, '#ff9ac8']]) {
    g.shine(0.8).cyl(x, 0.68, z, 0.03, 0.026, 0.075, 6, hex(/** @type {string} */ (c))).shine(0);
    g.cyl(x, 0.755, z, 0.016, 0.016, 0.03, 5, P.strap);
  }
  // the capelet: ragged points like a crow's feathers, light along the edge
  const rag = (t) => (Math.round(t / TAU * 20) % 2 ? 0 : 1);
  loft(g, [{ y: 0.9, rx: 0.365, rz: 0.315, c: light(b, 0.2) }, { y: 0.97, rx: 0.345, rz: 0.295, c: b }, { y: 1.09, rx: 0.27, rz: 0.225, c: b }, { y: 1.17, rx: 0.14, rz: 0.135, c: shade(b, 0.92) }], {
    n: 20, lift: (t, j) => (j ? 0 : rag(t) ? -0.045 : 0.05), skip: (t) => off(t) < 0.16, paint: (t, j, c) => (j === 0 ? (rag(t) ? c : shade(c, 0.8)) : shade(c, 0.92 + 0.1 * Math.cos(t * 10))),
  });
  // a standing collar behind the head, lined in the band's colour
  loft(g, [{ y: 1.14, rx: 0.145, rz: 0.14, c: shade(b, 0.8) }, { y: 1.34, rx: 0.235, rz: 0.225, cz: -0.02, c: light(b, 0.12) }], { n: 12, a0: 1.15, a1: TAU - 1.15, lift: (t, j) => (j ? -0.1 * (1 - Math.min(1, (off(t) - 1.1) / 0.9)) : 0) });
  loft(g, [{ y: 1.14, rx: 0.135, rz: 0.13, c: shade(band, 0.6) }, { y: 1.335, rx: 0.222, rz: 0.212, cz: -0.02, c: shade(band, 0.9) }], { n: 12, a0: 1.15, a1: TAU - 1.15, lift: (t, j) => (j ? -0.1 * (1 - Math.min(1, (off(t) - 1.1) / 0.9)) : 0) });
  // a crescent for a clasp
  g.shine(1);
  for (let i = 0; i < 6; i++) { const t = -2.4 + (i / 5) * 3.3; g.ball(Math.cos(t) * 0.045, 1.1 + Math.sin(t) * 0.045, 0.215, 0.012 + 0.009 * Math.sin((i / 5) * Math.PI), P.gold, { detail: 0 }); }
  g.shine(0);
  return g;
}

/**
 * The coat: long skirts split fore and aft, a waistcoat with silver buttons,
 * belts and a strap of bolts, a quiver, and a short cape on the shoulders.
 * @param {number} [dye] @param {number} [look] its band colour is the neckcloth
 */
export function hunterGarb(dye = FACTION_DYE.hunter, look = 0, g = new Geo()) {
  const D = DYES[dye] || DYES[FACTION_DYE.hunter];
  const a = shade(hex(D.a), 1.14), b = shade(hex(D.b), 1.14), band = hex(lookOf('hunter', look).band);
  const vest = mix(shade(b, 0.85), P.leather, 0.35), edge = light(a, 0.22);
  g.seed = 21;
  // breeches
  loft(g, [{ y: 0.42, rx: 0.2, rz: 0.15, c: shade(P.trousers, 0.75) }, { y: 0.6, rx: 0.215, rz: 0.17, c: P.trousers }, { y: 0.76, rx: 0.2, rz: 0.16, c: P.trousers }], { n: 12, bottom: true });
  // the coat's skirts
  const slit = (t) => off(t) < 0.5 || off(t) > Math.PI - 0.12;
  loft(g, [
    { y: 0.26, rx: 0.4, rz: 0.375, c: edge }, { y: 0.31, rx: 0.392, rz: 0.366, c: edge }, { y: 0.315, rx: 0.392, rz: 0.366, c: shade(a, 0.84) },
    { y: 0.52, rx: 0.315, rz: 0.285, c: a }, { y: 0.74, rx: 0.225, rz: 0.195, c: shade(a, 0.86) },
  ], {
    n: 24, fold: (t, j) => 1 + [0.07, 0.065, 0.065, 0.04, 0][j] * Math.cos(t * 6 + 1.2), sway: (j) => [0.45, 0.4, 0.4, 0.15, 0][j], skip: (t) => slit(t),
    paint: (t, j, c) => { const o = off(t); return (o < 0.7 || o > Math.PI - 0.26) && j > 1 ? edge : shade(c, 0.88 + 0.16 * (0.5 + 0.5 * Math.cos(t * 6 + 1.2))); },
  });
  // chest: the waistcoat shows between the lapels
  loft(g, [{ y: 0.74, rx: 0.218, rz: 0.185, c: shade(a, 0.9) }, { y: 0.9, rx: 0.25, rz: 0.2, c: a }, { y: 1.04, rx: 0.268, rz: 0.2, c: a }, { y: 1.13, rx: 0.225, rz: 0.165, c: a }, { y: 1.2, rx: 0.11, rz: 0.105, c: shade(a, 0.85) }], {
    n: 20, paint: (t, j, c) => { const o = off(t), w = 0.3 + j * 0.03; return o < w ? vest : o < w + 0.28 ? edge : shade(c, 0.95); },
  });
  g.shine(0.9); for (let i = 0; i < 4; i++) g.ball(0, 0.82 + i * 0.075, 0.2 + (i < 3 ? i * 0.004 : -0.006), 0.017, P.silver, { detail: 0 }); g.shine(0);
  // belt, buckle, pouches, and a stake in its loop
  loft(g, [{ y: 0.69, rx: 0.242, rz: 0.212, c: P.leatherDark }, { y: 0.72, rx: 0.247, rz: 0.217, c: P.leather }, { y: 0.77, rx: 0.236, rz: 0.206, c: P.leatherDark }], { n: 16 });
  g.shine(1).box(0, 0.73, 0.222, 0.1, 0.08, 0.02, P.silver).shine(0); g.box(0, 0.73, 0.234, 0.055, 0.04, 0.006, P.leatherDark);
  g.box(-0.2, 0.67, 0.13, 0.1, 0.11, 0.07, P.strap, 0.95); g.box(-0.205, 0.715, 0.137, 0.108, 0.035, 0.078, P.leatherDark, 0.95);
  g.box(0.24, 0.67, 0.02, 0.07, 0.1, 0.1, P.strap); g.limb([0.2, 0.86, 0.13], [0.25, 0.54, 0.2], 0.022, 0.004, 5, P.bone);
  // a strap of silver-tipped bolts, left shoulder to right hip
  const at = (t, s) => { const x = -0.19 + 0.37 * t + s * 0.03, y = 1.1 - 0.35 * t + s * 0.03; const k = Math.min(1, Math.abs(x) / 0.27); return [x, y, 0.215 * Math.sqrt(1 - k * k * 0.72) + 0.012]; };
  for (let i = 0; i < 8; i++) g.quad(at(i / 8, -1), at((i + 1) / 8, -1), at((i + 1) / 8, 1), at(i / 8, 1), P.leather);
  for (let i = 0; i < 5; i++) { const q = at(0.16 + i * 0.17, 0); g.box(q[0], q[1], q[2] + 0.012, 0.03, 0.06, 0.02, P.strap); g.shine(0.9).cyl(q[0], q[1] + 0.028, q[2] + 0.014, 0.012, 0, 0.045, 4, P.silver).shine(0); }
  // the quiver across the back, fletchings up over the shoulder
  g.limb([0.13, 0.74, -0.25], [-0.17, 1.2, -0.27], 0.062, 0.078, 8, P.leather); g.limb([-0.155, 1.18, -0.269], [-0.178, 1.215, -0.271], 0.086, 0.086, 8, P.strap);
  for (const [x, z, c] of [[-0.2, -0.29, P.linen], [-0.225, -0.235, P.berry], [-0.17, -0.235, P.linen], [-0.255, -0.275, P.berry]]) {
    const q = /** @type {number[]} */ (c);
    g.limb([/** @type {number} */ (x) + 0.03, 1.18, /** @type {number} */ (z)], [/** @type {number} */ (x), 1.37, /** @type {number} */ (z)], 0.01, 0.01, 4, P.wood);
    g.quad([/** @type {number} */ (x) - 0.03, 1.27, /** @type {number} */ (z)], [/** @type {number} */ (x) + 0.035, 1.28, /** @type {number} */ (z)], [/** @type {number} */ (x) + 0.03, 1.38, /** @type {number} */ (z)], [/** @type {number} */ (x) - 0.035, 1.37, /** @type {number} */ (z)], q);
  }
  // the short cape, open in front, piped along its edge
  loft(g, [{ y: 0.965, rx: 0.36, rz: 0.29, c: light(b, 0.28) }, { y: 0.99, rx: 0.355, rz: 0.285, c: light(b, 0.28) }, { y: 0.995, rx: 0.355, rz: 0.285, c: b }, { y: 1.12, rx: 0.285, rz: 0.22, c: b }, { y: 1.21, rx: 0.14, rz: 0.13, c: shade(b, 0.88) }], {
    n: 20, skip: (t) => off(t) < 0.52, fold: (t, j) => (j < 3 ? 1 + 0.02 * Math.cos(t * 9) : 1), paint: (t, j, c) => (j < 2 ? c : shade(c, 0.92 + 0.1 * Math.cos(t * 9))),
  });
  // the coat's collar turned up, and a neckcloth in the House's colour
  loft(g, [{ y: 1.15, rx: 0.15, rz: 0.14, c: shade(a, 0.8) }, { y: 1.31, rx: 0.205, rz: 0.19, cz: -0.012, c: edge }], { n: 12, a0: 0.85, a1: TAU - 0.85, lift: (t, j) => (j ? -0.07 * (1 - Math.min(1, (off(t) - 0.8) / 0.8)) : 0) });
  loft(g, [{ y: 1.12, rx: 0.12, rz: 0.13, cz: 0.02, c: shade(band, 0.75) }, { y: 1.165, rx: 0.135, rz: 0.14, cz: 0.015, c: band }, { y: 1.22, rx: 0.105, rz: 0.105, c: shade(band, 0.85) }], { n: 10 });
  g.tri([-0.05, 1.14, 0.155], [0.05, 1.14, 0.155], [0, 1.03, 0.205], shade(band, 0.92));
  return g;
}

// ── heads ────────────────────────────────────────────────────────────

/** Head, face, hair and beard for a look. Centred on (0, 1.38, 0). @param {'witch'|'hunter'} f @param {number} [look] */
export function head(f, look = 0, g = new Geo()) {
  const L = lookOf(f, look), skin = hex(L.skin), hair = hex(L.hair), fem = L.sex === 'f';
  const jaw = fem ? 0.112 : 0.135, lip = mix(skin, hex('#a8323a'), fem ? 0.55 : 0.28), blush = mix(skin, hex('#d8604e'), 0.3);
  g.seed = f === 'witch' ? 12 : 22;
  loft(g, [{ y: 1.12, rx: 0.075, c: shade(skin, 0.72) }, { y: 1.22, rx: 0.075, c: shade(skin, 0.8) }], { n: 8 });
  loft(g, [
    { y: 1.195, rx: jaw * 0.55, rz: 0.075, cz: 0.055, c: shade(skin, 0.86) }, { y: 1.235, rx: jaw, rz: 0.13, cz: 0.032, c: shade(skin, 0.95) }, { y: 1.31, rx: 0.176, rz: 0.178, cz: 0.012, c: skin },
    { y: 1.39, rx: 0.194, rz: 0.193, c: skin }, { y: 1.48, rx: 0.188, rz: 0.187, c: light(skin, 0.05) }, { y: 1.56, rx: 0.13, rz: 0.13, c: skin },
  ], { n: 14, top: true, paint: (t, j, c) => (j === 2 && off(t) > 0.45 && off(t) < 1.0 ? blush : c) });
  // the face: whites and dark irises with a glint, brows, a nose, a mouth, ears
  for (const s of [-1, 1]) {
    const x = s * 0.076;
    g.ball(x, 1.388, 0.168, 0.045, P.white, { detail: 0, sy: 1.05, sz: 0.55, vary: 0 });
    g.ball(x * 0.97, 1.386, 0.186, 0.029, P.pupil, { detail: 0, sy: 1.15, sz: 0.5, vary: 0 });
    g.sway = -2; g.ball(x * 0.97 + 0.009, 1.402, 0.196, 0.008, P.white, { detail: 0, vary: 0 }); g.sway = 0;
    g.limb([x - s * 0.036, 1.448, 0.188], [x + s * 0.042, 1.444, 0.168], fem ? 0.007 : 0.012, 0.005, 4, shade(hair, 0.8));
    if (fem) g.box(x + s * 0.012, 1.428, 0.182, 0.08, 0.011, 0.012, P.pupil, s * 0.4, 0);
    g.ball(s * 0.196, 1.375, 0.0, 0.036, shade(skin, 0.94), { detail: 0, sx: 0.6, sy: 1.25 });
  }
  g.tri([-0.024, 1.325, 0.188], [0.024, 1.325, 0.188], [0, 1.335, 0.228], shade(skin, 0.82));
  g.tri([-0.024, 1.325, 0.188], [0, 1.335, 0.228], [0, 1.405, 0.186], skin); g.tri([0, 1.335, 0.228], [0.024, 1.325, 0.188], [0, 1.405, 0.186], light(skin, 0.08));
  g.box(0, 1.272, 0.17, fem ? 0.056 : 0.07, 0.016, 0.02, lip, 0, 0);
  hairFor(g, L, hair);
  return g;
}

function hairFor(g, L, hair) {
  const lo = shade(hair, 0.78), hi = light(hair, 0.12);
  const strand = (t, _j, c) => shade(c, 0.88 + 0.2 * (0.5 + 0.5 * Math.cos(t * 11)));
  // a cap of hair, open at the face, with a fringe under the hat
  const open = L.sex === 'f' ? 0.92 : 1.05;
  const cap = (yLow, rLow) => loft(g, [
    { y: yLow, rx: rLow, rz: rLow * 0.96, cz: -0.035, c: lo }, { y: 1.38, rx: 0.214, rz: 0.21, cz: -0.022, c: hair }, { y: 1.47, rx: 0.213, rz: 0.211, cz: -0.004, c: hi }, { y: 1.53, rx: 0.185, rz: 0.188, c: hi }, { y: 1.6, rx: 0.1, rz: 0.1, cz: -0.02, c: hair },
  ], { n: 16, paint: strand, skip: (t, j) => j < 2 && off(t) < open });
  switch (L.style) {
    case 'long': {
      cap(1.24, 0.205);
      // down over the shoulders behind, and a lock on each side in front
      loft(g, [{ y: 0.86, rx: 0.2, rz: 0.16, cz: -0.17, c: lo }, { y: 1.0, rx: 0.245, rz: 0.2, cz: -0.13, c: hair }, { y: 1.18, rx: 0.235, rz: 0.2, cz: -0.07, c: hair }, { y: 1.36, rx: 0.214, rz: 0.208, cz: -0.022, c: hair }], { n: 14, a0: 1.5, a1: TAU - 1.5, paint: strand, lift: (t, j) => (j ? 0 : 0.05 * Math.cos(t * 7)), sway: (j) => [0.4, 0.2, 0, 0][j] });
      for (const s of [-1, 1]) { g.limb([s * 0.185, 1.42, 0.08], [s * 0.2, 1.14, 0.1], 0.04, 0.045, 6, hair); g.limb([s * 0.2, 1.14, 0.1], [s * 0.17, 0.97, 0.16], 0.045, 0.01, 6, lo); }
      break;
    }
    case 'curls':
      cap(1.27, 0.205);
      for (let i = 0; i < 15; i++) {
        const t = 1.0 + (i / 14) * (TAU - 2.0), k = i % 3;
        g.ball(Math.sin(t) * (0.23 + k * 0.012), 1.36 - k * 0.1, Math.cos(t) * 0.2 - 0.045, 0.074 + (i % 2) * 0.012, k ? hair : hi, { detail: 0, vary: 0.1 });
      }
      for (const s of [-1, 1]) g.ball(s * 0.12, 1.49, 0.165, 0.045, hi, { detail: 0 });
      break;
    case 'braid':
      cap(1.27, 0.195);
      for (let i = 0; i < 7; i++) g.ball((i % 2 ? 0.018 : -0.018), 1.24 - i * 0.07, -0.22 - Math.sin(i * 0.5) * 0.06, 0.062 - i * 0.004, i % 2 ? hair : hi, { sy: 0.85 });
      g.cyl(0, 0.74, -0.24, 0.02, 0.035, 0.07, 6, lo); g.ball(0, 0.81, -0.24, 0.035, hex(L.band), { detail: 0 });
      break;
    case 'bun':
      cap(1.29, 0.198);
      g.ball(0, 1.3, -0.255, 0.09, hair); g.ball(0, 1.32, -0.275, 0.066, hi, { detail: 0 }); g.limb([-0.12, 1.35, -0.25], [0.12, 1.27, -0.26], 0.009, 0.009, 4, P.bone);
      for (const s of [-1, 1]) g.limb([s * 0.185, 1.44, 0.09], [s * 0.19, 1.26, 0.12], 0.022, 0.006, 5, hair);
      break;
    default:
      cap(1.3, 0.198);
      for (const s of [-1, 1]) g.box(s * 0.19, 1.34, 0.055, 0.02, 0.1, 0.05, lo);
  }
  const jawline = (y0, y1, out, w) => loft(g, [{ y: y0, rx: 0.07 * w, rz: 0.075, cz: 0.09, c: lo }, { y: 1.235, rx: 0.15, rz: 0.15 + out, cz: 0.035, c: hair }, { y: y1, rx: 0.186, rz: 0.19 + out * 0.4, cz: 0.012, c: hair }], { n: 12, a0: -1.35 * w, a1: 1.35 * w, paint: strand, bottom: true, skip: (t, j) => j === 1 && off(t) < 0.32 });
  const tache = (w) => { for (const s of [-1, 1]) g.limb([s * 0.008, 1.302, 0.2], [s * w, 1.268, 0.168], 0.024, 0.006, 5, hi); };
  if (L.beard === 'full') { jawline(1.09, 1.325, 0.04, 1); tache(0.085); }
  else if (L.beard === 'goatee') { g.limb([0, 1.252, 0.165], [0, 1.14, 0.185], 0.042, 0.004, 6, hair); tache(0.06); }
  else if (L.beard === 'moustache') { tache(0.115); g.limb([-0.112, 1.268, 0.167], [-0.14, 1.3, 0.15], 0.01, 0.003, 4, hi); g.limb([0.112, 1.268, 0.167], [0.14, 1.3, 0.15], 0.01, 0.003, 4, hi); }
}

// ── hats ─────────────────────────────────────────────────────────────

/** A brim with some life in it: short in front, dipping at the sides, dark beneath. */
function brim(g, y, r0, r1, c, { front = 0.78, back = 1.06, dip = 0.03, curl = 0, edge = 1.25, n = 18 } = {}) {
  const f = (t) => { const k = 0.5 + 0.5 * Math.cos(t); return back + (front - back) * k * k; };
  const lift = (t, j) => (j ? (-dip * Math.cos(t * 2 + Math.PI) - dip * 0.6 + curl * (0.5 - 0.5 * Math.cos(t * 2))) * (j / 2) : 0);
  const rm = r0 + (r1 - r0) * 0.55;
  loft(g, [{ y, rx: r0, c: shade(c, 0.8) }, { y: y - 0.004, rx: rm, c }, { y: y - 0.012, rx: r1, c: shade(c, edge) }].reverse().map((r) => ({ ...r, y: r.y + 0.018 })), { n, fold: (t, j) => (j === 2 ? 1 : f(t)), lift: (t, j) => lift(t, 2 - j) });
  loft(g, [{ y, rx: r0, c: shade(c, 0.45) }, { y: y - 0.012, rx: r1, c: shade(c, 0.55) }], { n, fold: (t, j) => (j ? f(t) : 1), lift: (t, j) => (j ? lift(t, 2) : 0) });
}
const bandOn = (g, y, h, r0, r1, c) => loft(g, [{ y, rx: r0, c: shade(c, 0.8) }, { y: y + h * 0.4, rx: (r0 + r1) / 2 + 0.006, c }, { y: y + h, rx: r1, c: shade(c, 0.92) }], { n: 14 });
function feather(g, x, y, z, len, lx, lz, col) {
  const q = (t, w) => { const b = Math.sin(t * 1.5); return [[x + lx * b - w, y + len * t, z + lz * b], [x + lx * b + w, y + len * t + 0.02, z + lz * b + w * 0.6]]; };
  const W = [0.012, 0.045, 0.052, 0.04, 0.004];
  for (let i = 0; i < 4; i++) { const A = q(i / 4, W[i]), B = q((i + 1) / 4, W[i + 1]); g.quad(A[0], A[1], B[1], B[0], shade(col, i % 2 ? 0.92 : 1.02)); }
}

/**
 * A hat. With no key, the faction's own hat in the look's band colour; with a
 * hat's key, that hat's shape and colours. They sit back on the head, brims
 * short in front, so that a face shows from where the camera stands.
 * @param {'witch'|'hunter'} f @param {string} [key] @param {number} [look]
 */
export function hat(f, key = '', look = 0, g = new Geo()) {
  g.seed = 41 + (key ? key.length : 0);
  const H = key ? HAT_LOOK[key] : null;
  const band = hex(H ? H.band : lookOf(f, look).band);
  const shape = H ? H.shape : f === 'witch' ? 'cone' : 'plain';
  const c = H ? shade(hex(H.c), 1.12) : f === 'witch' ? P.witchHat : P.hunterHat;
  const from = count(g), hi = light(c, 0.12);
  /** a crown that is not a cone: flat-topped, dented */
  const crown = (y, r0, r1, h, dent = 0.03) => loft(g, [{ y, rx: r0, c: shade(c, 0.85) }, { y: y + h * 0.7, rx: r1, c }, { y: y + h, rx: r1 * 0.86, c: hi }, { y: y + h - dent, rx: r1 * 0.45, c: shade(c, 0.8) }], { n: 14, top: true, lift: (t, j) => (j >= 2 ? 0.02 * Math.cos(t * 2) : 0) });
  let lean = 0.34, roll = 0;
  switch (shape) {
    case 'cone': {
      const h = (H?.h ?? 0.55) * 1.12;
      brim(g, 1.5, 0.19, 0.395, c, { dip: 0.045, front: 0.7, back: 1.0 });
      // it creases twice on the way up and falls over at the point
      loft(g, [
        { y: 1.5, rx: 0.208, c: shade(c, 0.85) }, { y: 1.5 + h * 0.24, rx: 0.172, cz: -0.012, c }, { y: 1.5 + h * 0.3, rx: 0.178, cz: -0.012, c: hi }, { y: 1.5 + h * 0.54, rx: 0.115, cz: -0.05, cx: 0.015, c },
        { y: 1.5 + h * 0.6, rx: 0.118, cz: -0.06, cx: 0.02, c: hi }, { y: 1.5 + h * 0.86, rx: 0.058, cz: -0.15, cx: 0.06, c }, { y: 1.5 + h * 0.98, rx: 0.036, cz: -0.23, cx: 0.105, c: hi }, { y: 1.5 + h * 0.93, rx: 0.004, cz: -0.31, cx: 0.15, c },
      ], { n: 14 });
      bandOn(g, 1.525, 0.075, 0.206, 0.193, band);
      g.shine(1).box(0, 1.565, 0.203, 0.085, 0.085, 0.018, P.gold).shine(0); g.box(0, 1.565, 0.213, 0.045, 0.045, 0.006, shade(band, 0.55));
      if (H?.star) {
        g.glow(1).ball(0.15, 1.5 + h * 0.93, -0.31, 0.045, P.moon, { detail: 0 });
        for (const [t, y, s] of [[0.5, 0.36, 0.017], [-0.7, 0.42, 0.014], [2.2, 0.38, 0.017], [-2.1, 0.52, 0.014], [1.4, 0.5, 0.013], [3.4, 0.3, 0.015]]) { const r = 0.2 * (1 - y) + 0.03; g.ball(Math.sin(t) * r, 1.5 + h * y, Math.cos(t) * r - y * 0.08, s, P.moon, { detail: 0 }); }
        g.glow(0);
      } else if (!H) g.ball(-0.12, 1.6, 0.17, 0.03, light(band, 0.3), { detail: 0 });
      break;
    }
    case 'hood':
      lean = 0.12;
      loft(g, [
        { y: 1.14, rx: 0.255, rz: 0.235, cz: -0.04, c: shade(band, 0.85) }, { y: 1.19, rx: 0.25, rz: 0.235, cz: -0.04, c: band }, { y: 1.195, rx: 0.25, rz: 0.235, cz: -0.04, c: shade(c, 0.8) },
        { y: 1.36, rx: 0.243, rz: 0.24, cz: -0.035, c }, { y: 1.49, rx: 0.236, rz: 0.24, cz: -0.03, c: hi }, { y: 1.6, rx: 0.165, rz: 0.19, cz: -0.06, c: hi }, { y: 1.67, rx: 0.07, rz: 0.09, cz: -0.13, c },
      ], { n: 20, top: true, skip: (t, j) => j >= 2 && j < 4 && off(t) < 0.85 });
      // its rolled edge round the face, and the point that hangs behind
      for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { const q = (k) => { const u = k / 5 * Math.PI * 0.62; return [s * 0.195 * Math.cos(u * 0.86), 1.24 + 0.3 * Math.sin(u), 0.115 + 0.05 * Math.sin(u)]; }; g.limb(q(i), q(i + 1), 0.024, 0.024, 5, band, { caps: false }); }
      g.limb([0, 1.6, -0.17], [0, 1.52, -0.36], 0.085, 0.045, 7, c); g.limb([0, 1.52, -0.36], [0.02, 1.34, -0.42], 0.045, 0.006, 7, shade(c, 0.85));
      if (key === 'owlglass_hood') for (const s of [-1, 1]) { g.shine(0.9).ball(s * 0.085, 1.585, 0.12, 0.05, P.gold, { sz: 0.5 }).shine(0); g.glow(1).ball(s * 0.085, 1.59, 0.138, 0.032, hex('#ffe08a'), { sz: 0.5 }).glow(0); }
      if (key === 'sheepskin_cowl') for (let i = 0; i < 14; i++) { const t = i / 14 * TAU; g.ball(Math.sin(t) * 0.25, 1.17, Math.cos(t) * 0.23 - 0.04, 0.045, light(c, 0.25), { detail: 0 }); }
      break;
    case 'brim':
      brim(g, 1.5, 0.19, 0.41, c, { dip: 0.03, curl: 0.09, front: 0.7, back: 0.98 });
      crown(1.5, 0.205, 0.175, 0.24); bandOn(g, 1.52, 0.06, 0.207, 0.2, band);
      if (H?.f) {
        const fc = hex(H.f);
        feather(g, 0.18, 1.56, -0.04, 0.4, 0.16, -0.3, fc);
        if (key === 'plumed_hat') { feather(g, 0.15, 1.58, -0.09, 0.34, 0.02, -0.38, shade(fc, 0.94)); feather(g, 0.2, 1.55, 0.02, 0.3, 0.26, -0.16, fc); }
        if (key === 'owlfeather_hat') { feather(g, 0.19, 1.55, 0.0, 0.28, 0.22, -0.2, shade(fc, 0.75)); g.ball(0.2, 1.555, 0.03, 0.03, P.berry, { detail: 0 }); }
      }
      break;
    case 'tricorn': {
      // three sides of the brim cocked up against the crown, a point to the front
      const cock = (t) => Math.abs(Math.sin((t * 3) / 2));
      loft(g, [{ y: 1.49, rx: 0.19, c: shade(c, 0.6) }, { y: 1.5, rx: 0.32, c: shade(c, 0.85) }, { y: 1.52, rx: 0.4, c }, { y: 1.545, rx: 0.405, c: band }], { n: 24, fold: (t, j) => (j ? 1.06 - cock(t) * [0, 0.16, 0.36, 0.36][j] : 1), lift: (t, j) => cock(t) * [0, 0.05, 0.14, 0.15][j] });
      crown(1.5, 0.2, 0.165, 0.2);
      g.shine(0.9).ball(-0.2, 1.62, 0.12, 0.034, P.gold, { detail: 0 }).shine(0);
      if (H?.f) feather(g, 0.16, 1.6, -0.1, 0.36, 0.16, -0.26, hex(H.f));
      lean = 0.22;
      break;
    }
    case 'cap':
      lean = 0.16;
      if (key === 'miners_helm') {
        // a boiled-leather helm with a lamp on the brow
        loft(g, [{ y: 1.46, rx: 0.235, c: shade(c, 0.8) }, { y: 1.54, rx: 0.228, c }, { y: 1.65, rx: 0.17, c: hi }, { y: 1.71, rx: 0.07, c: hi }], { n: 14, top: true });
        brim(g, 1.47, 0.22, 0.29, c, { front: 1.1, back: 1.15, dip: 0.01 });
        g.box(0, 1.6, -0.02, 0.045, 0.24, 0.42, band);
        g.shine(1).cyl(0, 1.545, 0.215, 0.055, 0.055, 0.08, 8, P.gold).shine(0); g.glow(1).ball(0, 1.585, 0.268, 0.045, hex(H?.f || '#f2d27a'), { sz: 0.6 }).glow(0);
        break;
      }
      loft(g, [{ y: 1.47, rx: 0.232, c: shade(c, 0.8) }, { y: 1.56, rx: 0.222, cz: -0.01, c }, { y: 1.67, rx: 0.15, cz: -0.07, c: hi }, { y: 1.72, rx: 0.075, cz: -0.17, c }, { y: 1.7, rx: 0.01, cz: -0.28, c }], { n: 14 });
      if (key === 'trappers_cap') {
        for (let i = 0; i < 12; i++) { const t = i / 12 * TAU; g.ball(Math.sin(t) * 0.235, 1.5, Math.cos(t) * 0.23, 0.05, light(band, i % 2 ? 0.1 : 0), { detail: 0 }); }
        for (const s of [-1, 1]) { g.ball(s * 0.215, 1.36, -0.01, 0.075, c, { sx: 0.5, sy: 1.4 }); g.ball(s * 0.225, 1.29, -0.01, 0.045, band, { detail: 0 }); }
        g.limb([0, 1.5, -0.24], [0.03, 1.2, -0.34], 0.055, 0.04, 6, shade(c, 0.8)); g.limb([0.03, 1.2, -0.34], [0.04, 1.08, -0.33], 0.045, 0.01, 6, P.black);
        break;
      }
      // a turned-up brim, peaked in front, and one long feather
      loft(g, [{ y: 1.46, rx: 0.24, rz: 0.24, c: shade(band, 0.8) }, { y: 1.53, rx: 0.268, rz: 0.29, cz: 0.02, c: light(band, 0.12) }, { y: 1.535, rx: 0.25, rz: 0.27, cz: 0.02, c: shade(band, 0.7) }], { n: 16, lift: (t, j) => (j ? -0.03 * Math.cos(t) + 0.03 : 0) });
      feather(g, 0.2, 1.52, 0.02, 0.44, 0.22, -0.44, hex(H?.f || '#c8382c'));
      break;
    case 'tall':
      brim(g, 1.5, 0.19, 0.385, c, { dip: 0.012, front: 0.74, back: 1.0 });
      crown(1.5, 0.205, 0.172, 0.42, 0.012); bandOn(g, 1.52, 0.075, 0.208, 0.2, light(band, 0.1));
      g.shine(1).box(0, 1.56, 0.206, 0.1, 0.085, 0.018, P.silver).shine(0); g.box(0, 1.56, 0.217, 0.055, 0.045, 0.006, P.black);
      break;
    default:
      // the hunter's slouch hat: broad, turned up on one side and pinned
      brim(g, 1.5, 0.19, 0.41, c, { dip: 0.025, curl: 0.085, front: 0.7, back: 0.96 });
      crown(1.5, 0.208, 0.175, 0.25, 0.05); bandOn(g, 1.52, 0.055, 0.21, 0.203, band);
      g.shine(0.9).ball(-0.2, 1.555, 0.07, 0.026, P.silver, { detail: 0 }).shine(0);
      feather(g, -0.205, 1.54, 0.03, 0.2, -0.06, -0.22, mix(P.bone, band, 0.2));
      roll = 0.05;
  }
  tip(g, from, -lean, roll, 1.5, -0.12);
  if (shape !== 'hood') for (let o = from * STRIDE; o < g.n; o += STRIDE) { g.v[o + 1] += 0.012; g.v[o + 2] -= 0.018; }
  return g;
}

// ── limbs, capes ─────────────────────────────────────────────────────

/**
 * Limbs, drawn apart from the body so they can swing as the heir walks. Each
 * hangs from its pivot (shoulder or hip) at the origin. An arm is its sleeve
 * (in the dye) and a hand (in the look's skin); a leg is its boot.
 * @param {'witch'|'hunter'} f @param {'arm'|'sleeve'|'hand'|'leg'} part
 * @param {number} [look] for the hand @param {number} [dye] for the sleeve @param {string} [boot] boots' key
 */
export function limb(f, part, look = 0, dye = FACTION_DYE[f], boot = '', g = new Geo()) {
  g.seed = f === 'witch' ? 13 : 23;
  const D = DYES[dye] || DYES[FACTION_DYE[f]], L = lookOf(f, look);
  if (part === 'arm' || part === 'sleeve') {
    if (f === 'witch') {
      // a bell sleeve, lined
      const c = shade(hex(D.b), 1.12), t = mix(P.gold, c, 0.15);
      loft(g, [{ y: -0.4, rx: 0.12, rz: 0.13, cz: 0.02, c: t }, { y: -0.365, rx: 0.113, rz: 0.123, cz: 0.022, c: t }, { y: -0.36, rx: 0.112, rz: 0.122, cz: 0.022, c: shade(c, 0.9) }, { y: -0.2, rx: 0.07, rz: 0.075, cz: 0.012, c }, { y: 0, rx: 0.076, rz: 0.08, c: light(c, 0.06) }, { y: 0.055, rx: 0.04, c }], { n: 12, top: true, lift: (a, j) => (j < 3 ? 0.035 * Math.cos(a) : 0), sway: (j) => (j < 3 ? 0.25 : 0) });
      loft(g, [{ y: -0.385, rx: 0.108, rz: 0.118, cz: 0.022, c: shade(hex(L.band), 0.75) }, { y: -0.22, rx: 0.05, cz: 0.012, c: shade(c, 0.35) }], { n: 10, lift: (a, j) => (j ? 0 : 0.035 * Math.cos(a)) });
    } else {
      const c = shade(hex(D.a), 1.14), k = shade(hex(D.b), 1.1);
      loft(g, [{ y: -0.36, rx: 0.06, cz: 0.03, c: shade(c, 0.85) }, { y: -0.2, rx: 0.068, cz: 0.014, c }, { y: -0.02, rx: 0.083, rz: 0.088, c: light(c, 0.06) }, { y: 0.055, rx: 0.045, c }], { n: 10, top: true });
      // the cuff turned back, two buttons on it; a leather glove under it
      loft(g, [{ y: -0.375, rx: 0.08, cz: 0.032, c: shade(k, 0.8) }, { y: -0.27, rx: 0.092, cz: 0.022, c: light(k, 0.14) }, { y: -0.268, rx: 0.07, cz: 0.022, c: shade(k, 0.6) }], { n: 10 });
      g.shine(0.9); for (const y of [-0.3, -0.345]) g.ball(0.086, y, 0.03, 0.012, P.silver, { detail: 0 }); g.shine(0);
      loft(g, [{ y: -0.43, rx: 0.046, cz: 0.036, c: P.leather }, { y: -0.36, rx: 0.056, cz: 0.032, c: P.strap }], { n: 8 });
    }
  }
  if (part === 'arm' || part === 'hand') {
    const s = hex(L.skin);
    g.ball(0, -0.445, 0.04, 0.055, s, { sx: 0.8, sy: 1.15 }); g.limb([0, -0.43, 0.075], [0.0, -0.475, 0.1], 0.02, 0.014, 5, s);
  }
  if (part !== 'leg') return g;
  const B = boot ? BOOT_LOOK[boot] : null;
  /** foot: sole, heel and a rounded toe, from an ankle at (0, y, z) */
  const foot = (y, z, len, w, c, curl = 0) => {
    loft(g, [{ y, rx: w * 1.06, rz: len * 1.03, cz: z, c: shade(c, 0.45) }, { y: y + 0.024, rx: w * 1.06, rz: len * 1.03, cz: z, c: shade(c, 0.5) }, { y: y + 0.026, rx: w, rz: len, cz: z, c: shade(c, 0.9) }, { y: y + 0.075, rx: w * 0.94, rz: len * 0.86, cz: z - 0.012, c }, { y: y + 0.12, rx: w * 0.72, rz: len * 0.5, cz: z - len * 0.36, c: light(c, 0.08) }], { n: 12, top: true, bottom: true, lift: (a) => curl * Math.max(0, Math.cos(a)) ** 3 });
  };
  if (f === 'hunter') {
    const c = B ? shade(hex(B.c), 1.1) : P.boots, cuff = B ? hex(B.cuff) : P.leather;
    loft(g, [{ y: -0.2, rx: 0.074, rz: 0.08, c: shade(P.trousers, 0.8) }, { y: 0.02, rx: 0.1, rz: 0.108, c: P.trousers }], { n: 10, top: true });
    loft(g, [{ y: -0.45, rx: 0.062, rz: 0.075, c: shade(c, 0.85) }, { y: -0.32, rx: 0.076, rz: 0.084, c }, { y: -0.17, rx: 0.086, rz: 0.094, c }], { n: 10 });
    loft(g, [{ y: -0.22, rx: 0.097, rz: 0.105, c: shade(cuff, 0.85) }, { y: -0.135, rx: 0.108, rz: 0.118, c: light(cuff, 0.1) }, { y: -0.133, rx: 0.08, rz: 0.088, c: shade(cuff, 0.5) }], { n: 10, lift: (a) => 0.02 * Math.cos(a) });
    foot(-0.5, 0.05, 0.145, 0.078, c);
    g.shine(0.8).box(0.066, -0.4, 0.045, 0.02, 0.035, 0.035, P.silver).shine(0); g.box(0, -0.4, 0.012, 0.14, 0.022, 0.16, shade(c, 0.6));
    if (B?.plate) { const s = hex(B.plate); g.shine(1); loft(g, [{ y: -0.42, rx: 0.074, rz: 0.092, c: shade(s, 0.8) }, { y: -0.28, rx: 0.086, rz: 0.108, c: s }, { y: -0.13, rx: 0.1, rz: 0.13, c: light(s, 0.2) }], { n: 6, a0: -1.1, a1: 1.1 }); g.ball(0, -0.44, 0.13, 0.07, s, { sy: 0.6 }); g.shine(0); }
  } else {
    // a pointed boot that curls at the toe, tall enough to show under the hem
    const c = B ? shade(hex(B.c), 1.15) : hex('#3a2b42'), cuff = B ? hex(B.cuff) : P.gold;
    foot(0, 0.09, 0.165, 0.066, c, 0.05);
    loft(g, [{ y: 0.06, rx: 0.06, rz: 0.072, cz: 0.015, c }, { y: 0.24, rx: 0.068, rz: 0.076, cz: 0.01, c }], { n: 9 });
    loft(g, [{ y: 0.21, rx: 0.076, rz: 0.086, cz: 0.01, c: shade(cuff, 0.85) }, { y: 0.26, rx: 0.082, rz: 0.092, cz: 0.01, c: cuff }], { n: 9 });
    g.shine(0.9).box(0, 0.1, 0.11, 0.055, 0.035, 0.02, cuff).shine(0);
  }
  return g;
}

/** A cape, hung from the neck at the origin; the scene swings it as the heir moves. @param {'witch'|'hunter'} f @param {number} dye @param {number} [look] */
export function cape(f, dye, look = 0, g = new Geo()) {
  const D = DYES[dye] || DYES[FACTION_DYE[f]], w = f === 'witch';
  const c = w ? shade(hex(D.a), 1.02) : shade(hex(D.b), 1.05), lining = w ? shade(hex(lookOf(f, look).band), 0.6) : shade(hex(D.a), 0.8);
  const len = w ? 0.82 : 0.84, N = 10, M = 5;
  const at = (i, j, d) => {
    const u = (i / N) * 2 - 1, v = j / M, half = (w ? 0.2 : 0.21) + v * (w ? 0.2 : 0.17);
    const fold = 0.032 * v * Math.cos(u * 9.4);
    return { p: [u * half, -v * len + (j === M ? (w ? (i % 2 ? 0.05 : -0.02) : 0.012 * Math.cos(u * 9.4)) : 0), -0.1 * (1 - u * u) * (1 - v * 0.5) - fold - 0.02 + d], c: shade(d ? lining : j === M ? light(c, 0.22) : c, 0.86 + 0.2 * (0.5 + 0.5 * Math.cos(u * 9.4))), s: v * v * 0.75 };
  };
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) {
    const A = at(i, j + 1, 0), B = at(i + 1, j + 1, 0), C = at(i + 1, j, 0), E = at(i, j, 0);
    face(g, B, A, E); face(g, B, E, C);
    const a = at(i, j + 1, 0.008), b = at(i + 1, j + 1, 0.008), d = at(i + 1, j, 0.008), e = at(i, j, 0.008);
    face(g, a, b, d); face(g, a, d, e);
  }
  return g;
}

// ── weapons ──────────────────────────────────────────────────────────

/** How each weapon is held: its kind decides the pose (scene.js). */
export const WEAPON_MESH = {
  hawthorn_wand: 'wand', rowan_rod: 'wand', thunderstone_rod: 'wand',
  blackthorn_staff: 'staff', crowfeather_staff: 'staff', moonshard_scepter: 'staff',
  bone_sickle: 'sickle', hexed_sickle: 'sickle', hagbone_reaper: 'sickle',
  hand_crossbow: 'crossbow', heavy_crossbow: 'crossbow', twinshot_crossbow: 'crossbow', moonsilver_repeater: 'crossbow', skyiron_arbalest: 'crossbow',
  silvered_saber: 'saber', wolfsbane_blade: 'saber', boar_spear: 'saber', saints_greatsword: 'saber',
};

/** A weapon as it looks in the hand; the origin is the grip. @param {string} key a weapon, or just a kind */
export function weapon(key) {
  const g = new Geo();
  g.seed = 31;
  const kind = WEAPON_MESH[/** @type {keyof typeof WEAPON_MESH} */ (key)] || key;
  switch (kind) {
    case 'wand': {
      const w = key === 'rowan_rod' ? hex('#8a4a34') : key === 'thunderstone_rod' ? hex('#4d5364') : P.wood, gem = key === 'rowan_rod' ? hex('#ff6a5a') : key === 'thunderstone_rod' ? P.storm : P.violet;
      g.limb([0, -0.12, 0], [0.012, 0.18, 0.01], 0.034, 0.03, 7, P.leatherDark);
      g.limb([0.012, 0.18, 0.01], [-0.02, 0.42, 0], 0.028, 0.024, 7, w); g.limb([-0.02, 0.42, 0], [0.01, 0.62, 0.01], 0.025, 0.02, 7, light(w, 0.08));
      g.shine(0.9).cyl(0.01, 0.165, 0.01, 0.037, 0.037, 0.03, 8, P.gold).shine(0);
      // three twigs close on the stone
      for (let i = 0; i < 3; i++) { const t = i * 2.094, x = Math.sin(t), z = Math.cos(t); g.limb([0.01 + x * 0.012, 0.6, 0.01 + z * 0.012], [0.01 + x * 0.075, 0.7, 0.01 + z * 0.075], 0.014, 0.011, 4, w); g.limb([0.01 + x * 0.075, 0.7, 0.01 + z * 0.075], [0.01 + x * 0.045, 0.8, 0.01 + z * 0.045], 0.011, 0.003, 4, w); }
      g.glow(1).cyl(0.01, 0.71, 0.01, 0.045, 0, 0.1, 6, light(gem, 0.25)).cyl(0.01, 0.71, 0.01, 0.045, 0, -0.07, 6, gem).glow(0);
      if (key === 'rowan_rod') for (const [x, y, z] of [[0.04, 0.5, 0.02], [-0.035, 0.46, 0.025], [0.02, 0.54, -0.035]]) g.ball(x, y, z, 0.024, P.berry, { detail: 0 });
      if (key === 'thunderstone_rod') { g.shine(1); for (const y of [0.28, 0.4, 0.52]) g.cyl(0, y, 0, 0.034, 0.034, 0.022, 7, P.silver); g.shine(0); }
      break;
    }
    case 'staff': {
      const w = key === 'moonshard_scepter' ? hex('#6b7690') : key === 'crowfeather_staff' ? hex('#33283a') : hex('#4a3426');
      if (key === 'moonshard_scepter') g.shine(0.8);
      g.limb([0, -0.66, 0], [0.02, -0.1, 0.01], 0.028, 0.034, 7, shade(w, 0.85)); g.limb([0.02, -0.1, 0.01], [-0.015, 0.42, 0], 0.034, 0.032, 7, w); g.limb([-0.015, 0.42, 0], [0, 0.82, 0], 0.032, 0.036, 7, light(w, 0.08));
      g.shine(0); g.limb([0.02, -0.12, 0.01], [0.012, 0.1, 0.008], 0.042, 0.042, 8, P.strap);
      if (key === 'moonshard_scepter') {
        g.shine(1); for (let i = 0; i < 8; i++) { const q = (k) => { const t = -0.75 + (k / 8) * 4.64; return [Math.cos(t) * 0.15, 1.0 + Math.sin(t) * -0.15, 0]; }; const s = Math.sin(((i + 0.5) / 8) * Math.PI); g.limb(q(i), q(i + 1), 0.012 + 0.022 * s, 0.012 + 0.022 * Math.sin(((i + 1) / 8) * Math.PI), 6, P.silver); } g.shine(0);
        g.glow(1).cyl(0, 1.0, 0, 0.06, 0, 0.16, 6, light(P.moon, 0.4)).cyl(0, 1.0, 0, 0.06, 0, -0.12, 6, P.moon).glow(0);
      } else {
        for (const s of [-1, 1]) { g.limb([0, 0.8, 0], [s * 0.12, 0.92, 0], 0.03, 0.024, 6, w); g.limb([s * 0.12, 0.92, 0], [s * 0.09, 1.1, 0.02], 0.024, 0.006, 6, w); }
        g.limb([0, 0.8, 0], [0, 0.94, -0.1], 0.026, 0.01, 5, w);
        g.glow(1).ball(0, 0.985, 0, 0.078, key === 'crowfeather_staff' ? P.violet : hex('#b8f28a')).glow(0);
        if (key === 'crowfeather_staff') for (const [x, z, l] of [[-0.06, 0.04, 0.34], [0.05, 0.05, 0.3], [0.0, -0.06, 0.38]]) g.quad([x - 0.03, 0.78, z], [x + 0.03, 0.78, z], [x * 2.2 + 0.012, 0.78 - l, z * 2.4], [x * 2.2 - 0.012, 0.78 - l, z * 2.4], hex('#1d1826'));
        else for (const [y, s] of [[0.3, 1], [0.5, -1], [0.66, 1], [-0.3, -1]]) g.limb([0, y, 0], [s * 0.075, y + 0.055, 0.02], 0.018, 0.002, 4, light(w, 0.1));
      }
      break;
    }
    case 'sickle': {
      const reap = key === 'hagbone_reaper', hexed = key === 'hexed_sickle', L = reap ? 0.62 : 0.22, R = reap ? 0.34 : 0.23;
      const blade = hexed ? hex('#6a5a8a') : P.bone;
      g.limb([0, reap ? -0.5 : -0.17, 0], [0, L, 0], 0.03, 0.028, 7, reap ? P.bone : hexed ? P.darkwood : P.wood); g.limb([0, -0.1, 0], [0, 0.08, 0], 0.036, 0.036, 8, P.leatherDark);
      if (hexed) g.shine(0.9);
      // a tapering crescent, thick at the back and keen inside
      const N = 9, at = (k, w) => { const t = -0.5 + (k / N) * (reap ? 2.5 : 3.3), r = R + w * 0.055 * Math.sin(Math.min(1, 0.25 + (k / N)) * Math.PI) ** 0.7 * (1 - k / N * 0.7); return [Math.sin(t) * r + 0.02, L + R * 0.9 - Math.cos(t) * r * -1 - R * 1.85 + 0.02, 0]; };
      for (let i = 0; i < N; i++) { const a = at(i, -1), b = at(i + 1, -1), c = at(i + 1, 1), d = at(i, 1); for (const z of [-0.014, 0.014]) { const q = (p) => [p[0], p[1], z]; if (z > 0) g.quad(q(a), q(b), q(c), q(d), blade); else g.quad(q(d), q(c), q(b), q(a), shade(blade, 0.85)); } g.quad([d[0], d[1], 0.014], [c[0], c[1], 0.014], [c[0], c[1], -0.014], [d[0], d[1], -0.014], light(blade, 0.3)); }
      g.shine(0);
      if (hexed) { g.glow(1); for (const k of [2, 4, 6]) { const p = at(k, 0); g.ball(p[0], p[1], 0, 0.021, P.violet, { detail: 0 }); } g.glow(0); }
      if (reap) { g.ball(0, L - 0.03, 0.02, 0.06, P.bone); for (const s of [-1, 1]) g.ball(s * 0.024, L - 0.02, 0.068, 0.014, P.black, { detail: 0 }); }
      break;
    }
    case 'crossbow': {
      const heavy = key === 'heavy_crossbow' || key === 'skyiron_arbalest', silver = key === 'moonsilver_repeater', sky = key === 'skyiron_arbalest';
      const w = silver ? hex('#4c4456') : heavy ? P.darkwood : P.wood, S = heavy ? 0.4 : 0.32, metal = silver ? P.silver : sky ? hex('#8fa8d0') : P.steel, bow = silver || sky ? metal : heavy ? P.iron : P.darkwood;
      g.box(0, 0, 0.16, 0.06, 0.07, 0.56, w); g.box(0, -0.03, -0.17, 0.05, 0.12, 0.16, shade(w, 0.85)); g.box(0, -0.08, 0.03, 0.03, 0.1, 0.05, P.leatherDark); g.box(0, 0.04, 0.16, 0.035, 0.012, 0.52, light(w, 0.18));
      if (silver || sky || heavy) g.shine(0.9);
      for (const s of [-1, 1]) { g.limb([0, 0.015, 0.4], [s * S * 0.62, 0.015, 0.37], 0.032, 0.026, 6, bow); g.limb([s * S * 0.62, 0.015, 0.37], [s * S, 0.02, 0.25], 0.026, 0.012, 6, bow); }
      g.shine(0);
      for (const s of [-1, 1]) g.limb([s * S, 0.02, 0.25], [0, 0.045, 0.06], 0.005, 0.005, 3, P.linen);
      g.shine(1).box(0, 0.02, 0.44, 0.09, 0.08, 0.03, metal);
      for (const x of key === 'twinshot_crossbow' ? [-0.02, 0.02] : [0]) { g.limb([x, 0.056, 0.06], [x, 0.056, 0.48], 0.009, 0.009, 4, P.linen); g.cyl(x, 0.056, 0.48, 0.02, 0, 0.001, 4, metal, { tipZ: 0.07 }); }
      if (silver) g.box(0, 0.1, 0.12, 0.05, 0.11, 0.12, metal);
      g.shine(0);
      if (sky) g.glow(1).ball(0, 0.03, 0.43, 0.022, P.storm, { detail: 0 }).glow(0);
      break;
    }
    case 'saber': {
      if (key === 'boar_spear') {
        g.limb([0, -0.55, 0], [0, 0.82, 0], 0.024, 0.024, 7, P.wood); g.limb([0, -0.08, 0], [0, 0.1, 0], 0.031, 0.031, 8, P.strap);
        g.shine(1).box(0, 0.84, 0, 0.17, 0.025, 0.03, P.steel);
        for (const s of [-1, 1]) for (const z of [-1, 1]) { const A = [0, 0.86, z * 0.02], B = [s * 0.055, 0.95, 0], C = [0, 1.2, 0]; if (s * z > 0) g.tri(A, B, C, P.silver); else g.tri(B, A, C, shade(P.silver, 0.85)); }
        g.shine(0);
        break;
      }
      const great = key === 'saints_greatsword', wolf = key === 'wolfsbane_blade', L = great ? 1.08 : 0.86, W = great ? 0.048 : 0.036, bend = great ? 0 : 0.07;
      const steel = wolf ? hex('#b9c7dc') : P.silver;
      g.limb([0, -0.14, 0], [0, 0.05, 0], 0.025, 0.027, 7, P.leatherDark); g.shine(1).ball(0, -0.16, 0, 0.036, P.gold);
      g.box(0, 0.07, 0, great ? 0.32 : 0.2, 0.03, 0.045, P.gold); for (const s of [-1, 1]) g.ball(s * (great ? 0.16 : 0.1), 0.07, 0, 0.026, P.gold, { detail: 0 });
      // a blade with a ridge, curving back a little toward the point
      const M = 6, at = (k) => { const t = k / M; return [bend * t * t, 0.085 + (L - 0.085) * t, W * (1 - t * 0.35)]; };
      for (let i = 0; i < M; i++) {
        const [x0, y0, w0] = at(i), [x1, y1, w1] = at(i + 1), e = i === M - 1 ? 0 : w1;
        for (const z of [-1, 1]) for (const s of [-1, 1]) {
          const a = [x0, y0, z * 0.012], b = [x0 + s * w0, y0, 0], c = [x1 + s * e, y1, 0], d = [x1, y1, z * 0.01], col = s > 0 ? light(steel, 0.25) : shade(steel, 0.86);
          if (s * z > 0) g.quad(a, b, c, d, col); else g.quad(b, a, d, c, col);
        }
      }
      g.shine(0);
      if (wolf) { g.glow(1); for (const y of [0.24, 0.38, 0.52]) g.ball(0.01, y, 0, 0.016, hex('#a78bff'), { detail: 0 }); g.glow(0); }
      if (great) g.glow(1).ball(0, 0.07, 0.022, 0.024, hex('#ffe08a'), { detail: 0 }).glow(0);
      break;
    }
  }
  return g;
}

/** An heir as the sun sees them: a plain shape for the shadow map, which could not show more. @param {'witch'|'hunter'} f @param {boolean} hood */
export function shadowBody(f, hood = false) {
  const g = new Geo(), c = [0, 0, 0], w = f === 'witch', o = { n: 9 };
  loft(g, w ? [{ y: 0, rx: 0.46, c }, { y: 0.62, rx: 0.27, c }, { y: 0.92, rx: 0.36, c }, { y: 1.18, rx: 0.16, c }, { y: 1.4, rx: 0.21, c }, { y: 1.58, rx: 0.14, c }] : [{ y: 0.26, rx: 0.39, c }, { y: 0.72, rx: 0.25, c }, { y: 0.97, rx: 0.36, c }, { y: 1.2, rx: 0.14, c }, { y: 1.4, rx: 0.21, c }, { y: 1.58, rx: 0.14, c }], o);
  if (!w) for (const s of [-1, 1]) g.limb([s * 0.12, 0, 0.03], [s * 0.12, 0.5, 0], 0.08, 0.1, 5, c);
  if (!hood) {
    const from = count(g);
    loft(g, [{ y: 1.5, rx: 0.4, c }, { y: 1.52, rx: 0.2, c }, { y: w ? 1.82 : 1.74, rx: w ? 0.12 : 0.17, c }, { y: w ? 2.05 : 1.76, rx: 0.02, cz: w ? -0.12 : 0, c }], o);
    tip(g, from, -0.34, 0, 1.5, -0.12);
  }
  return g;
}

/** A whole heir standing still, for whoever is only a likeness (illusions, revenants). @param {'witch'|'hunter'} f */
export function likeness(f) {
  const g = new Geo(), d = FACTION_DYE[f];
  if (f === 'witch') witchGarb(d, 0, g); else hunterGarb(d, 0, g);
  head(f, 0, g); hat(f, '', 0, g);
  const put = (part, x, y, z, rx, rz) => {
    const from = count(g); part();
    tip(g, from, rx, rz, 0);
    for (let o = from * STRIDE; o < g.n; o += STRIDE) { g.v[o] += x; g.v[o + 1] += y; g.v[o + 2] += z; }
  };
  const ax = f === 'hunter' ? 0.3 : 0.27;
  for (const s of [-1, 1]) {
    put(() => limb(f, 'arm', 0, d, '', g), s * ax, 1.13, 0.02, s > 0 ? -0.5 : 0, s * 0.16);
    put(() => limb(f, 'leg', 0, d, '', g), s * 0.12, f === 'hunter' ? 0.5 : 0, 0, 0, 0);
  }
  put(() => cape(f, d, 0, g), 0, 1.16, -0.14, f === 'witch' ? 0.3 : 0.14, 0);
  return g;
}

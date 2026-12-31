// @ts-check
// The creatures an heir meets most, remade (rev18) with bodies in place of
// stacked boxes: the gorbs, the wolves and the black dog, the hedge boar, the
// bear, the skeleton, the ghoul and the barrow wight. The rest are still in
// models.js. Sizes match the table in bodies.js.
import { hex, shade, mix, STRIDE } from './geo.js';
import { loft, face, tip, light, off } from './heroes.js';

const TAU = Math.PI * 2;
const C = {
  gorb: hex('#76a53a'), gorbDark: hex('#476a25'), belly: hex('#c3da80'), bone: hex('#eadfc4'), white: hex('#fff6d8'), pupil: hex('#1a1410'), mouth: hex('#4a1a1c'), gum: hex('#a8484a'),
  wart: hex('#94bd4e'), wood: hex('#7a5638'), rag: hex('#7d2b29'), leather: hex('#5a3d28'), ember: hex('#ff8a3c'), iron: hex('#5d6472'), rust: hex('#b0683a'), black: hex('#141017'), glow: hex('#9ff6ff'),
};
/** What this file draws. */
export const FINER = new Set(['gorblet', 'gorb', 'gorb_shaman', 'gorb_brute', 'ashwolf', 'frost_wolf', 'black_shuck', 'bristleback', 'bear', 'skeleton', 'ghoul', 'barrow_wight']);

/**
 * A skin over rings that run along z, back to front: four-legged bodies,
 * snouts, tails. Angle 0 is the spine, half a turn the belly.
 * @param {any} g @param {{z:number, y:number, rx:number, ry?:number, c:number[]}[]} rings
 * @param {{ n?:number, paint?:(a:number, j:number, c:number[])=>number[], bump?:(a:number, j:number)=>number }} [o]
 */
function hull(g, rings, o = {}) {
  const { n = 10, paint, bump } = o;
  const rows = rings.map((r, j) => Array.from({ length: n + 1 }, (_, i) => {
    const a = (i / n) * TAU, k = bump ? bump(a, j) : 1;
    return { p: [Math.sin(a) * r.rx * k, r.y + Math.cos(a) * (r.ry ?? r.rx) * k, r.z], c: paint ? paint(a, j, r.c) : r.c, s: g.sway < 0 ? g.sway : 0 };
  }));
  for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < n; i++) {
    const A = rows[j][i], B = rows[j][i + 1], D = rows[j + 1][i + 1], E = rows[j + 1][i];
    face(g, B, A, E); face(g, B, E, D);
  }
  for (const [row, front] of /** @type {[any[], boolean][]} */ ([[rows[0], false], [rows[rows.length - 1], true]])) {
    const m = { p: [0, 0, row[0].p[2]], c: row[0].c, s: row[0].s };
    for (let i = 0; i < n; i++) { m.p[0] += row[i].p[0] / n; m.p[1] += row[i].p[1] / n; }
    for (let i = 0; i < n; i++) if (front) face(g, m, row[i + 1], row[i]); else face(g, m, row[i], row[i + 1]);
  }
}
/** belly lighter, spine darker */
const pelt = (belly) => (a, _j, c) => { const k = 0.5 - 0.5 * Math.cos(a); return mix(shade(c, 0.9 + 0.1 * k), belly, Math.max(0, k - 0.6) * 1.8); };

/** A round eye with a slit or a dot in it, looking along +z. */
function eye(g, x, y, z, r, white, slit = false) {
  g.ball(x, y, z, r, white, { sz: 0.7, vary: 0 });
  g.ball(x * 0.96, y - r * 0.06, z + r * 0.48, r * 0.5, C.pupil, { detail: 0, sx: slit ? 0.55 : 1, sy: 1.15, sz: 0.55, vary: 0 });
  g.glow(1).ball(x * 0.96 + r * 0.16, y + r * 0.2, z + r * 0.72, r * 0.14, [1, 1, 1], { detail: 0, vary: 0 }).glow(0);
}

/**
 * A gorb: all mouth and belly, on two flat feet.
 * @param {any} g @param {number} s its size @param {number[]} skin
 * @param {{ arms?:boolean, warts?:number, ears?:number, tusks?:boolean, eyes?:boolean, horns?:number }} o
 */
function gorb(g, s, skin, { arms = true, warts = 6, ears = 1, tusks = false, eyes = true, horns = 0 }) {
  const dark = mix(skin, C.gorbDark, 0.55);
  const S = (v) => v * s;
  loft(g, [
    { y: S(0.1), rx: S(0.5), rz: S(0.46), c: dark }, { y: S(0.24), rx: S(0.68), rz: S(0.64), c: shade(skin, 0.85) }, { y: S(0.52), rx: S(0.75), rz: S(0.71), c: skin }, { y: S(0.86), rx: S(0.68), rz: S(0.62), cz: S(-0.01), c: skin },
    { y: S(1.14), rx: S(0.5), rz: S(0.44), cz: S(-0.03), c: light(skin, 0.08) }, { y: S(1.32), rx: S(0.26), rz: S(0.23), cz: S(-0.05), c: light(skin, 0.12) },
  ], { n: 16, top: true, bottom: true, paint: (a, j, c) => (j < 3 && off(a) < 0.62 ? mix(C.belly, skin, off(a) < 0.45 ? 0 : 0.5) : c) });
  // the mouth: a dark grin from ear to ear, a lip over it and teeth in it
  const ring = (a, y, out) => [Math.sin(a) * S(0.72 + out) * (1 - (y - 0.62) * 0.35), S(y), Math.cos(a) * S(0.68 + out) * (1 - (y - 0.62) * 0.35)];
  const M = 10, W = 0.78, sm = (a) => 0.05 * (a / W) ** 2 * 2.2;
  for (let i = 0; i < M; i++) {
    const a = -W + (i / M) * 2 * W, b = -W + ((i + 1) / M) * 2 * W, gape = (t) => 0.105 * Math.cos((t / W) * 1.5);
    g.quad(ring(a, 0.72 + sm(a) - gape(a), 0.022), ring(b, 0.72 + sm(b) - gape(b), 0.022), ring(b, 0.72 + sm(b) + gape(b) * 0.55, 0.026), ring(a, 0.72 + sm(a) + gape(a) * 0.55, 0.026), i > 2 && i < 7 ? C.gum : C.mouth);
    const la = ring(a, 0.79 + sm(a), 0.04), lb = ring(b, 0.79 + sm(b), 0.04); g.limb(la, lb, S(0.045), S(0.045), 5, light(skin, 0.06), { caps: false });
  }
  for (let i = 0; i < 6; i++) { const a = -0.55 + i * 0.22, p = ring(a, 0.755 + sm(a), 0.03); g.cyl(p[0], p[1], p[2], S(0.036), 0, S(-0.09 - (i % 2) * 0.03), 4, C.bone); }
  if (tusks) for (const k of [-1, 1]) { const p = ring(k * 0.5, 0.64, 0.05); g.limb(p, [p[0] * 1.08, p[1] + S(0.24), p[2] + S(0.05)], S(0.055), S(0.004), 6, C.bone); }
  if (eyes) for (const k of [-1, 1]) {
    // set in sockets that bulge from the top of the head
    g.ball(k * S(0.21), S(1.14), S(0.3), S(0.19), light(skin, 0.05)); eye(g, k * S(0.215), S(1.15), S(0.39), S(0.145), C.white, true);
    g.limb([k * S(0.05), S(1.23), S(0.5)], [k * S(0.36), S(1.33), S(0.41)], S(0.04), S(0.03), 5, dark);
  }
  g.ball(S(-0.035), S(0.98), S(0.585), S(0.024), C.mouth, { detail: 0 }); g.ball(S(0.035), S(0.98), S(0.585), S(0.024), C.mouth, { detail: 0 });
  for (const k of [-1, 1]) {
    if (ears) { const L = S(0.42 * ears), A = [k * S(0.44), S(1.1), S(-0.02)], B = [k * S(0.5), S(0.93), S(0.03)], T = [k * (S(0.5) + L), S(1.24), S(-0.12)], I = [k * S(0.53), S(1.03), S(0.05)]; const q = k > 0 ? [A, B, T] : [B, A, T]; g.tri(q[1], q[0], q[2], dark); g.quad(...(/** @type {[number[],number[],number[],number[]]} */ (k > 0 ? [B, T, A, I] : [T, B, I, A])), light(skin, 0.1)); }
    if (horns) g.limb([k * S(0.3), S(1.22), S(0.02)], [k * S(0.42), S(1.22 + horns), S(-0.06)], S(0.085), S(0.006), 6, C.bone);
    // feet, three toes each
    g.ball(k * S(0.32), S(0.09), S(0.24), S(0.2), dark, { sy: 0.5, sz: 1.35 });
    for (const t of [-0.1, 0, 0.1]) g.cyl(k * S(0.32) + S(t), S(0.045), S(0.47), S(0.035), 0, S(0.02), 4, C.bone, { tipZ: S(0.1) });
    if (arms) {
      const e = [k * S(0.95), S(0.5), S(0.12)], h = [k * S(0.86), S(0.22), S(0.36)];
      g.limb([k * S(0.62), S(0.84), S(0.06)], e, S(0.13), S(0.1), 7, skin); g.limb(e, h, S(0.105), S(0.125), 7, dark); g.ball(h[0], h[1], h[2], S(0.14), dark);
      for (const t of [-0.08, 0, 0.08]) g.limb([h[0] + S(t), h[1] - S(0.04), h[2] + S(0.09)], [h[0] + S(t) * 1.3, h[1] - S(0.12), h[2] + S(0.2)], S(0.035), S(0.003), 4, C.bone);
    }
  }
  for (let i = 0; i < warts; i++) { const a = 1.3 + (i / warts) * 3.7, y = 0.55 + ((i * 7) % 5) * 0.14, r = 0.72 - Math.max(0, y - 0.8) * 0.62; g.ball(Math.sin(a) * S(r), S(y), Math.cos(a) * S(r * 0.94), S(0.055 + (i % 3) * 0.018), light(mix(skin, C.wart, 0.6), 0.05), { detail: 0 }); }
}

/**
 * Wolves and the dog: deep chest, tucked belly, a ruff, a brush of a tail.
 * @param {any} g @param {{fur:number[], dark:number[], belly:number[], eye:number[]}} p @param {number} s size @param {boolean} [shag]
 */
function wolf(g, p, s, shag = false) {
  const S = (v) => v * s, fur = p.fur, skin = pelt(p.belly);
  hull(g, [
    { z: S(-0.66), y: S(0.66), rx: S(0.1), c: fur }, { z: S(-0.52), y: S(0.65), rx: S(0.21), ry: S(0.22), c: fur }, { z: S(-0.25), y: S(0.66), rx: S(0.21), ry: S(0.2), c: fur }, { z: S(0.05), y: S(0.65), rx: S(0.24), ry: S(0.26), c: fur },
    { z: S(0.32), y: S(0.68), rx: S(0.27), ry: S(0.31), c: p.dark }, { z: S(0.5), y: S(0.78), rx: S(0.23), ry: S(0.27), c: p.dark }, { z: S(0.68), y: S(0.92), rx: S(0.17), ry: S(0.19), c: fur },
  ], { n: 12, paint: skin });
  // the ruff and the hackles, in tufts
  for (let i = 0; i < 11; i++) { const a = (i / 11) * TAU, x = Math.sin(a), y = Math.cos(a); g.limb([x * S(0.18), S(0.86) + y * S(0.19), S(0.6)], [x * S(0.31), S(0.78) + y * S(0.33), S(0.3)], S(0.075), S(0.006), 4, i % 2 ? p.dark : shade(fur, 0.9)); }
  for (let i = 0; i < (shag ? 8 : 5); i++) g.limb([0, S(0.86 - i * 0.012), S(0.3 - i * 0.13)], [0, S(1.0 + (shag ? 0.08 : 0) - i * 0.02), S(0.12 - i * 0.14)], S(0.06), S(0.004), 4, p.dark);
  if (shag) for (const k of [-1, 1]) for (let i = 0; i < 5; i++) g.limb([k * S(0.2), S(0.62), S(0.35 - i * 0.2)], [k * S(0.25), S(0.36 + (i % 2) * 0.06), S(0.27 - i * 0.21)], S(0.075), S(0.006), 4, i % 2 ? p.dark : fur);
  // head: skull, muzzle, jaw, nose, teeth
  hull(g, [{ z: S(0.6), y: S(0.98), rx: S(0.15), ry: S(0.15), c: fur }, { z: S(0.76), y: S(1.0), rx: S(0.185), ry: S(0.17), c: fur }, { z: S(0.9), y: S(0.965), rx: S(0.145), ry: S(0.125), c: fur }, { z: S(0.98), y: S(0.925), rx: S(0.09), ry: S(0.08), c: p.dark }, { z: S(1.17), y: S(0.9), rx: S(0.062), ry: S(0.055), c: p.dark }], { n: 10, paint: skin });
  hull(g, [{ z: S(0.86), y: S(0.83), rx: S(0.075), ry: S(0.035), c: p.belly }, { z: S(1.11), y: S(0.8), rx: S(0.045), ry: S(0.022), c: p.belly }], { n: 7 });
  g.ball(0, S(0.93), S(1.18), S(0.042), C.black, { detail: 0 });
  for (const k of [-1, 1]) {
    for (const z of [1.0, 1.06, 1.12]) g.cyl(k * S(0.05), S(0.87), S(z), S(0.014), 0, S(-0.05), 3, C.bone);
    // ears, dark outside and pale within
    const A = [k * S(0.06), S(1.12), S(0.72)], B = [k * S(0.18), S(1.08), S(0.7)], T = [k * S(0.16), S(1.32), S(0.64)], F = [k * S(0.13), S(1.09), S(0.77)];
    g.tri(A, B, T, p.dark); g.tri(A, F, T, mix(p.belly, p.dark, 0.35)); g.tri(F, B, T, p.dark);
    g.glow(1).ball(k * S(0.092), S(1.03), S(0.9), S(0.036), p.eye, { sx: 1.2, sy: 0.75 }).glow(0);
    g.limb([k * S(0.035), S(1.055), S(0.885)], [k * S(0.165), S(1.09), S(0.82)], S(0.02), S(0.014), 4, p.dark);
    // forelegs straight, hind legs bent at the hock
    g.limb([k * S(0.17), S(0.62), S(0.36)], [k * S(0.18), S(0.32), S(0.33)], S(0.1), S(0.055), 7, p.dark); g.limb([k * S(0.18), S(0.32), S(0.33)], [k * S(0.18), S(0.06), S(0.37)], S(0.052), S(0.045), 6, shade(p.dark, 0.92));
    g.limb([k * S(0.16), S(0.68), S(-0.44)], [k * S(0.19), S(0.38), S(-0.34)], S(0.145), S(0.075), 7, fur); g.limb([k * S(0.19), S(0.38), S(-0.34)], [k * S(0.19), S(0.24), S(-0.52)], S(0.07), S(0.045), 6, p.dark); g.limb([k * S(0.19), S(0.24), S(-0.52)], [k * S(0.19), S(0.05), S(-0.46)], S(0.045), S(0.042), 6, p.dark);
    for (const z of [0.4, -0.42]) g.ball(k * S(0.185), S(0.045), S(z), S(0.07), p.dark, { sy: 0.6, sz: 1.35, detail: 0 });
  }
  g.limb([0, S(0.72), S(-0.6)], [0, S(0.68), S(-0.86)], S(0.06), S(0.11), 7, fur); g.limb([0, S(0.68), S(-0.86)], [0, S(0.5), S(-1.14)], S(0.11), S(0.012), 7, p.dark);
}

/** @param {any} g @param {string} type @returns {boolean} true when it drew this one */
export function finerMonster(g, type) {
  switch (type) {
    case 'gorblet': gorb(g, 0.62, light(C.gorb, 0.06), { arms: false, warts: 3, ears: 1.2, horns: 0.14 }); return true;
    case 'gorb': gorb(g, 0.98, C.gorb, { warts: 7 }); return true;
    case 'gorb_brute': {
      gorb(g, 1.55, shade(C.gorb, 0.86), { warts: 9, ears: 0.7, tusks: true, horns: 0.42 });
      // a belt of hide and a club he pulled up by the roots
      loft(g, [{ y: 0.52, rx: 1.17, rz: 1.11, c: C.leather }, { y: 0.66, rx: 1.185, rz: 1.12, c: light(C.leather, 0.1) }], { n: 16 });
      g.shine(0.8).ball(0, 0.58, 1.12, 0.12, C.iron, { sz: 0.4 }).shine(0);
      g.limb([1.33, 0.22, 0.42], [1.42, 0.98, 0.9], 0.09, 0.15, 7, C.wood); g.limb([1.42, 0.98, 0.9], [1.47, 1.42, 1.16], 0.16, 0.24, 8, shade(C.wood, 0.85));
      for (let i = 0; i < 6; i++) { const a = i * 1.05; g.limb([1.45 + Math.cos(a) * 0.14, 1.22 + Math.sin(a) * 0.1, 1.04], [1.45 + Math.cos(a) * 0.36, 1.26 + Math.sin(a) * 0.28, 1.06], 0.05, 0.004, 4, i % 2 ? C.bone : C.iron); }
      return true;
    }
    case 'gorb_shaman': {
      gorb(g, 0.92, shade(C.gorb, 0.88), { warts: 5, eyes: false, ears: 1.1 });
      // a skull for a mask, feathers in it; rags; a staff with a coal
      loft(g, [{ y: 0.86, rx: 0.2, rz: 0.16, cz: 0.44, c: shade(C.bone, 0.82) }, { y: 0.98, rx: 0.27, rz: 0.22, cz: 0.4, c: C.bone }, { y: 1.18, rx: 0.3, rz: 0.26, cz: 0.32, c: C.bone }, { y: 1.33, rx: 0.2, rz: 0.2, cz: 0.24, c: light(C.bone, 0.3) }], { n: 12, a0: -1.7, a1: 1.7, top: true });
      for (const k of [-1, 1]) {
        g.ball(k * 0.115, 1.11, 0.565, 0.072, C.black, { sz: 0.5 }); g.glow(1).ball(k * 0.115, 1.105, 0.598, 0.026, C.ember, { detail: 0 }).glow(0);
        g.limb([k * 0.24, 1.26, 0.34], [k * 0.42, 1.5, 0.28], 0.05, 0.005, 5, C.bone);
      }
      g.tri([-0.03, 0.97, 0.625], [0.03, 0.97, 0.625], [0, 1.05, 0.62], C.black);
      for (const [x, l, c] of [[-0.12, 0.42, '#c8382c'], [0, 0.55, '#d9b45c'], [0.12, 0.42, '#c8382c']]) { const X = /** @type {number} */ (x), L = /** @type {number} */ (l); g.quad([X - 0.03, 1.28, 0.2], [X + 0.03, 1.28, 0.2], [X * 2.4 + 0.045, 1.28 + L, -0.05], [X * 2.4 - 0.045, 1.28 + L, -0.05], hex(/** @type {string} */ (c))); }
      loft(g, [{ y: 0.1, rx: 0.72, rz: 0.68, c: C.rag }, { y: 0.36, rx: 0.71, rz: 0.67, c: light(C.rag, 0.08) }, { y: 0.46, rx: 0.71, rz: 0.665, c: C.leather }], { n: 18, lift: (a, j) => (j ? 0 : Math.round((a / TAU) * 18) % 2 ? 0.1 : 0) });
      for (let i = 0; i < 7; i++) { const a = -0.9 + i * 0.3; g.ball(Math.sin(a) * 0.73, 0.47, Math.cos(a) * 0.69, 0.04, i % 2 ? C.bone : C.ember, { detail: 0 }); }
      g.limb([0.82, 0, 0.36], [0.78, 1.2, 0.36], 0.04, 0.035, 6, C.wood); g.limb([0.78, 1.2, 0.36], [0.83, 1.72, 0.36], 0.035, 0.04, 6, C.wood);
      for (const k of [-1, 1]) g.limb([0.82, 1.68, 0.36], [0.82 + k * 0.13, 1.88, 0.36], 0.03, 0.006, 5, C.bone);
      g.glow(1).ball(0.825, 1.86, 0.36, 0.1, C.ember).glow(0);
      return true;
    }
    case 'ashwolf': wolf(g, { fur: hex('#77716c'), dark: hex('#4a4541'), belly: hex('#a59c92'), eye: C.ember }, 1); return true;
    case 'frost_wolf': wolf(g, { fur: hex('#dfeaf4'), dark: hex('#a9bfd4'), belly: hex('#ffffff'), eye: hex('#58c8ff') }, 1.04); return true;
    case 'black_shuck': wolf(g, { fur: hex('#2a2730'), dark: hex('#19171d'), belly: hex('#38333f'), eye: hex('#ffb347') }, 1.32, true); return true;
    case 'bristleback': {
      const hide = hex('#7a5442'), dark = hex('#46302a'), snout = hex('#c4937a');
      hull(g, [{ z: -0.74, y: 0.66, rx: 0.16, c: hide }, { z: -0.56, y: 0.66, rx: 0.36, ry: 0.36, c: hide }, { z: -0.2, y: 0.7, rx: 0.43, ry: 0.43, c: hide }, { z: 0.18, y: 0.76, rx: 0.46, ry: 0.49, c: shade(hide, 0.95) }, { z: 0.5, y: 0.72, rx: 0.37, ry: 0.41, c: shade(hide, 0.9) }, { z: 0.76, y: 0.65, rx: 0.26, ry: 0.28, c: hide }, { z: 0.96, y: 0.58, rx: 0.17, ry: 0.17, c: hide }, { z: 1.12, y: 0.55, rx: 0.13, ry: 0.13, c: snout }], { n: 14, paint: pelt(light(hide, 0.12)) });
      hull(g, [{ z: 1.1, y: 0.55, rx: 0.14, ry: 0.135, c: light(snout, 0.12) }, { z: 1.155, y: 0.55, rx: 0.135, ry: 0.13, c: light(snout, 0.12) }], { n: 9 });
      // a crest of bristles, high over the shoulders
      for (let i = 0; i < 11; i++) for (const k of [-1, 0, 1]) g.limb([k * 0.08, 1.12 - Math.abs(i - 3) * 0.022 - Math.abs(k) * 0.03, 0.5 - i * 0.11], [k * 0.17, 1.42 - Math.abs(i - 3) * 0.045 - Math.abs(k) * 0.08, 0.3 - i * 0.12], 0.045, 0.004, 4, k ? dark : light(dark, 0.14));
      for (const k of [-1, 1]) {
        g.ball(k * 0.045, 0.56, 1.16, 0.024, dark, { detail: 0 });
        g.limb([k * 0.13, 0.48, 1.0], [k * 0.24, 0.52, 1.12], 0.045, 0.034, 6, C.bone); g.limb([k * 0.24, 0.52, 1.12], [k * 0.25, 0.72, 1.17], 0.034, 0.003, 6, light(C.bone, 0.3));
        g.glow(1).ball(k * 0.17, 0.78, 0.885, 0.034, C.ember, { detail: 0 }).glow(0); g.limb([k * 0.09, 0.84, 0.9], [k * 0.23, 0.85, 0.82], 0.03, 0.02, 4, dark);
        g.tri([k * 0.12, 0.92, 0.66], [k * 0.27, 0.84, 0.64], [k * 0.31, 1.06, 0.55], dark); g.tri([k * 0.27, 0.84, 0.64], [k * 0.12, 0.92, 0.72], [k * 0.31, 1.06, 0.55], snout);
        for (const z of [0.4, -0.48]) { g.limb([k * 0.25, 0.5, z], [k * 0.26, 0.24, z + 0.02], 0.15, 0.075, 7, shade(hide, 0.85)); g.limb([k * 0.26, 0.24, z + 0.02], [k * 0.26, 0.07, z], 0.07, 0.055, 6, dark); g.cyl(k * 0.26, 0, z + 0.02, 0.072, 0.06, 0.08, 6, C.black); }
      }
      g.limb([0, 0.74, -0.72], [0.06, 0.6, -0.86], 0.03, 0.02, 5, dark); g.ball(0.07, 0.57, -0.88, 0.045, C.black, { detail: 0 });
      return true;
    }
    case 'bear': {
      const fur = hex('#75523a'), dark = hex('#4a3324'), tan = hex('#b08a66');
      hull(g, [{ z: -1.02, y: 0.92, rx: 0.36, c: fur }, { z: -0.8, y: 0.94, rx: 0.64, ry: 0.6, c: fur }, { z: -0.3, y: 1.0, rx: 0.72, ry: 0.68, c: fur }, { z: 0.2, y: 1.12, rx: 0.7, ry: 0.72, c: shade(fur, 0.95) }, { z: 0.6, y: 1.22, rx: 0.56, ry: 0.6, c: fur }, { z: 0.92, y: 1.36, rx: 0.42, ry: 0.42, c: fur }], { n: 14, paint: pelt(light(fur, 0.1)) });
      hull(g, [{ z: 0.84, y: 1.42, rx: 0.34, ry: 0.33, c: fur }, { z: 1.1, y: 1.48, rx: 0.385, ry: 0.36, c: light(fur, 0.05) }, { z: 1.32, y: 1.44, rx: 0.3, ry: 0.27, c: fur }, { z: 1.42, y: 1.36, rx: 0.19, ry: 0.17, c: tan }, { z: 1.68, y: 1.32, rx: 0.145, ry: 0.13, c: tan }], { n: 12, paint: pelt(tan) });
      g.ball(0, 1.4, 1.69, 0.075, C.black, { sx: 1.2, sy: 0.8 });
      for (const k of [-1, 1]) {
        g.ball(k * 0.3, 1.8, 1.05, 0.13, dark, { sz: 0.6 }); g.ball(k * 0.3, 1.79, 1.1, 0.08, tan, { detail: 0, sz: 0.5 }); g.ball(k * 0.155, 1.53, 1.37, 0.042, C.black, { detail: 0 });
        g.limb([k * 0.09, 1.6, 1.36], [k * 0.24, 1.62, 1.3], 0.03, 0.022, 4, dark);
        for (const z of [0.52, -0.62]) { g.limb([k * 0.42, 0.95, z], [k * 0.46, 0.4, z + 0.05], 0.3, 0.2, 8, fur); g.limb([k * 0.46, 0.4, z + 0.05], [k * 0.46, 0.12, z + 0.06], 0.2, 0.2, 8, dark); g.ball(k * 0.46, 0.1, z + 0.18, 0.22, dark, { sy: 0.5, sz: 1.2 }); for (const t of [-0.11, 0, 0.11]) g.cyl(k * 0.46 + t, 0.05, z + 0.4, 0.035, 0, 0.01, 4, C.bone, { tipZ: 0.13 }); }
      }
      g.ball(0, 1.02, -1.04, 0.14, dark, { detail: 0 });
      return true;
    }
    case 'skeleton': {
      const b = C.bone, d = shade(b, 0.8), rag = hex('#5b4a62');
      // shins and thighs with knuckled ends, a pelvis, a curved spine
      for (const k of [-1, 1]) {
        g.limb([k * 0.12, 0.8, 0], [k * 0.14, 0.44, 0.05], 0.036, 0.03, 6, b); g.ball(k * 0.14, 0.43, 0.055, 0.05, b, { detail: 0 }); g.limb([k * 0.14, 0.42, 0.05], [k * 0.13, 0.07, -0.01], 0.032, 0.026, 6, d); g.ball(k * 0.13, 0.04, 0.07, 0.06, b, { sy: 0.55, sz: 1.7, detail: 0 });
        g.ball(k * 0.1, 0.84, 0.0, 0.095, b, { sy: 0.8, sz: 0.7 });
      }
      for (let i = 0; i < 6; i++) g.ball(0, 0.86 + i * 0.09, -0.05 - Math.sin(i * 0.6) * 0.03, 0.045, i % 2 ? b : d, { detail: 0 });
      // the ribs, each a hoop open at the breast
      for (let r = 0; r < 4; r++) { const y = 1.0 + r * 0.095, R = 0.2 - Math.abs(r - 2) * 0.022; for (const k of [-1, 1]) { const q = (u) => { const a = Math.PI - u * 2.6; return [k * Math.sin(a) * R, y - u * 0.05, Math.cos(a) * R * 0.78]; }; for (let i = 0; i < 4; i++) g.limb(q(i / 4), q((i + 1) / 4), 0.021, 0.019, 4, i % 2 ? b : light(b, 0.1), { caps: false }); } }
      g.box(0, 1.14, 0.15, 0.045, 0.26, 0.025, b); g.limb([-0.24, 1.38, 0], [0.24, 1.38, 0], 0.03, 0.03, 6, b);
      // the skull, its jaw hung a little open
      g.ball(0, 1.62, 0, 0.18, light(b, 0.15), { sy: 1.0, sz: 1.1 }); g.box(0, 1.5, 0.1, 0.2, 0.09, 0.15, b); g.box(0, 1.425, 0.1, 0.17, 0.045, 0.15, d);
      for (const k of [-1, 1]) { g.ball(k * 0.072, 1.61, 0.165, 0.052, C.black, { sz: 0.6 }); g.glow(1).ball(k * 0.072, 1.605, 0.198, 0.017, C.ember, { detail: 0 }).glow(0); }
      g.tri([-0.022, 1.52, 0.196], [0.022, 1.52, 0.196], [0, 1.57, 0.196], C.black);
      for (let i = 0; i < 5; i++) g.box(-0.06 + i * 0.03, 1.462, 0.172, 0.02, 0.03, 0.012, light(b, 0.4));
      // a sword arm, a shield arm, the last of a tabard
      g.limb([0.25, 1.37, 0], [0.34, 1.1, 0.06], 0.032, 0.028, 6, b); g.ball(0.34, 1.09, 0.06, 0.042, b, { detail: 0 }); g.limb([0.34, 1.08, 0.06], [0.33, 0.98, 0.36], 0.028, 0.024, 6, d); g.ball(0.33, 0.98, 0.38, 0.05, b, { detail: 0 });
      g.shine(0.5).limb([0.33, 0.94, 0.33], [0.33, 1.02, 0.45], 0.02, 0.02, 5, C.leather); g.box(0.33, 1.03, 0.45, 0.16, 0.03, 0.04, C.iron);
      for (const k of [-1, 1]) { const T = [0.33, 1.6, 0.98]; g.tri(k > 0 ? [0.33, 1.05, 0.47] : [0.33 - 0.045, 1.04, 0.46], k > 0 ? [0.33 + 0.045, 1.04, 0.46] : [0.33, 1.05, 0.47], T, k > 0 ? light(C.rust, 0.15) : C.rust); } g.shine(0);
      g.limb([-0.25, 1.37, 0], [-0.35, 1.12, 0.06], 0.032, 0.028, 6, b); g.limb([-0.35, 1.12, 0.06], [-0.33, 1.02, 0.28], 0.028, 0.024, 6, d);
      const from = g.n / STRIDE; loft(g, [{ y: 0, rx: 0.3, c: shade(C.wood, 0.7) }, { y: 0.03, rx: 0.3, c: C.iron }, { y: 0.05, rx: 0.25, c: C.wood }, { y: 0.09, rx: 0.08, c: shade(C.wood, 0.9) }, { y: 0.13, rx: 0.05, c: C.iron }], { n: 12, top: true }); tip(g, from, Math.PI / 2 - 0.1, 0.12, 0);
      for (let o = from * STRIDE; o < g.n; o += STRIDE) { g.v[o] -= 0.36; g.v[o + 1] += 1.02; g.v[o + 2] += 0.3; }
      loft(g, [{ y: 0.52, rx: 0.2, rz: 0.15, c: shade(rag, 0.8) }, { y: 0.86, rx: 0.17, rz: 0.12, c: rag }], { n: 14, lift: (a, j) => (j ? 0 : Math.round((a / TAU) * 14) % 2 ? 0.1 : -0.03) });
      return true;
    }
    case 'ghoul': {
      const flesh = hex('#9aab92'), rot = hex('#5c6a58'), rag = hex('#4a4152');
      // bent double: the back is the highest part of it
      hull(g, [{ z: -0.22, y: 0.68, rx: 0.19, ry: 0.2, c: rot }, { z: -0.12, y: 0.86, rx: 0.25, ry: 0.27, c: flesh }, { z: 0.08, y: 1.08, rx: 0.31, ry: 0.29, c: flesh }, { z: 0.26, y: 1.16, rx: 0.26, ry: 0.24, c: flesh }, { z: 0.4, y: 1.17, rx: 0.13, ry: 0.13, c: flesh }], { n: 12, paint: pelt(rot) });
      for (let i = 0; i < 6; i++) g.limb([0, 0.96 + i * 0.085, -0.22 + i * 0.075], [0, 1.03 + i * 0.095, -0.31 + i * 0.08], 0.045, 0.006, 4, C.bone);
      g.ball(0, 1.24, 0.5, 0.19, light(flesh, 0.05), { sy: 0.95, sz: 1.15 }); g.ball(0, 1.1, 0.6, 0.12, rot, { sy: 0.55 }); g.box(0, 1.145, 0.655, 0.17, 0.05, 0.08, C.mouth);
      for (let i = 0; i < 5; i++) g.cyl(-0.06 + i * 0.03, 1.18, 0.7, 0.014, 0, -0.06, 3, C.bone);
      for (const k of [-1, 1]) {
        g.ball(k * 0.075, 1.27, 0.665, 0.05, C.black, { sz: 0.5 }); g.glow(1).ball(k * 0.075, 1.265, 0.69, 0.022, C.glow, { detail: 0 }).glow(0);
        g.tri([k * 0.16, 1.24, 0.46], [k * 0.17, 1.33, 0.44], [k * 0.36, 1.36, 0.36], rot);
        g.limb([k * 0.12, 0.66, -0.16], [k * 0.21, 0.36, 0.08], 0.11, 0.065, 7, flesh); g.limb([k * 0.21, 0.36, 0.08], [k * 0.19, 0.05, -0.08], 0.062, 0.05, 6, rot); g.ball(k * 0.19, 0.045, 0.02, 0.07, rot, { sy: 0.6, sz: 1.7, detail: 0 });
        // arms long enough to drag, all claw at the end
        g.ball(k * 0.3, 1.14, 0.2, 0.12, flesh); g.limb([k * 0.31, 1.12, 0.2], [k * 0.44, 0.72, 0.18], 0.082, 0.06, 7, flesh); g.limb([k * 0.44, 0.72, 0.18], [k * 0.38, 0.34, 0.42], 0.06, 0.05, 7, rot); g.ball(k * 0.38, 0.31, 0.44, 0.075, rot, { detail: 0 });
        for (const t of [-0.06, 0, 0.06]) g.limb([k * 0.38 + t, 0.29, 0.48], [k * 0.38 + t * 1.6, 0.14, 0.62], 0.024, 0.003, 4, C.bone);
      }
      loft(g, [{ y: 0.36, rx: 0.24, rz: 0.22, cz: -0.1, c: shade(rag, 0.8) }, { y: 0.72, rx: 0.215, rz: 0.2, cz: -0.17, c: rag }], { n: 14, lift: (a, j) => (j ? 0 : Math.round((a / TAU) * 14) % 2 ? 0.12 : 0) });
      return true;
    }
    case 'barrow_wight': {
      const cloth = hex('#3d4a5c'), dark = hex('#262e3a'), pale = hex('#b7cbd9'), trim = hex('#7f95a8');
      // a long shroud, torn along the ground, over nobody much
      const wave = (a, j) => 1 + [0.1, 0.09, 0.06, 0.03, 0][j] * Math.cos(a * 7);
      loft(g, [{ y: 0.03, rx: 0.56, rz: 0.52, c: dark }, { y: 0.32, rx: 0.45, rz: 0.41, c: cloth }, { y: 0.8, rx: 0.3, rz: 0.26, c: cloth }, { y: 1.22, rx: 0.29, rz: 0.22, c: light(cloth, 0.05) }, { y: 1.5, rx: 0.15, rz: 0.14, c: cloth }], { n: 28, fold: wave, lift: (a, j) => (j ? 0 : Math.round((a / TAU) * 28) % 2 ? 0.13 : -0.01), sway: (j) => [0.5, 0.3, 0.1, 0, 0][j], paint: (a, j, c) => shade(c, 0.82 + 0.25 * (0.5 + 0.5 * Math.cos(a * 7))) });
      // a deep hood with a dead king's face far back in it
      loft(g, [{ y: 1.42, rx: 0.24, rz: 0.22, c: dark }, { y: 1.62, rx: 0.255, rz: 0.26, c: cloth }, { y: 1.84, rx: 0.215, rz: 0.24, cz: -0.02, c: light(cloth, 0.08) }, { y: 1.98, rx: 0.1, rz: 0.13, cz: -0.09, c: cloth }, { y: 1.99, rx: 0.02, rz: 0.03, cz: -0.24, c: cloth }], { n: 18, skip: (a, j) => j < 2 && off(a) < 0.72 });
      loft(g, [{ y: 1.45, rx: 0.2, c: C.black }, { y: 1.64, rx: 0.21, c: C.black }, { y: 1.84, rx: 0.16, c: C.black }], { n: 10, a0: 0.7, a1: TAU - 0.7 });
      loft(g, [{ y: 1.47, rx: 0.05, rz: 0.05, cz: 0.09, c: shade(pale, 0.7) }, { y: 1.56, rx: 0.105, rz: 0.1, cz: 0.05, c: pale }, { y: 1.7, rx: 0.135, rz: 0.13, cz: 0.02, c: pale }, { y: 1.8, rx: 0.11, rz: 0.11, c: light(pale, 0.1) }], { n: 12, top: true });
      for (const k of [-1, 1]) { g.ball(k * 0.053, 1.665, 0.122, 0.036, C.black, { sz: 0.6 }); g.glow(1).ball(k * 0.053, 1.665, 0.146, 0.018, C.glow, { detail: 0 }).glow(0); }
      g.box(0, 1.55, 0.146, 0.07, 0.012, 0.012, C.black);
      // a circlet over the hood, and a torc
      g.shine(0.9); for (let i = 0; i < 9; i++) { const a = -1.6 + i * 0.4; g.limb([Math.sin(a) * 0.235, 1.85, Math.cos(a) * 0.255 - 0.02], [Math.sin(a) * 0.245, i % 2 ? 1.9 : 1.97, Math.cos(a) * 0.265 - 0.02], 0.02, 0.006, 4, hex('#c9a463')); } loft(g, [{ y: 1.82, rx: 0.228, rz: 0.25, cz: -0.02, c: hex('#a8843c') }, { y: 1.865, rx: 0.226, rz: 0.248, cz: -0.02, c: hex('#d9b45c') }], { n: 16 }); g.shine(0);
      for (const k of [-1, 1]) {
        // sleeves that hang empty but for a hand of bone
        g.limb([k * 0.25, 1.36, 0], [k * 0.42, 1.08, 0.24], 0.1, 0.13, 8, cloth, { caps: false }); g.limb([k * 0.42, 1.08, 0.24], [k * 0.43, 0.72, 0.3], 0.1, 0.012, 5, dark); g.ball(k * 0.42, 1.08, 0.25, 0.09, C.black, { detail: 0 });
        g.limb([k * 0.42, 1.09, 0.28], [k * 0.4, 1.08, 0.42], 0.034, 0.045, 6, pale);
        for (const t of [-0.045, -0.015, 0.015, 0.045]) { g.limb([k * 0.4 + t, 1.08, 0.44], [k * 0.4 + t * 1.8, 1.05, 0.55], 0.013, 0.011, 4, pale); g.limb([k * 0.4 + t * 1.8, 1.05, 0.55], [k * 0.4 + t * 2, 0.96, 0.6], 0.011, 0.002, 4, trim); }
      }
      return true;
    }
  }
  return false;
}

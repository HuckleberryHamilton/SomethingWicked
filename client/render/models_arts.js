// @ts-check
// rev18: meshes for the wider library: what an ability sets on the ground (a
// keg, a banner, a ring of brands, a clock, a mouth) and the three creatures
// and engines the specials call up.
import { hex, shade, mix } from './geo.js';

const P = {
  wood: hex('#7d5533'), plank: hex('#9a6d42'), dark: hex('#3a2718'), iron: hex('#5f6779'), steel: hex('#cfd6e2'), brass: hex('#c9a463'),
  red: hex('#b8352f'), redDark: hex('#7d2320'), cloth: hex('#efe6d2'), ember: hex('#ff8a3c'), flame: hex('#ffd27a'),
  bone: hex('#e8dcc4'), violet: hex('#5b3a9c'), night: hex('#1a1224'), glow: hex('#b88cff'), green: hex('#a6d64a'),
  hart: hex('#efeae2'), hartDark: hex('#b9b0a6'), hoof: hex('#4a4038'), antler: hex('#d8b56a'), muzzle: hex('#8d8078'),
  slate: hex('#56627a'), slateDark: hex('#39424f'), buff: hex('#e6d3ad'), beak: hex('#e0a83c'), black: hex('#141118'),
};

/** Body sizes (see bodies.js), at scale 1. */
export const BODIES_ARTS = {
  white_hart: { top: 2.7, foot: 0.85, ring: 0.95, tall: 1.9 },
  peregrine: { top: 2.6, foot: 0.4, ring: 0.7, tall: 2.0 },
  spring_gun: { top: 1.9, foot: 0.55, ring: 0.7, tall: 1.3 },
};

/** @param {any} g @param {string} type @returns {boolean} true when it was one of ours */
export function artMonster(g, type) {
  switch (type) {
    case 'white_hart': {
      // the white stag of the old woods: deep chest, high neck, a crown of antlers
      const h = P.hart;
      g.ball(0, 1.0, 0.22, 0.4, h, { sy: 1.02, sz: 1.25 });
      g.ball(0, 1.02, -0.38, 0.36, shade(h, 0.97), { sy: 0.98, sz: 1.2 });
      g.cyl(0, 1.1, 0.42, 0.25, 0.14, 0.72, 8, h, { tipZ: 0.36 });
      g.ball(0, 1.18, 0.52, 0.22, shade(h, 0.9), { sy: 1.3 }); // the ruff
      g.ball(0, 1.86, 0.86, 0.17, h, { sz: 1.2 });
      g.cyl(0, 1.72, 0.92, 0.1, 0.08, 0.2, 7, P.muzzle, { tipZ: 0.18 });
      g.ball(0, 1.8, 1.16, 0.055, P.black, { detail: 0 });
      for (const s of [-1, 1]) {
        g.ball(s * 0.125, 1.9, 0.95, 0.032, P.black, { detail: 0 });
        g.cyl(s * 0.13, 1.92, 0.74, 0.06, 0, 0.18, 4, shade(h, 0.85), { tipX: s * 0.2, tipZ: -0.06 });
        // antlers: a beam that sweeps out and back, three tines on it
        g.limb([s * 0.07, 1.98, 0.78], [s * 0.34, 2.28, 0.6], 0.035, 0.03, 5, P.antler);
        g.limb([s * 0.34, 2.28, 0.6], [s * 0.42, 2.7, 0.66], 0.03, 0.008, 5, P.antler);
        g.limb([s * 0.2, 2.13, 0.69], [s * 0.2, 2.38, 0.9], 0.024, 0.006, 4, P.antler);
        g.limb([s * 0.34, 2.28, 0.6], [s * 0.6, 2.46, 0.56], 0.024, 0.006, 4, P.antler);
        g.limb([s * 0.385, 2.5, 0.63], [s * 0.56, 2.72, 0.74], 0.02, 0.005, 4, P.antler);
        for (const z of [0.42, -0.5]) {
          g.limb([s * 0.19, 0.9, z], [s * 0.2, 0.48, z + (z > 0 ? 0.05 : -0.08)], 0.12, 0.062, 6, h);
          g.limb([s * 0.2, 0.48, z + (z > 0 ? 0.05 : -0.08)], [s * 0.2, 0.08, z], 0.058, 0.045, 6, shade(h, 0.9));
          g.cyl(s * 0.2, 0, z + 0.02, 0.062, 0.05, 0.1, 6, P.hoof);
        }
      }
      g.cyl(0, 1.14, -0.76, 0.07, 0.015, 0.2, 5, h, { tipZ: -0.14 });
      return true;
    }
    case 'peregrine': {
      // on the wing at head height: barred breast, dark hood, wings like sickles
      g.ball(0, 1.72, -0.02, 0.17, P.buff, { sz: 1.75, sy: 0.95 });
      g.ball(0, 1.78, -0.05, 0.165, P.slate, { sz: 1.75, sy: 0.75 });
      g.ball(0, 1.82, 0.28, 0.115, P.slateDark);
      g.ball(0, 1.78, 0.33, 0.075, P.cloth, { detail: 0 });
      g.cyl(0, 1.79, 0.38, 0.035, 0, 0.02, 4, P.beak, { tipZ: 0.1 });
      for (const s of [-1, 1]) {
        g.ball(s * 0.07, 1.85, 0.35, 0.022, P.black, { detail: 0 });
        const y = 1.86, col = P.slate, tip = P.slateDark;
        g.quad([s * 0.1, y, 0.18], [s * 0.1, y - 0.02, -0.16], [s * 0.48, y + 0.13, -0.1], [s * 0.46, y + 0.15, 0.24], col);
        g.quad([s * 0.46, y + 0.15, 0.24], [s * 0.48, y + 0.13, -0.1], [s * 0.86, y + 0.03, -0.3], [s * 0.82, y + 0.06, 0.02], shade(col, 0.9));
        g.tri([s * 0.82, y + 0.06, 0.02], [s * 0.86, y + 0.03, -0.3], [s * 1.12, y - 0.04, -0.46], tip);
        g.limb([s * 0.05, 1.6, -0.02], [s * 0.06, 1.48, 0.06], 0.025, 0.02, 4, P.beak);
      }
      g.quad([-0.09, 1.76, -0.26], [0.09, 1.76, -0.26], [0.14, 1.75, -0.62], [-0.14, 1.75, -0.62], P.slateDark);
      return true;
    }
    case 'spring_gun': {
      // a crossbow on three legs, the string wound by a crank
      for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5; g.limb([Math.sin(a) * 0.05, 0.86, Math.cos(a) * 0.05], [Math.sin(a) * 0.46, 0, Math.cos(a) * 0.46], 0.045, 0.035, 5, P.wood); }
      g.shine(0.5).cyl(0, 0.8, 0, 0.1, 0.08, 0.16, 8, P.brass).shine(0);
      g.box(0, 1.0, 0.1, 0.11, 0.1, 0.95, P.plank);
      for (const s of [-1, 1]) {
        g.limb([0, 1.02, 0.5], [s * 0.36, 1.02, 0.42], 0.045, 0.035, 5, P.dark);
        g.limb([s * 0.36, 1.02, 0.42], [s * 0.56, 1.03, 0.22], 0.035, 0.018, 5, P.dark);
        g.limb([s * 0.56, 1.03, 0.22], [0, 1.06, -0.12], 0.008, 0.008, 3, P.cloth);
      }
      g.shine(0.9).box(0, 1.075, 0.2, 0.03, 0.03, 0.72, P.steel).cyl(0, 1.075, 0.56, 0.035, 0, 0.001, 4, P.steel, { tipZ: 0.12 }).shine(0);
      g.box(0.11, 0.98, -0.24, 0.1, 0.04, 0.04, P.iron); g.box(0.16, 0.92, -0.24, 0.03, 0.16, 0.04, P.iron);
      return true;
    }
  }
  return false;
}

/** What an ability leaves on the ground. @param {any} g @param {string} k */
export function artProp(g, k) {
  switch (k) {
    case 'keg': {
      const n = 10;
      g.cyl(0, 0, 0, 0.27, 0.34, 0.24, n, P.plank, { vary: 0.14, bottom: true });
      g.cyl(0, 0.24, 0, 0.34, 0.34, 0.16, n, P.plank, { vary: 0.14, top: false });
      g.cyl(0, 0.4, 0, 0.34, 0.27, 0.24, n, P.plank, { vary: 0.14, colTop: P.wood });
      g.shine(0.6);
      g.cyl(0, 0.14, 0, 0.325, 0.345, 0.06, n, P.iron, { top: false });
      g.cyl(0, 0.44, 0, 0.345, 0.325, 0.06, n, P.iron, { top: false });
      g.shine(0);
      g.limb([0, 0.64, 0], [0.08, 0.82, 0.02], 0.025, 0.02, 4, P.bone);
      g.glow(1).ball(0.08, 0.86, 0.02, 0.07, P.flame, { detail: 0 }).glow(0);
      return true;
    }
    case 'banner': {
      g.limb([0, 0, 0], [0, 3.1, 0], 0.06, 0.045, 7, P.wood);
      g.shine(0.8).ball(0, 3.16, 0, 0.1, P.brass).shine(0);
      g.limb([-0.62, 2.86, 0], [0.62, 2.86, 0], 0.035, 0.035, 5, P.wood);
      // the cloth hangs in folds and stirs; swallow-tailed, a white cross on it
      const X = [-0.56, -0.28, 0, 0.28, 0.56], Y = [2.84, 2.3, 1.75, 1.25];
      const at = (i, j) => [X[i], Y[j] - (j === 3 && i === 2 ? -0.22 : 0) - (j === 3 && (i === 0 || i === 4) ? 0.12 : 0), 0.06 + 0.05 * Math.sin(i * 1.9 + j * 1.1)];
      for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) {
        g.wind(1.1, 2.9 - 2 * (j + 1) * 0.5 - 1.3);
        g.quad(at(i, j + 1), at(i + 1, j + 1), at(i + 1, j), at(i, j), i % 2 ? P.red : shade(P.red, 0.88));
      }
      const c = P.cloth;
      g.quad([-0.07, 1.62, 0.135], [0.07, 1.62, 0.135], [0.07, 2.7, 0.135], [-0.07, 2.7, 0.135], c);
      g.quad([-0.32, 2.2, 0.135], [0.32, 2.2, 0.135], [0.32, 2.34, 0.135], [-0.32, 2.34, 0.135], c);
      g.wind(0);
      return true;
    }
    case 'brand': {
      // one iron of the ordeal's ring, a coal on its head
      g.limb([0, 0, 0], [0, 1.15, 0.1], 0.045, 0.035, 5, P.iron);
      g.shine(0.5).cyl(0, 1.1, 0.1, 0.07, 0.13, 0.12, 6, P.iron).shine(0);
      g.glow(1).cyl(0, 1.2, 0.1, 0.11, 0, 0.42, 6, P.ember).cyl(0, 1.22, 0.1, 0.06, 0, 0.26, 5, P.flame).glow(0);
      return true;
    }
    case 'clock': {
      // a clock face laid on the ground, radius 1: twelve marks and a rim
      g.glow(1);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2, r0 = i % 3 ? 0.84 : 0.74, w = i % 3 ? 0.012 : 0.026, c = Math.cos(a), s = Math.sin(a);
        const pt = (r, o) => [s * r + c * o, 0, c * r - s * o];
        g.quad(pt(r0, -w), pt(r0, w), pt(0.93, w), pt(0.93, -w), i % 3 ? P.glow : mix(P.glow, [1, 1, 1], 0.5));
      }
      g.glow(0);
      return true;
    }
    case 'hand': {
      g.glow(1);
      g.quad([-0.022, 0, -0.1], [0.022, 0, -0.1], [0.012, 0, 0.8], [-0.012, 0, 0.8], P.green);
      g.tri([-0.05, 0, 0.62], [0.05, 0, 0.62], [0, 0, 0.8], P.green);
      g.glow(0);
      return true;
    }
    case 'maw': {
      // a ring of fangs, radius 1, leaning in over the dark
      const n = 14;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), h = i % 2 ? 0.17 : 0.26;
        g.cyl(c * 0.97, -0.02, s * 0.97, 0.06, 0, h, 5, P.bone, { tipX: -c * 0.12, tipZ: -s * 0.12 });
        g.ball(c * 1.02, 0, s * 1.02, 0.1, mix(P.night, P.violet, 0.35), { detail: 0, jitter: 0.3, sy: 0.6 });
      }
      return true;
    }
  }
  return false;
}

// @ts-check
// Procedural low-poly models. Everything is built from code at load time, so
// the whole art set costs a few kilobytes instead of megabytes of assets.
import { Geo, hex, shade, mix } from './geo.js';
import { VALLEY } from '../../shared/constants.js';
import { roadX } from '../../shared/world.js';
import { edges, outside, hinterlandAt, HINTERLANDS, wardX } from '../../shared/shape.js';
import { fbm, hash2 } from '../../shared/rng.js';

export const C = {
  witchRobe: hex('#4b3672'), witchRobe2: hex('#6a4c9c'), witchHat: hex('#221a2e'), witchBand: hex('#3fc0ad'),
  skin: hex('#e8c3a0'), hair: hex('#2b1d1a'),
  hunterCoat: hex('#6b4a2b'), hunterCape: hex('#7d2b29'), hunterHat: hex('#2a221c'), silver: hex('#cfd4da'), leather: hex('#3d2b1d'), boots: hex('#241a14'),
  gorb: hex('#6f9b37'), gorbDark: hex('#4a6c24'), gorbBelly: hex('#b5cf73'), bone: hex('#eadfc4'), eye: hex('#fff6d8'), pupil: hex('#1a1410'),
  wolf: hex('#6a6560'), wolfDark: hex('#45413d'), ember: hex('#ff7b2c'),
  wight: hex('#a8bccb'), wightDark: hex('#343d48'), glow: hex('#8ff4ff'),
  bark: hex('#5c412f'), leaf: hex('#4f8b3b'), leaf2: hex('#6ea548'), autumn: hex('#c4893a'), pine: hex('#2e5d3c'), dead: hex('#6d6052'),
  rock: hex('#8b8782'), rock2: hex('#6c6864'), stone: hex('#a29d94'), crystal: hex('#b490ff'), moon: hex('#bfe6ff'),
  wood: hex('#7a5638'), plank: hex('#9a7048'), thatch: hex('#b48d4e'), slate: hex('#463e57'), wall: hex('#cbb99a'), wallW: hex('#5d5266'),
  fire: hex('#ffb347'), gold: hex('#e6c25a'), herb: hex('#5fae4e'), flowerV: hex('#b07ce0'), flowerY: hex('#f2d35c'), flowerR: hex('#e0605a'),
  ore: hex('#4b4542'), rust: hex('#d07a3a'), white: [1, 1, 1], black: [0.05, 0.05, 0.06],
};

// ── characters ───────────────────────────────────────────────────────
export function witchBody() {
  const g = new Geo();
  g.seed = 11;
  g.cyl(0, 0, 0, 0.44, 0.2, 1.0, 9, C.witchRobe, { top: false, bottom: true });
  g.cyl(0, 0.0, 0, 0.46, 0.44, 0.08, 9, shade(C.witchRobe, 0.75), { top: false });
  g.cyl(0, 0.92, 0, 0.24, 0.17, 0.32, 8, C.witchRobe2);
  g.box(-0.27, 0.9, 0.02, 0.12, 0.42, 0.14, C.witchRobe2, 0.2);
  g.box(0.27, 0.9, 0.02, 0.12, 0.42, 0.14, C.witchRobe2, -0.2);
  g.ball(0, 1.38, 0, 0.21, C.skin, { detail: 1 });
  g.box(0, 1.34, -0.13, 0.36, 0.34, 0.12, C.hair);
  g.cyl(0, 1.48, 0, 0.46, 0.46, 0.05, 12, C.witchHat);
  g.cyl(0, 1.53, 0, 0.21, 0.19, 0.08, 8, C.witchBand);
  g.cyl(0, 1.6, 0, 0.19, 0, 0.55, 8, C.witchHat, { tipX: 0.12, tipZ: -0.14 });
  g.box(0.07, 1.4, 0.19, 0.05, 0.05, 0.03, C.pupil);
  g.box(-0.07, 1.4, 0.19, 0.05, 0.05, 0.03, C.pupil);
  return g;
}

export function hunterBody() {
  const g = new Geo();
  g.seed = 21;
  g.box(-0.13, 0.25, 0, 0.17, 0.5, 0.2, C.boots);
  g.box(0.13, 0.25, 0, 0.17, 0.5, 0.2, C.boots);
  g.cyl(0, 0.35, 0, 0.38, 0.27, 0.8, 8, C.hunterCoat, { bottom: true });
  g.cyl(0, 0.72, 0, 0.3, 0.3, 0.08, 8, C.leather);
  g.box(0, 0.76, 0.29, 0.1, 0.08, 0.04, C.silver);
  g.cyl(0, 0.95, 0, 0.42, 0.24, 0.3, 8, C.hunterCape);
  g.box(-0.3, 0.92, 0.03, 0.13, 0.44, 0.15, C.hunterCoat, 0.15);
  g.box(0.3, 0.92, 0.03, 0.13, 0.44, 0.15, C.hunterCoat, -0.15);
  g.ball(0, 1.38, 0, 0.2, C.skin, { detail: 1 });
  g.box(0, 1.28, 0.13, 0.2, 0.12, 0.1, shade(C.hair, 1.3));
  g.cyl(0, 1.5, 0, 0.5, 0.5, 0.045, 12, C.hunterHat);
  g.cyl(0, 1.54, 0, 0.23, 0.2, 0.26, 8, C.hunterHat);
  g.cyl(0, 1.55, 0, 0.235, 0.235, 0.05, 8, C.silver, { top: false });
  g.box(0.07, 1.4, 0.18, 0.05, 0.05, 0.03, C.pupil);
  g.box(-0.07, 1.4, 0.18, 0.05, 0.05, 0.03, C.pupil);
  return g;
}

/** Weapons are held at the right hand; origin = grip. */
export function weapon(kind) {
  const g = new Geo();
  g.seed = 31;
  switch (kind) {
    case 'wand':
      g.cyl(0, -0.1, 0, 0.035, 0.025, 0.75, 5, C.wood);
      g.ball(0, 0.7, 0, 0.08, C.crystal, { detail: 0 });
      break;
    case 'staff':
      g.cyl(0, -0.6, 0, 0.04, 0.035, 1.5, 6, shade(C.wood, 0.7));
      g.ball(0, 0.95, 0, 0.12, C.moon, { detail: 0 });
      break;
    case 'sickle':
      g.cyl(0, -0.15, 0, 0.035, 0.035, 0.45, 5, C.wood);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * 2.2;
        g.box(Math.sin(a) * 0.22, 0.3 + Math.cos(a) * 0.22 - 0.0, 0, 0.12, 0.04, 0.03, C.bone, 0);
      }
      break;
    case 'crossbow':
      g.box(0, 0, 0.15, 0.08, 0.08, 0.55, C.wood);
      g.box(0, 0.02, 0.38, 0.62, 0.05, 0.06, C.leather);
      g.box(0, 0.06, 0.15, 0.02, 0.02, 0.5, C.silver);
      break;
    case 'saber':
      g.box(0, 0.48, 0, 0.06, 0.78, 0.02, C.silver);
      g.box(0, 0.08, 0, 0.22, 0.04, 0.06, C.gold);
      g.cyl(0, -0.12, 0, 0.03, 0.03, 0.2, 5, C.leather);
      break;
  }
  return g;
}

export const WEAPON_MESH = {
  hawthorn_wand: 'wand', blackthorn_staff: 'staff', moonshard_scepter: 'staff',
  bone_sickle: 'sickle', hexed_sickle: 'sickle',
  hand_crossbow: 'crossbow', heavy_crossbow: 'crossbow', moonsilver_repeater: 'crossbow',
  silvered_saber: 'saber', wolfsbane_blade: 'saber',
};

// ── monsters ─────────────────────────────────────────────────────────
function eyes(g, y, z, r, spread, col = C.eye) {
  g.ball(-spread, y, z, r, col, { detail: 0 });
  g.ball(spread, y, z, r, col, { detail: 0 });
  g.ball(-spread, y, z + r * 0.7, r * 0.45, C.pupil, { detail: 0 });
  g.ball(spread, y, z + r * 0.7, r * 0.45, C.pupil, { detail: 0 });
}

export function monster(type) {
  const g = new Geo();
  g.seed = type.length * 7 + 3;
  switch (type) {
    case 'gorblet':
      g.ball(0, 0.42, 0, 0.45, C.gorb, { sy: 0.85, jitter: 0.12, flatBottom: true });
      g.ball(0, 0.35, 0.22, 0.28, C.gorbBelly, { detail: 0, sy: 0.8 });
      eyes(g, 0.62, 0.3, 0.1, 0.14);
      g.cyl(-0.2, 0.75, 0, 0.06, 0, 0.18, 4, C.bone);
      g.cyl(0.2, 0.75, 0, 0.06, 0, 0.18, 4, C.bone);
      break;
    case 'gorb':
      g.ball(0, 0.75, 0, 0.7, C.gorb, { sy: 0.9, jitter: 0.12, flatBottom: true });
      g.ball(0, 0.62, 0.36, 0.42, C.gorbBelly, { detail: 0, sy: 0.85 });
      eyes(g, 1.05, 0.48, 0.13, 0.2);
      g.box(-0.72, 0.6, 0.1, 0.22, 0.6, 0.22, C.gorbDark, 0.3);
      g.box(0.72, 0.6, 0.1, 0.22, 0.6, 0.22, C.gorbDark, -0.3);
      for (const x of [-0.14, 0, 0.14]) g.cyl(x, 0.62, 0.62, 0.04, 0, 0.12, 3, C.bone);
      break;
    case 'gorb_shaman':
      g.ball(0, 0.68, 0, 0.62, shade(C.gorb, 0.85), { sy: 0.95, jitter: 0.12, flatBottom: true });
      g.box(0, 1.05, 0.45, 0.5, 0.42, 0.12, C.bone);
      g.box(-0.12, 1.08, 0.52, 0.09, 0.07, 0.03, C.black);
      g.box(0.12, 1.08, 0.52, 0.09, 0.07, 0.03, C.black);
      g.cyl(0, 1.25, 0, 0.05, 0, 0.6, 4, C.flowerR, { tipX: -0.2 });
      g.cyl(0.6, 0, 0.2, 0.04, 0.04, 1.7, 5, C.wood);
      g.ball(0.6, 1.75, 0.2, 0.14, C.ember, { detail: 0 });
      g.cyl(0, 0.05, 0, 0.66, 0.5, 0.3, 8, C.hunterCape, { top: false });
      break;
    case 'gorb_brute':
      g.ball(0, 1.15, 0, 1.1, shade(C.gorb, 0.8), { sy: 0.92, jitter: 0.14, flatBottom: true });
      g.ball(0, 0.95, 0.55, 0.62, C.gorbBelly, { detail: 0, sy: 0.85 });
      eyes(g, 1.65, 0.72, 0.14, 0.26);
      g.cyl(-0.55, 1.9, 0, 0.16, 0, 0.6, 5, C.bone, { tipX: -0.25 });
      g.cyl(0.55, 1.9, 0, 0.16, 0, 0.6, 5, C.bone, { tipX: 0.25 });
      g.box(-1.15, 1.0, 0.2, 0.42, 1.0, 0.42, C.gorbDark, 0.2);
      g.box(1.15, 1.0, 0.2, 0.42, 1.0, 0.42, C.gorbDark, -0.2);
      g.cyl(1.2, 0.2, 0.55, 0.12, 0.26, 1.3, 6, C.wood);
      for (const x of [-0.22, 0, 0.22]) g.cyl(x, 0.95, 1.02, 0.07, 0, 0.18, 3, C.bone);
      break;
    case 'ashwolf':
      g.box(0, 0.62, 0, 0.52, 0.48, 1.15, C.wolf);
      g.box(0, 0.82, 0.08, 0.6, 0.22, 0.7, C.wolfDark);
      g.box(0, 0.86, 0.7, 0.42, 0.4, 0.42, C.wolf);
      g.box(0, 0.76, 0.98, 0.24, 0.2, 0.3, C.wolfDark);
      g.cyl(-0.14, 1.04, 0.66, 0.08, 0, 0.22, 4, C.wolfDark);
      g.cyl(0.14, 1.04, 0.66, 0.08, 0, 0.22, 4, C.wolfDark);
      g.box(-0.11, 0.92, 0.92, 0.07, 0.05, 0.03, C.ember);
      g.box(0.11, 0.92, 0.92, 0.07, 0.05, 0.03, C.ember);
      for (const [x, z] of [[-0.18, 0.38], [0.18, 0.38], [-0.18, -0.38], [0.18, -0.38]]) g.box(x, 0.2, z, 0.14, 0.42, 0.14, C.wolfDark);
      g.cyl(0, 0.75, -0.55, 0.1, 0.03, 0.55, 5, C.wolfDark, { tipZ: -0.35 });
      break;
    case 'barrow_wight':
      g.cyl(0, 0, 0, 0.5, 0.18, 1.6, 9, C.wightDark, { top: false });
      g.cyl(0, 0.05, 0, 0.6, 0.5, 0.25, 9, shade(C.wightDark, 1.3), { top: false });
      g.ball(0, 1.72, 0, 0.26, C.wight, { detail: 1 });
      g.cyl(0, 1.5, -0.05, 0.36, 0.08, 0.68, 8, C.wightDark, { tipZ: -0.15 });
      g.box(-0.09, 1.74, 0.22, 0.07, 0.06, 0.03, C.glow);
      g.box(0.09, 1.74, 0.22, 0.07, 0.06, 0.03, C.glow);
      g.box(-0.42, 1.15, 0.12, 0.1, 0.55, 0.1, C.wight, 0.4);
      g.box(0.42, 1.15, 0.12, 0.1, 0.55, 0.1, C.wight, -0.4);
      break;
    case 'gorb_mother':
      g.ball(0, 2.6, 0, 2.6, shade(C.gorb, 0.65), { sy: 0.9, jitter: 0.16, flatBottom: true });
      g.ball(0, 2.1, 1.3, 1.5, C.gorbBelly, { sy: 0.8, jitter: 0.1 });
      for (let i = 0; i < 14; i++) {
        const a = g.rand() * Math.PI * 2, y = 1.2 + g.rand() * 2.8;
        const rr = Math.sqrt(Math.max(0, 6.8 - (y - 2.6) ** 2));
        g.ball(Math.cos(a) * rr, y, Math.sin(a) * rr, 0.25 + g.rand() * 0.3, mix(C.gorbBelly, C.flowerR, 0.4), { detail: 0 });
      }
      eyes(g, 3.6, 2.15, 0.36, 0.7);
      for (let i = 0; i < 7; i++) {
        const a = -1.2 + (i / 6) * 2.4;
        g.cyl(Math.sin(a) * 1.2, 4.55, Math.cos(a) * 0.6 - 0.4, 0.2, 0, 1.1 + (i % 2) * 0.5, 4, C.bone);
      }
      break;
  }
  return g;
}

// ── props & structures ───────────────────────────────────────────────
export function prop(g, k, x, y, z, s, r, zi) {
  const ry = r;
  switch (k) {
    case 'tree': {
      const leaf = zi === 4 || zi === 3 ? mix(C.leaf2, C.autumn, 0.55 + 0.3 * Math.sin(x * 3)) : zi === 0 ? mix(C.leaf, C.flowerV, 0.08) : C.leaf;
      g.at(x, y, z, ry, s).cyl(0, 0, 0, 0.18, 0.12, 1.4, 5, C.bark);
      g.ball(0, 1.9, 0, 0.9, leaf, { detail: 0, jitter: 0.25 });
      g.ball(0.45, 1.55, 0.2, 0.6, shade(leaf, 1.12), { detail: 0, jitter: 0.25 });
      g.ball(-0.35, 2.35, -0.1, 0.55, shade(leaf, 0.92), { detail: 0, jitter: 0.25 });
      break;
    }
    case 'pine':
      g.at(x, y, z, ry, s).cyl(0, 0, 0, 0.15, 0.1, 0.8, 5, C.bark);
      g.cyl(0, 0.6, 0, 0.95, 0, 1.4, 7, C.pine);
      g.cyl(0, 1.3, 0, 0.75, 0, 1.2, 7, shade(C.pine, 1.12));
      g.cyl(0, 1.95, 0, 0.5, 0, 1.0, 7, shade(C.pine, 1.25));
      break;
    case 'deadtree':
      g.at(x, y, z, ry, s).cyl(0, 0, 0, 0.18, 0.08, 2.2, 5, C.dead, { tipX: 0.2 });
      g.box(0.25, 1.4, 0, 0.7, 0.08, 0.08, C.dead, 0.4);
      g.box(-0.2, 1.8, 0.1, 0.6, 0.07, 0.07, C.dead, -0.8);
      g.box(0.1, 1.0, -0.2, 0.5, 0.07, 0.07, C.dead, 2.2);
      break;
    case 'rock':
      g.at(x, y - 0.1, z, ry, s).ball(0, 0.3, 0, 0.6, zi === 2 ? C.rock2 : C.rock, { detail: 0, jitter: 0.45, sy: 0.65 });
      break;
    case 'bush':
      g.at(x, y, z, ry, s).ball(0, 0.35, 0, 0.45, shade(C.leaf, 0.9), { detail: 0, jitter: 0.3 });
      g.ball(0.35, 0.3, 0.1, 0.32, C.leaf2, { detail: 0, jitter: 0.3 });
      break;
    case 'flowers': {
      const col = zi === 0 ? C.flowerV : zi === 4 ? C.flowerY : C.flowerR;
      g.at(x, y, z, ry, s);
      for (let i = 0; i < 5; i++) {
        const a = i * 1.3, rr = 0.25 + (i % 2) * 0.2;
        g.box(Math.cos(a) * rr, 0.12, Math.sin(a) * rr, 0.03, 0.24, 0.03, C.leaf);
        g.box(Math.cos(a) * rr, 0.26, Math.sin(a) * rr, 0.12, 0.08, 0.12, col);
      }
      break;
    }
    case 'mushroom':
      g.at(x, y, z, ry, s * 0.8).cyl(0, 0, 0, 0.08, 0.07, 0.35, 5, C.bone);
      g.cyl(0, 0.32, 0, 0.3, 0, 0.22, 6, C.flowerR);
      g.at(x + 0.4, y, z + 0.1, ry, s * 0.5).cyl(0, 0, 0, 0.08, 0.07, 0.35, 5, C.bone);
      g.cyl(0, 0.32, 0, 0.3, 0, 0.22, 6, C.flowerR);
      break;
    case 'ruin':
      g.at(x, y, z, ry, s);
      g.box(0, 0.9, 0, 0.6, 1.8, 0.6, C.stone);
      g.box(0.9, 0.35, 0.3, 0.6, 0.7, 0.6, shade(C.stone, 0.9));
      g.box(0.4, 0.12, -0.6, 1.3, 0.25, 0.5, shade(C.stone, 0.8), 0.4);
      break;
    case 'bones':
      g.at(x, y, z, ry, s);
      g.box(0, 0.05, 0, 0.7, 0.08, 0.08, C.bone, 0.3);
      g.box(0.1, 0.05, 0.2, 0.5, 0.07, 0.07, C.bone, -0.6);
      g.ball(-0.35, 0.12, -0.1, 0.13, C.bone, { detail: 0 });
      break;
    case 'crystal':
      g.at(x, y, z, ry, s);
      g.cyl(0, 0, 0, 0.18, 0, 1.1, 5, C.crystal, { tipX: 0.1 });
      g.cyl(0.25, 0, 0.1, 0.12, 0, 0.7, 5, shade(C.crystal, 1.15), { tipX: 0.15 });
      g.cyl(-0.2, 0, -0.1, 0.1, 0, 0.55, 5, shade(C.crystal, 0.9), { tipX: -0.1 });
      break;
    case 'menhir':
      g.at(x, y - 0.2, z, ry, s).box(0, 1.1, 0, 0.55, 2.4, 0.4, C.rock2);
      break;
  }
  g.at();
}

export function node(k) {
  const g = new Geo();
  g.seed = k.length * 13;
  switch (k) {
    case 'timber':
      g.cyl(-0.3, 0, 0, 0.25, 0.22, 0.45, 7, C.bark);
      g.cyl(-0.3, 0.45, 0, 0.22, 0.22, 0.02, 7, C.plank);
      for (let i = 0; i < 3; i++) g.box(0.3, 0.15 + i * 0.22, 0, 0.22, 0.2, 1.0, C.wood, 0.1 * i);
      break;
    case 'stone':
      g.ball(0, 0.3, 0, 0.55, C.stone, { detail: 0, jitter: 0.4, sy: 0.7 });
      g.ball(0.5, 0.18, 0.2, 0.32, shade(C.stone, 1.1), { detail: 0, jitter: 0.4 });
      break;
    case 'herb':
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05;
        g.cyl(Math.cos(a) * 0.2, 0, Math.sin(a) * 0.2, 0.08, 0, 0.55, 3, C.herb, { tipX: Math.cos(a) * 0.15, tipZ: Math.sin(a) * 0.15 });
      }
      g.ball(0, 0.5, 0, 0.1, C.flowerV, { detail: 0 });
      g.ball(0.15, 0.42, 0.1, 0.08, C.flowerY, { detail: 0 });
      break;
    case 'ore':
      g.ball(0, 0.35, 0, 0.6, C.ore, { detail: 0, jitter: 0.4, sy: 0.75 });
      g.box(0.2, 0.55, 0.3, 0.16, 0.16, 0.16, C.rust, 0.5);
      g.box(-0.25, 0.42, 0.25, 0.12, 0.12, 0.12, C.rust, 0.2);
      g.box(0.05, 0.7, -0.1, 0.14, 0.14, 0.14, C.rust, 0.9);
      break;
    case 'moonshard':
      g.cyl(0, 0, 0, 0.2, 0, 1.0, 5, C.moon, { tipX: 0.1 });
      g.cyl(0.25, 0, 0.1, 0.14, 0, 0.7, 5, shade(C.moon, 0.9), { tipX: 0.12 });
      g.cyl(-0.22, 0, 0.05, 0.12, 0, 0.6, 5, shade(C.moon, 1.1), { tipX: -0.12 });
      break;
  }
  return g;
}

/** Home on a plot. Faction styles the walls and roof; tier sets the size. */
export function home(g, f, tier, x, y, z, ry) {
  const wall = f === 'witch' ? C.wallW : C.wall;
  const roofC = f === 'witch' ? C.slate : C.thatch;
  const trim = f === 'witch' ? C.witchBand : C.hunterCape;
  g.at(x, y, z, ry, 1);
  // local frame: +z is the front (toward the road); house sits at the back
  if (tier === 1) {
    g.box(0, 0.75, -1.4, 2.0, 1.5, 1.8, wall);
    g.roof(0, 1.5, -1.4, 2.0, 1.8, 1.3, roofC, 0);
    g.box(0, 0.5, -0.48, 0.5, 1.0, 0.06, C.wood);
    g.box(0.6, 0.95, -0.48, 0.35, 0.3, 0.05, trim);
    g.box(0.75, 2.2, -1.6, 0.25, 0.8, 0.25, C.stone);
  } else if (tier === 2) {
    g.box(0, 0.95, -1.3, 3.6, 1.9, 2.1, wall);
    g.roof(0, 1.9, -1.3, 3.6, 2.1, 1.5, roofC, 0);
    g.box(0, 0.6, -0.23, 0.6, 1.2, 0.06, C.wood);
    g.box(-1.0, 1.15, -0.23, 0.5, 0.45, 0.05, trim);
    g.box(1.0, 1.15, -0.23, 0.5, 0.45, 0.05, trim);
    g.box(1.3, 2.7, -1.6, 0.35, 1.2, 0.35, C.stone);
    g.box(0, 0.08, 0.1, 1.2, 0.16, 0.6, C.stone);
  } else {
    g.box(0, 1.5, -1.0, 3.8, 3.0, 2.8, wall);
    g.roof(0, 3.0, -1.0, 3.8, 2.8, 1.9, roofC, 0);
    g.box(-1.6, 1.0, 0.5, 1.4, 2.0, 1.6, wall);
    g.roof(-1.6, 2.0, 0.5, 1.4, 1.6, 1.0, roofC, Math.PI / 2);
    g.box(0.4, 0.7, 0.42, 0.7, 1.4, 0.06, C.wood);
    for (const wx of [-0.9, 1.3]) for (const wy of [1.1, 2.3]) g.box(wx, wy, 0.42, 0.5, 0.5, 0.05, trim);
    g.box(1.5, 3.6, -1.4, 0.4, 1.6, 0.4, C.stone);
    if (f === 'witch') g.cyl(-1.6, 3.0, 0.5, 0.35, 0, 1.4, 6, C.witchHat, { tipX: 0.2 });
    else g.box(-1.6, 3.4, 0.5, 0.06, 1.4, 0.06, C.wood), g.box(-1.35, 3.85, 0.5, 0.5, 0.35, 0.03, C.hunterCape);
  }
  g.at();
}

/** Decor items placed on home plots. Unit cell, origin at cell center. */
export function decor(g, k, x, y, z, ry) {
  g.at(x, y, z, ry, 1);
  switch (k) {
    case 'bench': g.box(0, 0.3, 0, 0.8, 0.08, 0.3, C.plank); g.box(-0.32, 0.15, 0, 0.08, 0.3, 0.28, C.wood); g.box(0.32, 0.15, 0, 0.08, 0.3, 0.28, C.wood); break;
    case 'lantern': g.box(0, 0.7, 0, 0.08, 1.4, 0.08, C.wood); g.box(0, 1.45, 0, 0.2, 0.25, 0.2, C.fire); break;
    case 'flowerbed': g.box(0, 0.1, 0, 0.8, 0.2, 0.8, C.wood); g.box(0, 0.22, 0, 0.7, 0.06, 0.7, C.bark); for (let i = 0; i < 6; i++) g.ball(-0.25 + (i % 3) * 0.25, 0.32, -0.18 + Math.floor(i / 3) * 0.36, 0.1, [C.flowerV, C.flowerY, C.flowerR][i % 3], { detail: 0 }); break;
    case 'fence': for (const fx of [-0.4, 0, 0.4]) g.box(fx, 0.3, 0, 0.08, 0.6, 0.08, C.plank); g.box(0, 0.42, 0, 0.95, 0.06, 0.04, C.plank); break;
    case 'well': g.cyl(0, 0, 0, 0.42, 0.42, 0.5, 8, C.stone); g.box(-0.38, 0.8, 0, 0.06, 0.8, 0.06, C.wood); g.box(0.38, 0.8, 0, 0.06, 0.8, 0.06, C.wood); g.roof(0, 1.15, 0, 0.9, 0.7, 0.35, C.slate, 0, 0.05); break;
    case 'cauldron': g.ball(0, 0.32, 0, 0.36, C.black, { detail: 0, sy: 0.8 }); g.cyl(0, 0.5, 0, 0.3, 0.3, 0.03, 8, C.witchBand, { top: true }); break;
    case 'herb_rack': g.box(-0.35, 0.5, 0, 0.06, 1.0, 0.06, C.wood); g.box(0.35, 0.5, 0, 0.06, 1.0, 0.06, C.wood); g.box(0, 0.95, 0, 0.8, 0.05, 0.05, C.wood); for (const hx of [-0.2, 0, 0.2]) g.cyl(hx, 0.6, 0, 0.08, 0.02, 0.3, 4, C.herb); break;
    case 'crystal_ball': g.cyl(0, 0, 0, 0.2, 0.12, 0.45, 6, C.wood); g.ball(0, 0.62, 0, 0.2, C.crystal, { detail: 1 }); break;
    case 'candles': for (let i = 0; i < 4; i++) { const cx = (i % 2) * 0.25 - 0.12, cz = Math.floor(i / 2) * 0.25 - 0.12; g.cyl(cx, 0, cz, 0.05, 0.05, 0.15 + i * 0.08, 5, C.bone); g.ball(cx, 0.2 + i * 0.08, cz, 0.04, C.fire, { detail: 0 }); } break;
    case 'trophy_rack': g.box(0, 0.7, 0, 0.9, 1.0, 0.08, C.wood); g.ball(0, 0.85, 0.1, 0.2, C.wolf, { detail: 0 }); g.cyl(-0.15, 0.95, 0.1, 0.05, 0, 0.3, 4, C.bone, { tipX: -0.2 }); g.cyl(0.15, 0.95, 0.1, 0.05, 0, 0.3, 4, C.bone, { tipX: 0.2 }); break;
    case 'weapon_stand': g.box(0, 0.05, 0, 0.7, 0.1, 0.3, C.wood); for (const wx of [-0.2, 0, 0.2]) g.box(wx, 0.55, 0, 0.04, 1.0, 0.04, C.silver); break;
    case 'map_table': g.box(0, 0.45, 0, 0.9, 0.06, 0.7, C.plank); g.box(0, 0.49, 0, 0.75, 0.01, 0.55, C.wall); for (const [tx, tz] of [[-0.38, -0.28], [0.38, -0.28], [-0.38, 0.28], [0.38, 0.28]]) g.box(tx, 0.22, tz, 0.06, 0.44, 0.06, C.wood); break;
    case 'banner': g.box(0, 0.9, 0, 0.06, 1.8, 0.06, C.wood); g.box(0.22, 1.35, 0, 0.42, 0.7, 0.03, C.hunterCape); break;
    case 'mother_eye': g.cyl(0, 0, 0, 0.35, 0.25, 0.4, 6, C.stone); g.ball(0, 0.75, 0, 0.36, C.eye, { detail: 1 }); g.ball(0, 0.75, 0.25, 0.16, C.pupil, { detail: 0 }); break;
  }
  g.at();
}

// ── terrain ──────────────────────────────────────────────────────────
const ZC = [hex('#5c9a4f'), hex('#6e8043'), hex('#6c6673'), hex('#9a8449'), hex('#8aa24f')];
/** Hinterland ground: mossy hollows for witches, heather reach for hunters. */
const HL = { witch: hex('#4d7c5a'), hunter: hex('#9a7a52') };
const ROAD = hex('#8d7656'), ROAD_C = hex('#57505c'), CLIFF = hex('#7c736a'), CLIFF_TOP = hex('#9b9287'), PLOT = hex('#9a8c6c');

function groundColor(x, z, h, seed) {
  const a = Math.abs(z);
  const s = z < 0 ? 0 : 4;
  const fr = z < 0 ? 1 : 3;
  let c;
  const blend = (A, B, t) => mix(A, B, Math.max(0, Math.min(1, t)));
  if (a >= VALLEY.havenEdge) c = blend(ZC[s], ZC[fr], (VALLEY.havenEdge + 8 - a) / 16);
  else if (a >= VALLEY.frontierEdge) c = blend(blend(ZC[fr], ZC[s], (a - (VALLEY.havenEdge - 8)) / 16), ZC[2], (VALLEY.frontierEdge + 8 - a) / 16);
  else c = blend(ZC[2], ZC[fr], (a - (VALLEY.frontierEdge - 8)) / 16);
  const hl = hinterlandAt(x, z);
  if (hl) c = mix(c, HL[hl], 0.55);
  const n = fbm(x * 0.15, z * 0.15, seed + 5, 2);
  c = shade(c, 0.86 + n * 0.28);
  const dr = Math.abs(x - roadX(z));
  if (dr < 2.2) c = mix(c, a < VALLEY.frontierEdge ? ROAD_C : ROAD, Math.min(1, (2.2 - dr) / 1.2) * 0.85);
  const out = outside(x, z);
  if (out > -2) c = mix(c, mix(CLIFF, CLIFF_TOP, Math.min(1, h / 8)), Math.min(1, (out + 2) / 3));
  if (a < VALLEY.frontierEdge && hash2(Math.floor(x * 0.7), Math.floor(z * 0.7), seed) > 0.988) c = mix(c, C.ember, 0.38);
  return c;
}

/** Terrain beyond this far outside the outline is never drawn (it is hidden by the walls). */
export const WALL_DEPTH = 15;

/**
 * Static chunk mesh: terrain + props + structures in [x0, x1) × [z0, z1).
 * @param {any} world @param {any[]} props props already bucketed into this chunk
 */
export function buildChunk(world, x0, z0, x1, z1, props, extras) {
  const g = new Geo();
  g.seed = Math.abs(z0 * 31 + x0 * 17 + 7) || 3;
  const H = world.heightAt;
  const step = 2;
  for (let z = z0; z < z1; z += step) {
    for (let x = x0; x < x1; x += step) {
      if (outside(x + 1, z + 1) > WALL_DEPTH) continue;
      const j = (px, pz) => [px + (hash2(px, pz, 3) - 0.5) * 0.5, pz + (hash2(pz, px, 4) - 0.5) * 0.5];
      const [ax, az] = j(x, z), [bx, bz] = j(x + step, z), [cx, cz] = j(x + step, z + step), [dx, dz] = j(x, z + step);
      const A = [ax, H(ax, az), az], B = [bx, H(bx, bz), bz], Cc = [cx, H(cx, cz), cz], D = [dx, H(dx, dz), dz];
      const c1 = groundColor((ax + bx + cx) / 3, (az + bz + cz) / 3, (A[1] + B[1] + Cc[1]) / 3, world.seed);
      const c2 = groundColor((ax + cx + dx) / 3, (az + cz + dz) / 3, (A[1] + Cc[1] + D[1]) / 3, world.seed);
      g.tri(A, Cc, B, c1);
      g.tri(A, D, Cc, shade(c2, 0.97));
    }
  }
  const zi = (z) => (z < -VALLEY.havenEdge ? 0 : z < -VALLEY.frontierEdge ? 1 : z <= VALLEY.frontierEdge ? 2 : z <= VALLEY.havenEdge ? 3 : 4);
  for (const p of props) prop(g, p.k, p.x, H(p.x, p.z), p.z, p.s, p.r, zi(p.z));
  if (extras) extras(g, H, x0, z0, x1, z1);
  return g;
}

/** Does this chunk hold any walkable ground (or wall worth drawing)? */
export function chunkVisible(x0, z0, x1, z1) {
  if (z1 < -VALLEY.half - WALL_DEPTH || z0 > VALLEY.half + WALL_DEPTH) return false;
  for (let z = z0; z <= z1; z += 6) {
    const [l, r] = edges(Math.max(-VALLEY.half, Math.min(VALLEY.half, z)));
    if (x1 >= l - WALL_DEPTH && x0 <= r + WALL_DEPTH) return true;
  }
  return false;
}

const FAC = { witch: hex('#a77dff'), hunter: hex('#ff9a4a') };

/** A rune-capped waystone. The glowing cap is drawn live (known vs unknown). */
function waystone(g, f, hearth) {
  if (hearth) return;
  g.cyl(0, 0, 0, 1.5, 1.6, 0.25, 8, C.stone);
  g.cyl(0, 0.25, 0, 0.55, 0.38, 2.7, 5, f === 'witch' ? C.rock2 : C.stone, { rot: 0.3 });
  g.box(0, 1.6, 0.42, 0.34, 0.6, 0.04, f === 'witch' ? C.witchBand : C.hunterCape);
}

/** A hinterland camp: tents, a fire pit, crates and a banner. */
function camp(g, f, x, y, z) {
  g.at(x, y, z);
  g.cyl(0, 0.02, 0, 9, 9, 0.03, 20, mix(PLOT, f === 'witch' ? HL.witch : HL.hunter, 0.4));
  g.cyl(0, 0, 0, 1.2, 1.2, 0.25, 9, C.stone);
  g.cyl(0, 0.25, 0, 0.8, 0.8, 0.02, 9, C.black);
  for (let i = 0; i < 4; i++) g.box(0, 0.38, 0, 1.1, 0.13, 0.13, C.bark, (i * Math.PI) / 4);
  const tent = f === 'witch' ? C.witchRobe2 : C.hunterCoat;
  for (const [tx, tz, r] of [[-4.6, 2.8, 0.4], [4.4, 3.2, -0.5], [0.6, 5.4, 0]]) {
    g.at(x + tx, y, z + tz, r);
    // a peaked tent: six panels, a dark flap and a pole tip
    g.cyl(0, 0, 0, 1.55, 0.06, 2.1, 6, tent, { bottom: false });
    g.cyl(0, 0.02, 0, 1.6, 1.6, 0.04, 6, shade(tent, 0.6));
    g.box(0, 0.4, 1.12, 0.55, 0.8, 0.05, shade(tent, 0.45));
    g.box(0, 2.25, 0, 0.06, 0.4, 0.06, C.wood);
  }
  g.at(x, y, z);
  for (const [cx2, cz2] of [[-3, -3], [-2.2, -3.6], [3.4, -2.6]]) g.box(cx2, 0.35, cz2, 0.7, 0.7, 0.7, C.plank, cx2);
  g.box(5.6, 1.6, -1.6, 0.12, 3.2, 0.12, C.wood);
  g.box(6.15, 2.6, -1.6, 1.0, 1.4, 0.04, f === 'witch' ? C.witchBand : C.hunterCape);
  // a notice board for errands
  g.box(-5.8, 0.8, -1.2, 0.1, 1.6, 0.1, C.wood); g.box(-4.6, 0.8, -1.2, 0.1, 1.6, 0.1, C.wood);
  g.box(-5.2, 1.4, -1.2, 1.5, 0.9, 0.08, C.plank);
  g.box(-5.4, 1.45, -1.13, 0.4, 0.5, 0.01, C.wall); g.box(-4.95, 1.35, -1.13, 0.35, 0.45, 0.01, C.bone);
  g.at();
}

/** A lair: a ring of dark ground and stones around an altar, dressed by kind. */
function lair(g, L, H) {
  const y = H(L.x, L.z);
  g.at(L.x, y + 0.03, L.z).ring(L.r - 0.6, L.r + 0.2, 28, shade(C.gorbDark, 0.45));
  g.at(L.x, y, L.z);
  g.cyl(0, 0, 0, 1.1, 1.3, 0.55, 6, C.rock2);
  g.box(0, 0.7, 0, 0.9, 0.3, 0.6, C.stone);
  g.at();
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + L.id;
    const px = L.x + Math.cos(a) * (L.r + 0.4), pz = L.z + Math.sin(a) * (L.r + 0.4);
    const k = L.kind === 'barrow' ? 'menhir' : L.kind === 'circle' ? (i % 2 ? 'menhir' : 'bones') : L.kind === 'den' ? (i % 3 ? 'rock' : 'bones') : (i % 2 ? 'mushroom' : 'rock');
    prop(g, k, px, H(px, pz), pz, 0.9 + (i % 3) * 0.15, a, 1);
  }
  if (L.kind === 'barrow') {
    g.at(L.x, y, L.z + L.r * 0.2);
    g.ball(0, -0.4, -2.6, 2.4, shade(C.leaf, 0.7), { detail: 0, sy: 0.45 });
    g.box(0, 0.6, -0.6, 1.4, 1.2, 0.3, C.rock2);
    g.at();
  }
}

/** Fixed town structures, borders, camps, waystones, lairs, shrines, the warren. */
export function staticStructures(world) {
  return (g, H, x0, z0, x1, z1) => {
    const inBox = (x, z) => x >= x0 && x < x1 && z >= z0 && z < z1;
    const inZ = (z) => z >= z0 && z < z1;
    for (const f of ['witch', 'hunter']) {
      const t = world.towns[f];
      if (inBox(t.hearth.x, t.hearth.z)) {
        const y = H(t.hearth.x, t.hearth.z);
        g.at(t.hearth.x, y, t.hearth.z);
        g.cyl(0, 0, 0, 1.3, 1.3, 0.25, 10, C.stone);
        g.cyl(0, 0.25, 0, 0.9, 0.9, 0.02, 10, C.black);
        for (let i = 0; i < 4; i++) g.box(0, 0.4, 0, 1.2, 0.14, 0.14, C.bark, (i * Math.PI) / 4);
        g.at();
        g.at(t.x, H(t.x, t.z), t.z).ring(5.5, 7.5, 16, mix(PLOT, ROAD, 0.4));
        g.at();
      }
      const b = t.bench;
      if (inBox(b.x, b.z)) {
        g.at(b.x, H(b.x, b.z), b.z, 0);
        g.box(0, 0.5, 0, 1.6, 0.12, 0.8, C.plank); g.box(-0.65, 0.25, 0, 0.12, 0.5, 0.7, C.wood); g.box(0.65, 0.25, 0, 0.12, 0.5, 0.7, C.wood);
        g.box(-0.3, 0.65, 0, 0.5, 0.18, 0.3, C.stone); g.box(0.45, 0.6, 0.1, 0.06, 0.3, 0.06, C.silver);
        g.at();
      }
      const m = t.memorial;
      if (inBox(m.x, m.z)) {
        g.at(m.x, H(m.x, m.z), m.z, 0);
        g.box(0, 0.2, 0, 1.6, 0.4, 1.6, C.stone);
        g.cyl(0, 0.4, 0, 0.45, 0.2, 3.2, 4, shade(C.stone, 0.9), { rot: Math.PI / 4 });
        g.box(0, 1.1, 0.33, 0.5, 0.6, 0.05, C.gold);
        g.at();
      }
      const bd = t.board;
      if (bd && inBox(bd.x, bd.z)) {
        g.at(bd.x, H(bd.x, bd.z), bd.z, f === 'witch' ? Math.PI : 0);
        g.box(-0.7, 0.9, 0, 0.12, 1.8, 0.12, C.wood); g.box(0.7, 0.9, 0, 0.12, 1.8, 0.12, C.wood);
        g.box(0, 1.45, 0, 1.7, 1.0, 0.08, C.plank);
        g.roof(0, 2.05, 0, 2.0, 0.5, 0.5, f === 'witch' ? C.slate : C.thatch, 0, 0.04);
        for (const [px, py, c] of [[-0.45, 1.55, C.wall], [0.1, 1.4, C.bone], [0.5, 1.6, C.wall], [-0.1, 1.15, C.wall]]) g.box(px, py, 0.06, 0.38, 0.42, 0.01, c);
        g.at();
      }
      for (let i = 0; i < t.plots.length; i++) {
        const pl = t.plots[i];
        if (!inBox(pl.x, pl.z)) continue;
        g.at(pl.x, H(pl.x, pl.z) + 0.02, pl.z, pl.rot);
        g.box(0, 0, 0, 6.2, 0.08, 6.2, mix(PLOT, f === 'witch' ? ZC[0] : ZC[4], 0.35), 0, 0.03);
        g.at();
      }
      // haven border: ward stones for witches, lantern posts for hunters
      const bz = f === 'witch' ? -VALLEY.havenEdge : VALLEY.havenEdge;
      if (inZ(bz)) {
        const [l, r] = edges(bz);
        for (let x = Math.ceil(l + 2); x <= r - 2; x += 4) {
          if (x < x0 || x >= x1 || Math.abs(x - roadX(bz)) < 3) continue;
          const y = H(x, bz);
          if (f === 'witch') { g.at(x, y, bz, x); g.box(0, 0.7, 0, 0.5, 1.4, 0.35, C.rock2); g.box(0, 1.0, 0.18, 0.2, 0.3, 0.02, C.witchBand); }
          else { g.at(x, y, bz, 0); g.box(0, 1.0, 0, 0.14, 2.0, 0.14, C.wood); g.box(0, 2.05, 0, 0.3, 0.3, 0.3, C.fire); }
          g.at();
        }
        // gate arch over the road
        const rx = roadX(bz), y = H(rx, bz);
        if (rx >= x0 && rx < x1) {
          g.at(rx, y, bz, 0);
          g.box(-2.4, 1.6, 0, 0.5, 3.2, 0.5, f === 'witch' ? C.rock2 : C.wood);
          g.box(2.4, 1.6, 0, 0.5, 3.2, 0.5, f === 'witch' ? C.rock2 : C.wood);
          g.box(0, 3.3, 0, 5.4, 0.4, 0.6, f === 'witch' ? C.slate : C.wood);
          g.box(0, 2.9, 0.32, 1.4, 0.5, 0.05, f === 'witch' ? C.witchBand : C.hunterCape);
          g.at();
        }
      }
      // frontier / contested border: broken stakes
      const cz = f === 'witch' ? -VALLEY.frontierEdge : VALLEY.frontierEdge;
      if (inZ(cz)) {
        const [l, r] = edges(cz);
        for (let x = Math.ceil(l + 2); x <= r - 2; x += 3) {
          if (x < x0 || x >= x1 || Math.abs(x - roadX(cz)) < 2.5 || hash2(x, cz, 9) < 0.3) continue;
          g.at(x, H(x, cz), cz, x * 1.7);
          g.cyl(0, 0, 0, 0.1, 0.02, 1.1 + hash2(x, 1, 2) * 0.8, 4, C.dead, { tipX: 0.15 });
          g.at();
        }
      }
    }
    // hinterland ward lines: a row of posts only their own side may pass
    for (const HZ of HINTERLANDS) {
      for (let z = Math.ceil(HZ.z0); z <= HZ.z1; z += 5) {
        if (!inZ(z)) continue;
        const x = wardX(HZ, z);
        if (x < x0 || x >= x1) continue;
        const y = H(x, z);
        if (HZ.faction === 'witch') { g.at(x, y, z, z * 0.7); g.box(0, 0.65, 0, 0.42, 1.3, 0.32, C.rock2); g.box(0, 0.95, 0.17, 0.18, 0.28, 0.02, C.witchBand); }
        else { g.at(x, y, z, 0); g.box(0, 0.9, 0, 0.13, 1.8, 0.13, C.wood); g.box(0, 1.85, 0, 0.26, 0.26, 0.26, C.fire); }
        g.at();
      }
    }
    for (const c of world.camps) if (inBox(c.x, c.z)) camp(g, c.faction, c.x, H(c.x, c.z), c.z);
    for (const w of world.ways) {
      if (!inBox(w.x, w.z)) continue;
      g.at(w.x, H(w.x, w.z), w.z, 0);
      waystone(g, w.faction, w.hearth);
      g.at();
    }
    for (const L of world.lairs) if (inBox(L.x, L.z)) lair(g, L, H);
    for (const s of world.shrines) {
      if (!inBox(s.x, s.z)) continue;
      const y = H(s.x, s.z);
      g.at(s.x, y, s.z);
      g.cyl(0, -0.2, 0, 3.0, 2.8, 0.45, 12, C.stone);
      g.cyl(0, 0.25, 0, 2.2, 2.2, 0.03, 12, shade(C.stone, 0.8));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        g.box(Math.cos(a) * 2.5, 1.1, Math.sin(a) * 2.5, 0.4, 1.8 + (i % 2) * 0.6, 0.4, C.rock2, -a);
      }
      g.cyl(0, 0.25, 0, 0.5, 0.35, 1.2, 6, C.stone);
      g.at();
    }
    const w = world.warren;
    if (inBox(w.x, w.z)) {
      g.at(w.x, H(w.x, w.z) + 0.02, w.z).ring(w.r - 0.5, w.r + 0.3, 24, shade(C.gorbDark, 0.6));
      for (let i = 0; i < 10; i++) {
        const a = i * 0.7, r = 2 + (i % 4) * 1.6;
        prop(g, 'bones', w.x + Math.cos(a) * r, H(w.x, w.z), w.z + Math.sin(a) * r, 1, a, 2);
      }
      g.at();
    }
    for (const b of world.bastions) {
      if (!inBox(b.x, b.z)) continue;
      const y = H(b.x, b.z);
      g.at(b.x, y, b.z);
      if (b.faction === 'witch') {
        g.cyl(0, 0, 0, 2.2, 1.6, 1.2, 8, C.rock2);
        g.cyl(0, 1.2, 0, 1.3, 0.6, 5.5, 7, C.slate, { tipX: 0.3 });
        g.cyl(0, 6.7, 0, 0.8, 0, 1.4, 7, C.witchHat, { tipX: 0.5 });
      } else {
        g.cyl(0, 0, 0, 2.2, 2.0, 1.0, 8, C.stone);
        for (const [px, pz] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) g.box(px, 3.2, pz, 0.35, 5.0, 0.35, C.wood);
        g.box(0, 5.8, 0, 3.2, 0.3, 3.2, C.plank);
        g.cyl(0, 6.0, 0, 0.8, 1.0, 0.5, 8, C.ore);
      }
      g.at();
    }
    void FAC;
  };
}

// ── small dynamic meshes ─────────────────────────────────────────────
export function simple(kind) {
  const g = new Geo();
  switch (kind) {
    case 'shadow': g.disc(1, 14, [0, 0, 0]); break;
    case 'ring': g.ring(0.85, 1, 32, [1, 1, 1]); break;
    case 'disc': g.disc(1, 32, [1, 1, 1]); break;
    case 'orb': g.ball(0, 0, 0, 1, [1, 1, 1], { detail: 0 }); break;
    case 'bolt': g.box(0, 0, 0, 0.06, 0.06, 0.7, C.silver); g.cyl(0, 0, 0.35, 0.07, 0, 0.18, 4, C.silver); break;
    case 'shrineCrystal':
      g.cyl(0, 0, 0, 0.5, 0, 1.2, 6, [1, 1, 1]);
      g.cyl(0, 0, 0, 0.5, 0, -1.0, 6, [0.85, 0.85, 0.85]);
      break;
    case 'trap':
      g.ring(0.35, 0.55, 10, C.ore);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; g.cyl(Math.cos(a) * 0.45, 0, Math.sin(a) * 0.45, 0.05, 0, 0.22, 3, C.silver); }
      break;
    case 'cache':
      g.box(0, 0.25, 0, 0.8, 0.5, 0.55, C.wood);
      g.box(0, 0.52, 0, 0.84, 0.08, 0.6, C.gold);
      g.ball(0.45, 0.15, 0.3, 0.2, C.leather, { detail: 0 });
      break;
    case 'flame':
      g.cyl(0, 0, 0, 0.5, 0, 1.2, 6, C.fire);
      g.cyl(0, 0, 0, 0.3, 0, 1.6, 5, C.flowerY);
      break;
  }
  return g;
}

// @ts-check
// Procedural low-poly models. Everything is built from code at load time, so
// the whole art set costs a few kilobytes instead of megabytes of assets.
import { Geo, hex, shade, mix, STRIDE } from './geo.js';
import { VALLEY } from '../../shared/constants.js';
import { roadX, WATER_Y, DECK_Y } from '../../shared/world.js';
import { edges, edgesWide, outside, hinterlandAt, HINTERLANDS, wardX, PASSES } from '../../shared/shape.js';
import { fbm, hash2, vnoise } from '../../shared/rng.js';
import { BIOMES, regionPair, RIVERS, riverZ } from '../../shared/regions.js';
import { sceneryScale, sceneryTint, propWidth, CUTAWAY, CUT_FLAG, VARIETY_DEFAULT } from './scenery.js';
import { lookOf, LOOK_COUNT, DYES, FACTION_DYE, HAT_LOOK, BOOT_LOOK } from '../../shared/data/looks.js';
import { passMonster, passProp, passNode } from './models_pass.js';
import { artMonster, artProp } from './models_arts.js';

/** How many looks each faction has: the scene builds a body for each. */
export const LOOKS_PER_FACTION = LOOK_COUNT;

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
  grass: hex('#6aa84f'), grass2: hex('#8dbd5c'), wheat: hex('#d8b45a'), wheat2: hex('#b8913e'), hedge: hex('#3f6f35'),
  heather: hex('#8a5a8a'), heather2: hex('#a7739a'), reed: hex('#8a9a52'), cattail: hex('#5a3a22'), lily: hex('#4f8a46'), lilyF: hex('#f0a8c8'),
  fern: hex('#4f8f45'), shroom: hex('#c0503a'), shroomS: hex('#f2e6c8'), glowcap: hex('#7fe8d0'), ember2: hex('#ffb347'),
  spire: hex('#4a4552'), spire2: hex('#5e5868'), crag: hex('#8a7f70'),
};

// ── characters ───────────────────────────────────────────────────────
// The House's look (shared/data/looks.js) sets skin, hair, beard and the hat
// band; robe, coat and cape stay the faction's own. The HUD portrait reads the
// same look, so the two always match.

/** Hair and beard for a look, on a head centred at (0, hy, 0). */
function hairFor(g, L, hy, r, f) {
  const hair = hex(L.hair);
  if (L.style === 'long') g.box(0, hy - 0.04, -0.13, 0.38, 0.38, 0.12, hair);
  else if (L.style === 'curls') {
    for (const [x, y, z] of [[-0.17, -0.02, -0.06], [0.17, -0.02, -0.06], [-0.15, -0.16, -0.08], [0.15, -0.16, -0.08], [0, -0.06, -0.16], [0, -0.2, -0.14]]) g.ball(x, hy + y, z, 0.09, hair, { detail: 0 });
  } else if (L.style === 'braid') {
    g.box(0, hy + 0.02, -0.12, 0.32, 0.2, 0.1, hair);
    for (let i = 0; i < 4; i++) g.ball(0, hy - 0.12 - i * 0.09, -0.2 - i * 0.012, 0.055, shade(hair, i % 2 ? 0.85 : 1), { detail: 0 });
  } else if (L.style === 'bun') {
    g.box(0, hy + 0.02, -0.12, 0.32, 0.2, 0.1, hair);
    g.ball(0, hy + 0.02, -0.24, 0.09, hair, { detail: 0 });
  } else g.box(0, hy + 0.04, -0.1, 0.34, 0.2, 0.12, hair);
  // beards sit on the front of the chin, under the mouth
  if (L.beard === 'full') { g.box(0, hy - 0.13, r * 0.62, r * 1.05, 0.12, 0.1, hair); g.box(0, hy - 0.195, r * 0.52, r * 0.6, 0.05, 0.08, hair); }
  else if (L.beard === 'goatee') g.box(0, hy - 0.15, r * 0.68, 0.08, 0.08, 0.07, hair);
  else if (L.beard === 'moustache') g.box(0, hy - 0.075, r * 0.95, 0.14, 0.035, 0.04, hair);
  void f;
}

// The heir is drawn in parts so gear can show: the garb (robe or coat, in
// its dye), the head (the House's look), the hat, the boots, and the arms
// (sleeve in the dye, hand in the look's skin). Each part is its own mesh and
// all share the body's transform, so the parts line up wherever it walks.

/** The robe and its pendant, in a dye. @param {number} [dye] */
export function witchGarb(dye = FACTION_DYE.witch) {
  const D = DYES[dye] || DYES[FACTION_DYE.witch];
  const a = hex(D.a), b = hex(D.b);
  const g = new Geo();
  g.seed = 11;
  g.cyl(0, 0, 0, 0.44, 0.2, 1.0, 9, a, { top: false, bottom: true });
  g.cyl(0, 0.0, 0, 0.46, 0.44, 0.08, 9, shade(a, 0.75), { top: false });
  g.cyl(0, 0.92, 0, 0.24, 0.17, 0.32, 8, b);
  g.box(0, 1.06, 0.2, 0.05, 0.06, 0.02, hex('#e9e4f2'));
  return g;
}

/** The coat, belt, strap and cape, in a dye. @param {number} [dye] */
export function hunterGarb(dye = FACTION_DYE.hunter) {
  const D = DYES[dye] || DYES[FACTION_DYE.hunter];
  const g = new Geo();
  g.seed = 21;
  g.cyl(0, 0.35, 0, 0.38, 0.27, 0.8, 8, hex(D.a), { bottom: true });
  g.cyl(0, 0.72, 0, 0.3, 0.3, 0.08, 8, C.leather);
  g.box(0, 0.76, 0.29, 0.1, 0.08, 0.04, C.silver);
  bandolier(g);
  g.cyl(0, 0.95, 0, 0.42, 0.24, 0.3, 8, hex(D.b));
  return g;
}

/** Head, hair, eyes (and the witch's collar in the band colour). @param {'witch'|'hunter'} f @param {number} [look] */
export function head(f, look = 0) {
  const L = lookOf(f, look);
  const g = new Geo();
  g.seed = f === 'witch' ? 12 : 22;
  const r = f === 'witch' ? 0.21 : 0.2;
  if (f === 'witch') g.cyl(0, 1.16, 0, 0.19, 0.15, 0.06, 8, hex(L.band), { top: false });
  g.ball(0, 1.38, 0, r, hex(L.skin), { detail: 1 });
  hairFor(g, L, 1.38, r, f);
  const ez = f === 'witch' ? 0.19 : 0.18;
  g.box(0.07, 1.4, ez, 0.05, 0.05, 0.03, C.pupil);
  g.box(-0.07, 1.4, ez, 0.05, 0.05, 0.03, C.pupil);
  return g;
}

/** A feather: a thin spike leaning from (x, y, z) by (lx, lz). */
function feather(g, x, y, z, len, lx, lz, col) {
  g.cyl(x, y, z, 0.045, 0, len, 4, col, { tipX: lx, tipZ: lz, vary: 0.03 });
  g.cyl(x, y + len * 0.15, z, 0.03, 0, len * 0.7, 4, shade(col, 0.85), { tipX: lx * 0.7 - 0.03, tipZ: lz * 0.7, vary: 0.03 });
}

/**
 * A hat. With no key, the faction's own hat in the look's band colour; with
 * a hat's key, that hat's shape and colours (shared/data/looks.js HAT_LOOK).
 * @param {'witch'|'hunter'} f @param {string} [key] @param {number} [look]
 */
export function hat(f, key = '', look = 0) {
  const g = new Geo();
  g.seed = 41 + (key ? key.length : 0);
  const H = key ? HAT_LOOK[key] : null;
  const band = hex(H ? H.band : lookOf(f, look).band);
  const shape = H ? H.shape : f === 'witch' ? 'cone' : 'plain';
  const c = H ? hex(H.c) : f === 'witch' ? C.witchHat : C.hunterHat;
  switch (shape) {
    case 'cone': {
      const h = H?.h ?? 0.55;
      g.cyl(0, 1.48, 0, 0.46, 0.46, 0.05, 12, c);
      g.cyl(0, 1.53, 0, 0.21, 0.19, 0.08, 8, band);
      g.cyl(0, 1.6, 0, 0.19, 0, h, 8, c, { tipX: 0.12 * h / 0.55, tipZ: -0.14 * h / 0.55 });
      if (H?.star) g.ball(0.12 * h / 0.55, 1.6 + h, -0.14 * h / 0.55, 0.07, C.moon, { detail: 0 });
      break;
    }
    case 'hood':
      g.ball(0, 1.44, -0.08, 0.255, c, { detail: 1, sy: 1.08 });
      g.cyl(0, 1.2, -0.04, 0.27, 0.22, 0.1, 9, band, { top: false });
      g.cyl(0, 1.56, -0.22, 0.11, 0, 0.3, 6, shade(c, 0.9), { tipZ: -0.28 });
      break;
    case 'brim':
      g.cyl(0, 1.5, 0, 0.48, 0.48, 0.04, 12, c);
      g.cyl(0, 1.53, 0, 0.22, 0.2, 0.2, 8, c);
      g.cyl(0, 1.54, 0, 0.225, 0.225, 0.05, 8, band, { top: false });
      if (H?.f) {
        const fc = hex(H.f);
        feather(g, 0.18, 1.6, -0.08, 0.42, 0.14, -0.22, fc);
        if (key === 'plumed_hat') { feather(g, 0.14, 1.62, -0.12, 0.36, 0.02, -0.3, fc); feather(g, 0.2, 1.58, -0.02, 0.32, 0.22, -0.12, fc); }
      }
      break;
    case 'tricorn':
      // a triangular brim, flared up at its three corners, one to the front
      g.cyl(0, 1.48, 0, 0.32, 0.46, 0.12, 3, c, { rot: Math.PI / 2, top: false, bottom: true });
      g.cyl(0, 1.5, 0, 0.21, 0.19, 0.2, 8, c);
      for (const a of [Math.PI / 2, Math.PI / 2 + 2.094, Math.PI / 2 + 4.189]) g.ball(Math.cos(a) * 0.46, 1.6, Math.sin(a) * 0.46, 0.035, band, { detail: 0 });
      if (key === 'plumed_hat' || H?.f) feather(g, 0.16, 1.62, -0.1, 0.38, 0.16, -0.22, hex(H?.f || '#f2efe6'));
      break;
    case 'cap':
      // a feathercap: a peaked cap that sweeps back, a turned-up brim, a long feather
      g.cyl(0, 1.48, 0.02, 0.25, 0.25, 0.06, 9, band);
      g.cyl(0, 1.5, 0, 0.235, 0.04, 0.3, 9, c, { tipZ: -0.34 });
      feather(g, 0.16, 1.56, -0.02, 0.5, 0.26, -0.32, hex(H?.f || '#c8382c'));
      break;
    case 'tall':
      g.cyl(0, 1.5, 0, 0.44, 0.44, 0.04, 12, c);
      g.cyl(0, 1.53, 0, 0.21, 0.19, 0.42, 8, c);
      g.cyl(0, 1.56, 0, 0.215, 0.215, 0.07, 8, band, { top: false });
      g.box(0, 1.595, 0.21, 0.09, 0.07, 0.02, C.silver);
      break;
    default:
      g.cyl(0, 1.5, 0, 0.5, 0.5, 0.045, 12, c);
      g.cyl(0, 1.54, 0, 0.23, 0.2, 0.26, 8, c);
      g.cyl(0, 1.55, 0, 0.235, 0.235, 0.05, 8, band, { top: false });
  }
  return g;
}

/**
 * A strap laid on the front of the coat: from the left shoulder, across the
 * chest, to the right hip, following the coat's curve so it never floats.
 */
function bandolier(g) {
  const coatR = (y) => Math.max(y > 0.67 && y < 0.77 ? 0.305 : 0, 0.38 - ((y - 0.35) / 0.8) * 0.11);
  const A = [-0.19, 0.95], B = [0.21, 0.52], W = 0.075, N = 8;
  const at = (t, side) => {
    const x = A[0] + (B[0] - A[0]) * t + side * W * 0.7, y = A[1] + (B[1] - A[1]) * t + side * W * 0.7;
    const r = coatR(y);
    return [x, y, Math.sqrt(Math.max(0.001, r * r - x * x)) + 0.018];
  };
  for (let i = 0; i < N; i++) {
    const t0 = i / N, t1 = (i + 1) / N;
    g.quad(at(t0, -0.5), at(t1, -0.5), at(t1, 0.5), at(t0, 0.5), C.leather);
  }
  // a silver buckle and two bolt loops on the strap
  const [bx, by, bz] = at(0.5, 0);
  g.box(bx, by, bz + 0.01, 0.07, 0.07, 0.02, C.silver);
  for (const t of [0.22, 0.78]) { const [x, y, z] = at(t, 0); g.box(x, y, z + 0.012, 0.03, 0.08, 0.02, shade(C.silver, 0.85)); }
}

/**
 * Limbs, drawn apart from the body so they can swing as the heir walks.
 * Each hangs from its pivot (shoulder or hip) at the origin. An arm is its
 * sleeve (in the dye) and a hand (in the look's skin); a leg is its boot.
 * @param {'witch'|'hunter'} f @param {'arm'|'sleeve'|'hand'|'leg'} part
 * @param {number} [look] for the hand @param {number} [dye] for the sleeve @param {string} [boot] boots' key
 */
export function limb(f, part, look = 0, dye = FACTION_DYE[f], boot = '') {
  const g = new Geo();
  g.seed = f === 'witch' ? 13 : 23;
  const D = DYES[dye] || DYES[FACTION_DYE[f]];
  if (part === 'arm' || part === 'sleeve') {
    const col = hex(f === 'witch' ? D.b : D.a);
    g.box(0, -0.21, 0, f === 'witch' ? 0.12 : 0.13, 0.42, f === 'witch' ? 0.14 : 0.15, col);
  }
  if (part === 'arm' || part === 'hand') g.ball(0, -0.44, 0.01, 0.065, hex(lookOf(f, look).skin), { detail: 0 });
  if (part !== 'leg') return g;
  const B = boot ? BOOT_LOOK[boot] : null;
  if (f === 'hunter') {
    const c = B ? hex(B.c) : C.boots;
    g.box(0, -0.25, 0, 0.17, 0.5, 0.2, c);
    g.box(0, -0.46, 0.04, 0.18, 0.08, 0.27, shade(c, 0.8));
    if (B) {
      g.box(0, -0.04, 0, 0.19, 0.07, 0.22, hex(B.cuff));
      if (B.plate) { g.box(0, -0.25, 0.105, 0.12, 0.3, 0.02, hex(B.plate)); g.box(0, -0.46, 0.18, 0.12, 0.05, 0.06, hex(B.plate)); }
    }
  } else if (B) {
    // a witch's boot: taller than the shoe, so it shows under the robe's hem
    const c = hex(B.c);
    g.box(0, 0.04, 0.07, 0.14, 0.08, 0.25, c);
    g.box(0, 0.13, 0.03, 0.13, 0.14, 0.15, c);
    g.box(0, 0.21, 0.03, 0.145, 0.04, 0.16, hex(B.cuff));
  } else {
    // a witch's shoe peeking out under the robe
    g.box(0, 0.035, 0.06, 0.12, 0.07, 0.22, C.black);
  }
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
    case 'bear': {
      const fur = hex('#6a4a32'), dark = hex('#3e2a1c');
      g.ball(0, 1.05, -0.15, 1.0, fur, { sy: 0.82, jitter: 0.1 });
      g.ball(0, 1.25, 0.55, 0.75, shade(fur, 1.05), { sy: 0.9, jitter: 0.1 });
      g.ball(0, 1.45, 1.15, 0.48, fur, { detail: 1 });
      g.box(0, 1.35, 1.58, 0.32, 0.26, 0.36, hex('#a07a58'));
      g.ball(0, 1.42, 1.78, 0.07, C.black, { detail: 0 });
      g.ball(-0.32, 1.85, 1.05, 0.14, dark, { detail: 0 }); g.ball(0.32, 1.85, 1.05, 0.14, dark, { detail: 0 });
      g.box(-0.16, 1.55, 1.52, 0.07, 0.06, 0.03, C.black); g.box(0.16, 1.55, 1.52, 0.07, 0.06, 0.03, C.black);
      for (const [x, z] of [[-0.5, 0.65], [0.5, 0.65], [-0.5, -0.65], [0.5, -0.65]]) g.cyl(x, 0, z, 0.24, 0.26, 0.75, 7, dark);
      break;
    }
    case 'thornling':
      // a walking briar: knotted trunk, thorn crown, two glowing knots for eyes
      g.cyl(0, 0, 0, 0.42, 0.26, 0.9, 6, C.bark, { bottom: true });
      g.ball(0, 1.05, 0, 0.42, shade(C.leaf, 0.75), { detail: 1, jitter: 0.35 });
      for (let i = 0; i < 7; i++) { const a = i * 0.9; g.cyl(Math.cos(a) * 0.3, 1.0 + (i % 3) * 0.12, Math.sin(a) * 0.3, 0.06, 0, 0.45, 3, C.bone, { tipX: Math.cos(a) * 0.35, tipZ: Math.sin(a) * 0.35 }); }
      g.box(-0.42, 0.65, 0.12, 0.12, 0.7, 0.12, C.bark, 0.5); g.box(0.42, 0.65, 0.12, 0.12, 0.7, 0.12, C.bark, -0.5);
      g.ball(-0.12, 1.08, 0.36, 0.07, C.flowerY, { detail: 0 }); g.ball(0.12, 1.08, 0.36, 0.07, C.flowerY, { detail: 0 });
      for (const x of [-0.18, 0.18]) g.cyl(x, 0, 0.1, 0.1, 0.03, 0.3, 4, C.bark, { tipZ: 0.25 });
      break;
    case 'bog_wisp':
      // a hanging lantern-ghost: pale body that thins to nothing, a cold flame inside
      g.cyl(0, 0.35, 0, 0.12, 0.42, 0.9, 8, mix(C.wight, C.herb, 0.4), { top: false });
      g.ball(0, 1.35, 0, 0.42, mix(C.wight, C.glow, 0.3), { detail: 1 });
      g.ball(0, 1.32, 0.1, 0.2, C.glowcap, { detail: 0 });
      g.box(-0.12, 1.42, 0.36, 0.08, 0.1, 0.03, C.black); g.box(0.12, 1.42, 0.36, 0.08, 0.1, 0.03, C.black);
      g.box(-0.4, 1.0, 0.1, 0.08, 0.45, 0.08, C.wight, 0.6); g.box(0.4, 1.0, 0.1, 0.08, 0.45, 0.08, C.wight, -0.6);
      break;
    case 'skeleton':
      g.box(-0.12, 0.38, 0, 0.08, 0.76, 0.08, C.bone); g.box(0.12, 0.38, 0, 0.08, 0.76, 0.08, C.bone);
      g.box(0, 0.8, 0, 0.36, 0.12, 0.18, C.bone);
      for (let i = 0; i < 4; i++) g.box(0, 0.95 + i * 0.12, 0.02, 0.4 - i * 0.04, 0.05, 0.24, C.bone);
      g.box(0, 1.15, -0.06, 0.06, 0.6, 0.06, shade(C.bone, 0.85));
      g.ball(0, 1.6, 0, 0.2, C.bone, { detail: 1 });
      g.box(-0.07, 1.62, 0.17, 0.07, 0.07, 0.03, C.black); g.box(0.07, 1.62, 0.17, 0.07, 0.07, 0.03, C.black);
      g.box(-0.3, 1.1, 0.06, 0.07, 0.55, 0.07, C.bone, 0.3); g.box(0.3, 1.1, 0.06, 0.07, 0.55, 0.07, C.bone, -0.3);
      g.box(0.38, 1.0, 0.35, 0.05, 0.05, 0.75, C.rust); // a rusted blade
      g.box(-0.4, 1.0, 0.2, 0.06, 0.5, 0.38, C.ore); // a dented shield
      break;
    case 'bristleback': {
      // a hedge boar: humped back, a ridge of bristles, tusks out front
      const hide = hex('#6b4a3a'), dark = hex('#3f2a22'), snout = hex('#b88a72');
      g.ball(0, 0.68, -0.22, 0.55, hide, { sy: 0.85, jitter: 0.1 });
      g.ball(0, 0.76, 0.24, 0.58, shade(hide, 1.05), { sy: 0.9, jitter: 0.1 });
      for (let i = 0; i < 6; i++) g.cyl(0, 1.12 - i * 0.04, 0.42 - i * 0.17, 0.07, 0, 0.3, 3, dark, { tipZ: -0.18 });
      g.ball(0, 0.68, 0.72, 0.34, hide, { detail: 1 });
      g.box(0, 0.6, 1.0, 0.26, 0.22, 0.24, snout);
      g.cyl(-0.14, 0.52, 0.98, 0.04, 0, 0.3, 4, C.bone, { tipX: -0.08, tipZ: 0.1 });
      g.cyl(0.14, 0.52, 0.98, 0.04, 0, 0.3, 4, C.bone, { tipX: 0.08, tipZ: 0.1 });
      g.box(-0.15, 0.84, 0.94, 0.06, 0.05, 0.03, C.ember); g.box(0.15, 0.84, 0.94, 0.06, 0.05, 0.03, C.ember);
      g.cyl(-0.2, 0.92, 0.6, 0.07, 0, 0.2, 3, dark, { tipX: -0.08 }); g.cyl(0.2, 0.92, 0.6, 0.07, 0, 0.2, 3, dark, { tipX: 0.08 });
      for (const [x, z] of [[-0.25, 0.42], [0.25, 0.42], [-0.25, -0.42], [0.25, -0.42]]) g.box(x, 0.18, z, 0.15, 0.36, 0.15, dark);
      g.cyl(0, 0.74, -0.72, 0.04, 0.01, 0.25, 3, dark, { tipZ: -0.15 });
      break;
    }
    case 'carrion_crow': {
      // a big black crow on the wing, talons down, eyes like coals
      const ink = hex('#1f1c26'), sheen = hex('#3a3550');
      g.ball(0, 1.05, 0, 0.32, ink, { sy: 1.1, detail: 1 });
      g.ball(0, 1.32, 0.26, 0.2, ink, { detail: 1 });
      g.cyl(0, 1.27, 0.4, 0.07, 0, 0.06, 4, C.ore, { tipZ: 0.26 });
      g.box(-0.1, 1.38, 0.39, 0.05, 0.05, 0.03, C.flowerR); g.box(0.1, 1.38, 0.39, 0.05, 0.05, 0.03, C.flowerR);
      for (const sd of [-1, 1]) {
        g.box(sd * 0.4, 1.14, -0.04, 0.5, 0.05, 0.4, sheen, sd * 0.12);
        g.box(sd * 0.82, 1.08, -0.1, 0.42, 0.04, 0.3, ink, sd * 0.28);
      }
      g.box(0, 1.0, -0.4, 0.24, 0.05, 0.32, ink);
      g.cyl(-0.08, 0.66, 0.02, 0.02, 0.035, 0.2, 3, C.bone); g.cyl(0.08, 0.66, 0.02, 0.02, 0.035, 0.2, 3, C.bone);
      break;
    }
    case 'ghoul': {
      // hunched grave-eater: long arms, head thrust forward, cold eyes
      const flesh = hex('#8c9a86'), rot = hex('#4e5a4c'), rag = hex('#3b3440');
      g.box(-0.16, 0.3, 0, 0.12, 0.6, 0.12, rot); g.box(0.16, 0.3, 0, 0.12, 0.6, 0.12, rot);
      g.cyl(0, 0.48, 0, 0.32, 0.26, 0.32, 7, rag);
      g.ball(0, 1.0, 0.12, 0.38, flesh, { sy: 1.05, jitter: 0.15 });
      for (let i = 0; i < 3; i++) g.ball(0, 1.28 - i * 0.16, -0.2 + i * 0.02, 0.07, rot, { detail: 0 });
      g.ball(0, 1.3, 0.42, 0.22, flesh, { detail: 1 });
      g.box(0, 1.16, 0.56, 0.2, 0.08, 0.14, rot);
      g.box(-0.08, 1.34, 0.62, 0.06, 0.05, 0.03, C.glowcap); g.box(0.08, 1.34, 0.62, 0.06, 0.05, 0.03, C.glowcap);
      g.ball(-0.32, 1.14, 0.18, 0.15, flesh, { detail: 0 }); g.ball(0.32, 1.14, 0.18, 0.15, flesh, { detail: 0 });
      g.box(-0.37, 0.74, 0.28, 0.11, 0.8, 0.11, flesh, 0.3); g.box(0.37, 0.74, 0.28, 0.11, 0.8, 0.11, flesh, -0.3);
      g.ball(-0.38, 0.32, 0.32, 0.1, rot, { detail: 0 }); g.ball(0.38, 0.32, 0.32, 0.1, rot, { detail: 0 });
      break;
    }
    case 'cairn_troll': {
      // a cairn that stood up: boulder body, mossed shoulders, a standing stone on its back
      const st = C.stone, st2 = C.rock2, moss = shade(C.leaf, 0.8);
      g.ball(-0.45, 0.45, 0, 0.42, st2, { jitter: 0.3, detail: 0 }); g.ball(0.45, 0.45, 0, 0.42, st2, { jitter: 0.3, detail: 0 });
      g.ball(0, 1.45, 0, 0.95, st, { jitter: 0.25, sy: 0.9 });
      g.ball(-0.55, 2.0, -0.1, 0.35, moss, { detail: 0, jitter: 0.3 }); g.ball(0.6, 1.95, -0.15, 0.3, moss, { detail: 0, jitter: 0.3 });
      g.ball(0, 2.32, 0.35, 0.38, st2, { jitter: 0.25, detail: 0 });
      g.box(-0.13, 2.36, 0.7, 0.09, 0.06, 0.03, C.fire); g.box(0.13, 2.36, 0.7, 0.09, 0.06, 0.03, C.fire);
      g.box(-1.05, 1.35, 0.15, 0.4, 0.9, 0.4, st2, 0.2); g.box(1.05, 1.35, 0.15, 0.4, 0.9, 0.4, st2, -0.2);
      g.ball(-1.12, 0.75, 0.3, 0.38, st, { jitter: 0.3, detail: 0 }); g.ball(1.12, 0.75, 0.3, 0.38, st, { jitter: 0.3, detail: 0 });
      g.box(0, 2.0, -0.72, 0.35, 1.1, 0.25, st2, 0.1);
      break;
    }
    case 'greenteeth': {
      // a fen hag risen to the waist: weed hair over a long grey-green face, reaching arms
      const skin = hex('#6f8f6a'), weed = hex('#3e5a2e'), dark = hex('#2b3a26');
      g.cyl(0, 0, 0, 0.5, 0.34, 0.9, 8, weed, { top: false });
      g.ball(0, 1.05, 0, 0.42, skin, { sy: 1.15, jitter: 0.12 });
      g.ball(0, 1.6, 0.12, 0.28, skin, { sy: 1.2, detail: 1 });
      for (let i = 0; i < 9; i++) { const a = -2.2 + i * 0.55; g.cyl(Math.sin(a) * 0.26, 1.85, Math.cos(a) * 0.2 - 0.05, 0.07, 0.02, 1.05, 3, i % 2 ? weed : dark, { tipX: Math.sin(a) * 0.22, tipZ: -0.18 }); }
      g.box(-0.09, 1.66, 0.36, 0.07, 0.05, 0.03, C.glowcap); g.box(0.09, 1.66, 0.36, 0.07, 0.05, 0.03, C.glowcap);
      for (const x of [-0.08, -0.03, 0.03, 0.08]) g.cyl(x, 1.43, 0.36, 0.025, 0, 0.1, 3, hex('#d9e8b0'));
      g.box(-0.46, 1.15, 0.3, 0.1, 0.1, 0.7, skin, 0.25); g.box(0.46, 1.15, 0.3, 0.1, 0.1, 0.7, skin, -0.25);
      for (const sd of [-1, 1]) for (let i = 0; i < 3; i++) g.cyl(sd * (0.5 + i * 0.04), 1.12, 0.66, 0.025, 0, 0.18, 3, dark, { tipZ: 0.12 });
      break;
    }
    case 'black_shuck': {
      // the black dog: shaggy, shoulders high, one great head and two coals for eyes
      const fur = hex('#1d1b20'), fur2 = hex('#2c2830');
      g.box(0, 0.85, -0.1, 0.7, 0.62, 1.4, fur);
      g.ball(0, 1.12, 0.3, 0.5, fur2, { sy: 0.9, jitter: 0.25 });
      g.box(0, 1.1, 0.95, 0.52, 0.5, 0.52, fur);
      g.box(0, 0.95, 1.3, 0.3, 0.24, 0.36, fur2);
      g.box(-0.13, 1.18, 1.22, 0.1, 0.07, 0.03, C.fire); g.box(0.13, 1.18, 1.22, 0.1, 0.07, 0.03, C.fire);
      g.cyl(-0.18, 1.32, 0.9, 0.1, 0, 0.26, 4, fur2); g.cyl(0.18, 1.32, 0.9, 0.1, 0, 0.26, 4, fur2);
      for (let i = 0; i < 5; i++) g.cyl(0, 1.35 - i * 0.05, 0.5 - i * 0.22, 0.09, 0, 0.28, 3, fur2, { tipZ: -0.2 });
      for (const [x, z] of [[-0.24, 0.45], [0.24, 0.45], [-0.24, -0.6], [0.24, -0.6]]) g.box(x, 0.28, z, 0.18, 0.58, 0.18, fur2);
      g.cyl(0, 0.95, -0.78, 0.12, 0.04, 0.7, 5, fur, { tipZ: -0.45 });
      break;
    }
    case 'spriggan': {
      // a knee-high woodling: bark body, twig arms, an acorn-cap hat and a handful of acorns
      const bark = shade(C.bark, 1.15), cap = hex('#8a5a30');
      g.cyl(0, 0, 0, 0.26, 0.2, 0.6, 6, bark, { bottom: true });
      g.ball(0, 0.82, 0, 0.26, shade(C.bark, 1.3), { detail: 1, jitter: 0.12 });
      g.cyl(0, 0.94, 0, 0.32, 0.12, 0.2, 8, cap);
      g.cyl(0, 1.12, 0, 0.04, 0, 0.12, 3, cap);
      g.box(-0.08, 0.84, 0.22, 0.06, 0.05, 0.03, C.flowerY); g.box(0.08, 0.84, 0.22, 0.06, 0.05, 0.03, C.flowerY);
      g.cyl(0, 0.72, 0.22, 0.04, 0, 0.12, 3, bark, { tipZ: 0.1 });
      g.box(-0.3, 0.5, 0.06, 0.06, 0.4, 0.06, bark, 0.6); g.box(0.3, 0.5, 0.06, 0.06, 0.4, 0.06, bark, -0.6);
      g.ball(0.4, 0.34, 0.12, 0.09, C.autumn, { detail: 0 });
      g.ball(-0.12, 0.6, 0, 0.12, shade(C.leaf, 0.9), { detail: 0, jitter: 0.3 });
      break;
    }
    case 'knocker': {
      // a mine sprite: squat, long-nosed, beard of soot, pick on one shoulder and a lantern
      const skin = hex('#8a7a66'), soot = hex('#2e2722'), cloth = hex('#5a4030');
      g.cyl(0, 0, 0, 0.36, 0.3, 0.55, 7, cloth, { bottom: true });
      g.ball(0, 0.78, 0, 0.32, skin, { detail: 1, jitter: 0.1 });
      g.cyl(0, 0.75, 0.26, 0.07, 0.02, 0.22, 4, skin, { tipZ: 0.14 });
      g.ball(0, 0.58, 0.18, 0.22, soot, { sy: 1.2, detail: 0, jitter: 0.2 });
      g.box(-0.1, 0.86, 0.26, 0.06, 0.05, 0.03, C.fire); g.box(0.1, 0.86, 0.26, 0.06, 0.05, 0.03, C.fire);
      g.cyl(0, 1.0, 0, 0.3, 0.05, 0.36, 6, hex('#6a3a2a'), { tipZ: -0.15 });
      g.box(0.36, 0.7, 0, 0.06, 0.9, 0.06, C.wood, -0.5);
      g.box(0.62, 1.12, 0, 0.5, 0.07, 0.07, C.ore, -0.5);
      g.box(-0.34, 0.42, 0.14, 0.14, 0.18, 0.14, C.ore);
      g.ball(-0.34, 0.42, 0.14, 0.08, C.fire, { detail: 0 });
      break;
    }
    case 'gloomweaver': {
      // a cave spider the size of a dog: round abdomen, eight bent legs, a cluster of pale eyes
      const body = hex('#2f2a36'), band = hex('#6a5a7a');
      g.ball(0, 0.62, -0.42, 0.5, body, { sy: 0.85, jitter: 0.08 });
      g.box(0, 0.68, -0.42, 0.12, 0.08, 0.8, band);
      g.ball(0, 0.52, 0.18, 0.3, body, { detail: 1 });
      for (let i = 0; i < 6; i++) g.ball(-0.12 + (i % 3) * 0.12, 0.6 + Math.floor(i / 3) * 0.08, 0.44, 0.045, C.glowcap, { detail: 0 });
      g.cyl(-0.08, 0.42, 0.44, 0.04, 0, 0.18, 3, C.bone, { tipZ: 0.06 }); g.cyl(0.08, 0.42, 0.44, 0.04, 0, 0.18, 3, C.bone, { tipZ: 0.06 });
      for (const sd of [-1, 1]) for (let i = 0; i < 4; i++) {
        const z = 0.32 - i * 0.2;
        g.box(sd * 0.42, 0.72, z, 0.5, 0.06, 0.06, body, sd * (0.2 - i * 0.12));
        g.box(sd * 0.72, 0.36, z + (i - 1.5) * 0.06, 0.06, 0.72, 0.06, body);
      }
      break;
    }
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
    default:
      if (artMonster(g, type)) break; // rev18: called up by the specials
      passMonster(g, type); // rev10: the passes' creatures (models_pass.js)
  }
  return g;
}

// ── props & structures ───────────────────────────────────────────────
/**
 * One prop at (x, y, z). For the blockers (outcrop, spire, oak, bigpine) s is
 * the collision radius, and m grows the prop without moving its footprint:
 * a tree's crown and height grow, a rock or spire grows taller.
 */
export function prop(g, k, x, y, z, s, r, zi, m = 1) {
  const ry = r;
  switch (k) {
    case 'tree': {
      const leaf = zi === 4 || zi === 3 ? mix(C.leaf2, C.autumn, 0.55 + 0.3 * Math.sin(x * 3)) : zi === 0 ? mix(C.leaf, C.flowerV, 0.08) : C.leaf;
      g.at(x, y, z, ry, s).cyl(0, 0, 0, 0.18, 0.12, 1.4, 5, C.bark);
      g.wind(0.8, 1.1);
      g.ball(0, 1.9, 0, 0.9, leaf, { detail: 1, jitter: 0.22 });
      g.ball(0.45, 1.55, 0.2, 0.6, shade(leaf, 1.12), { detail: 0, jitter: 0.25 });
      g.ball(-0.35, 2.35, -0.1, 0.55, shade(leaf, 0.92), { detail: 0, jitter: 0.25 });
      g.wind(0);
      break;
    }
    case 'pine':
      g.at(x, y, z, ry, s).cyl(0, 0, 0, 0.15, 0.1, 0.8, 5, C.bark);
      g.wind(0.5, 0.8);
      g.cyl(0, 0.6, 0, 0.95, 0, 1.4, 7, C.pine);
      g.cyl(0, 1.3, 0, 0.75, 0, 1.2, 7, shade(C.pine, 1.12));
      g.cyl(0, 1.95, 0, 0.5, 0, 1.0, 7, shade(C.pine, 1.25));
      g.wind(0);
      break;
    case 'deadtree':
      g.at(x, y, z, ry, s).cyl(0, 0, 0, 0.18, 0.08, 2.2, 5, C.dead, { tipX: 0.2 });
      g.box(0.25, 1.4, 0, 0.7, 0.08, 0.08, C.dead, 0.4);
      g.box(-0.2, 1.8, 0.1, 0.6, 0.07, 0.07, C.dead, -0.8);
      g.box(0.1, 1.0, -0.2, 0.5, 0.07, 0.07, C.dead, 2.2);
      break;
    case 'rock':
      // a giant boulder's trunk is a 0.55 circle at size 1: a rounder stone
      // keeps the drawn rock within a step of where it is solid
      g.at(x, y - 0.1, z, ry, s).ball(0, 0.3, 0, 0.6, zi === 2 ? C.rock2 : C.rock, { detail: 0, jitter: 0.28, sy: 0.65 });
      break;
    case 'bush':
      g.at(x, y, z, ry, s).wind(0.35, 0);
      g.ball(0, 0.35, 0, 0.45, shade(C.leaf, 0.9), { detail: 1, jitter: 0.3 });
      g.ball(0.35, 0.3, 0.1, 0.32, C.leaf2, { detail: 0, jitter: 0.3 });
      g.wind(0);
      break;
    case 'flowers': {
      const col = zi === 0 ? C.flowerV : zi === 4 ? C.flowerY : C.flowerR;
      g.at(x, y, z, ry, s).wind(1.2, 0);
      for (let i = 0; i < 5; i++) {
        const a = i * 1.3, rr = 0.25 + (i % 2) * 0.2;
        g.box(Math.cos(a) * rr, 0.12, Math.sin(a) * rr, 0.03, 0.24, 0.03, C.leaf);
        g.box(Math.cos(a) * rr, 0.26, Math.sin(a) * rr, 0.12, 0.08, 0.12, col);
      }
      g.wind(0);
      break;
    }
    case 'grass': {
      // a tuft of blades: thin tris that lean and sway
      g.at(x, y - 0.02, z, ry, s).wind(1.6, 0);
      const col = zi === 2 ? mix(C.dead, C.grass, 0.3) : zi === 3 || zi === 4 ? mix(C.grass, C.wheat, 0.25) : C.grass;
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05 + (i % 2) * 0.4, h = 0.32 + (i % 3) * 0.12, lx = Math.cos(a) * 0.14, lz = Math.sin(a) * 0.14;
        const tx = Math.cos(a) * 0.3, tz = Math.sin(a) * 0.3;
        g.tri([lx - 0.05, 0, lz], [lx + 0.05, 0, lz], [tx, h, tz], i % 2 ? col : shade(C.grass2, 0.95));
        g.tri([lx + 0.05, 0, lz], [lx - 0.05, 0, lz], [tx, h, tz], shade(col, 0.8));
      }
      g.wind(0);
      break;
    }
    case 'wheat':
      g.at(x, y, z, ry, s).wind(1.3, 0);
      for (let i = 0; i < 9; i++) {
        const lx = ((i % 3) - 1) * 0.28 + Math.sin(i * 7.1) * 0.06, lz = (Math.floor(i / 3) - 1) * 0.28;
        const h = 0.75 + Math.sin(i * 3.3) * 0.12;
        g.cyl(lx, 0, lz, 0.025, 0.02, h, 3, C.wheat2, { top: false });
        g.cyl(lx, h - 0.05, lz, 0.06, 0.02, 0.24, 4, C.wheat);
      }
      g.wind(0);
      break;
    case 'hedge':
      g.at(x, y, z, ry, s).wind(0.2, 0);
      g.ball(-0.55, 0.45, 0, 0.55, C.hedge, { detail: 1, jitter: 0.2, sy: 0.85 });
      g.ball(0.05, 0.5, 0, 0.6, shade(C.hedge, 1.1), { detail: 1, jitter: 0.2, sy: 0.85 });
      g.ball(0.62, 0.42, 0, 0.5, shade(C.hedge, 0.92), { detail: 1, jitter: 0.2, sy: 0.85 });
      g.wind(0);
      break;
    case 'fence':
      g.at(x, y, z, ry, s);
      for (const fx of [-0.9, 0, 0.9]) g.box(fx, 0.35, 0, 0.09, 0.7, 0.09, C.wood);
      g.box(0, 0.5, 0, 1.9, 0.06, 0.05, C.plank); g.box(0, 0.28, 0, 1.9, 0.06, 0.05, C.plank);
      break;
    case 'haystack':
      g.at(x, y, z, ry, s);
      g.ball(0, 0.45, 0, 0.75, C.wheat, { detail: 1, sy: 0.75, jitter: 0.08, flatBottom: true });
      g.cyl(0, 0.85, 0, 0.35, 0, 0.4, 7, C.wheat2);
      break;
    case 'fern':
      g.at(x, y, z, ry, s).wind(1.1, 0);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * 6.283, c = Math.cos(a), sn = Math.sin(a);
        g.tri([c * 0.05 - sn * 0.06, 0.02, sn * 0.05 + c * 0.06], [c * 0.05 + sn * 0.06, 0.02, sn * 0.05 - c * 0.06], [c * 0.62, 0.42, sn * 0.62], i % 2 ? C.fern : shade(C.fern, 1.15));
        g.tri([c * 0.05 + sn * 0.06, 0.02, sn * 0.05 - c * 0.06], [c * 0.05 - sn * 0.06, 0.02, sn * 0.05 + c * 0.06], [c * 0.62, 0.42, sn * 0.62], shade(C.fern, 0.8));
      }
      g.wind(0);
      break;
    case 'reeds':
      g.at(x, y - 0.1, z, ry, s).wind(1.5, 0);
      for (let i = 0; i < 7; i++) {
        const a = i * 2.4, rr = 0.08 + (i % 3) * 0.12, h = 1.0 + (i % 4) * 0.25;
        g.cyl(Math.cos(a) * rr, 0, Math.sin(a) * rr, 0.035, 0.015, h, 3, i % 2 ? C.reed : shade(C.reed, 0.85), { top: false });
        if (i % 3 === 0) g.cyl(Math.cos(a) * rr, h - 0.32, Math.sin(a) * rr, 0.05, 0.05, 0.22, 4, C.cattail);
      }
      g.wind(0);
      break;
    case 'lily':
      // y is the water line (stamped there); the prefab is built at 0
      g.at(x, y, z, ry, s);
      g.cyl(0, 0, 0, 0.42, 0.42, 0.02, 8, C.lily, { top: true });
      g.cyl(0.45, 0, 0.25, 0.3, 0.3, 0.02, 7, shade(C.lily, 1.12), { top: true });
      if (hash2(Math.floor(x * 7), Math.floor(z * 7), 5) > 0.5) g.ball(0.05, 0.08, 0.05, 0.1, C.lilyF, { detail: 0, sy: 0.7 });
      break;
    case 'heather':
      g.at(x, y, z, ry, s).wind(0.4, 0);
      g.ball(0, 0.22, 0, 0.42, C.heather, { detail: 1, jitter: 0.35, sy: 0.55 });
      g.ball(0.38, 0.18, 0.12, 0.3, C.heather2, { detail: 0, jitter: 0.35, sy: 0.55 });
      g.ball(-0.3, 0.16, -0.18, 0.28, shade(C.heather, 0.85), { detail: 0, jitter: 0.35, sy: 0.55 });
      g.wind(0);
      break;
    case 'ember':
      g.at(x, y - 0.05, z, ry, s);
      g.ball(0, 0.08, 0, 0.35, C.rock2, { detail: 0, jitter: 0.5, sy: 0.4 });
      g.box(0.05, 0.13, 0, 0.5, 0.04, 0.06, C.ember2, 0.6, 0);
      g.box(-0.1, 0.13, 0.1, 0.32, 0.04, 0.05, C.ember, -0.5, 0);
      break;
    case 'bigshroom':
      g.at(x, y, z, ry, s);
      g.cyl(0, 0, 0, 0.22, 0.17, 1.6, 7, C.shroomS);
      g.ball(0, 1.75, 0, 1.05, hash2(Math.floor(x), Math.floor(z), 3) > 0.5 ? C.glowcap : C.shroom, { detail: 1, sy: 0.45 });
      for (let i = 0; i < 5; i++) g.ball(Math.cos(i * 1.3) * 0.6, 1.95, Math.sin(i * 1.3) * 0.6, 0.1, C.shroomS, { detail: 0 });
      break;
    case 'gibbet':
      g.at(x, y, z, ry, s);
      g.box(0, 1.7, 0, 0.2, 3.4, 0.2, C.dead);
      g.box(0.6, 3.3, 0, 1.4, 0.16, 0.16, C.dead);
      g.box(1.1, 2.75, 0, 0.03, 0.9, 0.03, C.ore);
      g.cyl(1.1, 1.75, 0, 0.32, 0.32, 1.0, 6, C.ore, { top: false });
      g.box(1.1, 2.3, 0, 0.5, 0.05, 0.05, C.ore);
      break;
    case 'well':
      g.at(x, y, z, ry, s);
      g.cyl(0, 0, 0, 0.9, 0.9, 0.75, 10, C.stone, { top: false });
      g.cyl(0, 0.7, 0, 0.7, 0.7, 0.03, 10, C.black, { top: true });
      g.box(-0.8, 1.2, 0, 0.1, 1.5, 0.1, C.wood); g.box(0.8, 1.2, 0, 0.1, 1.5, 0.1, C.wood);
      g.roof(0, 1.85, 0, 1.9, 1.2, 0.6, C.slate, 0, 0.08);
      break;
    // ── blockers: s carries the collision radius ──
    case 'outcrop': {
      const r = s;
      g.at(x, y - 0.3, z, ry, 1, m);
      const col = zi === 2 ? C.rock2 : C.crag;
      // the lobes stay inside the collision circle (give or take a hand's width)
      g.ball(0, r * 0.55, 0, r * 0.97, col, { detail: 1, jitter: 0.22, sy: 0.8 });
      g.ball(r * 0.42, r * 0.3, r * 0.24, r * 0.55, shade(col, 1.1), { detail: 0, jitter: 0.28 });
      g.ball(-r * 0.4, r * 0.25, -r * 0.28, r * 0.5, shade(col, 0.88), { detail: 0, jitter: 0.28 });
      g.ball(r * 0.1, r * 1.15, -r * 0.1, r * 0.45, shade(col, 1.05), { detail: 0, jitter: 0.45 });
      break;
    }
    case 'spire': {
      const r = s;
      g.at(x, y - 0.4, z, ry, 1, m);
      g.cyl(0, 0, 0, r * 0.98, r * 0.3, r * 3.6, 6, C.spire, { tipX: r * 0.25, tipZ: -r * 0.1 });
      g.cyl(r * 0.45, 0, r * 0.3, r * 0.5, r * 0.08, r * 2.2, 5, C.spire2, { tipX: r * 0.2 });
      g.cyl(-r * 0.42, 0, -r * 0.24, r * 0.46, r * 0.05, r * 1.6, 5, shade(C.spire, 1.15), { tipX: -r * 0.15 });
      g.ball(0, 0.1, 0, r * 1.0, C.rock2, { detail: 0, jitter: 0.2, sy: 0.35 });
      break;
    }
    case 'oak': {
      // the whole tree grows by m, the trunk by 1/m less: same footprint
      const r = s / m;
      const leaf = zi === 3 || zi === 4 ? mix(C.leaf2, C.autumn, 0.5) : zi === 1 && hinterlandAt(x, z) ? mix(C.leaf, C.glowcap, 0.15) : shade(C.leaf, 0.9);
      g.at(x, y - 0.2, z, ry, m);
      g.cyl(0, 0, 0, r * 0.85, r * 0.5, 2.6, 8, shade(C.bark, 0.85), { bottom: false });
      for (let i = 0; i < 5; i++) { const a = i * 1.26; g.cyl(Math.cos(a) * r * 0.6, 0, Math.sin(a) * r * 0.6, r * 0.35, 0.05, 0.7, 4, shade(C.bark, 0.75), { tipX: Math.cos(a) * r * 0.5, tipZ: Math.sin(a) * r * 0.5 }); }
      g.wind(0.45, 3.0);
      g.ball(0, 4.2, 0, 2.6, leaf, { detail: 1, jitter: 0.2, sy: 0.75 });
      g.ball(1.6, 3.6, 0.6, 1.6, shade(leaf, 1.1), { detail: 1, jitter: 0.25 });
      g.ball(-1.5, 3.8, -0.4, 1.5, shade(leaf, 0.9), { detail: 1, jitter: 0.25 });
      g.ball(0.2, 5.2, -0.8, 1.4, shade(leaf, 1.05), { detail: 0, jitter: 0.25 });
      g.wind(0);
      break;
    }
    case 'bigpine': {
      const r = s / m;
      g.at(x, y - 0.2, z, ry, m);
      g.cyl(0, 0, 0, r * 0.6, r * 0.35, 2.0, 7, C.bark);
      g.wind(0.35, 1.5);
      for (let i = 0; i < 4; i++) g.cyl(0, 1.4 + i * 1.5, 0, 2.3 - i * 0.45, 0, 2.4, 8, shade(C.pine, 0.9 + i * 0.1));
      g.wind(0);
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
    default:
      passProp(g, k, x, y, z, s, r); // rev10: the passes' props (models_pass.js)
  }
  g.at();
}

/** rev10 caves: a glowcap's pale cap, and jet. */
const GLOWCAP = hex('#bff5dc'), JET = hex('#1b1820');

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
    // rev10 caves: pale mushrooms that glow, and a seam of black jet
    case 'glowcap':
      for (const [cx, cz, h, r] of [[0, 0, 0.42, 0.26], [0.28, 0.12, 0.3, 0.18], [-0.22, 0.18, 0.24, 0.15], [0.05, -0.26, 0.2, 0.13]]) {
        g.cyl(cx, 0, cz, 0.05, 0.04, h, 5, C.bone);
        g.ball(cx, h, cz, r, GLOWCAP, { detail: 0, sy: 0.45 });
      }
      break;
    case 'jet':
      g.ball(0, 0.3, 0, 0.55, C.stone, { detail: 0, jitter: 0.4, sy: 0.7 });
      g.box(0.15, 0.5, 0.3, 0.22, 0.14, 0.18, JET, 0.4);
      g.box(-0.2, 0.42, 0.28, 0.18, 0.12, 0.16, JET, 1.1);
      g.box(0.05, 0.66, -0.05, 0.16, 0.12, 0.14, JET, 0.7);
      break;
    default:
      passNode(g, k); // rev10: frostwort and sky-iron (models_pass.js)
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

/**
 * Decor items placed on home plots. Unit cell, origin at cell center.
 * links: for joining pieces (fences), N/E/S/W bits of touching neighbours in
 * plot space (N = toward the back, -z local); ry is then the plot's own turn.
 */
export function decor(g, k, x, y, z, ry, links = 0) {
  g.at(x, y, z, ry, 1);
  if (k === 'fence' && links) { fenceJoin(g, links); g.at(); return; }
  switch (k) {
    case 'bench': g.box(0, 0.3, 0, 0.8, 0.08, 0.3, C.plank); g.box(-0.32, 0.15, 0, 0.08, 0.3, 0.28, C.wood); g.box(0.32, 0.15, 0, 0.08, 0.3, 0.28, C.wood); break;
    case 'lantern': g.box(0, 0.7, 0, 0.08, 1.4, 0.08, C.wood); g.box(0, 1.45, 0, 0.2, 0.25, 0.2, C.fire); break;
    case 'flowerbed': g.box(0, 0.1, 0, 0.8, 0.2, 0.8, C.wood); g.box(0, 0.22, 0, 0.7, 0.06, 0.7, C.bark); for (let i = 0; i < 6; i++) g.ball(-0.25 + (i % 3) * 0.25, 0.32, -0.18 + Math.floor(i / 3) * 0.36, 0.1, [C.flowerV, C.flowerY, C.flowerR][i % 3], { detail: 0 }); break;
    case 'fence': for (const fx of [-0.4, 0, 0.4]) g.box(fx, 0.3, 0, 0.08, 0.6, 0.08, C.plank); for (const ry of [0.42, 0.2]) g.box(0, ry, 0, 1.0, 0.06, 0.04, C.plank); break;
    case 'well': g.cyl(0, 0, 0, 0.42, 0.42, 0.5, 8, C.stone); g.box(-0.38, 0.8, 0, 0.06, 0.8, 0.06, C.wood); g.box(0.38, 0.8, 0, 0.06, 0.8, 0.06, C.wood); g.roof(0, 1.15, 0, 0.9, 0.7, 0.35, C.slate, 0, 0.05); break;
    case 'cauldron': g.ball(0, 0.32, 0, 0.36, C.black, { detail: 0, sy: 0.8 }); g.cyl(0, 0.5, 0, 0.3, 0.3, 0.03, 8, C.witchBand, { top: true }); break;
    case 'herb_rack': g.box(-0.35, 0.5, 0, 0.06, 1.0, 0.06, C.wood); g.box(0.35, 0.5, 0, 0.06, 1.0, 0.06, C.wood); g.box(0, 0.95, 0, 0.8, 0.05, 0.05, C.wood); for (const hx of [-0.2, 0, 0.2]) g.cyl(hx, 0.6, 0, 0.08, 0.02, 0.3, 4, C.herb); break;
    case 'crystal_ball': g.cyl(0, 0, 0, 0.2, 0.12, 0.45, 6, C.wood); g.ball(0, 0.62, 0, 0.2, C.crystal, { detail: 1 }); break;
    case 'candles': for (let i = 0; i < 4; i++) { const cx = (i % 2) * 0.25 - 0.12, cz = Math.floor(i / 2) * 0.25 - 0.12; g.cyl(cx, 0, cz, 0.05, 0.05, 0.15 + i * 0.08, 5, C.bone); g.ball(cx, 0.2 + i * 0.08, cz, 0.04, C.fire, { detail: 0 }); } break;
    case 'trophy_rack': g.box(0, 0.7, 0, 0.9, 1.0, 0.08, C.wood); g.ball(0, 0.85, 0.1, 0.2, C.wolf, { detail: 0 }); g.cyl(-0.15, 0.95, 0.1, 0.05, 0, 0.3, 4, C.bone, { tipX: -0.2 }); g.cyl(0.15, 0.95, 0.1, 0.05, 0, 0.3, 4, C.bone, { tipX: 0.2 }); break;
    case 'weapon_stand': g.box(0, 0.05, 0, 0.7, 0.1, 0.3, C.wood); for (const wx of [-0.2, 0, 0.2]) g.box(wx, 0.55, 0, 0.04, 1.0, 0.04, C.silver); break;
    case 'map_table': g.box(0, 0.45, 0, 0.9, 0.06, 0.7, C.plank); g.box(0, 0.49, 0, 0.75, 0.01, 0.55, C.wall); for (const [tx, tz] of [[-0.38, -0.28], [0.38, -0.28], [-0.38, 0.28], [0.38, 0.28]]) g.box(tx, 0.22, tz, 0.06, 0.44, 0.06, C.wood); break;
    case 'banner': g.box(0, 0.9, 0, 0.06, 1.8, 0.06, C.wood); g.box(0.22, 1.35, 0, 0.42, 0.7, 0.03, C.hunterCape); break;
    // rev10 caves
    case 'jet_candlestand': g.cyl(0, 0, 0, 0.2, 0.08, 0.9, 6, JET); g.cyl(0, 0.9, 0, 0.18, 0.18, 0.04, 6, JET); for (const cx of [-0.1, 0.1]) { g.cyl(cx, 0.94, 0, 0.04, 0.04, 0.2, 5, C.bone); g.ball(cx, 1.16, 0, 0.04, C.fire, { detail: 0 }); } break;
    case 'pit_lamp': g.box(0, 0.6, 0, 0.06, 1.2, 0.06, C.wood); g.box(0.12, 1.15, 0, 0.2, 0.04, 0.04, C.rust); g.box(0.22, 1.0, 0, 0.16, 0.22, 0.16, C.rust); g.ball(0.22, 1.0, 0, 0.07, C.fire, { detail: 0 }); break;
    case 'glowcap_jar': g.cyl(0, 0, 0, 0.18, 0.18, 0.42, 7, C.crystal); g.cyl(0, 0.42, 0, 0.12, 0.12, 0.06, 7, C.wood); g.ball(0, 0.2, 0, 0.12, GLOWCAP, { detail: 0 }); break;
    case 'mother_eye': g.cyl(0, 0, 0, 0.35, 0.25, 0.4, 6, C.stone); g.ball(0, 0.75, 0, 0.36, C.eye, { detail: 1 }); g.ball(0, 0.75, 0.25, 0.16, C.pupil, { detail: 0 }); break;
  }
  g.at();
}

/**
 * A fence piece that meets its neighbours: a post in the middle and a run of
 * rails and pickets out to each linked edge, so lines, corners and T joins
 * read as one fence. Straight runs (only E/W or only N/S) span the full cell.
 */
function fenceJoin(g, m) {
  const ew = m & 10, ns = m & 5;
  const arms = [];
  if (ew && !ns) arms.push([1, 0, 1], [-1, 0, 1]);
  else if (ns && !ew) arms.push([0, -1, 1], [0, 1, 1]);
  else {
    if (m & 2) arms.push([1, 0, 1]);
    if (m & 8) arms.push([-1, 0, 1]);
    if (m & 1) arms.push([0, -1, 1]);
    if (m & 4) arms.push([0, 1, 1]);
  }
  g.box(0, 0.33, 0, 0.11, 0.66, 0.11, C.wood);
  for (const [dx, dz] of arms) {
    for (const ry of [0.42, 0.2]) g.box(dx * 0.25, ry, dz * 0.25, dx ? 0.5 : 0.04, 0.06, dz ? 0.5 : 0.04, C.plank);
    g.box(dx * 0.4, 0.3, dz * 0.4, 0.08, 0.6, 0.08, C.plank);
  }
}

// ── terrain ──────────────────────────────────────────────────────────
const ZC = [hex('#5c9a4f'), hex('#6e8043'), hex('#6c6673'), hex('#9a8449'), hex('#8aa24f')];
/** Hinterland ground: mossy hollows for witches, heather reach for hunters. */
const HL = { witch: hex('#4d7c5a'), hunter: hex('#9a7a52') };
const ROAD = hex('#8d7656'), ROAD_C = hex('#57505c'), CLIFF = hex('#7c736a'), CLIFF_TOP = hex('#9b9287'), PLOT = hex('#9a8c6c');
const MUD = hex('#5a4a36'), SAND = hex('#a8946a');
/** Biome palettes, parsed once. */
const BPAL = Object.fromEntries(Object.entries(BIOMES).map(([k, b]) => [k, [hex(b.ground), hex(b.ground2)]]));

/**
 * Ground colour at a point: the biome's two tones mixed by noise, blended
 * across region borders, then the road, mud banks, cliffs and embers.
 */
export function groundColor(x, z, h, seed, rp = regionPair(x, z)) {
  const a = Math.abs(z);
  const n = fbm(x * 0.09, z * 0.09, seed + 5, 2);
  const n2 = vnoise(x * 0.5, z * 0.5, seed + 11);
  const pa = BPAL[rp.a.biome], pb = BPAL[rp.b.biome];
  const ca = mix(pa[0], pa[1], Math.min(1, Math.max(0, n * 1.6 - 0.3)));
  const cb = mix(pb[0], pb[1], Math.min(1, Math.max(0, n * 1.6 - 0.3)));
  let c = mix(ca, cb, rp.t);
  c = shade(c, 0.9 + n2 * 0.18);
  // sunlit hilltops a touch warmer, hollows a touch cooler
  if (h > 1.5) c = mix(c, shade(c, 1.12), Math.min(1, (h - 1.5) / 5) * 0.5);
  const dr = Math.abs(x - roadX(z));
  if (dr < 2.6) c = mix(c, a < VALLEY.frontierEdge ? ROAD_C : ROAD, Math.min(1, (2.6 - dr) / 1.3) * 0.88);
  // wet banks: mud by the water's edge, pale sand in the shallows
  if (h < WATER_Y + 0.6) c = mix(c, h < WATER_Y ? SAND : MUD, Math.min(1, (WATER_Y + 0.6 - h) / 0.6) * 0.75);
  const out = outside(x, z);
  if (out > -2) c = mix(c, mix(CLIFF, CLIFF_TOP, Math.min(1, h / 8)), Math.min(1, (out + 2) / 3));
  return c;
}

/** Props whose shape depends on where they stand (their size is their collision radius). */
const BUILT_IN_PLACE = new Set(['outcrop', 'spire', 'oak', 'bigpine']);
/** Living things get a per-prop colour lean; stone and timber keep theirs. */
const TINTED = new Set(['tree', 'pine', 'bush', 'fern', 'grass', 'heather', 'hedge', 'reeds', 'wheat', 'bigshroom', 'mushroom', 'flowers']);
/** @type {Map<string, Geo>} */
const PREFABS = new Map();
/** A prop kind built once at the origin (per band and variant), smoothed, ready to stamp. */
export function prefab(k, zi, variant) {
  const key = k + '|' + zi + '|' + variant;
  let pf = PREFABS.get(key);
  if (pf) return pf;
  pf = new Geo();
  pf.seed = 31 + variant * 977 + k.length * 13 + zi * 7;
  // the x offset only feeds colour variety (autumn leaves, cap colours); the
  // shape is moved back to the origin after, because stamp() scales whatever
  // offset is left: a giant boulder (scale ~16) drew up to 17 m away from the
  // solid trunk the server knows (Ham, Dec 14: rocks didn't line up)
  const ox = variant * 0.37, oz = variant * 0.61;
  prop(pf, k, ox, 0, oz, 1, 0, zi);
  for (let o = 0; o < pf.n; o += STRIDE) { pf.v[o] -= ox; pf.v[o + 2] -= oz; }
  pf.smooth(0, pf.count, 0.8);
  PREFABS.set(key, pf);
  return pf;
}

/** Terrain beyond this far outside the outline is never drawn (it is hidden by the walls). */
export const WALL_DEPTH = 15;

const jit = (px, pz) => [px + (hash2(px, pz, 3) - 0.5) * 0.5, pz + (hash2(pz, px, 4) - 0.5) * 0.5];

/** The terrain mesh's grid spacing, in metres (buildChunk). */
const GROUND_STEP = 2;

/**
 * The height of the ground as drawn, not as the world's height field says:
 * buildChunk samples the field every GROUND_STEP metres at jittered points and
 * draws flat triangles between them, so on a slope or a bump the drawn ground
 * can sit a little above or below heightAt. Something laid flat on the ground
 * (the home ring) follows this, so it neither sinks into the triangles nor floats.
 * @param {any} world @param {number} x @param {number} z
 */
export function drawnGroundAt(world, x, z) {
  const G = world.groundAt || world.heightAt;
  const ci = Math.floor(x / GROUND_STEP), cj = Math.floor(z / GROUND_STEP);
  /** @param {number} i @param {number} j @returns {number[]} */
  const vert = (i, j) => { const [ax, az] = jit(i * GROUND_STEP, j * GROUND_STEP); return [ax, G(ax, az), az]; };
  // the jitter can push a corner a quarter metre over, so look in the cells around too
  for (let dj = 0; dj <= 2; dj++) {
    for (let di = 0; di <= 2; di++) {
      const i = ci + (di === 0 ? 0 : di === 1 ? -1 : 1), j = cj + (dj === 0 ? 0 : dj === 1 ? -1 : 1);
      const a = vert(i, j), b = vert(i + 1, j), c = vert(i + 1, j + 1), d = vert(i, j + 1);
      // the same two triangles buildChunk draws: a-c-b and a-d-c
      for (const [p, q, r] of [[a, c, b], [a, d, c]]) {
        const den = (q[2] - r[2]) * (p[0] - r[0]) + (r[0] - q[0]) * (p[2] - r[2]);
        if (Math.abs(den) < 1e-9) continue;
        const u = ((q[2] - r[2]) * (x - r[0]) + (r[0] - q[0]) * (z - r[2])) / den;
        const v = ((r[2] - p[2]) * (x - r[0]) + (p[0] - r[0]) * (z - r[2])) / den;
        const w = 1 - u - v;
        if (u >= -1e-6 && v >= -1e-6 && w >= -1e-6) return u * p[1] + v * q[1] + w * r[1];
      }
    }
  }
  return G(x, z);
}

/**
 * A flat ring laid on the ground as drawn, a little above it, in world space:
 * each corner follows the terrain triangles under it (drawnGroundAt) plus lift,
 * so on a slope it doesn't cut into the hill and flicker. Leaves g's transform
 * at identity.
 * @param {import('./geo.js').Geo} g @param {any} world
 * @param {number} cx @param {number} cz @param {number} r0 @param {number} r1 @param {number} n
 * @param {number[]} col @param {number} [lift]
 */
export function groundRing(g, world, cx, cz, r0, r1, n, col, lift = RING_LIFT) {
  g.at();
  const pt = (/** @type {number} */ a, /** @type {number} */ r) => {
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    return [x, drawnGroundAt(world, x, z) + lift, z];
  };
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    g.quad(pt(a0, r0), pt(a0, r1), pt(a1, r1), pt(a1, r0), col);
  }
  return g;
}
/** How far the home ring sits above the drawn ground, in metres: enough to clear it, too little to see a gap. */
export const RING_LIFT = 0.05;

/**
 * Static chunk meshes in [x0, x1) × [z0, z1): terrain + props + structures,
 * and a separate water sheet. Terrain normals come from the height field
 * itself, so neighbouring chunks meet without a lighting seam.
 * @param {any} world @param {any[]} props props already bucketed into this chunk
 * @returns {{g: Geo, water: Geo|null}}
 */
export function buildChunk(world, x0, z0, x1, z1, props, extras, opts = {}) {
  const variety = opts.variety ?? VARIETY_DEFAULT;
  const g = new Geo();
  g.seed = Math.abs(z0 * 31 + x0 * 17 + 7) || 3;
  const G = world.groundAt || world.heightAt;
  const H = world.heightAt;
  const step = GROUND_STEP;
  const nx = Math.round((x1 - x0) / step), nz = Math.round((z1 - z0) / step);
  const W = nx + 1;
  /** per-vertex position, normal, colour; shared by the six triangles around it */
  const P = new Array(W * (nz + 1)), N = new Array(W * (nz + 1)), Cc = new Array(W * (nz + 1)), skip = new Uint8Array(W * (nz + 1));
  // heights on the grid with a one-cell border, so each vertex's normal comes
  // from its neighbours' heights (the same numbers either side of a chunk
  // edge, so no seam), at one height sample per vertex
  const BW = nx + 3;
  const hg = new Float32Array(BW * (nz + 3));
  for (let j = -1; j <= nz + 1; j++) {
    for (let i = -1; i <= nx + 1; i++) {
      const px = x0 + i * step, pz = z0 + j * step;
      if (outside(px, pz) > WALL_DEPTH + 6) { hg[(j + 1) * BW + i + 1] = NaN; continue; }
      const [ax, az] = jit(px, pz);
      hg[(j + 1) * BW + i + 1] = G(ax, az);
    }
  }
  const hAt = (i, j) => hg[(j + 1) * BW + i + 1];
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const px = x0 + i * step, pz = z0 + j * step;
      const k = j * W + i;
      const h = hAt(i, j);
      if (outside(px, pz) > WALL_DEPTH + 3 || Number.isNaN(h)) { skip[k] = 1; continue; }
      const [ax, az] = jit(px, pz);
      P[k] = [ax, h, az];
      let hl = hAt(i - 1, j), hr = hAt(i + 1, j), hd = hAt(i, j - 1), hu = hAt(i, j + 1);
      if (Number.isNaN(hl)) hl = h; if (Number.isNaN(hr)) hr = h; if (Number.isNaN(hd)) hd = h; if (Number.isNaN(hu)) hu = h;
      const hx = hr - hl, hz = hu - hd;
      const l = Math.hypot(hx, 2 * step, hz);
      N[k] = [-hx / l, (2 * step) / l, -hz / l];
      Cc[k] = groundColor(ax, az, h, world.seed);
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * W + i, b = a + 1, c = a + W + 1, d = a + W;
      if (skip[a] || skip[b] || skip[c] || skip[d]) continue;
      if (outside(x0 + i * step + 1, z0 + j * step + 1) > WALL_DEPTH) continue;
      g.triN(P[a], P[c], P[b], Cc[a], Cc[c], Cc[b], N[a], N[c], N[b]);
      g.triN(P[a], P[d], P[c], Cc[a], Cc[d], Cc[c], N[a], N[d], N[c]);
    }
  }
  const zi = (z) => (z < -VALLEY.havenEdge ? 0 : z < -VALLEY.frontierEdge ? 1 : z <= VALLEY.frontierEdge ? 2 : z <= VALLEY.havenEdge ? 3 : 4);
  // scenery is stamped from prefabs (built and smoothed once); rocks big
  // enough to block your way, and the structures, are built in place
  // Sizes and tints are the drawing's own (scenery.js): a few of the trees,
  // rocks and odd things grow into giants, and tall ones carry the cutaway
  // mark so they dissolve when they stand between you and the camera.
  for (const p of props) {
    const y = H(p.x, p.z);
    if (BUILT_IN_PLACE.has(p.k)) continue;
    const variant = (Math.floor(p.x * 7.3) ^ Math.floor(p.z * 5.1)) & 3;
    // the scene works sizes out for the whole valley (p.m); a lone chunk
    // (tests, tools) asks for the wish without the neighbour checks
    // (tests, tools) asks for the wish without the neighbour checks; the
    // giants' sizes are the world's own (p.g), and p.hid marks a prop the
    // world left out because a giant's trunk now stands there
    const sc = p.m ?? (p.hid ? 0 : p.g ?? sceneryScale(p.k, p.x, p.z, variety));
    if (sc <= 0) continue;
    const wide = propWidth(p.k, sc);
    // a giant sits deeper, so its roots meet sloping ground on every side
    let sink = 0;
    if (sc > 1.3) {
      const rr = 0.25 * wide * p.s;
      sink = 0.06 * wide * p.s + Math.max(0, y - Math.min(H(p.x + rr, p.z), H(p.x - rr, p.z), H(p.x, p.z + rr), H(p.x, p.z - rr)));
    }
    g.stamp(prefab(p.k, zi(p.z), variant % 3), p.x, p.k === 'lily' ? WATER_Y + 0.03 : y - sink, p.z, p.s * wide, p.r, TINTED.has(p.k) ? sceneryTint(p.x, p.z) : null, CUTAWAY.has(p.k) ? CUT_FLAG : 0, p.s * sc);
  }
  const placed = g.count;
  for (const p of props) {
    if (!BUILT_IN_PLACE.has(p.k)) continue;
    const from = g.count;
    // a blocker's s is its collision radius; its own size (hs) only makes it taller
    prop(g, p.k, p.x, H(p.x, p.z), p.z, p.s, p.r, zi(p.z), (p.m ?? sceneryScale(p.k, p.x, p.z, variety)) * (p.hs ?? 1));
    if (CUTAWAY.has(p.k)) g.flag(from, g.count, CUT_FLAG);
  }
  // towns, camps and ruins are tall enough to hide you too
  const built = g.count;
  if (extras) extras(g, H, x0, z0, x1, z1);
  g.flag(built, g.count, CUT_FLAG);
  // rounded things read round; boxes and cut stone keep their edges
  g.smooth(placed, g.count, 0.8);

  // ── water: one sheet at the water line wherever the ground dips below it ──
  let water = null;
  if (world.waterAt) {
    const wg = new Geo();
    const wy = WATER_Y;
    const ws = 2;
    const depthAt = (x, z) => Math.max(0, Math.min(1, (wy - G(x, z)) / 1.1));
    const riverAt = (x, z) => { for (const R of RIVERS) if (Math.abs(z - riverZ(R, x)) < R.w + 3) return 1; return 0; };
    for (let z = z0; z < z1; z += ws) {
      for (let x = x0; x < x1; x += ws) {
        const h0 = G(x, z), h1 = G(x + ws, z), h2 = G(x + ws, z + ws), h3 = G(x, z + ws);
        if (Math.min(h0, h1, h2, h3) > wy + 0.02) continue;
        if (!(world.waterAt(x, z) > 0 || world.waterAt(x + ws, z + ws) > 0 || world.waterAt(x + ws, z) > 0 || world.waterAt(x, z + ws) > 0)) continue;
        if (outside(x + 1, z + 1) > 2) continue;
        const flow = riverAt(x + 1, z + 1);
        const murk = flow ? 0 : 1;
        const col = (px, pz) => [depthAt(px, pz), flow, murk];
        const A = [x, wy, z], B = [x + ws, wy, z], Cq = [x + ws, wy, z + ws], D = [x, wy, z + ws];
        wg.triW(A, Cq, B, col(x, z), col(x + ws, z + ws), col(x + ws, z));
        wg.triW(A, D, Cq, col(x, z), col(x, z + ws), col(x + ws, z + ws));
      }
    }
    if (wg.count) water = wg;
  }
  return { g, water };
}

/** Does this chunk hold any walkable ground (or wall worth drawing)? */
export function chunkVisible(x0, z0, x1, z1) {
  if (z1 < -VALLEY.half - WALL_DEPTH || z0 > VALLEY.half + WALL_DEPTH) return false;
  for (let z = z0; z <= z1; z += 6) {
    const [l, r] = edgesWide(Math.max(-VALLEY.half, Math.min(VALLEY.half, z)));
    if (x1 >= l - WALL_DEPTH && x0 <= r + WALL_DEPTH) return true;
  }
  // the passes climb out past the walls
  for (const P of PASSES) {
    if (x1 < P.box.x0 || x0 > P.box.x1 || z1 < P.box.z0 || z0 > P.box.z1) continue;
    for (let z = z0; z <= z1; z += 6) for (let x = x0; x <= x1; x += 6) if (outside(x, z) < WALL_DEPTH) return true;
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

/** A plank bridge carrying the road over a river: deck, rails, piles. */
function bridge(g, br) {
  const y = WATER_Y + DECK_Y;
  const L = br.len + 1.5;
  g.at(br.x, y, br.z, -br.rot);
  // deck planks laid across the road
  for (let i = 0; i < Math.ceil(L / 0.55); i++) {
    const z = -L / 2 + i * 0.55 + 0.27;
    g.box(0, 0, z, 4.2, 0.16, 0.5, shade(C.plank, 0.9 + ((i * 37) % 7) * 0.03), 0, 0.02);
  }
  // stringers and rails
  for (const sx of [-2.05, 2.05]) {
    g.box(sx, -0.22, 0, 0.22, 0.3, L, shade(C.wood, 0.8), 0, 0.02);
    g.box(sx, 0.75, 0, 0.12, 0.1, L, C.wood, 0, 0.02);
    for (let i = 0; i <= Math.floor(L / 1.6); i++) g.box(sx, 0.38, -L / 2 + i * 1.6 + 0.1, 0.14, 0.75, 0.14, shade(C.wood, 0.85), 0, 0.02);
  }
  // piles down into the water
  for (const sz of [-L / 4, L / 4]) for (const sx of [-1.9, 1.9]) g.cyl(sx, -2.0, sz, 0.16, 0.16, 2.0, 6, shade(C.bark, 0.8), { top: false });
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
    for (const br of world.bridges || []) if (inBox(br.x, br.z)) bridge(g, br);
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
    default: artProp(g, kind); // rev18: kegs, banners, brands, the clock
  }
  return g;
}


// ── delves ───────────────────────────────────────────────────────────
/**
 * The inside of a delve, built once when you walk in: floor tiles, walls
 * (low enough that the camera sees over them), dressing for the kind, the
 * torch sconces and the portal stones.
 * @param {any} layout from shared/delves.js genLayout @param {any} K delve kind
 */
/**
 * The dark over the parts of a delve nobody has seen yet: a flat-topped block
 * over each unseen run of floor and wall, tall enough to hide what is under it.
 */
export function shroudMesh(layout, seen, K, ox, oz) {
  const g = new Geo();
  const N = layout.N, T = 2;
  const H = K.look.wallH * 1.5 + 1.6;
  const col = mix(hex(K.look.fog), [0, 0, 0], 0.35);
  for (let z = 0; z < N; z++) {
    let run = -1;
    for (let x = 0; x <= N; x++) {
      // every unseen tile, deep rock too, so the dark doesn't give away the plan
      const dark = x < N && !seen[z * N + x];
      if (dark && run < 0) run = x;
      if (!dark && run >= 0) {
        const w = (x - run) * T;
        g.box(ox + run * T + w / 2, H / 2 - 0.2, oz + z * T + T / 2, w + 0.02, H, T + 0.02, col, 0, 0);
        run = -1;
      }
    }
  }
  return g;
}

export function delveMesh(layout, kind, K, ox, oz) {
  const g = new Geo();
  g.seed = 17;
  const N = layout.N, T = 2;
  const floor = (x, z) => x >= 0 && z >= 0 && x < N && z < N && layout.tiles[z * N + x] === 1;
  const f1 = hex(K.look.floor), f2 = hex(K.look.floor2), w1 = hex(K.look.wall), w2 = hex(K.look.wall2);
  const WH = K.look.wallH;
  for (let z = 0; z < N; z++) {
    for (let x = 0; x < N; x++) {
      const X = ox + x * T, Z = oz + z * T;
      if (floor(x, z)) {
        const n = hash2(x, z, 3);
        const col = mix(f1, f2, n);
        if (kind === 'crypt') {
          // flagstones with dark joints
          g.at(X + 1, 0, Z + 1).box(0, -0.05, 0, T - 0.08, 0.1, T - 0.08, shade(col, 0.95 + n * 0.1), 0, 0.02);
          g.at();
        } else {
          const j = (a, b) => (hash2(a, b, 9) - 0.5) * (kind === 'mine' ? 0.06 : 0.14);
          const A = [X, j(x, z), Z], B = [X + T, j(x + 1, z), Z], C2 = [X + T, j(x + 1, z + 1), Z + T], D = [X, j(x, z + 1), Z + T];
          g.triW(A, C2, B, col, shade(col, 1.04), col);
          g.triW(A, D, C2, shade(col, 0.97), col, shade(col, 1.04));
        }
        continue;
      }
      // rock next to floor becomes wall; deeper rock is left to the dark
      const edge = floor(x + 1, z) || floor(x - 1, z) || floor(x, z + 1) || floor(x, z - 1) || floor(x + 1, z + 1) || floor(x - 1, z - 1) || floor(x + 1, z - 1) || floor(x - 1, z + 1);
      if (!edge) continue;
      const n = hash2(x, z, 5);
      const h = WH * (0.85 + n * 0.35);
      const col = mix(w1, w2, n);
      g.at(X + 1, 0, Z + 1);
      if (kind === 'cave' || kind === 'mine') {
        g.ball((n - 0.5) * 0.4, h * 0.45, (hash2(z, x, 6) - 0.5) * 0.4, 1.25, col, { detail: 0, jitter: 0.45, sy: h / 1.6 });
        if (kind === 'mine' && n > 0.7) { g.box(0, h * 0.5, 0, 0.18, h, 0.18, C.wood); g.box(0, h, 0, 1.9, 0.16, 0.2, C.wood); }
      } else if (kind === 'glade') {
        g.wind(0.4, 0.5);
        g.ball(0, h * 0.5, 0, 1.2, mix(C.hedge, col, 0.5), { detail: 1, jitter: 0.3, sy: h / 1.5 });
        if (n > 0.82) { g.cyl(0.3, 0, 0.3, 0.2, 0.15, 2.4, 5, C.bark); g.ball(0.3, 3.0, 0.3, 1.3, shade(C.leaf, 0.75), { detail: 0, jitter: 0.3 }); }
        g.wind(0);
      } else {
        g.box(0, h / 2, 0, T, h, T, col, 0, 0.05);
        g.box(0, h + 0.08, 0, T + 0.1, 0.16, T + 0.1, shade(col, 1.15), 0, 0.02);
      }
      g.at();
    }
  }
  // dressing by kind
  for (const pr of layout.props) {
    const x = ox + pr.x, z = oz + pr.z;
    g.at(x, 0, z, pr.r);
    switch (kind) {
      case 'cave':
        g.cyl(0, 0, 0, 0.35, 0, 1.4 + (pr.r % 1), 5, C.rock2, { tipX: 0.1 });
        g.ball(0.5, 0.1, 0.2, 0.3, C.glowcap, { detail: 0, sy: 0.5 });
        break;
      case 'crypt':
        if (pr.r > 3) { g.box(0, 0.4, 0, 0.9, 0.8, 1.9, C.stone, 0, 0.04); g.box(0, 0.86, 0, 1.0, 0.12, 2.0, shade(C.stone, 1.1)); }
        else { prop(g, 'bones', x, 0, z, 1, pr.r, 2); g.at(x + 0.6, 0, z); for (let i = 0; i < 3; i++) g.cyl(i * 0.15, 0, i * 0.1, 0.05, 0.05, 0.25 + i * 0.1, 5, C.bone); }
        break;
      case 'glade':
        g.wind(1, 0);
        if (pr.r > 3) { g.cyl(0, 0, 0, 0.1, 0.07, 0.4, 5, C.shroomS); g.ball(0, 0.45, 0, 0.32, C.glowcap, { detail: 0, sy: 0.5 }); }
        else for (let i = 0; i < 5; i++) { const a = i * 1.3; g.box(Math.cos(a) * 0.35, 0.15, Math.sin(a) * 0.35, 0.04, 0.3, 0.04, C.leaf); g.box(Math.cos(a) * 0.35, 0.32, Math.sin(a) * 0.35, 0.13, 0.08, 0.13, [C.flowerV, C.flowerY, C.lilyF][i % 3]); }
        g.wind(0);
        break;
      case 'mine':
        if (pr.r > 3) { g.box(0, 0.35, 0, 0.7, 0.7, 0.7, C.plank, pr.r); g.box(0.5, 0.25, 0.4, 0.5, 0.5, 0.5, C.plank, pr.r + 1); }
        else { g.box(0, 0.05, 0, 0.12, 0.1, 2.0, C.ore); g.box(0.6, 0.05, 0, 0.12, 0.1, 2.0, C.ore); g.box(0.3, 0.45, 0.2, 0.9, 0.5, 0.7, C.wood); }
        break;
    }
    g.at();
  }
  // sconces (the light itself comes from point lights and particles)
  for (const t of layout.torches) {
    g.at(ox + t.x, 0, oz + t.z);
    g.box(0, 0.7, 0, 0.12, 1.4, 0.12, C.wood);
    g.cyl(0, 1.4, 0, 0.14, 0.2, 0.18, 6, C.ore);
    g.at();
  }
  // portal stones in the entrance room and the keeper's hall
  for (const p of [layout.start, layout.hall]) {
    g.at(ox + p.x, 0, oz + p.z);
    g.cyl(0, -0.05, 0, 2.1, 2.2, 0.15, 14, shade(C.stone, 0.8));
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; g.box(Math.cos(a) * 2.0, 0.55, Math.sin(a) * 2.0, 0.35, 1.1 + (i % 2) * 0.4, 0.35, C.rock2, -a); }
    g.at();
  }
  return g.smooth(0, g.count, 0.8);
}

/** A delve's mouth out in the valley: cave arch, crypt door, fairy arch, pit head. */
export function delveMouth(kind) {
  const g = new Geo();
  g.seed = kind.length * 11;
  switch (kind) {
    case 'cave':
      g.ball(-1.7, 1.0, 0, 1.4, C.rock2, { detail: 1, jitter: 0.3 });
      g.ball(1.7, 1.0, 0, 1.4, C.rock2, { detail: 1, jitter: 0.3 });
      g.ball(0, 2.5, -0.2, 1.6, shade(C.rock2, 1.1), { detail: 1, jitter: 0.3, sy: 0.6 });
      g.ball(0, 0.6, -0.9, 1.3, C.black, { detail: 0, sy: 0.8 });
      break;
    case 'crypt':
      g.box(0, 1.3, -0.6, 3.6, 2.6, 2.2, C.stone, 0, 0.03);
      g.roof(0, 2.6, -0.6, 3.6, 2.2, 1.0, C.slate, 0, 0.1);
      g.box(0, 0.9, 0.52, 1.3, 1.8, 0.05, C.black);
      g.box(-1.4, 1.1, 0.6, 0.35, 2.2, 0.35, shade(C.stone, 1.1)); g.box(1.4, 1.1, 0.6, 0.35, 2.2, 0.35, shade(C.stone, 1.1));
      g.box(0, 3.85, -0.6, 0.12, 0.9, 0.12, C.stone); g.box(0, 4.0, -0.6, 0.6, 0.12, 0.12, C.stone);
      break;
    case 'glade':
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; g.cyl(Math.cos(a) * 2.2, 0, Math.sin(a) * 2.2, 0.1, 0.08, 0.35, 5, C.shroomS); g.ball(Math.cos(a) * 2.2, 0.4, Math.sin(a) * 2.2, 0.22, C.glowcap, { detail: 0, sy: 0.5 }); }
      g.cyl(-1.3, 0, 0, 0.18, 0.12, 2.6, 5, C.bark, { tipX: 0.9 }); g.cyl(1.3, 0, 0, 0.18, 0.12, 2.6, 5, C.bark, { tipX: -0.9 });
      g.wind(0.5, 2);
      g.ball(0, 2.8, 0, 1.0, shade(C.leaf, 0.8), { detail: 1, jitter: 0.3, sy: 0.7 });
      g.wind(0);
      g.disc(1.6, 16, [0.05, 0.12, 0.08]);
      break;
    case 'mine':
      g.box(-1.2, 1.2, 0, 0.3, 2.4, 0.3, C.wood); g.box(1.2, 1.2, 0, 0.3, 2.4, 0.3, C.wood); g.box(0, 2.5, 0, 2.8, 0.3, 0.35, C.wood);
      g.ball(0, 1.2, -1.2, 2.0, C.rock2, { detail: 1, jitter: 0.3, sy: 0.8 });
      g.box(0, 1.1, -0.15, 2.1, 2.2, 0.05, C.black);
      g.box(0, 0.05, 1.2, 0.1, 0.1, 2.4, C.ore); g.box(0.7, 0.05, 1.2, 0.1, 0.1, 2.4, C.ore);
      g.box(1.8, 0.4, 1.0, 0.8, 0.8, 0.8, C.plank, 0.3);
      break;
  }
  return g.smooth(0, g.count, 0.8);
}

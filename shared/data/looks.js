// @ts-check
// How a House's heirs look. Four looks per faction, two women and two men,
// chosen when the House is founded. The robe or coat stays the faction's own;
// the look sets skin, hair, beard and the colour of the hat band, so the 3D
// heir and the portrait on the HUD card always match.
import { HAT_LOOK_PASS, BOOT_LOOK_PASS } from './items_pass.js';

/**
 * @typedef {{ name: string, sex: 'f'|'m', skin: string, hair: string, style: 'long'|'curls'|'short'|'braid'|'bun', beard: ''|'goatee'|'full'|'moustache', band: string }} Look
 */

/** @type {Record<'witch'|'hunter', Look[]>} */
export const LOOKS = {
  witch: [
    { name: 'Raven-haired', sex: 'f', skin: '#f0d2bd', hair: '#2a1d36', style: 'long', beard: '', band: '#3fc0ad' },
    { name: 'Bramble curls', sex: 'f', skin: '#b9825c', hair: '#7a3420', style: 'curls', beard: '', band: '#e07aa8' },
    { name: 'Ash-grey', sex: 'm', skin: '#e8c3a0', hair: '#8f8898', style: 'short', beard: 'goatee', band: '#c9a463' },
    { name: 'Moss-bearded', sex: 'm', skin: '#7a4e34', hair: '#3b2a1c', style: 'short', beard: 'full', band: '#8fe07a' },
  ],
  hunter: [
    { name: 'Wheat braid', sex: 'f', skin: '#edc9a8', hair: '#d2a85e', style: 'braid', beard: '', band: '#cfd4da' },
    { name: 'Dark bun', sex: 'f', skin: '#9a6646', hair: '#1c1410', style: 'bun', beard: '', band: '#e6c25a' },
    { name: 'Red-bearded', sex: 'm', skin: '#d9a27e', hair: '#7a3a1e', style: 'short', beard: 'full', band: '#cfd4da' },
    { name: 'Grey moustache', sex: 'm', skin: '#6e4630', hair: '#9a948a', style: 'short', beard: 'moustache', band: '#e6c25a' },
  ],
};

export const LOOK_COUNT = 4;

/** A small stable hash, so a House saved before looks existed keeps one look. @param {string} s */
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * A valid look index: the one asked for if it is one, else one picked from
 * the seed (the House's id), so it never changes between visits.
 * @param {any} v @param {string} [seed]
 */
export function cleanLook(v, seed = '') {
  const n = Number(v);
  if (Number.isInteger(n) && n >= 0 && n < LOOK_COUNT) return n;
  return hash(String(seed)) % LOOK_COUNT;
}

/** The look itself. @param {string} faction @param {any} i */
export function lookOf(faction, i) {
  const L = LOOKS[faction === 'hunter' ? 'hunter' : 'witch'];
  return L[cleanLook(i)] || L[0];
}

// ── What gear looks like on an heir ─────────────────────────────────
// The robe or coat takes a dye: by default the one its armor wears, or one
// the player picks (the heir's `dye`; null keeps the gear's). Hats and boots
// each have their own shape and colours. Trinkets show as a flicker at the
// chest now and then: colour by what the trinket does, brightness by its item
// level, number of glints by its tier. The 3D heir and the portrait read the
// same tables.

/** @typedef {{ name: string, a: string, b: string }} Dye  a: the robe or coat, b: sleeves, cape and trim */

/** @type {Dye[]} Never reorder: a saved choice is an index. Add new dyes at the end. */
export const DYES = [
  { name: 'Hedge violet', a: '#4b3672', b: '#6a4c9c' },
  { name: 'Tanner brown', a: '#6b4a2b', b: '#7d2b29' },
  { name: 'Moss green', a: '#3d5a32', b: '#5f7f45' },
  { name: 'Midnight', a: '#232a4a', b: '#3a4678' },
  { name: 'Crimson', a: '#6e1f24', b: '#9a3030' },
  { name: 'Ash grey', a: '#55525a', b: '#7a7680' },
  { name: 'Raven black', a: '#1f1a22', b: '#3a3040' },
  { name: 'Bone', a: '#b8ab90', b: '#8e7f62' },
  { name: 'Saffron', a: '#9a6a1e', b: '#c89a3a' },
  { name: 'Sea teal', a: '#1f5a5a', b: '#2f7f7a' },
  { name: 'Starlit', a: '#2a2f5e', b: '#8f7fd6' },
  { name: 'Moonsilver', a: '#6f7684', b: '#cfd4da' },
];

/** The faction's own dye, worn when no armor says otherwise. */
export const FACTION_DYE = { witch: 0, hunter: 1 };

/** The dye each piece of armor wears. Armor not listed wears the faction's. */
export const ARMOR_DYE = {
  patched_robe: 0, mothwing_shawl: 5, hexweave_robe: 3, briar_cloak: 2, starlit_vestments: 10,
  oilskin_coat: 1, rangers_leathers: 2, brigandine: 5, studded_jerkin: 6, moonsilver_mail: 11,
};

/** A saved dye choice, or null (wear the gear's). @param {any} v */
export const cleanDye = (v) => (Number.isInteger(v) && v >= 0 && v < DYES.length ? v : null);

/**
 * The dye an heir wears: their own choice, else their armor's, else the faction's.
 * @param {string} faction @param {any} choice @param {string} [armorKey]
 */
export function dyeOf(faction, choice, armorKey) {
  const c = cleanDye(choice);
  if (c != null) return c;
  if (armorKey && Object.hasOwn(ARMOR_DYE, armorKey)) return ARMOR_DYE[/** @type {keyof typeof ARMOR_DYE} */ (armorKey)];
  return FACTION_DYE[faction === 'hunter' ? 'hunter' : 'witch'];
}

/**
 * Hats. shape: cone (a witch's point), hood, brim (wide and low, feathered or
 * not), tricorn, cap (a feathercap that sweeps back), tall (a flat-topped
 * capotain). c: crown, band: hatband, f: a feather's colour, if it has one.
 * @type {Record<string, { shape: 'cone'|'hood'|'brim'|'tricorn'|'cap'|'tall', c: string, band: string, f?: string, star?: boolean, h?: number }>}
 */
export const HAT_LOOK = {
  pointed_hat: { shape: 'cone', c: '#3a2350', band: '#c9a463', h: 0.68 },
  hedge_hood: { shape: 'hood', c: '#4f6b3a', band: '#8a6a3a' },
  owlfeather_hat: { shape: 'brim', c: '#5a4630', band: '#2a1d14', f: '#e8dcc0' },
  starwoven_hat: { shape: 'cone', c: '#1e2a5c', band: '#cfd4da', star: true, h: 0.75 },
  tricorn: { shape: 'tricorn', c: '#2a221c', band: '#c9a463' },
  feathercap: { shape: 'cap', c: '#3f6a32', band: '#6b4a2b', f: '#c8382c' },
  // rev10 caves: an owl-eyed witch's hood and a miner's helm with its lamp
  owlglass_hood: { shape: 'hood', c: '#2c2a3a', band: '#c9b27a' },
  miners_helm: { shape: 'cap', c: '#6a5a3c', band: '#2a221c', f: '#f2d27a' },
  plumed_hat: { shape: 'brim', c: '#4a2a3a', band: '#c9a463', f: '#f2efe6' },
  capotain: { shape: 'tall', c: '#15110e', band: '#2a2420' },
  // rev10: the passes' warm hats
  ...HAT_LOOK_PASS,
};

/** Boots: the boot's colour, and its cuff or trim. @type {Record<string, { c: string, cuff: string, plate?: string }>} */
export const BOOT_LOOK = {
  red_slippers: { c: '#a3241f', cuff: '#d9a24a' },
  hedgewalkers: { c: '#5a3d24', cuff: '#4f6b3a' },
  nightwalk_boots: { c: '#241a30', cuff: '#8f7fd6' },
  moonstep_boots: { c: '#2a2f5e', cuff: '#cfd4da' },
  red_riding_boots: { c: '#8a1f1a', cuff: '#3d2b1d' },
  hobnail_boots: { c: '#3d2b1d', cuff: '#8a8478' },
  trackers_boots: { c: '#5c4a32', cuff: '#3d5a32' },
  silvered_greaves: { c: '#3d3a40', cuff: '#cfd4da', plate: '#cfd4da' },
  // rev10: the passes' boots
  ...BOOT_LOOK_PASS,
};

/**
 * The colour a trinket flickers, by what it does most: crit gold, health
 * red, thorns green, lifedrink crimson, swiftness sky blue; a keeper's
 * trophy burns violet whatever it does.
 * @param {{ crit?: number, hp?: number, thorns?: number, leech?: number, swift?: number, trophy?: string }} d
 * @returns {[number, number, number]}
 */
export function glintColour(d) {
  if (!d) return [1, 1, 1];
  if (d.trophy) return [0.8, 0.45, 1];
  const score = [
    [(d.crit || 0) / 0.05, [1, 0.85, 0.35]],
    [(d.hp || 0) / 30, [1, 0.35, 0.3]],
    [(d.thorns || 0) / 0.12, [0.45, 1, 0.45]],
    [(d.leech || 0) / 0.03, [0.85, 0.1, 0.3]],
    [(d.swift || 0) / 0.05, [0.45, 0.85, 1]],
  ];
  score.sort((x, y) => /** @type {number} */ (y[0]) - /** @type {number} */ (x[0]));
  return /** @type {[number, number, number]} */ (score[0][1]);
}

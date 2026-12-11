// @ts-check
// How a House's heirs look. Four looks per faction, two women and two men,
// chosen when the House is founded. The robe or coat stays the faction's own;
// the look sets skin, hair, beard and the colour of the hat band, so the 3D
// heir and the portrait on the HUD card always match.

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

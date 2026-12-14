// @ts-check
// Heir portraits: a painted bust in SVG, built from the House's look
// (shared/data/looks.js) so it matches the heir walking about in the world.
// Plain markup, so the HUD card, the founding screen and the quick panel can
// all show it with no images to fetch.
import { lookOf, DYES, HAT_LOOK } from '../../shared/data/looks.js';

let uid = 0;

/** Mix two #rrggbb colours: t=0 gives a, t=1 gives b. */
export function mixHex(a, b, t) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const A = p(a), B = p(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
const dark = (c, t) => mixHex(c, '#000000', t);
const light = (c, t) => mixHex(c, '#ffffff', t);

const KIN = {
  witch: { robe: '#4b3672', robe2: '#6a4c9c', hat: '#221a2e', glow: '#b88cff', back: '#2a1846' },
  hunter: { robe: '#6b4a2b', robe2: '#7d2b29', hat: '#2a221c', glow: '#ff9a52', back: '#3a2214' },
};

/**
 * The portrait as an SVG string, 100 x 100, round.
 * @param {'witch'|'hunter'|string} faction @param {number} look
 * @param {{ frame?: boolean, dye?: number, hat?: string }} [o] frame: draw the brass ring as well;
 *   dye: the robe's dye (shared/data/looks.js DYES); hat: the worn hat's key
 */
export function portraitSVG(faction, look, o = {}) {
  const f = faction === 'hunter' ? 'hunter' : 'witch';
  const D = o.dye != null ? DYES[o.dye] : null;
  const H = o.hat && Object.hasOwn(HAT_LOOK, o.hat) ? HAT_LOOK[o.hat] : null;
  const K = { ...KIN[f], ...(D ? { robe: D.a, robe2: D.b } : {}), ...(H ? { hat: H.c } : {}) };
  const L = lookOf(f, look);
  const id = 'pt' + (++uid);
  const skin = L.skin, hair = L.hair;
  const skinLo = dark(skin, 0.32), skinHi = light(skin, 0.22);
  const defs = `<defs>
    <clipPath id="${id}c"><circle cx="50" cy="50" r="47"/></clipPath>
    <radialGradient id="${id}bg" cx=".38" cy=".3" r=".85"><stop offset="0" stop-color="${light(K.glow, 0.25)}" stop-opacity=".9"/><stop offset=".35" stop-color="${mixHex(K.glow, K.back, 0.55)}"/><stop offset="1" stop-color="#0b0710"/></radialGradient>
    <radialGradient id="${id}sk" cx=".36" cy=".34" r=".8"><stop offset="0" stop-color="${skinHi}"/><stop offset=".55" stop-color="${skin}"/><stop offset="1" stop-color="${skinLo}"/></radialGradient>
    <linearGradient id="${id}rb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${light(K.robe2, 0.12)}"/><stop offset=".6" stop-color="${K.robe}"/><stop offset="1" stop-color="${dark(K.robe, 0.55)}"/></linearGradient>
    <linearGradient id="${id}ht" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${light(K.hat, 0.16)}"/><stop offset=".5" stop-color="${K.hat}"/><stop offset="1" stop-color="${dark(K.hat, 0.6)}"/></linearGradient>
    <linearGradient id="${id}hr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${light(hair, 0.25)}"/><stop offset=".5" stop-color="${hair}"/><stop offset="1" stop-color="${dark(hair, 0.5)}"/></linearGradient>
    <linearGradient id="${id}lt" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5a4029"/><stop offset=".5" stop-color="#3d2b1d"/><stop offset="1" stop-color="#22170e"/></linearGradient>
    <radialGradient id="${id}vg" cx=".5" cy=".45" r=".62"><stop offset=".62" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient>
    <linearGradient id="${id}br" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff0c4"/><stop offset=".35" stop-color="#d8b06a"/><stop offset=".7" stop-color="#8a6230"/><stop offset="1" stop-color="#4a3218"/></linearGradient>
  </defs>`;
  let s = `<rect width="100" height="100" fill="url(#${id}bg)"/>`;
  // a few warm motes, like dust in candlelight
  for (const [x, y, r] of [[18, 30, 1.1], [80, 24, 0.8], [74, 44, 0.6], [24, 52, 0.7]]) s += `<circle cx="${x}" cy="${y}" r="${r}" fill="${light(K.glow, 0.5)}" opacity=".5"/>`;

  // hair that falls behind the shoulders
  if (L.style === 'long') s += `<path d="M30 40 C26 60 26 78 30 92 L70 92 C74 78 74 60 70 40 Z" fill="url(#${id}hr)"/>`;
  if (L.style === 'curls') {
    s += `<path d="M30 40 C24 56 24 74 30 86 L70 86 C76 74 76 56 70 40 Z" fill="${dark(hair, 0.25)}"/>`;
    for (const [x, y, r] of [[30, 46, 6], [27, 56, 6.5], [28, 67, 6.5], [32, 78, 6], [70, 46, 6], [73, 56, 6.5], [72, 67, 6.5], [68, 78, 6]]) s += `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#${id}hr)" stroke="${dark(hair, 0.4)}" stroke-width=".6"/>`;
  }
  if (L.style === 'bun') s += `<circle cx="64" cy="31" r="8" fill="url(#${id}hr)"/>`;

  // shoulders and chest
  if (f === 'witch') {
    s += `<path d="M8 100 C10 80 24 70 50 70 C76 70 90 80 92 100 Z" fill="url(#${id}rb)"/>`;
    // a high collar, folded open at the throat, lined in the band colour
    s += `<path d="M33 71 L42 86 L50 76 L58 86 L67 71 C60 67 40 67 33 71 Z" fill="${dark(K.robe, 0.35)}"/>`;
    s += `<path d="M42 86 L50 76 L58 86" fill="none" stroke="${L.band}" stroke-width="1.4" opacity=".85"/>`;
    // a crescent pendant
    s += `<circle cx="50" cy="84" r="3" fill="${light(L.band, 0.3)}"/><circle cx="51.4" cy="83.2" r="2.5" fill="${dark(K.robe, 0.35)}"/>`;
    // fold shadows
    s += `<path d="M24 100 C26 90 30 82 36 77" stroke="${dark(K.robe, 0.6)}" stroke-width="2" fill="none" opacity=".6"/><path d="M76 100 C74 90 70 82 64 77" stroke="${dark(K.robe, 0.6)}" stroke-width="2" fill="none" opacity=".6"/>`;
  } else {
    // coat, a red cape over the shoulders, a shirt at the throat
    s += `<path d="M8 100 C10 80 24 70 50 70 C76 70 90 80 92 100 Z" fill="url(#${id}rb)"/>`;
    s += `<path d="M44 70 L50 84 L56 70 Z" fill="#e9dcc2"/><path d="M50 74 L50 84" stroke="#b9a888" stroke-width=".8"/>`;
    s += `<path d="M12 92 C14 78 26 71 40 70 L36 80 C28 82 20 88 18 100 L10 100 Z" fill="${K.robe2}"/>`;
    s += `<path d="M88 92 C86 78 74 71 60 70 L64 80 C72 82 80 88 82 100 L90 100 Z" fill="${dark(K.robe2, 0.2)}"/>`;
    // the bandolier: over the left shoulder, across the chest, to the right hip
    s += `<path d="M30 74 L36 72 L76 100 L66 100 Z" fill="url(#${id}lt)" stroke="#1a110a" stroke-width=".6"/>`;
    for (let i = 0; i < 3; i++) {
      const t = 0.3 + i * 0.2, x = 33 + (71 - 33) * t, y = 73 + (100 - 73) * t;
      s += `<rect x="${(x - 1.6).toFixed(1)}" y="${(y - 5.5).toFixed(1)}" width="3.2" height="6.5" rx="1" transform="rotate(-36 ${x.toFixed(1)} ${y.toFixed(1)})" fill="#cfd4da" stroke="#5a5f66" stroke-width=".5"/>`;
    }
    s += `<rect x="47" y="83" width="7" height="5.5" rx="1" transform="rotate(-36 50.5 85.7)" fill="none" stroke="#e6c25a" stroke-width="1.3"/>`;
  }

  // neck and head
  s += `<path d="M43 60 L43 72 C46 75 54 75 57 72 L57 60 Z" fill="${dark(skin, 0.22)}"/>`;
  s += `<ellipse cx="34.5" cy="50" rx="3" ry="4.6" fill="${dark(skin, 0.12)}"/><ellipse cx="65.5" cy="50" rx="3" ry="4.6" fill="${dark(skin, 0.25)}"/>`;
  s += `<path d="M35 44 C35 33 42 28 50 28 C58 28 65 33 65 44 C65 56 59 66 50 67 C41 66 35 56 35 44 Z" fill="url(#${id}sk)"/>`;
  // cheeks, a warm flush from the fire
  s += `<ellipse cx="41" cy="54" rx="4" ry="2.6" fill="#e0606a" opacity=".16"/><ellipse cx="59" cy="54" rx="4" ry="2.6" fill="#e0606a" opacity=".12"/>`;
  // eyes, brows, nose and mouth
  const brow = dark(hair, 0.15);
  s += `<path d="M39 43.5 Q43 41.5 46.5 43.2" stroke="${brow}" stroke-width="1.5" fill="none" stroke-linecap="round"/><path d="M53.5 43.2 Q57 41.5 61 43.5" stroke="${brow}" stroke-width="1.5" fill="none" stroke-linecap="round"/>`;
  for (const x of [42.8, 57.2]) {
    s += `<ellipse cx="${x}" cy="47.6" rx="2.8" ry="1.9" fill="#f6efe6"/><circle cx="${x + 0.3}" cy="47.7" r="1.45" fill="${f === 'witch' ? '#5b3f8a' : '#4f3a24'}"/><circle cx="${x + 0.3}" cy="47.7" r=".7" fill="#120c10"/><circle cx="${x - 0.2}" cy="47.1" r=".45" fill="#fff"/>`;
    s += `<path d="M${x - 3} 46.6 Q${x} 44.9 ${x + 3} 46.6" stroke="${dark(skin, 0.6)}" stroke-width=".8" fill="none"/>`;
  }
  s += `<path d="M50 48 L48 56 Q50 57.4 52.4 56.2" stroke="${dark(skin, 0.38)}" stroke-width="1" fill="none" stroke-linecap="round"/>`;
  const lip = L.sex === 'f' ? mixHex(skin, '#b0404a', 0.45) : dark(skin, 0.35);
  s += `<path d="M45.6 60.2 Q50 62.6 54.4 60.2" stroke="${lip}" stroke-width="${L.sex === 'f' ? 1.6 : 1.2}" fill="none" stroke-linecap="round"/>`;

  // beards
  if (L.beard === 'full') s += `<path d="M36 50 C37 60 42 70 50 71 C58 70 63 60 64 50 C61 58 56 61 50 61.5 C44 61 39 58 36 50 Z" fill="url(#${id}hr)"/><path d="M44 59 Q50 57 56 59 Q50 60.5 44 59 Z" fill="${dark(hair, 0.2)}"/>`;
  if (L.beard === 'goatee') s += `<path d="M46 62 Q50 70 54 62 Q50 64 46 62 Z" fill="url(#${id}hr)"/><path d="M44.5 58.6 Q50 56.6 55.5 58.6 Q50 59.6 44.5 58.6 Z" fill="${hair}"/>`;
  if (L.beard === 'moustache') s += `<path d="M42.5 59.8 Q46 56.4 50 58.3 Q54 56.4 57.5 59.8 Q54 58.6 50 59.6 Q46 58.6 42.5 59.8 Z" fill="url(#${id}hr)"/><path d="M38 54 Q40 64 50 66.5 Q60 64 62 54" stroke="${dark(skin, 0.3)}" stroke-width=".6" fill="none" opacity=".5"/>`;

  // hair framing the face, in front
  if (L.style === 'long') s += `<path d="M35 44 C34 34 41 29 50 29 C59 29 66 34 65 44 C62 38 58 35 54 36 C50 37 44 37 40 40 C38 41 36 43 35 44 Z" fill="url(#${id}hr)"/><path d="M35 42 C33 52 33 62 34 70 L38 70 C37 60 37 50 38 42 Z" fill="url(#${id}hr)"/><path d="M65 42 C67 52 67 62 66 70 L62 70 C63 60 63 50 62 42 Z" fill="url(#${id}hr)"/>`;
  if (L.style === 'curls') {
    s += `<path d="M34 46 C32 34 40 28 50 28 C60 28 68 34 66 46 C63 40 58 37 52 38 C46 37 39 39 34 46 Z" fill="url(#${id}hr)"/>`;
    for (const [x, y] of [[40, 37], [46.5, 35.5], [53.5, 35.5], [60, 37]]) s += `<circle cx="${x}" cy="${y}" r="3.6" fill="url(#${id}hr)" stroke="${dark(hair, 0.4)}" stroke-width=".5"/>`;
  }
  if (L.style === 'short') s += `<path d="M35 44 C34 33 41 28 50 28 C59 28 66 33 65 44 C62 39 57 37 50 37 C43 37 38 39 35 44 Z" fill="url(#${id}hr)"/><path d="M35 44 L36.5 50 L37.5 44 Z M65 44 L63.5 50 L62.5 44 Z" fill="${hair}"/>`;
  if (L.style === 'braid') {
    s += `<path d="M35 44 C34 33 41 28 50 28 C59 28 66 33 65 44 C61 38 55 36 49 37 C43 37 38 40 35 44 Z" fill="url(#${id}hr)"/>`;
    for (let i = 0; i < 5; i++) s += `<ellipse cx="${(63 + i * 1.6).toFixed(1)}" cy="${56 + i * 6}" rx="3.4" ry="3.6" fill="url(#${id}hr)" stroke="${dark(hair, 0.35)}" stroke-width=".6"/>`;
    s += `<rect x="68" y="85" width="5" height="2.4" rx="1" fill="#7d2b29"/>`;
  }
  if (L.style === 'bun') s += `<path d="M35 45 C34 33 41 28 50 28 C59 28 66 33 65 45 C61 39 56 36.5 50 36.5 C44 36.5 39 39 35 45 Z" fill="url(#${id}hr)"/>`;

  // hats: the faction's own, or the worn hat's shape and colours
  const band = H ? H.band : L.band;
  const shape = H ? H.shape : f === 'witch' ? 'cone' : 'plain';
  const brim = (rx, ry) => `<ellipse cx="50" cy="34" rx="${rx}" ry="${ry + 1}" fill="${dark(K.hat, 0.3)}"/><ellipse cx="50" cy="33" rx="${rx - 1.5}" ry="${ry}" fill="url(#${id}ht)"/>`;
  const plume = (col) => `<path d="M60 26 C66 14 74 8 82 6 C78 12 72 20 64 29 Z" fill="${col}"/><path d="M61 27 C67 17 74 11 80 8" stroke="${dark(col, 0.3)}" stroke-width=".8" fill="none"/>`;
  if (shape === 'cone') {
    const tall = H?.h ? (H.h - 0.55) * 30 : 0;
    s += brim(33, 6);
    s += `<path d="M36 33 C38 22 42 ${12 - tall} 50 ${6 - tall} C54 ${3 - tall} 60 ${2 - tall} 66 ${5 - tall} C60 ${6 - tall} 57 10 58 16 C60 22 62 28 64 33 Z" fill="url(#${id}ht)"/>`;
    s += `<path d="M37 29.5 C45 31.5 56 31.5 63.6 29.5 L64 33 C56 35 45 35 36 33 Z" fill="${band}"/>`;
    s += `<rect x="47.5" y="29.4" width="5" height="4.6" rx=".8" fill="none" stroke="url(#${id}br)" stroke-width="1.3"/>`;
    s += `<path d="M45 12 C42 18 40 24 39 30" stroke="${light(K.hat, 0.3)}" stroke-width="1.1" fill="none" opacity=".6"/>`;
    if (H?.star) s += `<circle cx="66" cy="${5 - tall}" r="3.4" fill="#bfe6ff"/><circle cx="66" cy="${5 - tall}" r="6" fill="#bfe6ff" opacity=".25"/>`;
  } else if (shape === 'hood') {
    s += `<path d="M28 60 C26 36 36 22 50 22 C64 22 76 30 80 18 C80 30 74 36 72 44 C73 52 72 60 70 66 C66 50 62 40 50 40 C38 40 34 50 30 66 Z" fill="url(#${id}ht)"/>`;
    s += `<path d="M31 64 C33 48 40 40 50 40 C60 40 67 48 69 64" stroke="${band}" stroke-width="2" fill="none"/>`;
  } else if (shape === 'cap') {
    s += `<path d="M34 35 C34 24 42 18 52 18 C62 18 70 16 84 10 C78 18 72 26 66 35 Z" fill="url(#${id}ht)"/>`;
    s += `<path d="M33 35 C42 31 58 31 67 35 L66 38 C57 34.5 43 34.5 34 38 Z" fill="${band}"/>`;
    s += plume(H?.f || '#c8382c');
  } else if (shape === 'tricorn') {
    s += `<path d="M14 30 C30 38 70 38 86 30 C80 36 70 40 50 40 C30 40 20 36 14 30 Z" fill="${dark(K.hat, 0.3)}"/>`;
    s += `<path d="M38 33 L39 19 C43 16 57 16 61 19 L62 33 Z" fill="url(#${id}ht)"/>`;
    s += `<path d="M12 28 C24 36 38 30 50 26 C62 30 76 36 88 28 C84 36 70 40 50 39 C30 40 16 36 12 28 Z" fill="url(#${id}ht)" stroke="${band}" stroke-width="1.2"/>`;
  } else {
    // brim (with or without a feather), plain and tall
    const top = shape === 'tall' ? 6 : 17;
    s += brim(shape === 'tall' ? 31 : 34, shape === 'tall' ? 6 : 6.4);
    s += `<path d="M37 33 L38.5 ${top} C42 ${top - 3} 58 ${top - 3} 61.5 ${top} L63 33 Z" fill="url(#${id}ht)"/>`;
    s += `<path d="M38.6 ${top - 1.4} C43 ${top - 3.6} 57 ${top - 3.6} 61.4 ${top - 1.4} C57 ${top + 0.2} 43 ${top + 0.2} 38.6 ${top - 1.4} Z" fill="${light(K.hat, 0.1)}"/>`;
    s += `<path d="M37.6 27 C45 29 55 29 62.4 27 L62.8 31.5 C55 33.4 45 33.4 37.2 31.5 Z" fill="${band}" opacity=".95"/>`;
    s += `<rect x="47" y="27.2" width="6" height="5" rx=".8" fill="none" stroke="${shape === 'tall' ? '#cfd4da' : '#5a5f66'}" stroke-width="1.2"/>`;
    if (H?.f) s += plume(H.f);
  }

  // light: a warm key from the upper left, a rim of the faction's colour on the right
  s += `<path d="M64 45 C64.5 53 61 61 55.5 65" stroke="${light(K.glow, 0.3)}" stroke-width="1.1" fill="none" opacity=".45" stroke-linecap="round"/>`;
  s += `<path d="M90 96 C88 84 80 76 70 72" stroke="${K.glow}" stroke-width="1.6" fill="none" opacity=".4"/>`;
  s += `<rect width="100" height="100" fill="url(#${id}vg)"/>`;

  let out = `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" class="portrait" role="img" aria-label="${L.name}">${defs}<g clip-path="url(#${id}c)">${s}</g>`;
  if (o.frame) out += `<circle cx="50" cy="50" r="47.5" fill="none" stroke="url(#${id}br)" stroke-width="4"/><circle cx="50" cy="50" r="45.2" fill="none" stroke="#120c10" stroke-width="1.2" opacity=".8"/>`;
  return out + '</svg>';
}

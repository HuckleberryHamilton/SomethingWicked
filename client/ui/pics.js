// @ts-check
// The painted pictures of abilities, gear and goods (web/art/, made by
// tools/art/cut.py). Every one also has a drawn icon in the page's sprite: that
// is what shows until its picture has arrived, and in places too small for paint.
import { PIC_TABLE } from './pic-table.js';

const COLS = 8;
/** @type {Map<string, {g: string, at: string}>} */
const AT = new Map();
for (const [g, keys] of Object.entries(PIC_TABLE)) {
  const rows = Math.ceil(keys.length / COLS);
  keys.forEach((k, i) => AT.set(k, { g, at: `${(i % COLS) / (COLS - 1) * 100}% ${rows > 1 ? Math.floor(i / COLS) / (rows - 1) * 100 : 0}%` }));
}
// two bottles or one, it is the same brew
const same = AT.get('tr-healing-draught');
if (same) AT.set('tr-healing-draughts', same);

/** @type {Set<string>} */
const asked = new Set();
/** Fetch a group the first time one of its pictures is wanted; it shows everywhere at once when it has arrived. @param {string} g */
function want(g) {
  if (asked.has(g) || typeof Image === 'undefined') return;
  asked.add(g);
  // the build names this module ?v=<build>: the pictures go by the same name
  const url = new URL(`../../art/${g}.webp${new URL(import.meta.url).search}`, import.meta.url).href;
  fetch(url).then((r) => r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))).then(async (b) => {
    // kept as a blob, so the styles never ask the line for it a second time
    const kept = URL.createObjectURL(b);
    const img = new Image();
    img.src = kept;
    await img.decode();
    const root = document.documentElement;
    root.style.setProperty(`--art-${g}`, `url("${kept}")`);
    root.classList.add(`has-${g}`);
  }).catch(() => { setTimeout(() => asked.delete(g), 20000); }); // no line just now: the drawn icons stay, ask again later
}

/** An icon at a size where paint reads: the picture if there is one. @param {string} name */
export function pic(name) {
  const p = AT.get(name);
  if (p) want(p.g);
  return `<svg${p ? ` class="art art-${p.g}" style="background-position:${p.at}"` : ''}><use href="#i-${name}"/></svg>`;
}

/** Give an icon already on the page another picture. @param {Element|null|undefined} box what holds the svg @param {string} name */
export function setPic(box, name) {
  const svg = /** @type {SVGElement|null|undefined} */ (box?.querySelector('svg'));
  if (!svg) return;
  const p = AT.get(name);
  if (p) want(p.g);
  svg.setAttribute('class', p ? `art art-${p.g}` : '');
  svg.style.backgroundPosition = p ? p.at : '';
  svg.querySelector('use')?.setAttribute('href', '#i-' + name);
}

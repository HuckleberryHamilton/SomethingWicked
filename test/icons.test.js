// @ts-check
// rev13: every icon the data or the UI names must be drawn in the sprite in
// web/index.html, or the game shows an empty square where it should be.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ITEMS, RESOURCES } from '../shared/data/items.js';
import { PIC_TABLE } from '../client/ui/pic-table.js';
import { ABILITIES, AFFINITIES, RELICS, BOONS } from '../shared/data/progression.js';

const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
const drawn = new Set([...html.matchAll(/<symbol id="i-([a-z0-9-]+)"/g)].map((m) => m[1]));
const has = (name, what) => assert.ok(drawn.has(name), `${what}: no symbol i-${name}`);

test('the sprite has no symbol drawn twice', () => {
  const all = [...html.matchAll(/<symbol id="(i-[a-z0-9-]+)"/g)].map((m) => m[1]);
  assert.equal(all.length, new Set(all).size);
});

test('every item, material, ability, relic, calling and boon has a drawn icon', () => {
  for (const [k, d] of Object.entries(ITEMS)) has(d.icon, `item ${k}`);
  for (const [k, d] of Object.entries(RESOURCES)) has(d.icon, `material ${k}`);
  for (const a of [...ABILITIES.witch, ...ABILITIES.hunter, ...RELICS]) has(a.icon, `ability ${a.key}`);
  for (const [k, A] of Object.entries(AFFINITIES)) {
    has(A.icon, `calling ${k}`);
    has(A.crest, `calling ${k} crest`);
    for (const a of A.abilities) has(a.icon, `ability ${a.key}`);
  }
  for (const [k, b] of Object.entries(BOONS)) has(/** @type {any} */ (b).icon, `boon ${k}`);
});

test('every literal icon name in the client is drawn', () => {
  const dir = new URL('../client/', import.meta.url);
  const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.js'));
  const pats = [/#i-([a-z][a-z0-9-]*)"/g, /\bicon\('([a-z][a-z0-9-]*)'\)/g, /\bicon: '([a-z][a-z0-9-]*)'/g];
  let n = 0;
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    for (const re of pats) for (const m of src.matchAll(re)) { has(m[1], `client/${f}`); n++; }
  }
  for (const m of html.matchAll(/<use href="#i-([a-z0-9-]+)"/g)) { has(m[1], 'web/index.html'); n++; }
  assert.ok(n > 40, 'found the icon names');
});

test('every ability, item, material and crest has its painted picture, over a drawn icon', () => {
  const all = Object.values(PIC_TABLE).flat();
  assert.equal(all.length, new Set(all).size, 'no picture twice');
  for (const k of all) has(k, 'picture');
  const css = readFileSync(new URL('../web/styles.css', import.meta.url), 'utf8');
  for (const [g, keys] of Object.entries(PIC_TABLE)) {
    const b = readFileSync(new URL(`../web/art/${g}.webp`, import.meta.url));
    assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12), 'RIFFWEBP');
    // eight across, 128 px a cell (VP8X holds width and height less one)
    assert.equal(b.toString('latin1', 12, 16), 'VP8X');
    assert.equal(b.readUIntLE(24, 3) + 1, 1024, g);
    assert.equal(b.readUIntLE(27, 3) + 1, Math.ceil(keys.length / 8) * 128, g);
    assert.ok(css.includes(`.has-${g} .art-${g} {`) && css.includes(`.has-${g} .art-${g} use`), `styles for ${g}`);
  }
  const pics = new Set(all);
  const want = [...Object.values(ITEMS), ...Object.values(RESOURCES), ...ABILITIES.witch, ...ABILITIES.hunter, ...RELICS, ...Object.values(AFFINITIES).flatMap((A) => A.abilities)].map((d) => d.icon);
  for (const k of [...want, ...Object.values(AFFINITIES).map((A) => A.crest)]) assert.ok(pics.has(/** @type {string} */ (k)), `no picture for ${k}`);
});

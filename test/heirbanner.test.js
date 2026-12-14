// The heir's banner under the vial: nothing on it is cut short. The House
// and which of the line each get their own line, the cloth grows to hold
// them, and what hangs under the card follows the cloth's real length.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../web/styles.css');
const hud = read('../client/ui/hud.js');
const html = read('../web/index.html');
const rule = (sel) => {
  const i = css.lastIndexOf('\n' + sel + ' {') + 1;
  assert.ok(i > 0, `no rule for ${sel}`);
  return css.slice(i, css.indexOf('}', i));
};

test('the House line wraps instead of being cut off with an ellipsis', () => {
  const r = rule('#card .ntext .house');
  assert.ok(!/text-overflow:\s*ellipsis/.test(r));
  assert.ok(!/white-space:\s*nowrap/.test(r));
  assert.match(r, /font: italic 600 12px/, 'HUD text stays at 12 px or more');
});

test('which of the line sits on its own line, and the House name is escaped', () => {
  assert.match(hud, /<span class="hn">House of \$\{esc\(inv\.house\.name\)\}<\/span>/);
  assert.match(hud, /<span class="hl">\$\{ordinal\(gen\)\} of the line<\/span>/);
});

test('the banner is as long as its lines: the card has no fixed height and the name is in its flow', () => {
  const card = rule('#card');
  assert.ok(!/(^|[ ;])height:/.test(card.replace(/min-height/g, '')), 'no fixed height');
  assert.match(card, /min-height: calc\(var\(--vsh\) \+ 44px\)/);
  assert.match(rule('#card .ntext'), /position: relative/);
});

test('what hangs under the card follows its real length', () => {
  assert.match(hud, /setProperty\('--cardh', card\.offsetHeight \+ 'px'\)/);
  for (const sel of ['#qp', 'body.mapleft #sub', '#leftcol', 'body.mapleft #leftcol']) assert.match(rule(sel), /var\(--cardh/, sel);
  assert.ok(!/var\(--vsh\) \+ (46|48|52)px/.test(css), 'no offsets left that assume the old fixed card');
});

test('the swallowtail of the cloth, its trim and its shading agree, and stay clear of the text', () => {
  const bk = html.match(/class="bk" d="M3 2H97V100L50 ([\d.]+)L3 100Z"/);
  const tr = html.match(/class="tr" d="M8 2V([\d.]+)L50 ([\d.]+)L92 [\d.]+V2"/);
  assert.ok(bk && tr);
  assert.match(css, new RegExp(`50% ${bk[1]}%, 3% 100%`));
  // the card's bottom padding (26px) must clear the trim's notch on the tallest banner
  // (three 12px lines under the 22px name of a wide window, about 210 px of card)
  const H = 210, cloth = H - 7, notch = 100 - Number(tr[2]);
  assert.ok(cloth * notch / 100 + 2 <= 26, `the notch rises ${cloth * notch / 100}px into the text`);
});

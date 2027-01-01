// Buttons while a thumb holds the stick: a second finger gets no click from
// the browser, so its touch has to count by itself, and only once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { press, ECHO_MS } from '../client/press.js';

function button() {
  const el = new EventTarget(), b = { n: 0, t: 1000, el };
  press(el, () => b.n++, () => b.t);
  return Object.assign(b, {
    down: (o) => el.dispatchEvent(Object.assign(new Event('pointerdown', { cancelable: true }), { pointerType: 'touch', isPrimary: true, ...o })),
    click: () => el.dispatchEvent(new Event('click')),
  });
}

test('a lone finger, a mouse and a keyboard press once, on the click', () => {
  const b = button();
  b.down({}); assert.equal(b.n, 0, 'not on the touch'); b.click(); assert.equal(b.n, 1);
  b.down({ pointerType: 'mouse' }); b.click(); assert.equal(b.n, 2);
  b.click(); assert.equal(b.n, 3, 'Enter sends only a click');
});

test('a second finger presses at once, with no click needed, again and again', () => {
  const b = button();
  b.down({ isPrimary: false }); assert.equal(b.n, 1);
  b.t += 100; b.down({ isPrimary: false }); assert.equal(b.n, 2);
});

test('a browser that clicks for the second finger too does not press twice', () => {
  const b = button();
  b.down({ isPrimary: false }); b.t += 80; b.click(); assert.equal(b.n, 1);
  b.t += 50; b.click(); assert.equal(b.n, 2, 'the next lone tap counts');
  b.down({ isPrimary: false }); b.t += ECHO_MS + 1; b.click(); assert.equal(b.n, 4, 'so does one much later');
});

test('the potion and the other buttons you need on the run are wired this way', () => {
  const main = fs.readFileSync(new URL('../client/main.js', import.meta.url), 'utf8');
  for (const id of ['draught', 'auto', 'gather', 'ctx', 'lamp', 'boon', 'aff']) assert.ok(main.includes(`quick('btn-${id}'`), id);
  assert.match(fs.readFileSync(new URL('../client/ui/fury.js', import.meta.url), 'utf8'), /press\(b,/);
});

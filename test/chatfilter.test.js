// The chat word filter and per-House mutes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskBadWords, makeFilter } from '../shared/sim/chatfilter.js';
import { BLOCKED } from '../shared/data/badwords.js';
import { Sim } from '../shared/sim/sim.js';

test('listed words are masked, one asterisk per letter', () => {
  assert.equal(maskBadWords('fuck you'), '**** you');
  assert.equal(maskBadWords('You ass!'), 'You ***!');
  assert.equal(maskBadWords('what bullshit'), 'what ********');
  assert.equal(maskBadWords('motherfucker'), '************');
});

test('common disguises are caught', () => {
  for (const s of ['FUCK', 'FuUuUcK', 'fūck', 'sh1t', 'Sh!t', '$hit', 'a$$', '@ss', 'a55', 'f.u.c.k', 's-h-i-t', 'ѕhіt']) {
    assert.match(maskBadWords(s), /^\*+[.]?$/, s);
  }
  assert.equal(maskBadWords('f u c k off'), '* * * * off');
  assert.equal(maskBadWords('asses'), '*****');
});

test('innocent words that contain a listed one are left alone', () => {
  for (const s of [
    'what a class act', 'pass the glass', 'as you wish', 'Scunthorpe', 'an assassin', 'cocktail with a peacock',
    'Dickens', 'shiitake soup', 'he sniggered', 'fire retardant', 'grape and drape', 'my therapist', 'a booby trap',
    'tit for tat', 'I hit it', 'hello from hell', 'a b c d', 'Analysis', 'cumulative', 'Hancock', 'bass',
  ]) assert.equal(maskBadWords(s), s, s);
});

test('the word list is editable: plain words stand alone, * words match inside', () => {
  const f = makeFilter(['grue', 'murk*'], ['murkwood']);
  assert.equal(f('a grue'), 'a ****');
  assert.equal(f('gruesome'), 'gruesome');
  assert.equal(f('grues'), '*****');
  assert.equal(f('so murky'), 'so *****');
  assert.equal(f('Murkwood'), 'Murkwood');
  assert.ok(BLOCKED.length > 10);
});

test('chat said in the valley goes out masked', () => {
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 1 });
  const h = sim.createHouse({ name: 'Test', given: 'Aric', faction: 'witch', human: true });
  const p = sim.spawnHeir(h, { human: true });
  sim.takeEvents();
  assert.ok(sim.chat(p, 'kin', 'well shit, the class is here').ok);
  const ev = sim.takeEvents().find((e) => e.e === 'chat');
  assert.equal(ev.msg, 'well ****, the class is here');
});

test('mutes are kept on the device, by House', async () => {
  const mem = new Map();
  globalThis.localStorage = /** @type {any} */ ({ getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) });
  try {
    const { Mutes } = await import('../client/mute.js');
    const a = new Mutes();
    assert.equal(a.has('Vane'), false);
    a.add('Vane'); a.add('Thorne'); a.add('');
    assert.ok(a.has('Vane'));
    const b = new Mutes();
    assert.deepEqual(b.list(), ['Thorne', 'Vane'], 'survives a reload');
    b.remove('Vane');
    assert.equal(new Mutes().has('Vane'), false);
    assert.equal(new Mutes().has(/** @type {any} */ (undefined)), false);
  } finally {
    delete globalThis.localStorage;
  }
});

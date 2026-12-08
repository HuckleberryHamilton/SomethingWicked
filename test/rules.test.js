// Pure rules: zones, death rulings, lineage naming, valor, epitaphs, honors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zoneAt, relZone, deathRuling, levelAt, depthForLevel } from '../shared/zones.js';
import { roman, valorFor, newLedger, epitaph, computeHonors, renownFor } from '../shared/sim/lineage.js';
import { buildWorld } from '../shared/world.js';
import { VALLEY } from '../shared/constants.js';

test('five bands, mirrored around the middle', () => {
  assert.equal(zoneAt(-570), 0);
  assert.equal(zoneAt(-225), 1);
  assert.equal(zoneAt(0), 2);
  assert.equal(zoneAt(225), 3);
  assert.equal(zoneAt(570), 4);
  assert.equal(relZone('witch', -570), 0);
  assert.equal(relZone('hunter', 570), 0);
  assert.equal(relZone('hunter', -225), 3);
});

test('death is softest at home and final from the middle on', () => {
  assert.equal(deathRuling('witch', -495), 'safe');
  assert.equal(deathRuling('witch', -225), 'fallen');
  assert.equal(deathRuling('witch', 0), 'slain');
  assert.equal(deathRuling('witch', 225), 'slain');
  assert.equal(deathRuling('hunter', 225), 'fallen');
  assert.equal(deathRuling('hunter', -225), 'slain');
});

test('danger grows toward the middle from either side', () => {
  let prev = 0;
  for (let a = VALLEY.half - 2; a >= 0; a -= 2) {
    const l = levelAt(a);
    assert.ok(l >= prev - 1e-9, `level should not drop moving inward at |z|=${a}`);
    assert.equal(levelAt(-a), l, 'symmetric');
    prev = l;
  }
  assert.ok(levelAt(600) <= 2 && levelAt(558) <= 3 && levelAt(0) >= 24);
  assert.ok(levelAt(VALLEY.havenEdge) <= 6.01 && levelAt(VALLEY.havenEdge - 1) >= 7);
  for (const L of [1, 5, 10, 14, 20, 25]) assert.ok(Math.abs(levelAt(depthForLevel(L)) - L) < 0.6);
});

test('roman numerals for the line', () => {
  assert.deepEqual([1, 4, 8, 9, 14, 40, 1999].map(roman), ['I', 'IV', 'VIII', 'IX', 'XIV', 'XL', 'MCMXCIX']);
});

test('valor rewards punching up and ignores farming', () => {
  assert.equal(valorFor(10, 10), 1);
  assert.ok(valorFor(4, 15) > 2);
  assert.equal(valorFor(20, 5), 0.1);
  assert.ok(valorFor(25, 1) <= 0.1);
});

const house = { id: 'h1', name: 'Vane', given: 'Aric', faction: 'hunter' };

test('epitaph tells the story of the death', () => {
  const L = newLedger(house, 8, 1, 0, 1);
  Object.assign(L, { peak: 17, level: 17, pk: 74, status: 'slain', died: 3600, zone: 2, pile: 16 });
  L.kills.gorb = 550;
  L.lastStand = [{ name: 'A', level: 15 }, { name: 'B', level: 15 }];
  L.killer = { kind: 'player', name: 'Nobody I', level: 3 };
  const e = epitaph(L, 3600);
  assert.match(e, /^Died atop a pile of 16\./);
  assert.match(e, /550 gorbs/);
  assert.match(e, /74 witches/);
  assert.match(e, /74 to one\./);
  assert.match(e, /level-3 nobody/);
  assert.match(e, /2 level-15s who came at once/);
});

test('survivors live to fight another day', () => {
  const L = newLedger(house, 2, 1, 0, 1);
  Object.assign(L, { status: 'retired', died: 900, pk: 6, peak: 12 });
  assert.match(epitaph(L, 900), /6 to none\. Lived to fight another day\./);
  assert.ok(renownFor(L) > 20);
});

test('honors name a holder, no first place', () => {
  const a = { ...newLedger(house, 1, 1, 0, 1), heir: 'Aric I', status: 'slain', pile: 9, shrineTime: 10 };
  const b = { ...newLedger(house, 2, 1, 0, 1), heir: 'Aric II', status: 'retired', pk: 5, shrineTime: 300 };
  const h = Object.fromEntries(computeHonors([a, b]).map((x) => [x.key, x]));
  assert.equal(h.pile.heir, 'Aric I');
  assert.equal(h.line.heir, 'Aric II');
  assert.equal(h.lived.heir, 'Aric II');
  assert.equal(h.mother.heir, null);
});

test('the valley is deterministic from its seed', () => {
  const a = buildWorld(42), b = buildWorld(42), c = buildWorld(43);
  assert.deepEqual(a.props, b.props);
  assert.deepEqual(a.nodes, b.nodes);
  assert.deepEqual(a.spawns, b.spawns);
  assert.notDeepEqual(a.props, c.props);
  assert.equal(a.heightAt(3.3, -17.2), b.heightAt(3.3, -17.2));
});

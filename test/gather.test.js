import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gatherTime, gatherBoon, GATHER_TIME, BOONS } from '../shared/data/progression.js';
import { slotName } from '../shared/player.js';

test('gathering boons speed up their own resource only', () => {
  assert.equal(gatherTime({}, 'ore'), GATHER_TIME);
  assert.ok(gatherTime({ prospector: 1 }, 'ore') < GATHER_TIME * 0.8);
  assert.ok(gatherTime({ prospector: 2 }, 'moonshard') < gatherTime({ prospector: 1 }, 'moonshard'));
  assert.equal(gatherTime({ prospector: 2 }, 'timber'), GATHER_TIME);
  assert.equal(gatherBoon({ woodsman: 1 }, 'timber'), 1);
  assert.equal(gatherBoon({ herbalist: 2 }, 'herb'), 2);
  for (const k of ['prospector', 'woodsman', 'herbalist']) assert.equal(BOONS[k].max, 2);
});

test('character slots: slot 1 is the bare name, others are suffixed', () => {
  assert.equal(slotName('Huck', 1), 'Huck');
  assert.equal(slotName('Huck', 3), 'Huck_3');
  assert.equal(slotName('Huck', 9), 'Huck_5');
  assert.ok(slotName('A'.repeat(20), 2).length <= 20);
});

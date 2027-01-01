// Tap to walk (rev25): Options › Tap to walk, Always / Not in fights / Never,
// Never by default. Ham, Jan 1: "Go for the options switch, and default to never".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tapWalks, FightClock, FIGHT_MS, TAP_WALK_CHOICES } from '../client/tapwalk.js';
import { DEFAULT_SETTINGS } from '../client/store.js';

test('tap to walk defaults to Never', () => {
  assert.equal(DEFAULT_SETTINGS.tapWalk, 'never');
  assert.equal(tapWalks(DEFAULT_SETTINGS.tapWalk, false), false);
});

test('each choice walks when it should', () => {
  assert.equal(tapWalks('always', false), true);
  assert.equal(tapWalks('always', true), true);
  assert.equal(tapWalks('fight', false), true);
  assert.equal(tapWalks('fight', true), false);
  assert.equal(tapWalks('never', false), false);
  assert.equal(tapWalks('never', true), false);
  // an unknown or missing value is treated as Never
  assert.equal(tapWalks(undefined, false), false);
  assert.equal(tapWalks('huh', false), false);
  assert.deepEqual(TAP_WALK_CHOICES.map((c) => c[0]), ['always', 'fight', 'never']);
});

test('a fight lasts a few seconds after the last blow', () => {
  const c = new FightClock();
  assert.equal(c.fighting(0), false);
  c.mark(1000);
  assert.equal(c.fighting(1000 + FIGHT_MS - 1), true);
  assert.equal(c.fighting(1000 + FIGHT_MS), false);
});

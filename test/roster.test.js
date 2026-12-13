// Roster cards: the party, kin nearby, the memorial and the lineage each get
// what they need to draw another heir's face, name, level and calling.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { buildSnapshot, newSession, answerQuery, rosterOf } from '../shared/protocol.js';
import { heirCard } from '../client/ui/roster.js';

const quiet = () => new Sim({ seed: 7, bots: 0, rngSeed: 1 });

function pair(sim) {
  const a = sim.spawnHeir(sim.createHouse({ name: 'Hale', given: 'Jorl', faction: 'hunter', look: 3, human: true }), { human: true });
  const b = sim.spawnHeir(sim.createHouse({ name: 'Vane', given: 'Ash', faction: 'hunter', look: 1, human: true }), { human: true });
  b.x = a.x + 3; b.z = a.z;
  return [a, b];
}

test('kin nearby carry side, look, calling, health and the leader mark', () => {
  const sim = quiet();
  const [a, b] = pair(sim);
  b.affinity = 'templar';
  sim.step();
  const r = answerQuery(sim, a, 'nearby');
  const o = r.list.find((x) => x.id === b.id);
  assert.ok(o, 'Vane is listed');
  assert.equal(o.f, 'hunter');
  assert.equal(o.lk, 1);
  assert.equal(o.a, 'templar');
  assert.equal(o.h, 'Vane');
  assert.equal(o.mh, b.maxHp);
  assert.equal(o.lead, false);
});

test('party members carry look and calling, and the leader is marked', () => {
  const sim = quiet();
  const [a, b] = pair(sim);
  sim.step();
  assert.ok(sim.invite(a, b.id).ok);
  assert.ok(sim.command(b, { c: 'accept' })?.ok ?? true);
  sim.step();
  const snap = buildSnapshot(sim, b, newSession(), []);
  const m = snap.party.find((x) => x.id === a.id);
  assert.ok(m, 'Jorl is in Ash’s party list');
  assert.equal(m.lk, 3);
  assert.equal(m.f, 'hunter');
  assert.deepEqual(rosterOf(sim, a), { f: 'hunter', lk: 3, a: null, lead: m.lead });
});

test('memorial answers wear the House look without changing the stored record', () => {
  const sim = quiet();
  const [a] = pair(sim);
  a.affinity = 'inquisitor';
  sim.retireRecord(a, a.ledger);
  const stored = sim.memorial.at(-1);
  assert.equal(stored.affinity, 'inquisitor');
  assert.equal('lk' in stored, false);
  const r = answerQuery(sim, a, 'memorial');
  assert.equal(r.records[0].lk, 3);
  assert.equal(a.house.heirs.at(-1).aff, 'inquisitor');
});

test('an old memorial record with no House left still answers', () => {
  const sim = quiet();
  const [a] = pair(sim);
  // a record from before callings were kept, of a House that is gone
  sim.memorial.push({ ...structuredClone(a.ledger), heir: 'Old Bones I', house: 'Gone', houseId: 'h-missing', status: 'slain', epitaph: 'x' });
  const r = answerQuery(sim, a, 'memorial');
  assert.equal(r.records[0].lk, 0);
});

test('the card shows the name, level, House and calling, and escapes names', () => {
  const html = heirCard({ name: 'Ash <b>II</b>', faction: 'witch', look: 2, level: 12, house: 'Vane', calling: 'siren', lead: true, hp: 20, mh: 100, tags: ['8 m away'] });
  assert.match(html, /Ash &lt;b&gt;II&lt;\/b&gt;/);
  assert.match(html, /<small>Lv<\/small>12/);
  assert.match(html, /House Vane/);
  assert.match(html, /Siren/);
  assert.match(html, /hc-lead/);
  assert.match(html, /hc-hp low/);
  assert.match(html, /8 m away/);
  // a slain heir gets the mark and no health bar; no calling shows the side
  const dead = heirCard({ name: 'Mira I', faction: 'hunter', level: 3, state: 'slain', hp: 5, mh: 10 });
  assert.match(dead, /Slain/);
  assert.doesNotMatch(dead, /hc-hp/);
  assert.match(dead, /Hunter/);
});

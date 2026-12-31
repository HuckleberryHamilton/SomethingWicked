// The packed wire: everything a client is shown must be what the server meant.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writer, Reader } from '../shared/pack.js';
import { SnapEncoder, SnapDecoder, writeDelta, readDelta, trimEvent, packMove, openMove } from '../shared/wire.js';
import { buildSnapshot, newSession, townData } from '../shared/protocol.js';
import { Sim } from '../shared/sim/sim.js';
import { RNG } from '../shared/rng.js';

const json = (v) => JSON.parse(JSON.stringify(v));

/** any JSON-like value, seeded */
function rnd(rng, depth = 0) {
  const k = rng.int(0, depth > 3 ? 7 : 10);
  if (k === 0) return null;
  if (k === 1) return rng.chance(0.5);
  if (k === 2) return rng.int(-200, 200);
  if (k === 3) return Math.round(rng.range(-1e5, 1e5) * 100) / 100;
  if (k === 4) return rng.range(-1e9, 1e9);
  if (k === 5) return rng.pick([0, -0, 127, 128, 2 ** 30, -(2 ** 30), 2 ** 31, 1e300, 0.1, 0.05, -0.01, NaN, Infinity, 1799999999999]);
  if (k <= 7) return rng.pick(['', 'gorb', 'Aric VII', 'é☾🦇', 'x'.repeat(rng.int(30, 300)), '\ufeffb', 'n' + rng.int(0, 5000)]);
  if (k === 8) return Array.from({ length: rng.int(0, 6) }, () => rnd(rng, depth + 1));
  const o = {};
  for (let i = rng.int(0, 6); i > 0; i--) o[rng.pick(['a', 'b', 'hp', 'x', 'items', 'k' + rng.int(0, 40)])] = rng.chance(0.1) ? undefined : rnd(rng, depth + 1);
  return o;
}

test('packed values come out as JSON would carry them', () => {
  const rng = new RNG(5), w = new Writer(), r = new Reader();
  for (let i = 0; i < 6000; i++) {
    const v = rnd(rng);
    if (w.full) { w.forget(); r.forget(); }
    w.value(v);
    r.open(w.take());
    assert.deepEqual(r.value(), json(v));
    assert.ok(r.done);
  }
});

test('a tree kept up to date by its changes alone stays the same tree', () => {
  const rng = new RNG(9), w = new Writer(), r = new Reader();
  let a = null, b = null, live = { x: 1 };
  for (let i = 0; i < 4000; i++) {
    if (w.full) { w.forget(); r.forget(); }
    // change the live tree in place, as the sim does
    if (rng.chance(0.02)) live = { x: rnd(rng), list: [1, 2, { k: 3 }] };
    /** @type {any[]} */ const spots = [];
    (function walk(/** @type {any} */ o) { if (o && typeof o === 'object') { spots.push(o); for (const x of Object.values(o)) walk(x); } })(live);
    const o = rng.pick(spots);
    if (Array.isArray(o)) { if (rng.chance(0.3)) o.splice(rng.int(0, o.length), 1); else o[rng.int(0, o.length)] = rnd(rng, 2); }
    else if (rng.chance(0.2)) delete o[rng.pick(Object.keys(o))];
    else o['k' + rng.int(0, 9)] = rnd(rng, 2);
    a = writeDelta(w, a, live);
    r.open(w.take());
    b = readDelta(r, b);
    assert.ok(r.done);
    assert.deepEqual(b, json(live));
    assert.deepEqual(a, b, 'the server remembers exactly what the client has');
  }
  const was = a;
  a = writeDelta(w, a, live);
  assert.equal(w.take().length, 1, 'no change costs one byte');
  assert.equal(a, was);
});

/** The fields that only follow the clock, and how far each may be off. */
const near = (a, b, tol, what) => {
  if (Array.isArray(a) && Array.isArray(b)) { assert.equal(a.length, b.length, what); a.forEach((x, i) => near(x, b[i], tol, what)); return; }
  assert.ok(Math.abs(a - b) <= tol + 1e-9, `${what}: ${a} for ${b}`);
  assert.equal(a > 0, b > 0, `${what} is ready exactly when it is: ${a} for ${b}`);
};

function check(got, snap) {
  const want = json(snap);
  assert.equal(got.tick, want.tick); assert.equal(got.time, want.time); assert.equal(got.you, want.you);
  // bodies: all of them, in any order, in their exact places
  const byId = new Map(got.ents.map((e) => [e[0], e]));
  assert.equal(got.ents.length, want.ents.length);
  for (const e of want.ents) {
    const g = byId.get(e[0]);
    assert.ok(g, 'body ' + e[0]);
    let turn = Math.abs(g[4] - e[4]) % (Math.PI * 2);
    if (turn > Math.PI) turn = Math.PI * 2 - turn;
    assert.ok(turn < 0.0124, 'facing');
    const a = json(g), b = json(e);
    a[4] = b[4] = 0;
    while (a.at(-1) === null) a.pop();
    assert.deepEqual(a, b);
  }
  assert.deepEqual([...got.nodes].sort(), [...want.nodes].sort());
  assert.deepEqual(got.meta, want.meta);
  assert.deepEqual(got.party, want.party);
  for (const k of ['dvs', 'dy']) assert.deepEqual(got[k], want[k]);
  for (const k of ['bg', 'vl', 'aim', 'ws', 'oa', 'emp', 'mn', 'dg', 'rec', 'drc', 'cds', 'fut']) {
    if (want.me[k] !== undefined) near(got.me[k], want.me[k], 0.11, k);
    delete got.me[k]; delete want.me[k];
  }
  for (const k of ['wnd', 'bcl']) { if (want.me[k] !== undefined) near(got.me[k], want.me[k], 1, k); delete got.me[k]; delete want.me[k]; }
  near(got.me.gat, want.me.gat, 0.06, 'gat');
  near(got.me.sp.map((s) => s[1]), want.me.sp.map((s) => s[1]), 0.11, 'sp');
  delete got.me.gat; delete want.me.gat;
  for (const m of [got.me, want.me]) { m.sp = m.sp.map((s) => [s[0], s[2], s[3]]); m.gu = m.gu?.map((g) => g.slice(0, 5)); m.fi = m.fi?.map((f) => [...f.slice(0, 3), f[4]]); }
  assert.deepEqual(got.me, want.me);
  for (const o of [got.obj, want.obj]) { o.se.cal = o.se.cal && o.se.cal.filter((_, i) => i !== 5); o.se.rn = null; o.lr = o.lr.map((l) => [l[0], l[1], l[2], l[3], l[5]]); }
  near(got.obj.se.left, want.obj.se.left, 1, 'left'); near(got.obj.se.rl, want.obj.se.rl, 1, 'rl');
  got.obj.se.left = want.obj.se.left; got.obj.se.rl = want.obj.se.rl;
  assert.deepEqual(got.obj, want.obj);
}

test('what the client puts together is the snapshot the server built', { timeout: 60000 }, () => {
  const sim = new Sim({ seed: 20261204, bots: 26, rngSeed: 11, revenants: true, omens: true, season: { length: 3600, firstRaid: 25, raidEvery: 600, raidLength: 30 } });
  const eyes = [...sim.players].slice(0, 5).map((p) => ({ house: p.house, net: newSession(), enc: new SnapEncoder(), dec: new SnapDecoder(), inv: null, out: [], bytes: 0, json: 0 }));
  for (let i = 0; i < 20 * 75; i++) {
    sim.step();
    const evs = sim.takeEvents();
    for (const s of eyes) {
      const p = sim.ents.get(s.house.heirId);
      for (const e of evs) if (sim.visibleTo(e, p)) s.out.push(e);
      // one line stalls now and then: those snapshots are never encoded
      if (sim.tickN % 2 || (s === eyes[0] && i % 200 > 150)) continue;
      const snap = buildSnapshot(sim, p, s.net, s.out.splice(0));
      const text = JSON.stringify(snap);
      const bytes = s.enc.snap(snap);
      s.bytes += bytes.length; s.json += text.length;
      const got = s.dec.open(bytes);
      const want = JSON.parse(text);
      if (got.inv) s.inv = got.inv;
      if (want.inv) assert.deepEqual(s.inv, want.inv, 'the bag');
      assert.deepEqual(got.ev, json(snap.ev.map((e) => trimEvent(e, p.id)).filter(Boolean)));
      check(got, want);
    }
  }
  const b = eyes.reduce((a, s) => a + s.bytes, 0), j = eyes.reduce((a, s) => a + s.json, 0);
  assert.ok(b < j / 10, `packed is a tenth of JSON or less: ${b} of ${j}`);
});

test('homes are sent once, then only the one that changed', () => {
  const sim = new Sim({ bots: 24, rngSeed: 3 });
  const enc = new SnapEncoder(), dec = new SnapDecoder();
  const send = () => { const t = townData(sim), b = enc.towns(t, JSON.stringify(t)); return b && { b, m: dec.open(b) }; };
  const first = /** @type {any} */ (send());
  const byId = (l) => json(l).sort((a, b) => (a.id < b.id ? -1 : 1));
  assert.deepEqual(byId(first.m.homes), byId(townData(sim).homes));
  assert.equal(send(), null);
  const h = [...sim.houses.values()].find((x) => x.plot >= 0);
  h.home.decor.push({ k: 'lantern', cx: 1, cz: 1, rot: 0 });
  const next = /** @type {any} */ (send());
  assert.ok(next.b.length < 60, `one lantern is ${next.b.length} bytes`);
  assert.deepEqual(byId(next.m.homes), byId(townData(sim).homes));
  sim.houses.delete(h.id);
  assert.deepEqual(byId(/** @type {any} */ (send()).m.homes), byId(townData(sim).homes));
});

test('the client only hears events it shows', () => {
  assert.equal(trimEvent({ e: 'miss', id: 4, x: 1, z: 1 }, 5), null);
  assert.equal(trimEvent({ e: 'cast', id: 4 }, 5), null);
  assert.equal(trimEvent({ e: 'heal', id: 5, amt: 2 }, 5), null);
  assert.deepEqual(trimEvent({ e: 'heal', id: 5, amt: 9, x: 1.23456, z: -2 }, 5), { e: 'heal', id: 5, amt: 9, x: 1.2, z: -2 });
  assert.deepEqual(trimEvent({ e: 'memorial', all: true, record: { big: 1 } }, 5), { e: 'memorial' });
  assert.deepEqual(trimEvent({ e: 'raid', all: true, on: true }, 5), { e: 'raid', on: true });
});

test('a stick is three bytes and says the same', () => {
  for (const [x, z] of [[0, 0], [1, -1], [-0.71, 0.7], [0.01, 0]]) {
    const b = packMove(x, z);
    assert.equal(b.length, 3);
    assert.deepEqual(openMove(b), { t: 'in', mx: x, mz: z, act: x || z ? 1 : 0 });
  }
  assert.equal(openMove(new Uint8Array([9, 0, 0])), null);
  assert.equal(openMove(new Uint8Array([1, 0])), null);
});

test('broken bytes throw instead of drawing nonsense', () => {
  const dec = new SnapDecoder();
  assert.throws(() => dec.open(new Uint8Array([77])));
  assert.throws(() => dec.open(new Uint8Array([1, 1, 2, 3])));
  assert.throws(() => dec.open(new Uint8Array([])));
});

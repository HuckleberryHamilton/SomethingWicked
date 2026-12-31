// Messages from a client cannot name things a plain object only inherits
// ("constructor", "__proto__"), and one bad message cannot break the shard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../shared/sim/sim.js';
import { own } from '../shared/sim/guard.js';
import { Shard } from '../server/shard.js';
import { clientIp } from '../server/ws.js';
import { PROTOCOL } from '../shared/protocol.js';
import { unpacker } from './unpack.js';

const PROTO_NAMES = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf'];

function heir() {
  const sim = new Sim({ seed: 7, bots: 0, rngSeed: 1 });
  const h = sim.createHouse({ name: 'Test', given: 'Aric', faction: 'witch', human: true });
  const p = sim.spawnHeir(h, { human: true });
  return { sim, h, p };
}

test('own() only finds a table\'s own keys', () => {
  const t = { a: 1 };
  assert.equal(own(t, 'a'), 1);
  for (const k of PROTO_NAMES) assert.equal(own(t, k), undefined, k);
  assert.equal(own(t, 1), undefined);
  assert.equal(own(t, null), undefined);
});

test('unequip only empties a real gear slot', () => {
  const { sim, p } = heir();
  const bag = p.bag.items.length;
  for (const slot of [...PROTO_NAMES, 'weapon', 7, null, ['armor']]) {
    const res = sim.command(p, { c: 'unequip', slot });
    assert.equal(res.ok, false, String(slot));
  }
  assert.equal(p.bag.items.length, bag, 'nothing that is not an item reached the bag');
  assert.ok(sim.command(p, { c: 'unequip', slot: 'armor' }).ok, 'a real slot still works');
  assert.ok(p.bag.items.every((it) => it && typeof it === 'object' && typeof it.k === 'string'));
});

test('every command refuses inherited names without throwing', () => {
  const { sim, p, h } = heir();
  p.rel = 0;
  h.renown = 1e6;
  const before = JSON.stringify(sim.heirState(p));
  for (const k of PROTO_NAMES) {
    for (const cmd of [
      { c: 'perk', key: k }, { c: 'craft', id: k }, { c: 'boon', key: k }, { c: 'affinity', key: k },
      { c: 'place', k, cx: 0, cz: 0 }, { c: 'loadout', slot: 0, key: k }, { c: 'gather', id: k },
      { c: 'equip', u: k }, { c: 'salvage', u: k }, { c: 'invite', id: k }, { c: 'qtake', id: k }, { c: k },
    ]) {
      /** @type {any} */
      let res;
      assert.doesNotThrow(() => { res = sim.command(p, cmd); }, JSON.stringify(cmd));
      assert.equal(res?.ok, false, JSON.stringify(cmd));
    }
    assert.doesNotThrow(() => sim.setInput(p, { key: k, tgt: k, cast: 0 }));
  }
  assert.ok(!Object.hasOwn(h.perks, 'constructor'));
  assert.equal(JSON.stringify(sim.heirState(p)), before, 'the heir is unchanged');
  for (let i = 0; i < 20; i++) sim.step();
  assert.ok(Number.isFinite(p.bag.gold));
});

test('a rotation that is not a finite number places decor facing the road', () => {
  const { sim, p, h } = heir();
  p.rel = 0;
  h.stash.decor.bench = 1;
  const res = sim.command(p, { c: 'place', k: 'bench', cx: 0, cz: 0, rot: 1e309 });
  assert.ok(res.ok);
  assert.ok(h.home.decor.every((d) => Number.isFinite(d.rot)));
});

test('a save with a non-item in the bag or gear loads clean', () => {
  const { sim, h, p } = heir();
  const st = sim.heirState(p);
  st.bag.items.push(null, 'x', { k: 'constructor' }, { k: 'no_such_item' });
  st.equip.constructor = null;
  st.equip.trinket = { k: 'nope' };
  h.stash.items.push(null, { k: '__proto__' });
  const loaded = sim.addHouse(JSON.parse(JSON.stringify(h)));
  assert.equal(loaded.stash.items.length, 0);
  const s = sim.restoreHeirState(JSON.parse(JSON.stringify(st)));
  assert.equal(s.bag.items.length, 0);
  assert.equal(s.equip.trinket, null);
  assert.ok(!Object.hasOwn(s.equip, 'constructor'));
  assert.ok(s.equip.weapon && s.equip.armor);
});

/** A shard with an in-memory store and fake sockets. */
function shard() {
  const meta = new Map(), houses = new Map();
  const store = {
    getMeta: (k) => meta.get(k), setMeta: (k, v) => meta.set(k, v), recentMemorial: () => [], appendMemorial() {},
    saveHouse: (h, heir) => houses.set(h.token, { house: structuredClone(h), heir: structuredClone(heir) }),
    loadHouse: (t) => houses.get(t) || null,
  };
  const logs = [];
  const sh = new Shard({ store, seed: 7, bots: 0, season: {}, log: (lvl, msg, f) => logs.push({ lvl, msg, f }), authCost: { N: 1024, r: 8, p: 1 } });
  const conn = (ip = '1.2.3.4') => {
    const handlers = {}, sent = [], open = unpacker();
    const c = { ip, open: true, backlog: 0, sent, on: (ev, fn) => { handlers[ev] = fn; }, send: (s) => sent.push(open(s)), close: () => { c.open = false; }, recv: (m) => handlers.message(typeof m === 'string' ? m : JSON.stringify(m)) };
    sh.onConn(c);
    return c;
  };
  return { sh, conn, logs };
}

test('a message that throws is logged and the shard carries on', async () => {
  const { sh, conn, logs } = shard();
  const c = conn();
  c.recv({ t: 'hello', v: PROTOCOL, player: 'Ada', pass: 'brambles', create: true, found: { faction: 'witch', given: 'Ada', name: 'Thorne' } });
  for (let i = 0; i < 200 && !c.sent.some((m) => m.t === 'welcome'); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(c.sent.some((m) => m.t === 'welcome'));
  const real = sh.sim.command.bind(sh.sim);
  sh.sim.command = () => { throw new Error('boom'); };
  assert.doesNotThrow(() => c.recv({ t: 'cmd', id: 1, cmd: { c: 'perk', key: 'x' } }));
  assert.equal(sh.stats.msgErrors, 1);
  assert.ok(logs.some((l) => l.msg === 'msg_failed'));
  sh.sim.command = real;
  c.recv({ t: 'cmd', id: 2, cmd: { c: 'perk', key: 'constructor' } });
  c.recv({ t: 'cmd', id: 3, cmd: { c: 'unequip', slot: 'constructor' } });
  assert.equal(sh.stats.msgErrors, 1, 'inherited names no longer throw');
  assert.doesNotThrow(() => { for (let i = 0; i < 30; i++) sh.tick(); });
  assert.equal(sh.stats.errors, 0);
});

test('behind a proxy, the address is the one the proxy added last', () => {
  assert.equal(clientIp('203.0.113.9'), '203.0.113.9');
  assert.equal(clientIp('6.6.6.6, 203.0.113.9'), '203.0.113.9', 'a client-sent first entry is ignored');
  assert.equal(clientIp(['6.6.6.6', '203.0.113.9']), '203.0.113.9');
  assert.equal(clientIp(undefined), '');
  assert.equal(clientIp(' , '), '');
});

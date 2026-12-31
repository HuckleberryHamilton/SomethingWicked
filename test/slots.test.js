// Character slots on the Login tab: each slot's House, heir, level and calling
// reach the client, from the live valley or the save, and only for the name
// that is signed in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../server/store.js';
import { Shard } from '../server/shard.js';
import { PROTOCOL, slotSummary } from '../shared/protocol.js';
import { slotCard, agoText } from '../client/ui/roster.js';
import { unpacker } from './unpack.js';

const season = { length: 43200, firstRaid: 1200, raidEvery: 2700, raidLength: 600 };

function client(shard) {
  const handlers = {}, open = unpacker();
  const c = { open: true, ip: '1', backlog: 0, got: [], code: null,
    on: (k, f) => { handlers[k] = f; },
    send: (s) => c.got.push(open(s)),
    close: (code) => { if (!c.open) return; c.open = false; c.code = code; handlers.close?.(); } };
  shard.onConn(c);
  c.say = (m) => handlers.message(JSON.stringify(m));
  c.welcome = () => c.got.find((m) => m.t === 'welcome');
  c.slots = () => { c.say({ t: 'q', id: 77, q: 'slots' }); return c.got.filter((m) => m.t === 'reply' && m.id === 77).at(-1)?.res; };
  return c;
}
const settled = async (c) => { for (let i = 0; i < 300 && !c.got.some((m) => m.t === 'welcome' || (m.t === 'err' && !m.auth)) && c.open; i++) await new Promise((r) => setTimeout(r, 5)); return c; };

async function world(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'wh-slots-'));
  const stores = [], conns = [];
  t.after(() => { conns.forEach((c) => c.close()); stores.forEach((s) => s.close()); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  return async () => {
    const store = await openStore(dir);
    stores.push(store);
    const shard = new Shard({ store, seed: 20261204, bots: 0, season, log: () => {}, authCost: { N: 1024, r: 8, p: 1 } });
    const join = async (o) => { const c = client(shard); conns.push(c); c.say({ t: 'hello', v: PROTOCOL, pass: 'letmein1', create: true, ...o }); return settled(c); };
    return { shard, store, join };
  };
}

test('the slots answer names each House and heir, live and from the save', async (t) => {
  const boot = await world(t);
  const a = await boot();
  const one = await a.join({ player: 'Huck', found: { faction: 'hunter', given: 'Aric', name: 'Vane', look: 2 } });
  const p = a.shard.sim.ents.get(one.welcome().you);
  p.level = 7; p.affinity = 'templar';
  let r = one.slots();
  assert.equal(r.list.length, 5);
  assert.deepEqual({ ...r.list[0], seen: null }, { n: 1, house: 'Vane', given: 'Aric', f: 'hunter', lk: 2, heir: 'Aric I', l: 7, a: 'templar', gen: 1, renown: 0, seen: null });
  for (const s of r.list.slice(1)) assert.deepEqual(s, { n: s.n }, 'the other slots are empty');
  assert.equal(JSON.stringify(r).includes(p.house.token), false, 'no House token goes to the client');

  // leave, let the heir go, restart, and come back in slot 2: slot 1 reads from the save
  one.close();
  for (let i = 0; i < 20 * 15; i++) a.shard.tick();
  a.shard.saveAll();
  const b = await boot();
  const two = await b.join({ player: 'huck', slot: 2, found: { faction: 'witch', given: 'Morwen', name: 'Thorne', look: 1 } });
  assert.equal(two.welcome().house.name, 'Thorne');
  r = two.slots();
  assert.equal(r.list[0].house, 'Vane');
  assert.equal(r.list[0].l, 7);
  assert.equal(r.list[0].a, 'templar');
  assert.ok(Number.isFinite(r.list[0].seen) && Date.now() - r.list[0].seen < 60_000, 'slot 1 remembers when it was played');
  assert.equal(r.list[1].house, 'Thorne');
  assert.equal(r.list[1].f, 'witch');

  // another name sees only its own slots
  const other = await b.join({ player: 'Becky', found: { faction: 'witch', given: 'Ivy', name: 'Moss' } });
  const ro = other.slots();
  assert.equal(ro.list[0].house, 'Moss');
  assert.ok(ro.list.every((s) => s.house !== 'Vane' && s.house !== 'Thorne'));
});

test('an old save with missing fields still gives a card', () => {
  assert.deepEqual(slotSummary(3, null, null), { n: 3 });
  const s = slotSummary(2, { name: 'Gone', given: 'Ash', faction: 'witch', gen: 4 }, null);
  assert.equal(s.heir, 'Ash IV');
  assert.equal(s.l, null);
  assert.equal(s.lk, 0);
  assert.equal(s.seen, null);
});

test('the slot card shows the face, name, level and Playing mark; empty slots say so', () => {
  const info = slotSummary(2, { name: 'Vane', given: 'Aric', faction: 'hunter', look: 2, gen: 3 }, { level: 9, affinity: 'tracker', gen: 3 }, Date.now() - 3 * 3600e3);
  const on = slotCard(2, info, { current: true });
  assert.match(on, /^<button class="hc hunter alive cslot on"/);
  assert.match(on, /Aric III/);
  assert.match(on, /<small>Lv<\/small>9/);
  assert.match(on, /House Vane/);
  assert.match(on, /Tracker/);
  assert.match(on, /cs-playing/);
  assert.match(on, /data-m="slot" data-k="2"/);
  const off = slotCard(2, info, {});
  assert.match(off, /Played 3 hours ago/);
  assert.doesNotMatch(off, /cs-playing/);
  const empty = slotCard(4, { n: 4 }, {});
  assert.match(empty, /Empty slot/);
  assert.match(empty, /data-k="4"/);
  assert.equal(agoText(Date.now() - 30e3), 'just now');
  assert.equal(agoText(Date.now() - 2 * 86400e3), '2 days ago');
});

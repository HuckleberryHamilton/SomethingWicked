// The shard's side of the line: a slow socket, a failing snapshot, a silent
// phone, and saving everyone in one go.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Shard } from '../server/shard.js';
import { WsConn } from '../server/ws.js';
import { openStore, JsonStore } from '../server/store.js';
import { addBot } from '../shared/sim/bots.js';
import { unpacker } from './unpack.js';

const quiet = { getMeta: () => null, setMeta() {}, recentMemorial: () => [], appendMemorial() {}, saveHouse() {}, loadHouse: () => null };

/** a shard with n heirs that bots play, each watched by a pretend socket */
function valley(n) {
  const logs = [];
  const shard = new Shard({ store: quiet, seed: 20261204, bots: 0, season: {}, log: (lvl, msg, f) => logs.push({ lvl, msg, f }) });
  shard.backfill = () => {};
  const eyes = [];
  for (let i = 0; i < n; i++) {
    addBot(shard.sim, i % 2 ? 'hunter' : 'witch');
    const p = /** @type {any} */ ([...shard.sim.players].at(-1));
    p.human = p.house.human = true;
    const open = unpacker();
    const c = { open: true, ip: '1', backlog: 0, heard: Date.now(), pings: 0, code: 0, got: [], on() {}, ping() { c.pings++; }, close(code) { c.open = false; c.code = code; }, send: (d) => c.got.push(open(d)) };
    shard.onConn(c);
    const s = /** @type {any} */ ([...shard.sessions].at(-1));
    s.house = p.house;
    eyes.push({ p, c, s });
  }
  return { shard, eyes, logs };
}

test('a slow line skips snapshots and is right again with the next one', () => {
  const { shard, eyes: [a] } = valley(3);
  for (let i = 0; i < 40; i++) shard.tick();
  const n = a.c.got.length;
  assert.ok(n >= 20);
  a.c.backlog = 1e6;
  for (let i = 0; i < 300; i++) shard.tick();
  assert.equal(a.c.got.length, n, 'nothing piles up behind a full socket');
  a.c.backlog = 0;
  while (shard.sim.tickN % 2 === 0) shard.tick();
  shard.tick();
  const snap = a.c.got.filter((m) => m.t === 'snap').at(-1);
  const p = shard.sim.ents.get(a.p.house.heirId);
  assert.equal(snap.tick, shard.sim.tickN);
  assert.ok(Math.abs(snap.me.x - p.x) < 0.006 && Math.abs(snap.me.z - p.z) < 0.006);
  assert.equal(snap.ents.length, new Set(snap.ents.map((e) => e[0])).size);
});

test('one heir whose snapshot fails does not cost the others theirs', () => {
  const { shard, eyes: [a, b], logs } = valley(2);
  for (let i = 0; i < 10; i++) shard.tick();
  a.s.enc.snap = () => { throw new Error('boom'); };
  const n = b.c.got.length;
  for (let i = 0; i < 10; i++) shard.tick();
  assert.equal(b.c.got.length, n + 5);
  assert.equal(a.c.code, 1011, 'the broken one is hung up on, to start afresh');
  assert.ok(logs.some((l) => l.msg === 'msg_failed'));
  assert.equal(shard.stats.errors, 0);
});

test('a phone gone silent is let go, one that answers stays', () => {
  const { shard, eyes: [a, b] } = valley(2);
  a.c.heard = Date.now() - 80000;
  shard.checkAlive();
  assert.equal(a.c.open, false);
  assert.equal(b.c.open, true);
  assert.equal(b.c.pings, 1);
});

/** a socket that only collects */
const sock = () => Object.assign(new EventEmitter(), { out: /** @type {Buffer[]} */ ([]), setNoDelay() {}, write(b) { this.out.push(b); }, end() {}, destroy() {}, writableLength: 0 });
const masked = (b0, payload) => { const m = [7, 9, 200, 31]; return Buffer.from([b0, 0x80 | payload.length, ...m, ...payload.map((x, i) => x ^ m[i & 3])]); };

test('the socket carries bytes and text both ways, whole or in pieces', () => {
  const s = sock(), c = new WsConn(/** @type {any} */ (s), '1'), got = [];
  c.on('message', (m) => got.push(m));
  c.send(new Uint8Array([1, 2, 250]));
  assert.deepEqual([...s.out[0]], [0x82, 3, 1, 2, 250]);
  c.send('é');
  assert.deepEqual([...s.out[1]], [0x81, 2, 0xc3, 0xa9]);
  c.send(new Uint8Array(300));
  assert.deepEqual([...s.out[2].subarray(0, 4)], [0x82, 126, 1, 44]);
  assert.equal(s.out[2].length, 304);
  // two messages and half of a third land together
  const third = masked(0x82, [5, 6]);
  s.emit('data', Buffer.concat([masked(0x82, [1, 71, 185]), masked(0x81, [104, 105]), third.subarray(0, 3)]));
  s.emit('data', third.subarray(3));
  assert.deepEqual([...got[0]], [1, 71, 185]);
  assert.equal(got[1], 'hi');
  assert.deepEqual([...got[2]], [5, 6]);
  // one message in three pieces, with a ping between them
  s.emit('data', Buffer.concat([masked(0x01, [97]), masked(0x89, [9]), masked(0x00, [98]), masked(0x80, [99])]));
  assert.equal(got[3], 'abc');
  assert.deepEqual([...s.out[3]], [0x8a, 1, 9], 'the ping was answered');
  s.emit('data', masked(0x80, [1]));
  assert.equal(c.open, false, 'a piece of nothing is an error');
});

test('a save of everyone goes to the disk in one go', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wh-batch-')), stores = [];
  t.after(() => { stores.forEach((s) => s.close()); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const json = new JsonStore(dir), all = [await openStore(dir), json];
  stores.push(...all);
  for (const s of all) {
    const save = () => { for (let i = 0; i < 5; i++) s.saveHouse({ id: 'h' + i, token: 't' + i, n: i }, { level: i }); s.setMeta('season', { n: 3 }); };
    s.batch(save);
    assert.equal(s.loadHouse('t4').heir.level, 4);
    assert.deepEqual(s.getMeta('season'), { n: 3 });
    // something goes wrong half way: what came before it is kept, and saving still works after
    assert.throws(() => s.batch(() => { s.setMeta('season', { n: 4 }); throw new Error('boom'); }), /boom/);
    assert.deepEqual(s.getMeta('season'), { n: 4 });
    s.setMeta('season', { n: 5 });
    assert.deepEqual(s.getMeta('season'), { n: 5 });
  }
  assert.equal(JSON.parse(readFileSync(json.metaFile, 'utf8')).season.n, 5);
  assert.equal(Object.keys(JSON.parse(readFileSync(json.file, 'utf8'))).length, 5);
});

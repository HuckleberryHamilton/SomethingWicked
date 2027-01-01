// Strikes: two shadow mutes, then a season away, and nothing lost by it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../server/store.js';
import { Shard } from '../server/shard.js';
import { Strikes, banEnd, CLEAR_MS } from '../server/strikes.js';
import { run } from '../tools/strike.js';
import { calendarAt } from '../shared/sim/calendar.js';
import { PROTOCOL } from '../shared/protocol.js';
import { unpacker } from './unpack.js';

const HOUR = 3600e3, DAY = 24 * HOUR;
const memory = () => { const m = new Map(); return { getMeta: (k) => m.get(k) ?? null, setMeta: (k, v) => m.set(k, structuredClone(v)) }; };

test('an hour, a day, then a season; each can be taken back', () => {
  let now = Date.now();
  const st = new Strikes(memory(), () => now);
  assert.deepEqual(st.state('bo'), { muted: false, until: 0 });
  assert.equal(st.give('bo', 'x', 'ham').until, now + HOUR);
  assert.ok(st.state('bo').muted); now += HOUR + 1; assert.ok(!st.state('bo').muted, 'over after the hour');
  assert.equal(st.give('bo', 'x', 'ham').until, now + DAY); now += DAY + 1;
  const s = st.give('bo', 'x', 'ham');
  assert.equal(s.kind, 'season'); assert.equal(st.state('bo').until, s.until); assert.ok(!st.state('bo').muted);
  assert.equal(st.undo('bo')?.kind, 'season'); assert.equal(st.state('bo').until, 0); assert.equal(st.of('bo').length, 2);
  assert.equal(st.of('al').length, 0, 'nobody else is touched');
  now += CLEAR_MS; assert.equal(st.of('bo').length, 0, 'four clean weeks clear them');
  assert.equal(st.give('bo', 'x', 'ham').n, 1);
  assert.deepEqual(st.of('__proto__'), []); st.give('__proto__', 'x', 'ham'); assert.equal(st.of('__proto__').length, 1);
});

test('a season ban ends on a season turn, two to five days off, whenever it is given', () => {
  const t0 = Date.now();
  for (let h = 0; h < 24 * 60; h += 7) {
    const now = t0 + h * HOUR, end = banEnd(now), d = (end - now) / DAY;
    assert.ok(d >= 2 && d <= 5.1, `${d} days`);
    assert.notEqual(calendarAt(end - 5000).k, calendarAt(end + 5000).k, 'a turn of the season');
  }
});

test('on the server: muted lines reach only their speaker, a ban shows them out and keeps the House', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wh-strike-')), store = await openStore(dir), conns = [];
  t.after(() => { conns.forEach((c) => c.close()); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const shard = new Shard({ store, seed: 20261204, bots: 0, season: { length: 43200, firstRaid: 1200, raidEvery: 2700, raidLength: 600 }, log: () => {}, authCost: { N: 1024, r: 8, p: 1 } });
  const join = async (o) => {
    const h = {}, open = unpacker();
    const c = { open: true, ip: '1', backlog: 0, got: [], code: 0, on: (k, f) => { h[k] = f; }, send: (s) => c.got.push(open(s)), close: (code) => { if (c.open) { c.open = false; c.code = code; h.close?.(); } } };
    conns.push(c); shard.onConn(c); c.msg = (m) => h.message(JSON.stringify(m));
    c.msg({ t: 'hello', v: PROTOCOL, pass: 'letmein1', create: true, ...o });
    for (let i = 0; i < 300 && !c.got.some((m) => m.t === 'welcome' || m.t === 'err'); i++) await new Promise((r) => setTimeout(r, 5));
    return c;
  };
  const found = (given) => ({ faction: 'witch', given, name: 'Vane' });
  const bo = await join({ player: 'Bo', found: found('Bo') }), al = await join({ player: 'Al', found: found('Al') });
  const say = (c, msg) => { c.msg({ t: 'chat', id: 1, ch: 'kin', msg }); for (let i = 0; i < 4; i++) shard.tick(); };
  const heard = (c, msg) => c.got.some((m) => m.t === 'snap' && m.ev?.some((e) => e.e === 'chat' && e.msg === msg));
  say(bo, 'one'); assert.ok(heard(bo, 'one') && heard(al, 'one'));

  // the keeper's tool, on the same saves while the server runs
  assert.equal((await run(['give', 'Nobody', '--by', 'ham', '--why', 'x'], dir)).code, 1);
  assert.equal((await run(['give', 'Bo'], dir)).code, 2, 'who and why are asked for');
  assert.equal((await run(['give', 'Bo', '--by', 'peep', '--why', 'rude'], dir)).code, 0);
  say(bo, 'two'); assert.ok(heard(bo, 'two') && !heard(al, 'two'), 'only the speaker hears it');
  say(al, 'three'); assert.ok(heard(bo, 'three') && heard(al, 'three'));
  await run(['give', 'Bo', '--by', 'peep', '--why', 'rude again'], dir);
  const no = await run(['give', 'Bo', '--by', 'peep', '--why', 'still rude'], dir);
  assert.equal(no.code, 1); assert.match(no.out, /season-ok/); assert.ok(bo.open);
  await run(['give', 'Bo', '--by', 'ham', '--why', 'still rude', '--season-ok'], dir);
  for (let i = 0; i < 201; i++) shard.tick();
  assert.ok(!bo.open && al.open, 'only Bo is shown out');
  const back = await join({ player: 'Bo' });
  assert.ok(!back.got.some((m) => m.t === 'welcome')); assert.match(back.got.find((m) => m.t === 'err').msg, /until .*House is kept/);
  assert.match((await run(['status'], dir)).out, /bo:[\s\S]*still rude/);
  await run(['undo', 'Bo'], dir);
  const again = await join({ player: 'Bo' });
  assert.equal(again.got.find((m) => m.t === 'welcome')?.house.given, 'Bo', 'the same House is there');
});

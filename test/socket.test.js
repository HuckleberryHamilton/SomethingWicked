// The real client transport against a real server: packed snapshots both ways,
// how often the stick is told, a line that goes silent, and the page's files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import http from 'node:http';
import { SocketTransport } from '../client/net/socket.js';
import { Steer } from '../client/steer.js';
import { isMove } from '../shared/wire.js';

const until = async (f, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms;) { const v = f(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); } throw new Error('waited too long for ' + f); };

test('a player joins, walks and asks over the packed wire', { timeout: 40000 }, async (t) => {
  if (typeof WebSocket === 'undefined') return t.skip('global WebSocket needs Node 22+');
  const port = 22000 + Math.floor(Math.random() * 2000), data = mkdtempSync(path.join(tmpdir(), 'wh-sock-'));
  const proc = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { env: { ...process.env, PORT: String(port), DATA_DIR: data, BOTS: '12' }, stdio: 'pipe' });
  t.after(async () => {
    const gone = proc.exitCode !== null ? Promise.resolve() : new Promise((r) => proc.once('exit', r));
    proc.kill('SIGKILL');
    await gone;
    rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  await new Promise((res) => proc.stdout.on('data', (d) => { if (String(d).includes('listening')) res(0); }));

  const got = [];
  const tr = new SocketTransport(`ws://localhost:${port}/ws`, { faction: 'witch', given: 'Morwen', name: 'Thorne' }, 'Morwen', 1, false, 'hexfire9');
  t.after(() => tr.stop());
  tr.onMessage((m) => {
    got.push(m);
    if (m.t === 'err' && m.auth === 'new') tr.signIn('hexfire9', true);
    // no localStorage here to keep the device key in, so each new line signs in afresh
    if (m.t === 'err' && m.auth === 'pass') tr.signIn('hexfire9');
  });
  const last = () => got.filter((m) => m.t === 'snap').at(-1);
  await until(() => got.filter((m) => m.t === 'snap').length > 5);
  const first = got.find((m) => m.t === 'snap');
  assert.equal(first.inv.house.name, 'Thorne', 'the bag comes with the first snapshot');
  assert.ok(got.some((m) => m.t === 'town' && m.homes.some((h) => h.n === 'Thorne')));
  assert.ok(last().ents.some((e) => e[0] === last().you));
  assert.ok(tr.snapDue > performance.now(), 'the latest snapshot is due a little later');

  const from = { ...last().me };
  tr.send({ t: 'in', mx: 0.6, mz: 0.8, act: 1 });
  await until(() => Math.hypot(last().me.x - from.x, last().me.z - from.z) > 3);
  tr.send({ t: 'in', mx: 0, mz: 0, act: 0 });
  tr.send({ t: 'q', id: 5, q: 'memorial' });
  const r = await until(() => got.find((m) => m.t === 'reply' && m.id === 5));
  assert.equal(r.res.q, 'memorial');
  assert.ok(Array.isArray(r.res.honors));

  // bytes that make no sense: the client starts a fresh connection by itself
  const ws = tr.ws, n = got.length;
  ws.onmessage(/** @type {any} */ ({ data: new Uint8Array([250, 1, 2]).buffer }));
  await until(() => tr.ws !== ws && got.slice(n).some((m) => m.t === 'snap'));

  // a line that goes silent without closing: let go of it and dial again
  const dead = tr.ws, k = got.length;
  dead.onmessage = null;
  for (let i = 0; i < 6; i++) tr.watch();
  assert.ok(got.slice(k).some((m) => m.t === 'net' && m.status === 'reconnecting'));
  await until(() => tr.ws !== dead && got.slice(k).some((m) => m.t === 'snap'));

  // the page's files: small on the way out, free when nothing changed
  const get = (url, headers = {}) => /** @type {Promise<{status:number, headers:any, body:Buffer}>} */ (new Promise((res, rej) => {
    http.get({ port, path: url, headers }, (m) => { const b = []; m.on('data', (d) => b.push(d)); m.on('end', () => res({ status: m.statusCode || 0, headers: m.headers, body: Buffer.concat(b) })); }).on('error', rej);
  }));
  const plain = await get('/client/main.js'), br = await get('/client/main.js', { 'accept-encoding': 'gzip, br' }), gz = await get('/client/main.js', { 'accept-encoding': 'gzip' });
  assert.equal(br.headers['content-encoding'], 'br');
  assert.ok(brotliDecompressSync(br.body).equals(plain.body) && gunzipSync(gz.body).equals(plain.body));
  assert.ok(br.body.length < plain.body.length / 2);
  const again = await get('/client/main.js', { 'if-none-match': br.headers.etag });
  assert.equal(again.status, 304);
  assert.equal(again.body.length, 0);
  assert.equal((await get('/%E0%A4%A')).status, 400, 'a broken address is refused, not left hanging');
  assert.equal((await get('/nope.js')).status, 404);
});

test('the stick is told at once when it starts and stops, and once a tick while it turns', () => {
  const s = new Steer();
  const sent = [];
  // a second of a thumb circling at 120 frames a second
  for (let f = 0; f < 120; f++) { const a = f / 6, v = s.frame(1000 + f * 1000 / 120, Math.cos(a), Math.sin(a)); if (v) sent.push(v); }
  assert.ok(sent.length >= 18 && sent.length <= 22, `${sent.length} messages`);
  assert.deepEqual(s.frame(2001, 0, 0), [0, 0], 'letting go does not wait');
  assert.equal(s.frame(2010, 0, 0), null);
  assert.deepEqual(s.frame(2012, 1, 0), [1, 0], 'nor does setting off');
  let held = 0;
  for (let t = 2020; t < 7020; t += 16) if (s.frame(t, 1, 0)) held++;
  assert.ok(held >= 4 && held <= 5, `held still it repeats once a second (${held})`);
  // the last turn before the thumb rests still gets there
  s.frame(8000, 0, 1); s.frame(8010, 0.5, 0.5);
  assert.deepEqual(s.frame(8060, 0.5, 0.5), [0.5, 0.5]);
});

test('only a plain stick goes as three bytes', () => {
  assert.ok(isMove({ t: 'in', mx: 0.5, mz: 0, act: 1 }));
  assert.ok(isMove({ t: 'in', mx: 0, mz: 0, act: 0 }));
  assert.ok(!isMove({ t: 'in', mx: 0, mz: 0, act: 1 }), 'still here, not walking');
  assert.ok(!isMove({ t: 'in', mx: 1, mz: 0, act: 1, cast: 0 }));
  assert.ok(!isMove({ t: 'in', dodge: true, act: 1 }));
});

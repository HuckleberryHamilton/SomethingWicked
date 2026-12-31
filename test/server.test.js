// Server: WebSocket handshake math and a live shard round trip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { acceptKey } from '../server/ws.js';
import { PROTOCOL } from '../shared/protocol.js';
import { unpacker } from './unpack.js';

test('Sec-WebSocket-Accept matches RFC 6455 example', () => {
  assert.equal(acceptKey('dGhlIHNhbXBsZSBub25jZQ=='), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
});

test('a shard accepts two Houses and replicates the world', { timeout: 20000 }, async (t) => {
  if (typeof WebSocket === 'undefined') return t.skip('global WebSocket needs Node 22+');
  const port = 18000 + Math.floor(Math.random() * 2000);
  const data = mkdtempSync(path.join(tmpdir(), 'wh-'));
  const proc = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { env: { ...process.env, PORT: String(port), DATA_DIR: data, BOTS: '6' }, stdio: 'pipe' });
  // wait for the server to exit before deleting its folder: Windows will not
  // delete a database a running process still holds open
  t.after(async () => {
    const gone = proc.exitCode !== null ? Promise.resolve() : new Promise((r) => proc.once('exit', r));
    proc.kill('SIGTERM');
    await gone;
    rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  await new Promise(/** @type {(res: (v?: any) => void, rej: (e: any) => void) => void} */ ((res, rej) => {
    proc.stdout.on('data', (d) => { if (String(d).includes('listening')) res(); });
    proc.on('exit', (c) => rej(new Error('server exited ' + c)));
  }));

  const infoRes = await fetch(`http://localhost:${port}/api/info`);
  assert.equal(infoRes.headers.get('access-control-allow-origin'), '*', 'the landing page on another site can read /api/info');
  const info = await infoRes.json();
  assert.equal(info.mode, 'server');
  assert.equal((await fetch(`http://localhost:${port}/%2e%2e/package.json`)).status !== 200, true);

  const join = (player, found) => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${port}/ws`), open = unpacker();
    ws.binaryType = 'arraybuffer';
    const st = { ws, snaps: 0 };
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL, player, pass: 'hexfire9', create: true, found }));
    ws.onerror = reject;
    ws.onmessage = (e) => {
      const m = open(e.data);
      if (m.t === 'welcome') st.welcome = m;
      if (m.t === 'snap') { st.snaps++; st.last = m; if (st.snaps === 3) resolve(st); }
    };
  });
  const a = await join('Morwen', { faction: 'witch', given: 'Morwen', name: 'Thorne' });
  const b = await join('Aric', { faction: 'hunter', given: 'Aric', name: 'Vane' });
  assert.equal(a.welcome.token, undefined, 'the House token, which loads a House, stays on the server');
  assert.equal(a.last.me.rel, 0);
  assert.equal(b.welcome.house.faction, 'hunter');
  assert.ok(a.last.ents.length > 0);
  assert.ok(Array.isArray(a.last.obj.lr), 'nearby lairs ride along in the snapshot');
  a.ws.close();
  b.ws.close();

  // a client from an older build is told to reload
  const old = await new Promise((resolve) => {
    const ws = new WebSocket(`ws://localhost:${port}/ws`);
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL - 1, found: { faction: 'witch', given: 'Old', name: 'Build' } }));
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === 'err') { resolve(m.msg); ws.close(); } };
  });
  assert.match(String(old), /reload/i);
});

// Server: a restart (SIGTERM, as systemd sends it, or the stop file the Windows
// supervisor uses) keeps saves and warns players.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PROTOCOL } from '../shared/protocol.js';
import { unpacker } from './unpack.js';

const start = (port, data, extra = {}) => new Promise((resolve, reject) => {
  const proc = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { env: { ...process.env, PORT: String(port), DATA_DIR: data, BOTS: '4', ...extra }, stdio: 'pipe' });
  proc.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(proc); });
  proc.on('exit', (c) => reject(new Error('server exited early: ' + c)));
});
const exited = (proc) => new Promise((res) => (proc.exitCode !== null ? res(proc.exitCode) : proc.on('exit', res)));
const win = process.platform === 'win32';
/** Ask for a clean stop: SIGTERM, or on Windows (where SIGTERM kills outright) the stop file. */
const askStop = (proc, stopFile) => { if (win) writeFileSync(stopFile, ''); else proc.kill('SIGTERM'); };
/** Kill a server, wait for it to go, then delete its folder (Windows will not delete an open database). */
const cleanUp = async (proc, data) => {
  const gone = exited(proc);
  proc.kill('SIGKILL');
  await gone;
  rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
};

/** open a socket, say hello, resolve once welcomed; keeps collecting messages in `got` */
const join = (port, hello) => new Promise((resolve, reject) => {
  const ws = new WebSocket(`ws://localhost:${port}/ws`);
  const st = { ws, got: [], closeCode: null }, open = unpacker();
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL, ...hello }));
  ws.onerror = reject;
  ws.onclose = (e) => { st.closeCode = e.code; };
  ws.onmessage = (e) => {
    const m = open(e.data);
    st.got.push(m);
    if (m.t === 'auth') st.key = m.key;
    if (m.t === 'welcome') { st.welcome = m; resolve(st); }
  };
});

test('a clean stop (SIGTERM, or the stop file on Windows) warns players and a restart keeps the House', { timeout: 30000 }, async (t) => {
  if (typeof WebSocket === 'undefined') return t.skip('global WebSocket needs Node 22+');
  const port = 20000 + Math.floor(Math.random() * 2000);
  const data = mkdtempSync(path.join(tmpdir(), 'wh-restart-'));
  const stopFile = path.join(data, 'stop.request');
  let proc = await start(port, data, { STOP_FILE: stopFile });
  t.after(() => cleanUp(proc, data));

  const info = await (await fetch(`http://localhost:${port}/api/info`)).json();
  assert.equal(typeof info.build, 'string', '/api/info reports a build id');
  const health = await (await fetch(`http://localhost:${port}/healthz`)).json();
  assert.equal(health.build, info.build);

  const a = await join(port, { player: 'Morwen', pass: 'hexfire9', create: true, found: { faction: 'witch', given: 'Morwen', name: 'Thorne' } });
  assert.match(a.key, /^[a-f0-9]{64}$/, 'a device key comes back with the first sign-in');
  await new Promise((r) => setTimeout(r, 300));

  const done = exited(proc);
  askStop(proc, stopFile);
  assert.equal(await done, 0, 'clean exit on a stop request');
  assert.ok(a.got.some((m) => m.t === 'err' && /restarting/i.test(m.msg)), 'connected players are told the valley is restarting');
  for (let i = 0; i < 20 && a.closeCode == null; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(a.closeCode, 1012, 'sockets close as "service restart", so clients come straight back');

  proc = await start(port, data);
  const b = await join(port, { player: 'morwen', key: a.key });
  assert.equal(b.welcome.house.name, 'Thorne', 'same House after the restart, signed in by the device key');
  assert.equal(b.key, undefined, 'no password, so no new key');
  b.ws.close();
});

test('a stop file makes the server save and exit cleanly (the Windows way to stop)', { timeout: 30000 }, async (t) => {
  if (typeof WebSocket === 'undefined') return t.skip('global WebSocket needs Node 22+');
  const port = 22000 + Math.floor(Math.random() * 2000);
  const data = mkdtempSync(path.join(tmpdir(), 'wh-stop-'));
  const stopFile = path.join(data, 'stop.request');
  const proc = await start(port, data, { STOP_FILE: stopFile });
  t.after(() => cleanUp(proc, data));
  const health = await (await fetch(`http://localhost:${port}/healthz`)).json();
  assert.equal(health.pid, proc.pid, '/healthz reports the server process id');
  const a = await join(port, { player: 'Aric', pass: 'silverbolt', create: true, found: { faction: 'hunter', given: 'Aric', name: 'Vane' } });
  const done = exited(proc);
  writeFileSync(stopFile, 'stop');
  assert.equal(await done, 0, 'clean exit after the stop file appears');
  assert.ok(a.got.some((m) => m.t === 'err' && /restarting/i.test(m.msg)), 'players are warned');
  assert.equal(existsSync(stopFile), false, 'the stop file is consumed');
});

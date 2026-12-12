// Updates without a full reset: what survives a restart, the save-format
// guard, which pushes need a restart at all, and the DuckDNS updater.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore, checkSaveFormat, saveFormatProblem } from '../server/store.js';
import { Shard, worldState, restoreWorld } from '../server/shard.js';
import { Sim } from '../shared/sim/sim.js';
import { SAVE_FORMAT } from '../shared/constants.js';
import { planDeploy } from '../tools/deploy-plan.js';
import { readSaveFormat } from '../tools/check-saves.js';
import { duckSettings, updateUrl, updateDuck } from '../tools/duckdns.js';

// Windows will not delete a file something still holds open, and may hold it a
// moment after it is closed: retry a little before giving up
const rmTemp = (d) => rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
const tmp = (t, tag) => { const d = mkdtempSync(path.join(tmpdir(), tag)); t.after(() => rmTemp(d)); return d; };
const TOKEN = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';

// ── which pushes restart the game ─────────────────────────────────────

test('page-only pushes skip the restart; server and simulation changes restart', () => {
  assert.equal(planDeploy(['client/ui/hud.js', 'web/styles.css', 'docs/ROADMAP.md', 'README.md', 'test/world.test.js']).restart, false);
  assert.equal(planDeploy(['tools/build.js', 'LINUXSERV/README.md', 'LINUXSERV/update.sh', 'WINDOWSSERV/ops/update.mjs']).restart, false);
  assert.equal(planDeploy([]).restart, false);
  for (const f of ['server/shard.js', 'shared/sim/combat.js', 'shared/protocol.js', 'package.json', 'LINUXSERV/systemd/wicked.service', 'WINDOWSSERV/ops/supervise.mjs']) {
    assert.equal(planDeploy(['client/main.js', f]).restart, true, f);
  }
  assert.deepEqual(planDeploy(['client/main.js', 'server/ws.js']).because, ['server/ws.js']);
});

test('deploy-plan reads a real git range and says restart when in doubt', (t) => {
  const git = spawnSync('git', ['--version']);
  if (git.status !== 0) return t.skip('needs git');
  const repo = tmp(t, 'wh-plan-');
  const g = (...a) => spawnSync('git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', ...a], { cwd: repo, encoding: 'utf8' });
  g('init', '-q');
  writeFileSync(path.join(repo, 'a.txt'), '1');
  g('add', '.'); g('commit', '-qm', 'one');
  const one = g('rev-parse', 'HEAD').stdout.trim();
  mkdirSync(path.join(repo, 'client'), { recursive: true }); // not `mkdir -p`: Windows has no such program
  writeFileSync(path.join(repo, 'client', 'x.js'), '1');
  g('add', '.'); g('commit', '-qm', 'two');
  const two = g('rev-parse', 'HEAD').stdout.trim();
  const tool = path.resolve('tools/deploy-plan.js');
  const plan = (...a) => spawnSync(process.execPath, [tool, ...a], { cwd: repo, encoding: 'utf8' }).stdout.trim();
  assert.equal(plan(one, two), 'reload');
  assert.equal(plan('not-a-commit', two), 'restart');
  assert.equal(plan('deadbeefdeadbeef', two), 'restart', 'unknown commit');
});

// ── save format guard ─────────────────────────────────────────────────

test('the save-format check: same is fine, older needs a reset, newer is refused', () => {
  assert.equal(saveFormatProblem(1, false, 1), null);
  assert.equal(saveFormatProblem(null, false, 1), null, 'saves from before the stamp are format 1');
  assert.equal(saveFormatProblem(null, true, 5), null, 'empty saves take any format');
  assert.match(saveFormatProblem(null, false, 2), /full reset/);
  assert.match(saveFormatProblem(1, false, 2), /full reset/);
  assert.match(saveFormatProblem(3, false, 2), /newer version/);
});

test('a store is stamped on first use; check-saves reads the stamp without writing', async (t) => {
  for (const kind of ['sqlite', 'json']) {
    const dir = tmp(t, 'wh-fmt-');
    if (kind === 'json') writeFileSync(path.join(dir, 'houses.json'), JSON.stringify({ h1: { house: { id: 'h1', token: 'x' }, heir: null } }));
    const store = await openStore(dir);
    if (kind === 'json' && store.kind !== 'json') { store.close(); continue; }
    if (kind === 'sqlite' && store.kind !== 'sqlite') { store.close(); continue; }
    assert.equal(checkSaveFormat(store, SAVE_FORMAT), null);
    assert.equal(store.getMeta('saveFormat'), SAVE_FORMAT, kind + ': stamped');
    store.close();
    assert.deepEqual(await readSaveFormat(dir), { have: SAVE_FORMAT, empty: false }, kind);
  }
  assert.deepEqual(await readSaveFormat(tmp(t, 'wh-fmt-')), { have: null, empty: true }, 'no saves at all');
});

test('the server refuses saves from another format and leaves them alone', { timeout: 20000 }, async (t) => {
  const dir = tmp(t, 'wh-refuse-');
  const store = await openStore(dir);
  store.setMeta('saveFormat', SAVE_FORMAT + 1);
  store.setMeta('season', { n: 4, elapsed: 10, score: { witch: 1, hunter: 2 }, nextRaidIn: 60 });
  store.close();
  const port = 24000 + Math.floor(Math.random() * 1000);
  const proc = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { env: { ...process.env, PORT: String(port), DATA_DIR: dir, BOTS: '0' }, stdio: 'pipe' });
  let out = '';
  proc.stdout.on('data', (d) => (out += d));
  const code = await new Promise((res) => proc.on('exit', res));
  assert.equal(code, 3, 'exits with code 3 so the updater rolls back');
  assert.match(out, /Refusing to start/);
  assert.doesNotMatch(out, /listening/);
  const again = await openStore(dir);
  assert.equal(again.getMeta('saveFormat'), SAVE_FORMAT + 1, 'format stamp untouched');
  assert.equal(again.getMeta('season').n, 4, 'saves untouched');
  again.close();
  const cs = spawnSync(process.execPath, ['tools/check-saves.js'], { env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });
  assert.equal(cs.status, 3, 'the updater\'s check says the same');
});

// ── world state across a restart ──────────────────────────────────────

test('shrines, bastion damage and a Raid Night in progress survive a restart', async (t) => {
  // cleanup closes the store before deleting its folder (cleanups run in the
  // order they are added, and Windows will not delete an open database)
  const dir = mkdtempSync(path.join(tmpdir(), 'wh-world-'));
  const season = { length: 3600, firstRaid: 60, raidEvery: 600, raidLength: 300 };
  let store = await openStore(dir);
  let shard = new Shard({ store, seed: 7, bots: 0, season, log: () => {} });
  const sim = shard.sim;
  sim.shrines[0].owner = 'witch'; sim.shrines[0].prog = 100;
  sim.shrines[2].owner = 'hunter'; sim.shrines[2].prog = -63.5;
  sim.bastions[1].hp = 1234;
  sim.season.raid = true; sim.season.raidEnd = sim.time + 120;
  shard.saveAll();
  store.close();

  store = await openStore(dir);
  shard = new Shard({ store, seed: 7, bots: 0, season, log: () => {} });
  t.after(() => { store.close(); rmTemp(dir); });
  const s2 = shard.sim;
  assert.equal(s2.shrines[0].owner, 'witch');
  assert.equal(s2.shrines[2].owner, 'hunter');
  assert.equal(s2.shrines[2].prog, -63.5);
  assert.equal(s2.shrines[1].owner, null);
  assert.equal(s2.bastions[1].hp, 1234);
  assert.equal(s2.bastions[0].hp, s2.bastions[0].maxHp);
  assert.equal(s2.season.raid, true, 'Raid Night carries on');
  assert.ok(Math.abs(s2.season.raidEnd - s2.time - 120) < 1, 'with the time it had left');

  // another valley (seed) does not inherit it
  const other = new Shard({ store, seed: 8, bots: 0, season, log: () => {} });
  assert.equal(other.sim.shrines[0].owner, null);
});

test('restoring world state ignores junk', () => {
  const sim = new Sim({ seed: 7, bots: 0 });
  restoreWorld(sim, { shrines: [{ id: 0, prog: 1e9, owner: 'constructor' }, { id: 99, prog: 5 }, null], bastions: [{ id: 'b0', hp: -5, ruined: 'yes' }, { id: '__proto__', hp: 1 }], raid: { left: 'soon' } });
  assert.equal(sim.shrines[0].prog, 100);
  assert.equal(sim.shrines[0].owner, null);
  assert.equal(sim.bastions[0].hp, 0);
  assert.equal(sim.season.raid, false);
  restoreWorld(sim, {});
  const w = worldState(sim);
  assert.equal(w.shrines.length, sim.shrines.length);
  assert.equal(w.raid, null);
});

// ── DuckDNS ───────────────────────────────────────────────────────────

test('DuckDNS settings: placeholder and missing are skipped, bad values explained', () => {
  assert.equal(duckSettings({}).ok, false);
  assert.equal(/** @type {any} */ (duckSettings({})).skip, true);
  const ph = /** @type {any} */ (duckSettings({ DUCKDNS_DOMAIN: 'mygame', DUCKDNS_TOKEN: 'your-duckdns-token-here' }));
  assert.equal(ph.skip, true);
  assert.match(ph.why, /placeholder/);
  const bad = /** @type {any} */ (duckSettings({ DUCKDNS_DOMAIN: 'my game!', DUCKDNS_TOKEN: TOKEN }));
  assert.equal(bad.skip, false);
  const ok = /** @type {any} */ (duckSettings({ DUCKDNS_DOMAIN: 'MyGame.duckdns.org', DUCKDNS_TOKEN: TOKEN }));
  assert.equal(ok.ok, true);
  assert.equal(ok.sub, 'mygame');
  assert.equal(/** @type {any} */ (duckSettings({ DUCKDNS_DOMAIN: 'mygame', DUCKDNS_TOKEN: 'abc' })).skip, false);
});

test('the DuckDNS token only ever goes to DuckDNS (or a local test server)', () => {
  const s = /** @type {any} */ (duckSettings({ DUCKDNS_DOMAIN: 'mygame', DUCKDNS_TOKEN: TOKEN }));
  const u = updateUrl({}, s);
  assert.equal(u.origin + u.pathname, 'https://www.duckdns.org/update');
  assert.equal(u.searchParams.get('domains'), 'mygame');
  for (const bad of ['https://evil.example/update', 'http://www.duckdns.org/update', 'https://www.duckdns.org.evil.example/update', 'http://10.0.0.5/update']) {
    assert.throws(() => updateUrl({ DUCKDNS_URL: bad }, s), /only point at DuckDNS/, bad);
  }
});

test('the DuckDNS updater reports OK and KO without printing the token', async (t) => {
  let answer = 'OK';
  /** @type {any} */ let seen = null;
  const srv = http.createServer((req, res) => { seen = new URL(req.url || '/', 'http://x'); res.end(answer); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', () => r(undefined)));
  t.after(() => srv.close());
  const port = /** @type {any} */ (srv.address()).port;
  const env = { DUCKDNS_DOMAIN: 'mygame', DUCKDNS_TOKEN: TOKEN, DUCKDNS_URL: `http://127.0.0.1:${port}/update` };
  let r = await updateDuck(env);
  assert.equal(r.code, 0);
  assert.match(r.line, /mygame\.duckdns\.org is up to date/);
  assert.equal(seen.searchParams.get('token'), TOKEN);
  assert.equal(seen.searchParams.get('ip'), '', 'DuckDNS works out the address itself');
  answer = 'KO';
  r = await updateDuck(env);
  assert.equal(r.code, 1);
  assert.doesNotMatch(r.line, new RegExp(TOKEN));
  r = await updateDuck({ ...env, DUCKDNS_TOKEN: 'your-duckdns-token-here' });
  assert.equal(r.code, 0, 'placeholder: quietly does nothing');
  // through the command line with a settings file, the way the timer runs it
  const dir = tmp(t, 'wh-duck-');
  writeFileSync(path.join(dir, 'wicked.env'), `# x\nDUCKDNS_DOMAIN=mygame\nDUCKDNS_TOKEN=${TOKEN}\nDUCKDNS_URL=http://127.0.0.1:${port}/update\n`);
  answer = 'OK';
  // (not spawnSync: that would block this process, which is the test server)
  const cli = await new Promise((res) => {
    const p = spawn(process.execPath, ['tools/duckdns.js', '--env', path.join(dir, 'wicked.env')]);
    let out = '';
    p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
    p.on('exit', (code) => res({ code, out }));
  });
  assert.equal(cli.code, 0, cli.out);
  assert.match(cli.out, /up to date/);
  assert.ok(!cli.out.includes(TOKEN));
  assert.ok(readFileSync(path.join(dir, 'wicked.env'), 'utf8').includes(TOKEN));
});

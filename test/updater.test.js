// LINUXSERV/update.sh end to end, against a tiny stand-in game in a scratch
// git repo: a page-only push goes live without a restart, a server push
// restarts, a push that fails its tests never touches the live copy, and a
// push that changes the save format is held back. Linux only (bash, flock).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, copyFileSync, existsSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const have = (cmd) => spawnSync('sh', ['-c', `command -v ${cmd}`]).status === 0;

const FAKE = {
  'server/index.js': `import http from 'node:http'; import fs from 'node:fs';
// v1
const build = () => { try { return JSON.parse(fs.readFileSync('dist/build.json', 'utf8')).build; } catch { return 'unknown'; } };
http.createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ok: true, build: build(), pid: process.pid })); }).listen(+process.env.PORT, '127.0.0.1');
`,
  'client/app.js': 'export const v = 1;\n',
  'tools/build.js': `import fs from 'node:fs'; import crypto from 'node:crypto';
const h = crypto.createHash('sha256');
for (const f of ['client/app.js', 'server/index.js']) h.update(fs.readFileSync(f));
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/build.json', JSON.stringify({ build: h.digest('hex').slice(0, 10) }));
`,
  'tools/check-saves.js': `import fs from 'node:fs'; if (fs.existsSync('RESET_NEEDED')) { console.log('check-saves: needs a reset'); process.exit(3); }\n`,
  'test/ok.test.js': `import { test } from 'node:test'; import fs from 'node:fs';
test('ok', () => { if (fs.existsSync('FAIL_TESTS')) throw new Error('told to fail'); });
`,
  'package.json': '{ "type": "module" }\n',
};

test('update.sh: no restart for page-only pushes, restarts for server pushes, holds bad ones back', { timeout: 120000 }, async (t) => {
  if (process.platform === 'win32' || !['bash', 'git', 'flock', 'curl', 'setsid'].every(have)) return t.skip('needs Linux with bash, git, flock, curl, setsid');
  const root = mkdtempSync(path.join(tmpdir(), 'wh-upd-'));
  const work = path.join(root, 'work'), origin = path.join(root, 'origin.git'), app = path.join(root, 'app'), state = path.join(root, 'var');
  const pidFile = path.join(root, 'server.pid');
  const port = 26000 + Math.floor(Math.random() * 2000);
  t.after(() => {
    try { process.kill(+readFileSync(pidFile, 'utf8')); } catch { /* gone */ }
    rmSync(root, { recursive: true, force: true });
  });
  const git = (cwd, ...a) => {
    const r = spawnSync('git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', '-c', 'init.defaultBranch=main', ...a], { cwd, encoding: 'utf8' });
    assert.equal(r.status, 0, `git ${a.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const put = (rel, text) => { mkdirSync(path.dirname(path.join(work, rel)), { recursive: true }); writeFileSync(path.join(work, rel), text); };
  const push = (msg) => { git(work, 'add', '-A'); git(work, 'commit', '-qm', msg); git(work, 'push', '-q', 'origin', 'HEAD:main'); return git(work, 'rev-parse', 'HEAD'); };

  mkdirSync(work);
  git(root, 'init', '-q', '--bare', origin);
  git(work, 'init', '-q');
  for (const [rel, text] of Object.entries(FAKE)) put(rel, text);
  mkdirSync(path.join(work, 'tools'), { recursive: true });
  copyFileSync('tools/deploy-plan.js', path.join(work, 'tools', 'deploy-plan.js'));
  git(work, 'remote', 'add', 'origin', origin);
  const first = push('first');
  git(root, 'clone', '-q', '--branch', 'main', origin, app);
  spawnSync(process.execPath, ['tools/build.js'], { cwd: app });

  writeFileSync(path.join(root, 'restart.sh'), `#!/usr/bin/env bash
cd ${app}
if [ -f ${pidFile} ]; then p=$(cat ${pidFile}); kill "$p" 2>/dev/null; while kill -0 "$p" 2>/dev/null; do sleep 0.1; done; fi
PORT=${port} setsid node server/index.js > ${root}/server.log 2>&1 < /dev/null &
echo $! > ${pidFile}
`);
  const conf = path.join(root, 'wicked.env');
  writeFileSync(conf, `APP_DIR=${app}\nSTATE_DIR=${state}\nDATA_DIR=${state}/data\nWICKED_BRANCH=main\nPORT=${port}\nWICKED_USER=\nRESTART_CMD="bash ${root}/restart.sh"\nSKIP_UNITS=1\n`);
  // the box runs its tests with a plain "node --test"; inside this test run,
  // NODE_TEST_CONTEXT would turn that nested run into a reporter for us
  /** @type {Record<string, string|undefined>} */
  const env = { ...process.env, WICKED_CONF: conf };
  delete env.NODE_TEST_CONTEXT;
  delete env.SKIP_TESTS;
  const update = (...a) => spawnSync('bash', [path.resolve('LINUXSERV/update.sh'), ...a], { env, encoding: 'utf8' });
  const health = async () => { for (let i = 0; i < 50; i++) { try { return await (await fetch(`http://127.0.0.1:${port}/healthz`)).json(); } catch { await new Promise((r) => setTimeout(r, 100)); } } return null; };
  const live = () => git(app, 'rev-parse', 'HEAD');
  const log = () => readFileSync(path.join(state, 'state', 'update.log'), 'utf8');

  spawnSync('bash', [path.join(root, 'restart.sh')]);
  const h0 = await health();
  assert.ok(h0, 'stand-in server is up');
  assert.equal(live(), first);

  // 1. a page-only push: live, same process, new build served
  put('client/app.js', 'export const v = 2;\n');
  const pageOnly = push('client tweak');
  let r = update();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(live(), pageOnly);
  let h = await health();
  assert.equal(h.pid, h0.pid, 'no restart');
  assert.notEqual(h.build, h0.build, 'the new build is served');
  assert.match(log(), /no restart/);
  assert.equal(existsSync(path.join(state, 'state', 'stage')), false, 'staging copy cleaned up');

  // 2. a server push: restarted
  put('server/index.js', FAKE['server/index.js'].replace('// v1', '// v2'));
  const serverPush = push('server tweak');
  r = update();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(live(), serverPush);
  const h2 = await health();
  assert.notEqual(h2.pid, h0.pid, 'restarted');
  assert.match(log(), /game restarted/);

  // 3. a push whose tests fail: the live copy is never touched
  put('FAIL_TESTS', 'yes');
  put('client/app.js', 'export const v = 3;\n');
  const broken = push('broken');
  r = update();
  assert.equal(r.status, 1);
  assert.equal(live(), serverPush, 'still on the last good commit');
  assert.equal(existsSync(path.join(app, 'FAIL_TESTS')), false);
  assert.equal((await health()).pid, h2.pid, 'and the game was not restarted');
  assert.equal(readFileSync(path.join(state, 'state', 'bad-commit'), 'utf8').trim(), broken);
  assert.equal(update().status, 0, 'the same broken commit is not retried');

  // 4. a push that changes the save format: held, old version keeps running
  unlinkSync(path.join(work, 'FAIL_TESTS'));
  put('RESET_NEEDED', 'yes');
  const format = push('new save format');
  r = update();
  assert.equal(r.status, 1);
  assert.equal(live(), serverPush);
  assert.equal((await health()).pid, h2.pid);
  assert.match(readFileSync(path.join(state, 'state', 'held-commit'), 'utf8'), new RegExp('^' + format + ' check-saves: needs a reset'));
  assert.match(log(), /HELD/);
  assert.equal(update().status, 0, 'a held commit is not retried every minute');

  // 5. the next good push goes through and clears the warnings
  unlinkSync(path.join(work, 'RESET_NEEDED'));
  put('client/app.js', 'export const v = 4;\n');
  const fixed = push('fixed');
  r = update();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(live(), fixed);
  assert.equal(existsSync(path.join(state, 'state', 'held-commit')), false);
  assert.equal(existsSync(path.join(state, 'state', 'bad-commit')), false);
});

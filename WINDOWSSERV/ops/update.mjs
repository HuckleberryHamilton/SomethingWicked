// Pull the branch; if it moved, build and test it, ask the game to restart,
// and check the new version answers. If anything fails, put the last good
// version back. Runs every minute from the "SomethingWicked-Update" task.
// By hand:  node update.mjs [--force]     (SKIP_TESTS=1 skips the tests)
import fs from 'node:fs';
import path from 'node:path';
import { layout, loadEnvFile, run, git, health, sleep, readText, logLine } from './common.mjs';

const force = process.argv.includes('--force');
const L = layout();
const conf = { ...process.env, ...loadEnvFile(L.conf) };
const branch = conf.WICKED_BRANCH || 'main';
const port = Number(conf.PORT || 8080);
fs.mkdirSync(L.state, { recursive: true });
const stopFile = path.join(L.state, 'stop.request');
const say = (m) => logLine(L.state, m);

// one update at a time (a lock older than 20 minutes is treated as left over)
const lock = path.join(L.state, 'update.lock');
try {
  try { if (Date.now() - fs.statSync(lock).mtimeMs > 20 * 60 * 1000) fs.rmSync(lock); } catch { /* none */ }
  fs.closeSync(fs.openSync(lock, 'wx'));
} catch { console.log('update: another update is running'); process.exit(0); }
process.on('exit', () => { try { fs.rmSync(lock, { force: true }); } catch { /* ignore */ } });

const build = () => run(process.execPath, ['tools/build.js'], { cwd: L.app });
const wantBuild = () => { try { return JSON.parse(readText(path.join(L.app, 'dist', 'build.json'))).build; } catch { return null; } };

/** Ask the running game to save and exit; the supervisor starts it again. Resolve true once a NEW process serves the expected build. */
async function restartAndWait() {
  const before = await health(port);
  fs.writeFileSync(stopFile, 'stop');
  const want = wantBuild();
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    const h = await health(port);
    if (h && h.build === want && (!before || h.pid !== before.pid)) return true;
  }
  return false;
}

async function main() {
  const cur = git(L.app, ['rev-parse', 'HEAD']).stdout.trim();
  if (!cur) { console.error('update: ' + L.app + ' is not a git checkout'); return 2; }
  if (!git(L.app, ['fetch', '--quiet', 'origin', branch]).ok) { console.error('update: fetch failed (network?)'); return 0; }
  const next = git(L.app, ['rev-parse', 'FETCH_HEAD']).stdout.trim();
  const bad = readText(path.join(L.state, 'bad-commit'));
  if (next === cur && !force) return 0;
  if (next === bad && !force) return 0;   // already failed once; wait for a new push

  say(`update: ${cur.slice(0, 7)} -> ${next.slice(0, 7)} (${branch})`);

  const rollback = async (why, restart) => {
    say(`update: FAILED at ${why}. Putting ${cur.slice(0, 7)} back.`);
    fs.writeFileSync(path.join(L.state, 'bad-commit'), next);
    git(L.app, ['reset', '--quiet', '--hard', cur]);
    build();
    if (restart && !(await restartAndWait())) say('update: WARNING the old version did not come back either. Run status');
    return 1;
  };

  if (!git(L.app, ['reset', '--quiet', '--hard', next]).ok) return rollback('git reset', false);
  const b = build();
  fs.writeFileSync(path.join(L.state, 'build.log'), b.out);
  if (!b.ok) return rollback('build (see state/build.log)', false);
  if (process.env.SKIP_TESTS !== '1') {
    const t = run(process.execPath, ['--test', 'test/**/*.test.js'], { cwd: L.app });
    fs.writeFileSync(path.join(L.state, 'test.log'), t.out);
    if (!t.ok) return rollback('tests (see state/test.log)', false);
  }
  if (!(await restartAndWait())) return rollback('restart / health check', true);

  fs.writeFileSync(path.join(L.state, 'last-good'), next + '\n');
  fs.rmSync(path.join(L.state, 'bad-commit'), { force: true });
  say(`update: OK now running ${next.slice(0, 7)}`);
  return 0;
}

process.exitCode = await main();

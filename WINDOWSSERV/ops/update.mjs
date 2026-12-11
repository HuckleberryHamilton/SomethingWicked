// Pull the branch; if it moved, build and test the new version on the side
// while the game keeps running, then put it live:
//   - a change only to what the browser loads (client/, web/) goes live with
//     no restart: open pages are offered "Reload";
//   - a change to the server or the simulation restarts the game: it saves,
//     players are told, and they reconnect by themselves a second or two later;
//   - a change the saves cannot survive (SAVE_FORMAT) is held back, and the
//     old version keeps running until someone runs "wicked reset" on purpose.
// If anything fails, the last good version stays (or is put back).
// Runs every minute from the "SomethingWicked-Update" task.
// By hand:  node update.mjs [--force]   (--force always restarts; SKIP_TESTS=1 skips the tests)
import fs from 'node:fs';
import path from 'node:path';
import { layout, loadEnvFile, run, git, health, sleep, readText, logLine } from './common.mjs';

const force = process.argv.includes('--force');
const L = layout();
const conf = { ...process.env, ...loadEnvFile(L.conf) };
const branch = conf.WICKED_BRANCH || 'main';
const port = Number(conf.PORT || 8080);
const dataDir = conf.DATA_DIR || L.data;
fs.mkdirSync(L.state, { recursive: true });
const stopFile = path.join(L.state, 'stop.request');
const stage = path.join(L.state, 'stage');
const say = (m) => logLine(L.state, m);

// one update at a time (a lock older than 20 minutes is treated as left over)
const lock = path.join(L.state, 'update.lock');
try {
  try { if (Date.now() - fs.statSync(lock).mtimeMs > 20 * 60 * 1000) fs.rmSync(lock); } catch { /* none */ }
  fs.closeSync(fs.openSync(lock, 'wx'));
} catch { console.log('update: another update is running'); process.exit(0); }
process.on('exit', () => { try { fs.rmSync(lock, { force: true }); } catch { /* ignore */ } });

const build = (cwd = L.app) => run(process.execPath, ['tools/build.js'], { cwd });
const wantBuild = () => { try { return JSON.parse(readText(path.join(L.app, 'dist', 'build.json'))).build; } catch { return null; } };
const unstage = () => {
  git(L.app, ['worktree', 'remove', '--force', stage]);
  fs.rmSync(stage, { recursive: true, force: true });
  git(L.app, ['worktree', 'prune']);
};

/** Healthy, serving the build in dist/, and (when oldPid is given) a new process. */
async function waitHealthy(oldPid) {
  for (let i = 0; i < 60; i++) {
    const h = await health(port);
    const want = wantBuild();
    if (h && (!want || h.build === want) && (!oldPid || h.pid !== oldPid)) return true;
    await sleep(1000);
  }
  return false;
}

/** Ask the running game to save and exit; the supervisor starts it again. */
async function restartAndWait() {
  const before = await health(port);
  fs.writeFileSync(stopFile, 'stop');
  return waitHealthy(before?.pid ?? -1);
}

async function main() {
  const cur = git(L.app, ['rev-parse', 'HEAD']).stdout.trim();
  if (!cur) { console.error('update: ' + L.app + ' is not a git checkout'); return 2; }
  if (!git(L.app, ['fetch', '--quiet', 'origin', branch]).ok) { console.error('update: fetch failed (network?)'); return 0; }
  const next = git(L.app, ['rev-parse', 'FETCH_HEAD']).stdout.trim();
  const bad = readText(path.join(L.state, 'bad-commit'));
  const held = readText(path.join(L.state, 'held-commit')).split(' ')[0];
  if (next === cur && !force) return 0;
  if ((next === bad || next === held) && !force) return 0;   // wait for a new push

  say(`update: ${cur.slice(0, 7)} -> ${next.slice(0, 7)} (${branch})`);
  const markBad = () => fs.writeFileSync(path.join(L.state, 'bad-commit'), next);

  // 1. build and test the new version beside the live one
  unstage();
  const wt = git(L.app, ['worktree', 'add', '--detach', '--force', stage, next]);
  if (!wt.ok) { fs.writeFileSync(path.join(L.state, 'build.log'), wt.out); say(`update: FAILED to check out ${next.slice(0, 7)} (see state/build.log)`); return 1; }
  const sb = build(stage);
  fs.writeFileSync(path.join(L.state, 'build.log'), sb.out);
  if (!sb.ok) { say(`update: FAILED at build (see state/build.log). Still running ${cur.slice(0, 7)}.`); markBad(); unstage(); return 1; }
  if (process.env.SKIP_TESTS !== '1') {
    const t = run(process.execPath, ['--test', 'test/**/*.test.js'], { cwd: stage });
    fs.writeFileSync(path.join(L.state, 'test.log'), t.out);
    if (!t.ok) { say(`update: FAILED at tests (see state/test.log). Still running ${cur.slice(0, 7)}.`); markBad(); unstage(); return 1; }
  }
  // 2. can the new version read the saves? (read-only check)
  if (fs.existsSync(path.join(stage, 'tools', 'check-saves.js'))) {
    const c = run(process.execPath, ['tools/check-saves.js'], { cwd: stage, env: { ...process.env, DATA_DIR: dataDir } });
    if (c.code === 3) {
      say(`update: HELD ${next.slice(0, 7)}: it changes the save format. Still running ${cur.slice(0, 7)}. A full reset is needed: wicked reset`);
      fs.writeFileSync(path.join(L.state, 'held-commit'), `${next} ${c.stdout.trim()}\n`);
      unstage();
      return 1;
    }
  }
  // 3. restart, or just swap the files in?
  let plan = 'restart';
  if (!force && fs.existsSync(path.join(stage, 'tools', 'deploy-plan.js'))) {
    const p = run(process.execPath, ['tools/deploy-plan.js', cur, next], { cwd: stage });
    if (p.ok && p.stdout.trim() === 'reload') plan = 'reload';
  }
  unstage();
  if (!(await health(port))) plan = 'restart';   // no healthy server to keep: start one

  const rollback = async (why, restart) => {
    say(`update: FAILED at ${why}. Putting ${cur.slice(0, 7)} back.`);
    markBad();
    git(L.app, ['reset', '--quiet', '--hard', cur]);
    build();
    if (restart && !(await restartAndWait())) say('update: WARNING the old version did not come back either. Run status');
    return 1;
  };

  // 4. put it live
  if (!git(L.app, ['reset', '--quiet', '--hard', next]).ok) return rollback('git reset', false);
  const b = build();
  fs.writeFileSync(path.join(L.state, 'build.log'), b.out);
  if (!b.ok) return rollback('build (see state/build.log)', false);
  if (plan === 'reload') {
    if (!(await waitHealthy(null))) return rollback('health check', true);
    say(`update: OK now running ${next.slice(0, 7)} (page-only change: no restart, open pages are offered Reload)`);
  } else {
    if (!(await restartAndWait())) return rollback('restart / health check', true);
    say(`update: OK now running ${next.slice(0, 7)} (game restarted, saves kept)`);
  }

  fs.writeFileSync(path.join(L.state, 'last-good'), next + '\n');
  fs.rmSync(path.join(L.state, 'bad-commit'), { force: true });
  fs.rmSync(path.join(L.state, 'held-commit'), { force: true });
  return 0;
}

process.exitCode = await main();

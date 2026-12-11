// @ts-check
// Does going from one commit to another need the game server restarted?
//   node tools/deploy-plan.js <from> <to>     prints "restart" or "reload"
//
// "reload": only files the browser loads (client/, web/), docs, tests or ops
// scripts changed. The updater rebuilds dist/ and the running server starts
// serving it straight away; nobody is disconnected, and open pages show
// "A new version of the game is ready. Reload".
// "restart": the server or the simulation changed (server/, shared/, the
// package, or the service that runs the game). The server saves, players are
// told, and they reconnect by themselves a second or two later.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

/** Paths whose change means the running server is out of date. */
const RESTART = [
  /^server\//,
  /^shared\//,
  /^package(-lock)?\.json$/,
  /^\.nvmrc$|^\.node-version$/,
  /^LINUXSERV\/systemd\/wicked\.service$/,
  /^WINDOWSSERV\/ops\/supervise\.mjs$/,
];

/**
 * @param {string[]} files changed paths, relative to the repo root, with /
 * @returns {{restart:boolean, because:string[]}}
 */
export function planDeploy(files) {
  const because = files.filter((f) => RESTART.some((re) => re.test(f)));
  return { restart: because.length > 0, because };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const [from, to] = process.argv.slice(2);
  const ok = /^[0-9a-f]{7,64}$/i;
  // anything unclear restarts: that is always safe, just less smooth
  if (!ok.test(from || '') || !ok.test(to || '')) { console.log('restart'); process.exit(0); }
  const r = spawnSync('git', ['-c', 'safe.directory=*', 'diff', '--name-only', '--no-renames', from, to], { encoding: 'utf8' });
  if (r.status !== 0) { console.log('restart'); process.exit(0); }
  const plan = planDeploy(r.stdout.split('\n').map((s) => s.trim()).filter(Boolean));
  if (plan.restart) console.error('deploy-plan: restart for ' + plan.because.slice(0, 5).join(', ') + (plan.because.length > 5 ? ' …' : ''));
  console.log(plan.restart ? 'restart' : 'reload');
}

// Keeps the game server running. Started at boot by the "SomethingWicked"
// scheduled task. If the server exits (crash, or an update asking for a
// restart through the stop file) it is started again a moment later.
// To stop for good, create state/halt (the uninstall and pause scripts do).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { layout, loadEnvFile, sleep } from './common.mjs';

const L = layout();
for (const d of [L.state, L.data, L.backups, L.logs]) fs.mkdirSync(d, { recursive: true });
/** wicked.env, read again before each start so "wicked restart" picks up edits */
const settings = () => {
  const conf = loadEnvFile(L.conf);
  delete conf.DUCKDNS_TOKEN; // the game has no use for the DuckDNS password
  delete conf.PLAYLINK_TOKEN; // nor for the GitHub token the tunnel uses
  return conf;
};
const stopFile = path.join(L.state, 'stop.request');
const haltFile = path.join(L.state, 'halt');
const logFile = path.join(L.logs, 'server.log');

if (!fs.existsSync(path.join(L.app, 'server', 'index.js'))) { console.error('supervise: no game found in ' + L.app); process.exit(2); }

let child = null;
let stopping = false;
const quit = async () => {
  stopping = true;
  fs.writeFileSync(stopFile, 'stop');
  await sleep(3000);
  if (child && child.exitCode === null) child.kill();
  process.exit(0);
};
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, quit);

while (!stopping) {
  if (fs.existsSync(haltFile)) break;
  fs.rmSync(stopFile, { force: true });
  try { if (fs.statSync(logFile).size > 20 * 1024 * 1024) fs.renameSync(logFile, logFile + '.1'); } catch { /* no log yet */ }
  const out = fs.openSync(logFile, 'a');
  const started = Date.now();
  const conf = settings();
  child = spawn(process.execPath, ['server/index.js', '--dist'], {
    cwd: L.app,
    env: { ...process.env, ...conf, NODE_ENV: 'production', NODE_NO_WARNINGS: '1', STATIC: 'dist', STOP_FILE: stopFile, DATA_DIR: conf.DATA_DIR || L.data },
    stdio: ['ignore', out, out],
    windowsHide: true,
  });
  await new Promise((res) => child.on('exit', res).on('error', res));
  fs.closeSync(out);
  if (stopping || fs.existsSync(haltFile)) break;
  // a server that dies right after starting should not spin the CPU
  await sleep(Date.now() - started < 10000 ? 30000 : 3000);
}

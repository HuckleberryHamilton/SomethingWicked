// Try the game on this PC: build it, start a shard, print the addresses.
//   node local.mjs [--fresh] [--no-open] [--port 8080] [--bots 20]
// Test-Local.cmd runs this. Ctrl+C (or closing the window) saves and stops.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { health, isWin, nodeIsNewEnough, sleep } from './common.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };

if (!nodeIsNewEnough()) {
  console.error(`This needs Node 22.13 or newer (you have ${process.versions.node}).\nInstall the current LTS:  winget install OpenJS.NodeJS.LTS   (then open a new window)`);
  process.exit(1);
}

const dataDir = path.join(root, 'data-test');
const stopFile = path.join(dataDir, 'stop.request');
if (flag('--fresh')) { fs.rmSync(dataDir, { recursive: true, force: true }); console.log('Wiped the test saves.'); }
fs.mkdirSync(dataDir, { recursive: true });
fs.rmSync(stopFile, { force: true });

console.log('Building the game...');
const b = spawnSync(process.execPath, ['tools/build.js'], { cwd: root, stdio: 'inherit' });
if (b.status !== 0) { console.error('The build failed. Is this the whole SomethingWicked folder?'); process.exit(1); }

const free = (p) => new Promise((res) => { const s = net.createServer(); s.once('error', () => res(false)); s.listen(p, '0.0.0.0', () => s.close(() => res(true))); });
let port = Number(opt('--port', 8080));
for (let i = 0; i < 20 && !(await free(port)); i++) port++;

const child = spawn(process.execPath, ['server/index.js', '--dist'], {
  cwd: root,
  env: { ...process.env, HOST: '0.0.0.0', PORT: String(port), DATA_DIR: dataDir, BOTS: opt('--bots', '20'), MAX_PLAYERS: '50', NODE_NO_WARNINGS: '1', STATIC: 'dist', STOP_FILE: stopFile },
  stdio: ['ignore', 'inherit', 'inherit'],
});
child.on('exit', (code) => { console.log(`\nThe server stopped (${code ?? 'signal'}). Your test saves are in ${dataDir}`); process.exit(0); });

let up = null;
for (let i = 0; i < 40 && !up; i++) { await sleep(500); up = await health(port); }
if (!up) { console.error('The server did not start. Look at the messages above.'); child.kill(); process.exit(1); }

const lan = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')).map((i) => i.address);
console.log('\n=========================================================');
console.log(' SomethingWicked is running.  Build ' + up.build);
console.log('   On this PC:        http://localhost:' + port);
for (const ip of lan) console.log('   On a phone (same Wi-Fi):  http://' + ip + ':' + port);
console.log('\n If Windows asks about the firewall, tick "Private networks" and');
console.log(' Allow, or phones will not be able to connect.');
console.log(' To stop: press Ctrl+C in this window (it saves first).');
console.log('=========================================================\n');
if (!flag('--no-open') && isWin) spawn('cmd', ['/c', 'start', '', `http://localhost:${port}`], { stdio: 'ignore', detached: true }).unref();

// closing the window or Ctrl+C: ask for a clean save-and-exit, then leave
const bye = async () => { try { fs.writeFileSync(stopFile, 'stop'); } catch { /* ignore */ } await sleep(3000); child.kill(); process.exit(0); };
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(s, bye);

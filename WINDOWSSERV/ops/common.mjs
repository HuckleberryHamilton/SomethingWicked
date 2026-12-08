// Shared helpers for the Windows kit. Plain Node, no dependencies, and nothing
// here is Windows-only, so the same code can be tested anywhere.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const isWin = process.platform === 'win32';

/** Where everything lives. WICKED_HOME overrides (used by tests). */
export function layout(env = process.env) {
  const home = path.resolve(env.WICKED_HOME || (isWin ? 'C:\\SomethingWicked' : path.join(os.homedir(), 'SomethingWicked-server')));
  return {
    home,
    app: path.resolve(env.APP_DIR || path.join(home, 'app')),
    state: path.join(home, 'state'),
    data: path.join(home, 'data'),
    backups: path.join(home, 'backups'),
    logs: path.join(home, 'logs'),
    conf: env.WICKED_CONF || path.join(home, 'wicked.env'),
  };
}

/** Read KEY=value lines (comments with #, no quotes needed). */
export function loadEnvFile(file) {
  const out = {};
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return out; }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 1) continue;
    out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

export function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/** Run a program to completion. Never throws. */
export function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, ...opts });
  return { ok: r.status === 0, code: r.status, stdout: r.stdout || '', out: (r.stdout || '') + (r.stderr || '') };
}

export function git(app, args) { return run('git', ['-c', 'safe.directory=*', ...args], { cwd: app }); }

/** GET /healthz on the local game server; null if it does not answer. */
export async function health(port, timeoutMs = 2000) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(timeoutMs) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

export function readText(file, fallback = '') { try { return fs.readFileSync(file, 'utf8').trim(); } catch { return fallback; } }

/** Append a timestamped line to state/update.log (kept to the last 300 lines). */
export function logLine(stateDir, msg) {
  const line = `${new Date().toISOString().replace('T', ' ').slice(0, 19)} ${msg}`;
  console.log(line);
  try {
    const f = path.join(stateDir, 'update.log');
    const old = readText(f).split('\n').filter(Boolean);
    fs.writeFileSync(f, [...old, line].slice(-300).join('\n') + '\n');
  } catch { /* logging must never break an update */ }
}

export function nodeIsNewEnough() {
  const [a, b] = process.versions.node.split('.').map(Number);
  return a > 22 || (a === 22 && b >= 13);
}

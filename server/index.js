// @ts-check
// SomethingWicked shard server: static client + WebSocket game endpoint.
// Zero runtime dependencies. Configure with environment variables:
//   PORT=8080 HOST=0.0.0.0 DATA_DIR=./data BOTS=20 MAX_PLAYERS=100
//   SEASON_CLOCK=calendar   (default: each Season is one part of the valley's week-long year;
//                            fixed = SEASON_MINUTES of game time instead)
//   RAID_TIMES=12:30,20:00   (calendar seasons: Raid Night's local start times; RAID_MINUTES long, 20 by default)
//   SEASON_MINUTES=720 RAID_EVERY_MINUTES=45 RAID_MINUTES=10 SEED=20261204   (fixed seasons)
//   ALLOWED_ORIGINS=https://play.example.com   (comma list; empty = any; https://*.trycloudflare.com matches any name under it)
//   TRUST_PROXY=1   (believe X-Forwarded-For; only behind your own proxy)
//   STATIC=dist   (serve the built bundle instead of the source tree)
//   STOP_FILE=path   (creating this file makes the server save and exit; used on Windows)
//   REVENANTS=0   (slain heirs rise as named revenants since rev16; 0 turns that off)
//   OMENS=0   (each day's omen, a small twist shared by the valley, since rev16; 0 turns it off)
//   CALENDAR_DAY_MINUTES=5   (testing only: make the valley's week-long year run on short days)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachWs } from './ws.js';
import { openStore, checkSaveFormat } from './store.js';
import { Shard } from './shard.js';
import { VERSION, SAVE_FORMAT } from '../shared/constants.js';
import { parseRaidTimes } from '../shared/sim/raids.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const num = (v, d) => (v != null && v !== '' && Number.isFinite(+v) ? +v : d);

const cfg = {
  port: num(env.PORT, 8080),
  host: env.HOST || '0.0.0.0',
  data: path.resolve(ROOT, env.DATA_DIR || 'data'),
  bots: num(env.BOTS, 20),
  maxPlayers: num(env.MAX_PLAYERS, 100),
  seed: num(env.SEED, 20261204),
  season: {
    calendar: env.SEASON_CLOCK !== 'fixed',
    length: num(env.SEASON_MINUTES, 720) * 60,
    firstRaid: num(env.FIRST_RAID_MINUTES, 20) * 60,
    raidEvery: num(env.RAID_EVERY_MINUTES, 45) * 60,
    raidLength: num(env.RAID_MINUTES, env.SEASON_CLOCK === 'fixed' ? 10 : 20) * 60,
    // on the calendar, Raid Night falls twice a day at set local times (RAID_TIMES=12:30,20:00)
    raidAt: env.SEASON_CLOCK === 'fixed' ? null : parseRaidTimes(env.RAID_TIMES || '12:30,20:00'),
  },
  origins: env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean) : null,
  trustProxy: env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true',
  revenants: !(env.REVENANTS === '0' || env.REVENANTS === 'false'),
  omens: !(env.OMENS === '0' || env.OMENS === 'false'),
  calendar: num(env.CALENDAR_DAY_MINUTES, 0) > 0 ? { dayMs: num(env.CALENDAR_DAY_MINUTES, 0) * 60000 } : undefined,
  static: env.STATIC === 'dist' || process.argv.includes('--dist') ? 'dist' : 'src',
};

function log(level, msg, fields = {}) {
  process.stdout.write(JSON.stringify({ t: new Date().toISOString(), level, msg, ...fields }) + '\n');
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};

/** Map a URL path to a file. Source layout mirrors the dist layout. */
function resolveFile(urlPath) {
  let p = decodeURIComponent(urlPath.split('?')[0]);
  if (p === '/' || p === '') p = '/index.html';
  if (p.includes('\0')) return null;
  let base;
  if (cfg.static === 'dist') base = path.join(ROOT, 'dist');
  else if (p.startsWith('/client/') || p.startsWith('/shared/')) base = ROOT;
  else base = path.join(ROOT, 'web');
  const full = path.resolve(base, '.' + p);
  if (!full.startsWith(base + path.sep)) return null;
  return full;
}

/** Build id of the bundle being served (dist/build.json, written by the build). Re-read when the file changes. */
let buildCache = { mtime: -1, build: cfg.static === 'dist' ? 'unknown' : 'dev' };
function currentBuild() {
  if (cfg.static !== 'dist') return 'dev';
  const file = path.join(ROOT, 'dist', 'build.json');
  try {
    const m = fs.statSync(file).mtimeMs;
    if (m !== buildCache.mtime) buildCache = { mtime: m, build: String(JSON.parse(fs.readFileSync(file, 'utf8')).build || 'unknown') };
  } catch { /* mid-rebuild or never built */ }
  return buildCache.build;
}

let store;
try { store = await openStore(cfg.data); }
catch (e) {
  // never start on an empty valley beside saves we cannot open
  log('error', 'store_open_failed', { why: 'Refusing to start: ' + String(/** @type {any} */ (e)?.message || e), data: cfg.data });
  process.exit(3);
}
// Never run on saves this version cannot read. Exiting here (before anything
// is written) makes an automatic deploy fail its health check and roll back.
const saveProblem = checkSaveFormat(store, SAVE_FORMAT);
if (saveProblem) {
  log('error', 'save_format', { msg: 'Refusing to start: ' + saveProblem, data: cfg.data });
  store.close();
  process.exit(3);
}
const shard = new Shard({ store, seed: cfg.seed, bots: cfg.bots, season: cfg.season, log, maxPlayers: cfg.maxPlayers, revenants: cfg.revenants, omens: cfg.omens, calendar: cfg.calendar });

const server = http.createServer((req, res) => {
  const url = req.url || '/';
  const base = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' };
  if (url.startsWith('/api/info')) {
    // readable from any page: the landing page on GitHub Pages asks it whether the valley is awake
    res.writeHead(200, { ...base, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ mode: 'server', ws: '/ws', version: VERSION, build: currentBuild(), players: shard.humans.length, season: shard.sim.season.n }));
    return;
  }
  if (url.startsWith('/healthz')) {
    // unhealthy when the tick loop has stalled, so an orchestrator restarts us
    const stale = Date.now() - shard.stats.lastTickAt;
    const ok = stale < 2000;
    res.writeHead(ok ? 200 : 503, { ...base, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok, staleMs: stale, version: VERSION, build: currentBuild(), pid: process.pid, store: store.kind, tick: shard.sim.tickN, humans: shard.humans.length, entities: shard.sim.ents.size, ...shard.stats }));
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, base); res.end(); return; }
  const file = resolveFile(url);
  if (!file) { res.writeHead(400, base); res.end('Bad path'); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { ...base, 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
    const ext = path.extname(file);
    const immutable = cfg.static === 'dist' && /\/icons\//.test(file);
    res.writeHead(200, {
      ...base,
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  });
});

attachWs(server, '/ws', (conn) => shard.onConn(conn), { origins: cfg.origins, trustProxy: cfg.trustProxy });

server.listen(cfg.port, cfg.host, () => {
  log('info', 'listening', { url: `http://localhost:${cfg.port}`, store: store.kind, bots: cfg.bots, revenants: cfg.revenants, omens: cfg.omens, static: cfg.static, seasonMinutes: cfg.season.length / 60 });
  shard.start();
});

let stopping = false;
function shutdown(sig) {
  if (stopping) return;
  stopping = true;
  log('info', 'shutdown', { sig });
  shard.stop();
  try { shard.closeForRestart('The valley is restarting for an update. Hold on: you will reconnect by yourself.'); } catch (e) { log('error', 'close_failed', { err: String(e) }); }
  try { shard.saveAll(); } catch (e) { log('error', 'final_save_failed', { err: String(e) }); }
  store.close();
  server.close();
  // open sockets would keep server.close() waiting; give the notice a moment to flush, then go
  setTimeout(() => process.exit(0), 400);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
// Windows cannot send SIGTERM: a supervisor (or an update) can ask for a clean stop by creating this file.
if (env.STOP_FILE) {
  const stopFile = path.resolve(env.STOP_FILE);
  setInterval(() => {
    try { if (fs.existsSync(stopFile)) { fs.unlinkSync(stopFile); shutdown('stop-file'); } } catch { /* ignore */ }
  }, 1000).unref();
}
process.on('uncaughtException', (e) => { log('error', 'uncaught', { err: String(e?.stack || e) }); });

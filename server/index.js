// @ts-check
// SomethingWicked shard server: static client + WebSocket game endpoint.
// Zero runtime dependencies. Configure with environment variables:
//   PORT=8080 HOST=0.0.0.0 DATA_DIR=./data BOTS=20 MAX_PLAYERS=100
//   SEASON_MINUTES=720 RAID_EVERY_MINUTES=45 RAID_MINUTES=10 SEED=20261204
//   ALLOWED_ORIGINS=https://play.example.com   (comma list; empty = any)
//   TRUST_PROXY=1   (believe X-Forwarded-For; only behind your own proxy)
//   STATIC=dist   (serve the built bundle instead of the source tree)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachWs } from './ws.js';
import { openStore } from './store.js';
import { Shard } from './shard.js';
import { VERSION } from '../shared/constants.js';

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
    length: num(env.SEASON_MINUTES, 720) * 60,
    firstRaid: num(env.FIRST_RAID_MINUTES, 20) * 60,
    raidEvery: num(env.RAID_EVERY_MINUTES, 45) * 60,
    raidLength: num(env.RAID_MINUTES, 10) * 60,
  },
  origins: env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean) : null,
  trustProxy: env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true',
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

const store = await openStore(cfg.data);
const shard = new Shard({ store, seed: cfg.seed, bots: cfg.bots, season: cfg.season, log, maxPlayers: cfg.maxPlayers });

const server = http.createServer((req, res) => {
  const url = req.url || '/';
  const base = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' };
  if (url.startsWith('/api/info')) {
    res.writeHead(200, { ...base, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ mode: 'server', ws: '/ws', version: VERSION, players: shard.humans.length, season: shard.sim.season.n }));
    return;
  }
  if (url.startsWith('/healthz')) {
    // unhealthy when the tick loop has stalled, so an orchestrator restarts us
    const stale = Date.now() - shard.stats.lastTickAt;
    const ok = stale < 2000;
    res.writeHead(ok ? 200 : 503, { ...base, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok, staleMs: stale, store: store.kind, tick: shard.sim.tickN, humans: shard.humans.length, entities: shard.sim.ents.size, ...shard.stats }));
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
  log('info', 'listening', { url: `http://localhost:${cfg.port}`, store: store.kind, bots: cfg.bots, static: cfg.static, seasonMinutes: cfg.season.length / 60 });
  shard.start();
});

let stopping = false;
function shutdown(sig) {
  if (stopping) return;
  stopping = true;
  log('info', 'shutdown', { sig });
  shard.stop();
  try { shard.saveAll(); } catch (e) { log('error', 'final_save_failed', { err: String(e) }); }
  store.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', (e) => { log('error', 'uncaught', { err: String(e?.stack || e) }); });

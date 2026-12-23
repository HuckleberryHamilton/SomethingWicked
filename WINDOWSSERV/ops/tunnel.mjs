// Quick tunnel + play link. Started at boot by the "SomethingWicked-Tunnel"
// scheduled task (setup.ps1 -QuickTunnel) and keeps running.
//
//   1. Starts a Cloudflare quick tunnel to the game on this PC
//      (cloudflared tunnel --url http://127.0.0.1:PORT). Each start gets a new
//      random https://something.trycloudflare.com address.
//   2. Reads that address from cloudflared's output and checks it answers.
//   3. Publishes it as server.json on the "play-link" branch of the game's
//      GitHub repo (never main, so nothing redeploys). The landing page on
//      GitHub Pages reads that file and points its Play button there.
//   4. Watches the address. If it stops answering while the game itself is
//      fine, it asks cloudflared whether the tunnel is still connected. A dead
//      tunnel is replaced within a few minutes. A connected one is kept: this PC
//      not seeing its own address (a DNS or router hiccup) says nothing about
//      players, and a new address signs everyone out. If new addresses keep
//      failing the same way, each one is given twice as long as the last.
//
// Settings (wicked.env): PORT, PLAYLINK_TOKEN (a GitHub fine-grained token for
// this one repo, Contents read and write), PLAYLINK_REPO (owner/name, default
// taken from WICKED_REPO), PLAYLINK_BRANCH (default play-link).
// Without a token the tunnel still runs; the address is only written to
// state/tunnel.json and shown by "wicked status" and "wicked link".
//
// By hand:  node tunnel.mjs              run (Ctrl+C to stop)
//           node tunnel.mjs --configure  set wicked.env up for a quick tunnel, then exit
import fs from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { layout, loadEnvFile, health, sleep, readText, run, isWin } from './common.mjs';

export const TOKEN_PLACEHOLDER = 'your-github-token-here';
const UA = 'somethingwicked-tunnel';

/**
 * The quick tunnel address in a line of cloudflared output, or null.
 * Quick tunnel names are hyphenated words; this skips api.trycloudflare.com,
 * which cloudflared names in its own messages.
 * @param {string} text
 */
export function findTunnelUrl(text) {
  const m = /https:\/\/([a-z0-9]+(?:-[a-z0-9]+)+)\.trycloudflare\.com\b/i.exec(String(text));
  return m ? `https://${m[1].toLowerCase()}.trycloudflare.com` : null;
}

/**
 * owner/name from a GitHub address (https or git@), or a bare owner/name.
 * @param {string} s
 */
export function parseRepo(s) {
  const t = String(s || '').trim().replace(/\.git$/, '').replace(/\/+$/, '');
  const m = /(?:github\.com[/:])?([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)$/.exec(t);
  if (!m || m[2] === '.' || m[2] === '..') return null;
  return `${m[1]}/${m[2]}`;
}

/** Settings for the tunnel and the play link, from wicked.env (+ environment). */
export function tunnelConfig(conf) {
  const token = String(conf.PLAYLINK_TOKEN || '').trim();
  return {
    port: Number(conf.PORT || 8080),
    cloudflared: conf.CLOUDFLARED || 'cloudflared',
    token: token && token !== TOKEN_PLACEHOLDER ? token : '',
    repo: parseRepo(conf.PLAYLINK_REPO || conf.WICKED_REPO || ''),
    branch: String(conf.PLAYLINK_BRANCH || 'play-link').trim() || 'play-link',
  };
}

/**
 * What the landing page reads. Nothing private: the address is public anyway.
 * @param {string} url
 * @param {string|null} build
 * @param {Date} [now]
 */
export function playLinkDoc(url, build, now = new Date()) {
  return { v: 1, url, since: now.toISOString(), build: build || null };
}

const README = `# play-link

Written by the game server PC (WINDOWSSERV/ops/tunnel.mjs), not by hand.
\`server.json\` holds the address the server can be reached at right now. The
landing page on GitHub Pages reads it to point its Play button there.
This branch is never merged; pushes here do not redeploy anything.
`;

/**
 * Write server.json to the play-link branch with GitHub's git data API, as one
 * commit. Skips the write when the branch already holds the same address.
 * Errors never include the token.
 * @param {{token: string, repo: string, branch: string, doc: {url: string}, fetch?: (url: string, init?: any) => Promise<any>}} o
 * @returns {Promise<{changed: boolean}>}
 */
export async function publishPlayLink(o) {
  const f = o.fetch || fetch;
  const api = `https://api.github.com/repos/${o.repo}`;
  const headers = { Authorization: `Bearer ${o.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': UA };
  const call = async (method, p, body) => {
    const r = await f(api + p, { method, headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
    let j = null;
    try { j = await r.json(); } catch { /* no body */ }
    return { status: r.status, j };
  };
  const fail = (what, r) => new Error(`GitHub ${what} answered ${r.status}${r.j?.message ? ': ' + String(r.j.message).slice(0, 120) : ''}`);

  const ref = await call('GET', `/git/ref/heads/${o.branch}`);
  if (ref.status !== 200 && ref.status !== 404) throw fail('branch lookup', ref);
  const parent = ref.status === 200 ? ref.j?.object?.sha : null;
  if (parent) {
    const cur = await call('GET', `/contents/server.json?ref=${encodeURIComponent(o.branch)}`);
    if (cur.status === 200 && typeof cur.j?.content === 'string') {
      try {
        const old = JSON.parse(Buffer.from(cur.j.content, 'base64').toString('utf8'));
        if (old?.url === o.doc.url) return { changed: false };
      } catch { /* unreadable: write a good one */ }
    }
  }
  const tree = await call('POST', '/git/trees', { tree: [
    { path: 'server.json', mode: '100644', type: 'blob', content: JSON.stringify(o.doc, null, 2) + '\n' },
    { path: 'README.md', mode: '100644', type: 'blob', content: README },
  ] });
  if (tree.status !== 201) throw fail('tree', tree);
  const commit = await call('POST', '/git/commits', { message: `Play link: ${o.doc.url}`, tree: tree.j.sha, parents: parent ? [parent] : [] });
  if (commit.status !== 201) throw fail('commit', commit);
  const upd = parent
    ? await call('PATCH', `/git/refs/heads/${o.branch}`, { sha: commit.j.sha, force: true })
    : await call('POST', '/git/refs', { ref: `refs/heads/${o.branch}`, sha: commit.j.sha });
  if (upd.status !== 200 && upd.status !== 201) throw fail('branch update', upd);
  return { changed: true };
}

/**
 * Set wicked.env up for a quick tunnel: the game listens on this PC only,
 * trusts the tunnel for each player's address, and accepts pages from any
 * trycloudflare address (plus this PC). Adds the play-link lines if missing.
 * Keeps every other line, and a token that is already there.
 * @param {string} text
 * @param {{port?: number}} [o]
 * @returns {{text: string, changed: string[]}}
 */
export function configureTunnelEnv(text, o = {}) {
  const nl = /\r\n/.test(text) || !text ? '\r\n' : '\n';
  const lines = text ? text.split(/\r?\n/) : [];
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  const get = (k) => { const i = lines.findIndex((l) => new RegExp(`^\\s*${k}\\s*=`).test(l)); return { i, v: i < 0 ? null : lines[i].slice(lines[i].indexOf('=') + 1).trim() }; };
  const port = o.port || Number(get('PORT').v) || 8080;
  const want = {
    HOST: '127.0.0.1',
    TRUST_PROXY: '1',
    ALLOWED_ORIGINS: `https://*.trycloudflare.com,http://localhost:${port},http://127.0.0.1:${port}`,
  };
  const changed = [];
  for (const [k, v] of Object.entries(want)) {
    const g = get(k);
    if (g.v === v) continue;
    if (g.i < 0) lines.push(`${k}=${v}`); else lines[g.i] = `${k}=${v}`;
    changed.push(k);
  }
  if (get('PLAYLINK_TOKEN').i < 0) {
    lines.push('', '# --- play link (setup.ps1 -QuickTunnel) ---',
      '# A GitHub fine-grained token for this one repo with "Contents: read and write".',
      '# It is a password: keep it in this file only. The tunnel publishes its address',
      '# to the play-link branch with it, and the landing page reads it from there.',
      `PLAYLINK_TOKEN=${TOKEN_PLACEHOLDER}`,
      '# owner/name of the repo (empty = the one in WICKED_REPO), and the branch to write.',
      'PLAYLINK_REPO=',
      'PLAYLINK_BRANCH=play-link');
    changed.push('PLAYLINK_TOKEN');
  }
  return { text: lines.join(nl) + nl, changed };
}

/**
 * Did the machine sleep? True when a timer that should fire every `every` ms
 * fired much later than that.
 */
export function sleptBetween(lastMs, nowMs, every) { return nowMs - lastMs > Math.max(every * 3, 120000); }

/** A short reason for a failed request: a DNS or socket code, or the message. */
export function whyFailed(e) {
  const c = e?.cause?.code || e?.code;
  if (typeof c === 'string') return c;
  if (e?.name === 'TimeoutError') return 'timed out';
  return String(e?.cause?.message || e?.message || e).slice(0, 80);
}

/**
 * Ask Cloudflare's own DNS for a name, past this PC's DNS (which can remember
 * "no such name" for a while when it is asked too early). IPv4 address or null.
 * @param {string} host
 * @param {(url: string, init?: any) => Promise<any>} [f]
 */
export async function lookupPublic(host, f = fetch) {
  try {
    const r = await f(`https://1.1.1.1/dns-query?name=${encodeURIComponent(host)}&type=A`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(6000) });
    if (!r.ok) return null;
    const j = await r.json();
    const a = (j?.Answer || []).find((x) => x?.type === 1 && net.isIPv4(String(x.data)));
    return a ? String(a.data) : null;
  } catch { return null; }
}

/**
 * GET url/api/info at a given IP address.
 * @param {string} url
 * @param {string} ip
 * @param {number} timeoutMs
 * @returns {Promise<{ok: boolean, why: string}>}
 */
function askAt(url, ip, timeoutMs) {
  return new Promise((done) => {
    const lookup = (_h, o, cb) => (o?.all ? cb(null, [{ address: ip, family: 4 }]) : cb(null, ip, 4));
    const req = https.get(`${url}/api/info`, { lookup: /** @type {any} */ (lookup), agent: false, timeout: timeoutMs, headers: { 'User-Agent': UA } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { if (body.length < 20000) body += d; });
      res.on('error', (e) => done({ ok: false, why: whyFailed(e) }));
      res.on('end', () => {
        try { if (res.statusCode === 200 && JSON.parse(body)?.mode === 'server') return done({ ok: true, why: '' }); } catch { /* not the game */ }
        done({ ok: false, why: `http ${res.statusCode}` });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timed out')));
    req.on('error', (e) => done({ ok: false, why: whyFailed(e) }));
  });
}

/**
 * Does the game answer at this address? Tries it the normal way, then once more
 * with Cloudflare's DNS. `why` says what went wrong, for the log.
 * @param {string} url
 * @param {number} [timeoutMs]
 * @param {{fetch?: (url: string, init?: any) => Promise<any>, lookup?: (host: string) => Promise<string|null>, askAt?: (url: string, ip: string, timeoutMs: number) => Promise<{ok: boolean, why: string}>}} [o]
 * @returns {Promise<{ok: boolean, why: string, ownDns?: boolean}>}
 */
export async function probe(url, timeoutMs = 10000, o = {}) {
  const f = o.fetch || fetch;
  let why = '';
  try {
    const r = await f(`${url}/api/info`, { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs), headers: { 'User-Agent': UA } });
    if (r.ok) {
      const j = await r.json();
      if (j?.mode === 'server') return { ok: true, why: '' };
      why = 'something else answered';
    } else why = `http ${r.status}`;
  } catch (e) { why = whyFailed(e); }
  const ip = await (o.lookup || lookupPublic)(new URL(url).hostname);
  if (!ip) return { ok: false, why };
  const again = await (o.askAt || askAt)(url, ip, timeoutMs);
  return again.ok ? { ok: true, why, ownDns: true } : { ok: false, why: `${why}; past this PC's DNS: ${again.why}` };
}

/**
 * cloudflared's own word on its connections to Cloudflare, from its metrics
 * address: 'up', 'down', or 'unknown' when it cannot be asked.
 * @param {number} metricsPort
 * @param {(url: string, init?: any) => Promise<any>} [f]
 * @returns {Promise<'up'|'down'|'unknown'>}
 */
export async function tunnelLink(metricsPort, f = fetch) {
  if (!metricsPort) return 'unknown';
  try {
    const r = await f(`http://127.0.0.1:${metricsPort}/ready`, { signal: AbortSignal.timeout(3000) });
    if (r.status !== 200 && r.status !== 503) return 'unknown';
    const j = await r.json().catch(() => null);
    if (typeof j?.readyConnections === 'number') return j.readyConnections > 0 ? 'up' : 'down';
    return r.status === 200 ? 'up' : 'down';
  } catch { return 'unknown'; }
}

/**
 * How many failed checks in a row (one a minute) before an address is given up.
 * Connected tunnels get 15, others 3. Doubles for each address in a row that
 * never answered at all, up to 8 times as long.
 * @param {'up'|'down'|'unknown'} link
 * @param {number} deadStreak
 */
export function patience(link, deadStreak) {
  return (link === 'up' ? 15 : 3) * Math.min(8, 2 ** Math.max(0, deadStreak));
}

/** A free port on this PC for cloudflared's metrics; 0 if there is none. */
function freePort() {
  return new Promise((done) => {
    const s = net.createServer();
    s.once('error', () => done(0));
    s.listen(0, '127.0.0.1', () => { const a = s.address(); const port = a && typeof a === 'object' ? a.port : 0; s.close(() => done(port)); });
  });
}

/**
 * Stop a process left over from an earlier run (setup run again, a task
 * stopped without its children), but only if that id still belongs to a
 * program with the expected name, since Windows reuses process ids.
 */
function stopLeftover(pid, image) {
  if (!pid || pid === process.pid) return;
  try { process.kill(pid, 0); } catch { return; } // not running
  if (isWin) {
    const r = run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']);
    if (!r.out.toLowerCase().includes(`"${image}`)) return;
    run('taskkill', ['/PID', String(pid), '/T', '/F']);
  } else {
    try { process.kill(pid); } catch { /* gone */ }
  }
}

// ---------------------------------------------------------------------------

async function main() {
  const L = layout();
  for (const d of [L.state, L.logs]) fs.mkdirSync(d, { recursive: true });
  const logFile = path.join(L.logs, 'tunnel.log');
  const stateFile = path.join(L.state, 'tunnel.json');
  const say = (m) => {
    const line = `${new Date().toISOString().replace('T', ' ').slice(0, 19)} ${m}`;
    console.log(line);
    try {
      if (fs.existsSync(logFile) && fs.statSync(logFile).size > 2 * 1024 * 1024) fs.renameSync(logFile, logFile + '.1');
      fs.appendFileSync(logFile, line + '\n');
    } catch { /* logging must never stop the tunnel */ }
  };

  if (process.argv.includes('--configure')) {
    const text = fs.existsSync(L.conf) ? fs.readFileSync(L.conf, 'utf8') : '';
    const r = configureTunnelEnv(text);
    if (r.changed.length) fs.writeFileSync(L.conf, r.text);
    console.log(r.changed.length ? `wicked.env: set ${r.changed.join(', ')}` : 'wicked.env: already set up for a quick tunnel');
    return 0;
  }

  const conf = { ...process.env, ...loadEnvFile(L.conf) };
  const cfg = tunnelConfig(conf);
  const writeState = (s) => { try { fs.writeFileSync(stateFile, JSON.stringify(s, null, 2) + '\n'); } catch { /* ignore */ } };
  let state = { url: null, since: null, published: null, publishedUrl: null, note: '' };
  try { state = { ...state, ...JSON.parse(readText(stateFile, '{}')) }; } catch { /* fresh */ }

  // one tunnel at a time: stop what an earlier run left behind
  const pidFile = path.join(L.state, 'tunnel.pids');
  let pids = {};
  try { pids = JSON.parse(readText(pidFile, '{}')); } catch { /* none */ }
  stopLeftover(pids.runner, 'node');
  stopLeftover(pids.cloudflared, 'cloudflared');
  const savePids = (cf) => { try { fs.writeFileSync(pidFile, JSON.stringify({ runner: process.pid, cloudflared: cf || null }) + '\n'); } catch { /* ignore */ } };
  savePids(null);

  /** @type {import('node:child_process').ChildProcess|null} */
  let child = null;
  let stopping = false;
  const quit = () => { stopping = true; try { child?.kill(); } catch { /* gone */ } setTimeout(() => process.exit(0), 500); };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, quit);

  const publish = async (url) => {
    if (!cfg.token) { state.note = 'no PLAYLINK_TOKEN in wicked.env: the landing page is not updated'; writeState(state); say('play link: not published (no PLAYLINK_TOKEN in wicked.env)'); return true; }
    if (!cfg.repo) { state.note = 'no repo: set PLAYLINK_REPO=owner/name in wicked.env'; writeState(state); say('play link: not published (set PLAYLINK_REPO=owner/name)'); return true; }
    const h = await health(cfg.port);
    try {
      const r = await publishPlayLink({ token: cfg.token, repo: cfg.repo, branch: cfg.branch, doc: playLinkDoc(url, h?.build ?? null) });
      state.published = new Date().toISOString();
      state.publishedUrl = url;
      state.note = '';
      writeState(state);
      say(r.changed ? `play link: published ${url} to ${cfg.repo}@${cfg.branch}` : `play link: ${cfg.repo}@${cfg.branch} already says ${url}`);
      return true;
    } catch (e) {
      state.note = 'publish failed: ' + (e?.message || e);
      writeState(state);
      say('play link: ' + state.note + ' (will try again)');
      return false;
    }
  };

  say(`tunnel: starting (game on 127.0.0.1:${cfg.port}, play link ${cfg.token && cfg.repo ? `${cfg.repo}@${cfg.branch}` : 'off'})`);
  let backoff = 5000;
  let deadStreak = 0; // addresses in a row that never once answered
  while (!stopping) {
    const started = Date.now();
    let url = null;
    let exited = false;
    const metrics = await freePort();
    try {
      child = spawn(cfg.cloudflared, ['tunnel', '--no-autoupdate', ...(metrics ? ['--metrics', `127.0.0.1:${metrics}`] : []), '--url', `http://127.0.0.1:${cfg.port}`], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      say('tunnel: could not start cloudflared: ' + (e?.message || e));
      child = null;
    }
    if (child) {
      savePids(child.pid);
      const onOut = (d) => { if (!url) url = findTunnelUrl(String(d)); };
      child.stdout?.on('data', onOut);
      child.stderr?.on('data', onOut);
      child.on('error', (e) => { say('tunnel: cloudflared failed: ' + (e?.message || e) + '  (is it installed? set CLOUDFLARED=path in wicked.env)'); exited = true; });
      child.on('exit', (c) => { exited = true; if (!stopping) say(`tunnel: cloudflared stopped (exit ${c})`); });
      for (let i = 0; i < 60 && !url && !exited; i++) await sleep(1000);
    }
    if (url && !exited) {
      backoff = 5000;
      state.url = url;
      state.since = new Date().toISOString();
      writeState(state);
      say(`tunnel: ${url}`);
      // give the new name a moment to answer before telling players about it
      let p = { ok: false, why: '' };
      for (let i = 0; i < 20 && !exited; i++) { p = await probe(url, 5000); if (p.ok) break; await sleep(3000); }
      let answered = p.ok;
      let link = p.ok ? 'up' : await tunnelLink(metrics);
      let lastSaid = '';
      const note = (m) => { if (m !== lastSaid) { lastSaid = m; say('tunnel: ' + m); } };
      if (!p.ok && !exited) note(`no answer at the new address yet (${p.why}); cloudflared says the tunnel is ${link}`);
      // an address nobody can reach is not worth sending players to
      let published = exited ? true : link === 'down' ? false : await publish(url);
      let fails = 0;
      let fast = 0;
      let last = Date.now();
      while (!exited && !stopping) {
        const every = fast > 0 ? 15000 : 60000;
        await sleep(every);
        const now = Date.now();
        if (sleptBetween(last, now, every)) { say('tunnel: the PC was asleep; checking the address'); fast = 8; fails = 0; }
        last = now;
        if (fast > 0) fast--;
        p = await probe(url);
        link = p.ok ? 'up' : await tunnelLink(metrics);
        if (!published && link !== 'down') published = await publish(url);
        if (p.ok) {
          if (fails) say(`tunnel: ${url} answers again`);
          if (p.ownDns) note(`working, but this PC's own DNS cannot find it (${p.why})`);
          answered = true; fails = 0; deadStreak = 0;
          continue;
        }
        if (!(await health(cfg.port))) { fails = 0; continue; } // the game is down, not the tunnel: the supervisor brings it back
        fails++;
        const limit = patience(link, answered ? 0 : deadStreak);
        note(`no answer (${p.why}); cloudflared says the tunnel is ${link}${link === 'up' ? ', so keeping this address' : ''}`);
        if (fails >= limit) { say(`tunnel: ${url} gave no answer ${fails} times in a row; starting a new tunnel`); break; }
      }
      if (!answered && !stopping) deadStreak++;
    } else if (!exited && child) {
      say('tunnel: cloudflared gave no address within a minute; trying again');
    }
    try { child?.kill(); } catch { /* gone */ }
    for (let i = 0; i < 10 && child && child.exitCode === null; i++) await sleep(500);
    child = null;
    if (stopping) break;
    // a cloudflared that dies straight away (offline, blocked) should not spin
    if (Date.now() - started < 60000) { await sleep(backoff); backoff = Math.min(backoff * 2, 120000); }
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = await main();
}

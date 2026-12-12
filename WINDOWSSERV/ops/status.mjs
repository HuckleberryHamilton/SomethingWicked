// One screen that says whether the game is healthy.   node status.mjs
import fs from 'node:fs';
import path from 'node:path';
import { layout, loadEnvFile, run, git, health, readText, isWin } from './common.mjs';

const L = layout();
const conf = { ...process.env, ...loadEnvFile(L.conf) };
const port = Number(conf.PORT || 8080);
const row = (k, v) => console.log('  ' + k.padEnd(14) + ' ' + v);
const task = (name) => {
  if (!isWin) return 'n/a (not Windows)';
  const r = run('schtasks', ['/query', '/tn', name, '/fo', 'LIST']);
  if (!r.ok) return 'not installed';
  return (/^\s*Status:\s*(.+)$/im.exec(r.out) || [, 'installed'])[1].trim();
};
const dirSize = (d) => { let n = 0; try { for (const e of fs.readdirSync(d, { withFileTypes: true })) n += e.isDirectory() ? dirSize(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size; } catch { /* missing */ } return n; };
const mb = (n) => (n / 1048576).toFixed(1) + ' MB';

console.log(`SomethingWicked status  (${new Date().toLocaleString()})\n`);
row('game server', task('SomethingWicked'));
row('web (Caddy)', task('SomethingWicked-Caddy'));
row('auto-update', task('SomethingWicked-Update'));
const tun = (() => { try { return JSON.parse(readText(path.join(L.state, 'tunnel.json'), 'null')); } catch { return null; } })();
if (tun || isWin) {
  const t = task('SomethingWicked-Tunnel');
  if (t !== 'not installed' || tun) {
    row('tunnel', `${t}${tun?.url ? `, ${tun.url} (since ${tun.since ? new Date(tun.since).toLocaleString() : '?'})` : ''}`);
    row('play link', tun?.note ? tun.note : tun?.publishedUrl ? `landing page points at ${tun.publishedUrl} (published ${new Date(tun.published).toLocaleString()})` : 'not published yet');
  }
}
const h = await health(port, 3000);
row('game', h ? `${h.humans} players online, tick ${h.lastTickMs.toFixed(2)} ms (worst ${h.maxTickMs.toFixed(1)} ms, slow ticks ${h.slowTicks}), saves: ${h.store}, build ${h.build}` : `NOT ANSWERING on 127.0.0.1:${port}   (see ${path.join(L.logs, 'server.log')})`);
if (fs.existsSync(path.join(L.app, '.git'))) row('version', (git(L.app, ['log', '-1', '--format=%h  %s  (%cr)']).stdout.trim() || '?') + ` [${conf.WICKED_BRANCH || '?'}]`);
const last = readText(path.join(L.state, 'update.log')).split('\n').pop();
if (last) row('last update', last);
const bad = readText(path.join(L.state, 'bad-commit'));
if (bad) row('ATTENTION', `commit ${bad.slice(0, 7)} failed to deploy and was rolled back. See ${path.join(L.state, 'test.log')} and build.log`);
const held = readText(path.join(L.state, 'held-commit'));
if (held) row('ATTENTION', `commit ${held.slice(0, 7)} changes the save format, so it was not deployed and the old version keeps running. When you are ready for a new valley: wicked reset`);
if (conf.WICKED_DOMAIN) {
  let code = 'no answer';
  try { code = (await fetch(`https://${conf.WICKED_DOMAIN}/healthz`, { signal: AbortSignal.timeout(6000) })).status; } catch { /* unreachable */ }
  row('public URL', `https://${conf.WICKED_DOMAIN}/healthz -> ${code}   (200 = reachable)`);
}
const bk = fs.existsSync(L.backups) ? fs.readdirSync(L.backups) : [];
row('disk', `saves ${mb(dirSize(path.resolve(conf.DATA_DIR || L.data)))}`);
row('backups', `${bk.length} kept`);
console.log('\nRecent game log:');
console.log(readText(path.join(L.logs, 'server.log')).split('\n').slice(-8).map((l) => '  ' + l.slice(0, 160)).join('\n') || '  (none yet)');

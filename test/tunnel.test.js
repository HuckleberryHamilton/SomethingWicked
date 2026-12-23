// Quick tunnel + play link (WINDOWSSERV/ops/tunnel.mjs), the landing page's
// reading of it (client/net/landing.js), and wildcard socket origins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findTunnelUrl, parseRepo, tunnelConfig, configureTunnelEnv, publishPlayLink, playLinkDoc, sleptBetween, TOKEN_PLACEHOLDER, probe, lookupPublic, tunnelLink, patience, whyFailed } from '../WINDOWSSERV/ops/tunnel.mjs';
import { playLinkRepo, playLinkSources, liveAddress, readPlayLink, askValley } from '../client/net/landing.js';
import { originAllowed } from '../server/ws.js';

test('the quick tunnel address is read from cloudflared output', () => {
  const out = [
    '2026-12-12T07:00:01Z INF Requesting new quick Tunnel on trycloudflare.com...',
    '2026-12-12T07:00:02Z INF +--------------------------------------------------------------------------------------------+',
    '2026-12-12T07:00:02Z INF |  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |',
    '2026-12-12T07:00:02Z INF |  https://Crow-Lantern-Hollow-Ridge.trycloudflare.com                                       |',
  ].join('\n');
  assert.equal(findTunnelUrl(out), 'https://crow-lantern-hollow-ridge.trycloudflare.com');
  assert.equal(findTunnelUrl('ERR failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": EOF'), null, 'not the API address');
  assert.equal(findTunnelUrl('nothing here'), null);
});

test('repo names come from any GitHub address', () => {
  assert.equal(parseRepo('https://github.com/Owner/SomethingWicked'), 'Owner/SomethingWicked');
  assert.equal(parseRepo('https://github.com/Owner/SomethingWicked.git'), 'Owner/SomethingWicked');
  assert.equal(parseRepo('git@github.com:Owner/SomethingWicked.git'), 'Owner/SomethingWicked');
  assert.equal(parseRepo('Owner/SomethingWicked'), 'Owner/SomethingWicked');
  assert.equal(parseRepo(''), null);
  const c = tunnelConfig({ PORT: '9000', WICKED_REPO: 'https://github.com/Owner/SomethingWicked', PLAYLINK_TOKEN: TOKEN_PLACEHOLDER });
  assert.deepEqual([c.port, c.repo, c.branch, c.token], [9000, 'Owner/SomethingWicked', 'play-link', ''], 'the placeholder is not a token');
  assert.equal(tunnelConfig({ PLAYLINK_REPO: 'A/B', WICKED_REPO: 'https://github.com/C/D' }).repo, 'A/B');
});

test('--configure turns a Wi-Fi setup into a tunnel setup and keeps everything else', () => {
  const lan = '# settings\r\nWICKED_REPO=https://github.com/o/r\r\nHOST=0.0.0.0\r\nPORT=8080\r\nTRUST_PROXY=0\r\nDATA_DIR=C:\\SomethingWicked\\data\r\nALLOWED_ORIGINS=\r\n';
  const a = configureTunnelEnv(lan);
  assert.deepEqual(a.changed, ['HOST', 'TRUST_PROXY', 'ALLOWED_ORIGINS', 'PLAYLINK_TOKEN']);
  assert.match(a.text, /\r\nHOST=127\.0\.0\.1\r\n/);
  assert.match(a.text, /\r\nTRUST_PROXY=1\r\n/);
  assert.match(a.text, /\r\nALLOWED_ORIGINS=https:\/\/\*\.trycloudflare\.com,http:\/\/localhost:8080,http:\/\/127\.0\.0\.1:8080\r\n/);
  assert.match(a.text, /DATA_DIR=C:\\SomethingWicked\\data/);
  assert.ok(!/[^\r]\n/.test(a.text), 'Windows line endings kept');
  const b = configureTunnelEnv(a.text);
  assert.deepEqual(b.changed, [], 'running it again changes nothing');
  assert.equal(b.text, a.text);
  const withToken = a.text.replace(TOKEN_PLACEHOLDER, 'github_pat_secret');
  assert.match(configureTunnelEnv(withToken.replace('TRUST_PROXY=1', 'TRUST_PROXY=0')).text, /PLAYLINK_TOKEN=github_pat_secret/, 'a real token is kept');
});

/** A tiny stand-in for GitHub's git data API. */
function fakeGitHub() {
  const gh = { ref: null, files: null, calls: [], seq: 0 };
  gh.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    gh.calls.push(`${method} ${u.pathname}`);
    assert.equal(init.headers.Authorization, 'Bearer tok_123');
    const reply = (status, j) => ({ status, ok: status < 300, json: async () => j });
    const p = u.pathname.replace('/repos/o/r', '');
    if (method === 'GET' && p === '/git/ref/heads/play-link') return gh.ref ? reply(200, { object: { sha: gh.ref } }) : reply(404, { message: 'Not Found' });
    if (method === 'GET' && p === '/contents/server.json') return gh.files ? reply(200, { content: Buffer.from(gh.files['server.json']).toString('base64') }) : reply(404, {});
    if (method === 'POST' && p === '/git/trees') { gh.pendingTree = Object.fromEntries(body.tree.map((t) => [t.path, t.content])); return reply(201, { sha: 't' + ++gh.seq }); }
    if (method === 'POST' && p === '/git/commits') { gh.lastCommit = body; return reply(201, { sha: 'c' + ++gh.seq }); }
    if (method === 'POST' && p === '/git/refs') { gh.ref = body.sha; gh.files = gh.pendingTree; return reply(201, {}); }
    if (method === 'PATCH' && p === '/git/refs/heads/play-link') { gh.ref = body.sha; gh.files = gh.pendingTree; return reply(200, {}); }
    return reply(500, { message: 'unexpected ' + method + ' ' + p });
  };
  return gh;
}

test('the play link is published to its own branch, once per new address', async () => {
  const gh = fakeGitHub();
  const go = (url) => publishPlayLink({ token: 'tok_123', repo: 'o/r', branch: 'play-link', doc: playLinkDoc(url, 'abc123'), fetch: gh.fetch });
  assert.deepEqual(await go('https://one-two-three.trycloudflare.com'), { changed: true });
  assert.deepEqual(gh.lastCommit.parents, [], 'a new branch starts with no history from main');
  assert.equal(JSON.parse(gh.files['server.json']).url, 'https://one-two-three.trycloudflare.com');
  assert.equal(JSON.parse(gh.files['server.json']).build, 'abc123');
  assert.ok(gh.files['README.md'], 'the branch explains itself');

  gh.calls.length = 0;
  assert.deepEqual(await go('https://one-two-three.trycloudflare.com'), { changed: false });
  assert.ok(!gh.calls.some((c) => c.startsWith('POST') || c.startsWith('PATCH')), 'same address: nothing written');

  const before = gh.ref;
  assert.deepEqual(await go('https://four-five-six.trycloudflare.com'), { changed: true });
  assert.deepEqual(gh.lastCommit.parents, [before]);
  assert.equal(JSON.parse(gh.files['server.json']).url, 'https://four-five-six.trycloudflare.com');
  assert.ok(!gh.calls.some((c) => c.includes('/heads/main')), 'main is never touched');
});

test('a refused publish says why without the token', async () => {
  const f = async () => ({ status: 401, ok: false, json: async () => ({ message: 'Bad credentials' }) });
  await assert.rejects(publishPlayLink({ token: 'tok_secret_999', repo: 'o/r', branch: 'play-link', doc: playLinkDoc('https://a-b.trycloudflare.com', null), fetch: f }), (/** @type {any} */ e) => {
    assert.match(e.message, /401: Bad credentials/);
    assert.ok(!e.message.includes('tok_secret_999'));
    return true;
  });
});

test('a long gap between timer ticks means the PC slept', () => {
  assert.equal(sleptBetween(0, 61000, 60000), false);
  assert.equal(sleptBetween(0, 170000, 60000), false);
  assert.equal(sleptBetween(0, 30 * 60000, 60000), true);
  assert.equal(sleptBetween(0, 130000, 15000), true);
});

test('an address is asked again past this PC\'s DNS before it counts as failed', async () => {
  const url = 'https://a-b.trycloudflare.com';
  const good = async () => ({ ok: true, status: 200, json: async () => ({ mode: 'server' }) });
  const noName = async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); };
  const never = async () => { throw new Error('should not be asked'); };
  assert.deepEqual(await probe(url, 50, { fetch: good, lookup: never }), { ok: true, why: '' });
  const viaCf = await probe(url, 50, { fetch: noName, lookup: async (h) => { assert.equal(h, 'a-b.trycloudflare.com'); return '104.16.0.1'; }, askAt: async () => ({ ok: true, why: '' }) });
  assert.deepEqual(viaCf, { ok: true, why: 'ENOTFOUND', ownDns: true });
  assert.deepEqual(await probe(url, 50, { fetch: noName, lookup: async () => null, askAt: never }), { ok: false, why: 'ENOTFOUND' });
  const dead = await probe(url, 50, { fetch: async () => ({ ok: false, status: 530 }), lookup: async () => '104.16.0.1', askAt: async () => ({ ok: false, why: 'http 530' }) });
  assert.equal(dead.ok, false);
  assert.match(dead.why, /http 530/);
  assert.equal(whyFailed(Object.assign(new Error('x'), { name: 'TimeoutError' })), 'timed out');
});

test('public DNS answers are read, and anything odd is no answer', async () => {
  const say = (j, ok = true) => async () => ({ ok, json: async () => j });
  assert.equal(await lookupPublic('a-b.trycloudflare.com', say({ Answer: [{ type: 5, data: 'x.example.' }, { type: 1, data: '104.16.0.1' }] })), '104.16.0.1');
  assert.equal(await lookupPublic('a-b.trycloudflare.com', say({ Status: 3 })), null);
  assert.equal(await lookupPublic('a-b.trycloudflare.com', say({ Answer: [{ type: 1, data: 'nonsense' }] })), null);
  assert.equal(await lookupPublic('a-b.trycloudflare.com', async () => { throw new Error('offline'); }), null);
});

test('cloudflared is asked whether the tunnel is connected', async () => {
  const say = (status, j) => async () => ({ status, json: async () => j });
  assert.equal(await tunnelLink(1, say(200, { status: 200, readyConnections: 1 })), 'up');
  assert.equal(await tunnelLink(1, say(503, { status: 503, readyConnections: 0 })), 'down');
  assert.equal(await tunnelLink(1, say(404, null)), 'unknown');
  assert.equal(await tunnelLink(1, async () => { throw new Error('refused'); }), 'unknown');
  assert.equal(await tunnelLink(0, async () => { throw new Error('not asked'); }), 'unknown');
});

test('a connected tunnel is kept longer, and repeat failures slow down', () => {
  assert.equal(patience('down', 0), 3, 'a dead tunnel is replaced as fast as before');
  assert.equal(patience('unknown', 0), 3);
  assert.equal(patience('up', 0), 15);
  assert.deepEqual([1, 2, 3, 9].map((n) => patience('down', n)), [6, 12, 24, 24]);
  assert.equal(patience('up', 9), 120);
});

test('socket origins can name every quick tunnel at once', () => {
  const list = ['https://*.trycloudflare.com', 'http://localhost:8080'];
  assert.ok(originAllowed('https://crow-lantern.trycloudflare.com', list));
  assert.ok(originAllowed('http://localhost:8080', list));
  assert.ok(!originAllowed('http://crow-lantern.trycloudflare.com', list), 'scheme must match');
  assert.ok(!originAllowed('https://trycloudflare.com', list), 'needs a name under it');
  assert.ok(!originAllowed('https://eviltrycloudflare.com', list));
  assert.ok(!originAllowed('https://x.trycloudflare.com.evil.com', list));
  assert.ok(!originAllowed('https://x.trycloudflare.com:444', list));
  assert.ok(!originAllowed('https://play.example.com', list));
});

test('the landing page finds its repo on GitHub Pages only', () => {
  assert.deepEqual(playLinkRepo({ hostname: 'huckleberry.github.io', pathname: '/SomethingWicked/' }), { owner: 'huckleberry', repo: 'SomethingWicked' });
  assert.deepEqual(playLinkRepo({ hostname: 'huckleberry.github.io', pathname: '/SomethingWicked/index.html' }), { owner: 'huckleberry', repo: 'SomethingWicked' });
  assert.deepEqual(playLinkRepo({ hostname: 'huckleberry.github.io', pathname: '/' }), { owner: 'huckleberry', repo: 'huckleberry.github.io' });
  assert.equal(playLinkRepo({ hostname: 'crow-lantern.trycloudflare.com', pathname: '/' }), null);
  assert.equal(playLinkRepo({ hostname: 'localhost', pathname: '/' }), null);
  assert.deepEqual(playLinkRepo({ hostname: 'play.example.com', pathname: '/' }, 'o/r'), { owner: 'o', repo: 'r' });
  assert.equal(playLinkRepo({ hostname: 'play.example.com', pathname: '/' }, 'nope'), null);
  assert.deepEqual(playLinkSources({ owner: 'o', repo: 'r' }), [
    'https://api.github.com/repos/o/r/contents/server.json?ref=play-link',
    'https://raw.githubusercontent.com/o/r/play-link/server.json',
  ]);
});

test('the landing page only follows a plain https address', () => {
  assert.equal(liveAddress({ url: 'https://crow-lantern.trycloudflare.com' }), 'https://crow-lantern.trycloudflare.com');
  assert.equal(liveAddress({ url: 'https://crow-lantern.trycloudflare.com/some/path?x=1' }), 'https://crow-lantern.trycloudflare.com');
  assert.equal(liveAddress({ url: 'http://crow-lantern.trycloudflare.com' }), null);
  assert.equal(liveAddress({ url: 'javascript:alert(1)' }), null);
  assert.equal(liveAddress({ url: 'https://user:pw@crow.trycloudflare.com' }), null);
  assert.equal(liveAddress({}), null);
  assert.equal(liveAddress(null), null);
});

test('the landing page reads the play link, falling back to the raw file', async () => {
  const doc = playLinkDoc('https://a-b.trycloudflare.com', 'x');
  const ok = (j) => ({ ok: true, status: 200, json: async () => j });
  const seen = [];
  const apiUp = async (u) => { seen.push(u); return ok(doc); };
  assert.equal((await readPlayLink({ owner: 'o', repo: 'r' }, apiUp)).url, doc.url);
  assert.equal(seen.length, 1);
  const limited = async (u) => (u.startsWith('https://api.github.com') ? { ok: false, status: 403, json: async () => ({}) } : ok(doc));
  assert.equal((await readPlayLink({ owner: 'o', repo: 'r' }, limited)).url, doc.url, 'rate limited: raw file');
  const none = async () => ({ ok: false, status: 404, json: async () => ({}) });
  assert.equal(await readPlayLink({ owner: 'o', repo: 'r' }, none), null);
  const offline = async () => { throw new Error('offline'); };
  assert.equal(await readPlayLink({ owner: 'o', repo: 'r' }, offline), null);

  assert.deepEqual(await askValley('https://a-b.trycloudflare.com', async () => ok({ mode: 'server', players: 3 })), { players: 3 });
  assert.equal(await askValley('https://a-b.trycloudflare.com', async () => ({ ok: false, status: 530, json: async () => ({}) })), null, 'tunnel up, PC asleep');
  assert.equal(await askValley('https://a-b.trycloudflare.com', offline), null);
});

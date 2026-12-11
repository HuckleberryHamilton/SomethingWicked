// @ts-check
// Keep a DuckDNS name (yourgame.duckdns.org) pointing at this network's public
// address. DuckDNS works the address out from where the request comes from, so
// this just asks it to update every few minutes. It runs on a timer
// (wicked-duckdns.timer on Linux, the "SomethingWicked-DuckDNS" task on Windows).
//
//   node tools/duckdns.js [--env /etc/somethingwicked/wicked.env]
//
// Reads DUCKDNS_DOMAIN (the name, with or without .duckdns.org) and
// DUCKDNS_TOKEN (from your DuckDNS account page) from the environment or the
// --env file. The token is a password: it is sent only to DuckDNS and never
// printed. Until a real token is filled in, this says so and does nothing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DUCKDNS = 'https://www.duckdns.org/update';

/** Read KEY=value lines (# comments). */
export function readEnvFile(file) {
  const out = {};
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return out; }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const i = line.indexOf('=');
    if (!line || line.startsWith('#') || i < 1) continue;
    out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

/**
 * Check the settings. A missing or placeholder token is "skip", not an error,
 * so a box set up before the owner has a token stays quiet and healthy.
 * @returns {{ok:boolean, skip?:boolean, why?:string, sub?:string, token?:string, ip?:string}}
 */
export function duckSettings(env) {
  const domain = String(env.DUCKDNS_DOMAIN || '').trim().toLowerCase().replace(/\.duckdns\.org\.?$/, '');
  const token = String(env.DUCKDNS_TOKEN || '').trim();
  if (!domain && !token) return { ok: false, skip: true, why: 'DuckDNS is not set up here (no DUCKDNS_DOMAIN or DUCKDNS_TOKEN)' };
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(domain)) return { ok: false, skip: false, why: 'DUCKDNS_DOMAIN should be just your name, like mygame (for mygame.duckdns.org)' };
  if (!token || /your|token|here|change|x{4}/i.test(token)) return { ok: false, skip: true, why: 'DUCKDNS_TOKEN is still the placeholder. Paste the token from your DuckDNS account page into wicked.env' };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) return { ok: false, skip: false, why: 'DUCKDNS_TOKEN does not look like a DuckDNS token (it is a long code with dashes, from your account page)' };
  const ip = String(env.DUCKDNS_IP || '').trim();
  if (ip && !/^[0-9.]+$|^[0-9a-f:]+$/i.test(ip)) return { ok: false, skip: false, why: 'DUCKDNS_IP should be an IP address, or left out' };
  return { ok: true, sub: domain, token, ip };
}

/**
 * Where to send the update. Tests point it at a local server; nothing else is
 * allowed, so a typo in a settings file can never send the token elsewhere.
 */
export function updateUrl(env, s) {
  const base = env.DUCKDNS_URL || DUCKDNS;
  const u = new URL(base);
  const local = u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost');
  if (!local && u.href.split('?')[0] !== DUCKDNS) throw new Error('DUCKDNS_URL may only point at DuckDNS (or a local test server)');
  u.search = '';
  u.searchParams.set('domains', s.sub);
  u.searchParams.set('token', s.token);
  u.searchParams.set('ip', s.ip);
  return u;
}

/** @returns {Promise<{code:number, line:string}>} */
export async function updateDuck(env) {
  const s = duckSettings(env);
  if (!s.ok) return { code: s.skip ? 0 : 2, line: 'duckdns: ' + s.why };
  let body = '';
  try {
    const r = await fetch(updateUrl(env, s), { signal: AbortSignal.timeout(15000) });
    body = (await r.text()).trim();
  } catch (e) {
    return { code: 1, line: `duckdns: could not reach DuckDNS (${e?.name === 'TimeoutError' ? 'timed out' : 'network error'}). Trying again next time.` };
  }
  if (body.startsWith('OK')) return { code: 0, line: `duckdns: ${s.sub}.duckdns.org is up to date` };
  return { code: 1, line: `duckdns: DuckDNS refused the update for ${s.sub}.duckdns.org (it answered ${JSON.stringify(body.slice(0, 2))}). Check the name and token in wicked.env.` };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--env');
  const file = i > 0 ? process.argv[i + 1] : null;
  const env = { ...process.env, ...(file ? readEnvFile(file) : {}) };
  const { code, line } = await updateDuck(env);
  (code ? console.error : console.log)(line);
  process.exitCode = code;
}

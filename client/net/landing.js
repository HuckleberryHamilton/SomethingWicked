// @ts-check
// Landing page. On static hosting (GitHub Pages) the page has no shard of its
// own. A PC running a quick tunnel publishes where the live valley is right
// now (server.json on the repo's play-link branch, see
// WINDOWSSERV/ops/tunnel.mjs). Before starting the offline valley we look
// there: if the live valley answers, the player can enter it with one click;
// if not, we say it is asleep and offer the offline valley.

const BRANCH = 'play-link';

/**
 * Where this page's play link lives: owner/name of the GitHub repo, from a
 * <meta name="wicked-play-link" content="owner/name"> tag, or from a GitHub
 * Pages address (owner.github.io/name/). Null anywhere else.
 * @param {{hostname: string, pathname: string}} loc
 * @param {string|null} [meta]
 * @returns {{owner: string, repo: string}|null}
 */
export function playLinkRepo(loc, meta = null) {
  const ok = (s) => /^[A-Za-z0-9._-]+$/.test(s) && s !== '.' && s !== '..';
  if (meta) {
    const [owner, repo] = meta.trim().split('/');
    return owner && repo && ok(owner) && ok(repo) ? { owner, repo } : null;
  }
  const m = /^([a-z0-9-]+)\.github\.io$/i.exec(loc.hostname);
  if (!m) return null;
  const first = loc.pathname.split('/').filter(Boolean)[0];
  // a project site lives under /name/; a user site is the repo owner.github.io
  const repo = first && !/\.[a-z]+$/i.test(first) ? first : loc.hostname.toLowerCase();
  return ok(repo) ? { owner: m[1], repo } : null;
}

/**
 * The addresses server.json can be read from, freshest first: GitHub's API
 * (about a minute old at most, 60 reads an hour per player), then the raw file
 * (up to five minutes old, no limit).
 * @param {{owner: string, repo: string}} r
 */
export function playLinkSources(r) {
  return [
    `https://api.github.com/repos/${r.owner}/${r.repo}/contents/server.json?ref=${BRANCH}`,
    `https://raw.githubusercontent.com/${r.owner}/${r.repo}/${BRANCH}/server.json`,
  ];
}

/**
 * The live valley's address from server.json, or null if it is missing or
 * not a plain https address (nothing but scheme and host is kept).
 * @param {any} doc
 */
export function liveAddress(doc) {
  if (!doc || typeof doc.url !== 'string') return null;
  let u;
  try { u = new URL(doc.url); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  return `https://${u.hostname}`;
}

/**
 * @param {number} ms
 */
const timeout = (ms) => {
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
};

/**
 * Read server.json. Null when the repo has no play link.
 * @param {{owner: string, repo: string}} r
 * @param {(url: string, init?: any) => Promise<any>} [f]
 */
export async function readPlayLink(r, f = fetch) {
  const [api, raw] = playLinkSources(r);
  try {
    const res = await f(api, { headers: { Accept: 'application/vnd.github.raw+json' }, cache: 'no-store', signal: timeout(4000) });
    if (res.ok) return await res.json();
    if (res.status === 404) return null; // no play-link branch: nobody hosts a live valley
  } catch { /* rate limited or offline: try the raw file */ }
  try {
    const res = await f(`${raw}?t=${Math.floor(Date.now() / 60000)}`, { cache: 'no-store', signal: timeout(4000) });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

/**
 * Ask the live valley whether it is up. Its /api/info is readable from any
 * page. Null when it does not answer (the host's PC is off or asleep).
 * @param {string} base
 * @param {(url: string, init?: any) => Promise<any>} [f]
 * @returns {Promise<{players: number}|null>}
 */
export async function askValley(base, f = fetch) {
  try {
    const res = await f(`${base}/api/info`, { cache: 'no-store', signal: timeout(5000) });
    if (!res.ok) return null;
    const info = await res.json();
    return info?.mode === 'server' ? { players: Number(info.players) || 0 } : null;
  } catch { return null; }
}

/**
 * Look for the live valley and let the player choose. Resolves when the player
 * picks the offline valley (or there is nothing to choose); entering the live
 * valley leaves this page.
 * @param {HTMLElement} boot the boot screen
 * @param {HTMLElement} msg its status line
 * @returns {Promise<void>}
 */
export async function landing(boot, msg) {
  const meta = document.querySelector('meta[name="wicked-play-link"]')?.getAttribute('content') || null;
  const repo = playLinkRepo(location, meta);
  if (!repo) return;
  msg.textContent = 'Looking for the valley…';
  const doc = await readPlayLink(repo);
  const base = liveAddress(doc);
  if (!base) return; // nobody has ever hosted a live valley here: just play
  const box = document.createElement('div');
  box.id = 'landing';
  boot.append(box);
  return new Promise((done) => {
    const btn = (label, cls, on) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.textContent = label;
      b.addEventListener('click', on);
      return b;
    };
    const offline = () => btn('Play offline', 'alt', () => { box.remove(); done(); });
    const show = async () => {
      box.replaceChildren();
      msg.textContent = 'Looking for the valley…';
      const up = await askValley(base);
      if (up) {
        msg.textContent = up.players === 1 ? 'The valley is awake. 1 soul is out there.' : `The valley is awake. ${up.players} souls are out there.`;
        const go = document.createElement('a');
        go.className = 'go';
        go.href = base + '/';
        go.textContent = 'Enter the valley';
        const note = document.createElement('p');
        note.className = 'note';
        note.textContent = 'Your House lives there. If it asks, sign in with your name and password.';
        box.append(go, offline(), note);
      } else {
        msg.textContent = 'The valley is asleep right now. Its keeper will wake it again.';
        box.append(btn('Look again', 'go', show), offline());
      }
    };
    show();
  });
}

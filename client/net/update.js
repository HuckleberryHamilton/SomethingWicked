// @ts-check
// Update watcher. The shard reports the build it serves in /api/info. If that
// changes after this page loaded (the server was redeployed), show a banner
// asking the player to reload. Nothing happens on static hosting or in dev.

/**
 * @param {string|null|undefined} initial build id the server reported when this page loaded
 * @param {number} [every] poll interval in ms
 * @returns {(() => void) & {check: () => void}} stop function, with check() to look right away
 */
export function watchForUpdate(initial, every = 30000) {
  const off = () => {};
  off.check = () => {};
  if (!initial || initial === 'dev' || initial === 'unknown') return off;
  let shown = false;
  const check = async () => {
    if (shown || document.hidden) return;
    try {
      const r = await fetch('./api/info', { cache: 'no-store' });
      if (!r.ok) return;
      const info = await r.json();
      if (info?.build && info.build !== 'unknown' && info.build !== initial) { shown = true; showBanner(); }
    } catch { /* server restarting: try again next time */ }
  };
  const timer = setInterval(check, every);
  const onVisible = () => { if (!document.hidden) check(); };
  document.addEventListener('visibilitychange', onVisible);
  const stop = () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  // call after a reconnect: an update usually restarts the server, so ask now
  stop.check = check;
  return stop;
}

const RELOAD_KEY = 'wh.autoReloadAt';

/**
 * The server now runs a newer game than this page (its protocol changed).
 * Reload by ourselves, since nothing works until we do; the House lives on
 * the server, so nothing is lost. Only once a minute, in case the reload
 * still finds the old page (a stale cache): then ask instead of looping.
 * @returns {boolean} true when a reload is under way
 */
export function reloadForUpdate() {
  let last = 0;
  try { last = Number(sessionStorage.getItem(RELOAD_KEY)) || 0; } catch { /* storage blocked */ }
  if (Date.now() - last < 60000) { showBanner(); return false; }
  try { sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* storage blocked */ }
  setTimeout(() => location.reload(), 1500);
  return true;
}

function showBanner() {
  if (document.getElementById('update-banner')) return;
  const el = document.createElement('div');
  el.id = 'update-banner';
  el.setAttribute('role', 'alert');
  const msg = document.createElement('span');
  msg.textContent = 'A new version of the game is ready.';
  const go = document.createElement('button');
  go.type = 'button';
  go.textContent = 'Reload';
  go.addEventListener('click', () => location.reload());
  const later = document.createElement('button');
  later.type = 'button';
  later.className = 'later';
  later.textContent = 'Later';
  later.addEventListener('click', () => el.remove());
  el.append(msg, go, later);
  document.body.append(el);
}

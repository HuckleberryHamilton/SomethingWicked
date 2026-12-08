// @ts-check
// Update watcher. The shard reports the build it serves in /api/info. If that
// changes after this page loaded (the server was redeployed), show a banner
// asking the player to reload. Nothing happens on static hosting or in dev.

/**
 * @param {string|null|undefined} initial build id the server reported when this page loaded
 * @param {number} [every] poll interval in ms
 * @returns {() => void} stop function
 */
export function watchForUpdate(initial, every = 30000) {
  if (!initial || initial === 'dev' || initial === 'unknown') return () => {};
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
  return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
}

function showBanner() {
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

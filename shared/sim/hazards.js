// @ts-check
// rev10: falling rock. A red ring shows where (the existing 'tele' telegraph),
// then rocks come down on everything inside it, heirs and monsters alike.
// Both events carry rock: 1, so the client draws stones falling, not a spell.
// Built with the shared groundwork; the pass uses it for its gullies, the
// caves for weak roofs.
import { damage } from './combat.js';

/**
 * Schedule a rockfall at (x, z), radius r, landing `delay` seconds from now.
 * frac is the share of max health it takes from heirs (monsters take 1.4×).
 * Anyone caught is knocked down (rooted) for 0.5 s.
 */
export function rockfall(sim, x, z, r, delay, frac) {
  (sim.rockfalls ||= []).push({ x, z, r, at: sim.time + delay, frac });
  sim.emit({ e: 'tele', x, z, r, t: delay, rock: 1 });
}

export function tick(sim) {
  const list = sim.rockfalls;
  if (!list || !list.length) return;
  const t = sim.time;
  sim.rockfalls = list.filter((R) => {
    if (R.at > t) return true;
    for (const e of sim.near(R.x, R.z, R.r + 1.5)) {
      if (e.dead || !(e.t === 'p' || e.t === 'm') || (e.t === 'm' && (e.boss || e.ally))) continue;
      if (Math.hypot(e.x - R.x, e.z - R.z) > R.r + e.r) continue;
      if (e.t === 'p' && e.iframes > 0) continue;
      const frac = e.t === 'm' ? R.frac * 1.4 : R.frac;
      damage(sim, null, e, e.maxHp * frac, { raw: true, rock: true });
      if (!e.dead) e.rootT = Math.max(e.rootT || 0, 0.5);
    }
    sim.emit({ e: 'fx', k: 'slam', x: R.x, z: R.z, r: R.r, rock: 1 });
    return false;
  });
}

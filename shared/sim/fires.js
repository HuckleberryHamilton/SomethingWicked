// @ts-check
// rev10: fires heirs light by hand (the pass's fire stops, cave braziers and
// old miners' lamps). A lit fire warms (the pass's cold) and gives light (the
// caves' dark) for a while, then sinks to embers until someone lights it again.
// Built with the shared groundwork, used by both the pass and the caves.

/** Seconds of tapping to light one. Broken by a blow or by walking off. */
export const LIGHT_TIME = 2;
/** How close you stand to light one, and to feel its warmth. */
export const FIRE_REACH = 3, FIRE_WARM_R = 7;

/**
 * @typedef {{id:number, x:number, z:number, kind:string, name:string, warm:number, light:number, burn:number,
 *   until:number, by:string|null, tag?:any}} Fire
 */

/**
 * A fire spot. warm = chill taken off per second within FIRE_WARM_R, light =
 * metres of light below ground, burn = seconds one lighting lasts.
 * @param {any} sim
 * @param {{x:number, z:number, kind:string, name?:string, warm?:number, light?:number, burn?:number, lit?:boolean, tag?:any}} o
 * @returns {Fire}
 */
export function add(sim, o) {
  const list = (sim.fires ||= []);
  /** @type {Fire} */
  const f = { id: list.length, x: o.x, z: o.z, kind: o.kind, name: o.name || 'Fire', warm: o.warm ?? 6, light: o.light ?? 8, burn: o.burn ?? 240, until: o.lit ? Infinity : 0, by: null, tag: o.tag };
  list.push(f);
  return f;
}

export const isLit = (sim, f) => f.until > sim.time;

/** Lit fires within r of (x, z). @returns {Fire[]} */
export function near(sim, x, z, r) {
  const out = [];
  for (const f of sim.fires || []) if (f.until > sim.time && Math.abs(f.x - x) <= r && Math.abs(f.z - z) <= r && Math.hypot(f.x - x, f.z - z) <= r) out.push(f);
  return out;
}

/** The nearest fire spot to (x, z) within r, lit or not. */
export function closest(sim, x, z, r) {
  let best = null, bd = r;
  for (const f of sim.fires || []) { const d = Math.hypot(f.x - x, f.z - z); if (d <= bd) { bd = d; best = f; } }
  return best;
}

/** Start lighting fire `id` (the 'fire' command). @returns {any} */
export function light(sim, p, id) {
  const f = (sim.fires || [])[id];
  if (!f) return { ok: false, msg: 'No fire there' };
  if (Math.hypot(f.x - p.x, f.z - p.z) > FIRE_REACH + 0.5) return { ok: false, msg: 'Get closer to the fire' };
  if (f.until - sim.time > f.burn * 0.75) return { ok: false, msg: 'It is burning well' };
  p.lighting = { id: f.id, at: sim.time + LIGHT_TIME, from: sim.time };
  return { ok: true };
}

export function tick(sim) {
  if (!sim.fires) return;
  for (const p of sim.players) {
    const L = p.lighting;
    if (!L) continue;
    const f = sim.fires[L.id];
    if (p.dead || !f || (p.lastHit ?? -1) > L.from || Math.hypot(f.x - p.x, f.z - p.z) > FIRE_REACH + 1) {
      p.lighting = null;
      if (!p.dead && f) sim.toast(p, 'The flame went out before it caught', 'warn');
      continue;
    }
    if (sim.time < L.at) continue;
    p.lighting = null;
    const was = f.until > sim.time;
    f.until = sim.time + f.burn;
    f.by = p.name;
    if (!was && p.ledger) p.ledger.fires = (p.ledger.fires || 0) + 1;
    sim.emit({ e: 'fx', k: 'firelit', x: f.x, z: f.z, id: f.id });
    if (sim.onFireLit) for (const h of sim.onFireLit) h(sim, p, f, was);
  }
}

/** Snapshot fields: fi = fires within 60 m as [id, x, z, seconds left (0 out, -1 never out), kind]; lg = lighting progress 0..1. */
export function view(sim, p) {
  /** @type {Record<string, any>} */
  const out = {};
  if (sim.fires && sim.fires.length) {
    const fi = [];
    for (const f of sim.fires) {
      if (Math.abs(f.x - p.x) > 60 || Math.abs(f.z - p.z) > 60) continue;
      const left = f.until === Infinity ? -1 : Math.max(0, Math.round(f.until - sim.time));
      fi.push([f.id, Math.round(f.x * 10) / 10, Math.round(f.z * 10) / 10, left, f.kind]);
    }
    if (fi.length) out.fi = fi;
  }
  if (p.lighting) out.lg = Math.round(Math.min(1, (sim.time - p.lighting.from) / LIGHT_TIME) * 100) / 100;
  return out;
}

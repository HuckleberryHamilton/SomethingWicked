// @ts-check
// Snapshot intake for the scene: one view per entity in sight, eased from
// the last snapshot to this one. Kept free of WebGL so it can be tested.

/** How long a monster that left the snapshot fades before its view is dropped (ms). */
export const FADE_MS = 600;

/**
 * Fold one snapshot's entities into the view map.
 * @param {Map<number, any>} views @param {any[]} ents
 * @param {number} now @param {number} interval @param {number} [age]
 */
export function intake(views, ents, now, interval, age = 0) {
  const live = new Set();
  for (const e of ents) {
    const [id, kind, x, z, rot, hp, flags, level, extra, wk, gl] = e;
    live.add(id);
    let v = views.get(id);
    if (!v) {
      v = { id, kind, x, z, rot, fx: x, fz: z, frot: rot, tx: x, tz: z, trot: rot, t0: now, dur: interval, hp, flags, level, extra, wk, gl, hitT: -9, swingT: -9, born: now, seen: now, walk: Math.random() * 6 };
      views.set(id, v);
    }
    // back in sight while still fading out (it stepped over the edge of what
    // the server sends, or a snapshot skipped it): it is here, so show it.
    // Left as it was, the fade kept it invisible, with no name or health bar,
    // for as long as it stayed near, even while it fought you.
    if (v.gone) v.gone = 0;
    // interpolate from the previous snapshot to this one; snap through teleports
    const jump = Math.hypot(x - v.tx, z - v.tz) > 6;
    v.fx = jump ? x : v.tx; v.fz = jump ? z : v.tz; v.frot = jump ? rot : v.trot;
    v.tx = x; v.tz = z; v.trot = rot;
    v.t0 = now - age; v.dur = interval;
    v.hp = hp; v.flags = flags; v.level = level; v.extra = extra; v.wk = wk; v.gl = gl; v.seen = now;
  }
  for (const [id, v] of views) {
    if (!live.has(id)) {
      if (v.kind === 'm' && !v.gone) { v.gone = now; continue; }
      if (!v.gone || now - v.gone > FADE_MS) views.delete(id);
    }
  }
  return live;
}

/** How visible a view is: 1 while in sight, fading to 0 after it left. */
export const presence = (v, now) => (v.gone ? Math.max(0, 1 - (now - v.gone) / 500) : 1);

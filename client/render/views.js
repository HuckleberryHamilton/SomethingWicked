// @ts-check
// Snapshot intake for the scene: one view per entity in sight, walked along
// the places the snapshots gave it. Kept free of WebGL so it can be tested.
//
// A snapshot has a time it is due on screen. Offline that is one interval
// after it is made. Over the tunnel snapshots leave the server evenly but land
// in bunches, two at once after a gap, so SnapClock works out when each one is
// due from the server's own clock, a little late on purpose when the line is
// uneven. A body then walks at the pace it really had, however its snapshots
// arrived.

/** How long a monster that left the snapshot fades before its view is dropped (ms). */
export const FADE_MS = 600;

/** Further than this between two snapshots is a teleport, not a walk (m). */
const JUMP = 6;
/** How quickly a body slides back onto its path after a stall (per second). */
const SETTLE = 9;

/** When each snapshot is due on screen, for a line that delivers unevenly. All in ms. */
export class SnapClock {
  constructor() { this.reset(); }

  reset() {
    /** how late the last snapshots landed: local time less server time @type {number[]} */
    this.late = [];
    this.delay = NaN;
    this.last = NaN;
    this.margin = 0;
  }

  /**
   * A snapshot made at server time `t` landed at `now`. Returns when it is due.
   * @param {number} t @param {number} now
   */
  due(t, now) {
    const gap = t - this.last;
    // a new valley, or a phone back from a long sleep: start over
    if (!(gap > 0 && gap < 2000)) { this.reset(); }
    const step = Number.isNaN(this.last) ? 100 : Math.min(200, gap);
    this.last = t;
    this.late.push(now - t);
    if (this.late.length > 50) this.late.shift();
    // the quickest delivery lately is the line at its best; what most of the
    // others were later than that by is the margin that hides the unevenness
    const sorted = this.late.slice().sort((a, b) => a - b), best = sorted[0];
    this.margin = Math.min(MAX_MARGIN, sorted[Math.floor((sorted.length - 1) * 0.85)] - best);
    const want = best + step + this.margin;
    if (Number.isNaN(this.delay)) this.delay = want;
    // drift there gently: time on screen runs a little slow or fast, never jumps
    else this.delay += Math.max(-step * 0.04, Math.min(step * 0.12, want - this.delay));
    return t + this.delay;
  }
}
/** The most a rough line may hold others back on screen (ms). */
const MAX_MARGIN = 150;

/**
 * Fold one snapshot's entities into the view map.
 * @param {Map<number, any>} views @param {any[]} ents
 * @param {number} now @param {number} interval @param {number} [age]
 * @param {number} [due] when these places are due on screen
 */
export function intake(views, ents, now, interval, age = 0, due = now - age + interval) {
  const live = new Set();
  for (const e of ents) {
    const [id, kind, x, z, rot, hp, flags, level, extra, wk, gl] = e;
    live.add(id);
    let v = views.get(id);
    if (!v) {
      v = { id, kind, x, z, rot, fx: x, fz: z, tx: x, tz: z, trot: rot, path: [], ex: 0, ez: 0, hp, flags, level, extra, wk, gl, hitT: -9, swingT: -9, born: now, seen: now, walk: Math.random() * 6 };
      views.set(id, v);
    }
    // back in sight while still fading out (it stepped over the edge of what
    // the server sends, or a snapshot skipped it): it is here, so show it.
    // Left as it was, the fade kept it invisible, with no name or health bar,
    // for as long as it stayed near, even while it fought you.
    if (v.gone) v.gone = 0;
    const path = v.path, end = path[path.length - 1];
    if (end && Math.hypot(x - v.tx, z - v.tz) > JUMP) {
      // snap through teleports
      path.length = 0;
      v.x = x; v.z = z; v.ex = v.ez = 0;
    } else if (end) {
      // where it stood on screen a moment ago against where it would stand now:
      // after a stall the two differ, and the difference is walked off, not hopped
      along(v, now);
      const ox = v.px + v.ex, oz = v.pz + v.ez;
      // nothing came for longer than an interval: it stood at the end of its
      // path, so the next leg starts from there when the leg begins
      if (due - end.t > interval * 1.5) end.t = due - interval;
      path.push({ t: due, x, z });
      along(v, now);
      v.ex = ox - v.px; v.ez = oz - v.pz;
      if (v.ex * v.ex + v.ez * v.ez < 1e-8) v.ex = v.ez = 0;
      // walked legs are done with
      while (path.length > 2 && path[1].t <= now) path.shift();
    }
    if (!path.length) path.push({ t: due, x, z });
    v.fx = end && path.length > 1 ? v.tx : x; v.fz = end && path.length > 1 ? v.tz : z;
    v.tx = x; v.tz = z; v.trot = rot;
    v.hp = hp; v.flags = flags; v.level = level; v.extra = extra; v.wk = wk; v.gl = gl; v.seen = now;
  }
  for (const [id, v] of views) {
    if (!live.has(id)) {
      // on an uneven line its last steps may not have been shown yet
      if (!v.gone && v.path[v.path.length - 1].t > now + 40) continue;
      if (v.kind === 'm' && !v.gone) { v.gone = now; continue; }
      if (!v.gone || now - v.gone > FADE_MS) views.delete(id);
    }
  }
  return live;
}

/** Set (px, pz) to where the path has it at `now`. */
function along(v, now) {
  const path = v.path;
  let i = path.length - 1;
  while (i > 0 && path[i - 1].t > now) i--;
  const b = path[i], a = path[i - 1];
  if (!a || now >= b.t) { v.px = b.x; v.pz = b.z; return; }
  const k = Math.max(0, (now - a.t) / Math.max(1, b.t - a.t));
  v.px = a.x + (b.x - a.x) * k;
  v.pz = a.z + (b.z - a.z) * k;
}

/** Move a view to where it is at `now`, `dt` seconds after the last frame. */
export function walk(v, now, dt) {
  along(v, now);
  if (v.ex || v.ez) {
    const k = Math.exp(-SETTLE * dt);
    v.ex *= k; v.ez *= k;
    if (v.ex * v.ex + v.ez * v.ez < 1e-6) v.ex = v.ez = 0;
  }
  v.x = v.px + v.ex;
  v.z = v.pz + v.ez;
}

/** How visible a view is: 1 while in sight, fading to 0 after it left. */
export const presence = (v, now) => (v.gone ? Math.max(0, 1 - (now - v.gone) / 500) : 1);

// @ts-check
// The House Well: once a day, any heir of the House may draw a bucket.
//
// Seven buckets hang on the rope, each better than the last, and the seventh
// brings up a keepsake for the home. Coming back the next day draws the next
// bucket. Missing a day lets the rope slip back one bucket for each day missed,
// so a long run is worth keeping but one bad week never wipes it out. The
// gifts go to the House stash, so they outlive the heir who drew them.
import { DECOR } from '../data/items.js';

const DAY_MS = 86400000;

/**
 * What each bucket holds, in order. gold, res and draughts go to the stash;
 * renown to the House; keep picks a home keepsake for the House's people.
 */
export const BUCKETS = [
  { gold: 20 },
  { res: { herb: 4, timber: 4 } },
  { draughts: 2 },
  { gold: 40, res: { ore: 3 } },
  { res: { moonshard: 1, dust: 3 } },
  { renown: 5 },
  { gold: 60, keep: true },
];

/** Keepsakes the seventh bucket can bring up, by people. */
export function keepsakes(faction) {
  return Object.entries(DECOR)
    .filter(([, d]) => !d.trophy && !d.join && (!d.fac || d.fac === faction))
    .map(([k]) => k);
}

/**
 * The day number a wall-clock time falls on, in the server's own time zone,
 * so the well refills at the host's midnight.
 * @param {number} ms
 */
export function dayOf(ms) {
  const off = new Date(ms).getTimezoneOffset() * 60000;
  return Math.floor((ms - off) / DAY_MS);
}

/** Milliseconds until the next midnight, in the same zone. */
export function msToRefill(ms) {
  return (dayOf(ms) + 1) * DAY_MS + new Date(ms).getTimezoneOffset() * 60000 - ms;
}

/**
 * Where the rope stands for a House today, without changing anything.
 * @returns {{ready:boolean, step:number, draws:number, slip:number}}
 *   step: the bucket (0..6) the next draw brings up; slip: buckets lost to missed days
 */
export function wellState(house, ms) {
  const w = house.well;
  const today = dayOf(ms);
  if (!w || !w.draws) return { ready: true, step: 0, draws: 0, slip: 0 };
  if (w.day >= today) return { ready: false, step: w.step, draws: w.draws, slip: 0 };
  const missed = Math.max(0, today - w.day - 1);
  const slip = Math.min(w.step, missed);
  return { ready: true, step: w.step - slip, draws: w.draws, slip };
}

/** Draw today's bucket. Validated here; the client only asks. */
export function draw(sim, p) {
  const h = p.house;
  if (!h || p.bot) return { ok: false, msg: 'No House to draw for' };
  const ms = sim.clock();
  const st = wellState(h, ms);
  if (!st.ready) return { ok: false, msg: 'The well is low. It fills again at midnight' };
  const b = BUCKETS[st.step];
  const stash = h.stash;
  /** @type {any} */
  const gift = { step: st.step };
  if (b.gold) { stash.gold += b.gold; gift.gold = b.gold; }
  if (b.res) { for (const [k, n] of Object.entries(b.res)) stash.res[k] = (stash.res[k] || 0) + n; gift.res = { ...b.res }; }
  if (b.draughts) { stash.draughts = (stash.draughts || 0) + b.draughts; gift.draughts = b.draughts; }
  if (b.renown) { h.renown += b.renown; gift.renown = b.renown; }
  if (b.keep) {
    const pool = keepsakes(h.faction);
    const k = pool[sim.rng.int(0, pool.length - 1)];
    stash.decor[k] = (stash.decor[k] || 0) + 1;
    gift.keep = k;
  }
  h.well = { day: dayOf(ms), step: (st.step + 1) % BUCKETS.length, draws: st.draws + 1 };
  p.invDirty = true;
  sim.emit({ e: 'well', to: p.id, gift, slip: st.slip, next: h.well.step, draws: h.well.draws });
  return { ok: true };
}

/** What the client needs to draw the well: ready, next bucket, draws so far, ms to refill. */
export function wellView(sim, house) {
  const ms = sim.clock();
  const st = wellState(house, ms);
  return { r: st.ready, s: st.step, d: st.draws, sl: st.slip, in: st.ready ? 0 : msToRefill(ms) };
}

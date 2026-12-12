// @ts-check
// Standings: where an heir stands this season, and during Raid Night.
//
// The season score is the renown the heir would carry home if their life ended
// now (lineage.renownFor), so the number means something the moment you see it.
// Everyone who walked the valley this season is ranked, the fallen included,
// so a place never jumps because a rival died. During Raid Night the board
// counts only renown gained since the raid began, among heirs still standing.
import { renownFor } from './lineage.js';

/** How often the board is re-sorted, in game seconds. */
export const STANDINGS_EVERY = 2;

/**
 * The renown a living ledger is worth right now, or a closed record's final
 * renown.
 */
export function markOf(L) {
  return L.renown ?? renownFor(L);
}

/**
 * Rank a list of { key, name, score } entries, highest first. Ties keep a
 * steady order by name so places do not flicker.
 * @param {{key:any, name:string, score:number}[]} rows
 */
export function rank(rows) {
  return rows.sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** Re-sort the board when it is due. Cached on the sim. */
export function board(sim) {
  const s = sim.season;
  const c = sim._st;
  if (c && sim.time - c.at < STANDINGS_EVERY && c.n === s.n && c.raid === s.raid) return c;
  const live = [...sim.players].filter((p) => !p.dead && p.ledger && p.ledger.season === s.n);
  /** @type {{key:any, name:string, score:number}[]} */
  let rows;
  if (s.raid) {
    // a raid's score: renown gained since it began (or since you arrived)
    const id = s.raidN || 1;
    rows = live.map((p) => {
      const now = markOf(p.ledger);
      if (!p.ledger.rb || p.ledger.rb[0] !== id) p.ledger.rb = [id, now];
      return { key: p.ledger, name: p.ledger.heir, score: Math.max(0, now - p.ledger.rb[1]) };
    });
  } else {
    rows = sim.seasonRecords().map((L) => ({ key: L, name: L.heir, score: markOf(L) }));
  }
  rank(rows);
  /** @type {Map<any, number>} */
  const at = new Map();
  rows.forEach((r, i) => at.set(r.key, i));
  sim._st = { at: sim.time, n: s.n, raid: s.raid, rows, idx: at };
  return sim._st;
}

/**
 * One heir's line for the event banner:
 * [mode, score, place, of, aheadName, aheadScore, behindName, behindScore].
 * mode is 's' for the season, 'r' for Raid Night. Place counts from 1.
 */
export function standingFor(sim, p) {
  const b = board(sim);
  const mode = sim.season.raid ? 'r' : 's';
  const i = p.ledger ? b.idx.get(p.ledger) : undefined;
  if (i === undefined) return [mode, 0, 0, b.rows.length, '', 0, '', 0];
  const me = b.rows[i];
  const up = b.rows[i - 1], dn = b.rows[i + 1];
  return [mode, me.score, i + 1, b.rows.length, up ? up.name : '', up ? up.score : 0, dn ? dn.name : '', dn ? dn.score : 0];
}

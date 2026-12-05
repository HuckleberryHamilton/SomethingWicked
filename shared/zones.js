// @ts-check
import { VALLEY, ZONES, WITCH } from './constants.js';
import { hinterlandAt } from './shape.js';

/** Zone index 0..4 from the Witch haven to the Hunter haven. */
export function zoneAt(z) {
  if (z < -VALLEY.havenEdge) return 0;
  if (z < -VALLEY.frontierEdge) return 1;
  if (z <= VALLEY.frontierEdge) return 2;
  if (z <= VALLEY.havenEdge) return 3;
  return 4;
}

/**
 * Zone relative to a faction: 0 own haven, 1 own frontier, 2 contested,
 * 3 enemy frontier, 4 enemy haven.
 */
export function relZone(faction, z) {
  const i = zoneAt(z);
  return faction === WITCH ? i : 4 - i;
}

export const isHaven = (z) => {
  const i = zoneAt(z);
  return i === 0 || i === 4;
};

/**
 * Warded ground: either haven, or a faction's Hinterland. No PvP happens on
 * warded ground, and only its own faction may walk there.
 * @returns {'witch'|'hunter'|null} the faction that owns the ward, if any
 */
export function wardAt(x, z) {
  const i = zoneAt(z);
  if (i === 0) return 'witch';
  if (i === 4) return 'hunter';
  return hinterlandAt(x, z);
}
export const isWarded = (x, z) => wardAt(x, z) !== null;

/** @returns {'safe'|'fallen'|'slain'} */
export function deathRuling(faction, z) {
  const r = relZone(faction, z);
  if (r === 0) return 'safe';
  if (r === 1) return 'fallen';
  return 'slain';
}

/**
 * Monster level for a point in the valley. Danger always grows toward the
 * middle, from either side: haven 1-6, frontier 7-15, contested 16-25.
 */
export const LEVEL_BANDS = { haven: [1, 6], frontier: [7, 15], contested: [16, 25] };

export function levelAt(z) {
  const a = Math.abs(z);
  const H = VALLEY.half, he = VALLEY.havenEdge, fe = VALLEY.frontierEdge;
  const [h0, h1] = LEVEL_BANDS.haven, [f0, f1] = LEVEL_BANDS.frontier, [c0, c1] = LEVEL_BANDS.contested;
  if (a >= he) return h0 + ((h1 - h0) * (H - a)) / (H - he);
  if (a >= fe) return f0 + ((f1 - f0) * (he - a)) / (he - fe);
  return c0 + ((c1 - c0) * (fe - a)) / fe;
}

/** |z| where monsters are roughly the given level (inverse of levelAt). */
export function depthForLevel(level) {
  const H = VALLEY.half, he = VALLEY.havenEdge, fe = VALLEY.frontierEdge;
  const [h0, h1] = LEVEL_BANDS.haven, [f0, f1] = LEVEL_BANDS.frontier, [c0, c1] = LEVEL_BANDS.contested;
  const L = Math.max(h0, Math.min(c1, level));
  if (L <= h1 + 0.5) return H - ((Math.min(L, h1) - h0) / (h1 - h0)) * (H - he);
  if (L <= f1 + 0.5) return he - 0.01 - ((Math.min(L, f1) - f0) / (f1 - f0)) * (he - fe - 0.01);
  return fe - 0.01 - ((L - c0) / (c1 - c0)) * (fe - 0.01);
}

export const zoneInfo = (z) => ZONES[zoneAt(z)];

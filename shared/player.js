// @ts-check
// Player names: the semi-account. A name is all it takes to pick up your
// House again (there is no password yet, so it is a label, not a lock).

export const PLAYER_MIN = 2;
export const PLAYER_MAX = 20;

/** The name as shown, or '' if it will not do. */
export function cleanPlayer(s) {
  if (typeof s !== 'string') return '';
  const out = s.normalize('NFC').replace(/[^\p{L}\p{N} _-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, PLAYER_MAX).trim();
  return out.length >= PLAYER_MIN ? out : '';
}

/** The key a save is filed under: "Huck" and "huck" are the same player. */
export const playerKey = (s) => cleanPlayer(s).toLowerCase();

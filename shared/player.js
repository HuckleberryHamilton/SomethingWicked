// @ts-check
// Player names: the account. On a shard server a name and its password pick
// up your House on any device (server/auth.js); offline, a name is a label.

export const PLAYER_MIN = 2;
export const PLAYER_MAX = 20;
/** Password length on a shard server. */
export const PASS_MIN = 6;
export const PASS_MAX = 128;

/** The name as shown, or '' if it will not do. */
export function cleanPlayer(s) {
  if (typeof s !== 'string') return '';
  const out = s.normalize('NFC').replace(/[^\p{L}\p{N} _-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, PLAYER_MAX).trim();
  return out.length >= PLAYER_MIN ? out : '';
}

/** The key a save is filed under: "Huck" and "huck" are the same player. */
export const playerKey = (s) => cleanPlayer(s).toLowerCase();

/** How many characters (Houses) one player name can keep. */
export const SLOTS = 5;

/**
 * The name a character slot's save is filed under. Slot 1 is the bare player
 * name, so saves from before slots keep working; the rest get a suffix.
 */
export function slotName(player, slot) {
  const p = cleanPlayer(player);
  const n = Math.max(1, Math.min(SLOTS, Math.floor(+slot) || 1));
  return n === 1 ? p : `${p.slice(0, PLAYER_MAX - 2)}_${n}`;
}

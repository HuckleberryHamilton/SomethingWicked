// @ts-check
// Tap to walk (rev25). A tap on open ground used to walk you there, so a tap
// that just missed a button sent the heir off, even out of a fight. Ham,
// Jan 1: an Options switch, Always / Not in fights / Never, Never by default.
// Dragging always walks; taps on monsters, enemies, nodes and boards still act.
// Client only: the server and saves never see this setting.

/** How long after the last blow, on you or on your target, you still count as fighting (ms). */
export const FIGHT_MS = 5000;

/** @typedef {'always'|'fight'|'never'} TapWalk */

/** @type {[TapWalk, string][]} */
export const TAP_WALK_CHOICES = [['always', 'Always'], ['fight', 'Not in fights'], ['never', 'Never']];

/**
 * Whether a tap on the ground should walk the heir.
 * @param {string|undefined} mode the setting; anything unknown counts as Never
 * @param {boolean} fighting
 */
export function tapWalks(mode, fighting) {
  if (mode === 'always') return true;
  if (mode === 'fight') return !fighting;
  return false;
}

/** Remembers the last blow that involved you, to tell whether you are in a fight. */
export class FightClock {
  constructor() { this.at = -Infinity; }
  /** @param {number} now ms */
  mark(now) { this.at = now; }
  /** @param {number} now ms */
  fighting(now) { return now - this.at < FIGHT_MS; }
}

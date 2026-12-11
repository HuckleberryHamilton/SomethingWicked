// @ts-check
// The thumb flick: a quick swipe on the world, thrown and let go. It dashes
// the way you flicked, or does whatever you bind it to: any ability you have,
// even one already on your bar, so it has a job before you own a spare one.

/** A flick is over in this long (ms); a press held longer is the move stick. */
export const FLICK_MS = 260;
/** ...and travels at least this far (px)... */
export const FLICK_PX = 34;
/** ...this fast (px per ms). */
export const FLICK_SPEED = 0.3;

/**
 * Was this press a flick? Returns its direction (screen space, unit), or null.
 * @param {number} dx @param {number} dy pixels from where the thumb landed
 * @param {number} ms how long the thumb was down
 */
export function flickOf(dx, dy, ms) {
  const d = Math.hypot(dx, dy);
  if (ms > FLICK_MS || d < FLICK_PX || d / Math.max(ms, 1) < FLICK_SPEED) return null;
  return [dx / d, dy / d];
}

/** What a flick can be set to: the dash, every ability the heir has, or nothing. */
export const DASH = 'dodge';
export const OFF = 'off';

/**
 * The choices for the flick, from the snapshot's `me`: the dash, the three on
 * the bar, then the spares.
 * @param {{ab?:string[], sp?:any[]}|null|undefined} me
 */
export function flickChoices(me) {
  const out = [DASH];
  for (const k of me?.ab || []) if (k && !out.includes(k)) out.push(k);
  for (const s of me?.sp || []) if (s && !out.includes(s[0])) out.push(s[0]);
  out.push(OFF);
  return out;
}

/**
 * What a flick does now: the chosen binding while the heir still has it,
 * else the dash (a new heir, another faction, an ability not yet learned).
 * @param {string|null|undefined} chosen @param {any} me
 */
export function flickAction(chosen, me) {
  if (!chosen || chosen === DASH) return DASH;
  if (chosen === OFF) return OFF;
  return flickChoices(me).includes(chosen) ? chosen : DASH;
}

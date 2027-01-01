// @ts-check
// Buttons that work while the other thumb holds the stick. A phone only makes
// a click out of a lone finger: a second one gets pointer events and no click,
// so a button that waits for clicks is dead while you run.

/** A click this soon after a second finger's press is that same press (ms). */
export const ECHO_MS = 700;

/**
 * Call fn when el is pressed: on the click for a lone finger, a mouse or a
 * keyboard, and at once for a finger that lands while another is down.
 * @param {EventTarget} el @param {() => void} fn @param {() => number} [now]
 */
export function press(el, fn, now = () => performance.now()) {
  let at = -Infinity;
  el.addEventListener('pointerdown', (ev) => {
    const e = /** @type {PointerEvent} */ (ev);
    if (e.isPrimary || e.pointerType === 'mouse') return;
    e.preventDefault();
    at = now();
    fn();
  });
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    // should a browser send a click for the second finger after all, it counts once
    if (now() - at < ECHO_MS) { at = -Infinity; return; }
    fn();
  });
}

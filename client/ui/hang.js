// @ts-check
// Where the target frame hangs: under the standing banner, in the gap
// between the heir card and the map banner. Only the standing banner's drop
// decides how low; the map banner is ignored. Kept free of the DOM so it can be tested.

/** @typedef {{left:number, right:number, top:number, bottom:number}} Box */

/**
 * @param {Box} evb the standing banner
 * @param {Box[]} others what sits beside it in the row (the card, the map banner, the buttons)
 * @param {number} screenW
 * @param {number} [maxW] widest the frame may be
 * @param {number} [gap] space kept from its neighbours and below the banner
 * @returns {{x:number, w:number, top:number}} centre x, width and top, in px
 */
export function targetSpot(evb, others, screenW, maxW = 240, gap = 4) {
  // the free span around the banner: up to the nearest neighbour on each side
  let lo = 0, hi = screenW;
  const mid = (evb.left + evb.right) / 2;
  for (const o of others) {
    if (o.right <= mid) lo = Math.max(lo, o.right);
    else if (o.left >= mid) hi = Math.min(hi, o.left);
  }
  lo += gap; hi -= gap;
  const w = Math.max(0, Math.min(maxW, hi - lo));
  // centred under the banner, slid back inside the span if it would spill over
  const x = Math.min(hi - w / 2, Math.max(lo + w / 2, mid));
  return { x, w, top: evb.bottom + gap };
}

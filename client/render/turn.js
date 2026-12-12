// @ts-check
// Turning: facing eases toward where it is headed, the short way round, at a
// steady rate however often snapshots arrive. Kept free of WebGL so it can be tested.

/** How fast replicated views (monsters, other heirs) turn toward the latest snapshot, per second. */
export const TURN_RATE = 12;
/** How fast your own heir turns toward the stick (or the foe), per second: quicker, since it is predicted. */
export const SELF_TURN_RATE = 18;

/** An angle folded into (-π, π]. @param {number} a */
export function wrapAngle(a) {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

/**
 * Ease an angle toward a target, the shortest way around, by an exponential
 * step: the same smooth curve whether a frame is short or long.
 * @param {number} cur @param {number} target @param {number} rate per second @param {number} dt seconds
 */
export function easeAngle(cur, target, rate, dt) {
  const k = 1 - Math.exp(-rate * Math.max(0, dt));
  return wrapAngle(cur + wrapAngle(target - cur) * k);
}

/**
 * Where your own heir should face this frame. In a fight the server knows
 * whom you are aiming at, so its facing wins; otherwise the stick says where
 * you are going before the server does; with the stick at rest, the server's.
 * @param {number} serverRot @param {[number, number]} stick world move vector
 * @param {boolean} facingFoe
 */
export function selfFacing(serverRot, stick, facingFoe) {
  if (facingFoe) return serverRot;
  const [mx, mz] = stick;
  return Math.hypot(mx, mz) > 0.15 ? Math.atan2(mx, mz) : serverRot;
}

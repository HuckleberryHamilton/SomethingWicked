// @ts-check
// When to tell the server where the stick is. A thumb moves on every frame, up
// to 120 times a second on some phones; the valley ticks 20 times. So a turn
// waits for the next tick's worth of time, setting off or letting go goes at
// once, and a stick held still is repeated once a second.
import { TICK_HZ } from '../shared/constants.js';

const GAP = 1000 / TICK_HZ;
const REPEAT = 1000;
/** Smaller changes than this are a resting thumb. */
const TURN = 0.06;

export class Steer {
  constructor() {
    /** where the stick is, as our own heir follows it @type {[number, number]} */
    this.vec = [0, 0];
    /** when the server was last told anything */
    this.sent = -Infinity;
    this.news = false;
  }

  /**
   * The stick this frame, as a world direction (zero when let go).
   * @param {number} now ms @param {number} mx @param {number} mz
   * @returns {[number, number]|null} what to send now, or null
   */
  frame(now, mx, mz) {
    const was = this.vec[0] !== 0 || this.vec[1] !== 0, on = mx !== 0 || mz !== 0;
    const again = on && now - this.sent > REPEAT;
    if (again || was !== on || Math.abs(mx - this.vec[0]) > TURN || Math.abs(mz - this.vec[1]) > TURN) {
      this.vec = [mx, mz];
      this.news = true;
    }
    if (!this.news || (was === on && now - this.sent < GAP - 1)) return null;
    this.news = false;
    this.sent = now;
    return this.vec;
  }
}

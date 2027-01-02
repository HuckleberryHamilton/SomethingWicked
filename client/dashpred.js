// @ts-check
// Your own heir's dash, played on your screen the moment you ask for it.
// Over the tunnel the server hears the dash a little later; until it has
// dashed too, the heir holds where the dash took it instead of being tugged
// back toward the server's last word (that tug was the dash going backwards).
import { DODGE, blinkDur } from '../shared/data/progression.js';
import { DT } from '../shared/constants.js';

/** How long after the dash ends we wait for the server to catch up (s). */
export const DASH_HOLD = 0.6;
/** The server has caught up once its heir stands this close to ours. */
export const DASH_CAUGHT = 1.2;
/** Further apart than this and the dash was refused: give up and follow. */
export const DASH_GIVE_UP = 8;
/** The longest we stay where a dash landed while the screen's own path comes up behind (s). */
export const DASH_TRAIL = 2;

/**
 * A Crow Step or Smoke Step as the sim really flies it: at full speed for
 * whole ticks, so a little further than `dist`.
 * @param {{dist:number, fly?:number}} ab @returns {{dist:number, dur:number}}
 */
export function blinkFlight(ab) {
  const fly = blinkDur(ab), dur = Math.ceil(fly / DT) * DT;
  return { dist: (ab.dist / fly) * dur, dur };
}

export class DashPredict {
  constructor() {
    this.t = 0;
    this.hold = 0;
    this.vx = 0;
    this.vz = 0;
    this.far = DASH_GIVE_UP;
    this.trail = 0;
  }

  /**
   * Start a dash along a unit world direction.
   * @param {number} dx @param {number} dz @param {{dist:number, dur:number}} [flight] the dodge unless told otherwise
   */
  start(dx, dz, flight = DODGE) {
    const m = Math.hypot(dx, dz) || 1, v = flight.dist / flight.dur;
    // a long one is that far ahead before the server has even heard of it
    this.far = Math.max(DASH_GIVE_UP, flight.dist + 3);
    this.vx = (dx / m) * v;
    this.vz = (dz / m) * v;
    this.t = flight.dur;
    this.hold = flight.dur + DASH_HOLD;
    this.trail = flight.dur + DASH_TRAIL;
  }

  /** Still moving along the dash. */
  get running() { return this.t > 0; }
  /** Moving, or holding for the server. */
  get active() { return this.hold > 0; }

  /**
   * Advance by dt; returns how far the heir moves this frame.
   * @param {number} dt @returns {[number, number]}
   */
  step(dt) {
    if (this.hold <= 0) return [0, 0];
    const run = Math.max(0, Math.min(dt, this.t));
    this.t -= dt;
    this.hold -= dt;
    return [this.vx * run, this.vz * run];
  }

  /**
   * A snapshot came in. `err` is how far the server's heir is from ours.
   * Returns true when ours should snap to the server (the dash was refused).
   * @param {number} err
   */
  settle(err) {
    if (err > this.far) { this.cancel(); return true; }
    if (this.t <= 0 && err < DASH_CAUGHT) this.hold = 0;
    return false;
  }

  /**
   * Snapshots are shown a little late, so once the server has dashed too, the
   * path on screen still has the dash ahead of it. Easing onto that path then
   * would slide the heir back to where it set off. True until the path has
   * come to where the server has the heir.
   * @param {number} behind how far the path on screen is from the server's latest place @param {number} dt
   */
  trailing(behind, dt) {
    if (this.trail <= 0) return false;
    this.trail -= dt;
    if (!this.active && behind < 0.3) this.trail = 0;
    return this.trail > 0;
  }

  cancel() { this.t = 0; this.hold = 0; this.trail = 0; }
}

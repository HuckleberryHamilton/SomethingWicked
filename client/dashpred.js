// @ts-check
// Your own heir's dash, played on your screen the moment you ask for it.
// Over the tunnel the server hears the dash a little later; until it has
// dashed too, the heir holds where the dash took it instead of being tugged
// back toward the server's last word (that tug was the dash going backwards).
import { DODGE } from '../shared/data/progression.js';

/** How long after the dash ends we wait for the server to catch up (s). */
export const DASH_HOLD = 0.6;
/** The server has caught up once its heir stands this close to ours. */
export const DASH_CAUGHT = 1.2;
/** Further apart than this and the dash was refused: give up and follow. */
export const DASH_GIVE_UP = 8;

export class DashPredict {
  constructor() {
    this.t = 0;
    this.hold = 0;
    this.vx = 0;
    this.vz = 0;
  }

  /** Start a dash along a unit world direction. @param {number} dx @param {number} dz */
  start(dx, dz) {
    const m = Math.hypot(dx, dz) || 1, v = DODGE.dist / DODGE.dur;
    this.vx = (dx / m) * v;
    this.vz = (dz / m) * v;
    this.t = DODGE.dur;
    this.hold = DODGE.dur + DASH_HOLD;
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
    if (err > DASH_GIVE_UP) { this.cancel(); return true; }
    if (this.t <= 0 && err < DASH_CAUGHT) this.hold = 0;
    return false;
  }

  cancel() { this.t = 0; this.hold = 0; }
}

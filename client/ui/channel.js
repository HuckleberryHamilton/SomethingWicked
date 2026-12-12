// The channel bar (gathering, recalling, travelling) drawn smoothly from 0% to 100%.
//
// The server reports how far along a channel is only in snapshots, ten a second,
// and the first one already shows a tick or two done while the last one before it
// ends is a tick or two short. Drawn straight from the snapshots, the bar appeared
// at about a tenth full and vanished at about nine tenths. Instead, the bar starts
// empty when the channel is first seen, fills on the client's own clock to reach
// full just as the server will finish, and when it finishes (rather than being
// cut off) it shows full for a moment before it goes.

/** How long a finished channel shows full before it goes, in ms. */
export const HOLD_FULL = 180;
/** How early a channel may end and still count as finished, not cut off, in ms: a snapshot's worth and some. */
const FINISH_SLACK = 220;
/** How far the server's end may drift from ours before we follow it, in ms. */
const RESYNC = 250;

export class ChannelClock {
  constructor() {
    /** @type {string|null} what is being channelled */
    this.kind = null;
    /** when the bar was first shown, and when the channel should end (ms) */
    this.shownAt = 0;
    this.endAt = 0;
    /** the server's last reported elapsed time, to spot a fresh start */
    this.lastT = 0;
    /** while a finished channel shows full: until when, and what it was */
    this.fullUntil = 0;
    /** @type {string|null} */
    this.fullKind = null;
  }

  /**
   * One frame of the bar.
   * @param {string|null} kind what the server says is being channelled now, or null
   * @param {number} t seconds of it done so far, as the server last said
   * @param {number} dur seconds it takes in all
   * @param {number} now ms, performance.now()
   * @returns {{ on: boolean, frac: number, kind: string|null }}
   */
  step(kind, t, dur, now) {
    if (kind && dur > 0) {
      const left = Math.max(0, dur - t) * 1000;
      if (kind !== this.kind || t < this.lastT - 0.05) {
        // a fresh channel: start the bar empty, and fill it over what is left
        this.kind = kind;
        this.shownAt = now;
        this.endAt = now + left;
        this.fullUntil = 0;
      } else if (t !== this.lastT && Math.abs(now + left - this.endAt) > RESYNC) {
        this.endAt = now + left;
      }
      this.lastT = t;
      const span = this.endAt - this.shownAt;
      const frac = span > 0 ? (now - this.shownAt) / span : 1;
      return { on: true, frac: Math.max(0, Math.min(1, frac)), kind };
    }
    if (this.kind) {
      // it ended: finished if it ran its time, cut off if it stopped well short
      if (now >= this.endAt - FINISH_SLACK) { this.fullUntil = now + HOLD_FULL; this.fullKind = this.kind; }
      this.kind = null;
      this.lastT = 0;
    }
    if (now < this.fullUntil) return { on: true, frac: 1, kind: this.fullKind };
    return { on: false, frac: 0, kind: null };
  }
}

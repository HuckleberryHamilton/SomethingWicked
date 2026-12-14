// @ts-check
// The frame meter: a small readout in the corner for playtests, so a phone's
// frame rate in thick woods, caves and Raid Night can be read off the screen.
// Off unless the Options switch is on or the address has ?meter=1.

/** How many recent frames the slow-frame figures look back over. */
export const WINDOW = 600;
/** How often the readout is rewritten (ms). */
const EVERY = 500;

/**
 * Figures from a run of frame gaps (ms): average fps and frame time, the
 * "1% low" (the frame rate of the slowest 1% of frames, from the 99th
 * percentile gap) and the single worst frame.
 * @param {ArrayLike<number>} gaps
 */
export function frameStats(gaps) {
  const n = gaps.length;
  if (!n) return { fps: 0, ms: 0, low1: 0, worst: 0 };
  let sum = 0, worst = 0;
  for (let i = 0; i < n; i++) { sum += gaps[i]; if (gaps[i] > worst) worst = gaps[i]; }
  const sorted = Array.from(gaps).sort((a, b) => a - b);
  const p99 = sorted[Math.min(n - 1, Math.floor(n * 0.99))];
  const ms = sum / n;
  return { fps: 1000 / ms, ms, low1: 1000 / p99, worst };
}

export class FrameMeter {
  constructor() {
    this.el = document.createElement('div');
    this.el.id = 'meter';
    this.el.setAttribute('aria-hidden', 'true');
    this.el.hidden = true;
    document.body.appendChild(this.el);
    /** recent frame gaps (ms), a ring */
    this.gaps = new Float32Array(WINDOW);
    this.n = 0; this.at = 0;
    /** this half-second's frames, for the headline figures */
    this.recent = [];
    /** this half-second's frame work (ms of script and GL calls) */
    this.work = 0;
    this.lastShow = 0;
    this.on = false;
  }

  /** @param {boolean} on */
  show(on) {
    this.on = on;
    this.el.hidden = !on;
    if (!on) { this.n = 0; this.at = 0; this.recent.length = 0; this.work = 0; }
  }

  /**
   * One drawn frame.
   * @param {number} now @param {number} gap ms since the frame before
   * @param {number} work ms spent making this one
   * @param {{ cap: number, res: number, calls: number, verts: number, pts: number }} info
   */
  frame(now, gap, work, info) {
    if (!this.on) return;
    // a hidden tab or a stall while loading isn't the game's frame rate
    if (gap > 0 && gap < 1000) {
      this.gaps[this.at] = gap;
      this.at = (this.at + 1) % WINDOW;
      this.n = Math.min(WINDOW, this.n + 1);
      this.recent.push(gap);
      this.work += work;
    }
    if (now - this.lastShow < EVERY || !this.recent.length) return;
    this.lastShow = now;
    const head = frameStats(this.recent);
    const all = frameStats(this.n === WINDOW ? this.gaps : this.gaps.subarray(0, this.n));
    const workMs = this.work / this.recent.length;
    this.recent.length = 0; this.work = 0;
    const tri = info.verts / 3;
    const tris = tri >= 1e6 ? (tri / 1e6).toFixed(1) + 'M' : Math.round(tri / 1000) + 'k';
    // under its cap by more than a frame or two is slow; well under is red
    const slow = head.fps < info.cap * 0.9 ? (head.fps < info.cap * 0.7 ? 'bad' : 'meh') : '';
    this.el.className = slow;
    this.el.textContent = `${head.fps.toFixed(0)} fps  ${head.ms.toFixed(1)} ms  (cap ${info.cap})\n`
      + `1% low ${all.low1.toFixed(0)}  worst ${all.worst.toFixed(0)} ms\n`
      + `work ${workMs.toFixed(1)} ms  sharp ${Math.round(info.res * 100)}%\n`
      + `${info.calls} draws  ${tris} tris  ${info.pts} fx`;
  }
}

// @ts-check
// Liquid vials for health and AP: a round-bottomed glass flask, the liquid
// inside with a surface that sloshes, a pale ghost of what was just lost
// that drains away a moment after a hit, bubbles that rise (and a gurgle)
// as it refills, and for health a film of shield floating on top.
//
// Drawn with 2D canvas, only while something is moving: an idle vial costs
// nothing per frame.
import { sfx } from '../audio.js';

/**
 * @typedef {{ liquid: string, deep: string, glow: string, ghost: string, shield?: string }} Palette
 */

export class Vial {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {Palette} pal
   * @param {{ gurgle?: boolean, label?: string }} [o]
   */
  constructor(canvas, pal, o = {}) {
    this.c = canvas;
    this.g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    this.pal = pal;
    this.o = o;
    /** what the liquid shows (eases toward target) */
    this.level = 1;
    this.target = 1;
    /** the ghost of recent loss: drains toward level after a short hold */
    this.ghost = 1;
    this.ghostHold = 0;
    this.shield = 0;
    this.shieldShown = 0;
    /** slosh: amplitude of the surface wave, decays; phase drifts */
    this.slosh = 0;
    this.phase = Math.random() * 6;
    /** @type {{x:number, y:number, r:number, v:number, life:number}[]} */
    this.bubbles = [];
    this.flash = 0;
    this.low = false;
    this.dirty = true;
    this.lastGurgle = 0;
    this.dpr = 1;
    this.w = 0; this.h = 0;
    this.text = '';
    this.resize();
  }

  setPalette(pal) { this.pal = pal; this.dirty = true; }

  resize() {
    const r = this.c.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w; this.h = h; this.dpr = dpr;
    this.c.width = w * dpr; this.c.height = h * dpr;
    this.dirty = true;
  }

  /**
   * New values from the snapshot. frac 0..1, shield as a fraction too.
   * @param {number} frac @param {number} [shield] @param {string} [text]
   */
  set(frac, shield = 0, text = '') {
    frac = Math.max(0, Math.min(1, frac));
    const d = frac - this.target;
    if (d < -0.005) {
      // a hit: the liquid drops at once, the ghost lingers, the surface sloshes
      if (this.ghost < this.level) this.ghost = this.level;
      this.ghostHold = 0.45;
      this.slosh = Math.min(5, this.slosh + 1.2 + -d * 22);
      this.flash = Math.min(1, 0.35 + -d * 4);
      this.level = frac;
    } else if (d > 0.005) {
      // refilling: rise smoothly, bubble, and gurgle on a decent gulp
      const n = Math.min(14, 2 + Math.round(d * 40));
      for (let i = 0; i < n; i++) this.bubble(true);
      this.slosh = Math.min(3.5, this.slosh + 0.4 + d * 6);
      const now = performance.now();
      if (this.o.gurgle && d > 0.05 && now - this.lastGurgle > 700) { this.lastGurgle = now; sfx('gurgle'); }
    }
    this.target = frac;
    this.shield = Math.max(0, Math.min(1, shield));
    this.low = frac < 0.3;
    if (text !== this.text) { this.text = text; this.dirty = true; }
    this.dirty = true;
  }

  bubble(fast = false) {
    const w = this.w;
    this.bubbles.push({ x: w * (0.3 + Math.random() * 0.4), y: this.h * (0.92 - Math.random() * 0.1), r: (fast ? 1.2 : 0.8) + Math.random() * (fast ? 2.2 : 1.4), v: (fast ? 26 : 10) + Math.random() * 18, life: 1 });
  }

  /** Is anything moving? (so idle vials skip drawing) */
  get busy() {
    return this.dirty || Math.abs(this.level - this.target) > 0.001 || this.ghost - this.level > 0.002 || this.slosh > 0.05 || this.bubbles.length > 0 || this.flash > 0.01 || this.low || Math.abs(this.shieldShown - this.shield) > 0.002;
  }

  /** @param {number} dt seconds */
  frame(dt) {
    // ambient: a lazy bubble now and then keeps the potion alive
    if (Math.random() < dt * 0.35 && this.level > 0.08) this.bubble(false);
    if (!this.busy) return;
    this.dirty = false;
    this.phase += dt * (2.2 + this.slosh * 0.8);
    this.slosh *= Math.pow(0.12, dt);
    this.flash = Math.max(0, this.flash - dt * 2.5);
    if (this.level < this.target) this.level = Math.min(this.target, this.level + Math.max(0.12, (this.target - this.level) * 3) * dt);
    if (this.ghostHold > 0) this.ghostHold -= dt;
    else if (this.ghost > this.level) this.ghost = Math.max(this.level, this.ghost - Math.max(0.08, (this.ghost - this.level) * 2.4) * dt);
    this.shieldShown += (this.shield - this.shieldShown) * Math.min(1, dt * 8);
    for (const b of this.bubbles) { b.y -= b.v * dt; b.x += Math.sin(b.y * 0.4 + b.r) * 6 * dt; b.life -= dt * 0.6; }
    this.bubbles = this.bubbles.filter((b) => b.life > 0 && b.y > this.surfaceY(this.level) - 1);
    this.draw();
  }

  /** y (css px) of the liquid surface for a fill level. */
  surfaceY(level) {
    const { top, bottom } = this.geom();
    return bottom - (bottom - top) * level;
  }

  geom() {
    const w = this.w, h = this.h;
    const r = Math.min(w * 0.46, h * 0.34);
    const cx = w / 2, cy = h - r - 2;
    const neckW = r * 0.62, neckTop = h * 0.14;
    // the fill range: from the bulb's floor to the neck's lip
    return { w, h, r, cx, cy, neckW, neckTop, top: neckTop + 3, bottom: cy + r - 2 };
  }

  /** The flask's outline as a path. */
  path(g, G, inset = 0) {
    const { r, cx, cy, neckW, neckTop } = G;
    const R = r - inset, nw = neckW / 2 - inset;
    const a = Math.asin(Math.min(1, nw / R));
    g.beginPath();
    g.moveTo(cx - nw, neckTop + inset);
    g.lineTo(cx - nw, cy - R * Math.cos(a));
    // the long way round, anticlockwise from the left joint, through the bottom
    g.arc(cx, cy, R, -Math.PI / 2 - a, -Math.PI / 2 + a, true);
    g.lineTo(cx + nw, neckTop + inset);
    g.closePath();
  }

  draw() {
    const g = this.g, dpr = this.dpr;
    const G = this.geom();
    const { w, h, cx, cy, r, neckW, neckTop } = G;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const pal = this.pal;
    const t = this.phase;

    // glass body, dark inside
    this.path(g, G, 0);
    g.fillStyle = 'rgba(10, 8, 14, .78)';
    g.fill();

    g.save();
    this.path(g, G, 1.6);
    g.clip();
    const wave = (x, lvl, amp, ph) => this.surfaceY(lvl) + Math.sin(x * 0.28 + ph) * amp + Math.sin(x * 0.61 - ph * 1.7) * amp * 0.45;
    const amp = 0.6 + this.slosh;
    const fillTo = (lvl, style, ampK = 1, ph = 0) => {
      g.beginPath();
      g.moveTo(0, h);
      for (let x = 0; x <= w; x += 2) g.lineTo(x, wave(x, lvl, amp * ampK, t + ph));
      g.lineTo(w, h);
      g.closePath();
      g.fillStyle = style;
      g.fill();
    };
    // the ghost of what was just lost: pale, draining
    if (this.ghost > this.level + 0.002) fillTo(this.ghost, pal.ghost, 0.6, 0.8);
    // the liquid: deep at the bottom, bright near the surface
    const sy = this.surfaceY(this.level);
    const grad = g.createLinearGradient(0, sy, 0, h);
    grad.addColorStop(0, pal.liquid);
    grad.addColorStop(1, pal.deep);
    if (this.level > 0.001) fillTo(this.level, grad);
    // a brighter meniscus line
    if (this.level > 0.01 && this.level < 0.995) {
      g.beginPath();
      for (let x = 0; x <= w; x += 2) { const y = wave(x, this.level, amp, t); x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.strokeStyle = pal.glow; g.lineWidth = 1.4; g.globalAlpha = 0.85; g.stroke(); g.globalAlpha = 1;
    }
    // shield: a cold film floating above the liquid
    if (this.shieldShown > 0.01 && pal.shield) {
      const top = Math.min(1, this.level + this.shieldShown);
      g.globalAlpha = 0.55;
      g.beginPath();
      g.moveTo(0, h);
      for (let x = 0; x <= w; x += 2) g.lineTo(x, wave(x, top, amp * 0.8, t + 1.3));
      for (let x = w; x >= 0; x -= 2) g.lineTo(x, wave(x, this.level, amp, t));
      g.closePath();
      g.fillStyle = pal.shield; g.fill();
      g.globalAlpha = 1;
    }
    // bubbles
    g.fillStyle = 'rgba(255,255,255,.55)';
    for (const b of this.bubbles) { g.globalAlpha = Math.min(1, b.life * 1.5) * 0.8; g.beginPath(); g.arc(b.x, b.y, b.r, 0, 7); g.fill(); }
    g.globalAlpha = 1;
    // low: the liquid throbs darker
    if (this.low && this.level > 0) {
      g.fillStyle = `rgba(0,0,0,${0.18 + 0.14 * Math.sin(performance.now() / 180)})`;
      g.fillRect(0, sy - 4, w, h);
    }
    g.restore();

    // glass: rim, a long highlight, a hit flash
    this.path(g, G, 0);
    g.lineWidth = 1.6;
    g.strokeStyle = this.flash > 0.01 ? `rgba(255, ${Math.round(120 + 100 * (1 - this.flash))}, ${Math.round(120 + 100 * (1 - this.flash))}, ${0.55 + this.flash * 0.45})` : 'rgba(235, 225, 255, .55)';
    g.stroke();
    g.beginPath();
    g.arc(cx, cy, r * 0.72, Math.PI * 1.08, Math.PI * 1.42);
    g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = 2.2; g.lineCap = 'round'; g.stroke();
    g.beginPath();
    g.moveTo(cx - neckW * 0.28, neckTop + 4); g.lineTo(cx - neckW * 0.28, cy - r * 0.95);
    g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 1.6; g.stroke();
    // cork and lip
    g.fillStyle = '#7a5638';
    g.fillRect(cx - neckW * 0.42, 1, neckW * 0.84, neckTop - 1);
    g.fillStyle = 'rgba(0,0,0,.25)';
    g.fillRect(cx - neckW * 0.42, neckTop * 0.55, neckW * 0.84, 1.2);
    g.strokeStyle = 'rgba(235, 225, 255, .6)'; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(cx - neckW / 2 - 2, neckTop); g.lineTo(cx + neckW / 2 + 2, neckTop); g.stroke();
    // the number, cut into the glass
    if (this.text) {
      g.font = `800 ${Math.round(r * 0.5)}px "Alegreya Sans", system-ui, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.75)';
      g.strokeText(this.text, cx, cy + r * 0.12);
      g.fillStyle = '#fff6ee';
      g.fillText(this.text, cx, cy + r * 0.12);
    }
  }
}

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
    const r = Math.min(w * 0.43, h * 0.33);
    const cx = w / 2, cy = h - r - 7;
    const neckW = r * 0.56, neckTop = h * 0.16;
    const a = Math.asin(Math.min(1, neckW / 2 / r));
    const joint = cy - r * Math.cos(a);
    // the fill range: from the bulb's floor to the neck's lip
    return { w, h, r, cx, cy, neckW, neckTop, joint, top: neckTop + 4, bottom: cy + r - 2.5 };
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

  /** A band of polished brass, lit from above. */
  brass(g, x, y, w, h) {
    const m = g.createLinearGradient(0, y, 0, y + h);
    m.addColorStop(0, '#fff0c4'); m.addColorStop(0.35, '#d8b06a'); m.addColorStop(0.7, '#8a6230'); m.addColorStop(1, '#4a3218');
    g.fillStyle = m;
    const rr = Math.min(h / 2, 2.5);
    g.beginPath();
    g.roundRect ? g.roundRect(x, y, w, h, rr) : g.rect(x, y, w, h);
    g.fill();
    g.strokeStyle = 'rgba(30, 18, 8, .8)'; g.lineWidth = 0.8; g.stroke();
  }

  draw() {
    const g = this.g, dpr = this.dpr;
    const G = this.geom();
    const { w, h, cx, cy, r, neckW, neckTop, joint } = G;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const pal = this.pal;
    const t = this.phase;
    const pulse = this.low ? 0.5 + 0.5 * Math.sin(performance.now() / 180) : 0;

    // an aura of the potion's own light, stronger (and throbbing) when low
    g.save();
    g.shadowColor = this.low ? `rgba(255, 40, 60, ${0.55 + pulse * 0.4})` : pal.liquid;
    g.shadowBlur = this.low ? 10 + pulse * 8 : 7 * Math.max(0.25, this.level);
    this.path(g, G, 0);
    g.fillStyle = 'rgba(10, 7, 14, .86)';
    g.fill();
    g.restore();

    g.save();
    this.path(g, G, 1.8);
    g.clip();
    // the back wall of the glass catches a little of the liquid's colour
    const back = g.createRadialGradient(cx, cy + r * 0.2, r * 0.1, cx, cy, r * 1.1);
    back.addColorStop(0, 'rgba(255,255,255,.06)'); back.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = back; g.fillRect(0, 0, w, h);

    const wave = (x, lvl, amp, ph) => this.surfaceY(lvl) + Math.sin(x * 0.28 + ph) * amp + Math.sin(x * 0.61 - ph * 1.7) * amp * 0.45;
    const amp = 0.6 + this.slosh;
    const shape = (lvl, ampK = 1, ph = 0) => {
      g.beginPath();
      g.moveTo(0, h);
      for (let x = 0; x <= w; x += 2) g.lineTo(x, wave(x, lvl, amp * ampK, t + ph));
      g.lineTo(w, h);
      g.closePath();
    };
    // the ghost of what was just lost: pale, draining
    if (this.ghost > this.level + 0.002) { shape(this.ghost, 0.6, 0.8); g.fillStyle = pal.ghost; g.fill(); }
    const sy = this.surfaceY(this.level);
    if (this.level > 0.001) {
      g.save();
      shape(this.level);
      // the liquid: bright under the surface, rich in the middle, near black at the floor
      const grad = g.createLinearGradient(0, sy, 0, G.bottom);
      grad.addColorStop(0, pal.glow);
      grad.addColorStop(0.12, pal.liquid);
      grad.addColorStop(1, pal.deep);
      g.fillStyle = grad;
      g.fill();
      g.clip();
      // a lit core, as if a candle stood behind the flask
      const core = g.createRadialGradient(cx - r * 0.15, cy + r * 0.05, 0, cx, cy, r * 0.95);
      core.addColorStop(0, 'rgba(255,255,255,.28)'); core.addColorStop(0.55, 'rgba(255,255,255,.04)'); core.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = core; g.fillRect(0, 0, w, h);
      // slow swirls in the brew
      g.globalAlpha = 0.12;
      g.strokeStyle = pal.glow; g.lineWidth = 1.2;
      for (let k = 0; k < 2; k++) {
        g.beginPath();
        for (let x = 0; x <= w; x += 3) { const y = cy + r * (0.15 + k * 0.32) + Math.sin(x * 0.18 + t * 0.35 + k * 2) * r * 0.08; x ? g.lineTo(x, y) : g.moveTo(x, y); }
        g.stroke();
      }
      g.globalAlpha = 1;
      g.restore();
    }
    // a frothy meniscus
    if (this.level > 0.01 && this.level < 0.995) {
      g.beginPath();
      for (let x = 0; x <= w; x += 2) { const y = wave(x, this.level, amp, t); x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.strokeStyle = pal.glow; g.lineWidth = 1.6; g.globalAlpha = 0.95; g.stroke();
      g.globalAlpha = 0.3; g.lineWidth = 4; g.stroke(); g.globalAlpha = 1;
    }
    // shield: a cold film floating above the liquid
    if (this.shieldShown > 0.01 && pal.shield) {
      const top = Math.min(1, this.level + this.shieldShown);
      g.globalAlpha = 0.6;
      g.beginPath();
      g.moveTo(0, h);
      for (let x = 0; x <= w; x += 2) g.lineTo(x, wave(x, top, amp * 0.8, t + 1.3));
      for (let x = w; x >= 0; x -= 2) g.lineTo(x, wave(x, this.level, amp, t));
      g.closePath();
      g.fillStyle = pal.shield; g.fill();
      g.globalAlpha = 1;
    }
    // bubbles, each with a tiny glint
    for (const b of this.bubbles) {
      const al = Math.min(1, b.life * 1.5) * 0.85;
      g.globalAlpha = al * 0.5; g.fillStyle = '#fff';
      g.beginPath(); g.arc(b.x, b.y, b.r, 0, 7); g.fill();
      g.globalAlpha = al; g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 0.6; g.stroke();
    }
    g.globalAlpha = 1;
    // low: the liquid throbs darker
    if (this.low && this.level > 0) {
      g.fillStyle = `rgba(0,0,0,${0.16 + 0.14 * pulse})`;
      g.fillRect(0, sy - 4, w, h);
    }
    // roundness: the edges of the bulb fall into shadow
    const vol = g.createRadialGradient(cx - r * 0.28, cy - r * 0.3, r * 0.35, cx, cy, r * 1.04);
    vol.addColorStop(0, 'rgba(0,0,0,0)'); vol.addColorStop(0.75, 'rgba(0,0,0,.18)'); vol.addColorStop(1, 'rgba(0,0,0,.55)');
    g.fillStyle = vol; g.fillRect(0, 0, w, h);
    // a hit: the glass flushes red for an instant
    if (this.flash > 0.01) { g.fillStyle = `rgba(255, 60, 60, ${this.flash * 0.28})`; g.fillRect(0, 0, w, h); }
    g.restore();

    // graduations etched on the right of the bulb
    g.strokeStyle = 'rgba(255, 245, 230, .32)'; g.lineWidth = 1;
    for (const f of [0.25, 0.5, 0.75]) {
      const y = this.surfaceY(f);
      const dx = Math.sqrt(Math.max(0, r * r - (y - cy) * (y - cy)));
      if (y < joint + 2) continue;
      const x1 = cx + dx - 3, x0 = x1 - (f === 0.5 ? 7 : 4);
      g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
    }

    // the glass: a dark outer line to lift it off the world, then a lit rim
    this.path(g, G, 0);
    g.lineWidth = 3.2; g.strokeStyle = 'rgba(6, 4, 9, .7)'; g.stroke();
    const rim = g.createLinearGradient(cx - r, neckTop, cx + r, cy + r);
    const fl = this.flash;
    rim.addColorStop(0, fl > 0.01 ? `rgba(255,190,190,${0.8 + fl * 0.2})` : 'rgba(255, 250, 240, .85)');
    rim.addColorStop(0.5, 'rgba(210, 195, 235, .45)');
    rim.addColorStop(1, 'rgba(120, 100, 150, .6)');
    g.lineWidth = 1.5; g.strokeStyle = rim; g.stroke();
    // reflected light low on the right, in the potion's colour
    g.beginPath();
    g.arc(cx, cy, r - 3, Math.PI * 0.08, Math.PI * 0.42);
    g.strokeStyle = pal.glow; g.globalAlpha = 0.45; g.lineWidth = 1.6; g.lineCap = 'round'; g.stroke(); g.globalAlpha = 1;
    // a window's reflection: a long curved streak and a bright fleck
    g.beginPath();
    g.arc(cx, cy, r * 0.74, Math.PI * 1.06, Math.PI * 1.38);
    g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 2.6; g.stroke();
    g.beginPath();
    g.ellipse(cx - r * 0.18, cy - r * 0.68, r * 0.07, r * 0.045, -0.5, 0, 7);
    g.fillStyle = 'rgba(255,255,255,.8)'; g.fill();
    g.beginPath();
    g.moveTo(cx - neckW * 0.26, neckTop + 5); g.lineTo(cx - neckW * 0.26, joint - 1);
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1.6; g.stroke();

    // brass: a collar where the neck meets the bulb, and a ring at the lip
    this.brass(g, cx - neckW / 2 - 2.5, joint - 3, neckW + 5, 4.5);
    this.brass(g, cx - neckW / 2 - 3, neckTop - 1.5, neckW + 6, 4);
    // the cork, rounded on top, with grain
    const cw = neckW * 0.78, ch = neckTop + 1;
    const ck = g.createLinearGradient(cx - cw / 2, 0, cx + cw / 2, 0);
    ck.addColorStop(0, '#5a3b22'); ck.addColorStop(0.35, '#a7784a'); ck.addColorStop(1, '#4a2f1a');
    g.fillStyle = ck;
    g.beginPath();
    g.roundRect ? g.roundRect(cx - cw / 2, 0.5, cw, ch, [cw * 0.35, cw * 0.35, 1, 1]) : g.rect(cx - cw / 2, 0.5, cw, ch);
    g.fill();
    g.strokeStyle = 'rgba(40, 24, 10, .55)'; g.lineWidth = 0.7;
    for (const k of [0.3, 0.62]) { g.beginPath(); g.moveTo(cx - cw / 2 + 2, ch * k + 1); g.lineTo(cx + cw / 2 - 2, ch * k + 1.6); g.stroke(); }
    // a drip of sealing wax in the potion's own colour
    const wy = neckTop + 1.5;
    const wax = g.createRadialGradient(cx - 1, wy - 1, 0.5, cx, wy, r * 0.22);
    wax.addColorStop(0, pal.glow); wax.addColorStop(0.35, pal.liquid); wax.addColorStop(1, pal.deep);
    g.fillStyle = wax;
    g.beginPath();
    g.ellipse(cx + 1, wy, r * 0.17, r * 0.12, 0, 0, 7);
    g.fill();
    g.beginPath(); g.ellipse(cx + r * 0.1, wy + r * 0.13, r * 0.045, r * 0.08, 0, 0, 7); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 0.6;
    g.beginPath(); g.ellipse(cx + 1, wy, r * 0.17, r * 0.12, 0, 0, 7); g.stroke();
    g.fillStyle = 'rgba(0,0,0,.28)';
    g.beginPath(); g.arc(cx + 1, wy, r * 0.065, 0, 7); g.fill();

    // the number, cut into the glass
    if (this.text) {
      const fs = Math.round(r * (this.text.length > 3 ? 0.42 : 0.5));
      g.font = `800 ${fs}px "Alegreya Sans", system-ui, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      const ty = cy + r * 0.14;
      g.lineJoin = 'round';
      g.lineWidth = 4; g.strokeStyle = 'rgba(8, 4, 10, .8)';
      g.strokeText(this.text, cx, ty);
      g.save();
      g.shadowColor = this.low ? 'rgba(255, 80, 90, .9)' : pal.glow; g.shadowBlur = 6;
      g.fillStyle = '#fff8ef';
      g.fillText(this.text, cx, ty);
      g.restore();
    }
  }
}

// @ts-check
// The heir's vessel: one piece of glass with two chambers, health on the left
// and AP on the right, and the XP ribbon hanging in front of it.
//
// Witches carry a squat, bulbous salve jar on iron feet; hunters a sharp,
// faceted crystal with shards at the shoulders. Each chamber keeps the old
// flask's life: the surface sloshes on a hit, a pale ghost of what was lost
// lingers and drains, bubbles rise (and the health side gurgles) as it
// refills, and a cold film of shield floats on the health. The cork is plain
// until the heir takes a calling, then it is sealed in that calling's wax.
//
// The ribbon is one strip of cloth tied at the neck, with two faces. The gold
// face fills as XP comes in. From level 5 the other face is the heir's Wrath
// (witches) or Zeal (hunters): it fills red from the knot down as they fight,
// and the more it fills the more the twisting cloth turns its red face out.
// Full, the whole ribbon shows red and smoulders; unleashed, it burns, and
// the red burns away from the tail as the mayhem runs out.
//
// A hit you take swings the ribbon out, back once, and lands it on another
// of three places across the front of the glass (never the one it is on),
// where it stays: always for a heavy hit, one time in five for a light one.
// A blow you land makes it flutter a little where it hangs, and a kill sends
// a shine down the cloth.
//
// Drawn with 2D canvas. The ribbon always sways, so it draws every frame: it
// used to draw only while the brew moved, which froze the cloth between
// bubbles and then jumped it ahead to catch up.
import { sfx } from '../audio.js';
import { drawFrost } from './frost.js';

/** @typedef {{ liquid: string, deep: string, glow: string, ghost: string, shield?: string }} Palette */

export const HP_PAL = { liquid: '#ff4f63', deep: '#5c0a18', glow: '#ffd0d6', ghost: 'rgba(255, 236, 214, .62)', shield: 'rgba(140, 236, 255, .9)' };
export const AP_PAL = {
  witch: { liquid: '#a184ff', deep: '#3a1f8a', glow: '#e3d8ff', ghost: 'rgba(230, 220, 255, .55)' },
  hunter: { liquid: '#ffb85c', deep: '#8a3e0c', glow: '#ffe8c4', ghost: 'rgba(255, 238, 210, .55)' },
};
/** Ribbon cloth per faction: the dark back of the strip, and its edge. */
const CLOTH = { witch: ['#45306e', '#9a7ad8'], hunter: ['#5a2419', '#c8704e'] };
/** Chance that a light hit taken still swings the ribbon to a new spot. */
export const SHIVER_CHANCE = 0.2;
/** How hard a blow you land flutters the ribbon where it hangs. */
export const NUDGE = 0.3;
/** The swing to a new spot: a loose spring (stiffness, damping), so the ribbon
 *  overshoots, swings back once and settles, in about a second. */
const SWING_K = 40, SWING_C = 3.6;
/** The fury face: lit cloth, deep fold and glow. Wrath and Zeal both burn red. */
const FURY_FACE = {
  witch: { lit: '#ff5a3a', deep: '#8e1018', back: '#3a1016', glow: [255, 90, 40], spark: [255, 150, 70] },
  hunter: { lit: '#ff4a4a', deep: '#86121c', back: '#3a1218', glow: [255, 70, 60], spark: [255, 226, 200] },
};
/** Seconds a kill's shine takes to run the ribbon's length. */
const GLEAM_T = 0.7;

/** One chamber's liquid: what it shows, the ghost of loss, slosh and bubbles. */
class Brew {
  /** @param {Palette} pal @param {boolean} gurgle */
  constructor(pal, gurgle) {
    this.pal = pal;
    this.gurgle = gurgle;
    this.level = 1; this.target = 1;
    this.ghost = 1; this.ghostHold = 0;
    this.shield = 0; this.shieldShown = 0;
    this.slosh = 0; this.phase = Math.random() * 6;
    /** @type {{x:number, y:number, r:number, v:number, life:number}[]} */
    this.bubbles = [];
    this.flash = 0;
    this.lastGurgle = 0;
    /** bubbles waiting for the vessel to place them */
    this.spawn = 0;
  }

  /** @returns {number} how much was lost (0 when it rose) */
  set(frac, shield = 0) {
    frac = Math.max(0, Math.min(1, frac || 0));
    const d = frac - this.target;
    let lost = 0;
    if (d < -0.005) {
      if (this.ghost < this.level) this.ghost = this.level;
      this.ghostHold = 0.45;
      this.slosh = Math.min(5, this.slosh + 1.2 + -d * 22);
      this.flash = Math.min(1, 0.35 + -d * 4);
      this.level = frac;
      lost = -d;
    } else if (d > 0.005) {
      this.spawn += Math.min(14, 2 + Math.round(d * 40));
      this.slosh = Math.min(3.5, this.slosh + 0.4 + d * 6);
      const now = performance.now();
      if (this.gurgle && d > 0.05 && now - this.lastGurgle > 700) { this.lastGurgle = now; sfx('gurgle'); }
    }
    this.target = frac;
    this.shield = Math.max(0, Math.min(1, shield));
    return lost;
  }

  get busy() {
    return Math.abs(this.level - this.target) > 0.001 || this.ghost - this.level > 0.002 || this.slosh > 0.05 || this.bubbles.length > 0 || this.spawn > 0 || this.flash > 0.01 || Math.abs(this.shieldShown - this.shield) > 0.002;
  }

  step(dt) {
    this.phase += dt * (2.2 + this.slosh * 0.8);
    this.slosh *= Math.pow(0.12, dt);
    this.flash = Math.max(0, this.flash - dt * 2.5);
    if (this.level < this.target) this.level = Math.min(this.target, this.level + Math.max(0.12, (this.target - this.level) * 3) * dt);
    if (this.ghostHold > 0) this.ghostHold -= dt;
    else if (this.ghost > this.level) this.ghost = Math.max(this.level, this.ghost - Math.max(0.08, (this.ghost - this.level) * 2.4) * dt);
    this.shieldShown += (this.shield - this.shieldShown) * Math.min(1, dt * 8);
    for (const b of this.bubbles) { b.y -= b.v * dt; b.x += Math.sin(b.y * 0.4 + b.r) * 6 * dt; b.life -= dt * 0.6; }
  }
}

export class Vessel {
  /** @param {HTMLCanvasElement} canvas @param {'witch'|'hunter'} faction */
  constructor(canvas, faction = 'witch') {
    this.c = canvas;
    this.g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    this.faction = faction;
    this.hp = new Brew(HP_PAL, true);
    this.ap = new Brew(AP_PAL[faction] || AP_PAL.witch, false);
    this.low = false;
    this.xp = 0; this.xpShown = 0;
    /** the calling's wax colour, or '' for a plain cork */
    this.wax = '';
    let spot = 2;
    try { spot = +(sessionStorage.getItem('sw.ribbon') ?? 2); } catch { /* private mode */ }
    /** where the ribbon hangs: 0 left, 1 middle, 2 right; and where it is now */
    this.spot = [0, 1, 2].includes(spot) ? spot : 2;
    this.ribX = this.spotX(this.spot);
    /** how hard the ribbon is fluttering now (0..1), and what it is rising to */
    this.flutter = 0; this.kick = 0;
    this.t = Math.random() * 10;
    /** the wave running down the cloth and its twist, as running phases, so a
     *  flutter speeds them up and slows them down without ever jumping */
    this.swayPh = Math.random() * 10; this.twistPh = this.swayPh * 0.5;
    /** how fast the ribbon is swinging across the glass (ribX's spring) */
    this.ribV = 0;
    /** the fury face: on from level 5; fill 0..1 (while burning, what is left);
     *  full and ready, or burning; and how far the twist favours the red face */
    this.fury = { on: false, fill: 0, shown: 0, full: false, burning: false, bias: 0 };
    /** sparks off a full or burning ribbon, in canvas pixels */
    /** @type {{x:number, y:number, vx:number, vy:number, life:number, r:number}[]} */
    this.sparks = [];
    /** a kill's shine running down the cloth (0..1, -1 when none), and one more
     *  waiting if kills come quicker than it runs */
    this.gleam = -1; this.gleamNext = false;
    /** stand-in for Math.random, so tests can pin the dice */
    this.rand = Math.random;
    /** rev10: the pass's chill, 0..1 */
    this.chill = 0;
    this.dirty = true;
    this.dpr = 1; this.w = 0; this.h = 0;
    this.resize();
  }

  setFaction(f) {
    if (f === this.faction) return;
    this.faction = f;
    this.ap.pal = apPal(f, this.wax);
    this.dirty = true;
  }

  resize() {
    const r = this.c.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w; this.h = h; this.dpr = dpr;
    this.c.width = w * dpr; this.c.height = h * dpr;
    this.ribX = this.spotX(this.spot);
    this.dirty = true;
  }

  /** x of a ribbon spot as a fraction of the width. */
  spotX(i) { return [0.3, 0.5, 0.7][i] ?? 0.7; }

  /**
   * New values from the snapshot, all fractions 0..1.
   * @param {number} hp @param {number} shield @param {number} ap @param {number} xp @param {string} wax
   */
  set(hp, shield, ap, xp, wax) {
    const lost = this.hp.set(hp, shield);
    this.ap.set(ap, 0);
    // a heavy blow (a sixth of the glass or more) swings the ribbon to a new
    // spot; any other hit gives it a one-in-five chance to do the same
    if (lost >= 0.16) this.flap();
    else if (lost > 0 && this.rand() < SHIVER_CHANCE) this.shiver();
    this.low = hp < 0.3;
    xp = Math.max(0, Math.min(1, xp || 0));
    if (xp !== this.xp) { this.xp = xp; this.dirty = true; }
    // the AP liquid takes the calling's colour too, once there is one
    if (wax !== this.wax) { this.wax = wax; this.ap.pal = apPal(this.faction, wax); this.dirty = true; }
  }

  /** A heavy hit: the ribbon swings out, back once, and lands on another spot. */
  flap() {
    const others = [0, 1, 2].filter((i) => i !== this.spot);
    this.spot = others[Math.floor(this.rand() * others.length)];
    try { sessionStorage.setItem('sw.ribbon', String(this.spot)); } catch { /* ignore */ }
    this.kick = 1;
  }

  /** A light hit that rolled under the chance: the same swing, unless the
   *  ribbon is still swinging, so hits in a row never stack into a stutter. */
  shiver() {
    if (this.kick > 0 || this.flutter > 0.25) return;
    this.flap();
  }

  /** A blow you land: a little flutter where it hangs. Never cuts a bigger one short. */
  flick() {
    if (this.flutter < NUDGE && this.kick < NUDGE) this.kick = NUDGE;
  }

  /**
   * The fury face, from the snapshot.
   * @param {{ on: boolean, fill: number, full: boolean, burning: boolean }} f
   */
  setFury(f) {
    const F = this.fury;
    if (f.full && !F.full) this.kick = Math.max(this.kick, 0.8);
    F.on = !!f.on; F.full = !!f.full && F.on; F.burning = !!f.burning && F.on;
    F.fill = F.on ? Math.max(0, Math.min(1, f.fill || 0)) : 0;
  }

  /** A kill: a shine runs down the ribbon. */
  shine() {
    if (this.gleam < 0) this.gleam = 0; else this.gleamNext = true;
  }

  /** @param {number} dt seconds */
  frame(dt) {
    const G = this.geom();
    // ambient: a lazy bubble now and then keeps the brew alive
    for (const [b, side] of /** @type {[Brew, number][]} */ ([[this.hp, -1], [this.ap, 1]])) {
      if (Math.random() < dt * 0.3 && b.level > 0.08) b.spawn++;
      while (b.spawn > 0) { b.spawn--; this.bubble(b, side, G); }
    }
    this.t += dt;
    this.dirty = false;
    this.hp.step(dt); this.ap.step(dt);
    for (const b of [this.hp, this.ap]) b.bubbles = b.bubbles.filter((x) => x.life > 0 && x.y > this.surfaceY(G, b.level) - 1);
    this.xpShown += (this.xp - this.xpShown) * Math.min(1, dt * 4);
    if (this.xp < this.xpShown - 0.5) this.xpShown = this.xp;
    this.stepRibbon(dt);
    this.draw(G);
  }

  /** The flutter rises fast to its kick, then dies away; the waves run on. */
  stepRibbon(dt) {
    if (this.kick > this.flutter) {
      this.flutter = Math.min(this.kick, this.flutter + dt * 8);
      if (this.flutter >= this.kick) this.kick = 0;
    } else {
      this.kick = 0;
      this.flutter = Math.max(0, this.flutter - dt * 0.9);
    }
    const f = this.flare;
    this.swayPh += dt * (1.2 + f * 9);
    this.twistPh += dt * (0.6 + f * 5);
    // the swing to its spot: a loose spring, stepped in small bits so a long frame stays steady
    const tx = this.spotX(this.spot);
    for (let left = dt; left > 1e-6; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      this.ribV += (-SWING_K * (this.ribX - tx) - SWING_C * this.ribV) * h;
      this.ribX += this.ribV * h;
    }
    if (this.ribX < 0.12 || this.ribX > 0.88) { this.ribX = Math.max(0.12, Math.min(0.88, this.ribX)); this.ribV *= -0.3; }
    // the fury face fills, and the twist turns it out as it does
    const F = this.fury;
    F.shown += (F.fill - F.shown) * Math.min(1, dt * (F.burning ? 8 : 4));
    const bias = !F.on ? 0 : F.full || F.burning ? 1.4 : 0.75 * F.shown;
    F.bias += (bias - F.bias) * Math.min(1, dt * 2.5);
    for (const sp of this.sparks) { sp.x += sp.vx * dt; sp.y += sp.vy * dt; sp.vy -= 16 * dt; sp.life -= dt * 1.5; }
    if (this.sparks.length) this.sparks = this.sparks.filter((sp) => sp.life > 0);
    if (this.gleam >= 0) {
      this.gleam += dt / GLEAM_T;
      if (this.gleam >= 1) { this.gleam = this.gleamNext ? 0 : -1; this.gleamNext = false; }
    }
  }

  /** The flutter eased, so it starts and ends without a kink. */
  get flare() {
    const x = this.flutter;
    return x * x * (3 - 2 * x);
  }

  /** @param {Brew} b @param {number} side -1 left, 1 right */
  bubble(b, side, G) {
    const { cx, wBody } = G;
    const x = cx + side * (4 + Math.random() * wBody * 0.3);
    b.bubbles.push({ x, y: G.bottom - 4 - Math.random() * 10, r: 0.9 + Math.random() * 2.2, v: 12 + Math.random() * 26, life: 1 });
  }

  geom() {
    const w = this.w, h = this.h, cx = w / 2;
    if (this.faction === 'hunter') {
      return { w, h, cx, kind: 'crystal', neckW: w * 0.26, corkTop: h * 0.02, neckTop: h * 0.115, neckBot: h * 0.2, top: h * 0.13, bottom: h * 0.95, wBody: w * 0.72 };
    }
    return { w, h, cx, kind: 'jar', neckW: w * 0.34, corkTop: h * 0.02, neckTop: h * 0.125, neckBot: h * 0.2, top: h * 0.14, bottom: h * 0.875, wBody: w * 0.92 };
  }

  surfaceY(G, level) { return G.bottom - (G.bottom - G.top) * level; }

  /** The glass's outline. */
  path(g, G) {
    const { w, h, cx, neckW, neckTop, neckBot } = G;
    const nw = neckW / 2;
    g.beginPath();
    if (G.kind === 'jar') {
      const W = G.wBody / 2, my = h * 0.56, bw = w * 0.33, by = h * 0.885;
      g.moveTo(cx - nw, neckTop);
      g.lineTo(cx - nw, neckBot);
      g.bezierCurveTo(cx - nw - w * 0.04, neckBot + h * 0.07, cx - W, my - h * 0.27, cx - W, my);
      g.bezierCurveTo(cx - W, my + h * 0.2, cx - bw - w * 0.1, by, cx - bw, by);
      g.lineTo(cx + bw, by);
      g.bezierCurveTo(cx + bw + w * 0.1, by, cx + W, my + h * 0.2, cx + W, my);
      g.bezierCurveTo(cx + W, my - h * 0.27, cx + nw + w * 0.04, neckBot + h * 0.07, cx + nw, neckBot);
      g.lineTo(cx + nw, neckTop);
    } else {
      const pts = [[-nw, neckTop], [-nw, neckBot], [-w * 0.36, h * 0.33], [-w * 0.33, h * 0.62], [-w * 0.15, h * 0.86], [0, h * 0.975], [w * 0.15, h * 0.86], [w * 0.33, h * 0.62], [w * 0.36, h * 0.33], [nw, neckBot], [nw, neckTop]];
      pts.forEach(([x, y], i) => (i ? g.lineTo(cx + x, y) : g.moveTo(cx + x, y)));
    }
    g.closePath();
  }

  /** Clip to the glass, shrunk a little, on one side of the middle wall. */
  clipChamber(g, G, side) {
    g.save();
    const k = 1 - 3.2 / G.w;
    g.translate(G.cx, G.h * 0.55); g.scale(k, 1 - 3.2 / G.h); g.translate(-G.cx, -G.h * 0.55);
    this.path(g, G);
    g.restore();
    g.clip();
    g.beginPath();
    if (side < 0) g.rect(0, 0, G.cx - 0.8, G.h); else g.rect(G.cx + 0.8, 0, G.w, G.h);
    g.clip();
  }

  /** @param {Brew} b @param {number} side */
  drawBrew(g, G, b, side) {
    const { w, h, cx } = G;
    const pal = b.pal, t = b.phase;
    g.save();
    this.clipChamber(g, G, side);
    const x0 = side < 0 ? 0 : cx, x1 = side < 0 ? cx : w;
    const amp = 0.6 + b.slosh;
    const wave = (x, lvl, a, ph) => this.surfaceY(G, lvl) + Math.sin(x * 0.28 + ph) * a + Math.sin(x * 0.61 - ph * 1.7) * a * 0.45;
    const shape = (lvl, k = 1, ph = 0) => {
      g.beginPath(); g.moveTo(x0, h);
      for (let x = x0; x <= x1; x += 2) g.lineTo(x, wave(x, lvl, amp * k, t + ph));
      g.lineTo(x1, h); g.closePath();
    };
    if (b.ghost > b.level + 0.002) { shape(b.ghost, 0.6, 0.8); g.fillStyle = pal.ghost; g.fill(); }
    const sy = this.surfaceY(G, b.level);
    if (b.level > 0.001) {
      g.save();
      shape(b.level);
      const grad = g.createLinearGradient(0, sy, 0, G.bottom);
      grad.addColorStop(0, pal.glow); grad.addColorStop(0.1, pal.liquid); grad.addColorStop(1, pal.deep);
      g.fillStyle = grad; g.fill(); g.clip();
      // candlelight from behind the glass
      const core = g.createRadialGradient(cx + side * w * 0.12, h * 0.6, 0, cx, h * 0.6, w * 0.55);
      core.addColorStop(0, 'rgba(255,240,220,.3)'); core.addColorStop(0.6, 'rgba(255,255,255,.04)'); core.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = core; g.fillRect(x0, 0, x1 - x0, h);
      // a slow roil in the brew
      g.globalAlpha = 0.14; g.strokeStyle = pal.glow; g.lineWidth = 1.3;
      for (let k = 0; k < 3; k++) {
        g.beginPath();
        for (let x = x0; x <= x1; x += 3) { const y = h * (0.45 + k * 0.15) + Math.sin(x * 0.16 + this.t * 0.5 + k * 2.1 + side) * h * 0.03; x === x0 ? g.moveTo(x, y) : g.lineTo(x, y); }
        g.stroke();
      }
      g.globalAlpha = 1;
      g.restore();
    }
    if (b.level > 0.01 && b.level < 0.995) {
      g.beginPath();
      for (let x = x0; x <= x1; x += 2) { const y = wave(x, b.level, amp, t); x === x0 ? g.moveTo(x, y) : g.lineTo(x, y); }
      g.strokeStyle = pal.glow; g.lineWidth = 1.5; g.globalAlpha = 0.95; g.stroke();
      g.globalAlpha = 0.3; g.lineWidth = 4; g.stroke(); g.globalAlpha = 1;
    }
    if (b.shieldShown > 0.01 && pal.shield) {
      const top = Math.min(1, b.level + b.shieldShown);
      g.globalAlpha = 0.6; g.beginPath(); g.moveTo(x0, h);
      for (let x = x0; x <= x1; x += 2) g.lineTo(x, wave(x, top, amp * 0.8, t + 1.3));
      for (let x = x1; x >= x0; x -= 2) g.lineTo(x, wave(x, b.level, amp, t));
      g.closePath(); g.fillStyle = pal.shield; g.fill(); g.globalAlpha = 1;
    }
    for (const p of b.bubbles) {
      const al = Math.min(1, p.life * 1.5) * 0.85;
      g.globalAlpha = al * 0.45; g.fillStyle = '#fff';
      g.beginPath(); g.arc(p.x, p.y, p.r, 0, 7); g.fill();
      g.globalAlpha = al; g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 0.6; g.stroke();
    }
    g.globalAlpha = 1;
    if (b.flash > 0.01) { g.fillStyle = `rgba(255, 60, 60, ${b.flash * 0.28})`; g.fillRect(x0, 0, x1 - x0, h); }
    g.restore();
  }

  draw(G) {
    const g = this.g, dpr = this.dpr;
    const { w, h, cx, neckW, neckTop, neckBot, corkTop } = G;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const pulse = this.low ? 0.5 + 0.5 * Math.sin(performance.now() / 180) : 0;
    const crystal = G.kind === 'crystal';

    // hunters: shards of crystal standing off the shoulders, behind the body
    if (crystal) {
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(cx + s * w * 0.3, h * 0.27); g.lineTo(cx + s * w * 0.49, h * 0.1); g.lineTo(cx + s * w * 0.4, h * 0.36); g.closePath();
        const sg = g.createLinearGradient(cx + s * w * 0.3, h * 0.3, cx + s * w * 0.49, h * 0.1);
        sg.addColorStop(0, 'rgba(200, 190, 230, .25)'); sg.addColorStop(1, 'rgba(255, 250, 240, .6)');
        g.fillStyle = sg; g.fill();
        g.strokeStyle = 'rgba(255, 245, 235, .7)'; g.lineWidth = 1; g.stroke();
        g.beginPath();
        g.moveTo(cx + s * w * 0.34, h * 0.42); g.lineTo(cx + s * w * 0.48, h * 0.34); g.lineTo(cx + s * w * 0.35, h * 0.5); g.closePath();
        g.fillStyle = 'rgba(210, 200, 240, .22)'; g.fill(); g.stroke();
      }
    } else {
      // witches: three iron feet under the jar
      g.fillStyle = '#1c1620';
      for (const fx of [-0.24, 0, 0.24]) {
        g.beginPath();
        g.moveTo(cx + w * (fx - 0.06), h * 0.875); g.lineTo(cx + w * (fx + 0.06), h * 0.875); g.lineTo(cx + w * (fx + 0.04), h * 0.975); g.lineTo(cx + w * (fx - 0.04), h * 0.975); g.closePath();
        g.fill();
        g.fillStyle = 'rgba(255, 230, 200, .18)'; g.fillRect(cx + w * (fx - 0.04), h * 0.88, w * 0.02, h * 0.08); g.fillStyle = '#1c1620';
      }
    }

    // the glass body, dark inside, with the brew's glow (red and throbbing when low)
    g.save();
    g.shadowColor = this.low ? `rgba(255, 40, 60, ${0.55 + pulse * 0.4})` : 'rgba(255, 210, 150, .35)';
    g.shadowBlur = this.low ? 10 + pulse * 8 : 8;
    this.path(g, G);
    g.fillStyle = 'rgba(12, 8, 16, .88)'; g.fill();
    g.restore();

    this.drawBrew(g, G, this.hp, -1);
    this.drawBrew(g, G, this.ap, 1);

    // low: the health side darkens with the pulse
    if (this.low && this.hp.level > 0) {
      g.save(); this.clipChamber(g, G, -1);
      g.fillStyle = `rgba(0,0,0,${0.14 + 0.14 * pulse})`; g.fillRect(0, 0, cx, h);
      g.restore();
    }

    // roundness and depth: shade the edges, lift the middle
    g.save(); this.path(g, G); g.clip();
    const vol = g.createRadialGradient(cx - w * 0.14, h * 0.42, w * 0.12, cx, h * 0.58, w * 0.56);
    vol.addColorStop(0, 'rgba(0,0,0,0)'); vol.addColorStop(0.72, 'rgba(0,0,0,.16)'); vol.addColorStop(1, 'rgba(0,0,0,.55)');
    g.fillStyle = vol; g.fillRect(0, 0, w, h);
    if (crystal) {
      // facets: pale planes and cut lines
      g.strokeStyle = 'rgba(255, 250, 240, .22)'; g.lineWidth = 0.9;
      const L = [[[-0.36, 0.33], [-0.1, 0.5]], [[-0.1, 0.5], [-0.33, 0.62]], [[-0.1, 0.5], [-0.15, 0.86]], [[0.36, 0.33], [0.12, 0.46]], [[0.12, 0.46], [0.33, 0.62]], [[0.12, 0.46], [0.15, 0.86]], [[-0.13, 0.2], [-0.1, 0.5]], [[0.13, 0.2], [0.12, 0.46]]];
      for (const [[ax, ay], [bx, by]] of L) { g.beginPath(); g.moveTo(cx + ax * w, ay * h); g.lineTo(cx + bx * w, by * h); g.stroke(); }
      g.beginPath(); g.moveTo(cx - w * 0.36, h * 0.33); g.lineTo(cx - w * 0.1, h * 0.5); g.lineTo(cx - w * 0.33, h * 0.62); g.closePath();
      g.fillStyle = 'rgba(255,255,255,.07)'; g.fill();
    }
    g.restore();

    // the wall between the chambers
    g.beginPath(); g.moveTo(cx, neckBot + 2); g.lineTo(cx, G.bottom - 1);
    g.strokeStyle = 'rgba(8, 5, 10, .75)'; g.lineWidth = 2.4; g.stroke();
    g.strokeStyle = 'rgba(255, 245, 230, .45)'; g.lineWidth = 0.9; g.stroke();

    // the glass rim: a dark line to lift it off the world, then lit edges
    this.path(g, G);
    g.lineJoin = 'round';
    g.lineWidth = 3.2; g.strokeStyle = 'rgba(6, 4, 9, .75)'; g.stroke();
    const rim = g.createLinearGradient(0, 0, w, h);
    const fl = Math.max(this.hp.flash, this.ap.flash);
    rim.addColorStop(0, fl > 0.01 ? `rgba(255,190,190,${0.8 + fl * 0.2})` : 'rgba(255, 250, 240, .9)');
    rim.addColorStop(0.5, 'rgba(215, 200, 235, .5)'); rim.addColorStop(1, 'rgba(120, 100, 150, .65)');
    g.lineWidth = 1.5; g.strokeStyle = rim; g.stroke();

    // reflections: a long window streak on the left, a fleck high up
    g.save(); this.path(g, G); g.clip();
    g.beginPath();
    if (crystal) { g.moveTo(cx - w * 0.27, h * 0.36); g.lineTo(cx - w * 0.25, h * 0.6); }
    else g.ellipse(cx, h * 0.56, w * 0.36, h * 0.27, 0, Math.PI * 1.02, Math.PI * 1.32);
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2.6; g.lineCap = 'round'; g.stroke();
    g.beginPath(); g.ellipse(cx - w * 0.15, h * 0.3, w * 0.035, h * 0.018, -0.5, 0, 7); g.fillStyle = 'rgba(255,255,255,.8)'; g.fill();
    g.restore();

    // brass: a ring at the lip and a collar where the neck meets the body
    this.brass(g, cx - neckW / 2 - 3, neckTop - 2, neckW + 6, 4.5);
    this.brass(g, cx - neckW / 2 - 2, neckBot - 3, neckW + 4, 4);

    // the cork: plain, or capped in the calling's wax
    const cw = neckW * 0.84, ch = neckTop - corkTop + 1;
    const ck = g.createLinearGradient(cx - cw / 2, 0, cx + cw / 2, 0);
    ck.addColorStop(0, '#5a3b22'); ck.addColorStop(0.35, '#b4855a'); ck.addColorStop(1, '#4a2f1a');
    g.fillStyle = ck;
    g.beginPath();
    g.roundRect ? g.roundRect(cx - cw / 2, corkTop, cw, ch, [cw * 0.3, cw * 0.3, 1, 1]) : g.rect(cx - cw / 2, corkTop, cw, ch);
    g.fill();
    if (this.wax) {
      const wy = corkTop + ch * 0.4;
      const wax = g.createRadialGradient(cx - cw * 0.15, wy - ch * 0.2, 0.5, cx, wy, cw * 0.75);
      wax.addColorStop(0, '#fff3e8'); wax.addColorStop(0.18, this.wax); wax.addColorStop(1, shade(this.wax, 0.45));
      g.fillStyle = wax;
      g.beginPath();
      g.ellipse(cx, wy, cw * 0.62, ch * 0.62, 0, Math.PI, 0);
      // drips down over the lip
      g.lineTo(cx + cw * 0.62, wy + ch * 0.35);
      g.quadraticCurveTo(cx + cw * 0.5, wy + ch * 0.9, cx + cw * 0.38, wy + ch * 0.4);
      g.lineTo(cx - cw * 0.1, wy + ch * 0.5);
      g.quadraticCurveTo(cx - cw * 0.25, wy + ch * 1.15, cx - cw * 0.4, wy + ch * 0.5);
      g.lineTo(cx - cw * 0.62, wy + ch * 0.3);
      g.closePath(); g.fill();
      g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 0.7; g.stroke();
    } else {
      g.strokeStyle = 'rgba(40, 24, 10, .55)'; g.lineWidth = 0.7;
      for (const k of [0.35, 0.68]) { g.beginPath(); g.moveTo(cx - cw / 2 + 2, corkTop + ch * k); g.lineTo(cx + cw / 2 - 2, corkTop + ch * k + 0.6); g.stroke(); }
    }

    drawFrost(g, G, (gg) => this.path(gg, G), this.chill || 0, this.t);
    this.drawRibbon(g, G);
  }

  /** rev10: the pass's chill meter, 0..1 (frost on the glass). */
  setChill(c) {
    if (Math.abs(c - (this.chill || 0)) > 0.004) { this.chill = c; this.dirty = true; }
  }

  /** The XP ribbon: tied in a bow at the neck, hanging in waves down the front. */
  drawRibbon(g, G) {
    const { w, h, cx, neckBot } = G;
    const [back, edge] = CLOTH[this.faction] || CLOTH.witch;
    const y0 = neckBot - 1, y1 = G.bottom - h * 0.05;
    const tx = this.ribX * w;
    const fl = this.flare;
    const bw = Math.max(6, w * 0.13);
    const N = 26;
    /** @type {{x:number, y:number, s:number, half:number, face:number}[]} */
    const pts = [];
    const Fy = this.fury;
    const bias = Math.max(0, Fy.bias);
    // swinging fast across the glass lifts the tail a little
    const lift = Math.min(0.12, Math.abs(this.ribV) * 0.05);
    for (let i = 0; i <= N; i++) {
      const s = i / N;
      const y = y0 + (y1 - y0) * s - lift * h * s * s;
      // hangs from the knot at the neck toward its spot, swinging more as it falls
      const ease = s * s * (3 - 2 * s);
      const sway = Math.sin(s * 7.5 - this.swayPh) * (w * 0.035 + fl * w * 0.12) * s;
      // the tail trails behind a swing
      const trail = -this.ribV * w * 0.06 * s * s;
      const x = cx + (tx - cx) * Math.min(1, ease * 1.3) + sway + trail;
      // the twist: the strip turns, narrowing to an edge and showing its other
      // face; the fuller the fury, the more of the cloth turns its red face out.
      // The face changes where face crosses 0, and the width is measured from
      // that same crossing on each face's own swing, so the strip is thinnest
      // exactly where gold turns to red (it used to narrow at tw 0 but change
      // face at tw = bias, out on the wide cloth, which was hard to read).
      const tw = Math.cos(s * 5.2 + 0.6 - this.twistPh);
      const face = tw - bias;
      const open = face > 0 ? face / Math.max(1e-6, 1 - bias) : -face / (1 + bias);
      pts.push({ x, y, s, half: bw / 2 * (0.25 + 0.75 * Math.min(1, open)), face });
    }
    // the cloth outline gets an extra point wherever the face changes, sitting at
    // the very edge-on spot, so the colour change and the pinch line up between
    // the samples too, not only to the nearest one
    /** @type {typeof pts} */
    const cloth = [];
    for (let i = 0; i <= N; i++) {
      const a = pts[i], b = pts[i + 1];
      cloth.push(a);
      if (b && (a.face > 0) !== (b.face > 0)) {
        const t = a.face / (a.face - b.face);
        const L = (/** @type {'x'|'y'|'s'} */ k) => a[k] + (b[k] - a[k]) * t;
        cloth.push({ x: L('x'), y: L('y'), s: L('s'), half: bw / 2 * 0.25, face: 0 });
      }
    }
    const M = cloth.length - 1;
    // the tail is cut in a swallowtail: the last of the cloth runs on a little
    // and a V is cut up into it (it used to be a separate chevron hung below
    // the cloth, with a point up into it, which read as a second ribbon end)
    const e = cloth[M], cut = bw * 0.45;
    const tail = [[e.x - e.half, e.y], [e.x - e.half, e.y + cut], [e.x, e.y + cut * 0.3], [e.x + e.half, e.y + cut], [e.x + e.half, e.y]];
    // shadow on the glass
    g.save();
    g.globalAlpha = 0.35; g.fillStyle = '#000';
    g.beginPath();
    cloth.forEach((p, i) => (i ? g.lineTo(p.x + 2.5 - p.half, p.y + 2) : g.moveTo(p.x + 2.5 - p.half, p.y + 2)));
    for (const [x, y] of tail.slice(1, -1)) g.lineTo(x + 2.5, y + 2);
    for (let i = M; i >= 0; i--) g.lineTo(cloth[i].x + 2.5 + cloth[i].half, cloth[i].y + 2);
    g.closePath(); g.fill();
    g.restore();
    // full or burning: the whole strip glows
    const hot = Fy.full || Fy.burning;
    const pulse = 0.5 + 0.5 * Math.sin(this.t * (Fy.burning ? 9 : 5));
    const FF = FURY_FACE[this.faction] || FURY_FACE.witch;
    if (hot) { g.save(); g.shadowColor = `rgba(${FF.glow.join(',')}, .9)`; g.shadowBlur = 5 + pulse * 7; }
    // segment by segment, so the twist can show either face of the cloth
    const fillTo = Math.round(this.xpShown * N);
    const furyTo = Math.round(Fy.shown * N);
    /** the colour of the last piece of cloth, which the swallowtail carries on */
    let tailFill = /** @type {any} */ ('');
    for (let i = 0; i < M; i++) {
      const a = cloth[i], b = cloth[i + 1];
      g.beginPath();
      g.moveTo(a.x - a.half, a.y); g.lineTo(b.x - b.half, b.y + 0.6); g.lineTo(b.x + b.half, b.y + 0.6); g.lineTo(a.x + a.half, a.y);
      g.closePath();
      // a piece never crosses a change of face, so its two ends agree (one may be the 0 at the change)
      const front = a.face + b.face > 0;
      // the gold and red fills still end on whole segments of the strip, as before
      const seg = Math.floor(a.s * N + 1e-6);
      const gold = seg < fillTo;
      const lit = 0.75 + 0.25 * Math.min(1, (Math.abs(a.face) + Math.abs(b.face)) / 2);
      if (front || !Fy.on) g.fillStyle = gold ? (front ? mix('#ffe08a', '#b07a28', 1 - lit) : '#8a5a1c') : (front ? mix(back, '#000', 1 - lit) : shade(back, 0.6));
      else if (seg < furyTo) {
        // the red face, with a flicker running down it while it smoulders or burns
        const fk = hot ? 0.18 * Math.sin(this.t * 14 - a.s * N * 0.9) : 0;
        g.fillStyle = mix(FF.lit, FF.deep, Math.max(0, Math.min(1, 1 - lit + 0.15 + fk)));
      } else g.fillStyle = shade(FF.back, 0.75 + 0.35 * lit);
      g.fill();
      tailFill = g.fillStyle;
      // a kill's shine: a soft band of light sliding from the knot to the tail
      const gl = this.glint(a.s);
      if (gl > 0.01) { g.fillStyle = `rgba(255, 246, 214, ${(gold ? 0.75 : 0.45) * gl})`; g.fill(); }
    }
    // the swallowtail, in the same colour as the cloth just above it
    g.beginPath(); tail.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
    g.fillStyle = tailFill; g.fill();
    if (hot) g.restore();
    // the burning edge where the red ends, throwing sparks
    if (Fy.on && furyTo > 0 && furyTo < N && (Fy.burning || Fy.shown > 0.05)) {
      const p = pts[furyTo];
      const rg = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, bw * 1.2);
      rg.addColorStop(0, `rgba(${FF.glow.join(',')}, ${Fy.burning ? 0.85 : 0.35})`); rg.addColorStop(1, `rgba(${FF.glow.join(',')}, 0)`);
      g.fillStyle = rg; g.beginPath(); g.arc(p.x, p.y, bw * 1.2, 0, 7); g.fill();
      if (Fy.burning && Math.random() < 0.5) this.spark(p.x, p.y);
    }
    if (Fy.full && Math.random() < 0.3) { const p = pts[1 + Math.floor(Math.random() * (N - 1))]; this.spark(p.x, p.y); }
    // the cloth's edges, running on round the swallowtail
    g.lineWidth = 0.9; g.strokeStyle = hot ? mix(edge, FF.lit, 0.6) : edge;
    g.beginPath();
    cloth.forEach((p, i) => (i ? g.lineTo(p.x - p.half, p.y) : g.moveTo(p.x - p.half, p.y)));
    for (const [x, y] of tail.slice(1, -1)) g.lineTo(x, y);
    for (let i = M; i >= 0; i--) g.lineTo(cloth[i].x + cloth[i].half, cloth[i].y);
    g.stroke();
    // the bow at the neck: two loops and a knot
    const ky = y0;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(cx, ky);
      g.bezierCurveTo(cx + s * bw * 1.6, ky - bw * 1.2, cx + s * bw * 2.3, ky + bw * 0.5, cx, ky + 0.5);
      g.fillStyle = shade(back, 1.15); g.fill(); g.strokeStyle = edge; g.stroke();
    }
    // the knot flares as a kill's shine sets off from it
    if (this.gleam >= 0 && this.gleam < 0.4) {
      const a = Math.sin((this.gleam / 0.4) * Math.PI);
      const hg = g.createRadialGradient(cx, ky, 0, cx, ky, bw * 1.6);
      hg.addColorStop(0, `rgba(255, 240, 190, ${0.7 * a})`); hg.addColorStop(1, 'rgba(255, 240, 190, 0)');
      g.fillStyle = hg; g.beginPath(); g.arc(cx, ky, bw * 1.6, 0, 7); g.fill();
    }
    const kg = g.createRadialGradient(cx - 1, ky - 1, 0.5, cx, ky, bw * 0.6);
    kg.addColorStop(0, '#fff0c4'); kg.addColorStop(0.5, '#d8b06a'); kg.addColorStop(1, '#5a3e1c');
    g.fillStyle = kg; g.beginPath(); g.arc(cx, ky, bw * 0.5, 0, 7); g.fill();
    g.strokeStyle = 'rgba(30, 18, 8, .8)'; g.lineWidth = 0.7; g.stroke();
    // sparks off a full or burning ribbon
    for (const sp of this.sparks) {
      g.globalAlpha = Math.max(0, Math.min(1, sp.life)); g.fillStyle = `rgb(${FF.spark.join(',')})`;
      g.beginPath(); g.arc(sp.x, sp.y, sp.r, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  }

  spark(x, y) {
    if (this.sparks.length > 36) return;
    this.sparks.push({ x, y, vx: (Math.random() - 0.5) * 16, vy: -10 - Math.random() * 16, life: 0.6 + Math.random() * 0.5, r: 0.5 + Math.random() * 1 });
  }

  /** How bright a kill's shine is at a point down the ribbon (0 knot, 1 tail). */
  glint(s) {
    if (this.gleam < 0) return 0;
    // the band starts above the knot and ends past the tail, so it slides in and out
    const c = -0.2 + this.gleam * 1.4, d = (s - c) / 0.16;
    return Math.exp(-d * d);
  }

  brass(g, x, y, w, h) {
    const m = g.createLinearGradient(0, y, 0, y + h);
    m.addColorStop(0, '#fff0c4'); m.addColorStop(0.35, '#d8b06a'); m.addColorStop(0.7, '#8a6230'); m.addColorStop(1, '#4a3218');
    g.fillStyle = m;
    g.beginPath();
    g.roundRect ? g.roundRect(x, y, w, h, Math.min(h / 2, 2.5)) : g.rect(x, y, w, h);
    g.fill();
    g.strokeStyle = 'rgba(30, 18, 8, .8)'; g.lineWidth = 0.8; g.stroke();
  }
}

/** The AP chamber's palette: the faction's, steeped in the calling's wax once chosen. */
function apPal(faction, wax) {
  const base = AP_PAL[faction] || AP_PAL.witch;
  if (!wax || !/^#[0-9a-f]{6}$/i.test(wax)) return base;
  return { liquid: mix(base.liquid, wax, 0.75), deep: mix(base.deep, mixHex(wax, '#000000', 0.55), 0.7), glow: mix(base.glow, '#ffffff', 0.3), ghost: base.ghost };
}
/** mix() as a #rrggbb string, so it can be mixed again. */
function mixHex(a, b, t) {
  const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16);
  const ch = (s) => Math.round(((p >> s) & 255) * (1 - t) + ((q >> s) & 255) * t).toString(16).padStart(2, '0');
  return '#' + ch(16) + ch(8) + ch(0);
}

/** Darken or lighten a #rrggbb colour by a factor. */
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${c(n >> 16)}, ${c((n >> 8) & 255)}, ${c(n & 255)})`;
}
/** Mix two #rrggbb colours: t 0 gives a, 1 gives b. */
function mix(a, b, t) {
  const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16);
  const ch = (s) => Math.round(((p >> s) & 255) * (1 - t) + ((q >> s) & 255) * t);
  return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`;
}

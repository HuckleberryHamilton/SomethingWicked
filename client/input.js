// @ts-check
// One-thumb input: a floating stick that appears wherever you press on the
// world, taps that move, target, gather or open a context menu, and a quick
// flick that dashes (or does whatever the flick is set to).
// Keyboard and mouse work too for desktop testing.
import { flickOf } from './flick.js';

const TAP_MS = 260;
const DEAD = 12;
const RADIUS = 52;

export class Input {
  /** @param {HTMLElement} surface @param {HTMLElement} stickEl */
  constructor(surface, stickEl) {
    this.surface = surface;
    this.stick = stickEl;
    this.knob = /** @type {HTMLElement} */ (stickEl.querySelector('.knob'));
    this.vec = [0, 0];
    this.active = null;
    this.keys = new Set();
    this.lastAct = 0;
    /** @type {(x:number, y:number)=>void} */ this.onTap = () => {};
    /** @type {()=>void} */ this.onTouchWorld = () => {};
    /** @type {(k:string)=>void} */ this.onKey = () => {};
    /** @type {(dir:number[], x:number, y:number)=>void} */ this.onFlick = () => {};

    surface.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.move(e), { passive: false });
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => this.up(e, true));
    window.addEventListener('keydown', (e) => {
      if (/** @type {HTMLElement} */ (e.target).tagName === 'INPUT') return;
      this.keys.add(e.key.toLowerCase());
      this.lastAct = performance.now();
      this.onKey(e.key.toLowerCase());
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => { this.keys.clear(); this.release(); });
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  down(e) {
    if (this.active) return;
    this.onTouchWorld();
    this.active = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: performance.now(), dragging: false };
    this.lastAct = performance.now();
  }

  move(e) {
    const a = this.active;
    if (!a || e.pointerId !== a.id) return;
    const dx = e.clientX - a.x0, dy = e.clientY - a.y0;
    const d = Math.hypot(dx, dy);
    if (!a.dragging && d > DEAD) {
      a.dragging = true;
      this.stick.style.left = a.x0 + 'px';
      this.stick.style.top = a.y0 + 'px';
      this.stick.classList.add('on');
    }
    if (a.dragging) {
      // the base stays where the thumb first landed, so the centre never moves
      const m = Math.min(1, d / RADIUS);
      this.vec = d > 0 ? [(dx / d) * m, (dy / d) * m] : [0, 0];
      this.knob.style.transform = `translate(${this.vec[0] * RADIUS}px, ${this.vec[1] * RADIUS}px)`;
      this.lastAct = performance.now();
      e.preventDefault();
    }
  }

  up(e, cancel = false) {
    const a = this.active;
    if (!a || e.pointerId !== a.id) return;
    const ms = performance.now() - a.t0;
    const quick = ms < TAP_MS;
    if (!a.dragging && !cancel && quick) this.onTap(a.x0, a.y0);
    else if (!a.dragging && !cancel) this.onTap(a.x0, a.y0);
    else if (a.dragging && !cancel) {
      // thrown and let go at once: a flick, not a walk
      const dir = flickOf(e.clientX - a.x0, e.clientY - a.y0, ms);
      if (dir) { this.release(); this.streak(a.x0, a.y0, dir); this.onFlick(dir, a.x0, a.y0); return; }
    }
    this.release();
  }

  /** A short streak where the thumb flicked, so you see it was read. */
  streak(x, y, dir) {
    const el = document.createElement('div');
    el.className = 'flick';
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    el.style.transform = `rotate(${Math.atan2(dir[1], dir[0])}rad)`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 400);
  }

  release() {
    this.active = null;
    this.vec = [0, 0];
    this.stick.classList.remove('on');
    this.knob.style.transform = '';
  }

  /** Stick vector in screen space (x right, y down), keyboard folded in. */
  get() {
    let [x, y] = this.vec;
    const k = this.keys;
    if (k.has('w') || k.has('arrowup')) y -= 1;
    if (k.has('s') || k.has('arrowdown')) y += 1;
    if (k.has('a') || k.has('arrowleft')) x -= 1;
    if (k.has('d') || k.has('arrowright')) x += 1;
    const m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; }
    return [x, y];
  }
}

// @ts-check
// The quick button's radial: a fan of choices above it. Slide onto one and let
// go, or let go first and tap one. Tapping anywhere else puts it away.
import { pic } from './pics.js';

/** @typedef {{ key:string, name:string, icon:string, cd?:number, ap?:number, poor?:boolean, on?:boolean, own?:string }} Choice */

const SIZE = 58;
/** Two rings: the near one takes the first four, so the names do not collide. */
const RINGS = [{ r: 112, n: 4 }, { r: 190, n: 7 }];
/**
 * More than the fan holds (an old heir knows twenty and more): a block of rows
 * above the button instead, the first of them nearest the thumb.
 */
const FAN = RINGS.reduce((n, r) => n + r.n, 0);
const CELL = { w: 68, h: 76, small: 62 };

/**
 * Where each of n choices goes, as screen points: the fan while it fits, then
 * rows that fill upward from the button, bent a little toward the thumb.
 * @param {number} n @param {{x:number, y:number}} at the button's middle
 * @param {number} W @param {number} H the screen
 */
export function layout(n, at, W, H) {
  const lim = (v, max) => Math.max(SIZE / 2 + 4, Math.min(max - SIZE / 2 - 4, v));
  /** @type {{x:number, y:number}[]} */
  const out = [];
  if (n <= FAN) {
    let left = n;
    for (const ring of RINGS) {
      const row = Math.min(left, ring.n);
      for (let i = 0; i < row; i++) {
        const ang = Math.PI * (1 + (i + 0.5) / row);
        out.push({ x: lim(at.x + Math.cos(ang) * ring.r, W), y: lim(at.y + Math.sin(ang) * ring.r, H) });
      }
      left -= row;
    }
    return out;
  }
  // as many columns as it takes to stay under the top of the screen
  const room = Math.max(1, Math.floor((at.y - 64 - 96) / CELL.h) + 1);
  const cols = Math.min(Math.floor((W - 12) / CELL.small), Math.max(5, Math.ceil(n / room)));
  const w = Math.min(CELL.w, (W - 12) / cols), rows = Math.ceil(n / cols);
  const h = Math.min(CELL.h, rows > 1 ? (at.y - 64 - 96) / (rows - 1) : CELL.h);
  const mid = Math.max(6 + (cols * w) / 2, Math.min(W - 6 - (cols * w) / 2, at.x));
  // each row starts under the thumb and works outward, so the near ones are near
  const order = Array.from({ length: cols }, (_, i) => i).sort((a, b) => Math.abs(mid + (a - (cols - 1) / 2) * w - at.x) - Math.abs(mid + (b - (cols - 1) / 2) * w - at.x));
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols), c = order[i % cols];
    out.push({ x: mid + (c - (cols - 1) / 2) * w, y: at.y - 96 - r * h });
  }
  return out;
}

export class Radial {
  constructor() {
    /** @type {HTMLElement|null} */ this.el = null;
    /** @type {(()=>Choice[])|null} */ this.source = null;
    /** @type {(key:string)=>void} */ this.pick = () => {};
    this.drawn = '';
    this.release = (/** @type {PointerEvent} */ e) => {
      const b = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-rk]');
      if (b) this.choose(/** @type {HTMLElement} */ (b));
    };
  }

  get isOpen() { return !!this.el; }

  /**
   * @param {HTMLElement} anchor @param {string} title
   * @param {()=>Choice[]} source asked again on every update, so timers run
   * @param {(key:string)=>void} pick
   */
  open(anchor, title, source, pick) {
    this.close();
    const el = document.createElement('div');
    el.id = 'radial';
    el.innerHTML = '<b class="rad-title"></b>';
    /** @type {HTMLElement} */ (el.firstChild).textContent = title;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const b = /** @type {HTMLElement} */ (e.target).closest('[data-rk]');
      if (b) this.choose(/** @type {HTMLElement} */ (b)); else this.close();
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.el = el;
    this.source = source;
    this.pick = pick;
    this.drawn = '';
    const a = anchor.getBoundingClientRect();
    this.at = { x: a.left + a.width / 2, y: a.top + a.height / 2 };
    document.getElementById('app')?.appendChild(el);
    window.addEventListener('pointerup', this.release);
    this.update();
  }

  update() {
    if (!this.el || !this.source || !this.at) return;
    const items = this.source();
    const sig = items.map((c) => c.key).join(',');
    if (sig !== this.drawn) {
      this.drawn = sig;
      this.el.querySelectorAll('[data-rk]').forEach((b) => b.remove());
      const full = items.length > FAN;
      this.el.classList.toggle('full', full);
      const at = layout(items.length, this.at, window.innerWidth, window.innerHeight);
      items.forEach((c, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.rk = c.key;
        b.style.left = at[i].x + 'px';
        b.style.top = at[i].y + 'px';
        if (c.own) b.style.setProperty('--own', c.own);
        b.classList.toggle('own', !!c.own);
        b.setAttribute('aria-label', c.name);
        b.innerHTML = `${pic(c.icon)}<small></small><i></i>`;
        /** @type {HTMLElement} */ (b.querySelector('small')).textContent = c.name;
        this.el?.appendChild(b);
      });
      const top = Math.min(...at.map((p) => p.y));
      /** @type {HTMLElement} */ (this.el.firstChild).style.top = (full ? Math.max(14, top - 62) : Math.max(60, this.at.y - 262)) + 'px';
    }
    for (const c of items) {
      const b = /** @type {HTMLElement|null} */ (this.el.querySelector(`[data-rk="${c.key}"]`));
      if (!b) continue;
      const wait = (c.cd || 0) > 0 ? String(Math.ceil(c.cd || 0)) : '';
      const tag = /** @type {HTMLElement} */ (b.querySelector('i'));
      const text = wait || (c.ap ? String(c.ap) : '');
      if (tag.textContent !== text) tag.textContent = text;
      b.classList.toggle('wait', !!wait);
      b.classList.toggle('poor', !!c.poor);
      b.classList.toggle('on', !!c.on);
    }
  }

  /** @param {HTMLElement} b */
  choose(b) {
    if (b.classList.contains('wait')) return;
    const key = /** @type {string} */ (b.dataset.rk);
    const pick = this.pick;
    this.close();
    pick(key);
  }

  close() {
    window.removeEventListener('pointerup', this.release);
    this.el?.remove();
    this.el = null;
    this.source = null;
  }
}

// @ts-check
// The quick button's radial: a fan of choices above it. Slide onto one and let
// go, or let go first and tap one. Tapping anywhere else puts it away.

/** @typedef {{ key:string, name:string, icon:string, cd?:number, ap?:number, poor?:boolean, on?:boolean }} Choice */

const SIZE = 58;
/** Two rings: the near one takes the first four, so the names do not collide. */
const RINGS = [{ r: 112, n: 4 }, { r: 190, n: 7 }];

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
    /** @type {HTMLElement} */ (el.firstChild).style.top = Math.max(60, this.at.y - 262) + 'px';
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
      let start = 0;
      for (const ring of RINGS) {
        const row = items.slice(start, start + ring.n);
        row.forEach((c, i) => {
          const ang = Math.PI * (1 + (i + 0.5) / row.length);
          const clamp = (v, max) => Math.max(SIZE / 2 + 4, Math.min(max - SIZE / 2 - 4, v));
          const b = document.createElement('button');
          b.type = 'button';
          b.dataset.rk = c.key;
          b.style.left = clamp(this.at.x + Math.cos(ang) * ring.r, window.innerWidth) + 'px';
          b.style.top = clamp(this.at.y + Math.sin(ang) * ring.r, window.innerHeight) + 'px';
          b.setAttribute('aria-label', c.name);
          b.innerHTML = `<svg><use href="#i-${c.icon}"/></svg><small></small><i></i>`;
          /** @type {HTMLElement} */ (b.querySelector('small')).textContent = c.name;
          this.el?.appendChild(b);
        });
        start += ring.n;
      }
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

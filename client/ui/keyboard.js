// @ts-check
// The in-game keyboard: a short QWERTY pad that sits under the chat log so
// the system keyboard never covers the valley. Settings can hand typing back
// to the system keyboard instead.

const ROWS = {
  abc: ['qwertyuiop', 'asdfghjkl', '⇧zxcvbnm⌫', ['123', ' ', '↵']],
  num: ['1234567890', `-/:;()&@"`, `#.,?!'_⌫`, ['abc', ' ', '↵']],
};

export class Keyboard {
  /**
   * @param {HTMLElement} host where the pad goes
   * @param {HTMLInputElement} input the field it types into
   * @param {() => void} onEnter
   */
  constructor(host, input, onEnter) {
    this.input = input;
    this.onEnter = onEnter;
    this.mode = 'abc';
    this.shift = false;
    this.el = document.createElement('div');
    this.el.id = 'kbd';
    this.el.setAttribute('aria-label', 'Keyboard');
    host.appendChild(this.el);
    // pointerdown (not click) so a fast thumb never misses, and the field keeps focus
    this.el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('button'));
      if (b) this.press(b.dataset.k || '');
    });
    this.render();
  }

  press(k) {
    const inp = this.input;
    if (k === '⇧') { this.shift = !this.shift; this.render(); return; }
    if (k === '123' || k === 'abc') { this.mode = k === '123' ? 'num' : 'abc'; this.render(); return; }
    if (k === '↵') { this.onEnter(); return; }
    const s = inp.selectionStart ?? inp.value.length, e = inp.selectionEnd ?? s;
    if (k === '⌫') {
      const from = s === e ? Math.max(0, s - 1) : s;
      inp.value = inp.value.slice(0, from) + inp.value.slice(e);
      inp.setSelectionRange(from, from);
      return;
    }
    if (inp.value.length - (e - s) >= inp.maxLength) return;
    const ch = this.shift ? k.toUpperCase() : k;
    inp.value = inp.value.slice(0, s) + ch + inp.value.slice(e);
    inp.setSelectionRange(s + 1, s + 1);
    if (this.shift) { this.shift = false; this.render(); }
  }

  render() {
    const key = (k) => {
      const label = k === ' ' ? 'space' : this.shift && k.length === 1 ? k.toUpperCase() : k;
      const cls = k === ' ' ? 'sp' : k.length > 1 || '⇧⌫↵'.includes(k) ? 'fn' : '';
      return `<button type="button" tabindex="-1" class="${cls}${k === '⇧' && this.shift ? ' on' : ''}" data-k="${k === '"' ? '&quot;' : k}">${label}</button>`;
    };
    this.el.innerHTML = ROWS[this.mode].map((r) => `<div>${(Array.isArray(r) ? r : [...r]).map(key).join('')}</div>`).join('');
  }
}

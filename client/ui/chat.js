// @ts-check
// The chat panel: a few faint lines bottom-left that fade on their own, a
// bubble to open it, channels (Say: whoever is near, Kin: your whole side,
// Party, Valley: everyone on both sides), and a log of the last hundred lines while it is open. Tapping a
// name in the open log offers to mute that House; muted Houses' lines never
// show (Menu > Options lists them, to unmute).
import { esc } from './hud.js';
import { sfx } from '../audio.js';
import { Keyboard } from './keyboard.js';
import { Mutes } from '../mute.js';

const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
const CH_LABEL = { say: 'say', kin: 'kin', party: 'party', valley: 'valley' };

export class Chat {
  /** @param {any} app */
  constructor(app) {
    this.app = app;
    this.root = $('chat');
    this.log = $('chat-log');
    this.input = /** @type {HTMLInputElement} */ ($('chat-in'));
    this.dot = $('chat-dot');
    this.ch = 'say';
    /** @type {{html:string, house:string|null}[]} */
    this.lines = [];
    this.mutes = new Mutes();
    // a small bar above the input: "Mute House X?"
    this.bar = document.createElement('div');
    this.bar.id = 'chat-mute';
    this.bar.hidden = true;
    this.root.insertBefore(this.bar, $('chat-form'));
    this.bar.addEventListener('click', (e) => {
      const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('button'));
      if (!b) return;
      if (b.dataset.a === 'mute' && this.barHouse) this.mute(this.barHouse);
      this.hideBar();
    });
    this.log.addEventListener('click', (e) => {
      if (!this.open) return;
      const who = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('.who'));
      if (who && who.dataset.h) this.offerMute(who.dataset.h);
    });
    $('chat-btn').addEventListener('click', (e) => { e.stopPropagation(); this.toggle(); });
    $('chat-form').addEventListener('submit', (e) => { e.preventDefault(); this.send(); });
    this.root.querySelectorAll('.chans button').forEach((b) => b.addEventListener('click', () => this.channel(/** @type {HTMLElement} */ (b).dataset.ch || 'say')));
    this.input.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.toggle(false); e.stopPropagation(); });
    this.kbd = new Keyboard(this.root, this.input, () => this.send());
    this.useKeyboard();
    // the stick and taps must not fire through the open panel
    this.root.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  /** Game keyboard (default) or the system one, from settings. */
  useKeyboard() {
    const game = this.app.settings.kbd !== 'system';
    this.root.classList.toggle('gamekbd', game);
    // inputmode none keeps the phone's keyboard down; a real keyboard still types
    this.input.inputMode = game ? 'none' : 'text';
  }

  get open() { return this.root.classList.contains('open'); }

  toggle(on = !this.open) {
    this.root.classList.toggle('open', on);
    this.root.classList.toggle('min', !on);
    this.dot.hidden = true;
    if (on) { this.app.tut?.note('chat-open'); this.render(true); setTimeout(() => this.input.focus(), 30); this.log.scrollTop = this.log.scrollHeight; }
    else { this.input.blur(); this.hideBar(); }
  }

  channel(ch) {
    this.ch = ch;
    this.root.querySelectorAll('.chans button').forEach((b) => b.classList.toggle('on', /** @type {HTMLElement} */ (b).dataset.ch === ch));
    this.input.placeholder = ch === 'say' ? 'Say something to those near you…' : ch === 'kin' ? 'Speak to all your kin…' : ch === 'valley' ? 'Call to the whole valley…' : 'Speak to your party…';
    this.input.focus();
  }

  send() {
    const msg = this.input.value.trim();
    if (!msg) { this.toggle(false); return; }
    this.app.send({ t: 'chat', id: this.app.reqId++, ch: this.ch, msg });
    this.input.value = '';
  }

  /** A line arrived from the sim. */
  onChat(ev) {
    const mine = ev.fid === this.app.you;
    const house = !mine && typeof ev.house === 'string' ? ev.house : null;
    if (house && this.mutes.has(house)) return;
    const foe = ev.fac && ev.fac !== this.app.faction;
    const cls = foe ? 'foe' : ev.ch;
    const name = house ? `<b class="who" data-h="${esc(house)}" title="House ${esc(house)}">${esc(ev.from)}</b>` : `<b>${esc(ev.from)}</b>`;
    const html = `<span class="ch">${CH_LABEL[ev.ch] || ''}</span>${name}: ${esc(ev.msg)}`;
    this.push(`<div class="${cls}">${html}</div>`, house);
    if (!mine) sfx('chat');
    if (!this.open && !mine) { this.dot.hidden = false; this.app.tut?.note('chat-in'); }
  }

  /** A quiet system line (delves opening, someone joining). */
  system(text) { this.push(`<div class="sys">${esc(text)}</div>`); }

  /** @param {string} html @param {string|null} [house] who said it, so a mute can take it back out */
  push(html, house = null) {
    this.lines.push({ html, house });
    if (this.lines.length > 100) this.lines.shift();
    if (this.app.settings.chat === false && !this.open) return;
    const d = document.createElement('div');
    d.innerHTML = html;
    const el = /** @type {HTMLElement} */ (d.firstChild);
    this.log.appendChild(el);
    if (this.open) this.log.scrollTop = this.log.scrollHeight;
    else while (this.log.children.length > 5) this.log.firstChild?.remove();
  }

  render(full) {
    if (!full) return;
    this.log.innerHTML = this.lines.map((l) => l.html).join('');
  }

  /** @param {string} house */
  offerMute(house) {
    this.barHouse = house;
    this.bar.innerHTML = `<span>Hide chat from House ${esc(house)}?</span><button type="button" data-a="mute">Mute</button><button type="button" data-a="cancel">Cancel</button>`;
    this.bar.hidden = false;
  }

  hideBar() { this.bar.hidden = true; this.barHouse = null; }

  /** Hide a House's chat on this device, including what is already shown. @param {string} house */
  mute(house) {
    this.mutes.add(house);
    this.lines = this.lines.filter((l) => l.house !== house);
    for (const el of [...this.log.querySelectorAll('.who')]) {
      if (/** @type {HTMLElement} */ (el).dataset.h === house) el.closest('#chat-log > div')?.remove();
    }
    this.system(`House ${house} is muted. Unmute in Menu, Options.`);
  }

  /** @param {string} house */
  unmute(house) {
    this.mutes.remove(house);
    this.system(`House ${house} is unmuted.`);
  }
}

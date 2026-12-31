// @ts-check
// First-run coaching: one small banner at a time, each shown when it becomes
// relevant and retired the moment the player does the thing. Progress is kept
// per device, so a returning player never sees it twice. Tap a hint to skip it.
import { store } from '../store.js';
import { hinterlandAt } from '../../shared/shape.js';
import { AFFINITIES, affinityKeys } from '../../shared/data/progression.js';

/**
 * @typedef {{ id: string, text: string|((t:Tutorial)=>string), min?: number, show: (s:any, inv:any, t:Tutorial)=>boolean, done: (s:any, inv:any, t:Tutorial)=>boolean }} Step
 */

/** @type {Step[]} */
const STEPS = [
  { id: 'move', text: 'Drag anywhere to walk, or tap the ground. Flick and let go to dash.',
    show: () => true, done: (s, _i, t) => t.travelled(s) > 6 },
  { id: 'fight', text: 'Walk toward a monster. You fight on your own once it is in sight.',
    show: (s, _i, t) => t.travelled(s) > 6, done: (s, _i, t) => t.seen.has('target') || s.me.tgt != null },
  { id: 'loot', text: 'Loot drops where monsters fall. Walk over it, then open Bag to equip gear.',
    show: (_s, _i, t) => t.seen.has('target'), done: (_s, _i, t) => t.seen.has('bag') },
  { id: 'boon', text: 'Level up! Tap "Boon ready" to pick a boon. It lasts as long as this heir does.',
    show: (s, _i, t) => s.me.pb > 0 && t.seen.has('target') && s.me.tgt == null, done: (s) => s.me.pb === 0 },
  { id: 'errand', text: 'Errands fit your level and pay XP and gold. Open Errands and take one from the board.',
    show: (s, inv, t) => s.me.l >= 2 && t.seen.has('target') && (inv?.quests?.offers?.length || 0) > 0 && !(inv?.quests?.active?.length), done: (_s, inv, t) => (inv?.quests?.active?.length || 0) > 0 || t.seen.has('quest') },
  { id: 'waystone', text: 'A waystone. Your House remembers every one it finds. Tap it, or the button, to travel between them.',
    show: (s, inv) => s.me.way >= 0 && (inv?.ways?.length || 0) > 1, done: (s, _i, t) => s.me.tr || t.seen.has('map') },
  { id: 'camp', text: 'A hinterland camp. It banks your bag and heals you like home, and you can craft here.',
    show: (s) => s.me.camp, done: (s) => !s.me.camp },
  { id: 'lair', text: 'A lair! Rouse it with the button: two waves, then its keeper, then a chest. Only you and your party can fight it.',
    show: (s) => s.me.lair >= 0, done: (s, _i, t) => s.me.lair < 0 || t.seen.has('lair') },
  { id: 'home', text: 'Your hovel is safe ground. Loot banks on arrival. Craft gear and upgrade your home in House.',
    show: (s, _i, t) => s.me.rel === 0 && t.seen.has('left-home'), done: (_s, _i, t) => t.seen.has('sheet') },
  { id: 'frontier', text: 'The frontier: if you fall here you drop your bag and wake up wounded. Heirs are not lost.',
    show: (s) => s.me.rel === 1, done: (s) => s.me.rel !== 1 },
  { id: 'hinterland', text: 'Your hinterland: warded country off your frontier. No enemy can follow you in. Falling here costs only your bag.',
    show: (s, _i, t) => s.me.rel === 1 && hinterlandAt(s.me.x, s.me.z) === t.faction, done: (s, _i, t) => s.me.rel !== 1 || hinterlandAt(s.me.x, s.me.z) !== t.faction },
  { id: 'contested', text: 'Contested ground. Death here is permanent, so the next heir takes the name. Retreat any time.',
    show: (s) => s.me.rel >= 2, done: (s) => s.me.rel < 2 },
  { id: 'ap', text: 'Abilities spend AP (the right-hand vial). It refills over time and with every blow you land.',
    show: (s) => s.me.ap < 40 && s.me.tgt != null, done: (s) => s.me.ap >= 90 },
  { id: 'calling', text: (t) => `Level 3: choose a calling. ${affinityKeys(t.faction).map((k) => AFFINITIES[k].name).join(', ')}: each adds three abilities and a gift.`,
    show: (s) => !!s.me.affOffer, done: (s) => !s.me.affOffer },
  { id: 'delve', text: 'A delve! It opens for a while, then collapses. Go in with the button: rooms of monsters, a keeper, a chest, a portal home.',
    show: (s) => s.me.dv >= 0, done: (s) => !!s.me.dl || s.me.dv < 0 },
  { id: 'river', text: 'Wading slows you down. The road crosses every river on a bridge.',
    show: (s) => !!s.me.wd, done: (s) => !s.me.wd },
  { id: 'chat', text: 'Tap the bubble bottom-left to talk: Say reaches those near you, Kin your whole side.',
    show: (_s, _i, t) => t.seen.has('chat-in'), done: (_s, _i, t) => t.seen.has('chat-open') },
];

/** How long a hint stays up before it retires itself (ms). */
const HOLD = 14000;

export class Tutorial {
  constructor() {
    /** @type {Set<string>} */
    this.finished = new Set(store.get('tutorial', []));
    /** @type {Set<string>} things that have happened this session */
    this.seen = new Set();
    this.start = null;
    this.faction = 'witch';
    this.cur = /** @type {Step|null} */ (null);
    /** when the current hint went up; hints retire on their own after HOLD ms */
    this.shownAt = 0;
    this.el = /** @type {HTMLElement|null} */ (document.getElementById('coach'));
    this.el?.addEventListener('click', () => this.cur && this.finish(this.cur));
  }

  /** @param {any} s */
  travelled(s) {
    if (!this.start) this.start = { x: s.me.x, z: s.me.z };
    return Math.hypot(s.me.x - this.start.x, s.me.z - this.start.z);
  }

  /** Mark something as having happened ('bag', 'sheet', 'target'). */
  note(k) { this.seen.add(k); }

  /** @param {Step} st */
  finish(st) {
    this.finished.add(st.id);
    store.set('tutorial', [...this.finished]);
    if (this.cur === st) this.hide();
  }

  hide() { this.cur = null; if (this.el) this.el.hidden = true; }

  /** @param {any} s snapshot @param {any} inv */
  update(s, inv) {
    if (!this.el || s.me.dead) return;
    if (this.finished.size >= STEPS.length) return;
    this.travelled(s);
    if (s.me.rel > 0) this.seen.add('left-home');
    if (s.me.tgt != null) this.seen.add('target');
    if (this.cur) {
      if (this.cur.done(s, inv, this)) this.finish(this.cur);
      else if (!this.cur.show(s, inv, this) && this.cur.id !== 'move') this.hide();
      // a hint has had its say: retire it so it does not sit on the rail all session
      else if (this.cur.id !== 'move' && performance.now() - this.shownAt > HOLD) this.finish(this.cur);
      else return;
    }
    const next = STEPS.find((st) => !this.finished.has(st.id) && st.show(s, inv, this));
    if (!next) return;
    this.cur = next;
    this.shownAt = performance.now();
    this.el.textContent = typeof next.text === 'function' ? next.text(this) : next.text;
    this.el.hidden = false;
  }
}

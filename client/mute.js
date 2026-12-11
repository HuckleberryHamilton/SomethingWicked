// @ts-check
// Chat mutes, kept on this device. Muting hides a House's chat for you only;
// nobody else is told. Keyed by House name, because an heir's name changes
// when they die and the House goes on.
import { store } from './store.js';

const KEY = 'muted';
const MAX = 300;

export class Mutes {
  constructor() {
    const v = store.get(KEY, []);
    /** @type {Set<string>} */
    this.houses = new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x).slice(-MAX) : []);
  }

  /** @param {any} house */
  has(house) { return typeof house === 'string' && this.houses.has(house); }

  /** @param {string} house */
  add(house) {
    if (typeof house !== 'string' || !house) return;
    this.houses.delete(house);
    this.houses.add(house);
    while (this.houses.size > MAX) this.houses.delete(/** @type {string} */ (this.houses.values().next().value));
    this.save();
  }

  /** @param {string} house */
  remove(house) { if (this.houses.delete(house)) this.save(); }

  list() { return [...this.houses].sort((a, b) => a.localeCompare(b)); }

  save() { store.set(KEY, [...this.houses]); }
}

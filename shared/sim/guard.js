// @ts-check
// Small checks for values that arrive from a client. Plain objects keep
// prototype names like "constructor" and "__proto__", so a key typed by a
// client must be looked up as the table's own property, never with t[k].

/**
 * The table's own entry for a client key, or undefined.
 * @template T
 * @param {Record<string, T>} table
 * @param {any} key
 * @returns {T | undefined}
 */
export function own(table, key) {
  return typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined;
}

/** The gear slots an heir has. */
export const EQUIP_SLOTS = ['weapon', 'armor', 'trinket', 'hat', 'boots'];

/** A finite number, or the fallback. @param {any} v @param {number} [fallback] */
export const finite = (v, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

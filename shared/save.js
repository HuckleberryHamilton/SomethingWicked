// @ts-check
// Bringing old saves up to date. Every House and heir read from storage goes
// through here (Sim.addHouse and Sim.restoreHeirState), so a save written by
// any earlier version of the game loads into this one.
//
// The rules for anyone changing game content (items, decor, resources,
// monsters, delves, boons):
//   - Adding something new is always safe.
//   - Renaming a key: add `old: 'new'` to RENAMED below. Saved gear, decor,
//     resources, errands and an heir's boons then follow the new name. Never
//     reuse an old key.
//   - Removing something: a save that still holds it keeps it in the House's
//     `lost` box instead of losing it, and it comes back by itself if a later
//     version adds a RENAMED line for it or brings the key back.
// test/saves.test.js fails if a key that a save can hold disappears
// without a RENAMED line, so a content change cannot quietly drop gear.
// SAVE_FORMAT (shared/constants.js) is for changes these rules cannot cover;
// bump it only together with a migration in server/store.js.
import { ITEMS, DECOR, RESOURCES } from './data/items.js';
import { MONSTERS } from './data/monsters.js';
import { DELVE_KINDS } from './delves.js';
import { BOONS } from './data/progression.js';
import { EQUIP_SLOTS } from './sim/guard.js';
import { inCaveSpace, caveOf, caveWalkable } from './caves.js';

/** Keys that were renamed, old -> new, per kind of content. */
export const RENAMED = {
  /** @type {Record<string,string>} */ items: {},
  /** @type {Record<string,string>} */ decor: {},
  /** @type {Record<string,string>} */ resources: {},
  /** @type {Record<string,string>} */ monsters: {},
  /** @type {Record<string,string>} */ delves: {},
  // the Purifier's boon Zeal shared its name with the hunters' Zeal ribbon
  /** @type {Record<string,string>} */ boons: { zeal: 'fervor' },
};

const own = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
const TABLES = { items: ITEMS, decor: DECOR, resources: RESOURCES, monsters: MONSTERS, delves: DELVE_KINDS, boons: BOONS };

/**
 * The key as this version knows it (following renames), or null if it is gone.
 * @param {'items'|'decor'|'resources'|'monsters'|'delves'|'boons'} kind @param {any} k
 */
export function currentKey(kind, k, renamed = RENAMED) {
  const table = TABLES[kind], map = renamed[kind] || {};
  for (let i = 0; i < 12 && typeof k === 'string'; i++) {
    if (own(table, k)) return k;
    if (!own(map, k)) return null;
    k = map[k];
  }
  return null;
}

/** Something that looks like a saved item (an object with a string key), known to this version or not. */
const itemLike = (it) => !!it && typeof it === 'object' && !Array.isArray(it) && typeof it.k === 'string';

/** The item with its key brought up to date, or null if this version has no such item. */
function liveItem(it) {
  if (!itemLike(it)) return null;
  const k = currentKey('items', it.k);
  if (!k) return null;
  if (k !== it.k) it.k = k;
  return it;
}

/** The House's box for saved things this version no longer knows. */
function lostBox(house) {
  const L = (house.lost && typeof house.lost === 'object') ? house.lost : {};
  L.items = Array.isArray(L.items) ? L.items : [];
  L.decor = L.decor && typeof L.decor === 'object' ? L.decor : {};
  L.res = L.res && typeof L.res === 'object' ? L.res : {};
  house.lost = L;
  return L;
}

/** Keep the known items of a list (renamed ones updated); unknown ones go to `lost`, junk is dropped. */
function sortItems(list, lost) {
  const out = [];
  for (const it of Array.isArray(list) ? list : []) {
    const live = liveItem(it);
    if (live) out.push(live);
    else if (itemLike(it) && lost) lost.items.push(it);
  }
  return out;
}

/** Counts keyed by content (resources, decor): renamed keys merge into the new one, unknown keys go to `lost`. */
function sortCounts(kind, counts, lostCounts) {
  /** @type {Record<string, number>} */
  const out = {};
  if (!counts || typeof counts !== 'object') return out;
  for (const [k, n] of Object.entries(counts)) {
    if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) continue;
    const key = currentKey(kind, k);
    if (key) out[key] = (out[key] || 0) + n;
    else if (lostCounts) lostCounts[k] = (lostCounts[k] || 0) + n;
  }
  return out;
}

/** Take back anything in `lost` that this version knows again. */
function recover(house) {
  if (!house.lost) return;
  const L = lostBox(house);
  const still = [];
  for (const it of L.items) (liveItem(it) ? house.stash.items : still).push(it);
  L.items = still;
  for (const [kind, from, to] of /** @type {const} */ ([['decor', 'decor', house.stash.decor], ['resources', 'res', house.stash.res]])) {
    for (const [k, n] of Object.entries(L[from])) {
      const key = currentKey(kind, k);
      if (!key) continue;
      to[key] = (to[key] || 0) + n;
      delete L[from][k];
    }
  }
  if (!L.items.length && !Object.keys(L.decor).length && !Object.keys(L.res).length) delete house.lost;
}

/**
 * Bring a saved House up to date, in place. Unknown things are moved to
 * `house.lost`, never thrown away.
 */
export function upgradeHouse(house) {
  const lost = lostBox(house);
  const stash = house.stash;
  stash.items = sortItems(stash.items, lost);
  stash.res = sortCounts('resources', stash.res, lost.res);
  stash.decor = sortCounts('decor', stash.decor, lost.decor);
  if (house.home && Array.isArray(house.home.decor)) {
    house.home.decor = house.home.decor.filter((d) => {
      if (!d || typeof d !== 'object') return false;
      const k = currentKey('decor', d.k);
      if (k) { d.k = k; return true; }
      // a placed piece this version does not know goes back to the box
      if (typeof d.k === 'string') lost.decor[d.k] = (lost.decor[d.k] || 0) + 1;
      return false;
    });
  }
  if (house.heirloom && typeof house.heirloom === 'object') {
    for (const slot of Object.keys(house.heirloom)) {
      const it = house.heirloom[slot];
      if (!it) continue;
      if (!liveItem(it)) { if (itemLike(it)) lost.items.push(it); house.heirloom[slot] = null; }
    }
  }
  recover(house);
  return house;
}

/** An errand whose monster, resource or delve this version knows. */
function errandOk(q) {
  if (!q || typeof q !== 'object') return false;
  if (q.type != null) { const k = currentKey('monsters', q.type); if (!k) return false; q.type = k; }
  if (q.res != null) { const k = currentKey('resources', q.res); if (!k) return false; q.res = k; }
  if (q.dkind != null) { const k = currentKey('delves', q.dkind); if (!k) return false; q.dkind = k; }
  return true;
}

/**
 * Bring a saved heir up to date, in place. Gear and bag items this version
 * does not know go to the House's `lost` box (when a House is given).
 * @param {any} st @param {any} [house] @param {readonly string[]} [slots]
 */
export function upgradeHeir(st, house = null, slots = EQUIP_SLOTS) {
  const lost = house ? lostBox(house) : null;
  if (st.bag && typeof st.bag === 'object') {
    st.bag.items = sortItems(st.bag.items, lost);
    st.bag.res = sortCounts('resources', st.bag.res, lost?.res);
  }
  if (st.equip && typeof st.equip === 'object') {
    for (const k of Object.keys(st.equip)) if (!slots.includes(k)) delete st.equip[k];
    for (const k of slots) {
      const it = st.equip[k];
      if (!it) { st.equip[k] = null; continue; }
      if (!liveItem(it)) { if (itemLike(it) && lost) lost.items.push(it); st.equip[k] = null; }
    }
  }
  if (st.quests && typeof st.quests === 'object') {
    st.quests.active = (Array.isArray(st.quests.active) ? st.quests.active : []).filter(errandOk);
    st.quests.offers = (Array.isArray(st.quests.offers) ? st.quests.offers : []).filter(errandOk);
  }
  if (house && house.lost && !house.lost.items.length && !Object.keys(house.lost.decor).length && !Object.keys(house.lost.res).length) delete house.lost;
  return st;
}

/**
 * Boons this version knows. A boon that is gone is handed back as a pending
 * choice, so the heir picks again instead of losing the level's reward.
 * @returns {{boons: Record<string, number>, refund: number}}
 */
export function sortBoons(boons) {
  /** @type {Record<string, number>} */
  const out = {};
  let refund = 0;
  for (const [k, n] of Object.entries(boons && typeof boons === 'object' ? boons : {})) {
    if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) continue;
    const now = currentKey('boons', k);
    if (now) out[now] = (out[now] || 0) + n;
    else refund += Math.round(n);
  }
  return { boons: out, refund };
}

/** Every content key a save can hold: what test/fixtures/save-keys.json froze. */
export function saveKeys() {
  return {
    items: Object.keys(ITEMS).sort(),
    decor: Object.keys(DECOR).sort(),
    resources: Object.keys(RESOURCES).sort(),
    monsters: Object.keys(MONSTERS).sort(),
    delves: Object.keys(DELVE_KINDS).sort(),
    boons: Object.keys(BOONS).sort(),
  };
}

/**
 * rev10: an heir saved below in the Deeps. Their spot is kept while it is
 * still cave floor they may stand on, in the network the save names (key
 * `cave`, a network id); otherwise (the layout changed, the seal moved, the
 * network is gone) they wake in the valley just outside the mouth they would
 * use: their own side's home mouth, or the flank mouth for the other side.
 * A save from before the Deeps has no cave spot and is left as it is.
 * @param {any} st heir state @param {any[]} nets world.caves @param {string|null} faction
 */
export function placeBelow(st, nets, faction) {
  if (!st || typeof st !== 'object') return st;
  const cave = typeof st.cave === 'string' ? st.cave : null;
  delete st.cave;
  if (!Number.isFinite(st.x) || !Number.isFinite(st.z) || !inCaveSpace(st.x)) return st;
  const net = (nets || []).find((n) => n.id === cave) || caveOf(nets || [], st.x);
  if (!net) { delete st.x; delete st.z; return st; }
  const sx = st.x - net.dx, r = 0.45;
  const ok = caveOf(nets, st.x) === net && [[-r, -r], [r, -r], [-r, r], [r, r]].every(([a, b]) => caveWalkable(net, sx + a, st.z + b, faction));
  if (ok) return st;
  const m = net.mouths.find((x) => x.kind === (faction === net.owner ? 'home' : 'contested')) || net.mouths[0];
  st.x = m.x + (net.side < 0 ? 1.8 : -1.8);
  st.z = m.z;
  return st;
}

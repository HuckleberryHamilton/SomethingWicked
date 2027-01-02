// @ts-check
// Items, loot, gathering, banking, crafting, home building, boons and perks.
import { DT, BAG_SLOTS } from '../constants.js';
import { ITEMS, QUALITY, RESOURCES, TIER_CAP, recipeById, recipeAllowed, DECOR, HOME_TIERS, decorRot, warmthBonus, salvageValue, lootable, trophyOf, itemName } from '../data/items.js';
import { MONSTERS } from '../data/monsters.js';
import { BOONS, PERKS, AFFINITIES, gatherTime, gatherBoon } from '../data/progression.js';
import { PLOT_W, PLOT_D } from '../world.js';
import { recalc, heal, loadoutOf, spareAbilities } from './combat.js';
import * as quests from './quests.js';
import * as daily from './daily.js';
import { omenIs, OMEN_K } from './omens.js';
import { own, EQUIP_SLOTS, finite } from './guard.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Haven or a hinterland camp: where the stash and workbench are in reach. */
export const atHome = (p) => p.rel === 0 || !!p.atCamp;

export function makeItem(sim, k, il, q) {
  return { u: sim.id(), k, il: Math.max(1, Math.round(il)), q };
}

export const bagCap = (p) => BAG_SLOTS + 4 * (p.house.perks.deep_pockets || 0);

function rollQuality(sim, floor = 0) {
  const r = sim.rng.next();
  const q = r < 0.58 ? 0 : r < 0.87 ? 1 : r < 0.975 ? 2 : 3;
  return Math.max(floor, q);
}

const tierFor = (lvl) => (lvl <= TIER_CAP[1] ? 1 : lvl <= TIER_CAP[2] ? 2 : 3);

function randomGear(sim, faction, level, qFloor = 0) {
  const tier = tierFor(level);
  const pool = Object.entries(ITEMS).filter(([, d]) => lootable(d) && (!d.fac || d.fac === faction) && d.tier <= tier && d.tier >= tier - 1);
  const [k] = sim.rng.pick(pool);
  return makeItem(sim, k, level, rollQuality(sim, qFloor));
}

/** Put an item in the bag; salvage it on the spot if the bag is full. */
function addToBag(sim, p, it) {
  if (p.bag.items.length >= bagCap(p)) {
    const g = salvageValue(it);
    p.bag.gold += g;
    sim.toast(p, `Bag full: salvaged ${ITEMS[it.k].name} for ${g} gold`, 'warn');
    return false;
  }
  p.bag.items.push(it);
  p.invDirty = true;
  return true;
}

/**
 * What a monster carried falls to the ground where it died, as a pile of
 * loot. For a while only the heir who earned it (and their party) may take
 * it; after that it is anyone's, until it fades.
 */
export function monsterLoot(sim, p, m) {
  const d = MONSTERS[m.type];
  const scav = 1 + 0.3 * (p.boons.scavenger || 0);
  // rev16 omen, Blood Moon: monsters carry more gold
  const gold = Math.round(sim.rng.int(d.gold[0], d.gold[1]) * (1 + 0.12 * m.level) * scav * (omenIs(sim, 'bloodmoon') ? OMEN_K.bloodGold : 1));
  /** @type {Record<string, number>} */
  const res = {};
  for (const [k, [a, b]] of Object.entries(d.drops)) {
    const n = Math.round(sim.rng.int(a, b) * scav);
    if (n > 0) res[k] = n;
  }
  const items = [];
  if (m.boss) {
    items.push(randomGear(sim, p.faction, 25, 2), randomGear(sim, p.faction, 25, 1));
    const house = p.house;
    house.stash.decor.mother_eye = (house.stash.decor.mother_eye || 0) + 1;
    sim.toast(p, "The Mother's Eye is sent to your home", 'good');
  } else if (m.elite) {
    if (sim.rng.chance(0.4)) items.push(randomGear(sim, p.faction, m.level, 1));
  } else if (sim.rng.chance(m.level >= 14 ? 0.08 : 0.06)) {
    items.push(randomGear(sim, p.faction, m.level));
  }
  dropLoot(sim, p, m, { gold, res, items, draughts: 0 });
}

/** Piles of loot on the ground: what each kind is, for the client (the pile's second number). */
export const PILE = { CACHE: 0, KILL: 1, DROP: 2 };
/** Seconds a monster's loot is kept for the heir who earned it, and how long it lies before it fades. */
export const LOOT_KEEP = 60;
export const LOOT_TTL = 180;
/** Seconds gear dropped by a player lies on the ground before it fades. */
export const DROP_TTL = 300;
/** How close you walk to a pile to scoop it up. */
export const PILE_R = 2;
/** How close you stand to take a pile by tapping it. */
export const TAKE_R = 2.6;

const emptyLoot = (L) => !L.gold && !L.items.length && !L.draughts && !Object.values(L.res).some((n) => n > 0);

/** Drop a kill's loot, or add it to the heir's own pile of kill loot close by. */
function dropLoot(sim, p, m, loot) {
  if (emptyLoot(loot)) return;
  for (const c of sim.caches) {
    if (c.kind !== PILE.KILL || c.owner !== p.id || !sim.ents.has(c.id) || Math.hypot(c.x - m.x, c.z - m.z) > 3 || c.open <= sim.time) continue;
    addLoot(c.loot, loot);
    c.ttl = LOOT_TTL;
    c.open = sim.time + LOOT_KEEP;
    return c;
  }
  const d = MONSTERS[m.type];
  const c = { id: sim.id(), t: 'cache', kind: PILE.KILL, x: m.x, z: m.z, ttl: LOOT_TTL, loot, from: d?.name || 'a foe', owner: p.id, party: p.partyId || null, open: sim.time + LOOT_KEEP, inst: m.inst ?? null };
  sim.ents.set(c.id, c);
  sim.caches.add(c);
  return c;
}

function addLoot(into, L) {
  into.gold += L.gold || 0;
  into.draughts += L.draughts || 0;
  for (const [k, n] of Object.entries(L.res || {})) into.res[k] = (into.res[k] || 0) + n;
  into.items.push(...(L.items || []));
}

/** May this heir take from this pile now? Kill loot waits for its earner and their party a while. */
export function mayTake(sim, p, c) {
  if (!p || p.t !== 'p' || p.dead) return false;
  if (c.kind === PILE.KILL && c.open > sim.time && p.id !== c.owner && !(c.party != null && p.partyId === c.party)) return false;
  return true;
}

/** Would taking from this pile give the heir anything (gear needs room in the bag)? */
export function worthTaking(p, c) {
  const L = c.loot;
  return L.gold > 0 || L.draughts > 0 || Object.values(L.res).some((n) => n > 0) || (L.items.length > 0 && p.bag.items.length < bagCap(p));
}

/**
 * Take what fits from a pile: gold, materials and draughts always, gear while
 * the bag has room. Gear that does not fit stays on the ground.
 */
export function takePile(sim, p, c) {
  if (!sim.ents.has(c.id) || !mayTake(sim, p, c)) return false;
  const L = c.loot;
  const gold = L.gold, got = [];
  p.bag.gold += gold;
  if (c.kind === PILE.KILL) p.ledger.gold += gold;
  L.gold = 0;
  if (L.draughts) { p.bag.draughts += L.draughts; got.push(`${L.draughts} draught${L.draughts > 1 ? 's' : ''}`); L.draughts = 0; }
  for (const [k, n] of Object.entries(L.res)) {
    if (!(n > 0)) continue;
    p.bag.res[k] = (p.bag.res[k] || 0) + n;
    got.push(`${n} ${RESOURCES[k]?.name.toLowerCase() || k}`);
  }
  L.res = {};
  const taken = [];
  while (L.items.length && p.bag.items.length < bagCap(p)) {
    const it = L.items.shift();
    p.bag.items.push(it);
    taken.push(it);
  }
  if (gold || got.length) sim.emit({ e: 'gain', to: p.id, gold, got, x: c.x, z: c.z });
  for (const it of taken) sim.emit({ e: 'loot', to: p.id, item: it });
  if (c.kind === PILE.CACHE && (gold || got.length || taken.length)) sim.toast(p, `Looted ${c.from}'s cache`, 'good');
  if (L.items.length) {
    c.told ||= new Set();
    if (!c.told.has(p.id)) {
      c.told.add(p.id);
      const n = L.items.length;
      sim.toast(p, `Bag full: ${n === 1 ? `the ${itemName(L.items[0])} stays` : `${n} pieces of gear stay`} on the ground`, 'warn');
    }
  } else {
    sim.ents.delete(c.id);
    sim.caches.delete(c);
  }
  if (gold || got.length || taken.length) {
    sim.emit({ e: 'fx', k: 'loot', x: c.x, z: c.z });
    p.invDirty = true;
    // gear a friend left for you at home goes on to your stash, where you can wear it
    if (c.kind === PILE.DROP && atHome(p)) bank(sim, p, p.atCamp ? 'camp' : 'home', true);
  }
  return true;
}

/**
 * Put a piece of gear from the bag (or, at home or camp, the stash) on the
 * ground at the heir's feet, for anyone to pick up with a tap. Once dropped
 * it belongs to no one.
 */
export function dropItem(sim, p, u) {
  const f = findItem(p, u);
  if (!f) return { ok: false, msg: 'Item not found (stash items drop at home)' };
  const [it] = f.list.splice(f.i, 1);
  p.invDirty = true;
  // onto your own pile of dropped gear if there is one at your feet
  let c = null;
  for (const o of sim.caches) if (o.kind === PILE.DROP && sim.ents.has(o.id) && Math.hypot(o.x - p.x, o.z - p.z) < 1.2 && o.by === p.id) { c = o; break; }
  if (c) { c.loot.items.push(it); c.ttl = DROP_TTL; c.told = null; }
  else {
    c = { id: sim.id(), t: 'cache', kind: PILE.DROP, x: p.x, z: p.z, ttl: DROP_TTL, loot: { gold: 0, res: {}, items: [it], draughts: 0 }, from: p.name, by: p.id, inst: p.inst ?? null };
    sim.ents.set(c.id, c);
    sim.caches.add(c);
  }
  // the House is saved at once, so the item is never both on the ground and in an old save
  sim.saveSoon?.add(p.house);
  sim.emit({ e: 'fx', k: 'loot', x: p.x, z: p.z });
  return { ok: true, msg: `Dropped ${itemName(it)}. It lies here for ${DROP_TTL / 60} minutes` };
}

/**
 * Take a pile by tapping it: at once if it is close, or walk over and take
 * it on arrival. The only way to pick up gear someone dropped.
 */
export function takeCmd(sim, p, id) {
  const c = sim.ents.get(id);
  if (!c || c.t !== 'cache' || !sim.caches.has(c)) return { ok: false, msg: 'It is gone' };
  if ((c.inst ?? null) !== (p.inst ?? null)) return { ok: false, msg: 'It is gone' };
  if (!mayTake(sim, p, c)) return { ok: false, msg: `Not yet: that is someone else's loot for ${Math.ceil(c.open - sim.time)} seconds more` };
  if (!worthTaking(p, c)) return { ok: false, msg: 'Bag full' };
  if (dist(p, c) <= TAKE_R) { takePile(sim, p, c); return { ok: true }; }
  if (dist(p, c) > 30) return { ok: false, msg: 'Too far away' };
  p.moveTo = { x: c.x, z: c.z };
  p.takeId = c.id;
  return { ok: true };
}

/** A guaranteed piece of gear (lair chests, quest rewards). */
/** Hand a made item to a player: into the bag (or salvaged if full), with a loot toast. */
export function giveItem(sim, p, it) {
  if (addToBag(sim, p, it)) sim.emit({ e: 'loot', to: p.id, item: it });
  p.invDirty = true;
  return it;
}

export function rewardGear(sim, p, level, qFloor = 0) {
  const it = randomGear(sim, p.faction, Math.max(1, Math.min(25, level)), qFloor);
  if (addToBag(sim, p, it)) sim.emit({ e: 'loot', to: p.id, item: it });
  return it;
}

/**
 * Now and then a keeper leaves something of itself behind: its trophy, a
 * trinket you can't craft or find anywhere else. Rare by design.
 */
export function keeperTrophy(sim, p, keeper, level, chance) {
  const k = trophyOf(keeper);
  if (!k || !sim.rng.chance(chance)) return null;
  const it = makeItem(sim, k, Math.max(1, Math.min(25, level)), Math.max(1, rollQuality(sim, 1)));
  if (addToBag(sim, p, it)) sim.emit({ e: 'loot', to: p.id, item: it, trophy: true });
  return it;
}

/** Drop what the victim carried as a lootable cache. */
export function dropCache(sim, p, includeGear) {
  const loot = { gold: p.bag.gold, res: p.bag.res, items: [...p.bag.items], draughts: p.bag.draughts };
  if (includeGear) {
    const keep = p.house.perks.heirloom || 0;
    // the light pieces (trinket, hat, boots) always fall with the heir
    for (const sl of ['trinket', 'hat', 'boots']) if (p.equip[sl]) loot.items.push(p.equip[sl]);
    if (keep < 2 && p.equip.armor) loot.items.push(p.equip.armor);
    if (keep < 1 && p.equip.weapon) loot.items.push(p.equip.weapon);
  }
  p.bag = { gold: 0, res: {}, items: [], draughts: 0 };
  p.invDirty = true;
  const empty = !loot.gold && !loot.items.length && !Object.keys(loot.res).length && !loot.draughts;
  if (empty) return;
  const c = { id: sim.id(), t: 'cache', kind: PILE.CACHE, x: p.x, z: p.z, ttl: 120, loot, from: p.name, inst: p.inst ?? null };
  sim.ents.set(c.id, c);
  sim.caches.add(c);
}

export function tickCaches(sim) {
  if (sim.tickN % 4) return;
  for (const c of sim.caches) {
    if (!sim.ents.has(c.id)) { sim.caches.delete(c); continue; }
    c.ttl -= DT * 4;
    if (c.ttl <= 0) { sim.ents.delete(c.id); sim.caches.delete(c); continue; }
    // gear someone dropped is only taken with a tap; a cache or a kill's loot
    // is scooped up by walking over it
    if (c.kind === PILE.DROP) continue;
    for (const p of sim.near(c.x, c.z, PILE_R)) {
      if (p.t !== 'p' || p.dead || dist(p, c) > PILE_R || !mayTake(sim, p, c) || !worthTaking(p, c)) continue;
      takePile(sim, p, c);
      break;
    }
  }
}

/** An heir walking to a pile they tapped takes it on arrival. */
export function tickTake(sim, p) {
  if (p.takeId == null) return;
  const c = sim.ents.get(p.takeId);
  if (!c || c.t !== 'cache' || !p.moveTo) { p.takeId = null; return; }
  if (dist(p, c) <= TAKE_R) { p.takeId = null; p.moveTo = null; takePile(sim, p, c); }
}

/** How far Gather reaches for a pile of loot (metres); autobattle alone looks this far for its own kill loot. */
export const LOOT_SEEK = 20;
const LOOT_NEAR = 10;

/**
 * Can this heir's busywork walk to this pile? Autobattle goes for the heir's
 * own kill loot (and their party's). With Gather on (rev27, Ham: "make gear
 * gatherable with the autogather") it goes for anything the heir may take:
 * gear someone dropped, a fallen heir's cache, and kill loot that is open to
 * all, though never a pile the heir dropped themselves.
 */
export function lootFor(sim, p, c, wide) {
  if ((c.inst ?? null) !== (p.inst ?? null) || !sim.ents.has(c.id)) return false;
  if (c.kind === PILE.KILL) {
    const mine = c.owner === p.id || (c.party != null && p.partyId === c.party);
    if (!mine && !(wide && mayTake(sim, p, c))) return false;
  } else if (!wide) return false;
  else if (c.kind === PILE.DROP && c.by === p.id) return false;
  // level limits on gear would fit here, if they come (Ham asked about them Jan 2)
  return worthTaking(p, c);
}

/**
 * Autobattle (and Gather) do the busywork: with nothing to fight, walk to
 * loot close by and take it. Autobattle alone only goes for the heir's own
 * kill loot; with Gather on, dropped gear and caches too (lootFor).
 */
export function autoLoot(sim, p, wide = !!p.gatherOn) {
  if (p.moveTo || p.gatherId != null || p.recallT > 0 || sim.time - p.manualT < 1.2) { p.lootAim = null; return null; }
  // look around every fifth tick; in between, keep walking to the last one found
  if ((sim.tickN + p.id) % 5) {
    const c = p.lootAim != null ? sim.ents.get(p.lootAim) : null;
    if (c && c.t === 'cache' && lootFor(sim, p, c, wide)) { p.approach = { x: c.x, z: c.z, stop: 0.5 }; arrive(sim, p, c); }
    else p.lootAim = null;
    return null;
  }
  p.lootAim = null;
  let best = null, bd = wide ? LOOT_SEEK : LOOT_NEAR;
  for (const c of sim.caches) {
    if (p.lootSkip?.get(c.id) > sim.time || !lootFor(sim, p, c, wide)) continue;
    const d = dist(p, c);
    if (d < bd) { bd = d; best = c; }
  }
  if (!best) return null;
  // no closer for three seconds (a rock, a ward): leave it be
  const S = p.lootSeek;
  if (!S || S.id !== best.id || bd < S.best - 0.3) p.lootSeek = { id: best.id, best: bd, since: sim.time };
  else if (sim.time - S.since > 3) { (p.lootSkip ||= new Map()).set(best.id, sim.time + 60); p.lootSeek = null; return null; }
  p.approach = { x: best.x, z: best.z, stop: 0.5 };
  p.lootAim = best.id;
  arrive(sim, p, best);
  return best;
}

/** Close enough: take it (walking over a pile of dropped gear does not, so Gather takes it here). */
function arrive(sim, p, c) {
  if (dist(p, c) > PILE_R) return;
  takePile(sim, p, c);
  p.lootAim = null; p.approach = null; p.lootSeek = null;
}

// ── gathering ────────────────────────────────────────────────────────
export function startGather(sim, p, id) {
  if (!Number.isInteger(id)) return { ok: false };
  const n = sim.nodes[id];
  if (!n) return { ok: false };
  if (!n.ready) return { ok: false, msg: 'Already picked clean' };
  p.gatherId = id;
  p.moveTo = null;
  p.target = null; p.manual = false;
  return { ok: true };
}

/** How far an auto-gatherer looks for its next node (metres). */
const SEEK = 20;

/** The closest ready node an auto-gatherer has not given up on. */
function nearestNode(sim, p) {
  const cx = Math.floor(p.x / 8), cz = Math.floor(p.z / 8), reach = Math.ceil(SEEK / 8);
  let best = null, bd = SEEK;
  for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
    for (const nd of sim.nodeGrid.get(sim.grid.key(cx + i, cz + j)) || []) {
      const d = dist(nd, p);
      if (nd.ready && d < bd && !(p.gatherSkip.get(nd.id) > sim.time)) { best = nd; bd = d; }
    }
  }
  return best;
}

export function tickGather(sim, p) {
  let n = p.gatherId != null ? sim.nodes[p.gatherId] : null;
  // Gather turned on: go and find the next node once your hands are off. It
  // runs on through idleness, so an heir can be left to work.
  if (!n && p.gatherOn && p.target == null && !p.moveTo && p.lootAim == null && !p.inst && p.recallT <= 0 && sim.time - p.manualT > 1.2 && sim.tickN % 10 === p.id % 10) {
    n = nearestNode(sim, p);
    if (n) p.gatherId = n.id;
  }
  // Auto-gather: standing still next to a node with nothing to fight.
  if (!n && !p.moving && p.target == null && sim.tickN % 10 === p.id % 10) {
    const cx = Math.floor(p.x / 8), cz = Math.floor(p.z / 8);
    for (let i = -1; i <= 1 && !n; i++) for (let j = -1; j <= 1 && !n; j++) {
      for (const nd of sim.nodeGrid.get(sim.grid.key(cx + i, cz + j)) || []) if (nd.ready && dist(nd, p) < 1.8) { n = nd; p.gatherId = nd.id; break; }
    }
  }
  if (!n) { p.gatherT = 0; return; }
  if (!n.ready) { p.gatherId = null; p.gatherT = 0; return; }
  const d = dist(n, p);
  if (d > 1.6) {
    if (p.target == null && !p.moveTo && Math.hypot(p.input.mx, p.input.mz) < 0.15) p.approach = { x: n.x, z: n.z, stop: 1.2 };
    // movement happens next tick via approach
    if (p.approach && p.rootT <= 0 && p.dashT <= 0 && p.recallT <= 0) {
      const vx = n.x - p.x, vz = n.z - p.z, dd = Math.hypot(vx, vz);
      const ox = p.x, oz = p.z, step = p.speed * sim.wade(p) * DT;
      p.x += (vx / dd) * step; p.z += (vz / dd) * step; p.rot = Math.atan2(vx, vz); p.moving = true;
      sim.clampPlayer(p, ox, oz);
      // no closer for three seconds (a rock, a ward): leave it for a while
      const S = p.gatherSeek;
      if (!S || S.id !== n.id || d < S.best - 0.3 || sim.time - S.seen > 0.5) p.gatherSeek = { id: n.id, best: d, since: sim.time, seen: sim.time };
      else {
        S.seen = sim.time;
        if (p.gatherOn && sim.time - S.since > 3) { p.gatherSkip.set(n.id, sim.time + 60); p.gatherId = null; p.gatherSeek = null; }
      }
    }
    p.gatherT = 0;
    return;
  }
  if (p.moving && Math.hypot(p.input.mx, p.input.mz) > 0.15) { p.gatherT = 0; return; }
  if (p.target != null) { p.gatherT = 0; return; }
  p.gatherT += DT;
  p.rot = Math.atan2(n.x - p.x, n.z - p.z);
  p.gatherDur = gatherTime(p.boons, n.k);
  if (p.gatherT >= p.gatherDur) {
    // harvest() also ends this gather
    harvest(sim, p, n);
  }
}

/** Take a ready node's yield into `p`'s bag (a finished gather, or a Lodestone). */
export function harvest(sim, p, n) {
  if (!n.ready) return;
  let amt = sim.rng.int(2, 4) + (n.k === 'moonshard' ? -1 : 0) + gatherBoon(p.boons, n.k);
  // rev16 omen, Green Man's Day: a little more from every gather (always at least one more)
  if (omenIs(sim, 'greenman')) amt = Math.max(amt + 1, Math.round(amt * OMEN_K.green));
  p.bag.res[n.k] = (p.bag.res[n.k] || 0) + amt;
  quests.onGather(sim, p, n.k, amt, n);
  daily.onGather(sim, p, n.k, amt);
  n.ready = false;
  n.at = sim.time + 45;
  sim.nodesDown.add(n);
  p.invDirty = true;
  if (p.gatherId === n.id) { p.gatherT = 0; p.gatherId = null; }
  sim.emit({ e: 'gain', to: p.id, gold: 0, got: [`${amt} ${RESOURCES[n.k].name.toLowerCase()}`], x: n.x, z: n.z });
  sim.emit({ e: 'node', id: n.id, ready: false, x: n.x, z: n.z });
  sim.emit({ e: 'fx', k: 'gathered', r: n.k, x: n.x, z: n.z });
}

export function tickNodes(sim) {
  if (sim.tickN % 20) return;
  for (const n of sim.nodesDown) {
    if (sim.time >= n.at) { n.ready = true; sim.nodesDown.delete(n); sim.emit({ e: 'node', id: n.id, ready: true, x: n.x, z: n.z }); }
  }
}

/** Entering your own haven banks everything you carry except draughts. */
export function bank(sim, p, where = 'home', picked = false) {
  const s = p.house.stash;
  const b = p.bag;
  const any = b.gold || b.items.length || Object.values(b.res).some((n) => n > 0);
  if (!any) return;
  s.gold += b.gold;
  for (const [k, n] of Object.entries(b.res)) s.res[k] = (s.res[k] || 0) + n;
  s.items.push(...b.items);
  p.bag = { gold: 0, res: {}, items: [], draughts: b.draughts };
  p.invDirty = true;
  sim.toast(p, picked ? 'Sent on to the stash' : where === 'camp' ? 'Safe at camp. Your haul is sent home to the stash.' : 'Home safe. Your haul is banked in the stash.', 'good');
}

// ── boons ────────────────────────────────────────────────────────────
/** The affinity a boon belongs to, if any. */
export const boonAffinity = (k) => BOONS[k]?.aff || null;

export function offerBoons(sim, p) {
  // a boon for a skill only makes sense if the heir can use that skill now:
  // slotted in the arc, or known and waiting in the quick button's fan
  const carried = new Set([...loadoutOf(p), ...spareAbilities(p)].map((a) => a.key));
  const pool = Object.entries(BOONS)
    .filter(([k, b]) => (!b.fac || b.fac === p.faction) && (!b.aff || b.aff === p.affinity) && !(b.unique && p.boons[k]) && !(b.max && (p.boons[k] || 0) >= b.max))
    .filter(([k]) => !(k === 'marksman' && p.kind !== 'ranged'))
    .filter(([, b]) => !b.skill || b.skill.some((x) => carried.has(x)))
    .map(([k]) => k);
  sim.rng.shuffle(pool);
  p.boonOffer = pool.slice(0, 3);
  sim.emit({ e: 'boons', to: p.id, offer: p.boonOffer });
  p.invDirty = true;
}

export function pickBoon(sim, p, key) {
  if (!own(BOONS, key)) return { ok: false, msg: 'That boon is not on offer' };
  if (!p.boonOffer || !p.boonOffer.includes(key)) return { ok: false, msg: 'That boon is not on offer' };
  p.boons[key] = (p.boons[key] || 0) + 1;
  p.pendingBoons = Math.max(0, p.pendingBoons - 1);
  p.boonOffer = null;
  recalc(sim, p);
  return { ok: true, msg: `${BOONS[key].name} taken` };
}

// ── inventory ────────────────────────────────────────────────────────
function findItem(p, u) {
  let i = p.bag.items.findIndex((it) => it.u === u);
  if (i >= 0) return { list: p.bag.items, i };
  if (atHome(p)) {
    i = p.house.stash.items.findIndex((it) => it.u === u);
    if (i >= 0) return { list: p.house.stash.items, i };
  }
  return null;
}

export function equip(sim, p, u) {
  const f = findItem(p, u);
  if (!f) return { ok: false, msg: 'Item not found (stash items equip at home)' };
  const it = f.list[f.i];
  const d = ITEMS[it.k];
  if (d.fac && d.fac !== p.faction) return { ok: false, msg: 'Not for your kind' };
  const old = p.equip[d.slot];
  p.equip[d.slot] = it;
  f.list.splice(f.i, 1);
  if (old) f.list.push(old);
  recalc(sim, p);
  return { ok: true, msg: `Equipped ${d.name}` };
}

export function unequip(sim, p, slot) {
  // only the real gear slots: p.equip.constructor is a function, not an item
  if (typeof slot !== 'string' || !EQUIP_SLOTS.includes(slot)) return { ok: false };
  if (slot === 'weapon') return { ok: false, msg: 'Keep a weapon in hand' };
  const it = Object.hasOwn(p.equip, slot) ? p.equip[slot] : null;
  if (!it || typeof it !== 'object' || !own(ITEMS, it.k)) return { ok: false };
  if (p.bag.items.length >= bagCap(p)) return { ok: false, msg: 'Bag is full' };
  p.equip[slot] = null;
  p.bag.items.push(it);
  recalc(sim, p);
  return { ok: true };
}

export function useDraught(sim, p) {
  if (p.bag.draughts <= 0) return { ok: false, msg: 'No draughts left' };
  if (p.draughtCd > 0) return { ok: false, msg: 'Still steadying from the last one' };
  p.bag.draughts--;
  p.draughtCd = 8;
  p.hot = { rate: (p.maxHp * 0.42) / 4, t: 4 };
  heal(sim, p, p.maxHp * 0.08);
  p.ap = Math.min(p.maxAp, (p.ap || 0) + 25);
  // a dark healer's or purifier's draught mends the kin around them too
  if (AFFINITIES[p.affinity]?.role === 'support') for (const m of sim.partyMembers(p)) if (m !== p && !m.dead && Math.hypot(m.x - p.x, m.z - p.z) < 6) m.hot = { rate: (m.maxHp * 0.21) / 4, t: 4 };
  p.invDirty = true;
  sim.emit({ e: 'fx', k: 'tonic', id: p.id, x: p.x, z: p.z });
  return { ok: true };
}

export function salvage(sim, p, u) {
  const f = findItem(p, u);
  if (!f) return { ok: false, msg: 'Item not found' };
  const it = f.list[f.i];
  const g = salvageValue(it);
  f.list.splice(f.i, 1);
  if (f.list === p.bag.items) p.bag.gold += g; else p.house.stash.gold += g;
  p.invDirty = true;
  return { ok: true, msg: `Salvaged for ${g} gold` };
}

// ── crafting & home ──────────────────────────────────────────────────
/** Combined stash + bag counts (bag only counts while home). */
export function have(p, k) {
  const s = p.house.stash;
  if (k === 'gold') return s.gold + p.bag.gold;
  return (s.res[k] || 0) + (p.bag.res[k] || 0);
}

function canPay(p, cost) {
  for (const [k, n] of Object.entries(cost || {})) if (have(p, k) < n) return false;
  return true;
}

function pay(p, cost) {
  const s = p.house.stash;
  for (const [k, n] of Object.entries(cost || {})) {
    let left = n;
    if (k === 'gold') {
      const a = Math.min(s.gold, left); s.gold -= a; left -= a;
      p.bag.gold -= left;
    } else {
      const a = Math.min(s.res[k] || 0, left); s.res[k] = (s.res[k] || 0) - a; left -= a;
      p.bag.res[k] = (p.bag.res[k] || 0) - left;
    }
  }
}

export function craft(sim, p, id) {
  const r = own(recipeById, id);
  if (!r) return { ok: false, msg: 'Unknown recipe' };
  if (!atHome(p)) return { ok: false, msg: 'Craft in your Haven or at a hinterland camp' };
  if (!recipeAllowed(r, p.faction)) return { ok: false, msg: 'Not a recipe your kind knows' };
  if (!canPay(p, r.cost)) return { ok: false, msg: 'Not enough materials' };
  pay(p, r.cost);
  const s = p.house.stash;
  p.ledger.crafted++;
  p.invDirty = true;
  sim.emit({ e: 'fx', k: 'craft', id: p.id, x: p.x, z: p.z });
  if (r.out.draughts) {
    p.bag.draughts += r.out.draughts;
    sim.emit({ e: 'made', to: p.id, kind: 'brew', name: 'Healing Draught', n: r.out.draughts, total: p.bag.draughts });
    return { ok: true };
  }
  if (r.out.decor) {
    s.decor[r.out.decor] = (s.decor[r.out.decor] || 0) + 1;
    sim.emit({ e: 'made', to: p.id, kind: 'decor', k: r.out.decor, name: DECOR[r.out.decor].name });
    return { ok: true };
  }
  const d = ITEMS[r.out.item];
  const il = Math.min(p.level, TIER_CAP[d.tier]);
  const it = makeItem(sim, r.out.item, il, rollQuality(sim));
  s.items.push(it);
  sim.emit({ e: 'made', to: p.id, kind: 'gear', item: it });
  return { ok: true, item: it };
}

export function upgradeHome(sim, p) {
  const h = p.house;
  const next = HOME_TIERS[h.home.tier + 1];
  if (!next) return { ok: false, msg: 'Your home is as grand as it gets' };
  if (p.rel !== 0) return { ok: false, msg: 'Build at home' };
  if (!canPay(p, next.cost)) return { ok: false, msg: 'Not enough materials' };
  pay(p, next.cost);
  h.home.tier++;
  p.invDirty = true;
  sim.emit({ e: 'fx', k: 'build', x: p.x, z: p.z });
  sim.emit({ e: 'made', to: p.id, kind: 'home', name: next.name, slots: next.slots });
  return { ok: true };
}

/** Cells the house itself occupies on the 6×6 plot (cz 5 = back). */
export function houseFootprint(tier) {
  const cells = [];
  const xs = tier >= 2 ? [1, 2, 3, 4] : [2, 3];
  const zs = tier >= 3 ? [3, 4, 5] : [4, 5];
  for (const x of xs) for (const z of zs) cells.push(x + ',' + z);
  return new Set(cells);
}

export function recomputeComfort(house) {
  let c = 0;
  for (const d of house.home.decor) c += DECOR[d.k]?.comfort || 0;
  house.comfort = c;
  house.warmth = warmthBonus(c);
}

/** A quarter turn, wrapped to [0, 2π). @param {number} r */
const quarter = (r) => (((Math.round((r || 0) / (Math.PI / 2)) % 4) + 4) % 4) * (Math.PI / 2);

/** Fences that touch the piece at cx,cz settle into a line with it. */
function settleJoins(h, cx, cz) {
  for (const o of h.home.decor) {
    if (!DECOR[o.k]?.join || Math.abs(o.cx - cx) + Math.abs(o.cz - cz) !== 1) continue;
    o.rot = decorRot(h.home.decor, o.k, o.cx, o.cz, o.rot);
  }
}

function canSit(h, cx, cz, skip) {
  if (!Number.isInteger(cx) || !Number.isInteger(cz) || cx < 0 || cz < 0 || cx >= PLOT_W || cz >= PLOT_D) return { ok: false };
  if (houseFootprint(h.home.tier).has(cx + ',' + cz)) return { ok: false, msg: 'The house is there' };
  if (h.home.decor.some((d) => d !== skip && d.cx === cx && d.cz === cz)) return { ok: false, msg: 'Something is already there' };
  return { ok: true };
}

/** @param {number} [rot] radians, snapped to quarter turns; 0 faces the road */
export function placeDecor(sim, p, k, cx, cz, rot = 0) {
  const h = p.house;
  rot = finite(rot);
  if (p.rel !== 0) return { ok: false, msg: 'Decorate at home' };
  if (!own(DECOR, k)) return { ok: false };
  if (!(h.stash.decor[k] > 0)) return { ok: false, msg: 'Craft it first' };
  const sit = canSit(h, cx, cz, null);
  if (!sit.ok) return sit;
  if (h.home.decor.length >= HOME_TIERS[h.home.tier].slots) return { ok: false, msg: 'No room. Upgrade your home for more.' };
  h.stash.decor[k]--;
  h.home.decor.push({ k, cx, cz, rot: decorRot(h.home.decor, k, cx, cz, quarter(rot)) });
  settleJoins(h, cx, cz);
  recomputeComfort(h);
  p.invDirty = true;
  return { ok: true };
}

/** Turn a placed piece a quarter turn. */
export function rotateDecor(sim, p, i) {
  const h = p.house;
  if (p.rel !== 0) return { ok: false, msg: 'Decorate at home' };
  const d = h.home.decor[i];
  if (!d) return { ok: false };
  d.rot = quarter(d.rot + Math.PI / 2);
  p.invDirty = true;
  return { ok: true };
}

/** Move a placed piece to another empty square, keeping its turn. */
export function moveDecor(sim, p, i, cx, cz) {
  const h = p.house;
  if (p.rel !== 0) return { ok: false, msg: 'Decorate at home' };
  const d = h.home.decor[i];
  if (!d) return { ok: false };
  const sit = canSit(h, cx, cz, d);
  if (!sit.ok) return sit;
  const ox = d.cx, oz = d.cz;
  d.cx = cx; d.cz = cz;
  d.rot = decorRot(h.home.decor, d.k, cx, cz, d.rot);
  settleJoins(h, ox, oz);
  settleJoins(h, cx, cz);
  p.invDirty = true;
  return { ok: true };
}

export function removeDecor(sim, p, i) {
  const h = p.house;
  if (p.rel !== 0) return { ok: false, msg: 'Decorate at home' };
  const d = h.home.decor[i];
  if (!d) return { ok: false };
  h.home.decor.splice(i, 1);
  h.stash.decor[d.k] = (h.stash.decor[d.k] || 0) + 1;
  settleJoins(h, d.cx, d.cz);
  recomputeComfort(h);
  p.invDirty = true;
  return { ok: true };
}

export function buyPerk(sim, p, key) {
  const def = own(PERKS, key);
  if (!def) return { ok: false };
  const h = p.house;
  const rank = h.perks[key] || 0;
  if (rank >= def.max) return { ok: false, msg: 'Already at its peak' };
  const cost = def.cost(rank + 1);
  if (h.renown < cost) return { ok: false, msg: `Needs ${cost} renown` };
  h.renown -= cost;
  h.perks[key] = rank + 1;
  recalc(sim, p);
  sim.emit({ e: 'made', to: p.id, kind: 'perk', name: def.name, rank: rank + 1, desc: def.desc(rank + 1) });
  return { ok: true };
}

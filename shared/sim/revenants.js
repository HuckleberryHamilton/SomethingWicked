// @ts-check
// Revenant heirs (behind a switch, off by default): when an heir is slain for
// good out in the valley, they may rise where they fell as a named revenant,
// "Mira Thorne, risen", for a while. The other side gets renown for hunting
// them down; their own side can lay them to rest. Nothing here is saved: a
// revenant is a monster and goes when the server restarts or its time is up.
//
// Switched on with the Sim option `revenants: true`. Since rev16 the server and
// the offline valley switch it on (REVENANTS=0 turns it off on a server).
// Off, none of this runs.
//
// rev16: a rise is news. Every heir hears it (a banner near by or for the
// House it came from, a line further off) and sees the risen on the map until
// they are put down. The House the revenant came from earns the most for
// laying its own to rest; Gravesday doubles the time and the renown.
import { DT } from '../constants.js';
import { regionAt } from '../regions.js';
import { inCaveSpace } from '../caves.js';
import { omenIs, OMEN_K } from './omens.js';

/** How long a revenant walks before it sinks back into the earth (seconds). */
export const REVENANT_LIFE = 10 * 60;
/** No more than this many at once, valley-wide. */
export const REVENANT_MAX = 6;
/** Renown for hunting one down (other side), laying one to rest (own side), and laying your own House's to rest. */
export const RENOWN_HUNT = 3, RENOWN_REST = 2, RENOWN_KIN = 5;

/** Is the switch on? */
export const enabled = (sim) => !!sim.opts?.revenants;

/** An heir was slain for good: maybe they rise. */
export function onSlain(sim, victim) {
  if (!enabled(sim) || victim.inst) return null;
  if (!sim.revenants) sim.revenants = new Set();
  if (sim.revenants.size >= REVENANT_MAX) return null;
  const type = victim.faction === 'hunter' ? 'revenant_h' : 'revenant_w';
  const sp = { type, x: victim.x, z: victim.z, lvl: Math.max(1, victim.level), once: true };
  const m = sim.spawnMonster(sp, sp.lvl, { spread: 0 });
  m.rname = `${victim.name}, risen`;
  m.rhouse = victim.house.name;
  m.rhouseId = victim.houseId;
  m.rfaction = victim.faction;
  m.expires = sim.time + REVENANT_LIFE * (omenIs(sim, 'gravesday') ? OMEN_K.graveLife : 1);
  m.leashR = 26;
  sim.revenants.add(m);
  const where = inCaveSpace(victim.x) ? 'the caves below' : regionAt(victim.x, victim.z)?.name || 'the valley';
  sim.feedLine(`${victim.name} of House ${victim.house.name} will not lie still`, 'death');
  sim.emit({ e: 'fx', k: 'death', id: m.id, x: m.x, z: m.z });
  sim.emit({ e: 'risen', all: true, id: m.id, n: victim.name, h: victim.house.name, hid: victim.houseId, f: victim.faction, where, x: Math.round(m.x), z: Math.round(m.z) });
  return m;
}

/** A revenant was put down. */
export function onDeath(sim, m, p) {
  sim.revenants?.delete(m);
  if (!p) return;
  const own = p.faction === m.rfaction, kin = own && p.houseId === m.rhouseId;
  const gain = (kin ? RENOWN_KIN : own ? RENOWN_REST : RENOWN_HUNT) * (omenIs(sim, 'gravesday') ? OMEN_K.graveRenown : 1);
  const was = m.rname.replace(/, risen$/, '');
  p.house.renown += gain;
  p.invDirty = true;
  sim.feedLine(kin ? `${p.name} laid their own ${was} to rest` : own ? `${p.name} laid ${was} to rest` : `${p.name} hunted down ${m.rname}`, own ? 'quest' : 'pvp');
  sim.toast(p, `${kin ? 'Your own, at rest' : own ? 'Laid to rest' : 'Hunted down'}: ${m.rname}. +${gain} renown`, 'good');
  sim.emit({ e: 'rested', all: true, id: m.id });
}

/** Once a second: revenants whose time is up and who aren't fighting sink away. */
export function tick(sim) {
  if (!sim.revenants?.size || sim.tickN % Math.round(1 / DT)) return;
  for (const m of [...sim.revenants]) {
    if (m.dead || !sim.ents.has(m.id)) { sim.revenants.delete(m); continue; }
    if (sim.time < m.expires || m.target != null) continue;
    sim.revenants.delete(m);
    sim.emit({ e: 'fx', k: 'fade', id: m.id, x: m.x, z: m.z });
    sim.emit({ e: 'rested', all: true, id: m.id });
    sim.despawnMonster(m);
    sim.feedLine(`${m.rname.replace(/, risen$/, '')} sinks back into the earth`, 'death');
  }
}

/** Where the risen walk, for the map: [x, z, name, faction they came from]. */
export function risenList(sim) {
  const out = [];
  for (const m of sim.revenants || []) if (!m.dead && sim.ents.has(m.id)) out.push([Math.round(m.x), Math.round(m.z), m.rname, m.rfaction]);
  return out;
}

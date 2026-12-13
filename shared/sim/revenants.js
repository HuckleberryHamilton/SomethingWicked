// @ts-check
// Revenant heirs (behind a switch, off by default): when an heir is slain for
// good out in the valley, they may rise where they fell as a named revenant,
// "Mira Thorne, risen", for a while. The other side gets renown for hunting
// them down; their own side can lay them to rest. Nothing here is saved: a
// revenant is a monster and goes when the server restarts or its time is up.
//
// Switched on with the Sim option `revenants: true` (env REVENANTS=1 on the
// server). Off, none of this runs.
import { DT } from '../constants.js';

/** How long a revenant walks before it sinks back into the earth (seconds). */
export const REVENANT_LIFE = 10 * 60;
/** No more than this many at once, valley-wide. */
export const REVENANT_MAX = 6;
/** Renown for the House that hunts one down (other side) or lays one to rest (own side). */
const RENOWN_HUNT = 3, RENOWN_REST = 1;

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
  m.expires = sim.time + REVENANT_LIFE;
  m.leashR = 26;
  sim.revenants.add(m);
  sim.feedLine(`${victim.name} of House ${victim.house.name} will not lie still`, 'death');
  sim.emit({ e: 'fx', k: 'death', id: m.id, x: m.x, z: m.z });
  return m;
}

/** A revenant was put down. */
export function onDeath(sim, m, p) {
  sim.revenants?.delete(m);
  if (!p) return;
  const own = p.faction === m.rfaction;
  const gain = own ? RENOWN_REST : RENOWN_HUNT;
  p.house.renown += gain;
  p.invDirty = true;
  sim.feedLine(own ? `${p.name} laid ${m.rname.replace(/, risen$/, '')} to rest` : `${p.name} hunted down ${m.rname}`, own ? 'quest' : 'pvp');
  sim.toast(p, `${own ? 'Laid to rest' : 'Hunted down'}: ${m.rname}. +${gain} renown`, 'good');
}

/** Once a second: revenants whose time is up and who aren't fighting sink away. */
export function tick(sim) {
  if (!sim.revenants?.size || sim.tickN % Math.round(1 / DT)) return;
  for (const m of [...sim.revenants]) {
    if (m.dead || !sim.ents.has(m.id)) { sim.revenants.delete(m); continue; }
    if (sim.time < m.expires || m.target != null) continue;
    sim.revenants.delete(m);
    sim.emit({ e: 'fx', k: 'fade', id: m.id, x: m.x, z: m.z });
    sim.despawnMonster(m);
    sim.feedLine(`${m.rname.replace(/, risen$/, '')} sinks back into the earth`, 'death');
  }
}

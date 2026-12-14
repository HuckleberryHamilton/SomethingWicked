// @ts-check
// rev10: the cave buttons. The context button offers the way down at a cave
// mouth in the valley, and the way out under a mouth below. (The lamp
// button for the lantern joins this file with the dark.)
import { inCaveSpace, caveOf } from '../../shared/caves.js';

const ENTER_R = 6, LEAVE_R = 4;

/**
 * What the context button should offer for the Deeps where the heir stands.
 * @param {any} world @param {{x:number, z:number}} me @param {string} faction
 * @returns {{label:string, act:string}|null}
 */
export function caveAction(world, me, faction) {
  const nets = world.caves || [];
  if (inCaveSpace(me.x)) {
    const net = caveOf(nets, me.x);
    const m = net && net.mouths.find((x) => Math.hypot(me.x - x.cx, me.z - x.cz) < LEAVE_R);
    return m ? { label: `Climb out of ${net.name}`, act: 'cexit' } : null;
  }
  for (const net of nets) {
    for (const m of net.mouths) {
      if (Math.abs(me.z - m.z) > ENTER_R || Math.hypot(me.x - m.x, me.z - m.z) > ENTER_R) continue;
      if (m.kind === 'home' && faction !== net.owner) continue;
      return { label: m.kind === 'home' ? `Go down into ${net.name}` : `Go down into ${net.name} · the other side's deep`, act: 'cave:' + m.id };
    }
  }
  return null;
}

/** Where on the valley map a sim x lies: below in the Deeps, under the ground above. */
export function surfaceX(world, x) {
  if (!inCaveSpace(x)) return x;
  const net = caveOf(world.caves || [], x);
  return net ? x - net.dx : x;
}

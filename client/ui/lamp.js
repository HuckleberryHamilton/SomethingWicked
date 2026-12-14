// @ts-check
// rev10: the cave buttons. The context button offers the way down at a cave
// mouth in the valley, and below: the way out under a mouth, lighting a
// brazier or an old miner's lamp, reading the Names Wall, searching a lost
// pack. The lamp button (shown only below) lights and puts out the lantern.
import { inCaveSpace, caveOf, dressOf } from '../../shared/caves.js';

const ENTER_R = 6, LEAVE_R = 4, FIRE_R = 3, READ_R = 4;

/**
 * What the context button should offer for the Deeps where the heir stands.
 * @param {any} world @param {{x:number, z:number}} me @param {string} faction
 * @returns {{label:string, act:string}|null}
 */
export function caveAction(world, me, faction) {
  const nets = world.caves || [];
  if (inCaveSpace(me.x)) {
    const net = caveOf(nets, me.x);
    if (!net) return null;
    const m = net.mouths.find((x) => Math.hypot(me.x - x.cx, me.z - x.cz) < LEAVE_R);
    if (m) return { label: `Climb out of ${net.name}`, act: 'cexit' };
    // a cold fire within reach: [id, x, z, seconds left, kind]
    const f = (/** @type {any} */ (me).fi || []).find((f) => f[3] === 0 && Math.hypot(me.x - f[1], me.z - f[2]) < FIRE_R);
    if (f) return { label: f[4] === 'pitlamp' ? "Light the old miner's lamp" : 'Light the brazier', act: 'cfire:' + f[0] };
    const D = dressOf(net, world.seed), sx = me.x - net.dx;
    if (Math.hypot(sx - D.wall.x, me.z - D.wall.z) < READ_R) return { label: 'Read the Names Wall', act: 'cnames' };
    if (D.packs.some((k) => Math.hypot(sx - k.x, me.z - k.z) < READ_R)) return { label: 'Search the lost pack', act: 'cpack' };
    return null;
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

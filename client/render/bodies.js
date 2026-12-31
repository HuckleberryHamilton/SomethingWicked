// @ts-check
// How big each body is on screen: where its name and health bar float, how
// wide its shadow and target ring are, how far off screen it may stand and
// still be drawn, and how tall it stands when wading. One table, so a new
// monster needs one line here instead of special cases through the renderer.
import { MONSTERS, modelOf, scaleOf } from '../../shared/data/monsters.js';
import { WATER_Y } from '../../shared/world.js';
import { BODIES_PASS } from './models_pass.js';
import { BODIES_ARTS } from './models_arts.js';

/**
 * Per mesh, at scale 1. top: where the name tag sits; foot: blob shadow
 * radius; ring: target ring radius; tall: body height.
 * @type {Record<string, {top:number, foot:number, ring:number, tall:number}>}
 */
export const BODIES = {
  gorblet: { top: 1.7, foot: 0.5, ring: 0.8, tall: 0.85 },
  gorb: { top: 1.7, foot: 0.8, ring: 0.8, tall: 1.45 },
  gorb_shaman: { top: 1.7, foot: 0.8, ring: 0.8, tall: 1.9 },
  gorb_brute: { top: 2.6, foot: 1.3, ring: 1.5, tall: 2.3 },
  ashwolf: { top: 1.7, foot: 0.8, ring: 0.8, tall: 1.15 },
  barrow_wight: { top: 2.3, foot: 0.8, ring: 0.8, tall: 2.0 },
  bear: { top: 2.4, foot: 1.2, ring: 1.3, tall: 2.0 },
  thornling: { top: 1.9, foot: 0.7, ring: 0.8, tall: 1.5 },
  bog_wisp: { top: 2.1, foot: 0.6, ring: 0.8, tall: 1.8 },
  skeleton: { top: 2.1, foot: 0.7, ring: 0.8, tall: 1.8 },
  bristleback: { top: 1.7, foot: 0.9, ring: 0.9, tall: 1.2 },
  carrion_crow: { top: 2.0, foot: 0.45, ring: 0.7, tall: 1.6 },
  ghoul: { top: 2.0, foot: 0.7, ring: 0.8, tall: 1.6 },
  cairn_troll: { top: 3.0, foot: 1.4, ring: 1.6, tall: 2.7 },
  greenteeth: { top: 2.3, foot: 0.7, ring: 0.8, tall: 2.0 },
  black_shuck: { top: 1.9, foot: 1.0, ring: 1.0, tall: 1.5 },
  spriggan: { top: 1.5, foot: 0.45, ring: 0.7, tall: 1.15 },
  knocker: { top: 1.6, foot: 0.55, ring: 0.7, tall: 1.2 },
  gloomweaver: { top: 1.4, foot: 1.0, ring: 1.0, tall: 1.05 },
  gorb_mother: { top: 6.2, foot: 3, ring: 3.2, tall: 5.2 },
  // players (and the illusions that copy them)
  witch: { top: 2.25, foot: 0.5, ring: 0.8, tall: 1.9 },
  hunter: { top: 2.25, foot: 0.5, ring: 0.8, tall: 1.9 },
  // rev10: the passes' creatures
  ...BODIES_PASS,
  // rev18: what the callings' specials call up
  ...BODIES_ARTS,
};
const PLAIN = { top: 1.7, foot: 0.8, ring: 0.8, tall: 1.4 };

/**
 * The body of a view: a player ('p') or a monster ('m') of type `extra`,
 * with its lair-keeper scale folded in.
 * @param {string} kind @param {string} extra
 */
export function bodyOf(kind, extra) {
  if (kind === 'p') return { ...BODIES.witch, scale: 1 };
  const s = scaleOf(extra);
  const b = BODIES[modelOf(extra)] || PLAIN;
  return { top: b.top * s, foot: b.foot * s, ring: b.ring * s, tall: b.tall * s, scale: s };
}

/** How far outside the view a body's centre may stand and still be drawn. */
export function cullRadius(kind, extra) {
  const b = bodyOf(kind, extra);
  return Math.max(2 * b.scale + 1, b.foot + b.tall * 0.5 + 1);
}

/**
 * Where a body's feet are drawn. In deep water (river beds, marsh pools) a
 * body wades with its top half above the surface instead of sinking out of
 * sight: a gorblet in the Mire used to vanish whole.
 * @param {{heightAt:(x:number,z:number)=>number, waterAt?:(x:number,z:number)=>number}} world
 */
export function standY(world, x, z, tall) {
  const g = world.heightAt(x, z);
  const floor = WATER_Y - tall * 0.5;
  if (g >= floor) return g;
  return world.waterAt && world.waterAt(x, z) > 0.02 ? floor : g;
}

/** Every mesh the monster table needs (illusions use the player bodies). */
export function monsterMeshes() {
  const out = new Set();
  for (const k of Object.keys(MONSTERS)) {
    const m = modelOf(k);
    if (m !== 'witch' && m !== 'hunter') out.add(m);
  }
  return [...out];
}

// @ts-check
// rev10: the one place the passes and the caves hook into the sim. Each half
// keeps all of its behaviour in its own file (shared/sim/pass.js,
// shared/sim/caves.js); the sim, the monsters, combat, the bots and the wire
// call these dispatchers and never change for either half.
//
// A half module exports:
//   SPECIAL            { [key]: { think?(sim, m, d) → true to take the tick,
//                                 onHit?(sim, m, tgt, amt, o), onKill?(sim, m, p) } }
//                      a monster opts in with `special: key` in its data
//   tick(sim)          once per sim tick
//   tickPlayer(sim, p) once per live player per tick
//   onBlow(sim, src, byP, tgt, amt, o)  every blow that lands (heirs and monsters)
//   view(sim, p)       extra fields for the snapshot's `me`
//   botBrain(sim, p, B) → true when it took over this bot's think
//   command(sim, p, cmd) → a result for the 'area' command, or null if not its own
//   wakeAt(sim, p)     → {x, z, name} where a heir knocked down here (fallen) wakes, or null for the hearth
import { MONSTERS } from '../data/monsters.js';
import * as pass from './pass.js';
import * as caves from './caves.js';
import * as fires from './fires.js';
import * as hazards from './hazards.js';

const HALVES = [pass, caves];

/** @type {Record<string, any>|null} */
let table = null;
/** Every behaviour key, built on first use (the halves may import combat, which imports this). */
export const SPECIAL = () => (table ||= { ...pass.SPECIAL, ...caves.SPECIAL });

/** A monster's own behaviour this tick. @returns {boolean} true when it handled the tick. */
export function think(sim, m, d) {
  const h = SPECIAL()[d.special];
  return !!(h && h.think && h.think(sim, m, d));
}

export function onBlow(sim, src, byP, tgt, amt, o) {
  for (const H of HALVES) H.onBlow(sim, src, byP, tgt, amt, o);
  if (src && src.t === 'm' && !src.ally && !src.dead) {
    const d = MONSTERS[src.type];
    const h = d?.special && SPECIAL()[d.special];
    if (h && h.onHit) h.onHit(sim, src, tgt, amt, o);
  }
}

export function onKill(sim, m, p) {
  const d = MONSTERS[m.type];
  const h = d?.special && SPECIAL()[d.special];
  if (h && h.onKill) h.onKill(sim, m, p);
}

export function tick(sim) {
  fires.tick(sim);
  hazards.tick(sim);
  for (const H of HALVES) H.tick(sim);
}

export function tickPlayer(sim, p) {
  for (const H of HALVES) H.tickPlayer(sim, p);
}

export function view(sim, p) {
  return { ...fires.view(sim, p), ...pass.view(sim, p), ...caves.view(sim, p) };
}

/** The 'area' command: each half answers the commands it knows (cmd.k). @returns {any} */
export function command(sim, p, cmd) {
  for (const H of HALVES) { const r = H.command(sim, p, cmd); if (r) return r; }
  return { ok: false, msg: 'Nothing to do here' };
}

/** Where a fallen heir wakes, if a half has its own place for it (the Bothy, the home mouth). */
export function wakeAt(sim, p) {
  for (const H of HALVES) { const w = H.wakeAt(sim, p); if (w) return w; }
  return null;
}

export function botBrain(sim, p, B) {
  for (const H of HALVES) if (H.botBrain(sim, p, B)) return true;
  return false;
}

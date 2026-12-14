// @ts-check
// rev10: the caves: entering and leaving by the mouths, the seal, the lantern and
// the dark, the deep monsters. Owned by the CAVES build.
// Hooks in through shared/sim/specials.js (see there for what each export does).
// Snapshot fields reserved for this half in `me`: cv (which cave), dk (sight below); per entity the LIT flag.

/** Monster behaviours by key (`special` in shared/data/monsters_caves.js). @type {Record<string, any>} */
export const SPECIAL = {};

export function tick(sim) { void sim; }
export function tickPlayer(sim, p) { void sim; void p; }
export function onBlow(sim, src, byP, tgt, amt, o) { void sim; void src; void byP; void tgt; void amt; void o; }
/** @returns {Record<string, any>} */
export function view(sim, p) { void sim; void p; return {}; }
/** The 'area' command (cmd.k names what to do): a result, or null when it isn't this half's. @returns {any} */
export function command(sim, p, cmd) { void sim; void p; void cmd; return null; }
/** @returns {boolean} */
export function botBrain(sim, p, B) { void sim; void p; void B; return false; }

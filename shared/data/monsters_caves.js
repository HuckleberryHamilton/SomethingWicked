// @ts-check
// rev10: monsters of the caves (built by the CAVES half). Merged into MONSTERS by
// shared/data/monsters.js, so this half never touches that file. Same fields
// as MONSTERS, plus `special`: a behaviour key looked up in shared/sim/specials.js
// (the caves' own behaviours are in shared/sim/caves.js). Extra fields read only
// there: `blind` (light makes no difference to it), `hear` (metres it hears
// noise from), `scream` (Old Hob's cry at half health).

/** @type {Record<string, any>} */
export const MONSTERS_CAVES = {
  // drawn to any light: a lit lantern, a fire, a heir glowing from a glowcap
  lampmoth: { name: 'Lamp-moth', family: 'beast', hp: 22, dmg: 3, speed: 6.0, range: 1.2, atk: 0.8, xp: 0.6, r: 0.35, aggro: 4, model: 'bog_wisp', scale: 0.8, special: 'lightdraw', drops: { glowcap: [0, 1] }, gold: [0, 2] },
  // blind: comes to noise, and keeps out of the light unless struck from it
  hushhob: { name: 'Hush-hob', family: 'beast', hp: 110, dmg: 12, speed: 4.4, range: 1.8, atk: 1.4, xp: 2.0, r: 0.7, aggro: 3, model: 'knocker', scale: 1.5, special: 'hearing', blind: true, hear: 14, drops: { hide: [1, 2], ore: [0, 1] }, gold: [3, 8] },
  // travels under the floor and comes up under you
  blindworm: { name: 'Blindworm', family: 'beast', hp: 160, dmg: 15, speed: 2.2, range: 2.2, atk: 2.6, xp: 2.6, r: 1.0, aggro: 8, model: 'greenteeth', scale: 1.4, special: 'burrow', blind: true, slam: { r: 2.6, wind: 1.0 }, drops: { hide: [1, 3], jet: [0, 1] }, gold: [4, 10] },
  // keepers of the deep halls: the Knucker in the flooded networks, Old Hob in the dry
  knucker: { name: 'The Knucker', family: 'beast', hp: 420, dmg: 14, speed: 3.6, range: 2.8, atk: 2.2, xp: 12, r: 1.6, aggro: 10, elite: true, model: 'greenteeth', scale: 2.4, special: 'dive', slam: { r: 4, wind: 1.4 }, summon: { type: 'greenteeth', n: 1, every: 20, max: 2 }, enrage: 0.3, drops: { jet: [2, 4], gel: [2, 4] }, gold: [40, 70] },
  old_hob: { name: 'Old Hob', family: 'beast', hp: 400, dmg: 15, speed: 3.2, range: 2.4, atk: 1.8, xp: 12, r: 1.4, aggro: 3, elite: true, model: 'knocker', scale: 2.3, special: 'hearing', blind: true, hear: 20, scream: true, slam: { r: 3.4, wind: 1.2 }, summon: { type: 'hushhob', n: 1, every: 18, max: 2 }, enrage: 0.3, drops: { jet: [2, 4], ore: [2, 4] }, gold: [40, 70] },
  // the end of The Last Shift: the mining crew's foreman, risen in the Sump
  foremans_bones: { name: "Foreman's Bones", family: 'undead', hp: 320, dmg: 13, speed: 3.2, range: 2.2, atk: 1.8, xp: 10, r: 0.9, aggro: 10, elite: true, model: 'skeleton', scale: 1.7, special: 'foreman', slam: { r: 3.2, wind: 1.2 }, summon: { type: 'skeleton', n: 1, every: 16, max: 2 }, enrage: 0.3, drops: { dust: [3, 6], jet: [1, 2] }, gold: [30, 50] },
};

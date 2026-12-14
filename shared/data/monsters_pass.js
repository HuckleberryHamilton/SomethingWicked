// @ts-check
// rev10: monsters of the mountain passes (built by the PASS half). Merged into MONSTERS by
// shared/data/monsters.js, so this half never touches that file. Same fields
// as MONSTERS, plus `special`: a behaviour key looked up in shared/sim/specials.js
// (the behaviours live in shared/sim/pass.js), and `chill`: cold added to an heir
// per hit landed (0..1 of the meter).

/** @type {Record<string, any>} */
export const MONSTERS_PASS = {
  // grazes, fights only when struck; its butt shoves you downhill
  crag_goat: { name: 'Crag Goat', family: 'beast', hp: 60, dmg: 6, speed: 4.8, range: 1.5, atk: 1.6, xp: 0.8, r: 0.6, aggro: 0, special: 'neutral', drops: { hide: [1, 2] }, gold: [0, 2] },
  // hunts in packs: one howl pulls every frost wolf near in
  frost_wolf: { name: 'Frost Wolf', family: 'beast', hp: 58, dmg: 7.5, speed: 5.6, range: 1.5, atk: 0.95, xp: 1.5, r: 0.62, aggro: 9, special: 'pack', chill: 0.03, drops: { hide: [1, 2], frostwort: [0, 1] }, gold: [2, 5] },
  // Jack Frost's little ones: they throw hail
  frostling: { name: 'Frostling', family: 'beast', hp: 40, dmg: 7, speed: 3.6, range: 6.5, atk: 1.8, xp: 1.2, r: 0.42, aggro: 8.5, ranged: true, chill: 0.05, drops: { frostwort: [0, 1], stone: [0, 1] }, gold: [1, 4] },
  // the summit keepers: standing stones by day; they wake on Raid Night and in winter
  cailleach: { name: 'The Cailleach', family: 'beast', hp: 320, dmg: 12, speed: 2.8, range: 7, atk: 1.9, xp: 9, r: 1.3, aggro: 10, ranged: true, elite: true, special: 'sleeper', chill: 0.08, slam: { r: 3.6, wind: 1.3 }, root: 1.0, summon: { type: 'frostling', n: 2, every: 15, max: 4 }, enrage: 0.3, drops: { frostwort: [4, 8], skyiron: [1, 2] }, gold: [30, 50] },
  grey_man: { name: 'The Grey Man', family: 'beast', hp: 360, dmg: 14, speed: 3.4, range: 2.4, atk: 2.0, xp: 9, r: 1.4, aggro: 10, elite: true, special: 'sleeper', dread: true, slam: { r: 3.2, wind: 1.1 }, enrage: 0.3, drops: { hide: [3, 5], skyiron: [1, 2] }, gold: [30, 50] },
};

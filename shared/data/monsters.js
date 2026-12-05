// @ts-check
// The valley's PvE. Stats are at level 1 and scale with level.
// family groups kills on the ledger: gorb, beast, undead, boss.

export const MONSTERS = {
  gorblet: { name: 'Gorblet', family: 'gorb', hp: 34, dmg: 5, speed: 3.1, range: 1.3, atk: 1.3, xp: 1, r: 0.45, aggro: 6, drops: { gel: [0, 1] }, gold: [1, 3] },
  gorb: { name: 'Gorb', family: 'gorb', hp: 70, dmg: 8, speed: 3.3, range: 1.6, atk: 1.35, xp: 1.4, r: 0.7, aggro: 7, drops: { gel: [1, 2] }, gold: [2, 6] },
  ashwolf: { name: 'Ashwolf', family: 'beast', hp: 52, dmg: 7, speed: 5.4, range: 1.5, atk: 0.95, xp: 1.3, r: 0.6, aggro: 8, drops: { hide: [1, 2] }, gold: [1, 4] },
  gorb_shaman: { name: 'Gorb Shaman', family: 'gorb', hp: 58, dmg: 10, speed: 3, range: 7, atk: 2.1, xp: 1.6, r: 0.65, aggro: 8.5, ranged: true, drops: { gel: [1, 2], herb: [0, 2] }, gold: [3, 8] },
  gorb_brute: { name: 'Gorb Brute', family: 'gorb', hp: 210, dmg: 19, speed: 2.7, range: 2.2, atk: 2.8, xp: 3, r: 1.1, aggro: 7, slam: { r: 2.8, wind: 0.85 }, drops: { gel: [2, 4], ore: [0, 2] }, gold: [6, 14] },
  barrow_wight: { name: 'Barrow Wight', family: 'undead', hp: 118, dmg: 10, speed: 3.2, range: 5.5, atk: 2.4, xp: 2.2, r: 0.7, aggro: 9, ranged: true, drain: 0.4, drops: { dust: [1, 2] }, gold: [5, 12] },
  gorb_mother: { name: 'The Gorb Mother', family: 'boss', hp: 1150, dmg: 20, speed: 2.4, range: 3.4, atk: 2.6, xp: 60, r: 2.6, aggro: 11, boss: true, slam: { r: 5.5, wind: 2 }, summon: { type: 'gorblet', n: 3, every: 17, max: 8, lvl: 18 }, enrage: 0.3, drops: { gel: [10, 16], moonshard: [3, 6], dust: [3, 5] }, gold: [120, 220] },
  // Lair keepers: elites that guard a lair's last wave. model/scale reuse a
  // base monster's mesh; summon brings adds on a timer; enrage below a hp fraction.
  ash_matriarch: { name: 'Ashwolf Matriarch', family: 'beast', hp: 240, dmg: 7.5, speed: 5.6, range: 1.8, atk: 1.1, xp: 7, r: 0.95, aggro: 10, elite: true, model: 'ashwolf', scale: 1.7, summon: { type: 'ashwolf', n: 1, every: 14, max: 2 }, enrage: 0.3, drops: { hide: [4, 7] }, gold: [18, 34] },
  broodkeeper: { name: 'Gorb Broodkeeper', family: 'gorb', hp: 330, dmg: 15, speed: 2.8, range: 2.4, atk: 2.4, xp: 8, r: 1.4, aggro: 9, elite: true, model: 'gorb_brute', scale: 1.3, slam: { r: 3.4, wind: 1.15 }, summon: { type: 'gorblet', n: 3, every: 13, max: 5 }, enrage: 0.3, drops: { gel: [5, 9], ore: [1, 3] }, gold: [20, 38] },
  hexed_shaman: { name: 'Hexed Shaman', family: 'gorb', hp: 230, dmg: 12, speed: 3, range: 7.5, atk: 1.9, xp: 7.5, r: 1.0, aggro: 10, ranged: true, elite: true, model: 'gorb_shaman', scale: 1.6, slam: { r: 3.2, wind: 1.25 }, summon: { type: 'gorb', n: 1, every: 16, max: 2 }, enrage: 0.3, drops: { gel: [3, 6], herb: [3, 6] }, gold: [22, 40] },
  barrow_king: { name: 'Barrow King', family: 'undead', hp: 300, dmg: 11, speed: 3.1, range: 6, atk: 2.2, xp: 9, r: 1.1, aggro: 10, ranged: true, drain: 0.45, elite: true, model: 'barrow_wight', scale: 1.6, slam: { r: 3.6, wind: 1.35 }, summon: { type: 'barrow_wight', n: 1, every: 18, max: 2 }, enrage: 0.3, drops: { dust: [3, 6], moonshard: [0, 1] }, gold: [26, 46] },
};

/** Mesh a monster type is drawn with, and its size multiplier. */
export const modelOf = (type) => MONSTERS[type]?.model || type;
export const scaleOf = (type) => MONSTERS[type]?.scale || 1;

export const MONSTER_RESPAWN = 28;
export const BOSS_RESPAWN = 300;

/** @param {string} type @param {number} lvl */
export function monsterStats(type, lvl) {
  const d = MONSTERS[type];
  return {
    maxHp: Math.round(d.hp * (1 + 0.32 * (lvl - 1))),
    dmg: d.dmg * (1 + 0.17 * (lvl - 1)),
    armor: 1 + lvl * 1.1,
  };
}

export const FAMILY_NAMES = {
  gorb: ['gorb', 'gorbs'],
  beast: ['beast', 'beasts'],
  undead: ['wight', 'wights'],
  boss: ['Mother', 'Mothers'],
};

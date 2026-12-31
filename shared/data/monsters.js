// @ts-check
// The valley's PvE. Stats are at level 1 and scale with level.
// family groups kills on the ledger: gorb, beast, undead, boss.
import { MONSTERS_PASS } from './monsters_pass.js';
import { MONSTERS_CAVES } from './monsters_caves.js';

export const MONSTERS = {
  gorblet: { name: 'Gorblet', family: 'gorb', hp: 34, dmg: 5, speed: 3.1, range: 1.3, atk: 1.3, xp: 1, r: 0.45, aggro: 6, drops: { gel: [0, 1] }, gold: [1, 3] },
  gorb: { name: 'Gorb', family: 'gorb', hp: 70, dmg: 8, speed: 3.3, range: 1.6, atk: 1.35, xp: 1.4, r: 0.7, aggro: 7, drops: { gel: [1, 2] }, gold: [2, 6] },
  ashwolf: { name: 'Ashwolf', family: 'beast', hp: 52, dmg: 7, speed: 5.4, range: 1.5, atk: 0.95, xp: 1.3, r: 0.6, aggro: 8, drops: { hide: [1, 2] }, gold: [1, 4] },
  gorb_shaman: { name: 'Gorb Shaman', family: 'gorb', hp: 58, dmg: 10, speed: 3, range: 7, atk: 2.1, xp: 1.6, r: 0.65, aggro: 8.5, ranged: true, drops: { gel: [1, 2], herb: [0, 2] }, gold: [3, 8] },
  gorb_brute: { name: 'Gorb Brute', family: 'gorb', hp: 210, dmg: 19, speed: 2.7, range: 2.2, atk: 2.8, xp: 3, r: 1.1, aggro: 7, slam: { r: 2.8, wind: 0.85 }, drops: { gel: [2, 4], ore: [0, 2] }, gold: [6, 14] },
  barrow_wight: { name: 'Barrow Wight', family: 'undead', hp: 118, dmg: 10, speed: 3.2, range: 5.5, atk: 2.4, xp: 2.2, r: 0.7, aggro: 9, ranged: true, drain: 0.4, drops: { dust: [1, 2] }, gold: [5, 12] },
  // creatures of the regions (and the delves)
  thornling: { name: 'Thornling', family: 'beast', hp: 62, dmg: 7, speed: 2.9, range: 1.6, atk: 1.4, xp: 1.4, r: 0.55, aggro: 7, root: 0.6, drops: { herb: [1, 2], timber: [0, 1] }, gold: [1, 4] },
  bog_wisp: { name: 'Bog Wisp', family: 'undead', hp: 46, dmg: 9, speed: 3.9, range: 6.5, atk: 2.0, xp: 1.5, r: 0.45, aggro: 8.5, ranged: true, drain: 0.25, drops: { herb: [0, 2], dust: [0, 1] }, gold: [2, 6] },
  skeleton: { name: 'Restless Bones', family: 'undead', hp: 64, dmg: 9, speed: 3.6, range: 1.7, atk: 1.2, xp: 1.4, r: 0.5, aggro: 8, drops: { dust: [0, 2] }, gold: [2, 7] },
  // v0.3 additions: one for each stretch of country that had none of its own
  // hedge boar of the meadows and farms: lowers its tusks (a short, red-ringed gore) before it charges in
  bristleback: { name: 'Bristleback', family: 'beast', hp: 88, dmg: 8, speed: 4.4, range: 1.6, atk: 1.5, xp: 1.5, r: 0.75, aggro: 6.5, slam: { r: 1.9, wind: 0.6 }, drops: { hide: [1, 2], herb: [0, 1] }, gold: [2, 6] },
  // the hinterlands' crows: fast, frail, and never alone
  carrion_crow: { name: 'Carrion Crow', family: 'beast', hp: 28, dmg: 5, speed: 6.4, range: 1.4, atk: 0.85, xp: 0.9, r: 0.4, aggro: 9.5, drops: { hide: [0, 1], dust: [0, 1] }, gold: [1, 3] },
  // grave-eater of the ashen middle and the crypts: every bite it lands mends it
  ghoul: { name: 'Barrow Ghoul', family: 'undead', hp: 92, dmg: 10, speed: 4.2, range: 1.7, atk: 1.25, xp: 1.9, r: 0.6, aggro: 8.5, drain: 0.35, drops: { dust: [1, 2], ore: [0, 1] }, gold: [4, 10] },
  // a heap of standing stones that got up: slow, and its fist comes down hard
  cairn_troll: { name: 'Cairn Troll', family: 'beast', hp: 250, dmg: 18, speed: 2.6, range: 2.4, atk: 2.8, xp: 3.3, r: 1.15, aggro: 7, slam: { r: 3.0, wind: 1.0 }, drops: { stone: [2, 4], ore: [1, 2] }, gold: [7, 15] },
  // v0.4 content pass: the rest of the country gets its own folk terrors
  // Jenny Greenteeth of the fens: waits in the black water and takes your ankles
  greenteeth: { name: 'Greenteeth', family: 'beast', hp: 84, dmg: 9, speed: 3.4, range: 1.7, atk: 1.45, xp: 1.6, r: 0.6, aggro: 6, root: 0.9, rootChance: 0.45, drops: { herb: [1, 2], gel: [0, 1] }, gold: [2, 7] },
  // the black dog of the moors: one of it, eyes like coals, and it leaps
  black_shuck: { name: 'Black Shuck', family: 'beast', hp: 120, dmg: 11, speed: 5.9, range: 1.8, atk: 1.15, xp: 2.1, r: 0.85, aggro: 9.5, slam: { r: 1.8, wind: 0.5 }, drops: { hide: [2, 3] }, gold: [4, 10] },
  // spriggans of the woods: small, spiteful, and they throw things
  spriggan: { name: 'Spriggan', family: 'beast', hp: 38, dmg: 6, speed: 3.6, range: 6, atk: 1.7, xp: 1.1, r: 0.4, aggro: 8, ranged: true, drops: { timber: [0, 1], herb: [0, 1] }, gold: [1, 4] },
  // knockers of the old mines: you hear them in the rock before you see them
  knocker: { name: 'Knocker', family: 'gorb', hp: 70, dmg: 9, speed: 3.8, range: 1.6, atk: 1.2, xp: 1.5, r: 0.5, aggro: 7.5, drops: { ore: [1, 2], stone: [0, 1] }, gold: [3, 8] },
  // gloomweavers of the deep caves: web first, bite after
  gloomweaver: { name: 'Gloomweaver', family: 'beast', hp: 66, dmg: 8, speed: 4.6, range: 1.6, atk: 1.25, xp: 1.4, r: 0.7, aggro: 8, root: 1.0, rootChance: 0.35, drops: { hide: [1, 2] }, gold: [2, 6] },
  // risen heirs (behind the REVENANTS switch): a fallen heir walks the middle
  // again under their own name, for anyone brave enough to lay them down
  revenant_w: { name: 'Revenant', family: 'undead', hp: 150, dmg: 11, speed: 3.6, range: 5.5, atk: 1.6, xp: 4, r: 0.55, aggro: 9, ranged: true, drain: 0.3, elite: true, model: 'witch', scale: 1.15, drops: { dust: [2, 4] }, gold: [10, 24] },
  revenant_h: { name: 'Revenant', family: 'undead', hp: 150, dmg: 11, speed: 3.6, range: 5.5, atk: 1.6, xp: 4, r: 0.55, aggro: 9, ranged: true, drain: 0.3, elite: true, model: 'hunter', scale: 1.15, drops: { dust: [2, 4] }, gold: [10, 24] },
  // creatures that fight for players (druid and tracker summons, siren illusions)
  spirit_wolf: { name: 'Spirit Wolf', family: 'beast', hp: 60, dmg: 6, speed: 6.6, range: 1.5, atk: 1.0, xp: 0, r: 0.55, aggro: 9, model: 'ashwolf', scale: 0.9, pet: true, drops: {}, gold: [0, 0] },
  bear: { name: 'Wild Bear', family: 'beast', hp: 220, dmg: 12, speed: 5.6, range: 2.0, atk: 1.5, xp: 0, r: 1.0, aggro: 9, model: 'bear', pet: true, drops: {}, gold: [0, 0] },
  hound: { name: 'Hunting Hound', family: 'beast', hp: 60, dmg: 6, speed: 6.6, range: 1.5, atk: 1.0, xp: 0, r: 0.55, aggro: 9, model: 'ashwolf', scale: 0.8, pet: true, drops: {}, gold: [0, 0] },
  mastiff: { name: 'War Mastiff', family: 'beast', hp: 220, dmg: 12, speed: 5.6, range: 2.0, atk: 1.5, xp: 0, r: 0.9, aggro: 9, model: 'ashwolf', scale: 1.45, pet: true, drops: {}, gold: [0, 0] },
  illusion_w: { name: 'Illusion', family: 'beast', hp: 40, dmg: 0, speed: 6.2, range: 1, atk: 99, xp: 0, r: 0.5, aggro: 0, model: 'witch', pet: true, decoy: true, drops: {}, gold: [0, 0] },
  illusion_h: { name: 'Illusion', family: 'beast', hp: 40, dmg: 0, speed: 6.2, range: 1, atk: 99, xp: 0, r: 0.5, aggro: 0, model: 'hunter', pet: true, decoy: true, drops: {}, gold: [0, 0] },
  // rev18: the callings' third creatures, and the hunters' tripod gun
  white_hart: { name: 'White Hart', family: 'beast', hp: 160, dmg: 9, speed: 5.8, range: 1.9, atk: 1.5, xp: 0, r: 0.8, aggro: 9, pet: true, aura: { r: 6, mend: 0.0075 }, drops: {}, gold: [0, 0] },
  peregrine: { name: 'Peregrine', family: 'beast', hp: 60, dmg: 9, speed: 9, range: 1.3, atk: 1.35, xp: 0, r: 0.4, aggro: 11, pet: true, marks: 0.12, drops: {}, gold: [0, 0] },
  spring_gun: { name: 'Spring Gun', family: 'beast', hp: 90, dmg: 6, speed: 0, range: 9, atk: 0.75, xp: 0, r: 0.45, aggro: 9, ranged: true, still: true, shot: 'bolt', pet: true, drops: {}, gold: [0, 0] },
  gorb_mother: { name: 'The Gorb Mother', family: 'boss', hp: 1150, dmg: 20, speed: 2.4, range: 3.4, atk: 2.6, xp: 60, r: 2.6, aggro: 11, boss: true, slam: { r: 5.5, wind: 2 }, summon: { type: 'gorblet', n: 3, every: 17, max: 8, lvl: 18 }, enrage: 0.3, drops: { gel: [10, 16], moonshard: [3, 6], dust: [3, 5] }, gold: [120, 220] },
  // Lair keepers: elites that guard a lair's last wave. model/scale reuse a
  // base monster's mesh; summon brings adds on a timer; enrage below a hp fraction.
  ash_matriarch: { name: 'Ashwolf Matriarch', family: 'beast', hp: 240, dmg: 7.5, speed: 5.6, range: 1.8, atk: 1.1, xp: 7, r: 0.95, aggro: 10, elite: true, model: 'ashwolf', scale: 1.7, summon: { type: 'ashwolf', n: 1, every: 14, max: 2 }, enrage: 0.3, drops: { hide: [4, 7] }, gold: [18, 34] },
  broodkeeper: { name: 'Gorb Broodkeeper', family: 'gorb', hp: 330, dmg: 15, speed: 2.8, range: 2.4, atk: 2.4, xp: 8, r: 1.4, aggro: 9, elite: true, model: 'gorb_brute', scale: 1.3, slam: { r: 3.4, wind: 1.15 }, summon: { type: 'gorblet', n: 3, every: 13, max: 5 }, enrage: 0.3, drops: { gel: [5, 9], ore: [1, 3] }, gold: [20, 38] },
  hexed_shaman: { name: 'Hexed Shaman', family: 'gorb', hp: 230, dmg: 12, speed: 3, range: 7.5, atk: 1.9, xp: 7.5, r: 1.0, aggro: 10, ranged: true, elite: true, model: 'gorb_shaman', scale: 1.6, slam: { r: 3.2, wind: 1.25 }, summon: { type: 'gorb', n: 1, every: 16, max: 2 }, enrage: 0.3, drops: { gel: [3, 6], herb: [3, 6] }, gold: [22, 40] },
  thorn_mother: { name: 'The Thornmother', family: 'beast', hp: 290, dmg: 10, speed: 2.6, range: 2.2, atk: 1.6, xp: 8.5, r: 1.2, aggro: 10, elite: true, model: 'thornling', scale: 2.2, root: 1.1, slam: { r: 3.4, wind: 1.2 }, summon: { type: 'thornling', n: 2, every: 15, max: 4 }, enrage: 0.3, drops: { herb: [4, 8], timber: [2, 4] }, gold: [22, 40] },
  barrow_king: { name: 'Barrow King', family: 'undead', hp: 300, dmg: 11, speed: 3.1, range: 6, atk: 2.2, xp: 9, r: 1.1, aggro: 10, ranged: true, drain: 0.45, elite: true, model: 'barrow_wight', scale: 1.6, slam: { r: 3.6, wind: 1.35 }, summon: { type: 'barrow_wight', n: 1, every: 18, max: 2 }, enrage: 0.3, drops: { dust: [3, 6], moonshard: [0, 1] }, gold: [26, 46] },
  // rev10: the passes and the caves keep their own lists
  ...MONSTERS_PASS,
  ...MONSTERS_CAVES,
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

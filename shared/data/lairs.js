// @ts-check
// Lairs: small solo / party micro-raids scattered through the havens,
// frontiers and hinterlands. Rouse one at its altar, clear two waves, then
// its keeper. The lair is claimed by whoever roused it: other players can
// watch, but cannot steal the fight or the chest.

/**
 * waves: [type, count] lists; the last wave is the keeper and its guard.
 * where: which parts of the valley the lair kind appears in.
 */
export const LAIR_KINDS = {
  den: {
    name: 'Den', keeper: 'ash_matriarch', where: ['haven', 'hinterland', 'frontier'],
    waves: [[['ashwolf', 2]], [['ashwolf', 2], ['gorblet', 1]], [['ash_matriarch', 1]]],
    prefixes: ['Mossjaw', 'Cinderpelt', 'Gnawbone', 'Hollowfang', 'Briarhowl', 'Emberden'],
  },
  nest: {
    name: 'Nest', keeper: 'broodkeeper', where: ['haven', 'frontier'],
    waves: [[['gorblet', 4]], [['gorblet', 3], ['gorb', 2]], [['broodkeeper', 1], ['gorblet', 2]]],
    prefixes: ['Brinewart', 'Slopmire', 'Gorbling', 'Puddlemaw', 'Wartwallow', 'Blistergut'],
  },
  circle: {
    name: 'Circle', keeper: 'hexed_shaman', where: ['hinterland', 'frontier'],
    waves: [[['gorb', 2], ['gorb_shaman', 1]], [['gorb_shaman', 2], ['gorb', 1]], [['hexed_shaman', 1], ['gorb', 1]]],
    prefixes: ['Thrumming', 'Ashdrum', 'Greasefire', 'Muttering', 'Bonechant', 'Smokeleaf'],
  },
  barrow: {
    name: 'Barrow', keeper: 'barrow_king', where: ['hinterland'], minLvl: 9,
    waves: [[['barrow_wight', 2]], [['barrow_wight', 2], ['gorb', 1]], [['barrow_king', 1]]],
    prefixes: ['Old King’s', 'Weeping', 'Lantern', 'Saltgrave', 'Hushed', 'Crowbone'],
  },
};

/** Seconds to clear a lair once roused. */
export const LAIR_TIME = 180;
/** Seconds before the same House can rouse the same lair again. */
export const LAIR_HOUSE_CD = 240;
/** Seconds a lair rests after any run before anyone can rouse it. */
export const LAIR_REST = 25;

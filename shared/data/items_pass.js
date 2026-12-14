// @ts-check
// rev10: resources, gear, decor and recipes of the mountain passes (built by the PASS half).
// Spread into the main tables in shared/data/items.js. Adding keys is save-safe.

/** @type {Record<string, {name:string, icon:string}>} */
export const RESOURCES_PASS = {
  // a pale, furred herb that grows only above the snowline
  frostwort: { name: 'Frostwort', icon: 'mat-frostwort' },
  // fallen star-iron, found only on the Tor of each pass
  skyiron: { name: 'Sky-iron', icon: 'mat-skyiron' },
};

/** @type {Record<string, any>} */
export const ITEMS_PASS = {
  // warm gear: warmth slows the cold (capped at 0.6 in all), grip keeps your feet on ice
  sheepskin_cowl: { name: 'Sheepskin Cowl', slot: 'hat', fac: 'witch', wit: 0.1, hp: 12, warm: 0.35, tier: 2, icon: 'wg-sheepskin-cowl' },
  trappers_cap: { name: "Trapper's Cap", slot: 'hat', fac: 'hunter', crit: 0.03, wit: 0.08, hp: 12, warm: 0.35, tier: 2, icon: 'hg-trappers-cap' },
  felted_boots: { name: 'Felted Boots', slot: 'boots', fac: 'witch', arm: 1.4, hp: 6, warm: 0.2, grip: 1, nimble: 0.06, tier: 2, icon: 'wg-felted-boots' },
  crampons: { name: 'Hobnail Crampons', slot: 'boots', fac: 'hunter', arm: 1.8, hp: 6, warm: 0.15, grip: 1, nimble: 0.06, tier: 2, icon: 'hg-crampons' },
  goatwool_robe: { name: 'Goatwool Robe', slot: 'armor', fac: 'witch', arm: 5.6, hp: 22, warm: 0.3, tier: 2, icon: 'wg-goatwool-robe' },
  sheepskin_coat: { name: 'Sheepskin Coat', slot: 'armor', fac: 'hunter', arm: 6.2, hp: 20, warm: 0.3, tier: 2, icon: 'hg-sheepskin-coat' },
  hearthcoal: { name: 'Hearthcoal Locket', slot: 'trinket', hp: 16, warm: 0.25, tier: 2, icon: 'tr-hearthcoal-locket' },
  // the summit keepers' trophies (never crafted, never found anywhere else)
  winterstone: { name: 'Winterstone', slot: 'trinket', crit: 0.05, hp: 30, warm: 0.5, tier: 3, icon: 'tr-winterstone', trophy: 'cailleach' },
  mistbound_brooch: { name: 'Mistbound Brooch', slot: 'trinket', crit: 0.04, hp: 30, swift: 0.05, warm: 0.5, tier: 3, icon: 'tr-mistbound-brooch', trophy: 'grey_man' },
  // sky-iron weapons: a tier-3 road that runs through the mountain instead of the moonshard
  thunderstone_rod: { name: 'Thunderstone Rod', slot: 'weapon', fac: 'witch', kind: 'ranged', pow: 10.6, crit: 0.03, tier: 3, icon: 'wg-thunderstone-rod' },
  skyiron_arbalest: { name: 'Sky-iron Arbalest', slot: 'weapon', fac: 'hunter', kind: 'ranged', pow: 11.4, swift: -0.03, tier: 3, icon: 'hg-skyiron-arbalest' },
  // the Lost Shepherd's prize
  shepherd_hood: { name: "Thorne's Shepherd Hood", slot: 'hat', crit: 0.03, wit: 0.12, hp: 16, warm: 0.4, tier: 2, icon: 'hg-shepherd-hood', trophy: 'lost_shepherd' },
};

/** Hats and boots of the pass, as drawn on the heir (merged into looks.js). */
/** @type {Record<string, {shape:'cone'|'hood'|'brim'|'tricorn'|'cap'|'tall', c:string, band:string, f?:string}>} */
export const HAT_LOOK_PASS = {
  sheepskin_cowl: { shape: 'hood', c: '#d8cdb8', band: '#6b4a2b' },
  trappers_cap: { shape: 'cap', c: '#8a6a48', band: '#e8dcc0', f: '#f2efe6' },
  shepherd_hood: { shape: 'hood', c: '#5c5a4a', band: '#c9a463' },
};
/** @type {Record<string, {c:string, cuff:string, plate?:string}>} */
export const BOOT_LOOK_PASS = {
  felted_boots: { c: '#6e5f52', cuff: '#e8dcc0' },
  crampons: { c: '#3d2b1d', cuff: '#8a8478', plate: '#b8bcc4' },
};

/** @type {Record<string, any>} */
export const DECOR_PASS = {
  rams_skull: { name: "Ram's skull", fac: 'hunter', comfort: 3, cost: { hide: 2, stone: 2, gold: 20 } },
  frost_wreath: { name: 'Frost wreath', fac: 'witch', comfort: 3, cost: { frostwort: 4, timber: 2, gold: 20 } },
  fell_cairn: { name: 'Fell cairn', comfort: 2, cost: { stone: 8, gold: 10 } },
};

/** @type {any[]} */
export const RECIPES_PASS = [
  // tier 2 warm gear: hide and frostwort
  { id: 'sheepskin_cowl', cat: 'gear', out: { item: 'sheepskin_cowl' }, cost: { hide: 5, frostwort: 3, gold: 85 } },
  { id: 'trappers_cap', cat: 'gear', out: { item: 'trappers_cap' }, cost: { hide: 5, frostwort: 3, gold: 85 } },
  { id: 'felted_boots', cat: 'gear', out: { item: 'felted_boots' }, cost: { hide: 4, frostwort: 3, timber: 1, gold: 85 } },
  { id: 'crampons', cat: 'gear', out: { item: 'crampons' }, cost: { hide: 4, frostwort: 2, ore: 4, gold: 85 } },
  { id: 'goatwool_robe', cat: 'gear', out: { item: 'goatwool_robe' }, cost: { hide: 6, frostwort: 4, herb: 2, gold: 95 } },
  { id: 'sheepskin_coat', cat: 'gear', out: { item: 'sheepskin_coat' }, cost: { hide: 7, frostwort: 4, gold: 95 } },
  { id: 'hearthcoal', cat: 'gear', out: { item: 'hearthcoal' }, cost: { frostwort: 4, stone: 2, ore: 2, gold: 80 } },
  // tier 3 sky-iron
  { id: 'thunderstone_rod', cat: 'gear', out: { item: 'thunderstone_rod' }, cost: { skyiron: 4, frostwort: 3, timber: 4, gold: 300 } },
  { id: 'skyiron_arbalest', cat: 'gear', out: { item: 'skyiron_arbalest' }, cost: { skyiron: 4, frostwort: 3, ore: 6, gold: 300 } },
];

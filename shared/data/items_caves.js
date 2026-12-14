// @ts-check
// rev10: resources, gear, decor and recipes of the caves (built by the CAVES half).
// Spread into the main tables in shared/data/items.js. Adding keys is save-safe.
// `dark` is metres of sight below ground (a hunter's lamp, a witch's night-eye).

/** @type {Record<string, {name:string, icon:string}>} */
export const RESOURCES_CAVES = {
  // a pale mushroom: you glow a little after picking one (and the moths notice)
  glowcap: { name: 'Glowcap', icon: 'mat-glowcap' },
  // mourning stone from seams near the deep halls
  jet: { name: 'Jet', icon: 'mat-jet' },
};
/** @type {Record<string, any>} */
export const ITEMS_CAVES = {
  owlglass_hood: { name: 'Owlglass Hood', slot: 'hat', fac: 'witch', wit: 0.1, hp: 10, dark: 2, tier: 2, icon: 'wg-owlglass-hood' },
  miners_helm: { name: "Miner's Helm", slot: 'hat', fac: 'hunter', wit: 0.06, crit: 0.03, hp: 14, dark: 3, tier: 2, icon: 'hg-miners-helm' },
  // the canary goes quiet near bad air
  canary_cage: { name: "Miner's Canary", slot: 'trinket', hp: 16, tier: 1, icon: 'tr-miners-canary', canary: true },
  mourning_brooch: { name: 'Jet Mourning Brooch', slot: 'trinket', crit: 0.05, hp: 32, leech: 0.03, tier: 3, icon: 'tr-mourning-brooch' },
  // trophies of the deep halls' keepers
  knucker_scale: { name: 'Knucker Scale', slot: 'trinket', hp: 36, thorns: 0.12, swift: 0.03, tier: 3, icon: 'tr-knucker-scale', trophy: 'knucker' },
  hobs_ear: { name: "Hob's Ear", slot: 'trinket', crit: 0.05, swift: 0.04, dark: 3, tier: 3, icon: 'tr-hobs-ear', trophy: 'old_hob' },
  // the prize at the end of The Last Shift (never loot: it is the crew's own lamp)
  vanes_pit_lamp: { name: "Vane's Pit Lamp", slot: 'trinket', crit: 0.03, hp: 22, dark: 3, tier: 2, icon: 'tr-pit-lamp', trophy: 'foremans_bones' },
};
/** @type {Record<string, any>} */
export const DECOR_CAVES = {
  jet_candlestand: { name: 'Jet candlestand', fac: 'witch', comfort: 4, cost: { jet: 2, gel: 2, gold: 40 } },
  pit_lamp: { name: 'Pit lamp', fac: 'hunter', comfort: 3, cost: { glowcap: 3, ore: 2, gold: 30 } },
  glowcap_jar: { name: 'Glowcap jar', comfort: 2, cost: { glowcap: 4, stone: 1, gold: 15 } },
};
/** @type {any[]} */
export const RECIPES_CAVES = [
  { id: 'canary_cage', cat: 'gear', out: { item: 'canary_cage' }, cost: { ore: 2, timber: 3, glowcap: 1, gold: 25 } },
  { id: 'owlglass_hood', cat: 'gear', out: { item: 'owlglass_hood' }, cost: { glowcap: 3, herb: 4, gel: 2, gold: 85 } },
  { id: 'miners_helm', cat: 'gear', out: { item: 'miners_helm' }, cost: { glowcap: 3, ore: 4, hide: 2, gold: 85 } },
  { id: 'mourning_brooch', cat: 'gear', out: { item: 'mourning_brooch' }, cost: { jet: 3, dust: 2, gold: 220 } },
];

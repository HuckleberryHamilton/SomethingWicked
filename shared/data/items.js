// @ts-check
// Items, resources, recipes, decor and home tiers. Pure data.
import { RESOURCES_PASS, ITEMS_PASS, DECOR_PASS, RECIPES_PASS } from './items_pass.js';
import { RESOURCES_CAVES, ITEMS_CAVES, DECOR_CAVES, RECIPES_CAVES } from './items_caves.js';

export const RESOURCES = {
  timber: { name: 'Timber', icon: 'mat-timber' },
  stone: { name: 'Stone', icon: 'mat-stone' },
  herb: { name: 'Herbs', icon: 'mat-herb' },
  ore: { name: 'Iron ore', icon: 'mat-ore' },
  hide: { name: 'Hide', icon: 'mat-hide' },
  gel: { name: 'Gorb gel', icon: 'mat-gel' },
  dust: { name: 'Grave dust', icon: 'mat-dust' },
  moonshard: { name: 'Moonshard', icon: 'mat-moonshard' },
  // rev10: the passes and the caves keep their own lists
  ...RESOURCES_PASS,
  ...RESOURCES_CAVES,
};

export const QUALITY = [
  { name: 'Common', mult: 1, color: '#c9c2b8' },
  { name: 'Fine', mult: 1.12, color: '#7fd18b' },
  { name: 'Rare', mult: 1.26, color: '#6fb4ff' },
  { name: 'Mythic', mult: 1.42, color: '#e08cff' },
];

/** Tier caps the item level a crafted piece can reach. */
export const TIER_CAP = { 1: 9, 2: 17, 3: 25 };

/**
 * Gear. pow = weapon power at item level 1, arm/hp for armor, crit/hp for trinkets.
 * Hats lean on crit and wit (faster AP regen); boots on swift (move speed)
 * and nimble (a shorter dodge cooldown), with a little armor.
 * fac limits who can equip it; omit for shared.
 */
export const ITEMS = {
  // Witch weapons
  hawthorn_wand: { name: 'Hawthorn Wand', slot: 'weapon', fac: 'witch', kind: 'ranged', pow: 4, tier: 1, icon: 'wg-hawthorn-wand' },
  bone_sickle: { name: 'Bone Sickle', slot: 'weapon', fac: 'witch', kind: 'melee', pow: 4.4, tier: 1, icon: 'wg-bone-sickle' },
  blackthorn_staff: { name: 'Blackthorn Staff', slot: 'weapon', fac: 'witch', kind: 'ranged', pow: 7, tier: 2, icon: 'wg-blackthorn-staff' },
  hexed_sickle: { name: 'Hexed Sickle', slot: 'weapon', fac: 'witch', kind: 'melee', pow: 7.6, tier: 2, icon: 'wg-hexed-sickle' },
  moonshard_scepter: { name: 'Moonshard Scepter', slot: 'weapon', fac: 'witch', kind: 'ranged', pow: 11, tier: 3, icon: 'wg-moonshard-scepter' },
  // Hunter weapons
  hand_crossbow: { name: 'Hand Crossbow', slot: 'weapon', fac: 'hunter', kind: 'ranged', pow: 4, tier: 1, icon: 'hg-hand-crossbow' },
  silvered_saber: { name: 'Silvered Saber', slot: 'weapon', fac: 'hunter', kind: 'melee', pow: 4.4, tier: 1, icon: 'hg-silvered-saber' },
  heavy_crossbow: { name: 'Heavy Crossbow', slot: 'weapon', fac: 'hunter', kind: 'ranged', pow: 7, tier: 2, icon: 'hg-heavy-crossbow' },
  wolfsbane_blade: { name: 'Wolfsbane Blade', slot: 'weapon', fac: 'hunter', kind: 'melee', pow: 7.6, tier: 2, icon: 'hg-wolfsbane-blade' },
  moonsilver_repeater: { name: 'Moonsilver Repeater', slot: 'weapon', fac: 'hunter', kind: 'ranged', pow: 11, tier: 3, icon: 'hg-moonsilver-repeater' },
  // v0.4 weapons: lighter or stranger takes on each tier, and a melee top tier for both sides
  rowan_rod: { name: 'Rowan Rod', slot: 'weapon', fac: 'witch', kind: 'ranged', pow: 3.7, swift: 0.05, tier: 1, icon: 'wg-rowan-rod' },
  crowfeather_staff: { name: 'Crowfeather Staff', slot: 'weapon', fac: 'witch', kind: 'ranged', pow: 6.5, leech: 0.03, tier: 2, icon: 'wg-crowfeather-staff' },
  hagbone_reaper: { name: 'Hagbone Reaper', slot: 'weapon', fac: 'witch', kind: 'melee', pow: 11.8, leech: 0.02, tier: 3, icon: 'wg-hagbone-reaper' },
  boar_spear: { name: 'Boar Spear', slot: 'weapon', fac: 'hunter', kind: 'melee', pow: 4.1, crit: 0.03, tier: 1, icon: 'hg-boar-spear' },
  twinshot_crossbow: { name: 'Twinshot Crossbow', slot: 'weapon', fac: 'hunter', kind: 'ranged', pow: 6.5, swift: 0.04, tier: 2, icon: 'hg-twinshot-crossbow' },
  saints_greatsword: { name: "Saint's Greatsword", slot: 'weapon', fac: 'hunter', kind: 'melee', pow: 11.8, crit: 0.04, tier: 3, icon: 'hg-saints-greatsword' },
  // Armor
  patched_robe: { name: 'Patched Robe', slot: 'armor', fac: 'witch', arm: 3, hp: 10, tier: 1, icon: 'wg-patched-robe' },
  hexweave_robe: { name: 'Hexweave Robe', slot: 'armor', fac: 'witch', arm: 6, hp: 26, tier: 2, icon: 'wg-hexweave-robe' },
  starlit_vestments: { name: 'Starlit Vestments', slot: 'armor', fac: 'witch', arm: 10, hp: 48, tier: 3, icon: 'wg-starlit-vestments' },
  oilskin_coat: { name: 'Oilskin Coat', slot: 'armor', fac: 'hunter', arm: 3.4, hp: 8, tier: 1, icon: 'hg-oilskin-coat' },
  brigandine: { name: 'Brigandine', slot: 'armor', fac: 'hunter', arm: 6.6, hp: 22, tier: 2, icon: 'hg-brigandine' },
  moonsilver_mail: { name: 'Moonsilver Mail', slot: 'armor', fac: 'hunter', arm: 11, hp: 42, tier: 3, icon: 'hg-moonsilver-mail' },
  mothwing_shawl: { name: 'Mothwing Shawl', slot: 'armor', fac: 'witch', arm: 2.4, hp: 8, swift: 0.06, tier: 1, icon: 'wg-mothwing-shawl' },
  briar_cloak: { name: 'Briar Cloak', slot: 'armor', fac: 'witch', arm: 5.4, hp: 20, thorns: 0.12, tier: 2, icon: 'wg-briar-cloak' },
  rangers_leathers: { name: "Ranger's Leathers", slot: 'armor', fac: 'hunter', arm: 2.8, hp: 6, swift: 0.06, tier: 1, icon: 'hg-rangers-leathers' },
  studded_jerkin: { name: 'Studded Jerkin', slot: 'armor', fac: 'hunter', arm: 6, hp: 18, thorns: 0.12, tier: 2, icon: 'hg-studded-jerkin' },
  // Trinkets (shared)
  hag_stone: { name: 'Hag Stone', slot: 'trinket', crit: 0.04, hp: 0, tier: 1, icon: 'tr-hag-stone' },
  wolf_fang: { name: 'Wolf Fang Cord', slot: 'trinket', crit: 0.01, hp: 18, tier: 1, icon: 'tr-wolf-fang-cord' },
  moon_locket: { name: 'Moon Locket', slot: 'trinket', crit: 0.05, hp: 30, tier: 3, icon: 'tr-moon-locket' },
  rowan_charm: { name: 'Rowan Charm', slot: 'trinket', hp: 12, thorns: 0.08, tier: 1, icon: 'tr-rowan-charm' },
  hare_foot: { name: "Hare's Foot", slot: 'trinket', crit: 0.02, swift: 0.05, tier: 1, icon: 'tr-hares-foot' },
  witch_bottle: { name: 'Witch Bottle', slot: 'trinket', hp: 20, leech: 0.03, tier: 2, icon: 'tr-witch-bottle' },
  saints_finger: { name: "Saint's Finger", slot: 'trinket', crit: 0.03, hp: 26, leech: 0.03, tier: 3, icon: 'tr-saints-finger' },
  // keepers' trophies: only ever taken off a keeper, never crafted or found lying about
  matriarch_tooth: { name: "Matriarch's Tooth", slot: 'trinket', crit: 0.04, hp: 14, leech: 0.02, tier: 1, icon: 'tr-matriarch-tooth', trophy: 'ash_matriarch' },
  broodstone: { name: 'Broodstone', slot: 'trinket', hp: 32, thorns: 0.1, tier: 2, icon: 'tr-broodstone', trophy: 'broodkeeper' },
  hexed_fetish: { name: 'Hexed Fetish', slot: 'trinket', crit: 0.05, leech: 0.03, tier: 2, icon: 'tr-hexed-fetish', trophy: 'hexed_shaman' },
  thorn_heart: { name: "Thorn Mother's Heart", slot: 'trinket', hp: 24, thorns: 0.14, tier: 2, icon: 'tr-thorn-mothers-heart', trophy: 'thorn_mother' },
  barrow_circlet: { name: 'Barrow Circlet', slot: 'trinket', crit: 0.05, hp: 34, swift: 0.04, tier: 3, icon: 'tr-barrow-circlet', trophy: 'barrow_king' },
  // Hats: a sharper eye (crit) and a quicker mind (wit: AP comes back faster)
  pointed_hat: { name: 'Pointed Hat', slot: 'hat', fac: 'witch', crit: 0.03, wit: 0.06, hp: 4, tier: 1, icon: 'wg-pointed-hat' },
  hedge_hood: { name: 'Hedge Hood', slot: 'hat', fac: 'witch', wit: 0.12, hp: 8, tier: 1, icon: 'wg-hedge-hood' },
  owlfeather_hat: { name: 'Owlfeather Hat', slot: 'hat', fac: 'witch', crit: 0.04, wit: 0.12, hp: 14, tier: 2, icon: 'wg-owlfeather-hat' },
  starwoven_hat: { name: 'Starwoven Hat', slot: 'hat', fac: 'witch', crit: 0.06, wit: 0.16, hp: 22, tier: 3, icon: 'wg-starwoven-hat' },
  tricorn: { name: 'Tricorn', slot: 'hat', fac: 'hunter', crit: 0.04, wit: 0.04, hp: 4, tier: 1, icon: 'hg-tricorn' },
  feathercap: { name: 'Feathercap', slot: 'hat', fac: 'hunter', crit: 0.02, wit: 0.08, hp: 10, tier: 1, icon: 'hg-feathercap' },
  plumed_hat: { name: 'Plumed Hat', slot: 'hat', fac: 'hunter', crit: 0.05, wit: 0.1, hp: 12, tier: 2, icon: 'hg-plumed-hat' },
  capotain: { name: "Witchfinder's Capotain", slot: 'hat', fac: 'hunter', crit: 0.07, wit: 0.12, hp: 22, tier: 3, icon: 'hg-capotain' },
  // Boots: a lighter step (swift) and a quicker dodge (nimble)
  red_slippers: { name: 'Red Slippers', slot: 'boots', fac: 'witch', arm: 0.6, swift: 0.06, tier: 1, icon: 'wg-red-slippers' },
  hedgewalkers: { name: 'Hedgewalkers', slot: 'boots', fac: 'witch', arm: 1, hp: 4, nimble: 0.14, tier: 1, icon: 'wg-hedgewalkers' },
  nightwalk_boots: { name: 'Nightwalk Boots', slot: 'boots', fac: 'witch', arm: 1.6, hp: 8, swift: 0.05, nimble: 0.12, tier: 2, icon: 'wg-nightwalk-boots' },
  moonstep_boots: { name: 'Moonstep Boots', slot: 'boots', fac: 'witch', arm: 2.6, hp: 14, swift: 0.06, nimble: 0.2, tier: 3, icon: 'wg-moonstep-boots' },
  red_riding_boots: { name: 'Red Riding Boots', slot: 'boots', fac: 'hunter', arm: 1, swift: 0.05, tier: 1, icon: 'hg-red-riding-boots' },
  hobnail_boots: { name: 'Hobnail Boots', slot: 'boots', fac: 'hunter', arm: 1.4, hp: 4, nimble: 0.12, tier: 1, icon: 'hg-hobnail-boots' },
  trackers_boots: { name: "Tracker's Boots", slot: 'boots', fac: 'hunter', arm: 2, hp: 8, swift: 0.05, nimble: 0.12, tier: 2, icon: 'hg-trackers-boots' },
  silvered_greaves: { name: 'Silvered Greaves', slot: 'boots', fac: 'hunter', arm: 3.4, hp: 14, swift: 0.04, nimble: 0.2, tier: 3, icon: 'hg-silvered-greaves' },
  ...ITEMS_PASS,
  ...ITEMS_CAVES,
};

/** Display name: heirlooms carry their own. @param {{k:string,hn?:string}} it */
export const itemName = (it) => it.hn || ITEMS[it.k]?.name || it.k;

/** @param {{k:string,q:number,il:number}} it */
/**
 * rev27, gear above your level (Ham, Jan 2: "option 1 should be fine"): a
 * piece works at most GEAR_BUFFER item levels above the heir who wears it,
 * and grows into its full strength as they level. Only power, armor and
 * health scale with item level, so only they are held back.
 */
export const GEAR_BUFFER = 5;

/** The item level a piece works at for a wearer of this level (its own, with no wearer given). */
export const worksAt = (it, lvl) => (lvl == null ? it.il : Math.max(1, Math.min(it.il, lvl + GEAR_BUFFER)));

/** What a piece gives. With the wearer's level, held to what they can use (worksAt). */
export function gearStats(it, lvl = null) {
  const d = ITEMS[it.k];
  const m = QUALITY[it.q]?.mult ?? 1;
  const lv = 1 + 0.14 * (worksAt(it, lvl) - 1);
  return {
    pow: (d.pow || 0) * lv * m,
    arm: (d.arm || 0) * lv * m,
    hp: Math.round((d.hp || 0) * lv * m),
    crit: (d.crit || 0) * m,
    leech: (d.leech || 0) * m,
    thorns: (d.thorns || 0) * m,
    swift: (d.swift || 0) * m,
    wit: (d.wit || 0) * m,
    nimble: (d.nimble || 0) * m,
    // rev10: the cold, the ice and the dark
    warm: (d.warm || 0) * m,
    grip: d.grip ? 1 : 0,
    dark: (d.dark || 0) * m,
  };
}

/** The trophy a keeper may leave behind, if it has one. */
export const trophyOf = (keeper) => Object.keys(ITEMS).find((k) => ITEMS[k].trophy === keeper) || null;

/** May this item turn up as ordinary loot or a prize? Trophies only come off their keeper. */
export const lootable = (d) => !d.trophy;

/** Gold you get for salvaging an item. */
export const salvageValue = (it) => Math.round(4 + it.il * 3 * (QUALITY[it.q]?.mult ?? 1) * (ITEMS[it.k]?.tier ?? 1));

/**
 * Decorations. comfort feeds the House's hearth warmth (bonus XP for heirs).
 * mesh names map to client/render/models.js.
 */
export const DECOR = {
  bench: { name: 'Bench', comfort: 1, cost: { timber: 4, gold: 10 } },
  lantern: { name: 'Lantern post', comfort: 1, cost: { timber: 2, ore: 1, gold: 12 } },
  flowerbed: { name: 'Flower bed', comfort: 2, cost: { herb: 4, stone: 2, gold: 8 } },
  fence: { name: 'Picket fence', comfort: 0.5, cost: { timber: 2 }, join: true },
  well: { name: 'Stone well', comfort: 3, cost: { stone: 10, timber: 3, gold: 40 } },
  cauldron: { name: 'Cauldron', fac: 'witch', comfort: 3, cost: { ore: 4, gel: 2, gold: 30 } },
  herb_rack: { name: 'Drying rack', fac: 'witch', comfort: 2, cost: { timber: 3, herb: 6, gold: 15 } },
  crystal_ball: { name: 'Scrying orb', fac: 'witch', comfort: 4, cost: { moonshard: 2, stone: 4, gold: 60 } },
  candles: { name: 'Candle cluster', fac: 'witch', comfort: 1, cost: { gel: 2, gold: 6 } },
  trophy_rack: { name: 'Trophy rack', fac: 'hunter', comfort: 3, cost: { timber: 4, hide: 3, gold: 30 } },
  weapon_stand: { name: 'Weapon stand', fac: 'hunter', comfort: 2, cost: { timber: 3, ore: 3, gold: 15 } },
  map_table: { name: 'Map table', fac: 'hunter', comfort: 4, cost: { timber: 6, dust: 3, gold: 60 } },
  banner: { name: 'House banner', fac: 'hunter', comfort: 1, cost: { hide: 2, gold: 6 } },
  mother_eye: { name: "Mother's Eye", comfort: 8, cost: null, trophy: true },
  ...DECOR_PASS,
  ...DECOR_CAVES,
};

/** Link bits for joining decor (fences): which neighbours of the same kind touch a cell. */
export const LINK = { N: 1, E: 2, S: 4, W: 8 };

/**
 * Which same-kind neighbours a joining piece connects to. N is toward the back
 * of the plot (cz + 1), E is cx + 1. Returns 0 for pieces that do not join.
 * @param {{k: string, cx: number, cz: number}[]} decor
 * @param {{k: string, cx: number, cz: number}} d
 */
export function decorLinks(decor, d) {
  if (!DECOR[d.k]?.join) return 0;
  let m = 0;
  for (const o of decor) {
    if (o === d || o.k !== d.k) continue;
    if (o.cx === d.cx && o.cz === d.cz + 1) m |= LINK.N;
    else if (o.cx === d.cx + 1 && o.cz === d.cz) m |= LINK.E;
    else if (o.cx === d.cx && o.cz === d.cz - 1) m |= LINK.S;
    else if (o.cx === d.cx - 1 && o.cz === d.cz) m |= LINK.W;
  }
  return m;
}

/**
 * The rotation a newly placed piece should take. Joining pieces line up with
 * whatever they touch: a fence next to an east or west fence runs east-west,
 * next to a north or south one it runs north-south. Everything else keeps the
 * rotation the player chose (0 = facing the road).
 * @param {{k: string, cx: number, cz: number, rot?: number}[]} decor
 * @param {string} k @param {number} cx @param {number} cz @param {number} rot
 */
export function decorRot(decor, k, cx, cz, rot) {
  if (!DECOR[k]?.join) return rot;
  const m = decorLinks(decor, { k, cx, cz });
  if (m & (LINK.E | LINK.W)) return 0;
  if (m & (LINK.N | LINK.S)) return Math.PI / 2;
  return rot;
}

export const HOME_TIERS = [
  null,
  { name: 'Hovel', slots: 6, cost: null },
  { name: 'Cottage', slots: 12, cost: { timber: 30, stone: 24, gold: 200 } },
  { name: 'Manor', slots: 20, cost: { timber: 60, stone: 50, moonshard: 12, gold: 900 } },
];

/** Hearth warmth: bonus XP for all heirs, from comfort. */
export const warmthBonus = (comfort) => Math.min(0.45, comfort * 0.015);

/**
 * Recipes. out: { item } | { draughts } | { decor }.
 * Crafted gear item level = min(heir level, tier cap).
 */
export const RECIPES = [
  { id: 'draught', cat: 'brew', name: 'Healing Draught ×2', out: { draughts: 2 }, cost: { herb: 3, gold: 4 } },
  { id: 'draught_big', cat: 'brew', name: 'Healing Draught ×6', out: { draughts: 6 }, cost: { herb: 7, gel: 2, gold: 10 } },
  // tier 1
  { id: 'hawthorn_wand', cat: 'gear', out: { item: 'hawthorn_wand' }, cost: { timber: 5, herb: 2, gold: 15 } },
  { id: 'bone_sickle', cat: 'gear', out: { item: 'bone_sickle' }, cost: { timber: 3, stone: 4, gold: 15 } },
  { id: 'hand_crossbow', cat: 'gear', out: { item: 'hand_crossbow' }, cost: { timber: 5, stone: 2, gold: 15 } },
  { id: 'silvered_saber', cat: 'gear', out: { item: 'silvered_saber' }, cost: { stone: 4, ore: 1, gold: 15 } },
  { id: 'patched_robe', cat: 'gear', out: { item: 'patched_robe' }, cost: { herb: 4, hide: 2, gold: 15 } },
  { id: 'oilskin_coat', cat: 'gear', out: { item: 'oilskin_coat' }, cost: { hide: 4, gold: 15 } },
  { id: 'hag_stone', cat: 'gear', out: { item: 'hag_stone' }, cost: { stone: 6, herb: 2, gold: 25 } },
  { id: 'wolf_fang', cat: 'gear', out: { item: 'wolf_fang' }, cost: { hide: 4, gold: 25 } },
  { id: 'rowan_rod', cat: 'gear', out: { item: 'rowan_rod' }, cost: { timber: 6, herb: 1, gold: 18 } },
  { id: 'boar_spear', cat: 'gear', out: { item: 'boar_spear' }, cost: { timber: 4, ore: 1, hide: 1, gold: 18 } },
  { id: 'mothwing_shawl', cat: 'gear', out: { item: 'mothwing_shawl' }, cost: { herb: 5, gel: 1, gold: 18 } },
  { id: 'rangers_leathers', cat: 'gear', out: { item: 'rangers_leathers' }, cost: { hide: 5, timber: 1, gold: 18 } },
  { id: 'rowan_charm', cat: 'gear', out: { item: 'rowan_charm' }, cost: { timber: 4, herb: 3, gold: 25 } },
  { id: 'hare_foot', cat: 'gear', out: { item: 'hare_foot' }, cost: { hide: 3, herb: 2, gold: 25 } },
  { id: 'pointed_hat', cat: 'gear', out: { item: 'pointed_hat' }, cost: { herb: 3, hide: 2, gold: 18 } },
  { id: 'hedge_hood', cat: 'gear', out: { item: 'hedge_hood' }, cost: { herb: 5, gel: 1, gold: 18 } },
  { id: 'tricorn', cat: 'gear', out: { item: 'tricorn' }, cost: { hide: 4, gold: 18 } },
  { id: 'feathercap', cat: 'gear', out: { item: 'feathercap' }, cost: { hide: 3, herb: 2, gold: 18 } },
  { id: 'red_slippers', cat: 'gear', out: { item: 'red_slippers' }, cost: { herb: 3, hide: 2, gold: 18 } },
  { id: 'hedgewalkers', cat: 'gear', out: { item: 'hedgewalkers' }, cost: { hide: 3, timber: 2, gold: 18 } },
  { id: 'red_riding_boots', cat: 'gear', out: { item: 'red_riding_boots' }, cost: { hide: 4, gold: 18 } },
  { id: 'hobnail_boots', cat: 'gear', out: { item: 'hobnail_boots' }, cost: { hide: 3, ore: 1, gold: 18 } },
  // tier 2
  { id: 'blackthorn_staff', cat: 'gear', out: { item: 'blackthorn_staff' }, cost: { timber: 8, ore: 5, gel: 3, gold: 90 } },
  { id: 'hexed_sickle', cat: 'gear', out: { item: 'hexed_sickle' }, cost: { ore: 7, gel: 4, gold: 90 } },
  { id: 'heavy_crossbow', cat: 'gear', out: { item: 'heavy_crossbow' }, cost: { timber: 8, ore: 6, hide: 2, gold: 90 } },
  { id: 'wolfsbane_blade', cat: 'gear', out: { item: 'wolfsbane_blade' }, cost: { ore: 8, herb: 4, gold: 90 } },
  { id: 'hexweave_robe', cat: 'gear', out: { item: 'hexweave_robe' }, cost: { herb: 8, gel: 4, hide: 3, gold: 90 } },
  { id: 'brigandine', cat: 'gear', out: { item: 'brigandine' }, cost: { hide: 6, ore: 6, gold: 90 } },
  { id: 'crowfeather_staff', cat: 'gear', out: { item: 'crowfeather_staff' }, cost: { timber: 7, dust: 2, hide: 2, gold: 95 } },
  { id: 'twinshot_crossbow', cat: 'gear', out: { item: 'twinshot_crossbow' }, cost: { timber: 9, ore: 5, gold: 95 } },
  { id: 'briar_cloak', cat: 'gear', out: { item: 'briar_cloak' }, cost: { herb: 6, timber: 4, hide: 3, gold: 95 } },
  { id: 'studded_jerkin', cat: 'gear', out: { item: 'studded_jerkin' }, cost: { hide: 7, ore: 4, stone: 2, gold: 95 } },
  { id: 'witch_bottle', cat: 'gear', out: { item: 'witch_bottle' }, cost: { stone: 4, herb: 5, dust: 2, gold: 80 } },
  { id: 'owlfeather_hat', cat: 'gear', out: { item: 'owlfeather_hat' }, cost: { herb: 6, gel: 3, dust: 1, gold: 85 } },
  { id: 'plumed_hat', cat: 'gear', out: { item: 'plumed_hat' }, cost: { hide: 6, dust: 2, gold: 85 } },
  { id: 'nightwalk_boots', cat: 'gear', out: { item: 'nightwalk_boots' }, cost: { hide: 5, gel: 3, timber: 2, gold: 85 } },
  { id: 'trackers_boots', cat: 'gear', out: { item: 'trackers_boots' }, cost: { hide: 6, ore: 3, gold: 85 } },
  // tier 3
  { id: 'moonshard_scepter', cat: 'gear', out: { item: 'moonshard_scepter' }, cost: { moonshard: 6, dust: 4, timber: 6, gold: 300 } },
  { id: 'moonsilver_repeater', cat: 'gear', out: { item: 'moonsilver_repeater' }, cost: { moonshard: 6, ore: 8, dust: 3, gold: 300 } },
  { id: 'starlit_vestments', cat: 'gear', out: { item: 'starlit_vestments' }, cost: { moonshard: 5, dust: 5, herb: 8, gold: 300 } },
  { id: 'moonsilver_mail', cat: 'gear', out: { item: 'moonsilver_mail' }, cost: { moonshard: 5, ore: 10, hide: 4, gold: 300 } },
  { id: 'moon_locket', cat: 'gear', out: { item: 'moon_locket' }, cost: { moonshard: 4, dust: 2, gold: 220 } },
  { id: 'hagbone_reaper', cat: 'gear', out: { item: 'hagbone_reaper' }, cost: { moonshard: 5, dust: 6, timber: 4, gold: 300 } },
  { id: 'saints_greatsword', cat: 'gear', out: { item: 'saints_greatsword' }, cost: { moonshard: 5, ore: 10, gold: 300 } },
  { id: 'saints_finger', cat: 'gear', out: { item: 'saints_finger' }, cost: { moonshard: 3, dust: 5, gold: 220 } },
  { id: 'starwoven_hat', cat: 'gear', out: { item: 'starwoven_hat' }, cost: { moonshard: 3, herb: 8, dust: 3, gold: 220 } },
  { id: 'capotain', cat: 'gear', out: { item: 'capotain' }, cost: { moonshard: 3, hide: 6, dust: 3, gold: 220 } },
  { id: 'moonstep_boots', cat: 'gear', out: { item: 'moonstep_boots' }, cost: { moonshard: 3, hide: 5, gel: 4, gold: 220 } },
  { id: 'silvered_greaves', cat: 'gear', out: { item: 'silvered_greaves' }, cost: { moonshard: 3, ore: 8, hide: 4, gold: 220 } },
  // decor
  ...Object.entries(DECOR)
    .filter(([, d]) => d.cost)
    .map(([k, d]) => ({ id: 'decor_' + k, cat: 'decor', name: d.name, out: { decor: k }, cost: d.cost })),
  ...RECIPES_PASS,
  ...RECIPES_CAVES,
];

export const recipeById = Object.fromEntries(RECIPES.map((r) => [r.id, r]));

/** Which recipes a faction may use. */
export function recipeAllowed(r, faction) {
  if (r.out.item) {
    const f = ITEMS[r.out.item].fac;
    return !f || f === faction;
  }
  if (r.out.decor) {
    const f = DECOR[r.out.decor].fac;
    return !f || f === faction;
  }
  return true;
}

export const STARTER = {
  witch: { weapon: 'hawthorn_wand', armor: 'patched_robe' },
  hunter: { weapon: 'hand_crossbow', armor: 'oilskin_coat' },
};

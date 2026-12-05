// @ts-check
// Abilities, roguelite boons (per heir, lost on death) and bloodline perks
// (per House, permanent, bought with renown).

/**
 * Three abilities per faction plus a shared dodge. Index matches the HUD arc.
 * kind drives the sim implementation in shared/sim/combat.js.
 */
export const ABILITIES = {
  witch: [
    { key: 'hexfire', name: 'Hexfire', kind: 'aoe_target', cd: 7, mult: 2.1, r: 3, range: 8, desc: 'Burst of witchfire around your target.' },
    { key: 'bramble', name: 'Bramble Snare', kind: 'aoe_self', cd: 12, mult: 1.15, r: 4.2, root: 2, desc: 'Thorns erupt around you, rooting foes.' },
    { key: 'ward_shell', name: 'Ward Shell', kind: 'shield', cd: 18, frac: 0.28, dur: 6, r: 8, desc: 'Shield you and nearby party.' },
  ],
  hunter: [
    { key: 'volley', name: 'Silver Volley', kind: 'multishot', cd: 7, mult: 1.35, n: 3, range: 8.5, desc: 'Bolts at up to three foes.' },
    { key: 'iron_trap', name: 'Iron Trap', kind: 'trap', cd: 10, mult: 2.4, root: 2.5, ttl: 30, desc: 'Set a trap. First foe to step in is caught.' },
    { key: 'tonic', name: 'Hunter’s Tonic', kind: 'heal', cd: 18, frac: 0.32, dur: 4, r: 8, desc: 'Heal you and nearby party over time.' },
  ],
};

export const DODGE = { cd: 4.5, dist: 4.6, dur: 0.22, iframes: 0.32 };

/**
 * Boons: pick one of three on each level-up. Stacks unless unique.
 * Lost when the heir dies; that is the roguelite half.
 */
export const BOONS = {
  vigor: { name: 'Vigor', desc: '+12% max health' },
  fury: { name: 'Fury', desc: '+10% damage' },
  haste: { name: 'Haste', desc: '+12% attack speed' },
  swift: { name: 'Fleet Foot', desc: '+7% move speed' },
  keen: { name: 'Keen Edge', desc: '+6% critical chance' },
  leech: { name: 'Leech', desc: 'Heal 4% of damage dealt' },
  bloodlust: { name: 'Bloodlust', desc: 'Kills heal 10% of max health' },
  stonehide: { name: 'Stonehide', desc: 'Take 8% less damage' },
  focus: { name: 'Focus', desc: 'Abilities recharge 12% faster' },
  scavenger: { name: 'Scavenger', desc: '+30% gold and materials from kills' },
  last_stand: { name: 'Last Stand', desc: '+35% damage below 30% health' },
  thorns: { name: 'Thorns', desc: 'Reflect 15% of melee damage taken' },
  second_wind: { name: 'Second Wind', desc: 'Once, survive a killing blow at 30% health', unique: true },
  // faction boons
  blight: { name: 'Blight', fac: 'witch', desc: 'Attacks rot foes for 25% extra over 3s' },
  hexweaver: { name: 'Hexweaver', fac: 'witch', desc: 'Hexfire and Bramble radius +30%' },
  moonward: { name: 'Moonward', fac: 'witch', desc: 'Ward Shell +40% strength' },
  silversmith: { name: 'Silversmith', fac: 'hunter', desc: '+15% damage to players and the undead' },
  marksman: { name: 'Marksman', fac: 'hunter', desc: '+1.5 range with ranged weapons', max: 2 },
  trapper: { name: 'Trapper', fac: 'hunter', desc: 'Iron Trap +40% damage, roots 1s longer' },
};

/** Bloodline perks. cost(rank) in renown. */
export const PERKS = {
  hardy: { name: 'Hardy Stock', max: 5, cost: (r) => 15 * r, desc: (r) => `Heirs have +${6 * r}% max health` },
  keen_eye: { name: 'Keen Eye', max: 3, cost: (r) => 20 * r, desc: (r) => `Heirs gain +${3 * r}% critical chance` },
  old_blood: { name: 'Old Blood', max: 3, cost: (r) => 40 * r, desc: (r) => `Heirs are born at level ${1 + 2 * r}` },
  heirloom: { name: 'Heirloom', max: 2, cost: (r) => 30 * r, desc: (r) => (r >= 2 ? 'Next heir inherits weapon and armor' : 'Next heir inherits the fallen heir’s weapon') },
  deep_pockets: { name: 'Deep Pockets', max: 3, cost: (r) => 12 * r, desc: (r) => `+${4 * r} bag slots` },
  grudge: { name: 'Blood Grudge', max: 3, cost: (r) => 18 * r, desc: (r) => `+${10 * r}% damage against the House that slew your last heir` },
  affinity: { name: 'Affinity', max: 3, cost: (r) => 25 * r, desc: (r) => `+${6 * r}% ability damage and healing` },
};

/** XP needed to go from level L to L+1. */
export const xpToNext = (L) => Math.round(44 * Math.pow(L, 1.5));

/** Base player stats by level, before gear, boons and perks. */
export const baseStats = (L) => ({
  hp: 90 + 14 * (L - 1),
  power: 9 + 2.3 * (L - 1),
  armor: 2 + 0.6 * L,
});

export const MOVE_SPEED = 6.2;
export const MELEE_RANGE = 1.9;
export const RANGED_RANGE = 7;

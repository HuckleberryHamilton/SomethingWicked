// @ts-check
// Abilities, roguelite boons (per heir, lost on death) and bloodline perks
// (per House, permanent, bought with renown).

/**
 * Each faction has a pool of six abilities; an heir carries three of them in
 * the arc. The first three are the starting loadout; the rest unlock with
 * level. The House remembers the chosen loadout for every future heir.
 * kind drives the sim implementation in shared/sim/combat.js.
 */
export const ABILITIES = {
  witch: [
    { key: 'hexfire', name: 'Hexfire', kind: 'aoe_target', cd: 7, mult: 2.1, r: 3, range: 8, lvl: 1, icon: 'fire', desc: 'Burst of witchfire around your target.' },
    { key: 'bramble', name: 'Bramble Snare', kind: 'aoe_self', cd: 12, mult: 1.15, r: 4.2, root: 2, lvl: 1, icon: 'snare', desc: 'Thorns erupt around you, rooting foes.' },
    { key: 'ward_shell', name: 'Ward Shell', kind: 'shield', cd: 18, frac: 0.28, dur: 6, r: 8, lvl: 1, icon: 'shield', desc: 'Shield you and nearby party.' },
    { key: 'soul_leech', name: 'Soul Leech', kind: 'drain', cd: 9, mult: 1.9, leech: 0.6, range: 8.5, lvl: 4, icon: 'leech', desc: 'A draining bolt; heals you for 60% of the harm it does.' },
    { key: 'crow_step', name: 'Crow Step', kind: 'blink', cd: 11, dist: 6.5, iframes: 0.35, lvl: 7, icon: 'crow', desc: 'Scatter into crows and reform ahead, untouchable for a breath.' },
    { key: 'frailty', name: 'Curse of Frailty', kind: 'mark', cd: 14, r: 3, range: 9, amp: 0.2, dur: 6, rot: 1.2, lvl: 10, icon: 'curse', col: 'curse', desc: 'Foes around your target take 20% more harm and rot for 6s.' },
  ],
  hunter: [
    { key: 'volley', name: 'Silver Volley', kind: 'multishot', cd: 7, mult: 1.35, n: 3, range: 8.5, lvl: 1, icon: 'volley', desc: 'Bolts at up to three foes.' },
    { key: 'iron_trap', name: 'Iron Trap', kind: 'trap', cd: 10, mult: 2.4, root: 2.5, ttl: 30, lvl: 1, icon: 'trap', desc: 'Set a trap. First foe to step in is caught.' },
    { key: 'tonic', name: 'Hunter\u2019s Tonic', kind: 'heal', cd: 18, frac: 0.32, dur: 4, r: 8, lvl: 1, icon: 'heart', desc: 'Heal you and nearby party over time.' },
    { key: 'silver_stake', name: 'Silver Stake', kind: 'snipe', cd: 9, mult: 3.0, range: 9.5, lvl: 4, icon: 'stake', desc: 'One heavy silvered bolt at your target.' },
    { key: 'smoke_step', name: 'Smoke Step', kind: 'blink', cd: 11, dist: 6, iframes: 0.35, back: true, root: 1.5, r: 3, lvl: 7, icon: 'smoke', desc: 'Leap back in a burst of smoke; foes caught in it are rooted.' },
    { key: 'mark', name: 'Hunter\u2019s Mark', kind: 'mark', cd: 14, r: 3, range: 9.5, amp: 0.25, dur: 6, lvl: 10, icon: 'mark', col: 'mark', desc: 'Foes around your target take 25% more harm for 6s.' },
  ],
};

/** Every ability by key. */
export const ABILITY_BY_KEY = Object.fromEntries(Object.values(ABILITIES).flat().map((a) => [a.key, a]));

/** The starting loadout of a faction. */
export const defaultLoadout = (faction) => ABILITIES[faction].slice(0, 3).map((a) => a.key);

/**
 * Validate a stored loadout against the faction's pool: three distinct keys
 * of that faction, or the default.
 * @param {string} faction @param {any} keys
 */
export function cleanLoadout(faction, keys) {
  const pool = ABILITIES[faction].map((a) => a.key);
  if (!Array.isArray(keys) || keys.length !== 3 || new Set(keys).size !== 3 || !keys.every((k) => pool.includes(k))) return defaultLoadout(faction);
  return keys.slice();
}

/**
 * The three abilities an heir actually carries: the House loadout, with any
 * ability the heir has not reached the level for swapped back to an unlocked
 * one (a fresh heir of a veteran House still has a full arc).
 * @param {string} faction @param {string[]} loadout @param {number} level
 */
export function effectiveLoadout(faction, loadout, level) {
  const pool = ABILITIES[faction];
  const keys = cleanLoadout(faction, loadout);
  const out = keys.map((k) => ((ABILITY_BY_KEY[k].lvl || 1) <= level ? k : null));
  for (let i = 0; i < 3; i++) {
    if (out[i]) continue;
    const fill = pool.find((a) => (a.lvl || 1) <= level && !out.includes(a.key));
    out[i] = fill ? fill.key : keys[i];
  }
  return out.map((k) => ABILITY_BY_KEY[k]);
}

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

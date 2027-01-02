// @ts-check
// Abilities, roguelite boons (per heir, lost on death) and bloodline perks
// (per House, permanent, bought with renown).

/**
 * Each faction has a pool of eighteen abilities (rev18 filled the levels that
 * brought nothing: 5, 6, 9, 11 and 20); an heir carries three of them in
 * the arc. The first three are the starting loadout; the rest unlock with
 * level. The House remembers the chosen loadout for every future heir.
 * kind drives the sim implementation in shared/sim/combat.js.
 */
export const ABILITIES = {
  witch: [
    { key: 'hexfire', name: 'Hexfire', kind: 'aoe_target', cd: 7, mult: 2.1, r: 3, range: 8, lvl: 1, icon: 'ws-hexfire', desc: 'Burst of witchfire around your target.' },
    { key: 'bramble', name: 'Bramble Snare', kind: 'aoe_self', cd: 12, mult: 1.15, r: 4.2, root: 2, lvl: 1, icon: 'ws-bramble', desc: 'Thorns erupt around you, rooting foes.' },
    { key: 'ward_shell', name: 'Ward Shell', kind: 'shield', cd: 18, frac: 0.28, dur: 6, r: 8, lvl: 1, icon: 'ws-ward-shell', desc: 'Shield you and nearby party.' },
    { key: 'soul_leech', name: 'Soul Leech', kind: 'drain', cd: 9, mult: 1.9, leech: 0.6, range: 8.5, lvl: 4, icon: 'ws-soul-leech', desc: 'A draining bolt; heals you for 60% of the harm it does.' },
    { key: 'crow_step', name: 'Crow Step', kind: 'blink', cd: 11, dist: 6.5, fly: 0.42, iframes: 0.5, lvl: 7, icon: 'ws-crow-step', desc: 'Scatter into crows and reform ahead, untouchable for a breath.' },
    { key: 'frailty', name: 'Curse of Frailty', kind: 'mark', cd: 14, r: 3, range: 9, amp: 0.2, dur: 6, rot: 1.2, lvl: 10, icon: 'ws-frailty', col: 'curse', desc: 'Foes around your target take 20% more harm and rot for 6s.' },
    // rev18: the levels that used to bring nothing (the sim side is in shared/sim/arts.js)
    { key: 'widdershins', name: 'Widdershins', kind: 'shove', cd: 11, mult: 0.9, r: 4, push: 3.4, slow: 0.5, slowT: 2.5, lvl: 5, icon: 'ws-widdershins', desc: 'Turn once against the sun: foes around you are flung back and come on slowly.' },
    { key: 'crow_murder', name: 'Murder of Crows', kind: 'chain', cd: 9, mult: 1.5, n: 4, fall: 0.85, hop: 5.5, range: 9, lvl: 6, icon: 'ws-crow-murder', desc: 'Crows tear at your target, then fly on to three more foes, a little weaker each time.' },
    { key: 'evil_eye', name: 'Evil Eye', kind: 'fear', cd: 17, r: 6, dur: 2.6, lvl: 9, icon: 'ws-evil-eye', desc: 'Creatures near you turn and run for a breath or two (not the great ones). An heir who meets it forgets to fight.' },
    { key: 'poppet', name: 'Poppet', kind: 'poppet', cd: 16, share: 0.35, cap: 4.5, dur: 6, range: 9, lvl: 11, icon: 'ws-poppet', desc: 'Stitch a doll of your target: after 6s it suffers a third of your harm again. If it falls first, the nearest foe suffers it instead.' },
    { key: 'witching_hour', name: 'Witching Hour', kind: 'witching', cd: 22, mult: 0.26, r: 5, dur: 5, slow: 0.4, range: 9, lvl: 20, icon: 'ws-witching-hour', desc: 'The clock drags where your target stands: for 5s foes there crawl, strike seldom and wither.' },
    // the long road, level 12 to 23 (24 and 25 bring nothing new: those are for the blaze of glory)
    { key: 'broom', name: 'Broomstick', kind: 'broom', cd: 16, dur: 3, speed: 1.9, lvl: 12, icon: 'ws-broom', desc: 'Fly low and fast for 3s. You cannot strike or cast while you ride.' },
    { key: 'wither', name: 'Wither', kind: 'wither', cd: 10, range: 9, dur: 8, lvl: 13, icon: 'ws-wither', desc: 'Wither a foe: your next ability that hits it does double harm.' },
    { key: 'cauldron', name: 'Bubbling Cauldron', kind: 'cauldron', cd: 20, r: 3.4, dur: 6, frac: 0.03, slow: 0.45, lvl: 15, icon: 'ws-cauldron', desc: 'Set down a cauldron for 6s: kin who stand in it mend, foes who wade through slow.' },
    { key: 'familiar', name: 'Familiar\u2019s Eye', kind: 'familiar', cd: 18, r: 16, ahead: 10, dur: 10, lvl: 17, icon: 'ws-familiar', desc: 'Your crow flies ahead: it lifts the dark of a delve and shows hidden traps and veiled foes.' },
    { key: 'veil', name: 'Moonlit Veil', kind: 'veil', cd: 22, dur: 4, lvl: 19, icon: 'ws-veil', desc: 'Vanish for 4s. Foes lose sight of you; your first strike out of the veil hits twice as hard.' },
    { key: 'grave_rise', name: 'Grave Rise', kind: 'raise', cd: 20, dur: 10, within: 30, lvl: 21, icon: 'ws-grave-rise', desc: 'Raise the last thing you killed (not a boss or an elite) to fight for you for 10s.' },
    { key: 'blood_price', name: 'Blood Price', kind: 'bloodprice', cd: 20, ap: 0, frac: 0.15, lvl: 23, icon: 'ws-blood-price', desc: 'Pay 15% of your health to fill your AP at once.' },
  ],
  hunter: [
    { key: 'volley', name: 'Silver Volley', kind: 'multishot', cd: 7, mult: 1.35, n: 3, range: 8.5, lvl: 1, icon: 'hs-volley', desc: 'Bolts at up to three foes.' },
    { key: 'iron_trap', name: 'Iron Trap', kind: 'trap', cd: 10, mult: 2.4, root: 2.5, ttl: 30, lvl: 1, icon: 'hs-iron-trap', desc: 'Set a trap. First foe to step in is caught.' },
    { key: 'tonic', name: 'Hunter\u2019s Tonic', kind: 'heal', cd: 18, frac: 0.32, dur: 4, r: 8, lvl: 1, icon: 'hs-tonic', desc: 'Heal you and nearby party over time.' },
    { key: 'silver_stake', name: 'Silver Stake', kind: 'snipe', cd: 9, mult: 3.0, range: 9.5, lvl: 4, icon: 'hs-silver-stake', desc: 'One heavy silvered bolt at your target.' },
    { key: 'smoke_step', name: 'Smoke Step', kind: 'blink', cd: 11, dist: 6, fly: 0.36, iframes: 0.46, back: true, root: 1.5, r: 3, lvl: 7, icon: 'hs-smoke-step', desc: 'Go up in a burst of smoke and step out of it further back, untouchable on the way; foes caught in it are rooted.' },
    { key: 'mark', name: 'Hunter\u2019s Mark', kind: 'mark', cd: 14, r: 3, range: 9.5, amp: 0.25, dur: 6, lvl: 10, icon: 'hs-mark', col: 'mark', desc: 'Foes around your target take 25% more harm for 6s.' },
    // rev18: the levels that used to bring nothing (the sim side is in shared/sim/arts.js)
    { key: 'blunderbuss', name: 'Blunderbuss', kind: 'cone', cd: 11, mult: 1.65, len: 6.5, half: 0.62, push: 2.2, lvl: 5, icon: 'hs-blunderbuss', desc: 'A blast of nails and silver in front of you, hardest up close. It knocks foes back.' },
    { key: 'powder_keg', name: 'Powder Keg', kind: 'keg', cd: 11, mult: 1.95, r: 3.2, fuse: 1.1, range: 9, lvl: 6, icon: 'hs-powder-keg', desc: 'Roll a lit keg to your target. A moment later it takes everything around it.' },
    { key: 'cold_iron', name: 'Cold Iron', kind: 'parry', cd: 17, n: 3, dr: 0.8, stun: 1, dur: 5, lvl: 9, icon: 'hs-cold-iron', desc: 'For 5s the next three blows all but glance off you, and whoever struck them is staggered.' },
    { key: 'quickdraw', name: 'Quickdraw', kind: 'quickdraw', cd: 16, haste: 0.5, apGain: 2.5, dur: 6, lvl: 11, icon: 'hs-quickdraw', desc: 'For 6s you strike half again as fast, and every blow brings back twice the AP.' },
    { key: 'spring_gun', name: 'Spring Gun', kind: 'conjure', pet: 'spring_gun', cd: 22, dur: 9, range: 9, lvl: 20, icon: 'hs-spring-gun', desc: 'Set up a tripod gun where you stand: for 9s it shoots whatever comes near.' },
    // the long road, level 12 to 23
    { key: 'bolas', name: 'Bolas', kind: 'bolas', cd: 9, mult: 0.6, root: 1.5, range: 9.5, lvl: 12, icon: 'hs-bolas', desc: 'Weighted cords trip your target: it is caught for 1.5s.' },
    { key: 'brand', name: 'Bounty Brand', kind: 'brand', cd: 12, range: 9.5, dur: 8, lvl: 13, icon: 'hs-brand', desc: 'Brand a foe. Kill it within 8s for extra gold and XP, and your AP back.' },
    { key: 'holy_water', name: 'Holy Water', kind: 'holywater', cd: 14, mult: 1.2, r: 3.2, frac: 0.15, range: 9, lvl: 15, icon: 'hs-holy-water', desc: 'Throw a flask: kin in the splash mend, foes burn, the undead and witches most of all.' },
    { key: 'caltrops', name: 'Caltrops', kind: 'caltrops', cd: 14, r: 2.8, ahead: 2.6, dur: 7, mult: 0.12, slow: 0.5, lvl: 17, icon: 'hs-caltrops', desc: 'Scatter spikes ahead of you for 7s: foes crossing them slow and bleed.' },
    { key: 'flare', name: 'Flare', kind: 'flare', cd: 16, r: 9, dur: 3, lvl: 19, icon: 'hs-flare', desc: 'A blinding flare: veiled foes and hidden traps are shown, and creatures near you mostly miss for 3s (not the great ones).' },
    { key: 'grapple', name: 'Grapple Hook', kind: 'grapple', cd: 12, range: 9, lvl: 21, icon: 'hs-grapple', desc: 'Stand still to yank a small foe to you; move, or hook something big, to pull yourself to it.' },
    { key: 'deadeye', name: 'Deadeye', kind: 'deadeye', cd: 16, mult: 3.2, aim: 1.5, len: 13, w: 1.1, lvl: 23, icon: 'hs-deadeye', desc: 'Stand still for 1.5s, then a shot tears through every foe in a line. Moving spoils it.' },
  ],
};

/**
 * Relics: open to either side. A delve keeper's chest may hold a relic's page,
 * and once found the House keeps it for every heir; an heir who has not found
 * it learns it anyway at the level shown.
 */
export const RELICS = [
  { key: 'lodestone', name: 'Lodestone', kind: 'lodestone', relic: true, cd: 25, r: 7, n: 4, lvl: 14, icon: 'stone', desc: 'Pull dropped bags to you, and work up to four herbs, ore or timber around you at once.' },
  { key: 'waystep', name: 'Waystep', kind: 'waystep', relic: true, cd: 18, within: 20, lvl: 18, icon: 'recall', desc: 'Mark where you stand; use it again within 20s to step straight back there.' },
  { key: 'oath', name: 'Revenant\u2019s Oath', kind: 'oath', relic: true, cd: 45, dur: 6, weak: 3, lvl: 22, icon: 'candle', desc: 'For 6s nothing can bring you below 1 health. After, you are weak for 3s and take 25% more harm.' },
];
export const RELIC_KEYS = RELICS.map((a) => a.key);

/**
 * Class affinities: at level 3 every heir chooses a calling. Each gives a
 * passive, three abilities (levels 3, 8 and 16) that join the faction's own, and boons
 * of its own. Each side has its own five, mirrored role for role and listed
 * in that order: support (healer), power (damage), frontline (tank),
 * control, and creatures.
 */
/** @type {Record<string, {faction:string, role:string, name:string, icon:string, crest:string, color:string, tag:string, passive:string, abilities:any[]}>} */
export const AFFINITIES = {
  healer: {
    faction: 'witch', role: 'support',
    name: 'Dark Healer', icon: 'heart', crest: 'cr-healer', color: '#ff6f8a', tag: 'buffs and medicine',
    passive: 'Your heals and shields are 25% stronger; a draught you drink also mends kin within 6 m.',
    abilities: [
      { key: 'blood_mend', name: 'Blood Mend', kind: 'mend', cd: 14, frac: 0.2, hot: 0.18, dur: 5, r: 9, lvl: 3, icon: 'ws-blood-mend', desc: 'Mend you and nearby kin at once, then over five seconds.' },
      { key: 'covenant', name: 'Dark Covenant', kind: 'buff', cd: 22, dmg: 0.2, haste: 0.15, dur: 8, r: 10, lvl: 8, icon: 'ws-covenant', desc: 'You and nearby kin strike 20% harder and 15% faster for 8s.' },
      { key: 'leechcraft', name: 'Leechcraft', kind: 'leechcraft', cd: 26, leech: 0.16, dur: 8, r: 10, lvl: 16, icon: 'ws-leechcraft', desc: 'The old medicine: for 8s every blow you and nearby kin land mends whoever landed it.' },
    ],
  },
  warlock: {
    faction: 'witch', role: 'power',
    name: 'Warlock', icon: 'fire', crest: 'cr-warlock', color: '#ff8a3c', tag: 'damage and destruction',
    passive: 'Your abilities hit 12% harder and their blasts reach 15% wider.',
    abilities: [
      { key: 'doombolt', name: 'Doombolt', kind: 'bomb', cd: 9, mult: 2.3, r: 3.2, range: 9, lvl: 3, icon: 'ws-doombolt', desc: 'A slow black bolt that bursts where it lands.' },
      { key: 'cinders', name: 'Rain of Cinders', kind: 'zone', cd: 16, mult: 0.34, r: 3.6, dur: 5, range: 9, lvl: 8, icon: 'ws-cinders', desc: 'Burning ash falls on the ground at your target for 5s.' },
      { key: 'hellmouth', name: 'Hellmouth', kind: 'hellmouth', cd: 22, mult: 2.9, r: 4.4, pull: 1.4, range: 9, lvl: 16, icon: 'ws-hellmouth', desc: 'The ground yawns under your target and drags foes to its middle, then it erupts.' },
    ],
  },
  hexguard: {
    faction: 'witch', role: 'frontline',
    name: 'Hexguard', icon: 'curse', crest: 'cr-hexguard', color: '#e2d2a8', tag: 'curses worn as armor',
    passive: 'You have 10% more health, and you take 4% less harm for every foe within 6 m that is fighting you (up to 20%).',
    abilities: [
      { key: 'cursed_mantle', name: 'Cursed Mantle', kind: 'mantle', cd: 16, r: 7, dur: 6, dr: 0.3, rot: 0.35, lvl: 3, icon: 'ws-cursed-mantle', desc: 'Wrap yourself in curses for 6s: nearby creatures turn on you, you take 30% less harm, and whatever strikes you rots.' },
      { key: 'reckoning', name: 'Black Reckoning', kind: 'reckoning', cd: 14, mult: 1.0, take: 0.6, mend: 0.33, within: 6, r: 4, lvl: 8, icon: 'ws-reckoning', desc: 'The curses burst: every foe around you is hit for the harm you took in the last 6s, and you mend a third of it.' },
      { key: 'sin_eater', name: 'Sin-Eater', kind: 'sineater', cd: 26, r: 8, share: 0.4, back: 0.5, cap: 0.5, dur: 6, lvl: 16, icon: 'ws-sin-eater', desc: 'For 6s you take two fifths of the harm meant for kin near you. When it ends, half of all you took comes back as health.' },
    ],
  },
  siren: {
    faction: 'witch', role: 'control',
    name: 'Siren', icon: 'eye', crest: 'cr-siren', color: '#7fd8ff', tag: 'illusion and coercion',
    passive: 'Foes that strike you may be beguiled, forgetting to fight for a moment.',
    abilities: [
      { key: 'mirror', name: 'Mirror Self', kind: 'decoy', cd: 20, n: 2, dur: 7, hp: 0.3, r: 10, lvl: 3, icon: 'ws-mirror', desc: 'Two illusions of you draw the foes’ eyes, then shatter and beguile.' },
      { key: 'call', name: 'Siren’s Call', kind: 'charm', cd: 18, dur: 7, range: 9, lvl: 8, icon: 'ws-call', desc: 'Charm a creature to fight for you for 7s. A player is beguiled instead.' },
      { key: 'lullaby', name: 'Lullaby', kind: 'lullaby', cd: 24, r: 7, dur: 5, wake: 0.5, lvl: 16, icon: 'ws-lullaby', desc: 'Creatures near you fall asleep for 5s (not the great ones). The blow that wakes one lands half again as hard.' },
    ],
  },
  druid: {
    faction: 'witch', role: 'wild',
    name: 'Druid', icon: 'herb', crest: 'cr-druid', color: '#8fe07a', tag: 'the wild at your side',
    passive: 'Wild beasts leave you be unless you strike first; your creatures stay 30% longer.',
    abilities: [
      { key: 'pack', name: 'Call the Pack', kind: 'summon', pet: 'spirit_wolf', n: 2, cd: 20, dur: 15, lvl: 3, icon: 'ws-pack', desc: 'Two spirit wolves run with you and hunt what you hunt.' },
      { key: 'bear', name: 'Wild Bear', kind: 'summon', pet: 'bear', n: 1, cd: 26, dur: 12, taunt: 6, lvl: 8, icon: 'ws-bear', desc: 'A great bear guards you, drawing every foe nearby to it.' },
      { key: 'white_hart', name: 'White Hart', kind: 'conjure', pet: 'white_hart', cd: 28, dur: 14, lvl: 16, icon: 'ws-white-hart', desc: 'The white stag walks with you for 14s: you and your party mend near it, and your creatures hit a quarter harder.' },
    ],
  },
  purifier: {
    faction: 'hunter', role: 'support',
    name: 'Purifier', icon: 'heart', crest: 'cr-purifier', color: '#ffe08a', tag: 'support and cleansing',
    passive: 'Your heals and shields are 25% stronger; a draught you drink also mends kin within 6 m.',
    abilities: [
      { key: 'cleansing_light', name: 'Cleansing Light', kind: 'mend', cd: 14, frac: 0.2, hot: 0.18, dur: 5, r: 9, cleanse: true, fx: 'purify', lvl: 3, icon: 'hs-cleansing-light', desc: 'Mend you and nearby kin, and burn away rot, roots and beguiling.' },
      { key: 'sanctify', name: 'Sanctify', kind: 'buff', cd: 22, dmg: 0.2, haste: 0.15, dur: 8, r: 10, fx: 'sanctify', lvl: 8, icon: 'hs-sanctify', desc: 'You and nearby kin strike 20% harder and 15% faster for 8s.' },
      { key: 'bell_book', name: 'Bell, Book and Candle', kind: 'bell', cd: 26, r: 10, frac: 0.24, mult: 1.4, dur: 6, lvl: 16, icon: 'hs-bell-book', desc: 'Every curse on you and nearby kin is struck off, a shield closes round you, and nothing can hold you for 6s. The undead near you burn.' },
    ],
  },
  slayer: {
    faction: 'hunter', role: 'power',
    name: 'Slayer', icon: 'drop', crest: 'cr-slayer', color: '#e63946', tag: 'bleeds and killing shots',
    passive: 'Your critical hits make foes bleed, and foes bleeding from your blows take 10% more harm from you.',
    abilities: [
      { key: 'serrated', name: 'Serrated Bolt', kind: 'serrate', cd: 8, mult: 1.3, bleed: 1.6, dur: 6, range: 9.5, lvl: 3, icon: 'hs-serrated', desc: 'A barbed bolt at your target: it hits, then bleeds for 6s.' },
      { key: 'execute', name: 'Executioner\u2019s Shot', kind: 'execute', cd: 12, mult: 2.4, low: 0.35, range: 10, lvl: 8, icon: 'hs-execute', desc: 'One killing shot. Twice as hard on a foe below 35% health, and harder still if it bleeds.' },
      { key: 'bloodletting', name: 'Bloodletting', kind: 'bloodletting', cd: 22, mult: 1.6, bleed: 1.4, mend: 0.05, r: 9, lvl: 16, icon: 'hs-bloodletting', desc: 'Every foe near you that bleeds from your blows bleeds out at once, and you mend for each. The rest are cut, and start to bleed.' },
    ],
  },
  templar: {
    faction: 'hunter', role: 'frontline',
    name: 'Templar', icon: 'shield', crest: 'cr-templar', color: '#d9dde8', tag: 'frontline and defence',
    passive: 'You have 15% more health and take 10% less harm.',
    abilities: [
      { key: 'challenge', name: 'Challenge', kind: 'taunt', cd: 14, r: 7, frac: 0.25, dur: 6, lvl: 3, icon: 'hs-challenge', desc: 'Nearby creatures turn on you, and a shield of faith takes the first blows.' },
      { key: 'judgement', name: 'Judgement', kind: 'aoe_self', cd: 12, mult: 1.9, r: 3.8, root: 1.2, fx: 'judgement', lvl: 8, icon: 'hs-judgement', desc: 'Smite every foe around you and pin them for a moment.' },
      { key: 'standard', name: 'Raise the Standard', kind: 'standard', cd: 26, r: 5, dur: 8, dr: 0.25, dmg: 0.1, lvl: 16, icon: 'hs-standard', desc: 'Plant the Lodge\u2019s banner for 8s: kin who stand by it take a quarter less harm and strike 10% harder.' },
    ],
  },
  inquisitor: {
    faction: 'hunter', role: 'control',
    name: 'Inquisitor', icon: 'eye', crest: 'cr-inquisitor', color: '#ff7a5c', tag: 'control and detection',
    passive: 'You cannot be beguiled, and you strike illusions twice as hard.',
    abilities: [
      { key: 'writ', name: 'Binding Writ', kind: 'bind', cd: 13, mult: 0.9, r: 3.2, root: 2.5, range: 9, lvl: 3, icon: 'hs-writ', desc: 'Chains rise at your target, rooting every foe there.' },
      { key: 'witch_eye', name: 'Witchfinder\u2019s Eye', kind: 'reveal', cd: 18, r: 12, amp: 0.2, dur: 7, lvl: 8, icon: 'hs-witch-eye', desc: 'Shatter enemy illusions far around you; every foe revealed takes 20% more harm.' },
      { key: 'ordeal', name: 'Trial by Ordeal', kind: 'ordeal', cd: 24, mult: 0.34, r: 4, dur: 5, range: 9, lvl: 16, icon: 'hs-ordeal', desc: 'A ring of brands closes round your target for 5s: creatures cannot leave it, and everything inside it burns.' },
    ],
  },
  tracker: {
    faction: 'hunter', role: 'wild',
    name: 'Tracker', icon: 'fang', crest: 'cr-tracker', color: '#c8a46a', tag: 'pets and scouting',
    passive: 'Out of a fight you move 12% faster; your creatures stay 30% longer.',
    abilities: [
      { key: 'hounds', name: 'Loose the Hounds', kind: 'summon', pet: 'hound', n: 2, cd: 20, dur: 15, lvl: 3, icon: 'hs-hounds', desc: 'Two hunting hounds run with you and take down what you hunt.' },
      { key: 'mastiff', name: 'War Mastiff', kind: 'summon', pet: 'mastiff', n: 1, cd: 26, dur: 12, taunt: 6, lvl: 8, icon: 'hs-mastiff', desc: 'A great mastiff guards you, drawing every foe nearby to it.' },
      { key: 'peregrine', name: 'Peregrine', kind: 'conjure', pet: 'peregrine', cd: 28, dur: 14, lvl: 16, icon: 'hs-peregrine', desc: 'A hunting falcon flies with you for 14s. Whatever it stoops on takes 12% more harm for a moment.' },
    ],
  },
};
export const AFFINITY_KEYS = Object.keys(AFFINITIES);
/** The role of a calling in a word, as players say it. */
export const ROLE_WORD = { support: 'Healer', power: 'Damage', frontline: 'Tank', control: 'Control', wild: 'Creatures' };
/** The callings open to a side. */
export const affinityKeys = (faction) => AFFINITY_KEYS.filter((k) => AFFINITIES[k].faction === faction);

/** A saved calling, if this side walks it, or null. */
export function affinityFor(faction, key) {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(AFFINITIES, key) && AFFINITIES[key].faction === faction ? key : null;
}
/** Level at which an heir chooses an affinity. */
export const AFFINITY_LVL = 3;

/** Every ability by key, faction and affinity alike. */
export const ABILITY_BY_KEY = Object.fromEntries([...Object.values(ABILITIES).flat(), ...RELICS, ...Object.values(AFFINITIES).flatMap((a) => a.abilities)].map((a) => [a.key, a]));
/** Which affinity an ability belongs to (or none). */
export const AFFINITY_OF = Object.fromEntries(Object.entries(AFFINITIES).flatMap(([k, a]) => a.abilities.map((x) => [x.key, k])));

/** AP an ability costs: bigger cooldowns, bigger costs. */
export const apCost = (ab) => ab.ap ?? Math.round(8 + ab.cd * 1.7);
export const AP_MAX = 100;

/** The starting loadout of a faction. */
export const defaultLoadout = (faction) => ABILITIES[faction].slice(0, 3).map((a) => a.key);

/** Abilities an heir may slot: the faction's own, the relics, and their affinity's three. */
export function abilityPool(faction, affinity) {
  return [...ABILITIES[faction], ...RELICS, ...(affinity && AFFINITIES[affinity]?.faction === faction ? AFFINITIES[affinity].abilities : [])];
}

/**
 * Does an heir know this ability yet? Its level, or for a relic, a page the
 * House has already found in a delve.
 * @param {any} ab @param {number} level @param {string[]} [relics]
 */
export function knows(ab, level, relics = []) {
  return (ab.lvl || 1) <= level || (!!ab.relic && relics.includes(ab.key));
}

/** @type {Record<string, string[]>} */
const LOADOUT_POOL = {};

/**
 * Validate a stored loadout: three distinct keys, each the faction's or one
 * of its affinities' (the House remembers an affinity slot for the next heir who
 * walks that path), or the default.
 * @param {string} faction @param {any} keys
 */
export function cleanLoadout(faction, keys) {
  // asked for every heir many times a second; the answer never changes
  const pool = (LOADOUT_POOL[faction] ||= [...ABILITIES[faction], ...RELICS, ...affinityKeys(faction).flatMap((k) => AFFINITIES[k].abilities)].map((a) => a.key));
  if (!Array.isArray(keys)) return defaultLoadout(faction);
  const now = keys.slice();
  if (now.length !== 3 || now[0] === now[1] || now[1] === now[2] || now[0] === now[2] || !now.every((k) => pool.includes(k))) return defaultLoadout(faction);
  return now;
}

/**
 * The three abilities an heir actually carries: the House loadout, with any
 * ability the heir cannot use yet (too low, or another affinity's) swapped
 * for an unlocked one (a fresh heir of a veteran House still has a full arc).
 * @param {string} faction @param {string[]} loadout @param {number} level @param {string|null} [affinity] @param {string[]} [relics] relic pages the House has found
 */
export function effectiveLoadout(faction, loadout, level, affinity = null, relics = []) {
  const pool = ABILITIES[faction];
  const keys = cleanLoadout(faction, loadout);
  const usable = (k) => knows(ABILITY_BY_KEY[k], level, relics) && (!AFFINITY_OF[k] || AFFINITY_OF[k] === affinity);
  const out = keys.map((k) => (usable(k) ? k : null));
  for (let i = 0; i < 3; i++) {
    if (out[i]) continue;
    const fill = pool.find((a) => (a.lvl || 1) <= level && !out.includes(a.key));
    out[i] = fill ? fill.key : keys[i];
  }
  return out.map((k) => ABILITY_BY_KEY[k]);
}

export const DODGE = { cd: 4.5, dist: 4.6, dur: 0.22, iframes: 0.32 };
/** How long Crow Step and Smoke Step are in the air (s). */
export const BLINK_DUR = 0.16;
/** rev26: how long a blink flies when its ability does not say (`fly`), in seconds. */
export const blinkDur = (ab) => ab.fly || BLINK_DUR;

/**
 * Boons: pick one of three on each level-up. Stacks unless unique.
 * `skill` lists the abilities a boon improves: it is only offered to an heir
 * who carries (has unlocked and slotted) at least one of them.
 * Lost when the heir dies; that is the roguelite half.
 */
export const BOONS = {
  vigor: { name: 'Vigor', icon: 'heart', desc: '+12% max health' },
  fury: { name: 'Brutality', icon: 'fire', desc: '+10% damage' },
  haste: { name: 'Haste', icon: 'auto', desc: '+12% attack speed' },
  swift: { name: 'Fleet Foot', icon: 'boot', desc: '+7% move speed' },
  keen: { name: 'Keen Edge', icon: 'mark', desc: '+6% critical chance' },
  leech: { name: 'Leech', icon: 'leech', desc: 'Heal 4% of damage dealt' },
  bloodlust: { name: 'Bloodlust', icon: 'drop', desc: 'Kills heal 10% of max health' },
  stonehide: { name: 'Stonehide', icon: 'shield', desc: 'Take 8% less damage' },
  focus: { name: 'Focus', icon: 'orb', desc: 'Abilities recharge 12% faster' },
  scavenger: { name: 'Scavenger', icon: 'coin', desc: '+30% gold and materials from kills' },
  last_stand: { name: 'Last Stand', icon: 'hs-boon-last-stand', desc: '+35% damage below 30% health' },
  thorns: { name: 'Thorns', icon: 'snare', desc: 'Reflect 15% of melee damage taken' },
  second_wind: { name: 'Second Wind', icon: 'candle', desc: 'Once, survive a killing blow at 30% health', unique: true },
  // faction boons
  blight: { name: 'Blight', icon: 'ws-boon-blight', fac: 'witch', desc: 'Attacks rot foes for 25% extra over 3s' },
  hexweaver: { name: 'Hexweaver', icon: 'ws-boon-hexweaver', fac: 'witch', desc: 'Hexfire and Bramble radius +30%', skill: ['hexfire', 'bramble'] },
  moonward: { name: 'Moonward', icon: 'ws-boon-moonward', fac: 'witch', desc: 'Ward Shell +40% strength', skill: ['ward_shell'] },
  silversmith: { name: 'Silversmith', icon: 'hs-boon-silversmith', fac: 'hunter', desc: '+15% damage to players and the undead' },
  marksman: { name: 'Marksman', icon: 'hs-boon-marksman', fac: 'hunter', desc: '+1.5 range with ranged weapons', max: 2 },
  trapper: { name: 'Trapper', icon: 'hs-boon-trapper', fac: 'hunter', desc: 'Iron Trap +40% damage, roots 1s longer', skill: ['iron_trap'] },
  // affinity boons
  sanguine: { name: 'Sanguine', icon: 'ws-boon-sanguine', aff: 'healer', desc: 'Blood Mend heals 30% more', skill: ['blood_mend'] },
  devotion: { name: 'Devotion', icon: 'ws-boon-devotion', aff: 'healer', desc: 'Dark Covenant lasts 4s longer', max: 2, skill: ['covenant'] },
  hellfire: { name: 'Hellfire', icon: 'ws-boon-hellfire', aff: 'warlock', desc: 'Doombolt bursts 30% wider', skill: ['doombolt'] },
  pyre: { name: 'Pyre', icon: 'ws-boon-pyre', aff: 'warlock', desc: 'Rain of Cinders lasts 2s longer', max: 2, skill: ['cinders'] },
  echo: { name: 'Echo', icon: 'ws-boon-echo', aff: 'siren', desc: 'Mirror Self makes one more illusion', max: 2, skill: ['mirror'] },
  thrall: { name: 'Thrall', icon: 'ws-boon-thrall', aff: 'siren', desc: 'Siren\u2019s Call holds 3s longer', max: 2, skill: ['call'] },
  packleader: { name: 'Packleader', icon: 'ws-boon-packleader', aff: 'druid', desc: 'Call the Pack brings one more wolf', max: 2, skill: ['pack'] },
  ursine: { name: 'Ursine Might', icon: 'ws-boon-ursine', aff: 'druid', desc: 'Your creatures hit 30% harder', skill: ['pack', 'bear'] },
  grace: { name: 'Grace', icon: 'hs-boon-grace', aff: 'purifier', desc: 'Cleansing Light heals 30% more', skill: ['cleansing_light'] },
  fervor: { name: 'Fervor', icon: 'hs-boon-fervor', aff: 'purifier', desc: 'Sanctify lasts 4s longer', max: 2, skill: ['sanctify'] },
  shroud: { name: 'Heavy Shroud', icon: 'ws-boon-shroud', aff: 'hexguard', desc: 'Cursed Mantle lasts 2s longer and turns 10% more harm', max: 2, skill: ['cursed_mantle'] },
  spite: { name: 'Spite', icon: 'ws-boon-spite', aff: 'hexguard', desc: 'Black Reckoning hits and mends 30% more', max: 2, skill: ['reckoning'] },
  barbs: { name: 'Barbed Heads', icon: 'hs-boon-barbs', aff: 'slayer', desc: 'Serrated Bolt bleeds 40% more', max: 2, skill: ['serrated'] },
  headsman: { name: 'Headsman', icon: 'hs-boon-headsman', aff: 'slayer', desc: 'Executioner\u2019s Shot treats a foe as low from 10% more health', max: 2, skill: ['execute'] },
  bulwark: { name: 'Bulwark', icon: 'hs-boon-bulwark', aff: 'templar', desc: 'Challenge shields 40% more', skill: ['challenge'] },
  crusader: { name: 'Crusader', icon: 'hs-boon-crusader', aff: 'templar', desc: 'Judgement hits 25% harder', max: 2, skill: ['judgement'] },
  chains: { name: 'Cold Chains', icon: 'hs-boon-chains', aff: 'inquisitor', desc: 'Binding Writ holds 1s longer', max: 2, skill: ['writ'] },
  truesight: { name: 'Truesight', icon: 'hs-boon-truesight', aff: 'inquisitor', desc: 'Witchfinder\u2019s Eye lasts 3s longer', max: 2, skill: ['witch_eye'] },
  kennelmaster: { name: 'Kennelmaster', icon: 'hs-boon-kennelmaster', aff: 'tracker', desc: 'Loose the Hounds brings one more', max: 2, skill: ['hounds'] },
  fangs: { name: 'Iron Collars', icon: 'hs-boon-fangs', aff: 'tracker', desc: 'Your creatures hit 30% harder', skill: ['hounds', 'mastiff'] },
  // gathering boons: each stack cuts the work time by a quarter and adds a little yield
  prospector: { name: 'Prospector', icon: 'ore', desc: 'Mine stone, ore and moonshard 25% faster, +1 yield', max: 2, gather: ['stone', 'ore', 'moonshard'] },
  woodsman: { name: 'Woodsman', icon: 'log', desc: 'Fell timber 25% faster, +1 yield', max: 2, gather: ['timber'] },
  herbalist: { name: 'Herbalist', icon: 'herb', desc: 'Pick herbs 25% faster, +1 yield', max: 2, gather: ['herb'] },
  wellspring: { name: 'Wellspring', icon: 'well', desc: '+20 maximum AP and faster AP recovery', max: 2 },
};

/** Base seconds to work a resource node. */
export const GATHER_TIME = 1.4;
/** Stacks of the gathering boon that covers resource kind k. */
export function gatherBoon(boons, k) {
  for (const [key, b] of Object.entries(BOONS)) if (b.gather?.includes(k) && boons[key]) return boons[key];
  return 0;
}
/** Seconds this heir needs to work a node of kind k. */
export const gatherTime = (boons, k) => GATHER_TIME / (1 + 0.33 * gatherBoon(boons, k));

/** Bloodline perks. cost(rank) in renown. */
export const PERKS = {
  hardy: { name: 'Hardy Stock', max: 5, cost: (r) => 15 * r, desc: (r) => `Heirs have +${6 * r}% max health` },
  keen_eye: { name: 'Keen Eye', max: 3, cost: (r) => 20 * r, desc: (r) => `Heirs gain +${3 * r}% critical chance` },
  old_blood: { name: 'Old Blood', max: 3, cost: (r) => 40 * r, desc: (r) => `Heirs are born at level ${1 + 2 * r}` },
  heirloom: { name: 'Heirloom', max: 2, cost: (r) => 30 * r, desc: (r) => (r >= 2 ? 'Next heir inherits weapon and armor' : 'Next heir inherits the fallen heir’s weapon') },
  deep_pockets: { name: 'Deep Pockets', max: 3, cost: (r) => 12 * r, desc: (r) => `+${4 * r} bag slots` },
  grudge: { name: 'Blood Grudge', max: 3, cost: (r) => 18 * r, desc: (r) => `+${10 * r}% damage against the House that slew your last heir` },
  affinity: { name: 'Attunement', max: 3, cost: (r) => 25 * r, desc: (r) => `+${6 * r}% ability damage and healing` },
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

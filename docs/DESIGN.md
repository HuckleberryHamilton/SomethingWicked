# Design: Something Wicked (as built, prototype 0.3)

## Pillars

1. **Death is a chapter, not a game over.** Characters are heirs of a persistent House. When one dies for good, the next carries the name with a new numeral. The House keeps its home, stash, renown and bloodline.
2. **The story is the score.** There is no rank #1. Each heir gets an auto-written epitaph and the season names honors. "Died atop a pile of 16" is the trophy.
3. **Danger is geography.** Five bands, mirrored. You can level a long way without seeing an enemy player, and you always know what a death would cost where you stand.
4. **One thumb.** Portrait, everything touchable in the bottom third, autobattle doing the busywork so the skill is positioning, timing and knowing when to leave.
5. **Micro.** About 100 players per shard, a ~230 KB client (gzipped), seasons measured in hours rather than years.
6. **Room to grow without a knife at your back.** Half of the valley is warded ground: havens and hinterlands, with lairs, errands and places to find. PvP is a choice you walk toward.

## The valley

The valley runs from the Witch haven (south) to the Hunter haven (north), 1260 m long. Your camera always looks toward the enemy, so "up the screen" is "toward danger" for both factions.

Its outline is an **asymmetric pill** (`shared/shape.js`): rounded ends, a meandering spine, a narrow contested waist (about 200 m) and wide havens (about 270 m). Side lobes break the symmetry; the two big ones are the **Hinterlands**: *The Hagmoss Hollows* off the Witch frontier (west) and *The Gallow Reach* off the Hunter frontier (east). Smaller bulges (*Candlewick Meadow*, *Tallow Downs*, *The Ashfold*, *Gorbmouth*, *Mirefen Cove*, *Ironcrag Cove*) give each band its own shape. The walkable area is about 350,000 m², 2.3 times 0.2's valley.

| Band (relative to you) | Monster level | PvP | If you die here |
|---|---|---|---|
| Your Haven (225 m deep) | 1-6 | No | **Sheltered.** Knocked out, wake at the hearth, nothing lost. |
| Your Hinterland | 8-16 | No (warded: enemies cannot enter) | **Fallen, not slain.** Bag drops; heir wakes wounded. |
| Your Frontier (293 m) | 7-15 | Yes (enemies trespass) | **Fallen, not slain.** Bag drops as a lootable cache; heir wakes wounded (-20% health, 60 s). |
| Contested (224 m) | 16-25 | Yes | **Death is final.** The heir's ledger closes; the next heir is raised. |
| Enemy Frontier | 7-15 | Yes, and their Bastion shoots you | **Death is final.** |
| Enemy Haven / Hinterland | - | - | **Warded.** You cannot enter; you slide along the ward line. |

- Monster level is a continuous function of distance from the middle, so danger grows smoothly from both edges. Hinterland monsters are one level above the band they sit in.
- Monsters you outlevel by 5+ have reduced aggro radius, and by 8+ ignore you, so low-risk farming exists but gives little XP.
- A monster that gives up a chase runs home with the wounds it has. Once there and left alone for 6 s, it mends 8% of its health a second (lair monsters never do).
- **Banking:** walking into your own Haven, or into your hinterland **camp**, deposits everything you carry (except draughts) into the House stash. What you carry outside is what you can lose.
- Monsters nobody is near sleep (they skip their AI and quietly reset), so the big valley costs little.

Key places: two towns (16 home plots each, a hearth, a workbench, a memorial obelisk, a notice board), a camp in each hinterland, eight waystones per side, a Bastion for each faction at the edge of its frontier, three Shrines spread across the contested waist, the Gorb Warren (raid boss arena) in Gorbmouth, 28 lairs, about a dozen open delves, and about 120 named landmarks (groves, chapels, bone fields, glimmers, standing stones, fairy rings, gibbets, wells).

### Regions, rivers and rocks
Every stretch of ground belongs to a named region (`shared/regions.js`), each with a biome that sets its ground, props, terrain and the creatures that like it: *Hollowmere*, *Thistle Copse*, *Willowbrook*, *Bramblewood* (thick forest, thornlings), *the Mirefen* and *Rook's Fen* (marsh pools, reeds, bog wisps), *Crookback Tors* (knuckled hills and outcrops, cairn trolls), *the Ashen Waste*, *Gallows Ridge* (black spires, restless bones, barrow ghouls) and *the Emberfield*, *Gibbet Moor* and *Harrow Down* (heather), *Ironcrag Heights* (crags, wolves, cairn trolls), *Blackpine Wood*, *Gallowford* and *Millbrook* (farms, bristlebacks), *Harrow Orchard*. The meadows have bristlebacks too, and carrion crows flock over both hinterlands. Borders wander; the air takes the region's tint; walking into a new one slides its name in on the left.

- **Rivers** (the Mire, the Gallowrun and two brooks) cross the valley wall to wall. Anyone can wade, slowly (deeper water is slower); the road crosses each on a plank bridge. Marsh pools wade the same way.
- **Rock outcrops, spires and great trees** block movement. Walking into one slides you round it, so they make cover and chokepoints without trapping anyone. Tors, crags and the ridge are thick with them; meadows hardly have any.
- **The road** winds: long lazy meanders and a few tight bends, never more than half-way to the walls.

### Delves
Caves, crypts, hidden glades and old mines open at delve sites around the valley: about a dozen at once, spread over the havens, frontiers, hinterlands and the contested middle. Each lasts 10-20 minutes, then collapses (anyone inside scrambles out at its mouth), and another opens elsewhere. The feed and chat announce both.

- Walk to the mouth and press **Enter**. Your party shares one instance; a new party gets its own. An instance is a layout built from a seed (`shared/delves.js`): rooms carved from rock, joined by passages (a spanning tree plus one loop), the entrance nearest the bottom and the keeper's hall farthest away. Server and clients build the same walls from a handful of numbers.
- Every room holds monsters of the kind (wolves and gorbs in caves, bones, wights and ghouls in crypts, thornlings in glades, gorbs and brutes in mines). The keeper (Ashwolf Matriarch, Barrow King, the Thornmother, Broodkeeper) waits with two guards.
- The keeper's fall opens the chest: gold, the kind's materials, a guaranteed piece of gear (Fine or better, 35% Rare), half a level of XP and 2 renown. A portal appears in the hall; the one you came in by works all along.
- Below ground, the rules of the band above hold: a delve in your frontier costs your bag, one in the contested middle costs the heir. No PvP below. An heir saved below wakes at the delve's mouth.
- Players and monsters find their way through the passages (breadth-first over the tiles; straight lines when the way is clear).

### AP and callings
Every ability spends **AP** (cost grows with cooldown, 20-45). AP refills over time (faster out of a fight), with every blow you land, and by 25 from a draught. Abilities you cannot afford dim on the arc.

At level 3 every heir chooses a **calling**. Each side has five of its own, mirrored role for role: a healer, a damage dealer, a tank, a controller and a creature caller. A calling brings a passive, three abilities for the arc, the last of them its special at level 16 (the House remembers the slot for the next heir on that path), and two boons of its own. It can be changed at home or in camp, for gold. Code: `AFFINITIES` in `shared/data/progression.js`.

Witches:

| Calling (role) | Gift | Abilities (level 3, 8) | Special (level 16) |
|---|---|---|---|
| **Dark Healer** (healer) | Heals and shields 25% stronger; a draught also mends kin within 6 m | Blood Mend (burst + mend over time, party), Dark Covenant (party +20% damage, +15% attack speed, 8 s) | Leechcraft: for 8 s every blow you and nearby kin land mends whoever landed it |
| **Warlock** (damage) | Abilities 12% harder, blasts 15% wider | Doombolt (a slow bolt that bursts), Rain of Cinders (burning ground, 5 s) | Hellmouth: the ground drags foes in, then erupts |
| **Hexguard** (tank) | +10% health; 4% less harm for each foe within 6 m fighting you (up to 20%) | Cursed Mantle (creatures near turn on you; 30% less harm and whatever strikes you rots, 6 s), Black Reckoning (hits every foe around you for the harm you took in the last 6 s, capped, and mends a third of it) | Sin-Eater: 6 s of taking two fifths of the harm meant for kin near you; half of all you took comes back as health |
| **Siren** (control) | Foes that strike you may be beguiled (they forget to fight for 1.2 s) | Mirror Self (illusions draw the foe's eye, then shatter and beguile), Siren's Call (charm a creature to fight for you; a player is beguiled) | Lullaby: creatures near you sleep for 5 s (keepers and bosses do not); the blow that wakes one lands half again as hard |
| **Druid** (creatures) | Wild beasts ignore you until struck; your creatures stay 30% longer | Call the Pack (two spirit wolves), Wild Bear (a guardian that taunts) | White Hart: a stag that mends you and your party and makes your creatures hit a quarter harder, 14 s |

Hunters:

| Calling (role) | Gift | Abilities (level 3, 8) | Special (level 16) |
|---|---|---|---|
| **Purifier** (healer) | Heals and shields 25% stronger; a draught also mends kin within 6 m | Cleansing Light (mend, and clear rot, roots and beguiling), Sanctify (party +20% damage, +15% attack speed, 8 s) | Bell, Book and Candle: strikes off every curse on kin near you, shields them, nothing holds you for 6 s; undead burn |
| **Slayer** (damage) | Critical hits bleed (40% of the hit over 4 s); foes bleeding from your blows (bleeds, caltrops) take 10% more from you | Serrated Bolt (a hit, then a heavy 6 s bleed), Executioner's Shot (one big shot, twice as hard below 35% health, +25% on a bleeding foe) | Bloodletting: every foe bleeding from your blows bleeds out at once and you mend for each; the rest start to bleed |
| **Templar** (tank) | +15% health, 10% less harm | Challenge (creatures near turn on you, and a shield), Judgement (smite and pin everything around you) | Raise the Standard: a banner for 8 s; kin beside it take a quarter less harm and strike 10% harder |
| **Inquisitor** (control) | Cannot be beguiled; strikes illusions twice as hard | Binding Writ (root a group), Witchfinder's Eye (shatter illusions; foes revealed take 20% more) | Trial by Ordeal: a ring of brands for 5 s that creatures cannot leave, and it burns |
| **Tracker** (creatures) | 12% faster out of a fight; your creatures stay 30% longer | Loose the Hounds (two hounds), War Mastiff (a guardian that taunts) | Peregrine: a falcon for 14 s; whatever it stoops on takes 12% more harm for a moment |

The two tanks hold the front differently: the Templar is a wall (health, a shield), the Hexguard grows harder the more foes crowd it and pays the harm back. Damage over time is mostly the witches' way (Blight, Curse of Frailty's rot, Rain of Cinders); the Slayer is the hunters' answer, with bleeds.

Creatures on a player's side follow them, fight what they fight, are hostile only to the other side where PvP is legal, never hurt kin, and credit their kills to their owner.

### Chat
Say (everyone within the interest radius, either side), Kin (your whole faction), Party and Valley (everyone, both factions; bots never use it, so an answer means a real player is on). Lines are cleaned in the sim (no control or invisible formatting characters, 140 characters) and rate-limited (four at once, one more every 2.5 s, no repeats). A few lines fade in bottom-left; the bubble opens the log. Bot Houses chatter in character, now and then.

### Strikes
For a player who spoils it for others, given by the keeper with `tools/strike.js` on the server, never from the game. First: a shadow mute for an hour (they play on and see their own lines, nobody else does). Second: a day. Third: off the online valley until the first season turn at least two days away, House and saves kept. Strikes clear after four clean weeks, counted from the end of the last one.

### Camps
A camp sits in the heart of each hinterland: tents, a fire, a notice board and a waystone. It banks your bag, heals you at haven speed, lets you craft and equip from the stash, and no monster follows you in.

### Waystones
Fast travel inside your own warded country. The hearth is always known; the other five (haven gate, mid-frontier crossing, camp, the steps near your bastion, a meadow stone) are found by walking up to them, and the **House** remembers them for every future heir. Stand at one and pick another on the map: a 2.5 s channel, broken by damage or moving. Bots use them too.

### Lairs (micro-raids)
Eighteen lairs: three in each haven, four in each hinterland, two on each frontier. Four kinds (Den, Nest, Circle, Barrow), each guarded by a **keeper**, an elite (Ashwolf Matriarch, Gorb Broodkeeper, Hexed Shaman, Barrow King) with telegraphed slams, summoned adds and an enrage.

- Walk in and press **Rouse**. The lair is claimed by you and the party members close by: its monsters only fight you, and nobody else can hit them or steal the chest.
- Two waves, then the keeper, within 3 minutes. Walk away for 8 s, wipe, or run out of time and the lair resets. Lair monsters keep their wounds if they leash.
- The chest: gold, materials by kind, a guaranteed piece of gear (Fine or better, 22% Rare), 30% of a level of XP, +1 renown, and a ledger line. Then a 4-minute cooldown for your House on that lair.
- Sized for one heir of the lair's level (headless runs: 67-100% solo clear rate, failures are deaths); parties get extra adds and a sturdier keeper but clear easily. Keepers grow tougher faster than the open world past level 8. Run `npm run lairs` to measure.

### Errands (miniquests)
A board of three offers fitted to the heir's level; carry up to three. Kinds: **hunt** a monster type near your level, **gather** a resource, **find** a named place, **clear** a lair, and from level 14 a **bounty** (defeat enemy heirs your level or above). Rewards land the moment it is done: XP sized to the level (18-50% of a level), gold, sometimes gear, a little renown. The board refreshes every couple of minutes at home or camp, and stale offers are replaced as the heir levels. Markers show on the map and minimap.

### Discovery
Walking within 9 m of a named place discovers it for this heir: a toast, 5% of a level of XP, and a mark on the map (unfound places show as `?`). The Atlas tab lists places, waystones and the lairs of your country.

### Day and night
Night falls with **Raid Night**: dusk over the last 50 s before it, a cold moon and deep fog during it, dawn after. At night every fire matters: hearths and camp fires throw warm light, your heir carries a lantern, known waystones glow, roused lairs burn red and held shrines shine in their owner's color.

## Factions

| | Witch (Manakind) | Hunter (the Helsings) |
|---|---|---|
| Starter weapon | Hawthorn Wand (ranged) | Hand Crossbow (ranged) |
| Melee option | Bone / Hexed Sickle | Silvered Saber / Wolfsbane Blade |
| Ability (start) | Hexfire: AoE burst at target | Silver Volley: up to 3 targets |
| Ability (start) | Bramble Snare: AoE root around you | Iron Trap: hidden trap, roots the first foe |
| Ability (start) | Ward Shell: shield you + party | Hunter's Tonic: heal you + party over time |
| Level 4 | Soul Leech: draining bolt, heals you for 60% of it | Silver Stake: one heavy bolt (3x power) |
| Level 5 | Widdershins: flings foes back all round you; they come on slowly | Blunderbuss: a cone of nails and silver, hardest up close; knocks foes back |
| Level 6 | Murder of Crows: crows fly from foe to foe, four in all | Powder Keg: a lit keg that goes up a moment after it lands |
| Level 7 | Crow Step: burst into crows and fly 6.5 m ahead, untouchable the whole way, then gather back into the heir (rev26) | Smoke Step: go up in smoke and step out 6 m back, untouchable the whole way, rooting foes in the smoke (rev26) |
| Level 9 | Evil Eye: creatures near you turn and run (not the great ones); an heir forgets to fight | Cold Iron: the next three blows all but glance off, and whoever struck is staggered |
| Level 10 | Curse of Frailty: foes near the target take +20% and rot | Hunter's Mark: foes near the target take +25% |
| Level 11 | Poppet: a stitched doll; 6 s later the target suffers a third of your harm again | Quickdraw: 6 s of striking half again as fast, with twice the AP from each blow |
| Level 12 | Broomstick: fly fast for 3 s, over water too; no casting while riding | Bolas: a throw that roots the target |
| Level 13 | Wither: your next ability on the target does double | Bounty Brand: if it dies near you, gold, a little XP and a full AP well |
| Level 15 | Cauldron: a pool that mends kin and slows foes | Holy Water: burst that heals kin and burns foes (harder on undead and witches) |
| Level 17 | Familiar's Eye: a crow flies ahead; below ground the dark lifts; traps and veiled foes there are shown | Caltrops: a patch that slows and bleeds foes |
| Level 19 | Moonlit Veil: monsters and the other side lose you for 4 s; the first blow out of it does double | Flare: dazzles monsters (most blows miss), shows enemy traps, breaks veils |
| Level 20 | Witching Hour: ground where foes crawl, strike seldom and wither, 5 s | Spring Gun: a tripod gun that shoots whatever comes near, 9 s |
| Level 21 | Grave Rise: your last kill rises to fight for you (gives nothing when it falls) | Grapple Hook: reel a small foe in, or fly to a big one (or when moving) |
| Level 23 | Blood Price: pay 15% health for a full AP well | Deadeye: hold still 1.5 s, then a shot through the whole line (3.2x) |
| Faction boons | Blight, Hexweaver, Moonward | Silversmith, Marksman, Trapper |
| Home style | Slate roofs, cauldrons, scrying orbs | Thatch, trophy racks, map tables |

Enemy traps are not replicated to the other faction: they are genuinely hidden (a Flare or a Familiar's Eye shows them for a while). A veiled heir is not replicated to the other side either, unless they stand within 2 m.

**The long road.** Every level from 3 to 23 brings something: a faction ability, a relic, or (at 8 and 16) one of the calling's own. The ten added in rev18 went where nothing used to come (5, 6, 9, 11, 20), the specials at 16. Levels 24 and 25 bring nothing new on purpose: that is the time to bring your best things home and go out in a blaze of glory.

**Relics** belong to neither side: Lodestone (level 14: draws in caches and gathers up to 4 ready nodes around you), Waystep (18: mark a spot, use it again within 20 s to step back, free), Revenant's Oath (22: 6 s where nothing takes you below 1 health, then 3 s of taking 25% more). A delve keeper's chest sometimes (1 in 4) holds the page for a relic the heir has not reached yet; the House keeps the page, so every heir after can use it early.

**Calling looks.** Once a heir takes a calling, the arc wears its colour (rims, cooldown sweep, glow), its seal is pressed where the arc bends, and the AP liquid in the vessel takes the colour too (health stays red). Choosing it plays a moment: the calling's card, and its abilities fly into the arc.

**Loadouts.** An heir carries three of their faction's eighteen abilities (and any relics and calling abilities they know); the rest are on the quick button's fan, which turns into rows above the button once there are more than eleven, the dash, the way home and the calling's own nearest the thumb. The House remembers the arc for every heir (Bag, Skills; or hold an ability button). Swapping is free at home or camp; in the field a newly readied ability starts on full cooldown, so it is a choice rather than a way around cooldowns. A fresh heir who has not reached a slotted ability's level gets an unlocked one in its place. Marks and curses show as a red sigil over the foe.

## Combat and autobattle

- **Sight range is 9 for everyone**, independent of weapon. It is the engagement radius.
- Autobattle (on by default) auto-targets monsters in sight, moves into weapon range and attacks. Melee runs up and swings; ranged stops at range and fires.
- **Autobattle never starts PvP.** It only targets players who attacked you in the last 10 s. Tapping an enemy makes it a manual target and you attack it.
- The thumb always wins: dragging the stick or tapping the ground suppresses auto-approach (attacks still fire if in range, so you can kite).
- **Effects (rev27, Options):** Rich (the default: glow round fires and spells, soft shade where things meet, fine ink lines, grass on the meadows, cloud shadows, low mist and a dusk colour grade), Full (the look before rev27) or Lite. Devices on Full move up to Rich once.
- **Tap to walk (rev25, Options):** Always, Not in fights, or Never (the default). It decides whether a tap on open ground, or on a waystone or lair, walks you there; "in a fight" means a living target, or a blow on you or your target, in the last 5 s. Dragging always walks, and taps on monsters, enemies, nodes and boards still act. Saved per device, client only. Ham, Jan 1: "Go for the options switch, and default to never".
- Autobattle stops if you are idle for 90 s, so nobody farms unattended.
- Dodge: 4.6-unit dash, 0.32 s invulnerability, 4.5 s cooldown. A thumb flick on the world dashes the way it was thrown, and the dash button dashes the way the stick points; with no thumb on the stick it steps back from your targeted foe, or else goes straight ahead. Over the network your own dash plays on your screen at once and holds until the server catches up; the flick can be bound to any ability instead (even a slotted one), or turned off. Telegraphed slams (Gorb Brute, Gorb Mother) show a red circle first.
- Projectiles home lightly; dodging is about i-frames and leaving the circle, not aim.

### Wrath and Zeal (the fury ribbon)

The vial has one ribbon with two faces. The gold face is XP. From level 5 the other face is **Wrath** (witches) or **Zeal** (hunters): it fills red from the knot down as you fight, and the fuller it gets the more the twisting cloth turns its red face out. Full, the whole ribbon shows red and smoulders.

- **It fills from fighting:** every blow landed (pets count half), crits a little more, kills more again (elites, keepers and heirs most), and the hits you take (a whole health bar of hits is a fifth of it). About a minute of steady fighting fills it. It cools slowly once you have been out of a fight for 6 s.
- **How the ribbon moves:** a blow you land flutters it a little where it hangs; a kill sends a shine down it. A hit you take swings it out, back once, and lands it on another of three spots across the glass: always for a heavy hit (a sixth of your health or more), one time in five for a light one.
- **Unleash it** with the seal that appears in the bend of the ability arc (or X). 20 s of mayhem: blows 30% harder on monsters (15% on heirs), swings and shots 25% quicker, cooldowns run 50% faster, AP keeps refilling. The red face burns away from the tail as the clock.
- **Wrath** opens with a ring of witchfire that hits and roots everything within 5.5 m; while it burns every blow sets the foe burning and drinks a little life back.
- **Zeal** shakes off roots, rot and beguiling and looses silver at up to six foes within 9 m; while it burns every shot is echoed at a second foe nearby, and blows on you land 15% softer.
- **Blaze of glory (levels 24 and 25):** the ribbon fills half again as fast, cools half as fast, burns for 30 s and opens with a full AP jar. An heir who falls with it burning gets "Went out in a blaze of Wrath/Zeal" on the Memorial.
- Burning heirs shed embers or sparks in the world, so the other side sees the mayhem coming. Bots unleash theirs when full. Fury is not saved: a restart or a new heir starts it empty.

## Lineage, the Ledger and honors

- A House has a given name ("Aric") and a House name ("Vane"). Heirs are "Aric I", "Aric II"... in roman numerals.
- Each heir's **ledger** tracks: peak level, monster kills by family (gorbs, beasts, wights, the Mother), player kills, valor, falls, shrine time and captures, bastion breaches, boss kills, gold earned, crafts, the level at which they first saw an enemy player, the size of their final fight (kills in the last 60 s) and the players they killed in the last 45 s.
- **Valor** weighs each player kill by level gap: `clamp(1 + (victim - killer) / 5, 0.1, 4)`. Killing someone far below you is worth 0.1. Valor is shared by everyone who damaged the victim in the last 15 s.
- The ledger also counts lairs cleared, lair keepers slain, errands done and places found; the epitaph card shows them.
- **Epitaphs** are generated from the ledger, e.g.: *"Died atop a pile of 16. Slew 550 gorbs, and 74 witches, in 3 hours. 74 to one. Killed by a level-3 nobody, after cutting down 2 level-15s who came at once."*
- **Honors** (season-wide, no ranks): Atop the Pile, Held the Line, Giant Slayer, The Long Ledger, Lived to Fight Another Day, Never Saw Them Coming, Breaker of Bastions, Motherbane, Gorb-Reaper.
- **Renown** for the House comes from each finished heir's ledger (peak level, kills, valor, captures, breaches, boss kills, +20 for surviving the season) and from XP earned past the level cap.
- **Bloodline perks** (permanent, bought with renown): Hardy Stock, Keen Eye, Old Blood (heirs start at level 3/5/7), Heirloom (next heir inherits the weapon, then armor), Deep Pockets, Blood Grudge (+damage against the House that killed your last heir), Attunement (+ability damage and healing).
- **Heirlooms have names and histories.** The first heir to pass an item down names it (*Aric IV's Saber*); every carrier is remembered with how they ended and at what level, and the item shows "carried by 3 heirs". Heirlooms pass on at death and at season's end.
- **Revenants (rev16, on by default; `REVENANTS=0` turns them off).** An heir slain for good outside a delve rises where they fell as "Name, risen" (an elite at their level, up to 6 at once valley-wide) for 10 minutes, then sinks back unless fighting. Everyone hears it: the House it came from and heirs within 150 m get a banner and a sound, the rest a line; the risen show on every map as a pale ring. Putting one down pays renown: 3 to the other side for hunting it, 2 to its own side for laying it to rest, 5 to the House it came from. Ham, Dec 30: picked this as the game's hook.
- **Epitaph cards.** The death and season-end screens can draw the heir's epitaph and numbers as a portrait image and share it (Web Share on phones) or save it.

## Roguelite boons

Every level-up offers three random boons; pick one. They stack and die with the heir. Pool: Vigor, Brutality, Haste, Fleet Foot, Keen Edge, Leech, Bloodlust, Stonehide, Focus, Scavenger, Last Stand, Thorns, Second Wind (once per life, survive a killing blow), plus three per faction. The pick is never forced mid-fight: a "Boon ready" button waits until you tap it.

## Seasons and Raid Night

- A season is the unit of play. It has a soft level cap of 25. On a server each season is one part of the valley's year (below): spring, summer or autumn last 2 days, winter 1, and a long freeze winter 3, ending at the server's local midnight. `SEASON_CLOCK=fixed` goes back to `SEASON_MINUTES` of game time. Offline seasons last 45 min. XP pacing stays at the 0.1 floor that 12 h seasons had; Ham wants the turnover ("hitting 25 in a week isn't the flex, doing it 3 or 4 times").
- **Shrines** in the contested middle are captured by standing on them (net presence pushes a -100..100 meter). Held shrines score every 5 s.
- **Raid Night** falls twice a day at set local times on a server (12:30 PM and 8 PM by default, `RAID_TIMES`, 20 minutes long, `RAID_MINUTES`); offline it comes on a timer. The hour before builds up: the feed counts down at 60, 15, 5 and 1 minutes, heirs answer the rally on the Season page (it shows the countdown, what is at stake and who has rallied; bots drift in too), and dawn says which side took the night and whose heir earned the most. Ham, Dec 13: "2 a day is fine but we'll need to make the about page feel like a real event." During it shrine scoring doubles, and a faction holding two shrines can breach the enemy Bastion (6500 HP, shoots trespassers). A breach scores 150 and marks every attacker's ledger. Bastions rebuild at dawn.
- **The Gorb Mother** waits in the Warren: level 25, telegraphed 5.5 m slams, summons gorblets, enrages below 30%. Killing her scores 120, drops rare gear and sends a *Mother's Eye* trophy to the killer's home. Both factions can fight her (and each other) there.
- **Season end:** every living heir retires with *"Lived to fight another day"*, honors are named, and a new season starts with the next heir of every House.

## The valley's year

- On a server, each part of the year is one Season (above). The year follows the real clock, one real week long, turning at the server's local midnight. Year 1 began Monday 7 December 2026 (`CALENDAR` in `shared/constants.js`, code in `shared/sim/calendar.js`).
- **A plain year:** spring 2 days, summer 2, autumn 2, winter 1.
- **A long freeze year:** spring 1, summer 2, autumn 1, winter 3. Each year rolls 1 in 4 for a long freeze (`longFreezeChance`), never two years running, so about one week in five. Every server and phone works it out from the date, so nothing is saved. Year 2 is plain and year 3 is the first long freeze.
- What it changes: when each Season ends (heirs retire and honors are named at each turn of the year), the standing banner names the season ("Spring · ends in 1d 4h", "Long freeze"), the light and ground lean toward the time of year (green spring, warm summer, amber autumn with falling leaves, cold winter with snow, heavier in a long freeze), and a line under the map banner and on the season sheet. Raid Night falls twice a day inside each season.
- Upgrading a live valley: the 12 h season running at the update carries on, with its number and score, as the part of the year it is in, and ends with it. A season saved in an earlier part of the year (the server was off when it turned) ends on the first tick, and its absent heirs retire as they come back.
- `CALENDAR_DAY_MINUTES=5` on the server runs the year on short days, for testing only.
## Daily events

- Every day at the server's midnight (the House Well's clock, apart from the season) the valley draws four events from the day number and the valley seed: a **hunt** (a cull of one common monster, a family purge, or Big Game where each kill scores its level), a **gathering** (one resource, or every node), one **below ground** (monsters slain below, cleared delves, sometimes a featured delve kind), and **Lair Breakers** or a **Blood Feud** (enemy heirs beaten).
- Each event ranks every heir who scored, by the first name of their House's line and their portrait; party members share kills. Summoned adds and creatures score nothing. The day's boards (top 300 each) are saved in the shard's meta `daily` and survive restarts; at midnight yesterday's winners are kept and named in the feed.
- The unrolled standing banner shows one event at a time with your place; a tap on it opens the full rankings.
- **Ribbons.** When a day closes, the top three heirs of each event win a ribbon for their House (gold, silver, bronze; bots win none). The tally shows as a chip on roster cards (party, kin nearby, your own lineage, the Login slots) and beside each name on the boards. It is counted once per day even if the server restarts mid-close.
- **The day's omen (rev16, on by default; `OMENS=0` turns it off).** Each day also draws one omen, the same for every heir on the shard, in shuffled runs so each comes round about weekly and never two days running: **Blood Moon** (monster blows on heirs outside their haven +15%, monster gold +30%), **Green Man's Day** (+25% from a gather, at least one more), **Gravesday** (revenants walk twice as long and pay double renown; only where revenants are on), **Fair Winds** (+8% walking speed), **Thin Veil** (dash cooldown -30%), **Crows' Gossip** (errands pay +25% gold and XP). It is told once a day with a banner and kept as a line on the unrolled standing banner. Ham, Dec 30: picked a daily omen.
- **The permanent record.** Each closed day is written to the shard's meta as `dailyday:<day>`: every event with its top ten and every real player's own place, each row naming its House id. No prizes yet; if prizes come later, they can be paid out from these records for past days.

## Home, crafting and decor

- Homes sit on a 6x6 plot in town. Hovel (6 decor slots), Cottage (12), Manor (20). Everyone's home is visible to everyone.
- **The yard matches the grid (rev26).** Each house stands inside the squares the Home grid marks as the house; before, the 3D house reached a square further toward the road and hid what stood in the row in front of it. The passes' decor (Fell cairn, Ram's skull, Frost wreath) got the 3D shapes and grid icons it was missing. Saved layouts keep their squares.
- Decor is crafted and placed in the House sheet. Each piece has **comfort**; total comfort gives **hearth warmth**, a bonus to XP for every heir of the House (1.5% per comfort, max 45%).
- Crafting only happens in your Haven, from stash + bag. Gear comes in three tiers (item level capped at 9 / 17 / 25) with quality rolls (Common, Fine, Rare, Mythic). Tier 3 needs Moonshard and Grave dust from the contested middle.
- Five worn slots: weapon, armor, trinket, **hat** and **boots**. Each piece has a job. Hats give crit and *wit* (AP comes back faster, capped at +35%); boots give fleetness (move speed, the shared cap is 20%) and *nimble* (the dodge comes back sooner, capped at 35%). Each side has four hats and four boots across the tiers, found as drops and crafted at home. Trinket, hat and boots always fall with the heir; armor and weapon are kept by the heirloom perk.
- What you wear shows on the heir: the hat and boots each have their own shape and colour (feathercaps, red slippers, a witchfinder's capotain), and the robe or coat takes the armor's colour unless the player picks a dye in the Bag. The portrait wears them too. A trinket shows as a brief glint at the chest every ten seconds or so (staggered per heir): its colour is the trinket's main bonus, its brightness the item level and the number of sparks its tier.
- Resources: timber, stone, herbs, ore (gathered at nodes: tap a node, or stand next to one), hide, gorb gel, grave dust (monster drops), moonshard (contested nodes).
- **Loot on the ground (rev26).** What a monster carried (gold, materials, gear) falls where it died as a small pile. For 60 s only the heir who earned it and their party can take it; then it is anyone's, and it fades at 3 minutes. Walk over a pile to scoop it up, or tap it to walk there and take it. Autobattle walks to your own piles once the fight is done. With a full bag the gold and materials are taken and the gear stays on the ground (it is no longer salvaged on the spot). Kill loot close together goes on one pile. Lair chests, errand prizes and keeper trophies still go straight to the bag, and the Mother's Eye straight home.
- **Gear above your level (rev27, Ham, Jan 2).** Any piece can be worn, but power, armor and health from it are held to item level = your level + 5 (`GEAR_BUFFER` in shared/data/items.js), so a level 1 heir's inherited level 16 staff hits like level 6 gear and grows into its full strength at level 11. The item panel shows what it does now and, under the table, its full strength and the level it reaches it.
- **Gather picks up loot (rev27).** With Gather on and nothing to fight, the heir also walks (up to 20 m) to any loot pile they may take and have room for: gear someone dropped, a fallen heir's cache, and kill loot that is theirs or open to all.
- **Drop gear (rev26).** Any piece in the bag, or in the stash at home or camp, can be dropped at your feet (two taps in the item panel). It belongs to no one once dropped, is taken with a tap (walking over it does not pick it up, and autobattle and bots never go for it); from rev27 an heir with **Gather** on also walks to it and takes it, though never a piece they dropped themselves, and fades after 5 minutes. Gear a friend takes while at home or camp goes on to their stash. The dropper's House is saved the moment it drops, so the same piece can never be in an old save and on the ground at once; if the server stops with it on the ground, it is lost, never doubled.

## First run

One coaching banner at a time, each shown when it becomes relevant and retired the moment the player does the thing: move, fight, loot, boon, errands, waystone, camp, lair, home, frontier, hinterland, contested. Tap a banner to skip it.

## Party

Up to four. Invite kin from the Party sheet or by tapping them. Party members share XP within 32 m (each gets 80%), and Ward Shell / Tonic reach them. Bots accept invites from players near their level and follow their leader.

## Bots

Bot Houses use the exact same input and command paths as players. They have personas (cautious, steady, bold, raider) that set how deep they push relative to their level, whether they hunt enemy players, and how they behave on Raid Night. They gather, craft upgrades, decorate, party up, run lairs near their level, grow in their hinterland (cautious ones most), travel by waystone on long trips, die and raise heirs, which fills the memorial. On a server they backfill toward a target population and leave as humans arrive.

## The Deeps (rev10)

Four cave networks under the valley wall, one shared, lasting place each (not per party): Crow Deep and Gallow Deep under the hunters' side, Hagmoss Deep and Candle Deep under the witches'. Crow and Candle are flooded (the underground river); Gallow and Hagmoss are dry.
- **Ways in:** each network has a home mouth in its owners' country and a contested mouth on a flank (the Cinder Shelf, the Smoulder). The seal (old wardstones at z ±150) lets owners through and holds the other side back, so a raider from the flank only ever reaches the deep half.
- **Level and death:** a step harder than the ground above, harder with depth (the deep hall, the Sump, is 25). Never sheltered below: fallen, not slain, under your own haven and frontier (the bag drops); final under the contested middle and enemy ground.
- **The dark:** hunters go down with the lantern lit (see 12 m, noticed from 16 m); witches go down dark (night-eye 6 m; hunters in the dark see 3 m; noticed only within 4 m). The lamp button switches it. Gear `dark` adds metres. Fury, a burst of fire, a picked glowcap (60 s) and lit braziers or old miners' lamps also give light.
- **Monsters:** lamp-moths come to any light from 20 m and three on you put the lantern out for 5 s; hush-hobs are blind, come to noise from 14 m and keep out of the light unless struck from it; blindworms travel under the floor and come up under you; the keepers are the Knucker (flooded, dives every 14 s) and Old Hob (dry, hears from 20 m, screams at half health), 10 min respawn, halved on Raid Night.
- **Hazards:** bad air in the dry networks (AP and health drain, the lantern dims at its edge, a canary goes quiet); firedamp (fire thrown into it blasts everyone within 5 m for 40% health, 2 min to refill); black water slows; cracked roofs come down on a fight beneath them.
- **The Sump:** the Names Wall lists this season's fallen of its side who died below (read from the memorial). Falling in the Sump with fury burning earns "Went down into the dark in a blaze of ...".
- **Finds:** glowcaps and jet (new resources), ore, stone, cave-weed; two lost packs of a mining crew per network (searched once per heir: gold and a line). Finding both in one network wakes the Foreman's Bones in its Sump for that House (Vane's Pit Lamp is its trophy).
- **The flanks** above are filled from the contested table (about 8 spawns a flank), with moonshard and stone, and glowcaps leak out of every mouth.
- `npm run caves` prints each network's make-up and times a party against each keeper.

- **On the valley map (rev26)** each Deep is drawn where it lies under the mountains: every tunnel faintly, what you have walked this visit brighter, its mouths as on the little map and its name by the great hall. (Before, the map was black there, with only your own mark.)

## Decisions made on the open questions

| Question | Call | Why |
|---|---|---|
| Phone drops connection in the Contested | Heir **lingers 12 s** at 50% damage taken; reconnect resumes it; otherwise it is pulled to the hearth. In your Haven logout is instant. | Neither a free kill nor a free escape. |
| What does the next heir keep? | House keeps home, stash, renown, perks. Optional Heirloom perk passes weapon/armor down (-2 item levels, marked "heirloom"). | Death stings without erasing progress. |
| Accidental PvP in a permadeath game | Autobattle never initiates against players; havens are PvP-free and warded. | Consent comes from a tap or from being attacked. |
| Grinding low levels for K/D | Valor scales by level gap; honors use valor and gap, not raw kills. | "74 to one" should mean something. |
| Inventory busywork on mobile | Kill loot is scooped up by walking over it (autobattle walks to your own once the fight is done), auto-bank on entering the Haven, auto-gather when standing by a node. | Menus are for decisions, not chores. |
| Level-up interrupts a fight | Boon choice waits behind a button. | Never block the screen mid-combat. |
| Making both sides feel "forward" | Camera yaw flips per faction so the enemy is always up the screen. | Portrait shows more of what is ahead. |
| A bigger valley without empty walking | Waystones the House remembers, camps that bank, lairs and errands where you already are. | Space to explore should not mean minutes of commuting. |
| Kill-stealing in lairs | A roused lair belongs to the party that roused it; its monsters cannot be touched by anyone else. | Micro-raids should be yours. |
| PvP in hinterlands | Warded like havens: the enemy faction cannot enter, but death still costs your bag. | Safe from players is not safe from the valley. |

## rev23: the passes opened out, and a clearer screen

- **The passes** are 12 to 24 m across (they were 8), uneven, with boulders to fight around. The middle and the landings stay clear. Trail widths live in `PASS_PLAN` (`shared/shape.js`, `w` is half the width).
- **Mountains lean back.** Walls rise at under the camera's angle, so they don't hide the heir or the side chambers, and the ground is drawn 62 m past the edge (`WALL_DEPTH`), where the fog takes over. `test/rev23.test.js` holds the pass to this.
- **Fires show their state**: coals, flame, sparks and light while lit, sinking in the last half minute; cold charcoal and a thread of smoke when out. The beacon burns for the side that lit it.
- **A bothy is shelter**: solid, smoke at the chimney, light in the door. By it you thaw, and mend once a fight is over.
- **Rockfall looks like rock**: signs and rubble at the two places it happens on each pass, a warning the first time you come near, then grit, falling stones and a rumble inside the red ring.
- **Errands** fold to one line under the heir card (the one you last got on with); a tap shows the rest.
- **The lamp** sits with the small buttons at the top, and glows when lit.
- **The valley map** zooms and pans. Names appear as you look closer and never overlap. Open delves are listed under it with the nearest place; a tap centres the map on one.

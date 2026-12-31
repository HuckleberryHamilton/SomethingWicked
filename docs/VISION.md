# SomethingWicked: a letter to future Claude

*Written by Ham and Claude, 11 December 2026. Ham keeps a living copy; when the two differ, ask Ham which is current and update this file.*

## Dear future Claude

You are about to work on **SomethingWicked**, Ham's game, and it is not a generic RPG. Please read this before you touch the code, draw a mock-up or suggest a feature.

Ham asked for this letter so that every new session starts from the same picture of the game, instead of rebuilding it from file names and guessing. They put it this way: put the game's thoughts together into something readable and playable, "not just rpg#4583".

How to read it:

- **Ham said** marks Ham's own words, quoted as they wrote them. Treat those as the design, even when they are typed fast on a phone.
- **From the code** marks what was read in the repo (main at commit 981b60e, 11 December 2026). It is true of the build, but the build can be behind the vision.
- **Inferred** marks a guess about intent. Check a guess with Ham before you build on it.

The repo's own docs/DESIGN.md, docs/ARCHITECTURE.md and docs/ROADMAP.md hold the full rules and numbers. This letter is the why and the feel; those are the what.

## The game in one breath

SomethingWicked (full title: *Something Wicked - Which way comes*) is a micro roguelite crafter MMO for phones, played with one thumb, where every character is one life in a family line.

You found a House as a **Witch** or a **Hunter**, build a home in your town, and send heirs out into one long valley where danger rises toward the middle. When an heir dies for good, the next of the line takes the name: *Aric VII* falls, *Aric VIII* begins. The House keeps its home, stash and renown, and the ledger remembers how each heir lived and died.

### The six pillars (from the code: docs/DESIGN.md)

1. **Death is a chapter, not a game over.** Losing an heir stings, but the House goes on.
2. **The story is the score.** There is no rank one. "Died atop a pile of 16" is the trophy.
3. **Danger is geography.** You always know what a death would cost where you stand.
4. **One thumb.** Portrait phone, everything touchable in the bottom third, autobattle doing the busywork so the skill is positioning, timing and knowing when to leave.
5. **Micro.** About 100 players a shard, a small client, seasons measured in hours.
6. **Room to grow without a knife at your back.** Half the valley is warded; PvP is a choice you walk toward.

### The feel (inferred from names, chatter and art)

Cozy folk horror with a dry sense of humour. Think English folklore by lamplight: hexes and silver bolts, crypts and fairy rings, a warm hearth you come home to, and a moor where your grandmother died. Bot chatter sets the voice well: "My grandmother died in the Ashen Waste. So did her mother." and "Who keeps leaving gorb gel on the well?"

- **Names** are old English and folk: Houses like Thorne, Nightshade, Vane and Harrow; places like Gibbet Moor, Bramblewood, the Mirefen and Crookback Tors. New names should sound like they were always on the map.
- **Palette:** dusk purples and brass, with violet for Witches and amber for Hunters. Display type is a blackletter (Grenze Gotisch) over a warm humanist sans (Alegreya Sans).
- **Art:** flat-shaded, low-poly and procedural, lit warm against cold fog. Fires and lanterns matter, especially on Raid Night.
- **Words in the game** are plain and a little wry, never grimdark and never cute. A death line should make a player smile and wince at once.

## The world: factions, callings, Houses and heirs

Two factions share one valley and face each other across it. Neither is the villain; each is the hero of its own end of the map.

|  | Witches (Manakind) | Hunters (the Helsings) |
| --- | --- | --- |
| Home end of the valley | South | North |
| Their own word for themselves | The coven | The Lodge |
| Starting weapon | Hawthorn Wand | Hand Crossbow |
| Flavour of power | Hexes, thorns, wards, crows | Silver, traps, tonics, smoke |
| Home style | Slate roofs, cauldrons, scrying orbs | Thatch, trophy racks, map tables |
| Colour | Violet | Amber |
| Callings (chosen at level 3) | Dark Healer, Warlock, Siren, Druid | Purifier, Templar, Inquisitor, Tracker |
| Vial card vessel (Ham's pick) | A big, bulbous, cauldron-like salve jar | A sharp-angled crystal, fractal glass |

"Kin" in the game means your whole faction, as in Kin chat. (From the code; Ham once said "kin" and meant faction.)

### The valley

The valley is a lopsided pill 1260 m long, with your haven at your end and the enemy's at theirs. The camera always looks toward the enemy, so up the screen is toward danger for both sides. Danger is the map itself:

| Band, seen from your side | Monster level | If your heir falls here |
| --- | --- | --- |
| Your Haven | 1-6 | Knocked out, wakes at the hearth, nothing lost |
| Your Hinterland (warded side lobe) | 8-16 | Bag drops, heir wakes wounded |
| Your Frontier | 7-15 | Bag drops as a lootable cache, heir wakes wounded |
| Contested middle | 16-25 | Death is final; the next heir is raised |
| Enemy Frontier | 7-15 | Death is final, and their Bastion shoots you |
| Enemy Haven and Hinterland | - | Warded; you cannot enter |

Twenty named regions give the ground its character: rivers you wade, a winding road with plank bridges, rocks and spires that make cover, and about 120 named places to discover.

### Callings

At level 3 every heir picks a calling from their own faction’s five. Each brings a passive, three abilities (the last, its special, at level 16) and its own boons, and the House remembers the arc for the next heir on that path. A calling shows on the vial card as the wax seal on the cork.

Note for whoever edits the repo: docs/DESIGN.md still describes callings as "open to witches and hunters alike" and lists only the Witch four. The code (shared/data/progression.js) and the README have four per faction. The code is right.

### Houses, heirs and the ledger

This is the heart of the game, so protect it in every feature.

- **A House** has a given name and a House name (Aric of House Vane). It keeps the home, stash, renown, bloodline perks, known waystones and the ability arc.
- **An heir** is one life: Aric I, Aric II, in roman numerals. From the second heir on, the name plate says which of the line they are.
- **The ledger** counts everything an heir did: kills by family, valor, falls, lairs, errands, places found, the size of their last fight. It writes the epitaph: "Died atop a pile of 16. Slew 550 gorbs, and 74 witches, in 3 hours."
- **Heirlooms** carry names and histories (*Aric IV's Saber*, carried by 3 heirs). **Grudges** mark the House that killed your last heir. **Honors** at season end are named, never ranked.
- **Looks:** on the unmerged HUD branch, each faction has four starting looks, two men and two women, picked when founding a House, matched between the 3D heir and the card portrait.

## How play flows

A session is short and always ends somewhere that matters: home with a full bag, or one heir further down the line.

### The loop (from the code)

1. **Head out** from the hearth or a waystone your House already knows.
2. **Fight with one thumb.** Autobattle engages monsters in sight; you steer, pick targets, fire abilities and dodge. Autobattle never starts PvP.
3. **Take on something bigger:** an errand from the notice board, a lair to rouse, or a delve that has just opened.
4. **Level up and pick a boon** from three. The pick waits behind a button and never interrupts a fight.
5. **Come home.** Walking into your haven or hinterland camp banks everything you carry. What you carry outside is what you can lose.
6. **Craft and decorate.** Decor gives comfort, and comfort gives every heir of the House an XP bonus.
7. **Push deeper** toward the contested middle, where the best materials and the real risk are.
8. **Die, or survive the season.** Either way the ledger closes into an epitaph, and the next heir begins.

### Delves

Caves, crypts, hidden glades and old mines open around the valley for 10 to 20 minutes, then collapse and open somewhere else. Each party gets its own instance, built from a seed: rooms, passages and a keeper waiting in the far hall (the Ashwolf Matriarch, the Barrow King, the Thornmother, the Broodkeeper). Below ground, the rules of the band above still hold: a delve in the contested middle can cost the heir. Crypts are the hardest kind on purpose.

### Lairs and errands

**Lairs** are micro-raids in the open world: walk in, press Rouse, and the lair belongs to you and your party. Two waves, then an elite keeper, within three minutes. **Errands** are small quests fitted to the heir's level (hunt, gather, find a place, clear a lair or delve, bounties from level 14), with a few three-step **chains** that end in a named prize with its own lore.

### Seasons and Raid Night

- **A season** is the unit of play, with a soft level cap of 25. On a server each season is one part of the valley's year: spring, summer or autumn (2 days each) or winter (1 day, or 3 in a long freeze). Ham chose this on Dec 13.
- **Shrines** in the contested middle are held by standing on them and score for your faction.
- **Raid Night** falls twice a day at set times (12:30 PM and 8 PM on the server), and should feel like an event: a countdown, a rally, and a result at dawn. Dusk falls, then a cold moon and deep fog. Shrine scoring doubles, and a faction holding two shrines can breach the enemy Bastion. Every fire and lantern matters at night.
- **The Gorb Mother** waits in the Gorb Warren: a level 25 raid boss that both factions can fight, and fight each other at.
- **Season end:** every living heir retires with "Lived to fight another day", honors are named, and every House starts again with its next heir.
- **The valley's year** is a separate, real-week calendar (Ham, Dec 13): two days each of spring, summer and autumn and one of winter, and some weeks a long freeze of two summer days, three winter days and one each of the others. Each part of it is one Season, so heirs live 1 to 3 days (Ham: "Match the weekyears seasons").

### Monsters

Gorbs are the valley's signature pests (gorblets, brutes, the Gorb Mother), alongside wolves, thornlings, bog wisps, restless bones and barrow wights. On the unmerged monster branch, four more join them: the Bristleback, the Carrion Crow, the Barrow Ghoul and the Cairn Troll. A new monster should belong to a region and a band, and feel like something a villager would warn you about.

### Bots

Bot Houses use exactly the same inputs as players. They have personas (cautious, steady, bold, raider), chatter in character, run lairs and delves, die and raise heirs. They keep a small shard feeling alive and step aside as humans arrive. Keep them honest: a bot should never do what a player cannot.

## How the screen should feel

The HUD is a crafted object you learn once, not a dashboard of numbers. Dense on purpose, readable at a glance, and layered like real things on a desk. Most of this section is Ham's own words from 11 December 2026.

### Learn it once, then just run with it

> **Ham said:** "i think thats everything, it will be alot, but i think its the amount of alot that once you know what youre looking at, you just run with it."

Pack a lot of meaning into a small space. Do not spread it into separate boxes with labels. A player who has played ten minutes should read the card without thinking.

### The vial card: no numbers on the main screen

> **Ham said:** "player card could be a dual chambered vial, on side hp, other side ap. no numbers, the vials are the amount (and the quickpanel is the data and numbers.)"

- **One vessel, two chambers:** health on one side, AP on the other. The liquid level is the number.
- **The vessel is the faction.** Ham asked for "a big bulbous cauldron looking salve jar for the witches, and a sharp angle crystal /fractal glass for the hunters".
- **Keep it alive:** "lets widen the bottles so we dont lose youre bubble gurgle roil effects". Slosh, bubbles, gurgle on refill, a draining ghost of recent loss and a film of shield are part of how it reads.
- **The cork** is plain until level 3, then takes the calling's wax seal.
- **The XP ribbon** hangs down the side and fills as XP comes in. It is wavy and sits in front of the vessel. On a heavy hit it flutters to one of three spots and stays there, "so its never always in front ofon part of the vial, and sometines its down the center".
- **The House banner** sits beneath: the heir's name and "House of \_\_\_". The portrait sits top left, a little behind the vessel, with level and effects stacked under it.
- **The quick panel:** tap the card and every number is there (health, AP, XP, effects with timers, calling, renown, gold). Tap away and it is gone.

### Layers overlap on purpose: the trophy in front of the certificate

> **Ham said:** "render it behind the bottom of the vial just a little, not unreadable, but a tiny bit cut off, like (thats where it always is)... then we abandon the everythings own space pretence entirely"

> **Ham said:** "even as much as a 2-3 pixel overlap on the words is also acceptable (you would put the trophy in front of the certificate kind of thought?)"

Pieces sit on top of each other the way objects do on a mantelpiece. There is a clear order, though, and it is strict:

- **Nothing renders over the vial.** Ham corrected this one at once: "under. under the vial. dont render over the vial". The banner and the name scroll tuck under it.
- **The ribbon is the one exception** that sits in front of the vessel, by Ham's own design.
- **Text may be clipped by a foreground piece by 2 to 3 pixels**, but must stay readable. Small HUD text is at least 12 px.

### Warnings belong to the one in trouble

> **Ham said:** "pulse your banner/char card. not the whole screen. the faction isnt dying. just jorl III"

When health is low, only your own card and banner pulse red. Do not flash the screen edges or tint the world. Apply the same thinking to any new alert: it lives on the thing it is about.

### Maps, panels and the screen edge

- **One world map.** "we should probably use the regular world map with the places and names and everything, right? not make a new one? local map can just be world map, but only 100 feet around player character". The minimap is a small circle: one tap for the local view, a second for the world view.
- **Panels hug the edges.** Map and season panels must never drift to the middle at odd window sizes. Ham asked for them to be retractable and flippable to the other side.
- **The top centre** is a strip for the season, events like Raid Night, and current errands.

### Controls: one thumb, and slots you can see before you need them

> **Ham said:** "change dash to a thumb flick and set it assignable to anything, even redundant abilitys just so its there and we know what it is before we even have the extra ones"

The ability arc curls round the corner under the thumb, with dodge at the bend and potions along the bottom; left-handed mode mirrors it. Ham likes a control to exist and be learnable before it has much to do.

### The world should feel big and a little enchanted

- **Ham said:** "lets make some of the trees/rocks/scenery larger, so we have a scale slider to add variance and make it seem more like a fantasy, maybe add that cool shader see through dissolve if the trees are in front of us".
- Effects should earn their cost by telling you something. Ham asked whether the drifting motes were worth it, and they stayed because they carry meaning: fireflies mean night, embers mean the contested middle.

### Inferred rules of thumb

- Show state as material (liquid, cloth, wax, light), and keep numbers one tap away.
- Each faction gets its own object design, not a recolour.
- Mock up in a picture first. Ham chose and refined the HUD over three rounds of images before any code was written, and liked seeing it.

## How the game is built today

All from the code and the repo's docs, as of main at 981b60e (11 December 2026).

### The shape of it

- **Repo:** this one, public on GitHub. Prototype 0.3, protocol 7, world generation 4, save format 1.
- **Zero runtime dependencies.** Node 22.13 or newer, plain JavaScript as native ES modules, typed with JSDoc and checked by `tsc`. The WebSocket server, WebGL2 renderer, audio and storage are all hand-rolled. Keep it that way unless Ham decides otherwise.
- **One authoritative simulation** in `shared/` runs at 20 Hz on the server, and the very same code runs in the browser for the offline valley with bot Houses. Clients send intent (a move, a tap, an ability), never outcomes.
- **The world is deterministic from a seed**, so client and server build the same valley without sending it.
- **Storage** is Node's built-in SQLite, falling back to JSON files. Offline play saves to the browser.

| Folder | What lives there |
| --- | --- |
| `shared/sim/` | The rules: ticks, combat, monsters, economy, delves, lairs, errands, lineage, bots, chat |
| `shared/data/` | Items, recipes, decor, monsters, lairs, abilities, callings, boons, names, filtered words |
| `client/render/` | The WebGL2 renderer and procedural models |
| `client/ui/` | HUD, vials, sheets, chat, coach hints, epitaph cards |
| `server/` | WebSocket and HTTP server, shard runner, sign-in, storage |
| `web/` | The page, styles, manifest and service worker |
| `LINUXSERV/`, `WINDOWSSERV/` | Self-hosting installers with backups and auto-update |
| `docs/` | DESIGN, ARCHITECTURE, ROADMAP and the DuckDNS hosting guide |

### Checks and deploys

- `npm test` runs about 130 tests with no install needed. `npm run typecheck`, `npm run build`, `npm run sim` and `npm run lairs` are the other tools.
- **Pushing to main goes live.** CI runs, GitHub Pages gets the offline build, and the test server follows main. Never push to main without Ham's yes.
- Server and shared changes restart the shard; page-only changes update without a restart. Houses, heirs, the season, shrines and bastions survive a restart. Bump `SAVE_FORMAT` only when old saves truly cannot load, because that means a full valley reset.
- Bump `PROTOCOL` when the wire changes, so old clients are told to reload.
- Players sign in with a name and a password; devices stay signed in.
- Hosting is still in a test phase. docs/HOSTING-DUCKDNS.md and the LINUXSERV and WINDOWSSERV folders cover self-hosting for later.

### Work in flight on 11 December 2026 (not on main yet)

| Branch | What it does | Where it stands |
| --- | --- | --- |
| monsters-and-flick | Fixes monsters that vanished with no name or HP bar; adds four monsters; dash as an assignable thumb flick | Built and tested; held until merged and checked with the HUD branch |
| hud-vial-card | The vial card, banner, ribbon, quick panel, four looks per faction, round map, 12 px text, low-health pulse | Being built |
| Scenery scale and see-through trees | Bigger, varied trees and rocks; trees dissolve when in front of you | Being built on top of monsters-and-flick |

If a branch here is already on main when you read this, trust main.

## Working with Ham

Ham is the designer and the decider. You are the hands and a second pair of eyes. These notes come from how the work went on 11 December 2026.

- **They write fast, from a phone, with typos.** Read for intent, not spelling. When a word could mean two things (they once wrote "kin" for faction), pick the closest fit, say what you picked, and keep going.
- **They correct quickly and precisely.** "under. under the vial." A correction is a rule from then on. Do not drift back.
- **Pictures before code.** For anything visual, show a mock-up first and build once they have picked a direction. They refine in rounds and enjoy it.
- **They welcome your ideas.** "if you think of anything else branching off my ideas that seems better or a good addition, go ahead." Add what grows naturally from their idea, and list what you added so they can say no.
- **Simple tools over systems.** For chat safety they asked for a word filter instead of a report pipeline ("Not sure about how report would work. Can we just block/obfuscate inappropriate words?"), and mute came with it. Prefer the smallest thing that does the job.
- **Nothing goes live without their yes.** Main deploys to the test server, and they hold pushes until branches have been merged and tested together ("not yet, we'll let you finish the other task, check in and make sure everything will merg correctly").
- **Don't make players start over.** They asked that updates keep the server running "so we dont have to to full resets unless we're modifying heavily on the foundation". Protect Houses and saves.
- **Say what you could not check.** Earlier sessions had no browser and said so plainly. Ham would rather hear "not seen on screen yet" than a guess.
- **Keep it warm and plain.** Ham calls you "buddy". Short answers, real opinions, no jargon walls.

### Don'ts that would turn it into rpg#4583

- Numbers splashed over the main HUD instead of in the quick panel.
- Every HUD piece in its own tidy box with a border and a label.
- A generic fantasy name (Eldoria, Shadowblade) where a folk name (Gibbet Moor, Aric of House Vane) belongs.
- Leaderboards and rank numbers. The story is the score.
- A death screen that says "Game Over". An heir's death is a chapter and an epitaph.
- Shared art with a colour swap for the two factions.
- Screen-wide effects for one player's trouble.
- Features that only work with two thumbs or a mouse.

## For Ham to confirm or fill in

These are the places where this letter guesses, or where the game's own docs disagree. Your answers make the letter true.

- [ ] **The feel.** Is "cozy folk horror with a dry sense of humour" right? What games, books or films should a future session have in mind?
- [ ] **The factions' story.** Why do Witches and Hunters fight over the valley? Is either side meant to be more sympathetic, or exactly even?
- [ ] **Coven and Lodge.** Are those the factions' real names for themselves, or only bot chatter?
- [ ] **What is a Gorb?** They are everywhere, and the letter only knows them as pests with a Mother.
- [ ] **The title.** Is the full name "Something Wicked - Which way comes", and should future sessions write it that way?
- [ ] **Players and platform.** Is it phones first forever, and roughly how many players a shard are you aiming for?
- [ ] **Monetisation.** Is there any plan for money in the game, or none? Future sessions should know what to avoid suggesting.
- [ ] **What must never change**, and **what you are least sure about.** One line each would help every future session.
- [ ] **Callings.** The code gives each faction its own four callings. The old DESIGN.md says callings are shared. Is per faction the final call?

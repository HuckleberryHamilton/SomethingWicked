# Roadmap

Prototype 0.1 established every system end to end. 0.2 made the valley four times bigger and filled it. 0.3 gave it places, delves, callings and a new face. This is what was done and what is light, roughly in priority order.

## Done in the expand pass: bots below, delve balance, errands, chains, grudges

- **Bots in delves.** Bots pick an open delve near their level on their own side (`pickDelve`), walk to its mouth and go in; party members follow their leader down the same mouth into the same instance. Below ground they push room by room toward the nearest foe, the keeper last, wait for straggling party members, and leave by the hall portal once the keeper falls, or by the way in if nearly dead with no draughts, the delve is about to collapse, or nine minutes pass. A 10-minute, 24-bot season has up to 5 bots below at once and clears ~19 delves.
- **Delve balance tool:** `npm run delves [runs] [party] [kind]` runs geared heirs through each kind at levels 4-20 using the bot brain and reports clear rate, time, health left and knock-outs. CI runs a 2-run party smoke.
- **Delve tuning pass** (12 solo runs / 8 pair runs per cell): below delve level 10 the keeper comes at the delve's level with one guard (was +1 with two); below 8, one foe per spawn spot; below 12, no Barrow Wights in rooms; crypt keepers stay a level down until 13. Solo clears at heir level 4: caves 50→67%, crypts 8→42-58%, glades 33→75%, mines 50→58%. Pairs clear 88-100% at every level. Crypts stay the hardest kind on purpose.
- **Errand kinds:** *Clear a crypt / cave / glade / mine* (any delve of that kind near your level; the marker follows to another open one when the delve collapses) and *Bring reeds from the Mirefen* (gather a resource in one named region; each biome has its own word for its wares; pays 15% more per band toward the front).
- **Errand chains:** four three-step chains (The Drowned Lantern, The Broken Oath, Stones for the Hearth, The Long Hunt), offered now and then on the board. Each step goes straight into hand when the last is done; the end gives a named, quality-2 piece ("Thorne's Huntsbane") with lore, stashed rather than salvaged if the bag is full. A finished chain is not offered again to that heir.
- **Item histories:** every weapon counts its kills; named items (heirlooms, chain prizes) remember great deeds (elites, keepers, the Gorb Mother, slain heirs), and each carrier in an heirloom's line keeps their own kill tally. Shown in the item panel.
- **Grudges:** the heir of the House that slew your last one shows on the map (red ring and name) within 70 m, you get a warning when they come near (once per 90 s), the House tab names the grudge, and felling their heir settles it for +5 renown and a feed line.
- **CI fix:** `npm run typecheck` failed on the doorstep spawns (`doorstep` missing from the spawn type, faction list widened to `string`).

## Done in 0.3: regions, delves, callings

- **Half again as big:** 1260 m long, about 1.5x as wide, 2.3x the area. 8 waystones a side, 28 lairs, ~120 named places, two new coves.
- **Regions** (`shared/regions.js`): twenty named places with biomes that shape the ground, props, terrain, nodes and monsters; area banners; tinted air.
- **Rivers and bridges, rocks and spires, a winding road.** Wading slows; blockers slide you round them.
- **Delves:** caves, crypts, hidden glades and old mines that open for 10-20 minutes and collapse; seeded layouts, per-party instances, keepers, chests, portals, pathfinding below.
- **AP and callings:** abilities cost AP; Dark Healer, Warlock, Siren and Druid, each with a passive, two abilities and boons; creatures on a player's side.
- **New monsters:** Thornling, Bog Wisp, Restless Bones, the Thornmother; spirit wolves, the Wild Bear, illusions.
- **Chat** with Say / Kin / Party, cleaned and rate-limited in the sim; bot chatter.
- **HUD:** liquid HP / AP vials, level ring, effect chips, target frame, a left rail for coach hints, banners and celebrations; side-docked menus and drawer modals on wide screens. Branding: Something Wicked.
- **Visuals:** smooth shading within a crease angle, per-vertex terrain colour, wind sway, water, rim light and a tone curve, torch-lit delves.
- **Hardening:** tick errors no longer stop the shard and `/healthz` fails when ticks stall; absent Houses unload and free their plots; per-IP founding limit; `TRUST_PROXY`; errand rerolls and stale explore payouts closed.
- **Speed:** chunk builds 2.4x faster (prefab stamping, typed buffers), sim ticks a third faster (awake lists, idle throttling, entity sets, grid snapshots).

## Done after 0.3: yard builder and first minutes

- Yard decor: fences join their neighbours (straight runs, corners, T joins) in the world and in the builder, instead of a rotation hashed from the square. Placed pieces can be turned a quarter at a time and moved; new pieces take the turn chosen before placing. The builder draws pieces from above with a facing marker and fences as joined lines, with a ghost of how a fence will join before it lands. Commands `turn` and `move`; `place` takes `rot`.
- First minutes: a new House's first heir starts with a "First blood" errand toward the nearest gorblets; a founding chest (6 timber, 3 herbs) so the workbench can make something at once; the boon hint waits until after the first fight.
- HUD: a red wedge points at whoever just hit you; coach hints retire after 14 s and step aside while an area banner shows; the boon card sizes to its content; the name plate stays slim on wide screens and drops its sub-lines on short landscape phones.
- Doorstep spawns: five or six lone level-1 gorblets just past each town on the frontier side (own RNG stream, WORLD_GEN 4, so positions of saved heirs reset to the hearth once).
- Walk cycle: arms and legs are separate meshes; legs stride (witch shoes peek under the robe), arms swing against them, the weapon arm holds its aim or follows the slash, the body rolls over each step and breathes when still. Monsters waddle as they move.
- Soundscape: a synthesized wind bed, a drone whose chord darkens from haven to frontier to contested (its own colours in the hinterland and below ground), soft plucked phrases with an echo (Options › Music), crickets at night, drips in delves; louder under Raid Night.
- The name plate shows which of the line an heir is ("4th of the line") from the second heir on.
- Checked: autobattle already pauses after 90 s with no input (p.idle); the AFK levelling seen in review was discovery XP.

## Next, from 0.3

- **Delve rewards.** Clear rates are tuned; watch whether the chest (gold, resources, gear, half a level of XP) is worth more than lairs for parties, which clear delves easily.
- **Calling balance.** Watch AP costs against regen in real fights; Siren charm and Druid pets in PvP need live testing.
- **Chat safety.** Per-player mute and a report button before any public test; consider a word filter on Kin.
- **Lockfile.** Still none: run `npm install` once and commit `package-lock.json` so CI can use `npm ci`.

## Done in 0.2: the big valley

- **The valley is an asymmetric pill** (`shared/shape.js`): 840 m long, a 135 m contested waist, 180 m havens, rounded caps, a meandering spine and six side lobes. About 150,000 m² walkable (4× 0.1). Bands: haven 150 m (levels 1-6), frontier 195 m (7-15), contested 150 m (16-25).
- **Hinterlands**: a big warded lobe off each frontier (*Hagmoss Hollows*, *Gallow Reach*). PvE only; enemies slide along the ward line. Camp in the middle (banks, heals, crafts, sanctuary from monsters).
- **Lairs**: 18 solo/party micro-raids, 4 kinds with elite keepers (summons, slams, enrage), claimed by whoever rouses them. `npm run lairs` measures them: solo heirs of the lair's level clear 67-100% (failures are deaths), parties clear comfortably.
- **Errands**: hunt, gather, find, clear-a-lair and bounty miniquests fitted to the heir's level; three carried at a time.
- **Waystones**: six per side, remembered by the House; bots use them for long trips.
- **Discovery**: ~65 named places, `?` on the map until found; Atlas tab.
- **Balance pass on the new map** (45 sim-minutes, 30 bots, four seeds): 16-30 player kills per season, players are the main cause of final deaths (wights 1-4), bastion breaches 0-2 and Gorb Mother kills 0-2 per season, no faction wins every seed. XP curve lengthened to `44 · L^1.5` so the cap comes late in a 45-minute season (median level 13-20 at the end).
- **Heirloom names and histories**, **shareable epitaph cards**, **day/night with Raid Night**, **sun shadow map + four point lights**, **coach hints** for every new system.
- Engineering: monsters sleep away from players; 2D chunk streaming with eviction; protocol 2 with a reload prompt for old clients; 0.1 saves migrate (heir wakes at the hearth); 39 tests; CI runs a lair smoke.

## Done in tuning pass 1

- Balance re-measured over six seeds: factions even (Witch-edge was noise). Barrow Wight dmg 13→10, range 6.5→5.5, slower casts; Gorb Mother dmg 26→20, slam windup 1.6→2 s, enrage less frantic; bastion HP 9000→6500. Wights now cause ~20% of heir deaths (was ~37%) and the Mother is killed in most seasons.
- XP is a shard setting (`season.xpRate`; unset = 45 min / season length, clamped 0.1-1).
- Valley widened 50→80 m with rolling hills, ~3x props, 15 named landmarks (groves, chapels, bone fields, glimmer hollows, stone circles), ~1.6x nodes and spawns.
- First-run coach hints (`client/ui/tutorial.js`), per device, tap to skip.

## Balance (use `npm run sim -- 45 30` and `npm run lairs`)

- Lairs are measured with an attentive bot (abilities on cooldown, draughts, dodging slams). Real players will clear less often; watch live clear rates and adjust `LAIR_KINDS` waves and keeper stats.
- Parties of 2+ clear lairs easily. If that turns lairs into farms, scale chest rewards down per extra member or add a party-only fourth wave.
- Errand XP (18-50% of a level) and discovery XP (5% each, ~65 places) are generous on purpose; trim if heirs cap too early.
- The contested waist is wider than 0.1's whole valley. If PvP feels sparse with few humans, add a fourth shrine or pull shrines closer to the road.
- Bastion HP (6500) versus raid length; Gorb Mother HP versus party sizes; shrine capture speed (9%/s per net player).
- Gear power versus level scaling; crafting costs; comfort and warmth curve; renown costs of perks.

## Gameplay depth

- Lairs are open-world but claimed. Instanced party dungeons with their own loot table are the next content layer; lair code (claims, waves, keepers, chests) is the base for them.
- More lair kinds per band, rare "golden" lairs with a weekly keeper, and lair leaderboards by clear time (the feed already reports times).
- Faction-wide errands on Raid Night; more chains, and chains per band.
- Monsters: more families per band, elites, wandering patrols, night-only spawns on Raid Night.
- Abilities: a fourth slot unlocked by boons or gear; ability ranks. (Eighteen a side, a special at 16 for every calling, and House loadouts are in.)
- Grudges on the minimap too (today only the full map and a warning toast).
- Party: shared loot rules, party ledger lines in epitaphs ("fell beside Bram III").
- Season events beyond Raid Night: moving shrines, weather, a mid-season boss.

## Presentation

- Heirs and the creatures met most were remodelled in rev18; the pass, fen, cave and mine creatures and the Gorb Mother are still the first models.
- Animation is bob, lean, squash, a swinging cape and weapon swing. A skeletal or vertex-animated pass would add a lot of life.
- Water (rivers along the hinterland lobes), more biome detail per band, moving sun across the day.
- Audio is synthesized blips; it needs a real soundscape and music per band.
- Epitaph cards could carry a small render of the heir and the place they fell.

## Networking and server

- **Accounts.** Done for the test phase: a password per player name (scrypt), device keys, a keeper's reset (`tools/password.js`). Later: passkeys once the server has a fixed HTTPS address, and an email or recovery-code reset if the player base outgrows asking the keeper.
- Binary snapshots with deltas (the protocol shapes are already array-based) to cut bandwidth by about 4x.
- Input sequence numbers and server reconciliation to replace the soft prediction.
- A lobby / shard directory and a way to move a House between shards.
- Rate limiting per IP at the edge; origin allowlist is already supported (`ALLOWED_ORIGINS`).
- Metrics: export tick time, players, bytes/s per client to Prometheus or similar; the `/healthz` numbers are a start.
- Anti-cheat is server authority plus validation today. Add movement sanity logs and command auditing.

## Engineering

- Run `npm install` once and commit the lockfile so CI can use `npm ci` (the 0.2 pass ran without network access, so there is still no lockfile).
- Move the client to TypeScript proper if the team prefers; the JSDoc types already pass `tsc`.
- Visual regression screenshots in CI with Playwright (the scripts used during development drove a phone-sized headless Chrome).
- Split `sheets.js` into one module per tab as it grows.

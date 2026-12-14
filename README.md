# Something Wicked - Which way comes

A micro roguelite crafter MMO for phones. Two factions, one valley, and every character is one life in a longer lineage.

You found a House as a **Witch** (Manakind) or a **Hunter** (the Helsings), build up a hovel in your town, and send heirs out into a five-band valley shaped like a lopsided pill. Danger rises toward the narrow middle from both sides. Off each side's frontier lies a warded **Hinterland** only that side can enter, full of lairs, errands and named places to find. When an heir dies for good, the next of the line takes up the name: *Aric VII* falls, *Aric VIII* begins. The ledger remembers how each of them lived and died.

> Prototype 0.3: a valley half again as big (1260 m long, up to about 600 m across), split into named regions (Bramblewood, the Mirefen, Crookback Tors, the Ashen Waste, Gibbet Moor, Ironcrag Heights and more), with rivers you wade, bridges, rock outcrops and spires that shape the fights, and a winding road. **Delves** (caves, crypts, hidden glades, old mines) open for 10-20 minutes and then collapse somewhere else; each party gets its own procedurally built instance. Heirs choose a **calling** at level 3 (witches: Dark Healer, Warlock, Siren, Druid; hunters: Purifier, Templar, Inquisitor, Tracker), abilities spend **AP**, the HUD has liquid health and AP vials, and there is chat. See docs/ROADMAP.md for what is next.

## Play it

```bash
npm run dev            # http://localhost:8080 : shard server + client, bots fill the valley
```

- **Player name:** the first screen asks for one. On a shard server it also asks for a password: the name and password bring back your House on any device, and each device stays signed in until you sign out (Menu, Login). A House from before passwords is kept: the first sign-in under its name sets the password. There is no email reset; whoever runs the server can give a forgotten name a temporary password with `node tools/password.js reset <name>` (set `DATA_DIR` as the server has it). Offline, each name has its own save in that browser; use Settings > *Download my save* and *Load a save file* to move it.
- **Offline / single device:** open the client with no server (any static host, or `?offline`). The full authoritative simulation runs in the page with bot Houses, and your House saves to the device.
- **Multiplayer:** run the server. The client finds it at `/api/info` and connects over WebSocket; nothing else changes.
- **Phones:** open the address on your phone on the same network. On iPhone use *Share, Add to Home Screen* for true full screen (Safari has no Fullscreen API); on Android the full-screen button works directly.

Requires Node 22.13+ (for built-in `node:sqlite` without a flag, and `WebSocket`). There are no runtime dependencies.

### Controls (one thumb)

| | |
|---|---|
| Move | Drag anywhere on the world: a stick appears under your thumb. Or tap the ground. |
| Fight | Autobattle engages monsters within sight. Tap a monster or enemy to focus it. |
| Abilities | One arc round the corner: three abilities down the edge, the big quick button (Dodge, a dash with brief invulnerability) at the bend, and potions along the bottom. Each shows its cooldown as a draining sweep with the seconds left. Hold one to swap it (Bag, Skills). |
| Thumb flick | Swipe the world and let go: you dash the way you flicked. Menu, Options, Thumb flick sets it to any ability you have instead, even one already on your bar, or turns it off. |
| Gear | Tap a piece in the Bag: a panel pins to the bottom with its stats against what you wear. Scroll and tap another to compare that one. ▲ marks upgrades. |
| Menus | Bottom tabs open half-height sheets: Bag, Craft, House, Errands, Party, Ledger. |
| Lairs, waystones | Walk into a lair or up to a waystone: a button appears in the hollow of the thumb arc (Rouse / Travel). |
| Left-handed | Menu, Thumb: Left mirrors the whole control arc. |
| Desktop | WASD, click, 1/2/3, Space dodge, F auto, Q draught, R recall, G rouse/travel, B/C/H/E/P/L tabs, M map |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Shard server with file watching, serving the source tree |
| `npm test` | Rules, simulation and live-server tests (`node:test`) |
| `npm run typecheck` | `tsc` over JSDoc-typed JavaScript (needs `npm install` for dev types) |
| `npm run build` | Static client to `dist/` with cache-busting and size report |
| `npm start` | Server serving `dist/` (production) |
| `npm run sim -- 30 24` | Headless balance run: 30 sim-minutes, 24 bots, prints a season report |
| `npm run lairs -- 12 1` | Headless lair balance: clear rate, time and health left per lair kind and level (runs, party size) |

## Layout

```
shared/        authoritative simulation + data, runs in Node and the browser
  sim/         sim.js (tick, entities, death), combat, monsters, economy, objectives, bots, lineage,
               lairs (micro-raids), quests (errands)
  data/        items, recipes, decor, monsters, lairs, abilities, boons, perks, names
  shape.js     the valley outline: spine, widths, lobes, hinterlands (pure functions of z)
  world.js     deterministic valley from a seed (client and server build the same one)
  protocol.js  snapshot / message shapes shared by both transports
client/        browser client (native ES modules, no build step needed)
  render/      small WebGL2 renderer: flat-shaded low-poly, procedural models, streamed 2D chunks,
               a sun shadow map and four point lights
  ui/          HUD, sheets, modals, coach, epitaph cards
  net/         local.js (in-page sim) and socket.js (shard server)
server/        zero-dependency WebSocket + HTTP server, shard runner, SQLite/JSON store
web/           index.html, styles, manifest, service worker, icons
docs/          VISION.md (start here), DESIGN.md, ARCHITECTURE.md, ROADMAP.md
```

## Deploy

```bash
docker build -t something-wicked .
docker run -p 8080:8080 -v wicked-data:/data something-wicked
```

Environment: `PORT`, `HOST`, `DATA_DIR`, `BOTS` (backfill target), `MAX_PLAYERS` (100), `SEASON_CLOCK` (`calendar`: each Season is one part of the week-long year; `fixed`: use `SEASON_MINUTES`), `SEASON_MINUTES` (720), `FIRST_RAID_MINUTES`, `RAID_EVERY_MINUTES` (45), `RAID_MINUTES` (10), `SEED`, `ALLOWED_ORIGINS`. Put it behind a TLS proxy (Caddy, nginx, a platform load balancer) so the page is served over HTTPS and the socket over WSS. One process is one shard; run more processes for more valleys.

Health check: `GET /healthz` (tick timing, entity count, store kind).

Self-hosting on a spare computer: [WINDOWSSERV/](WINDOWSSERV/README.md) for Windows (start with `Test-Local.cmd` to try the game on your PC) or [LINUXSERV/](LINUXSERV/README.md) for Debian/Ubuntu. Each has an installer, HTTPS, nightly backups and a git-driven auto-deploy with rollback. For a free fixed address at a friend's place, and what an update keeps across a restart, see [docs/HOSTING-DUCKDNS.md](docs/HOSTING-DUCKDNS.md).

## Publishing

Pushing to `main` runs CI and `.github/workflows/pages.yml`, which deploys the offline build to GitHub Pages (enable it once under Settings > Pages > Source: GitHub Actions). The page lives at `https://<your-user>.github.io/<repo>/`; the exact link is on the repo's Settings > Pages screen and on each "pages" run in the Actions tab. Use `npm run dev` for the real multiplayer server. When a PC hosts the live valley through a quick tunnel (`WINDOWSSERV/setup.ps1 -QuickTunnel`), that PC writes its current address to the `play-link` branch, and the Pages site opens on a choice: *Enter the valley* (the live server, while the PC is awake) or *Play offline*; while the PC is off it says the valley is asleep.

Saves from 0.1 and 0.2 carry over: the House, stash, perks and current heir are kept, and the heir wakes at the hearth of the new, bigger valley. Clients from an older protocol (now 6) are told to reload.

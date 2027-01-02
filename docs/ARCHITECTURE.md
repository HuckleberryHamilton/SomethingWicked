# Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[HUD and sheets] --> Main[client/main.js]
    Input[Thumb stick, taps, keys] --> Main
    Main --> Scene[WebGL2 scene]
    Main --> T{Transport}
    T -->|offline| Local[LocalTransport: Sim in the page + bots]
    T -->|online| Sock[SocketTransport: WebSocket]
  end
  subgraph Server["Node shard (one process = one valley)"]
    WS[server/ws.js RFC 6455] --> Shard[server/shard.js]
    Shard --> Sim[shared/sim: authoritative Sim, 20 Hz]
    Shard --> Store[(node:sqlite or JSON files)]
  end
  Sock <-->|intents / packed changes| WS
  Local --- Sim2[same shared/sim code]
```

## Principles

- **One authoritative simulation, shared.** `shared/` has no DOM or Node APIs. The server runs it for real multiplayer; the browser runs the same code for the offline valley. Both speak the protocol in `shared/protocol.js`, so the client code path is identical.
- **Clients send intent, never outcomes.** Inputs are a movement vector, a tap target, an ability index, a dodge flag and menu commands. Damage, loot, deaths, crafting and every number are decided by the sim. All inputs are clamped and validated; unknown commands are rejected.
- **Deterministic world, dynamic state on the wire.** `buildWorld(seed)` generates terrain, props, nodes, spawns, towns, landmarks, lairs, camps, waystones and objectives identically on both ends. The outline itself (`shared/shape.js`) is a pure function of z, so the sim's walls, the renderer's chunk bounds and the maps all agree without sharing data. Since rev10 the walkable outline (`outside`) adds the contested flanks and the two pass trails, while generation still samples the old outline (`outsideCore`) so nothing placed before rev10 moves; new ground is dressed afterwards on its own random stream (`addRev10` in world.js), and `world.*Core` counts mark where the old lists end. The four cave networks (`shared/caves.js`) are tile grids laid out under the walls, meant to live at x = surface x + `net.dx` (-4000 and beyond) with the surface z, so the zone rules come from z as they do above ground. Only entities, depleted node ids, objective state, nearby lair states and events are replicated.
- **Zero runtime dependencies.** WebSocket server, renderer, audio and storage are hand-rolled and small. The whole client is about 230 KB gzipped and loads as native ES modules with no build step.

## Simulation

- Fixed tick at 20 Hz (`DT = 0.05`). A drift-corrected loop on the server; an accumulator in the browser.
- Entities live in one map; a uniform grid (8 m cells) is rebuilt every tick for radius queries. In headless runs with 24 bots and ~100 monsters a tick averaged 0.12 ms on one core; 100 humans has not been load-tested yet.
- Order per tick: bot brains (every 5th tick) → players (timers, autobattle, movement, wall and ward clamping, attacks, zone transitions, camps, discovery, gathering, regen) → monster wake map (every second) → monsters → lairs → separation → projectiles → traps → caches → nodes → respawns → objectives (shrines, bastions, raid, season).
- **Sleeping monsters.** Once a second the sim marks 32 m cells within two cells of any live player; monsters outside them sleep (no AI; they reset home on falling asleep) and only the awake list thinks. Idle awake monsters (no target, nothing pending) think at 5 Hz with scaled steps. The boss, claimed lair and delve monsters and players' creatures never sleep. A 24-bot valley with ~1050 monsters ticks in about 0.8 ms.
- **Rocks and water.** Blockers are circles in a 16 m cell map (`world.pushOut`); a body that walks into one is pushed out and slid along its face. Wading speed comes from `world.waterAt` (rivers and marsh pools), sampled a few times a second per body; bridges are dry.
- **Delves** (`sim/delves.js`) keep the open delves, their instances (slot, seed, layout, party) and the keeper. Instances live in slots 200 m apart, east of x = 2400, so interest management keeps them apart for free. Below ground, collision is the layout's tiles (keep whichever axis is still floor) and movement steers by a breadth-first path over them. `sim.effZ(p)` gives the z the rules come from (the delve's mouth while below).
- **Callings and creatures** live in `sim/combat.js`: AP costs and regen, the first two of each calling's abilities, `summon()`, burning ground (`sim.zones`), beguile, and `allyHostile()` for creatures on a player's side; `monsters.js` thinks for them. The wider library and the specials (rev18) are in `sim/arts.js`: `castArt` for the cast, and one hook each for what lasts (zones, harm on its way in, blows landed, sleep and fear, things settled later); how they look is `client/render/arts.js`, and `node tools/arts.js` prints what each is worth. **Chat** is `sim/chat.js`: cleaning, the rate bucket, routing (`say` by position, `kin` by faction via `ev.only`, `party` by id), and bot chatter.
- Short-lived things (projectiles, traps, caches, zones) have their own sets; snapshots are built from the spatial grid plus those sets.
- **Walls and wards.** Players are clamped to `edges(z)`. Enemy havens clamp z; enemy hinterlands are tested against the ward line, and a blocked move keeps whichever axis is legal, so you slide along the line rather than snag.
- **Lairs** (`sim/lairs.js`) own their monsters through an `owners` set of House ids: `hostile()`, autobattle targeting and monster aggro all respect it. **Errands** (`sim/quests.js`) hook kills, gathers, discovery, lair clears and player kills.
- Events (hits, fx, toasts, feed lines, epitaphs) are emitted during the tick and routed per player: private (`to`), global (`all`) or positional (within the interest radius).

## Networking

| | |
|---|---|
| Snapshot rate | 10 Hz on the server (every 2nd tick), every tick offline |
| Interest management | 42 m box around the player; enemy traps never sent to the other faction |
| Snapshot on the wire | only what changed, packed (`shared/wire.js`): about 65 bytes on average, under 1 KB/s per client, always one packet. `npm run traffic` measures it |
| Protocol version | `PROTOCOL = 12`; an older client is told to reload. Saved heirs from another world generation (`WORLD_GEN = 4`) wake at the hearth |
| Save format | `SAVE_FORMAT = 1`; a server refuses saves of another format (exit code 3), so an auto-deploy rolls back or is held instead of breaking them. Shrines, bastions and a Raid Night in progress are saved as meta `world` and carry over a restart in the same season |
| Metadata | names and Houses sent once per entity per session |
| Inventory, homes | checked when the dirty flag is up and every 2 s (homes every 5 s); only the parts that changed are sent |
| Rate limits | 60 messages/s per socket (close at 3x), 4 KB max message, 64 KB max frame |
| Slow clients | snapshots skipped while more than 16 KB waits in the socket; the next one carries the skipped changes |
| Dead lines | the server pings every 20 s and drops a socket silent for 70 s; the client dials again after 6 s without a snapshot |
| Input | the stick is 3 bytes, sent when it changes (20 a second at most) and once a second while held; everything else is JSON |
| Client smoothing | each snapshot is due on screen by the server's clock plus a margin fitted to how unevenly they land (`SnapClock` in `client/render/views.js`, at most 150 ms); light prediction for your own heir online |
| Reconnect | exponential backoff; the server keeps the heir lingering for 12 s and reattaches by House token |

### The packed wire

`buildSnapshot` still describes everything a client may know, whole, ten times a second. The offline transport hands that straight to the client. Online, each connection has a `SnapEncoder` on the server and a `SnapDecoder` in the page, both holding what was last sent:

- **Trees** (`me`, `obj`, `party`, the bag, homes) are compared with what was last sent, and only the changed leaves go. A new field in `buildSnapshot` needs no work in the wire.
- **Clocks** (cooldowns, channels, seconds to Raid Night) go once, as the moment they run out, and the page reads its own clock. A new countdown that changes every tick should be added to `clocks()` in `wire.js`, or it is sent every tick.
- **Bodies** sit in numbered slots. One that walks costs 3 or 4 bytes: a header, a step in centimetres, a turn. One that stands still costs nothing.
- **Strings and object shapes** (`shared/pack.js`) are sent once per connection and are a number after that.
- **Events** the page would throw away are not sent (`trimEvent`). A new event the client only shows for its own heir can be added there.

The socket is ordered and reliable, so nothing is acknowledged. If either end trips, the connection is closed and a fresh one starts from nothing. Changing any of this means a new `PROTOCOL`: a page with the old one reloads itself.

The page's own files go out as brotli or gzip with an ETag (`server/static.js`), the build names every module in `index.html` so a slow line fetches them side by side, and files named by build (`?v=`) are kept for good.

Sign-in is a player name and its password (`server/auth.js`). The password is kept only as a scrypt hash in `auth:<name>` in the meta table. A password sign-in returns a device key (32 random bytes; only its SHA-256 is stored, ten per name, unused ones lapse after 180 days), which the client keeps in localStorage and sends on every hello, so reconnects and server restarts need no password. Changing the password signs every other device out. Wrong passwords are limited to 10 per name and 30 per address in 15 minutes; a device key still works while a name waits. A name with a House from before passwords and no `auth:` record is claimed by the first sign-in that sets one. Once signed in, the server maps the name (and character slot, `slotName`) to its House token (`player:<name>`), so the same name picks up the same House on any device; the House token itself never goes to the client. A second sign-in under a name closes the first (code 4002). `tools/password.js reset <name>` gives a forgotten name a temporary password.

## Persistence

`server/store.js` uses Node's built-in SQLite (`node:sqlite`) with WAL, falling back to atomic JSON files. Tables: `houses` (House document + current heir state), `memorial` (append-only epitaphs), `meta` (season clock, last season summary). Houses save on disconnect and every 30 s; the memorial is appended as records are written. Offline mode saves the House, heir, season clock and memorial to localStorage every 10 s and on page hide, one save per player name; a save from before names is claimed by the first name entered. Offline saves do not sync: Settings can download a save file and load it on another device.

## Rendering

- WebGL2, one lit program (per-fragment sun with a PCF-filtered shadow map, hemisphere light, four point lights, fog, tint for hit flashes), a depth-only program for the shadow pass, and one additive point-sprite program for particles.
- **Sun shadows:** a 1536-2048 px depth texture with hardware compare, an orthographic sun camera over a 92 m box just ahead of the camera, snapped to reduce shimmer, faded at the box edge. Terrain, homes and characters cast. A settings toggle turns it off.
- **Day and night** follow Raid Night (dusk before, night during, dawn after). The four lights nearest the camera are picked each frame from hearths, camp fires, your own lantern at night, roused lairs, known waystones and held shrines.
- **Heirs** (`client/render/heroes.js`, rev18) are drawn as a body (garb, head and hat in one mesh), two arms, two legs, a cape and a weapon: `Scene.heirMesh` builds each combination of dye, look and gear the first time somebody wears it (about 3 ms) and keeps it. Skins are stretched over rings (`loft`) with a colour and a sway per corner, so folds are shaded and hems stir. About 3,200 triangles an heir and 7 draws (it was 400 and 10); the shadow map gets a plain outline. The creatures met most are in `client/render/creatures.js`, the summoned ones in `models_arts.js`.
- **Painted pictures** (rev19): every ability, piece of gear, charm, material and calling crest has a painting as well as a drawn icon. `web/art/<group>.webp` holds them, 128 px a cell and eight across; `client/ui/pics.js` shows them (`pic()` where `icon()` would draw a line icon, `setPic()` for one already on the page) and fetches a group the first time one of its pictures is wanted, so a new page loads its own side's abilities and the crests (about 215 KB) and the gear when the Bag or the bench is opened (another 210 KB). Until a group arrives, and in small places (chips, timers, costs), the drawn icon in the sprite shows, so anything new still needs one. `python3 tools/art/cut.py SHEETS_DIR` cuts the green sheets and writes both the pictures and `client/ui/pic-table.js`.
- **The Rich look (rev27, Options › Effects, the default).** On Rich the world is drawn into an offscreen, multisampled picture (`client/render/post.js`), then finished: bloom from the bright parts (half size down to 1/16 and back), ambient occlusion from the resolved depth (half size, eight taps), thin ink lines where depth jumps, and a grade the scene eases by place and hour (`Scene.gradeNow`). The lit shader's `uRich` adds an 8-tap shadow edge, light through leaves, drifting cloud shadows and low mist (`Scene.mistNow`); grass tufts grow on green ground near the camera (`client/render/grass.js`, one chunk built a frame, not written to depth so the shade and ink leave them be). Full draws exactly as before rev27, and if the offscreen picture cannot be made Rich falls back to drawing straight to the screen. On Sharpness: Auto, a device that keeps falling behind drops the occlusion first (`App.autoRes`), then resolution.
- Every model is procedural (`client/render/models.js`). Geometry carries position, normal, colour and a sway weight (10 floats); below zero that weight means polished metal or a thing with its own light (`Geo.shine`, `Geo.glow`). Rounded things get smooth normals within a crease angle, so boxes and cut stone stay crisp; terrain normals and colours are per vertex from the height field and the region's biome, so chunks meet without seams. Scenery is stamped from prefabs (built and smoothed once per kind, band and variant). The `gl_FrontFacing` normal flip makes winding mistakes harmless.
- **Wind:** the vertex shader moves anything with a sway weight (leaves, grass, reeds, wheat) with two slow waves and a flutter. **Water** is its own program: one sheet at the water line per chunk, travelling ripples, reflected sky, a sun glint and shallow foam, drawn after the bodies so anyone wading is half under it.
- **Lighting:** wrapped diffuse sun, a sky/ground-bounce hemisphere, a rim of sky light, point lights and a soft tone shoulder. Below ground: no sun, no shadows, the torches (lit by delve kind), your lantern and the portals.
- **HUD vials** (`client/ui/vials.js`) are 2D canvases drawn only while something moves: a sloshing surface, a draining ghost of recent loss, bubbles and a gurgle on refill, and a film of shield.
- Static world: 24 × 24 m chunks of terrain + props + structures, streamed around the camera (built nearest first within the view radius, freed beyond it), skipping chunks that are entirely wall. Props are bucketed by chunk once at load. Homes rebuild only when their tier or decor changes.
- Maps: the whole valley is painted once into a 1 px/m canvas (bands, hinterlands, road, walls). The minimap turns with the camera's yaw, so screen-right is map-right; the full map is drawn as the camera sees it (world x mirrored, since the camera looks along +z for witches and -z for hunters) with a wedge for the view direction.
- Effects: particles are additive point sprites; a negative size draws a four-point star glint instead of a soft blob. Gatherable nodes get a glint, a ground pulse in their resource colour and a name tag up close, so they read apart from scenery. Ambient motes (pollen, embers, fireflies at night) drift around the camera; the Lite effects setting turns those off.
- Dynamic: about 7 draw calls per heir and one per creature, blob shadows, rings, telegraphs, projectile glows. A busy view is about 60-120 draw calls.
- Perspective camera framed by the narrow screen side, so portrait phones see about 20 m across. Yaw flips per faction.
- Labels and damage numbers are pooled DOM elements positioned by projection, which keeps text crisp and cheap.
- Battery: 30 fps cap by default, resolution scale setting, device pixel ratio capped at 2.

## Mobile shell

- Portrait-first CSS with safe-area insets; controls in the bottom third; mirrored layout for left hands.
- Fullscreen API on Android (with portrait lock); iOS gets an install prompt because Safari only hides its UI for home-screen web apps. `manifest.webmanifest` sets `display: fullscreen` and portrait.
- Service worker (network-first for code, cache-first for fonts, hands-off for any other site) so the installed app opens offline. It is skipped inside sandboxed frames.
- Landing (`client/net/landing.js`): on GitHub Pages, before the offline valley starts, the page reads `server.json` from the repo's `play-link` branch (GitHub API, then the raw file) and asks that address's `/api/info` (sent with `Access-Control-Allow-Origin: *`) whether the live valley is awake. `WINDOWSSERV/ops/tunnel.mjs` keeps that file current.

## Scaling notes

- One process per shard, sized for 100 humans plus bot backfill. Shards are independent; a lobby/matchmaker that hands out shard URLs is the next layer.
- The sim is single-threaded by design. If a shard ever needs more headroom, move bot brains and pathing to a worker first.

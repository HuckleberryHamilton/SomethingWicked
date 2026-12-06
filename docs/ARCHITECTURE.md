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
  Sock <-->|JSON intents / snapshots| WS
  Local --- Sim2[same shared/sim code]
```

## Principles

- **One authoritative simulation, shared.** `shared/` has no DOM or Node APIs. The server runs it for real multiplayer; the browser runs the same code for the offline valley. Both speak the protocol in `shared/protocol.js`, so the client code path is identical.
- **Clients send intent, never outcomes.** Inputs are a movement vector, a tap target, an ability index, a dodge flag and menu commands. Damage, loot, deaths, crafting and every number are decided by the sim. All inputs are clamped and validated; unknown commands are rejected.
- **Deterministic world, dynamic state on the wire.** `buildWorld(seed)` generates terrain, props, nodes, spawns, towns, landmarks, lairs, camps, waystones and objectives identically on both ends. The outline itself (`shared/shape.js`) is a pure function of z, so the sim's walls, the renderer's chunk bounds and the maps all agree without sharing data. Only entities, depleted node ids, objective state, nearby lair states and events are replicated.
- **Zero runtime dependencies.** WebSocket server, renderer, audio and storage are hand-rolled and small. The whole client is about 160 KB gzipped and loads as native ES modules with no build step.

## Simulation

- Fixed tick at 20 Hz (`DT = 0.05`). A drift-corrected loop on the server; an accumulator in the browser.
- Entities live in one map; a uniform grid (8 m cells) is rebuilt every tick for radius queries. In headless runs with 24 bots and ~100 monsters a tick averaged 0.12 ms on one core; 100 humans has not been load-tested yet.
- Order per tick: bot brains (every 5th tick) → players (timers, autobattle, movement, wall and ward clamping, attacks, zone transitions, camps, discovery, gathering, regen) → monster wake map (every second) → monsters → lairs → separation → projectiles → traps → caches → nodes → respawns → objectives (shrines, bastions, raid, season).
- **Sleeping monsters.** Once a second the sim marks 32 m cells within two cells of any live player; monsters outside them sleep (no AI; they reset home on falling asleep). The boss and claimed lair monsters never sleep. A 30-bot valley with ~500 monsters ticks in about 0.5 ms.
- **Walls and wards.** Players are clamped to `edges(z)`. Enemy havens clamp z; enemy hinterlands are tested against the ward line, and a blocked move keeps whichever axis is legal, so you slide along the line rather than snag.
- **Lairs** (`sim/lairs.js`) own their monsters through an `owners` set of House ids: `hostile()`, autobattle targeting and monster aggro all respect it. **Errands** (`sim/quests.js`) hook kills, gathers, discovery, lair clears and player kills.
- Events (hits, fx, toasts, feed lines, epitaphs) are emitted during the tick and routed per player: private (`to`), global (`all`) or positional (within the interest radius).

## Networking

| | |
|---|---|
| Snapshot rate | 10 Hz on the server (every 2nd tick), every tick offline |
| Interest management | 42 m box around the player; enemy traps never sent to the other faction |
| Snapshot size | about 1.2 KB average (JSON), so about 12 KB/s per client; lairs within 60 m add a few bytes |
| Protocol version | `PROTOCOL = 2`; an older client is told to reload. Saved heirs from another world generation (`WORLD_GEN`) wake at the hearth |
| Metadata | names and Houses sent once per entity per session |
| Inventory | only when it changes (dirty flag), plus every 20th snapshot |
| Rate limits | 60 messages/s per socket (close at 3x), 4 KB max message, 64 KB max frame |
| Slow clients | snapshots skipped when the socket's write buffer passes 256 KB |
| Client smoothing | interpolation between the last two snapshots; light prediction for your own heir online |
| Reconnect | exponential backoff; the server keeps the heir lingering for 12 s and reattaches by House token |

Auth is a 128-bit House token kept in localStorage. That is fine for a prototype and wrong for launch (see ROADMAP).

## Persistence

`server/store.js` uses Node's built-in SQLite (`node:sqlite`) with WAL, falling back to atomic JSON files. Tables: `houses` (House document + current heir state), `memorial` (append-only epitaphs), `meta` (season clock, last season summary). Houses save on disconnect and every 30 s; the memorial is appended as records are written. Offline mode saves the House, heir, season clock and memorial to localStorage every 10 s and on page hide.

## Rendering

- WebGL2, one lit program (per-fragment sun with a PCF-filtered shadow map, hemisphere light, four point lights, fog, tint for hit flashes), a depth-only program for the shadow pass, and one additive point-sprite program for particles.
- **Sun shadows:** a 1536-2048 px depth texture with hardware compare, an orthographic sun camera over a 92 m box just ahead of the camera, snapped to reduce shimmer, faded at the box edge. Terrain, homes and characters cast. A settings toggle turns it off.
- **Day and night** follow Raid Night (dusk before, night during, dawn after). The four lights nearest the camera are picked each frame from hearths, camp fires, your own lantern at night, roused lairs, known waystones and held shrines.
- Every model is procedural (`client/render/models.js`), flat-shaded with per-face colors. The `gl_FrontFacing` normal flip makes winding mistakes harmless.
- Static world: 24 × 24 m chunks of terrain + props + structures, streamed around the camera (built nearest first within the view radius, freed beyond it), skipping chunks that are entirely wall. Props are bucketed by chunk once at load. Homes rebuild only when their tier or decor changes.
- Maps: the whole valley is painted once into a 1 px/m canvas (bands, hinterlands, road, walls). The minimap turns with the camera's yaw, so screen-right is map-right; the full map is drawn as the camera sees it (world x mirrored, since the camera looks along +z for witches and -z for hunters) with a wedge for the view direction.
- Effects: particles are additive point sprites; a negative size draws a four-point star glint instead of a soft blob. Gatherable nodes get a glint, a ground pulse in their resource colour and a name tag up close, so they read apart from scenery. Ambient motes (pollen, embers, fireflies at night) drift around the camera; the Lite effects setting turns those off.
- Dynamic: about 2 draw calls per character (body + weapon), blob shadows, rings, telegraphs, projectile glows. A busy view is about 60-120 draw calls.
- Perspective camera framed by the narrow screen side, so portrait phones see about 20 m across. Yaw flips per faction.
- Labels and damage numbers are pooled DOM elements positioned by projection, which keeps text crisp and cheap.
- Battery: 30 fps cap by default, resolution scale setting, device pixel ratio capped at 2.

## Mobile shell

- Portrait-first CSS with safe-area insets; controls in the bottom third; mirrored layout for left hands.
- Fullscreen API on Android (with portrait lock); iOS gets an install prompt because Safari only hides its UI for home-screen web apps. `manifest.webmanifest` sets `display: fullscreen` and portrait.
- Service worker (network-first for code, cache-first for fonts) so the installed app opens offline. It is skipped inside sandboxed frames.

## Scaling notes

- One process per shard, sized for 100 humans plus bot backfill. Shards are independent; a lobby/matchmaker that hands out shard URLs is the next layer.
- The sim is single-threaded by design. If a shard ever needs more headroom, move bot brains and pathing to a worker first.

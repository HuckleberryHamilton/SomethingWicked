# CLAUDE.md

Read **[docs/VISION.md](docs/VISION.md)** before you change anything. It is a letter from earlier Claude sessions and Ham, the game's designer, about what makes SomethingWicked itself: the world, the Houses and heirs, how play flows, and how the screen should feel, with Ham's own words marked apart from guesses.

Quick rules:

- **Pushing to `main` goes live** (CI, GitHub Pages and the test server follow it). Work on a branch and push only when Ham says yes.
- **Bump the rev number** (`<div id="rev">rev1</div>` in `web/index.html`, shown tiny in the bottom-left corner) by one in every change you push to `main`, so Ham can see which update a device is running.
- **Zero runtime dependencies.** Plain JavaScript as native ES modules, typed with JSDoc. Check with `npm test` (no install needed), `npm run typecheck` and `npm run build`.
- **One authoritative sim** in `shared/` runs on the server and in the browser. Clients send intent, never outcomes.
- **Protect saves.** Bump `PROTOCOL` when the wire changes; bump `SAVE_FORMAT` only when old saves truly cannot load, because that resets the valley.
- The rules and numbers live in [docs/DESIGN.md](docs/DESIGN.md), the code layout in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and what is next in [docs/ROADMAP.md](docs/ROADMAP.md). Where they disagree with the code, the code is what ships; say so and fix the doc.

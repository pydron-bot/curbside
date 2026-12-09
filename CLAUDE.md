# Curbside — notes for Claude

Top-down open-world driving/crime game for the browser: three.js 0.186,
TypeScript (strict), Vite 8, vite-plugin-pwa, Vitest. Targets Safari on an
iPhone 15 Pro (landscape, touch) and desktop (keyboard/mouse/gamepad).

Read first: `docs/HANDOFF.md` (current state and open work) and `README.md`
(commands, layout, and the index of `docs/systems/`). Then read only the
`docs/systems/*.md` files your task touches; each covers one system, its API
and its budget. Read `docs/BLENDER_TODO.md` before touching GLB loading or
assets (the loaders depend on its contracts). `docs/PLAN.md` is the design;
`docs/HISTORY.md` is what was built when, for when you need the why.

Keeping the docs small is part of the job: document a system in its
`docs/systems/` file (a new system gets a new file and a row in the README
index), and when an item in HANDOFF ships, move its notes to HISTORY.

## Commands

```sh
npm ci                 # Node ≥ 22.12 (.nvmrc: 24)
npm run dev            # vite --host
npm test               # vitest
npm run build          # tsc --noEmit && vite build
CURBSIDE_BASE=/curbside/ npx vite build   # what the Pages deploy builds
```

## Rules of the codebase

- **Simulation emits, presentation subscribes.** Gameplay raises typed events
  on `src/core/events.ts`; audio, effects, HUD, heat and progression listen.
  Add fields to events compatibly and keep `GameAudio`'s exhaustive switch
  compiling.
- **main.ts is wiring.** Put logic in modules; pure logic (no three.js) goes
  with unit tests in `tests/`. A look that updates every frame registers with
  `frameSystems.add` where it's made, and `expose()` puts a system on
  `window.__ub` there too (`docs/systems/main-loop.md`); don't add lines to
  `frame()` or the end of the file for them.
- **Never hard-code `/assets/...`.** Load files from `public/` with
  `publicUrl('assets/…')` (`src/core/paths.ts`); the game is served from
  `deeek.org/curbside/`.
- **Rendering goes through `Look`.** Call `look.render(camera)`, never
  `renderer.render`. People, cars, glows and props are instanced batches; add
  instances, not meshes. No real-time lights added or removed at runtime
  (fake light with `look.addGlowSource`), no shader compiles mid-play
  (precompile), `look.exposureBoost` instead of writing exposure. Budget on
  the iPhone profile: well under 150 draw calls; no per-frame allocation in
  hot paths.
- **Quality tiers** (`src/render/quality.ts`) and `DynamicResolution` own
  pixel ratio and effect levels; don't call `setPixelRatio` yourself.
- **GLB contracts** (material suffixes, bone/clip/root names) are in
  `docs/BLENDER_TODO.md`; the loaders depend on them.
- Comments are short and explain why; match the surrounding style.

## Shipping

Every release to `main` gets a version: add an entry at the top of
`src/core/changelog.ts` (Major.Minor.Patch: minor for features, patch for
fixes; player-facing notes) and set `package.json`'s version to match (a
test checks). The title screen and Settings → Version history show it.

Pushing to `main` deploys to https://deeek.org/curbside/ via
`.github/workflows/pages.yml` (it runs the tests first); other branches and
pull requests run `ci.yml` (tests, types, GLB contracts, smoke test). Before
pushing to main run the smoke test: `npx -y -p playwright@1.63.0 node
tools/smoke.mjs --jobs 2` (desktop 1280×720, iPhone 15 Pro landscape 852×393
and 852×340, offline PWA; two profiles at a time: one at a time it takes
about 12 min on SwiftShader's ~1 fps; the 3D view drawn at 0.35×, `--scale 1`
for sharp screenshots; CI runs each profile as its own job); for a closer look, `window.__ub` exposes the game
(`startGame()`, `fastForward(seconds)`, state). Tuning harnesses are in
`tools/tune/` ([*Tuning harnesses*](docs/systems/testing.md)).

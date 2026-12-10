# History

What was built and when, kept for reference: the README's old *Status* log and the
handoff notes up to 0.29.0 (2026-11-04), word for word. Current state and open work:
[HANDOFF.md](HANDOFF.md). Per-release notes: `src/core/changelog.ts`. Item numbers
like "HANDOFF #7" in older docs refer to the numbered list under *To do* below.

## Feature log (was the README's *Status*)

- **M0 Setup** — done, verified on a phone over Tailscale: Vite 8 + three 0.186 + TS + vite-plugin-pwa, Vitest.
- **M1 Drive a box** — done: fixed-timestep loop with render interpolation,
  arcade car physics (`src/entities/vehicle.ts`, pure + unit-tested),
  speed-zoom chase camera, keyboard/touch/gamepad input, placeholder road-grid
  world with non-colliding blocks, dynamic resolution, pause on background.
- **M3 Blender pipeline** — started: `blender/build_assets.py` runs generators headless;
  `characters.py` builds eight bodies (the player, three street bodies, the
  cop, Vex, Lil' Tuna, Deacon Pike: rigid parts on one 8-bone armature, 22
  clips each) → `public/assets/*.glb`, each drawn as one GPU-skinned batch
  (see [*Look → People*](systems/look.md)).
  `vehicles.py` builds five parametric cars (sedan, compact, sports, van,
  police) → `public/assets/vehicles.glb`; the game tints the `paint` material
  per car and steers the `*_wheel_F*` nodes. Each archetype has its own
  handling (`VEHICLE_SPECS`). Road tiles and building kits still to do.
- **M4 On foot** — started: screen-relative walking/sprinting
  (`src/entities/pedestrian.ts`), enter/exit any nearby slow car, three parked
  cars to take. Punching and weapons still to do.
- **M2 City v1** — done: seeded 16×16-block city (`src/world/city.ts`) with
  lot subdivision, alleys, parks/trees, plazas and boundary walls; rendered as
  per-chunk instanced meshes with shader-painted windows; cars and the player
  collide with buildings, trees, walls and each other (`src/systems/physics.ts`).
- **M5 Living city** — v1 done: AI traffic (`src/systems/traffic.ts`) drives
  the right-hand lanes of the road grid (`src/world/roads.ts`), turns at
  intersections, brakes for cars/people ahead, with a gridlock breaker;
  sidewalk crowd (`src/systems/crowd.ts`) strolls blocks, crosses at
  crosswalks, dodges speeding cars, gets knocked down and runs.
  `src/game/population.ts` keeps ~16 cars / ~14 peds around the player.
  Carjacking: E next to an AI car throws the driver out.
  Car models are merged per material on load (~8 draw calls per car).
- **Damage** (`src/systems/damage.ts`, `src/render/effects.ts`): crashes
  cost health (bar under the speedo); smoking → burning → explosion →
  charred wreck; blasts damage/shove cars, set close ones alight and knock
  people down; NPC drivers bail out of burning cars; your own car throws
  you clear. Tuned in [*Driving and combat*](systems/driving-and-combat.md).
- **Punching**: jab, jab, hook combos; the hook knocks down.
- **Chaos score** (`src/systems/score.ts`, `src/ui/scoreHud.ts`): drifts,
  near misses, smashes, hit-and-runs, knockouts, carjacks and explosions
  score points; anything within 3 s of the last event raises a ×2…×10
  combo. Best score is kept in localStorage (`curbside.best`).
- **Weapons** (`src/systems/weapons.ts`, `src/world/pickups.ts`): pistol,
  SMG, shotgun, grenades, molotovs, rockets, the air horn, the taser, the stinger, smoke grenades and the sticky charge (shop only), plus health, armour and
  ammo crates on sidewalks (respawn 30 s); hitscan with lock-on and spread
  bloom, tracers, walls stop bullets, cars take damage; drive-bys.
- **Fighting back** (`src/systems/crowd.ts`): peds are calm (70%),
  fighters (20%) or armed (10%); provoke one and they punch or shoot back
  (shooters hit your car too). Player health; at 0 → WASTED, respawn, lose
  weapons, run score resets (best kept). A fresh run (PLAY, RESTART, quit
  to title) also starts empty-handed; package perks re-arm on `respawn`.
- Traffic 24 cars incl. new **taxi** and **pickup**; crowd 22, spawned
  just off-screen (never inside the camera's ground rectangle) and
  concentrated near the player; parked/abandoned cars are capped and
  everything is recycled, so the car list stays bounded. The five cars
  parked at the spawn corner are put back on every respawn.
- **Event bus** (`src/core/events.ts`): the simulation emits crash,
  explosion, shot, bulletHit, punch, pedDown, carjack, enter/exitVehicle,
  pickup, award, weaponSwitch, playerHurt/Died, respawn and pause events;
  presentation (HUD, effects, audio) subscribes. Player transitions live
  in `src/game/player.ts`.
- **Quality tiers** (`src/render/quality.ts`): high / medium / low, 'auto'
  picks medium on phones. Each tier has its own pixel-ratio cap, so
  `DynamicResolution` steps down e.g. medium@1.5x → low@1.25x → low@1x on
  a phone (never below 1x on high-DPI screens), keeps going past effects-only
  steps that don't help a fill-bound GPU, and treats a steady 30 Hz (Low
  Power Mode) as a cap, not overload. A drop is judged on the mean of up to
  10 windows before it (at least 4) against 3 s after it, and a kept run
  of drops is audited again over 10 s: one that isn't 10% faster is undone
  and drops back off (30 s, doubling to 240 s). Low Power Mode also misses
  30 Hz ticks at random, which one-second windows took for load: an iPhone
  went from medium@1.5x to low@1x, shadows and all, at the same ~24 fps
  (`tests/resolution.test.ts` replays that pattern).
- App updates wait for the fresh run after WASTED, the title screen
  going to the background, a return after 10+ minutes away, or "restart
  now" on the pause screen (never a plain app switch mid-run); a lost WebGL context pauses until it's restored (back
  on the pause menu, the city is redrawn and every program compiled behind
  it at once, not on RESUME), and offers RELOAD THE GAME (save flushed
  first) if no restore comes within 6 s.
  `?debug` in the URL shows fps / pixel ratio / draw calls.
- **Audio** (`src/audio/`): fully synthesised Web Audio, no sound files —
  engine with a gearbox, tyres, guns, impacts, explosions, fire, sirens,
  city ambience, stingers tuned to the music, and an adaptive procedural
  soundtrack on seven radio stations. See [*Audio*](systems/audio.md).
- **Look** (`src/render/look.ts` and friends): ACES tone mapping with a
  light grade, a sun shadow map fitted to the view every frame, a 12-minute
  day/night cycle (starts late afternoon → golden hour → night), analytic
  ground and building shaders (road markings, kerbs, paving, roofs by type,
  windows, shopfronts, five district palettes), rooftop props, street lamps
  that light the ground at night, neon, headlights, desktop bloom — with
  every person, car and glow batched into a handful of draw calls. See
  [*Look*](systems/look.md).
- **Front door, controls and HUD** (`src/ui/`, see [*UI*](systems/ui.md)): a title
  screen over a live attract mode (the city runs, the camera cruises after
  traffic and now and then cuts to a city scene: [*Title highlights*](systems/ui.md) under
  [*UI*](systems/ui.md)) with PLAY, a mode list other systems extend, settings, how to
  play, the best score and a small MORE AT DEEEK.ORG link to the hub (title
  only, never the pause menu). A fresh save's title is PLAY and SETTINGS
  only ([*Prune for newcomers*](systems/progression.md) under [*Progression*](systems/progression.md)); the first tap unlocks audio, shaders are warmed
  behind it; a one-time "Add to Home Screen" tip on iPhone Safari. Pause
  menu (resume, settings, how to play, restart, quit to title) that still
  offers waiting app updates and covers a lost GL context. A rotate-your-
  phone card in portrait that pauses, then 3-2-1 back in landscape. All
  menus work with touch, keyboard and gamepad.
- **Touch overhaul**: floating sticks with expo curves and rescaled
  deadzones whose origin follows a thumb past the rim, clamped to the safe
  area; continuous walk → run; *point-where-you-want-to-go* steering
  (`src/core/steering.ts`: heading error → steer, lift on sharp turns,
  three-point turns, backs off walls) with auto-gas; one pedal pad you can
  slide across, with a GAS+HAND drift band (~59 × 52 px, reaching into
  both pedals); twin-stick aim with auto-aim
  snapping within ~15°; inline-SVG icons; left-handed mirror; iOS gesture
  blocking; haptics (gamepad rumble, Android vibrate, the iOS 18 switch
  tick) driven by bus events. Mouse aim and gamepad right-stick aim on
  desktop; prompts follow the device in use.
- **HUD**: score with a punch on every award and a draining combo ring, a
  two-line feed that merges repeats; segmented health; an arc speedometer
  with the car's health inside it; weapon and ammo; a vmin-sized damage
  vignette; a WASTED screen with the life's stats and what it cost
(POINTS LOST on a bust, the HOSPITAL bill or CASH FINE) and a photo of
  the life's best stamped moment to share (*Best moment*, below). Circular north-up radar
  (the city pre-rendered once, traffic, pickups, hostiles, blips and a
  waypoint route, zooming out with speed, ≤30 Hz) and red edge chevrons for
  off-screen attackers.
- **Juice** (`src/render/fx*.ts`, see [*Effects and camera*](systems/effects-and-camera.md)): every
  crash, shot, knockout and explosion has particles, light, sound and a
  camera response. Skid marks and tyre smoke (the player's drift smoke
  warms to gold, then pink, as the points pile up), sparks and scrapes,
  glass and panels flying, thick tracers and muzzle flares (NPCs too),
  shell casings, a blast sequence with flash, shockwave ring, fireball,
  smoke column, debris and a scorch; cars lean, dip, squash and hop;
  trauma shake, kicks, FOV punches and a brief hit-stop on big moments; a
  per-axis look-ahead that shows ~1.5 s of road; screen-edge flashes at ×5
  and ×10; rain showers that wet the streets.
- **M6 Heat** (`src/systems/wanted.ts`, `police.ts`, `pursuit.ts`,
  `arrest.ts`, `src/game/heat.ts`; see [*Heat*](systems/heat.md)): a 0–5 star wanted
  level from witnessed crimes; police units that spawn off-screen ahead,
  chase, ram, PIT and box you in, get out and arrest you or shoot;
  roadblocks, SWAT vans and a searchlight helicopter; BUSTED (fine,
  weapons gone, released at the police station); Pay 'n' Spray bays;
  traffic that panics, rages, honks and pulls over for sirens.
- **M7 Progression** (`src/game/progress*.ts`, `src/game/modes/`,
  `src/systems/missions*.ts`; see [*Progression*](systems/progression.md)): a versioned save
  with cash, lifetime stats, bests and medals; chains bank into cash (lose
  the chain if WASTED or BUSTED, plus a hospital bill or fine); a CHAOS RUN
  2:00 mode with medals and a results card; frenzies, hidden packages,
  checkpoint races, hot-car exports, taxi fares, fire and tow duty in a
  stolen service vehicle (V2-09) and payphone missions (the
  main story, KEEP IT LOUD, and the thirteen-job Night Shift side story)
  in free roam; a safehouse shop; PROGRESS in the pause menu.
- **Feel** (`src/entities/vehicle.ts`, `src/game/combat.ts`,
  `src/systems/projectiles.ts`, `src/world/ramps.ts`, see *Driving and
  combat* below): exact top speeds, a cornering limit, drifts, burnouts,
  glancing walls, nitro; rebalanced damage and body armour; ped hit
  points, knockouts, punch combos, lock-on; grenades, molotovs, rockets;
  drive-bys; optional character clips; stunt ramps with STUNT awards.
- **World and vehicle models** (`src/render/propModels.ts`, `propBatch.ts`,
  `worldProps.ts`, `heliModel.ts`; `src/world/streetProps.ts`,
  `landmarkProps.ts`, `dressing.ts`, `signals.ts`, `roadworks.ts`,
  `streetStops.ts`, `frontages.ts`; see [*World*](systems/world.md)):
  props.glb, pickups.glb, debris.glb and heli.glb replace the box
  stand-ins — street lamps, traffic lights that traffic obeys, street
  furniture you can knock flying (parking meters, planters, bike racks,
  recycling bins, café tables, vending machines and ATMs too), road-works
  sites traffic drives past, bus shelters and food carts with spots for
  queues, rooftop kit, trees by district, booths,
  the station, race gantries, the export bay, the safehouse door, pickups,
  frenzy tokens, ramps and kickers, car-part debris in the car's paint and a
  modelled police helicopter — in seven instanced families. Twelve more
  vehicles (muscle car, limo, police SUV, SWAT truck, ambulance, fire
  truck, garbage truck, tow truck, ice cream van, bus, scooter, police
  bike) with their own handling, health and collision bodies; emergency
  calls with right of way; two-wheelers that lean, carry a rider and
  throw them off in a hard crash.
- **City life** (`src/game/cityLife.ts`, `src/game/scenes/`; see *City
  life* below): the knocked out stay down for an ambulance to the
  hospital, parked cars at the kerbs and in the car parks, guns dropped by
  the armed; a scheduler and two primitives (service vehicle call-outs,
  queues and crowds) for the ambient scenes to come.
- **M8 Ship** — live on GitHub Pages at deeek.org/curbside/ (served from a
  sub-path: `CURBSIDE_BASE`, `publicUrl()`). Next: a real-device
  performance pass and the to-do list in `docs/HANDOFF.md`.

## Handoff notes to 0.29.0

Written as a to-do list; much of it has shipped since. The open items are carried into
[HANDOFF.md](HANDOFF.md).

Notes for whoever picks this up next (a person or a fresh Claude session).
The *how it works* lives in `README.md` (one section per system, with APIs);
this file is the *where things stand* and *what's left*.

### Where it is

- **Live:** https://deeek.org/curbside/ — GitHub Pages, deployed by
  `.github/workflows/pages.yml` on every push to `main` (tests → build with
  `CURBSIDE_BASE=/curbside/` → deploy). The `github-pages` environment may ask
  for approval on the Actions run ("Review deployments"); remove required
  reviewers under Settings → Environments → github-pages to skip that.
- **Domain:** `deeek.org` is the custom domain of the user site
  `pydron-bot/pydron-bot.github.io` (GoDaddy DNS: four A records for `@` to
  185.199.108–111.153, CNAME `www` → `pydron-bot.github.io`). Project repos
  with Pages on the `pydron-bot` account appear at `deeek.org/<repo>/`. Don't
  set a custom domain on this repo; it inherits.
- **Branches:** `main` is the shipped game; work goes on a branch (CI checks
  it) and merges to `main` to deploy. Cleaned up 2026-10-31: every merged
  branch was deleted (local and on GitHub) and the `curbside-blender`
  worktree removed. Their tips, should one be wanted (`git branch <name>
  <sha>`; the commits are all in `main`'s history): claude/game-overhaul
  3c10413, claude/destruction-test 0e8bf2c, blender/assets 890beb8,
  stage1/audio cf04f04, stage1/core b83c520, stage2/look 556701e, stage2/ui
  9718d38, stage3/fx ebb1965, stage3/heat 5f3d532, stage4/feel 82848a5,
  stage4/play a38e987, stage5/qa 0faca68, stage6/assets 00c4d65,
  stage6/people 9d63f9c, stage6/world 3717b34.

### What the overhaul did

Starting from the M5 sandbox, in stages, each built in parallel git worktrees,
independently reviewed and fixed, then merged and play-tested:

1. **Core:** event bus (`src/core/events.ts`), player state module, bug fixes
   (vehicle leak, explosion death chain, pause/input), off-screen spawning and
   denser streets, quality tiers + dynamic resolution, PWA update deferral,
   GL context-loss handling.
2. **Audio:** fully synthesised Web Audio — engine/gearbox, tyres, weapons,
   crashes, explosions, sirens, ambience, adaptive procedural music with radio
   stations (`src/audio/`).
3. **Look:** batched rendering (all people/cars/glows in a few draw calls), sun
   shadows, ACES + grade, shader-drawn roads/buildings, districts, 12-minute
   day/night, street light pools, desktop bloom (`src/render/look.ts`).
4. **UI:** title over a live attract mode (framed right of the menu, cutting to
   city-scene highlights: [*Title highlights*](systems/ui.md)), pause/settings/how-to, rotate card,
   touch overhaul (point-to-steer, pedal pad, twin-stick aim), mouse and
   gamepad aim, new HUD, radar with blips/waypoints, haptics (`src/ui/`).
5. **FX:** particle pools, skid marks, sparks, tracers, muzzle flashes,
   explosion sequence with debris/scorch, camera trauma/kicks/hit-stop, rain.
6. **Heat (M6):** 0–5 star wanted level, police pursuit AI, roadblocks, SWAT,
   helicopter, officers on foot, BUSTED, Pay 'n' Spray, traffic reactions.
7. **Progression (M7):** save + cash, bank-your-chaos, Chaos Run 2:00 with
   medals, frenzies, hidden packages, races, exports, taxi fares, thirteen
   payphone missions in two chapters (`docs/STORY.md`), safehouse shop, progress page.
8. **Feel:** handling (top speeds, cornering limit, drifts, burnouts, nitro),
   damage + armour, ped HP and combos, grenades/molotovs/rockets, drive-bys,
   stunt ramps.
9. **QA:** four adversarial playtests (iPhone flow, cross-system seams,
   performance/long sessions, desktop polish), ~30 fixes.
10. **Blender assets integrated:** 22 animation clips, 8 body GLBs (crowd mix,
    cop, story characters), weapons in hand, pigeons, street/rooftop props,
    landmarks, pickups, debris, 12 new vehicles incl. scooter and police bike
    (lean, rider, ejection), the helicopter model. Contracts and the Blender
    session's notes: `docs/BLENDER_TODO.md`.

Numbers at handoff (headless Chromium + SwiftShader, so no real frame rates):
606 tests; iPhone profile ('medium') ~38–56 draw calls in busy scenes,
desktop ('high') ~50–70, budget 150; no shader compiles after start-up.

### To do (in priority order)

**Map editor, round 3 (2026-11-04, branch `claude/w3d-map-3`): 0.29.0
"Street plans"** (details in `docs/W3D_MAP.md` → *Round 3: spots*, *Round
3: streets*, *Round 3: VIEW IN 3D plays on*): pedestrian streets and
removed roads (merged blocks, rectangles only); added payphones with jobs
moved onto them; custom frenzies; story spots, routes and race steps,
landmarks (docks, spray bays, station, hospital) and pickups movable;
shop doors, road works and CAN HOST in the overlay; VIEW IN 3D rebuilds
every system in place and play goes on with no reload. Owner to decide:
the frenzy limits (`frenzyLimits.ts`), whether idle generated phones
become removable, whether the rectangle rule (REMOVE refused for an L)
suits, whether a car should squeeze through a pedestrian street's
bollards. Device check: a pedestrian street, a merged block, a moved
spray booth and a custom frenzy on the iPhone (the game plays the edits
only after they're committed as `src/world/maps/city.json`).

**Map editor, round 2 (2026-11-03, branch `claude/w3d-map-2`):**
**0.28.0 "Map makers"** (details in `docs/W3D_MAP.md` → *Round 2*): click
again on a spot to step through what's stacked there; hidden packages are
pinned to a fixed list (block edits no longer move them; same indices, so
saves are unchanged) and are editable spots; PLACE adds new stunt ramps,
kickers, gang hangouts and packages (`"add"` in a spot entry); a block
can be an empty lot (waste ground) or take another district's building
style; VIEW IN 3D rebuilds the running city in place (changed 256 m
chunks only, no new shader programs) and opens observe mode, and play
after it reloads on the local edits (PLAY ON EDITS does that at once).
Not yet: adding payphones or frenzy tokens (each needs its job or frenzy
in code). Desktop only, so no iPhone check needed beyond the game itself.

**Where the look work stands (2026-11-03, LOOK panel session):** `main` =
**0.27.0 "Look book", live** (from branch `claude/look-panel`): the LOOK
tuning panel, TEST → LOOK ([*Look → Tuning*](systems/look.md)). Not yet tried on a
real iPhone (headless Chromium only): ask the owner how the panel and
the sliders feel in Safari. All four slider
groups agreed with the owner are in: sky and light by part of the day, the
colour grade, neon and night, daytime (about fifty sliders); clock hold;
saved locally; distance from shipped, reset per slider, RESET ALL; EXPORT
downloads `look.json`.

**When the owner hands over a `look.json`:** commit it as
`src/render/look.json` as it is (the test `look.json → the shipped file
parses cleanly and is canonical` checks it; if they edited it by hand,
re-serialise with `serialiseLookFile(parseLookFile(...))`), bump the
version and ship. Sliders measure their distance from it from then on.
If they want a constant tuned that has no slider: add a spec to
`LOOK_SPECS` (pure, tests check ranges), read `look.<key>` where the
constant is (JS), or add it to `SHADER_LOOK` and use its `LK_*` macro in
GLSL (no recompiles; keep `uLook` within its 16 floats).

The 0.26.0 gulls are a low-poly model built in code after a reference
picture the owner sent (`render/gullMesh.ts`; if a Blender gull is wanted
later, the same contract: nose +Z, wings bending at shoulder and wrist).
Screenshot harnesses: `tools/look/` (README there; `panel.mjs` and
`sliders.mjs` for the LOOK panel).

**Unconfirmed on a real phone (ask the owner):** lamp streaks / neon
reflections strength, cloud shadow darkness, whether sun glints read, the
5-star wanted edge glow, the VHS glitch on WASTED/BUSTED; 0.26.0: whether the tree sway and the fountain spray
read at phone scale, the mist's thickness in the old town at dawn, the
billboards legible from the play camera, gull size.

**0.25.0 "Sunny side" (2026-11-03, branch `claude/daytime-1`):** cloud
shadows, rooftop pools, sun glints, street art by district (crossings, roof
murals/logos/bay numbers, park courts), plane and blimp shadow flyovers
([*Look → Neon city → Sunny side*](systems/look.md)). Still to come from the daytime
list: swaying trees, park fountains and sprinklers, morning mist, painted
billboards, seagulls at the docks. **For the device pass:** are cloud
shadows too dark on the phone; do the glints read.

**0.24.0 "After hours" (2026-11-03, branch `claude/neon-city-3`, stacked on
`claude/neon-city-2` / 0.23.0; not merged, at the owner's request):** living
windows, rain ripples/spray/wet paint, midnight fireworks downtown,
explosion shockwave and wall flash, wanted-level edge glow, neon
WASTED/BUSTED ([*Look → Neon city → After hours*](systems/look.md)). **For the device
pass:** is the wanted edge glow at five stars too much on a phone; are the
VHS glitches distracting on the death screen.

**0.23.0 "Neon nights" (2026-11-03, branch `claude/neon-city-2`, stacked on
`claude/glint-junctions` / 0.22.1; not merged, at the owner's request):**
coloured neon/signal reflections in the wet road, police light wash on
walls and road, string lights over the arts quarter, animated roof signs,
downtown searchlights, steam vents (README → *Look → Neon city → Neon
nights*). Still to come from the same list: living windows, rain upgrades,
midnight fireworks, explosion shockwaves, wanted-level screen-edge glow,
neon WASTED/BUSTED. **For the device pass:** do the searchlight beams wash
too much of the screen close to their roofs; is the steam visible enough.

**0.22.0 "Neon city" (2026-11-03, branch `claude/neon-polish`, stacked on
`claude/sticky-charge-model` / 0.21.2; neither merged yet, at the owner's
request):** the in-game look brought to the title screen's neon (README →
*Look → Neon city*): grade, synthwave dusk/night, rooftop neon, wet-look
night roads with lamp streaks, underglow (all sports cars, some others),
light trails, headlight beams fixed to start at the lamps, HUD restyle and
a Neon filter setting. **For the device pass:** are the lamp streaks on
the road too strong on the phone; does the rooftop neon read at 852×340;
the iPhone Settings sheet now scrolls a little in both columns at 393 px
tall (Police scanner was already cut off before).

**V2 status (2026-11-02, second session):** wave 1 is live as **0.14.0**
(V2-01 in-view meter, V2-02 the city doesn't stop, V2-03 chase handoff,
V2-04 stamps, V2-05 story scene/mayhem steps, V2-08 Night Shift, s2/s3 of
KEEP IT LOUD, V2-13 six new incidents); 0.13.1 fixed black slabs on
desktop High (bloom NaN).
**Wave 2 shipped as 0.15.0 "Wrong stop"** (live): V2-07 live cold open +
s1 WRONG STOP (tutorial pointers removed; side modes hidden until s2),
V2-06 s4–s6 (chapter 1 complete), V2-09 Borrowed Blues (hose, chime,
winch, Vex's tow contracts, the `keeps()` guard), V2-18 observe mode,
V2-11 scanner pings (off while observing), V2-10 Your Mess, Their Problem
(adopted crashes, the shots chain, DOMINO ×N). **0.16.0 "Race crasher"**
followed: V2-12 RACE CRASHER and VAN NICKED (the chime queue now chases a
van driven off rather than dispersing), V2-17 prune for newcomers (fresh
title PLAY + SETTINGS; OBSERVE after the cold open or with Test tools;
PROGRESS → STILL TO COME; the 1.0.0 bump waits for the device pass, the
owner's call), V2-16 best-moment picture on WASTED/BUSTED (built outright
on the owner's say-so), and the headlight-beam black lines (NaN from
`pow` of a negative base at the cone's far edge; rain splashes had the
same pattern). Every stream branch (`claude/v2-*`) is pushed.
Integration fixes: the scanner's on-foot smoke check leaves the cold
open's getaway first; long stamp names wrap at 852×393 under the
activity card (they covered NOS in a Chaos Run, failing CI since 0.14.0:
`pages.yml` runs only the unit tests, so a red smoke doesn't stop a
deploy); the CI smoke job's limit is 30 minutes (wave 2 took it past 20).
**Wave 2 device checklist (iPhone, V2-14):** cold open (STEAL THIS CAR
shows over the bus before the crash; bus nose vs crash point; chase cars
stop 22 m short); s4 fairness (the truck rarely stops at lights) and the
90% scratch line; s6 pace (coach 8 m/s, 5,000 points; the story harness
topped up short runs); s5 grenades on touch; hose drag-to-aim, HOSE label
at 852×340, jet density at 60 fps, stars from hosing a queue; towing to
the yard without clipping kerbs; observe pinch/twist, crowd at widest
zoom, strip legibility at 852×340; scanner 11 px text, thumb covering it,
squelch level, chattiness; the Settings sheet's sixth row at 852×340;
adopted crash pacing and DOMINO pay from the gunfire chain; RACE CRASHER
joining by touch and win balance from slow cars; VAN NICKED chasers
reading as angry and whether chasing spoils the chime lure; the
best-moment copy's cost in the hit-stop (Diagnostics `moment` lines),
reaching SHARE within WASTED's 3 s, the share sheet, its fit with real
safe areas at 852×340; the fresh title and STILL TO COME at 852×340; no
black lines at the end of headlight beams at night.
**0.17.0 "Air horn"**: the first W3-B weapon (the hose's cone is now a
shared `coneHit`; a `nuisance` crime that never reaches a star; no held
model yet, see BLENDER_TODO §11) and the observe palette scrolling on
touch (its list lacked `data-scroll`; `tests/sheetScroll.test.ts` now
checks every sheet list).
**0.18.0 "Taser, stinger and smoke"**: three more W3-B weapons, built in
parallel streams (`claude/w3-taser`, `-stinger`, `-smoke`) and merged.
The TASER floors one person through `pedDown` (cause `taser`), so the
muggings and chase handoff read it as a have-a-go (`chaseHandoff.tasedArrest`).
The STINGER is a thrown or dropped projectile that the world lays
(`ProjectileWorld.lay`); flats live on `DamageState`; SPIKED. The SMOKE
GRENADE's `SmokeView` blocks `sees` and police car sight, dazes police
cars (`Daze`: crawl, hazards, wrong turn) and blanks the helicopter;
two clouds at most (`mayhem.mjs --scenario smoke`: peak smoke fill 1.46
vs a car explosion's 5.05 on medium, 47–50 draw calls). Merge note: the
projectile fuse runs for grenades and smoke, not stingers. Crate odds
rebalanced to sum to 1 with the three new crates. No held models or
crates in 0.18.0; 0.19.1 added them (BLENDER_TODO §11–14, done). Device checks: the taser's wires and the
stinger's strip legible at 852×340, two smoke clouds' frame rate on the
iPhone, the smoke confusion split reading as scattered in a real chase.
**0.20.0 "Sticky charge"** (`claude/w3-sticky`, the last W3-B weapon;
the map editor, `claude/w3-map`, follows as 0.21.0 after its iPhone check). Owner's calls (2026-11-02): RIBBON CUTTING gives two and opens
the shop item (+2, $700), never in crates; FIRE throws, a separate
DETONATE sets every charge off (G, D-pad down, touch BOOM shown only
while one is out), on foot or in a car, play only (`canDetonate`: not on
the title, paused, under the TEST menu, the map editor or Settings, in
Observe, under a card); cars only, three out, a miss lies on the road (and
is forgotten 400 m off); cars carrying one are in the keep guard; no crime
to stick it on, the blast is the explosion crime (and copCarWrecked)
through ignite → wreck → `vehicleExploded`; PARTING GIFT (weight 7) on a
car someone else drives with you 30 m off, or the cash van or the Mayor's
limo from anywhere. Pure logic in `systems/charges.ts`
(`tests/charges.test.ts`); models from Blender since 0.21.2 (BLENDER_TODO
§15: `sticky_charge` in the hand, `charge_stuck` on cars and in flight); the smoke test checks BOOM on the phones (in view, clear of the other
buttons on foot and in a car, a tap sets it off). `tests/cityCore.test.ts`
re-pinned the mission data (s5's give and Lionel's line; the spots are
the same). Merge note: `src/main.ts`, `core/input.ts`, `ui/frontDoor.ts`
(`menuUp`) and `tools/smoke.mjs` edits are additive; the map editor opens
from TEST behind the pause, so `canDetonate`'s `paused` / `menu` already
cover it. Device checks: the charge's legibility on a roof and on the road
at 852×340 (3× life size, blinking light, red ring), BOOM's spot on touch
at 852×393 and 852×340 on foot and in a car (and left-handed), that
D-pad down in play doesn't fight anything, and the four-charge refusal
notice reading clearly. Known gap: a police car retired by the police
system takes its charge with it.
**0.21.0 "Map editor"** (`claude/w3-map`, W3-D; details in
`docs/W3D_MAP.md`): the map file (`src/world/maps/city.json`, v2: blocks,
roads, spots, props; empty in this release) applied in the game, the
checks (`checkMapEdits`), and the desktop editor with the dependency
overlay (TEST → MAP → MAP EDITOR; EXPORT, VIEW IN 3D on `?map=local`).
The dressing and building plans now come from per-block and per-building
streams, so an edit stays in its block: a one-time reshuffle of the
furniture, bus stops (93, was 86), carts and rooftops, and the cold open
at a shelter 66 m from the safehouse (was 100 m). Also: the smoke test
draws the 3D view at 0.35× (`--scale`, about 6 min, was ~18) and has
`--jobs`. **Device checks:** the cold open's new shelter (STEAL THIS CAR
over the bus, the bus nose against the crash), the reshuffled streets
reading as before. (Hidden packages moving with block edits: fixed in
0.28.0, the owner chose pinned, editable packages.)
**Next:** the iPhone device pass (V2-14) on 0.18.0, then 1.0.0. Wave 3
candidates in `docs/V2_PLAN.md`: W3-A a bigger city; W3-B is complete
(AIR HORN, TASER, STINGER and SMOKE GRENADE shipped; STICKY CHARGE on
`claude/w3-sticky`). W3-C four new street scenes
the owner picked (QUIET PLEASE march, roadworks, bin day with a tipper
for Borrowed Blues, delivery rush); W3-D a desktop map editor whose edits ship in the
game (place things, blocks, roads, districts) with an overlay of what
depends on a route. Run at most three
streams at once (4 cores; SwiftShader smoke tests are CPU-bound). Give
each stream its own smoke port and scratch dir: `smoke.mjs` starts
`vite preview` with output ignored, so a taken port silently tests
another stream's build. Agents run tsc, tests and a build (one smoke run
at most, timing failures under load are noise); the integrator re-runs
after merging and GitHub CI (uncontended) is the arbiter before main.
Wave 3 candidate: W3-A, a bigger city. **Groundwork shipped as 0.19.0**
(`claude/w3-city`): `?city=24` / `?city=32` grows a ring round today's city,
which stays block for block; the measurements, the inventory of everything
placed by hand and the decisions left for the owner are in
`docs/W3A_CITY.md`.

**V2 is planned in `docs/V2_PLAN.md` (2026-11-02).** The owner chose
direction A, *Have-a-Go* (the city's incidents keep running while you're
wanted, and you can join them), with B's mayhem (stolen service vehicles'
hose, chime and winch; named stamps) and the alarm-fitter main story,
*Keep It Loud*. The Graveyard Shift becomes the Night Shift side story, and
towing a side job. A towing-first draft was rejected ("I don't want to play
a tow truck simulator"). V2 work takes priority over the list below.

Re-planned 2026-10-30 after a scoping pass: every item below was checked
against the code. **`docs/BACKLOG.md` has the details for each one** (cause
with file:line, proposed fix, risks, how to verify, what the user must
decide), under the id in brackets here.

**Done in the 2026-10-30 session:** settings sheet fits at 852×340; the
context-lost RELOAD button is reachable by keyboard/pad; long score-feed
lines wrap clear of the radio card; FRENZY FAILED queues behind
WASTED/BUSTED; bikes say STEAL THIS BIKE / GET ON and the marker ring fits
small vehicles; SMASH and bike HIT & RUN only when the player did the
ramming (head-ons still count); a build id in Settings and on the pause card;
the screen stays awake while playing; GLBs get precache revisions, so an
installed app picks up new art; stored settings are sanitised at boot.
Then: frame-time stats (fps, p50/p95/p99/max, hitches/min, JS p95) and a
Settings → Perf overlay choice (Off / FPS / Full; `?debug` forces Full)
[`perf-overlay` and `overlay-in-app`, minus `DynamicResolution.state()`, a
third overlay line and the DIAGNOSTICS button, which go with `diag-report`];
crowd members well off-screen aren't posed [`pose-offscreen`]; small
instance buffers upload whole and empty car batches not at all
[`upload-ranges`]; car batches share one precompiled shadow-depth material
[`shadow-depth-flip`]; the Old Town race no longer runs into the back of a
stunt ramp, with a test for every course; asset builds run under pip `bpy`
[`toolchain-bpy`]. Then: a session perf log (`curbside.diag`) and a
DIAGNOSTICS sheet on the pause card (shown while the Perf overlay is on, or
with `?debug`) whose SHARE / COPY report includes the play log
[`diag-report`, minus an alive marker and event-driven audio state]; app
updates no longer reload mid-run on an app switch or after a bust, only on
the title, after WASTED, or after 10+ minutes away [`update-reloads-midrun`];
a local play log of Chaos Runs, races and chases (`curbside.playlog`, via a
new `activityEnd` event) [`tune-telemetry`, core fields only]. Then:
haptics / rumble / live gamepad probes in the Diagnostics sheet
[`input-probes`]; fast vehicles are swept against static obstacles (no
more tunnelling through posts and bollards) and standing street furniture
is solid to people [`minor-props`]; races start with nitro at
`NITRO_START`; a timed-out Chaos Run is scored at the freeze, never below
the HUD; the radar tints by the real districts; muzzle flashes start at the
bore; Blender pass round 1: rooftop hut/tank tops in the GLB (no more
`PART_COLOURS`), paler pigeons with near-white wings, a silver cop cap band
and chest badge (SWAT too) [part of `characters-looks` / `props-world`].

**Done since (2026-10-31):** menu buttons act on a tap made with a thumb
still down (`src/ui/tap.ts`), **confirmed on the iPhone: it works every
time**. The destruction test ([*Destruction test*](systems/destruction-test.md), off by default)
had its first device run: DESKTOP forced on the iPhone 15 Pro (home-screen
app, iOS 18.7, `medium` at 1.50x, build `0e8bf2c`, one 151 s session) held
59.9 fps, frame p99 18 ms, 0 hitches/min overall, with 145 bodies (none
awake once settled), physics avg 0.28 ms (worst second 0.58 ms) and 46–59
draw calls; Pages serves the wasm compressed (770 KB for 2.02 MB) and the
second load came from the runtime cache; switching modes warmed in 3 ms.
One 10 s window after the second DESKTOP blast dipped to 57 fps / p99
26 ms (one hitch), then recovered. So `auto` now gives phones the
desktop style: `high` and `medium` are desktop, `low` stays scar-only (the
safety valve when DynamicResolution drops a tier, which it only does with
Settings → Graphics on Auto, the default), and PHONE stays on the switch to
compare against. Full numbers in [*Destruction test*](systems/destruction-test.md).

**Done 2026-11-01:** the service worker's navigation fallback skips URLs
that name a file (`navigateFallbackDenylist` in `vite.config.ts`), so
opening `/curbside/og.jpg` (or any file added there later) on a device that
has played shows the file, not the game; `.html` and the bare game URL
still get the offline shell.

1. ~~Live touch tuning~~ [`touch-tuning`]: done 2026-10-31 (pause →
   DIAGNOSTICS → TOUCH TUNING; [*Controls*](systems/controls.md)). Use it during the device
   pass and send the report: its `TUNE` line is the numbers to bake in.
2. **Real-device pass on an iPhone 15 Pro** (the user, ~1.5–2 h): turn on
   Settings → Perf overlay, follow [`device-checklist`] (the haptics /
   rumble / pad questions are answered by the probes in the Diagnostics
   sheet), then pause → DIAGNOSTICS → SHARE and send back the report (it
   carries the play log). Also look at cops at night: nobody has seen the
   new silver cap band on a phone yet.
   **The destruction test stays a test (off by default) until:**
   (a) **a 15+ minute soak on the phone** shows no throttling: Perf
   overlay on Full and Settings → Graphics on Auto (a fixed Med never
   drops to `low`), pause → DIAGNOSTICS → DESTRUCTION (TEST) → AUTO (now
   the desktop style on the phone), wait for `rapier … ready`, then play
   normally for 15+ minutes, BLOW A WALL every minute or two (3–4 m from
   the wall, facing it), drive through the piles and blow up a car chain
   beside a wall; watch the overlay for a tier drop to `low` (breaches go
   scar-only) or a resolution step, and for fps / p99 creeping as the
   phone warms; SHARE the report at the end (its samples are the
   timeline). Still open from the first run: with a Mac at hand, any GC
   sawtooth in the Safari timeline while a pile settles; and the boot
   `warm` event with the test on at boot (relaunch the app with AUTO
   saved) against one from an `off` session. On a desktop machine the
   same with DESKTOP (or `?destruction=desktop`), against the estimate of
   ≤ 1.3 ms physics p95. (b) **Rubble look polish**: done in the cloud
   2026-10-31 (desktop sizes skewed small, more core, per-chunk tint, a
   dust-and-gravel spill decal at the wall's foot; still one batch, no new
   program or draw call). Needs a look on the phone in daylight and at night
   during the soak.
   (c) Then decide whether the test goes on by default.
3. **Races and tuning**: the bot-vs-dev-time test
   (`tests/raceDevTime.test.ts`) and the seeded harnesses `tools/tune/chaos.mjs`
   and `heat.mjs` with baselines ([*Tuning harnesses*](systems/testing.md)) are done
   2026-10-31. Still open: re-tune medals and 5-star escape from logged real
   play. Gold is reachable in any car (decided 2026-10-31): the dev time
   scales with the car on the line (`carPace` in `modes/races.ts`), and
   tightens if a faster one is taken mid-race (`RaceRun.takeCar`).
4. **Blender adjustment pass: done 2026-10-31** (rebuilt with the local
   Blender 5.2.3 LTS, `npm run assets`; the pip `bpy` recipe in
   `docs/BLENDER_TODO.md` gives the same files). The flying `rocket`,
   `grenade` and `molotov` models from weapons.glb [`rocket-projectile`,
   `render/combatLook.ts`, same shader program before and after the load];
   `GetUpFast` and a Throw that releases at 25% [`clips-getup-throw`;
   `GETUP_LEAD` 0.92, Throw from 0 at 1×]; held guns bigger across with a
   stripe on top, a bigger grenade and molotov, the launcher on the
   shoulder (rockets fly at 1.45 m) [`weapons-held`]; a big boxy slim
   backpack and Pike's pale collar [`characters-looks`]; lamp and signal
   tops, a lit police-lamp cap and safehouse shade, a lighter booth roof
   and a 17.2 m gantry at 1:1 [`props-world`]. Still for the device pass:
   whether all that reads on the phone, the heli's size at night, and the
   pickups' scale (left in code, [`pickups-debris`] skipped as low value).
5. **deeek.org landing page: done 2026-10-31.** The hub in
   `pydron-bot/pydron-bot.github.io` (`c7c1e80`): a wall of posters with
   Curbside featured, a "More soon" flyer and stills, a matching 404,
   favicon, touch icon, link-preview meta and `og.jpg`, `.nojekyll`; its
   README covers adding a project and the same-origin rules (no service
   worker or manifest at `/`) [`hub-screenshots`, `hub-page`,
   `hub-social-meta`, `shared-origin-landing`]. Curbside (`af2e1a3`):
   link-preview meta and `public/og.jpg`, and a MORE AT DEEEK.ORG link on
   the title [`curbside-og-meta`, `curbside-linkback`]. Left for the user
   on a real network: [`pages-domain-check`] (both URLs on the phone and
   desktop, Settings → Pages: DNS check and Enforce HTTPS, `www`
   redirects, a link preview in iMessage).
6. **Minor issues: all done 2026-10-31.** Left turns give way
   [`minor-junction-turns`] ([*Traffic lights*](systems/world.md)); the browser smoke
   test and CI [`smoke-ci`: `tools/smoke.mjs`, `.github/workflows/ci.yml`];
   M8's criteria in PLAN.md [`m8-closeout`]; branch cleanup
   [`repo-hygiene`]. Garbage [`anim-bake`, `hypot-hot-loops`,
   `sim-call-boxing`]: clips baked into Float32Arrays, `len2` for
   `Math.hypot`, allocation-free static contacts, indexed loops in
   `simulate`; headless V8 now allocates ~12 KB per sim step (was ~55) and
   ~1.1 KB per frame posing the crowd (was ~3.5); `tests/animBake.test.ts`
   checks the baked clips against three's interpolants. Home-screen icon
   [`icons-splash`]: rendered from the game (`tools/make-icons.mjs`: the
   car from above at night in its ring), with a 180 px apple-touch-icon and
   a PNG favicon; still to note on the device pass: how it looks on the
   home screen and what iOS shows at launch (no startup images yet). An
   INSTALL button on the title for Android / desktop Chrome and Edge
   (`ui/installPrompt.ts`, shown only while the browser offers
   `beforeinstallprompt`; iOS keeps its Add to Home Screen tip). The
   manifest keeps no explicit `id` (it defaults to the start URL, which is
   what installed copies already have).
7. **Music: done 2026-11-01** on `claude/music-7` ([*Audio*](systems/audio.md)). Four
   new stations, each with four songs and their own instruments: SIDEWAYS
   808 (phonk: cowbell, sliding 808), GETAWAY 104.3 (funk / disco: slap,
   wah), DUBWISE 88.8 (dub: one drop, skanks, tape echo), INSERT COIN
   (chiptune; the one major-key station) [`music-stations`]. A title theme
   with a hand-written hook, and stings built on it: WASTED, BUSTED,
   mission start / passed / failed, a 3-2-1-GO count-in that drops the
   radio in on a chorus; stings follow the song's key and mode
   [`music-themes`]. A chase score from 3 stars that calms down when the
   cops are lost (R / a tap on its card skips it); on foot the car you left
   plays on where it stands, and you hear about one parked car in three,
   shopfronts (stations by district) and the VIPERS' boombox (phonk, cut
   with a scratch when they turn on you) faintly as you pass
   [`music-reactive`]. `tools/tune/music.mjs`, `stings.mjs` and
   `reactive.mjs` render it all offline to MP3 (seeded, repeatable).
   Reviewed adversarially (36 verified findings, all fixed, each with a
   test); 964 tests; smoke test passes. **For the device pass:** listen to
   every station, the theme, the chase and the stings on the phone (nothing
   has been heard by a person yet); walk NEON MILE past a hangout; check
   the levels on foot (cars and shops sit ~14 dB under the car radio, the
   boombox ~4 dB) and that the chase card fits; watch the Perf overlay
   while walking past shops (kits now warm from the unlock, gently in play;
   ~7 MB of drum buffers per session). Still kept for later: a living
   radio (DJ, idents, ads) [`music-radio-life`], recorded tracks
   [`music-recorded`], a police scanner station (with [`police-chatter`]).
8. **Ideas:** district names + an area card first [`districts-landmarks`
   phase A], since chatter and gang turf need them; then police radio
   chatter [`police-chatter`]; missions after the eighth [`missions-store`]: driven
   target cars (`drive: true`) and REPEAT JOB replays at half pay are done
   2026-10-31; chapter 2, *The Ledger* (five jobs against Commissioner
   Clamp, script in `docs/STORY.md`), done 2026-11-01: play it on the
   phone and tune its timers;
   gangs [`gangs-respect`]: district names (placeholders), the area card and one gang (VIPERS, NEON MILE, respect) done 2026-10-31 on `claude/gangs`; leaderboard needs a decision on any backend
   [`online-leaderboard`].

9. **CRED and perks: done 2026-11-01** on `claude/cred-perks` (README
   *Progression*, design in `docs/CRED.md`). Every life earns CRED; a level
   holds the WASTED / BUSTED screen for a pick of three perks (eight perks,
   four ranks each), off in the Chaos Run and races. **For the device
   pass:** tap a pick on the phone, feel the pacing (first level after a
   life or two?), and watch whether stars give too much CRED.

10. **Living city, the shared base: done 2026-11-01** on
   `claude/living-city` ([*City life*](systems/city-life.md)). The knocked out stay down
   and an ambulance takes them to the hospital (new, `+` on the radar);
   parked cars at the kerbs and in the car parks' painted bays; anyone
   armed knocked out drops their gun to pick up (before: nobody dropped
   anything). Under them: the `CityLife` director with a pure scheduler
   (cooldowns, caps, range from the player; holds for the title, an
   activity, wanted stars and the tutorial), a service-vehicle call-out
   (`scenes/service.ts` ServiceRun) and queues/crowds
   (`scenes/gathering.ts` Gathering), typed `street` events. iPhone
   profile ~41 draw calls on average at a fixed seed (40 before), no new
   mesh or program; smoke OK (61 / 51 iPhone, 70 desktop).
   **Being built on it in parallel** (one worktree each, branched from
   this base): fires and fire trucks, police chases, street races, the ice
   cream van's queue, bus stops, tow trucks, scuffles between people; and
   the extras (witnesses, traffic accidents, car alarms, muggings,
   performers and stands, gang flare-ups, double-parked trucks, crowds by
   time and weather, stray dogs). A first draft of the scenes, written
   before the work was split, is on the local branch
   `claude/living-city-scenes-draft` (`4301862`, not pushed): a starting
   point, not reviewed against this base's APIs.
   **Atmosphere: done 2026-11-01** on `claude/city-atmosphere` (README
   *City life*): crowds by the hour and the weather (`game/cityMood.ts`
   `densityFor`; the Neon Mile and the old town fill at night, the docks
   and suburbs empty, rain thins every street), umbrellas, sheltering
   under awnings and hurrying in the rain, groups under the neon at
   night, a `nightlife` factor for the street races (`life.d.mood`), stray
   dogs that chase runners and bark, pigeons that land again, and gang
   turf flare-ups on the VIPERS' borders with colours-only rival crews
   (step in and the side you didn't hit stands with you). Umbrellas and
   dogs are code-built stand-ins in the props' `things` family (+2 calls
   at most; Blender contract in `BLENDER_TODO.md` §8.8). **For the device
   pass:** do the dogs and umbrellas read from the street camera; is a
   skirmish (10–20 s) too short; the night crowd in the Neon Mile (up to
   ~30 people plus the groups) on the phone's CPU.
   **Hotspots** (keep edits to these small): `core/events.ts` (the
   `StreetWhat` members for the planned scenes are already there),
   `game/cityLife.ts` (one `this.add(...)` line per scene), `main.ts` (one
   `cityLook.add(...)` per scene that draws), `game/population.ts` and
   `systems/crowd.ts` (the `street` / `scene` / `injured` / `ambient` /
   `parked` flags), `audio/gameAudio.ts` (`onStreet`). **For the device
   pass:** does a knocked-out body lying there read on the phone; are the
   parked cars in the way on foot or in a chase; the drop ring at night.
   **Emergency services: done 2026-11-01** on `claude/city-emergency`
   ([*City life*](systems/city-life.md)): fires on exploded cars and on walls hit by a
   grenade or rocket, put out by a fire truck's two firefighters with
   hoses (or burning out by themselves); tow trucks taking wrecks,
   abandoned and parked cars away on the hook; car alarms from a bump, a
   shot or a blast (flashing indicators, a synthesised alarm). Rules pure
   and tested (`systems/emergency.ts`, `tests/emergency.test.ts`); a new
   `StreetWhat` member, `alarm`. No new mesh or program; worst case +6
   draw calls on the iPhone profile (fire truck and tow truck in view,
   with the firefighters' body). **For the device pass:** the flames and
   the hose jets in daylight and at night, the alarm's level against the
   radio, a tow in a tight car park (the car on the hook can clip a
   neighbour: it's carried, not simulated).

11. **Street props, round 2: done 2026-11-01** on `claude/street-props`
   ([*World*](systems/world.md): *Placement*, *Road works*, *Food carts and bus stops*,
   *Collision*, *Stand-ins*). Denser, more varied kerbs (parking meters,
   planters, bike racks, recycling bins, shopping carts; café tables,
   vending machines and ATMs against shopfronts); 18 road-works sites at
   the kerb that traffic drives past in its lane (pulling over for a siren
   too); food carts and fruit stands; 86 bus shelters. All in the `street`
   family, so no new draw call (iPhone profile, same spots before → after: 49 → 49 at the spawn, 43 → 43 at a works site, 33 → 33 downtown); box stand-ins until props.glb
   has the models (contracts: `docs/BLENDER_TODO.md` §10). **For the
   people stream:** `dressing.street.vendors` (serve point, queue
   direction, vendor spot) and `dressing.street.busStops` (wait spot, where
   a bus pulls in, its lane) are used by item 12 (the shelters are now
   the only bus stops; walkers step round a kerb cart's queue). **For the device pass:**
   whether the new models read from the phone's camera (all twenty
   round-2 kinds are real models in props.glb since 0.13.0, 2026-11-02;
   BLENDER_TODO §10 notes). (The street
   family's vertex cost is fixed on `claude/perf-props`: each prop now runs
   only its own model; [*Families*](systems/world.md).) Not done: scaffolding, a work van, water barriers.

12. **City people: done 2026-11-01** on `claude/city-people` (README *City
   life*, *People*; built on item 10's base). The bus shelters are the only
   bus stops (`placeBusStops` is gone; CityLife takes the shelters and the
   carts through its deps). Buses pull in at shelters where people have
   gathered, riders board through the front door and a few get off; the
   ice cream van stops by parks and plazas and serves a queue; food carts
   get a vendor and a queue, busiest at lunch and in the evening, and
   walkers step round people standing on the pavement; buskers draw a
   crowd that tips; scuffles start from a barge (a fleeing ped, the player
   sprinting), stray fire or a queue-jumper, with a ring of onlookers and
   now and then a knockout for the ambulance; muggings, with a bag to win
   back for $50; and witnesses: knocking a civilian down or a carjacking
   seen only by passers-by is phoned in after 3–5 s, which knocking the
   caller down or getting 45 m away stops (`HeatDeps.witnesses`,
   `heat.called`; no witness, the old immediate heat). No new mesh, program
   or draw call (iPhone profile, fixed seed, seven places: 41.9 → 42.1
   on average, 57 → 56 at most; [*City life*](systems/city-life.md) budget). **Shared-file edits:** `cityLife.ts` (deps
   `busStops`, `vendors`, `hour?`, `reward?`, `callIn?`; the `witnesses`
   field; eight `add` lines), `main.ts` (those deps, the heat hook,
   `cityLook.add(peopleLook(...))`), `heat.ts` (the hook and `called`),
   `events.ts` (four `StreetWhat` members), `population.ts`
   (`CrowdPed.phone`), `peoplePose.ts` (one line), `gathering.ts` (`place`,
   `release`); the scenes' shared bits are `scenes/people.ts`. **For the device pass:** do the phone screens, the mugger's
   ring and the coins read on the phone; is a bus at a shelter in the way
   on foot; how the delayed heat feels (tune `CALL_SECONDS`, `SEE_RANGE`,
   `CALL_RANGE` in `systems/witnesses.ts`). Not done: thrown or knocked
   objects starting scuffles (no event carries who a knocked prop hit),
   people carrying a visible bag, a busker's music.

13. **City traffic: done 2026-11-01** on `claude/city-traffic` (README
   *City life*, *Traffic scenes*). Ambient police chases (car, scooter or
   on foot; arrested, taken down for the ambulance, or escaped) that never
   touch the player's heat (attack the officers and the usual crimes
   apply; any star breaks the chase off and its officers join the police
   as strays); night-weighted street races with nitro, sometimes chased;
   rear-end accidents (smoke, hazards, an argument, sometimes a fight, a
   patrol car breaks it up; the cars stay flagged `Vehicle.towable` for
   the tow-truck stream); double-parked delivery vans and garbage trucks
   with a queue that honks and goes round. One incident (chase, race,
   accident) at a time; a forced scene costs at most +9 draw calls on the
   iPhone profile; smoke OK (56 / 56 iPhone, 68 desktop). Merged with the
   others: races read the mood's nightlife where the player is
   (`nightlife()` in `scenes/streetRaces.ts`), and tows take `towable`
   crashes first.
   **For the device pass:** are the sirens of a chase you're not in too
   much; does a cuffed suspect read at phone scale; are races too fast to
   follow on foot; how often the queue behind a truck blocks your own run.
   Not done: a proper motorcycle model (the scooter stands in); ambient
   police cars aren't on the radar.

Smaller things found on the way (details in BACKLOG.md): the Old Town race's leg 1 has a
launch ramp landing at a corner checkpoint (is that a feature?).

### V2 in-view numbers

How much of the living city a driving player sees (V2-01): the meter
(`systems/inViewMeter.ts`, `__ub.inView()`, an `inview` line in the session
log every 2 minutes of play) and `tools/tune/inview.mjs`: a bot drives the
iPhone landscape view (852×393) for 20 minutes of free roam (stars cleared),
then 5 minutes of a 2-star pursuit kept at 2. "Incident" means a chase,
race, accident, fight, mugging, turf war, fire or tow; seconds are the
scene's subject on screen. Three seeds (1, 2, 3).

**Baseline (before V2-02, everything loud held while wanted):**

| | seed 1 | seed 2 | seed 3 |
|---|---|---|---|
| Free roam: an incident in view | 68 s (6%) | 50 s (4%) | 73 s (6%) |
| Free roam: came into view after a quiet spell | 32× | 22× | 27× |
| Free roam: gap median / p90 | 28 / 92 s | 19 / 91 s | 43 / 69 s |
| Free roam: longest quiet (stretches ≥ 90 s) | 136 s (4) | 369 s (3) | 208 s (1) |
| 2-star pursuit: an incident in view | 0 s | 0 s | 1 s (a fire) |
| 2-star pursuit: loud scenes started | 0 | 0 | 0 |

Free roam per kind, seed 1 (in view s / started / seen / ended unseen):
tow 28/17/9/8, busker 19/15/5/10, accident 11/6/3/3, race 10/7/5/1,
mugging 8/9/6/3, turf 7/4/1/3, chase 6/9/3/6, fight 0/2/0/2, fire 0/6/0/4.
The ice cream van (56 started), the bus (29) and stray dogs (235) were
never in view from a moving car. The pursuit is the gap V2-02 is for: the
city stops dead the moment you have a star.

**After V2-02 (busy scenes run while wanted at the wanted pace, chases and
races sometimes on the road ahead, accidents and turf on your way):**

| | seed 1 | seed 2 | seed 3 |
|---|---|---|---|
| Free roam: an incident in view | 81 s (7%) | 52 s (4%) | 73 s (6%) |
| Free roam: came into view after a quiet spell | 28× | 22× | 27× |
| Free roam: gap median / p90 | 11 / 143 s | 37 / 80 s | 43 / 69 s |
| 2-star pursuit (5 min): an incident in view | 1 s | 15 s | 10 s |
| 2-star pursuit: came into view / gap median | 1× / 178 s | 6× / 30 s | 5× / 37 s |
| 2-star pursuit: put on the road ahead | 1 | 1 | 2 |
| 2-star pursuit: busy scenes started | 7 | 9 | 8 |

Seen in the pursuits: turf wars (2 of 3 started), muggings (2 of 3),
accidents (2 of 4), tows (3 of 8), a race (1 of 2). Over 15 minutes at 2
stars (seeds 1, 2; into the night): an incident in view 67 s and 14 s,
coming into view 18× and 8×, gap median 18 s and 62 s (p90 110 s and
208 s), 5 and 4 put on the road ahead. The runs are noisy (one bot route
past a scene or not); read them as "something now happens in a pursuit"
rather than a rate. Free roam moves only within the seeds' noise (stars
there are cleared as they come, so little changed).

**Review fix:** chases started while you were wanted broke off on their
next step (`stepChase`), units and all driving off, so the counts above
include some that did; chases waited for no stars until the chase
handoff (V2-03) was merged, and now run while you're wanted.
Re-run after that, pursuit only (`--roam 0 --pursuit 300`, so at night,
hour ~2–3): an incident in view 12 / 12 / 7 s (seeds 1/2/3), coming into
view 4× / 4× / 3×, 1 race each on the road ahead, no chase started.

**Not yet:** no chase is seen in a pursuit until V2-03; the 5-minute pursuits run by day (17–19 h), when races are mostly
put off; and free roam's p90 gap is still over 90 s on one seed in three
(placement in free roam, or new incidents, is the next lever).

**5-star soak, iPhone `medium`** (`mayhem.mjs --scenario pursuit --tier
medium --time both --seconds 40 --step 100 --dpr 1`: 5 stars held, a busy
scene forced round the player every 5 s past every hold and cap): draw
calls peak 76 (average 60) by day, 68 (61) at night, with 7 police units
and 2–3 busy scenes at once; the same drive with no stars 56 (47). Well
under 150. The forced starts go past the tier cap the clocks keep to while
wanted (`WANTED_SCENE_CAP`: high 4, medium 3, low 2), so in play it's at
most this.

### Working conventions that worked

- Big features as **streams in separate git worktrees** (`git worktree add
  ../cs-<name> -b stage/<name>`, `ln -s ../curbside/node_modules`), one
  owner per file area, main.ts edits kept to wiring, CSS per stream; then an
  independent review-and-fix pass, then merge + a Playwright smoke test on
  desktop 1280×720 and iPhone 15 Pro landscape (852×393 @3x, also 852×340).
- Headless WebGL: `chromium.launch({ args: ['--use-gl=angle',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })`. SwiftShader
  is ~1 fps: drive tests with `window.__ub` (game internals, `startGame()`,
  `fastForward(seconds)`) and judge draw calls/correctness, not fps.
- Kill dev servers by PID; `pkill -f "vite --port …"` matches the calling
  shell's own command line and kills it.

## Since 0.29.0

- **0.33.0 (2026-11-10), KEEP IT LOUD chapter 2.** Scripted from the
  outline in STORY.md, then built three jobs at a time on
  `claude/story-ch2`: DONER, ALARM CALL and LOUDEST CITY first (they
  needed least: a step's `timeout`, `parked` mission cars so the alarms go
  off, the `drive` action for the convoy), then PLANNING PERMISSION (`say`
  and the `voice` event on the scanner's subtitle), OPEN MIC (`walkTo`,
  `delay`, the crowd's `march`, the `reach` fail) and NO KERB, NO CURBSIDE.
  Changes from the script while building: no job sets a wanted level (the
  main-story rule; DONER's and PLANNING PERMISSION's stars came out), the
  phones of jobs 10 and 11 swapped so none rings twice running, DONER's
  timer 90 s, ALARM CALL's target 2,000, Todd's in-car lines cut to fit the
  phone's subtitle. Shipped with the diggers as works-yellow pickups
  (`DIGGER`): no digger to drive yet, and no Blender in that session.
- **0.34.0 (2026-12-06), PIT manoeuvres.** From a player's report that the
  back wheels didn't let go on a PIT: car-on-car hits only pushed cars
  apart and damped their yaw, so the police's existing `pit` mode never
  landed either. Added the yaw kick from an off-centre impulse and the
  `spin` state (physics in `entities/vehicle.ts`, the trigger in
  `systems/physics.ts`), scoring that waits for the victim to really turn
  (`systems/pit.ts`), and scanner lines both ways. Tuned with scratch sims
  of `stepVehicle`/`collideVehicles` (10–26 m/s), then in the real game:
  a car the player kept leaning on only stayed spinning once contact
  friction stopped damping a car already loose; the brakes were scaled with the
  spin so a braking victim still swaps ends. A 3★ chase A/B against 0.33.0
  (`tools/tune/heat.mjs --tough`, 12 chases) saw police PITs spin the
  player 4 times and no harsher outcomes.
- **0.35.0 (2026-12-07), Busy Streets.** The owner asked for "more
  pedestrian interactions, driver traits, random things happening" and
  picked from a menu (all of it, plus joggers, dog walkers, arguments and
  the W3-C delivery rush), then reported PITs spinning cars too easily.
  Built as three streams in worktrees (drivers; passers-by; street events),
  each with pure rules, tests and a headless check, then merged with
  additive conflicts only (StreetWhat, scanner topics, SceneIds, the
  CityLife constructor). An independent review of the merged diff found
  two bugs at the seams (a provoked passer-by handed back calm by
  `walkOff`; a knocked-out dog walker held from the medics) and five risks
  (phone pose kept when borrowed, a city tow taking a breakdown early, the
  people cap crowded by ambient scenes: `ambientRoom` keeps 8 free, holds
  missing on jaywalkers and reactions, the late pull-off overriding
  panic), all fixed with tests. PIT: scratch sims over a grid of hits
  showed off-centre rear-ends, stopped cars and light leans all spinning;
  fixed with a sideways-share gate (85%), a rolling-speed ramp (4–9 m/s)
  and spin that builds over a held push (1.2 m/s floor), keeping
  deliberate PITs at 9–22 m/s. Smoke test green on all four profiles
  (35–48 draw calls in play).
- **0.36.0 (2026-12-07), Walk Signal.** Ported from the Cityscape
  three.js demo's crossing etiquette (its `PedNet`): crowd walkers wait at
  the kerb (`atKerb`, `roadClear`, `TrafficSignals.greenLeft`), traits from
  a hash of their pace so no test's draws shifted, drivers' pull-off ripple
  from a hash of their cruise. Built on a branch while 0.35.0 (city life)
  landed; on merging, the branch's own mid-block jaywalking and phone
  pauses were dropped for 0.35.0's Jaywalkers and PhoneZombies scenes,
  and the ripple limited to traits without their own beat. The first soak
  run (`tests/crossings.test.ts`) had 12 peds struck: stragglers stepping
  into a lane in front of a car pulling away on its green, fixed by drivers
  seeing a ped out on the road as 1.9 m wide (`pedObstacleWidth`); the
  ripple's first cut re-fired on every creep up a queue (broke a honk test)
  and on left-turners leaving a give-way (stranded two cars in the junction
  Monte Carlo), hence the 1.5 s stand-still and give-way exclusions.
- **0.43.0 (2026-12-08), Stations.** From the owner's beach screenshots
  ("a few shadow issues") and their ask for a fire station the trucks come
  from and a police station the cars spawn from; they chose both maps and
  "always from the station". Shadows: umbrellas and canopies cast only
  their poles (one-sided models, back-face shadow pass), fixed with
  `shadowSide = DoubleSide` on the props families; rain had never dimmed
  the sun, now overcast. The city's firehouse is a new `fire_station`
  model on an open block (first try overlapped a fountain plaza, whose
  fountain isn't an obstacle, hence the plaza rule); Low Key converts two
  of its shops after generation so the seed's stream (and every other
  building) stays put. Headless checks: police units first seen 5–11 m from
  the door on both maps; a city fire truck at the fire in ~15 s; on Low Key
  the truck drove through the junction nearest the fire and looped the
  island (68 s), fixed by routing to the point's road (`stepTowardPoint`,
  28 s). The core-city pins moved for the station's bays and the
  firehouse's driveway only (props diffed).
- **0.45.0 (2026-12-08), Low Key comes alive.** The owner's "make Low Key
  feel more alive" (they picked all four: the city's pavement scenes, its
  road scenes, walkers at junctions, island-only life) and a bug from their
  screenshot: the marker ring vanished in junctions (the paving's junction
  layer sat 6 cm up, over the ring at 5 cm and over every tyre mark and
  contact shadow on the roads; now the paving stacks by draw order with no
  depth written). An audit with every scene switched on
  (`?islandscenes=all`) showed 17 started untouched and placed people and
  cars sensibly; those got `Scene.island`. The rest went as three streams
  in worktrees (pavement scenes, road scenes, crossings) while the seaside
  was built on the branch. On merging, both scene streams had written a
  "kerb ahead" query and both had rewritten the ice cream van's island
  stop; the road stream's (world/kerbside.ts) was kept for vans pulling
  in, the pavement stream's `kerbOf` for doors, and the queue moved onto
  the sidewalk (the integrated audit had it in the road). Crossings: the
  first browser run had 1,031 walker samples inside junction discs, after
  0; the soak runs struck nobody once dodging stepped back from the road
  rather than sideways into it.
- **0.45.1 (2026-12-09), fixes.** The owner's phone screenshots: the ring
  still vanished in Low Key's junctions, the grass flickered through the
  roads in ragged patches, and a fire truck they followed drove out onto a
  causeway and kept ramming the barrier. The ground is one 6 km quad and
  on the iPhone its depth comes out centimetres off, beating the paving
  (lowered to 8 mm in 0.45.0) and the ring; headless SwiftShader showed
  neither. Now the island's ground writes no depth (drawn after the
  opaque things on it, still depth-tested, so swimmers stay sunk). The
  truck: a dead end stopped the car's middle 3.2 m short, so a fire
  truck's nose (4.7 m reach) was in the barrier and the stuck-reverse
  loop rammed it; now the nose stops short and every lane driver turns
  round there (three legs for a sedan, four for a fire truck on the 18 m
  causeway). Fire trucks also went back into traffic after a fire; now
  they drive home to the station (`ServiceRun.goHome`).

- **0.46.0 (2026-12-09), The People of Low Key.** The owner asked how many
  people could live and work on Low Key (a census of the lots said about
  300 residents, 250–350 jobs and 150–250 tourists), whether each could be
  unique and tracked, and, after a YouTuber's modular key-colour
  characters, for a dialogue and reaction system; then a hospital. Built
  in the order of docs/LOW_KEY.md *The people of Low Key*: the roster
  (438 from the seed; the jobs the locals couldn't fill went to 20
  stranded mainland staff at the motel, the bridges being out), barks,
  the hospital, talk-to, memory. The barks' and talk's lines (~520) were
  drafted by a subagent from typed cue files. Headless checks: every island
  walker an islander; bubbles stacked when two spoke side by side; an
  ambulance admitted a KO'd islander in ~20 s; the talk panel's choices
  were swallowed on the phone by the touch layer until it moved to
  `document.body`; a nervous islander mugged twice went cold, then
  hostile (refused to talk), their circle at -26, all of it surviving a
  reload. Merged over 0.45.0, which had started running the city's medics,
  fights and reactions on the island: its `Scene.island` list replaced
  this branch's own.
- **0.66.2, grid cleanup** (2026-12-10; finishes the map overhaul's stage
  5): the grid generator, its roads, ground, lamp lattice, the
  `UB_HALF`/`UB_BLOCK`/`UB_BLOCKS` defines, map edits, trial city sizes,
  `cityExport.mjs` and `cityContent.json` are gone; every world is a map
  file, The City's `maps/city.json` (save key `curbside.save` unchanged);
  about 77 test files run on the City's map (`tests/cityWorld.ts`). About
  8,800 lines of src and 2,900 of tests removed; the bundle is ~157 kB
  smaller. Side by side with 0.66.0, day and night, the City and Low Key
  look the same. Merged over 0.66.1 (park water from the map file).
- **0.68.0 / 0.68.1, the crossing** (2026-12-10), from the owner's
  "connect Low Key to the City via that bridge on the west"
  ([crossing.md](systems/crossing.md)): Low Key's west causeway and a new
  causeway off the City's east ring road (`j16_9`) are one bridge with a
  cut; through a sea mist at either end the page reloads into the other
  map with the player handed across (car, paint, damage, speed, health,
  armour, weapons, score, hour, weather; a star down, one stays one,
  units coming in off the bridge). Open from the start, both ways, on foot
  too; not mid-job. One wallet: cash, the shop's upgrades and CRED moved
  to `curbside.player`, made once from every map's save (cash added up;
  [progression.md](systems/progression.md) *One wallet*). 0.68.1, from the
  owner's "there shouldn't be roadblocks on the bridge... it should just
  keep going": no barrier at a linked end, both causeways run on 250 m
  past the crossing (the camera sees 132 m at most), mid-job the mist
  turns you round, no police roadblocks on the bridge. The owner's calls:
  the reload feels perfect, the 140 m mist is right, 1★ stays 1★, CRED and
  perks are kept across maps, the first unit off the bridge is fine, the
  welcome sign over the mist is fine, two tabs (last save wins the wallet)
  noted.
- **0.69.0 / 0.70.0, Northridge** (2026-12-10), the owner's third map
  ([NORTHRIDGE.md](NORTHRIDGE.md), [systems/northridge.md](systems/northridge.md)):
  0.69.0 behind `?world=northridge`: the valley, a code-drawn mountain
  ring, about 20k trees and 14k undergrowth, loose gravel and dirt
  (grip, dust, ruts, mud in the rain), country walkers. 0.70.0: forest.glb
  (§17 priorities 1–7) loaded on country maps only, stand-ins if it
  fails; the town's look, welcome sign, line bank, pickup-heavy traffic,
  scenes, ambience and radar; Mavis's starter content; NORTHRIDGE on the
  title; Low Key's east causeway linked to the south pass, both ways,
  grey-green mountain fog. Build, iPhone 852×393: spawn 35 calls, boot
  8.3 s, heap 60 MB (Low Key 40, 6.1 s, 42 MB; City 49, 8.7 s,
  64–68 MB). The owner: the dark forest floor is fine, AI grip off the
  tarmac equals the player's (same code path), the heap is fine.
- **0.70.1, the D3D load failure** (2026-12-10), from the owner's "a lot
  of issues loading the game now" (Chrome on Windows, an RTX 5070 laptop,
  ANGLE on Direct3D 11; first seen in 0.69.0): shaders failed to link with
  empty logs and the GL context was lost at boot, every load, on Low Key.
  0.69.0 had put Northridge's `countryRoad` (with `islandGrass` and
  `asphaltAt` inside) into every map's paving shader, called from two
  places, which Direct3D inlines in full. Now it's behind `COUNTRY_ROADS`
  (maps with country roads only) with one call, and Northridge's ground
  draws the forest floor and the grass from one place each. The City, Low
  Key and the forest render pixel for pixel as before.
- **0.71.0, straight in** (2026-12-10), the owner's answers: MY MAPS on
  the title from the first play; a map picked on the title or in MY MAPS
  reloads straight into a run (`curbside.playOnLoad`); OBSERVE's line names
  the map's place ([ui.md](systems/ui.md) *The title's map picks*). The
  smoke test's page loads got two minutes: CI's 852×393 job had timed out
  loading Northridge since 0.69.0 (the deploy runs only the unit tests).
- **0.72.0, W3-C street scenes** (2026-12-10): a QUIET PLEASE march,
  roadworks with shuttle lights and cones, bin day with the lorry's TIP as
  Borrowed Blues' fourth tool, and parcel vans (PORCH PIRATE); City only
  ([city-scenes.md](systems/city-scenes.md) *Street scenes*; models asked
  for in [BLENDER_TODO.md](BLENDER_TODO.md) §18). 47–51 calls downtown
  with a scene, 0.2–0.4 ms of JS.
- **0.73.0, Northridge wildlife and snow** (2026-12-10; stage 5,
  [wildlife.md](systems/wildlife.md)): deer, elk, moose, bear, raccoon,
  rabbit, crows and an owl, out of view 68–112 m off, at most 22; they
  graze, cross roads single file, freeze in headlights, flee, and a hit
  knocks one down to get up and run (the `animal` event is never a
  crime). Drawn in an existing prop batch: no new call. Snow showers about
  a third of Northridge's showers: flakes in the rain's draw, a cover that
  builds in ~30 s and melts in ~2 min (ground, roads as slush, props'
  up faces, crowns, roofs, the mountains' snow line down to ~6 m), grip
  0.82–0.66 for every car. Paving snow sits behind `COUNTRY_ROADS` (the
  0.70.1 Direct3D lesson). Northridge 35 calls at spawn, heap 60 MB.
- **0.74.0, Northridge picks** (2026-12-10; BLENDER_TODO §17 priorities
  9–10, [northridge.md](systems/northridge.md) *The owner's picks*): the
  other trees (cedar, fir_tall, snag, aspen, pine and spruce stands) in the
  scatter; six country vehicles (logging truck, wagon, RV, snowplough, ATV,
  snowmobile), built only on country maps and fetched on demand elsewhere
  (City and Low Key calls unchanged, ~0.9 MB more heap); the picks placed
  by `tools/maps/northridge.py` on their own random stream (tunnel, mine,
  lookout, overlook, drive-in, lodge and lift, covered bridge over a gorge
  with its own depth, quarry, carving sign) and alive (the drive-in's film,
  Bigfoot on 35% of dusks for a SIGHTING, the plough in snow, hunters in
  season 3 days in 5, water-bombers 40% of flyovers); valley fog at dawn
  inside the Northridge-only shader code. Also the forest's canopy cut
  dithers the crowns over the player instead of drawing them in (the owner
  saw trees shrink and grow near them) and the height cap is against the
  lowest camera on foot, not the live one. The owner confirmed the 0.70.1
  Direct3D fix on their Windows computer and phone.

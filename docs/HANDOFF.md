# Handoff

Where things stand and what's open, for whoever picks this up next (a
person or a fresh Claude session). Keep it short: when an item ships, move
its notes to [HISTORY.md](HISTORY.md) and drop it here. How each system works
is in [`docs/systems/`](systems/) (index in the README); per-release notes in
`src/core/changelog.ts`.

## Where it is (2026-12-09)

- **Live:** **0.57.0** at https://deeek.org/curbside/, deployed by
  `.github/workflows/pages.yml` on every push to `main` (tests → build with
  `CURBSIDE_BASE=/curbside/` → deploy). The `github-pages` environment may
  ask for approval on the Actions run ("Review deployments").
- **Domain:** `deeek.org` is the custom domain of the user site
  `pydron-bot/pydron-bot.github.io` (the hub page); project repos with Pages
  on that account appear at `deeek.org/<repo>/`. Don't set a custom domain
  on this repo; it inherits.
- **Branches:** `main` is the shipped game. Work goes on a branch (`ci.yml`
  checks it: tests, types, GLB contracts, smoke test) and merges to `main` to
  deploy. Old stream branches are kept on GitHub; everything shipped is in
  `main`'s history.
- **Low Key (0.37.0):** the owner's second
  map, an island town on curved roads ([LOW_KEY.md](LOW_KEY.md),
  [low-key.md](systems/low-key.md)). Stage 1 is in: free roam, the title
  choice, Settings → View (Top-down / Angled, replacing `?view=tilt` as
  the way in), water (cars sink, you swim back). Stage 2 is in too:
  traffic drives the curved roads, with lights at the crossroads. Then
  the police route on the graph (roadblocks and the radar line too),
  traffic pulls over for sirens, and swim too far out and a shark gets
  you. Since: weapon pickups, ramps (a pier jump), a respray booth, people
  on the sidewalks and power lines (0.38.0); the beach's water (swash,
  breakers, wet sand) and the §16 models in (0.39.0). 0.40.1 fixes the
  owner's water reports: standing on pier decks, solid boats, swim
  strokes for footsteps, pigeons kept off the sea. 0.41.0: the seaside
  (surf and gull cries), gulls round the piers, barriers closing the
  causeways, rings round the buoys. **Ask the owner** how the surf and
  gulls sound on the phone. 0.43.0 (both maps): a police station and a
  fire station that every unit and fire truck drives out of, their
  cruisers and engines parked in the bays, the island's fire trucks on
  ([HISTORY.md](HISTORY.md) *Since 0.29.0*); props cast full shadows,
  rain dims the sun. **Ask the owner** whether the slower response (units
  from the station, not round the corner) feels right; roadblocks, the
  helicopter and the scenes' police still appear near the player.
  **0.45.0** ([HISTORY.md](HISTORY.md)): the city's scenes on the island
  (`Scene.island`), zebra crossings with kerb waits, the seaside (anglers,
  beachgoers, boats under way), and the paving no longer hiding the ring
  and tyre marks. **Ask the owner** how busy the island feels on the phone
  (pavements, beach, water), whether the crossings hold traffic up too
  much, and whether the island's size feels right. The two kerb queries
  are folded into one (world/kerbside.ts, 0.52.0). **0.45.1**: the
  island's ground writes no depth (the iPhone's grass flicker and the
  ring in junctions; SwiftShader never showed either, so **ask the owner**
  to confirm on the phone), traffic turns round at the causeway barriers,
  fire trucks drive home to the station.
  **0.46.0** ([HISTORY.md](HISTORY.md)): Low Key's people (roster, barks,
  hospital, talk-to, memory; [LOW_KEY.md](LOW_KEY.md) *The people of Low
  Key*, [low-key.md](systems/low-key.md)). Gamepad picks talk choices since 0.52.0. **Ask the owner** how the talk panel feels on the phone
  and whether barks are too chatty. **0.47.0** (branch
  `claude/city-roster` until it merges): The City gets the same: about
  3,000 named people from its buildings and awnings (flats, hotel guests,
  shops, offices, yards, the stations, the hospital), barks and talk-to in
  the city's own voice, memory in the city's save
  ([city-people.md](systems/city-people.md)); a dodge now reaches both
  Reactions (`dodged`) and the barks (`onDodge`), and barks avoid a
  line someone just said. **Ask the owner** how the city's pavements read
  with names and bubbles on the phone. **0.48.0** (branch
  `claude/pull-out`, on top of 0.47.0): the owner's NPC actions, both maps
  ([npc-actions.md](systems/npc-actions.md)): road-ragers and people with
  a grudge drag you out of your car (and may take it), fans help you up,
  tip you off about police and won't call you in, foes grass and kick
  your parked car in, family wade into fights, pickpockets. **Ask the
  owner** whether drags come too often at the lights, and how the
  pickpocket reads on the phone. **0.49.0** (branch
  `claude/city-stations`): the City's police station and hospital are
  buildings as on Low Key (white walls, blue or red band, lettered canopy,
  cruisers and ambulances nose-in in a forecourt, roof marks), and
  ambulances pull out of the hospital and drive back in on both maps
  ([city-stations.md](systems/city-stations.md)), live. **0.50.0** (branch
  `claude/npc-acts-2`): more NPC actions, both maps
  ([npc-actions.md](systems/npc-actions.md) *More of the same*): waves,
  cheers and tuts at stunts, a fan's gift of cash, a tow call on your
  parked car, and payback from someone you put in hospital (their family
  piling in), live. **Ask the owner** whether the gifts and waves come too
  often. **0.51.0** (branch `claude/npc-acts-3`): a fan asks for a lift
  home (a progress mode like the taxi, any car, both maps), and while
  you're wanted a foe points you out to the police and a fan sends them
  the wrong way ([npc-actions.md](systems/npc-actions.md)); the bark key
  widened to 6 bits. **Ask the owner** whether lifts come too often (every
  70–150 s with a fan about) and pay enough. The City's buildings
  changing resets City memory once. **Ask the owner** whether the
  ambulance should come from the hospital even for far calls (now only
  within 260 m). **0.52.0** (branch `claude/fold-low-key-rest`): the
  other session's `claude/low-key-rest` folded in (a busier island,
  boats at the marina, races to a finish line and RACE CRASHER, tows from
  car parks, hospital visits on both maps, islander looks, lane changes
  and indicators, food carts, pigeons, grass), with its grudge calls and
  fans-never-call dropped for the townsfolk acts that already do both;
  and a welcome sign the first time a run starts on Low Key
  ([low-key.md](systems/low-key.md) *Welcome sign*). **Ask the owner**
  how the sign reads on the phone and whether 4 s is long enough.
  **0.53.0** (branch `claude/npc-memory`), from the owner's "I shot at
  one, they ran away, stopped, I talked to them and it was like nothing
  happened": being shot at (hit or miss), punched or caught close to
  gunfire now counts in memory, and leaves them afraid for a few minutes
  (they bolt when you come near, won't stop to talk, do nothing friendly;
  [low-key.md](systems/low-key.md) *Memory*). **Ask the owner** whether
  5 minutes of fear is right, and what else people forget.
  **0.54.0** (branch `claude/lived-in`), from the owner's "small shrubs or
  foliage other than trees and grass, other random items that make the
  area feel lived in": sixteen small models (shrubs, hedges, palmettos,
  agaves, pots, bin bags, boxes, pallets, flamingos, coolers, surfboards,
  kayaks, lawn chairs, lobster traps, bikes) placed through both maps'
  parks, plazas, shopfronts, alleys, yards, shops, marina, beach and
  verges, in the street family (no draw added; [world.md](systems/world.md)
  *Lived-in clutter*). Then, from "mail boxes, street signs, lawn
  ornaments": stop signs at junctions without lights and street-name posts
  at those with (both maps), and on Low Key a mailbox at most homes,
  gnomes, bird baths, wishing wells and FOR SALE signs. Also fixed from an
  owner's screenshot: a pile of identical parked cars in front of a Low
  Key shop. Map parking spots inside a lot's building box are dropped
  (`lowKey.ts`), and `Population` now tracks which car holds which spot,
  so a refill no longer parks a copy on a spot whose car was shoved off
  it. **Ask the owner** whether it's too much or too little anywhere, and
  what else a street of theirs would have.
  **0.55.0** (branch `claude/lowkey-polish`), from "roofs, sidings and
  windows" and "the dialog system ... seems repetitive": Low Key's
  buildings get hip roofs, shingle courses and tin seams with ridge caps,
  solar panels, flat roofs with parapets, AC units and skylights (and the
  hospital's helipad), lap / board-and-batten / shingle siding with trim
  and lattice, framed windows with sills, bars, shutters, blinds and
  curtains (all in the shaders, the units in the walls' batch: no draw
  added; [low-key.md](systems/low-key.md) *Drawing*). Dialogue: what the
  player heard lately is remembered across conversations and barks
  (`game/lineMemory.ts`), about 300 new lines for the most-heard cues,
  and people pass on the town's news, real things that just happened and
  where (`game/townNews.ts`, [low-key.md](systems/low-key.md) *Town
  news*). **Ask the owner** whether the gossip comes up too often (45% of
  small talk, 40% of chat while there's news) and whether the island
  still sounds repetitive anywhere in particular.
  **0.56.0** (branch `claude/talk-choices`), from "it's the player's
  inquiries which feel repetitive the most": the talk panel's seven
  choices keep their places but the player's words for them vary by who
  they're talking to, the hour, how they were greeted and what's going
  round, with follow-ups once asked, a news question, and what the player
  said shown above the answer (`game/playerLines.ts`,
  [low-key.md](systems/low-key.md) *Talk-to*). **Ask the owner** whether
  the changing labels are easy enough to find (positions and keys never
  move) and whether anything the player says sounds off.
  **0.57.0** (branch `claude/water-arrest`), from the owner's reports:
  a police search area (a circle on the radar round the last sighting;
  stars hold inside it and only fall outside it, unseen;
  [heat.md](systems/heat.md)), patrol cars and police chases near a
  wanted player join in ([city-incidents.md](systems/city-incidents.md)),
  arrests in and after the water (wading band, officers out of a car
  that can't get nearer, a detour round walls), tows for abandoned cars
  anywhere and big vehicles ([city-scenes.md](systems/city-scenes.md)),
  six new junk props ([world.md](systems/world.md)), City lawns and leafy
  tree crowns ([look.md](systems/look.md)). The map editor is City-only
  (it edits the block grid; Low Key's curved roads and lots aren't
  blocks), so TEST → MAP EDITOR is hidden on Low Key. **Ask the owner**
  whether the search circle feels the right size (70–170 m by stars),
  whether tows are now too frequent, and how the grass and trees look on
  the phone.
  **0.57.1** (branch `claude/lowkey-no-city-content`): Low Key ran the
  City's placed content at the City's coordinates (story jobs and their
  payphones, safehouse and shop, races, frenzies, packages, gang turf,
  exports, taxi fares, Chaos Run), much of it in the sea. Now
  `ProgressDeps.placedContent` is false there: only lifts, Borrowed Blues
  and deliveries run, and the area card shows no turf. The title's extras
  and OBSERVE are open from the start, and PROGRESS has no completion ring.
  (The tow yard there is fixed in stage 3.) This is the stopgap before the **map format overhaul** (the
  owner's whole-map files: Low Key from a file, one map engine with
  bridges and overpasses, content as map data with a starter set for Low
  Key, a graph map editor, The City converted, player maps; plan agreed
  with the owner 2026-12-09: [MAP_FORMAT.md](MAP_FORMAT.md)).
  **0.58.0** (branch `claude/map-files`), stage 1: map files
  ([map-files.md](systems/map-files.md)); Low Key boots from
  `maps/lowkey.json`, written from the generator. **0.59.0**, stage 2: one
  map engine. Worlds are chosen by id (`mapChoice.ts` WORLDS; `?world=testlake`
  is a hidden hand-laid test town, `tools/maps/testlake.py`); land, sand and
  water shapes (lakes); named area outlines (`world/areas.ts`); the radar,
  teleport map and observe camera cover the map's bounds
  (`world/worldBounds.ts`); graph spawns on the nearest lane; one-way,
  closed and pedestrian roads, stop junctions, `major` roads, `barrier`
  dead ends (the causeways are data now). The graph hooks are installed in
  `game/graphWorldHooks.ts`. **0.61.0**, stage 2b:
  bridges and overpasses, edges with a `deck`
  ([decks.md](systems/decks.md)); the test lake has one of each.
  **0.62.0**, stage 3: content as data
  ([map-files.md](systems/map-files.md) *Content*). The City's story,
  payphones, frenzies, packages, races, gang and places are
  `maps/cityContent.json`; the tables are gone. Low Key has a starter set
  in its file (safehouse, a marina tow yard, 4 payphones, 3 small RICO
  jobs, 2 races, 4 frenzies, 10 packages); `placedContent` is gone and each
  mode runs where its content is (taxi fares and the Chaos Run on the grid
  only). **Ask the owner** about Low Key's starter set (where things are,
  RICO's three jobs) and whether sticky charges should be on Low Key's
  shelf from the start (no job puts them there). Open: Low Key has no gang
  turf or export bay; collect points aren't snapped (written in place).
  **0.63.0**, stage 4: the editor for map
  files ([map-editor.md](systems/map-editor.md)): TEST → MAP → MAP EDITOR
  on Low Key or the test lake, NEW MAP, roads, curves, shapes, areas,
  PLACE, races, CHECKS, PLAY ON (`?world=custom:<id>`, kept in
  `curbside.mapfile.<id>`). Low Key's file is the source now. Open: jobs,
  gangs and arcs edit as file text; no adding a station; VIEW IN 3D
  reloads. **0.65.0**, stage 5 (the City on the graph):
  The City plays from its map file (then `maps/city-graph.json`, now
  `maps/city.json`) on the map engine, drawn with the City's
  buildings and lot shaders ([map-files.md](systems/map-files.md) *The
  City's file*); the grid-only features run on any map's roads; same save
  key. The grid editor and VIEW IN 3D's live rebuild are gone (the graph
  editor edits the City). The grid's removal is on the branch
  `claude/grid-cleanup` (unreleased; see *Open work*). The City looks as on main (side by side at the same
  spots, day and night): junctions, crossings, stop lines, asphalt detail,
  lane arrows and words, night glints (map-files.md *City streets*); the
  buildings' plans, signs, roof boxes, umbrellas, food carts and their
  vendors, parked cars in the car parks; a main save carries over whole
  (City memory too). Different from main: which lanes get which arrow or
  word, where the 16 road works stand, bus stops (on the graph's lanes),
  the NEON MILE teleport's spot (the area's middle). On the build, heap
  after GC ~60 MB against main's 47 (the map engine's baked fields and
  textures, the paving, the City's file in the bundle); SwiftShader frame
  ~16% slower at 1280×720 (the paving is a second pass over the roads).
  The owner then saw the iPhone drop to 30 fps at times: on the iPhone
  profile the ground and paving shaded ~1.7 fragments a pixel (GPU +50%
  over 0.64.0). Branch `claude/iphone-perf` (unreleased): the paving
  draws first with the stencil and the ground fills only what it left,
  one fragment a pixel (City back to 0.64.0's GPU cost within ~8%, Low
  Key ~45% cheaper than before), and ~10 draw calls of empty batches gone
  ([look.md](systems/look.md) *Ground and paving*). **Ask the owner**
  to run Diagnostics → GPU BREAKDOWN downtown at night on the phone
  (ground and roads should be well under half the frame) and say whether
  the 30 fps dips are gone.
  **0.66.0**, stage 6: MY MAPS
  on the title ([ui.md](systems/ui.md) *MY MAPS*): the maps kept on this
  device with PLAY, RENAME, EXPORT (a phone shares the file), DELETE (its
  progress kept or deleted too) and IMPORT (a file picked, or dropped on
  a desktop; the reader's reasons listed; a taken id replaced or kept
  both), on the phone too, MAP EDITOR from it on a desktop. The owner
  answered: taxi fares and the Chaos Run count toward each map's own 100%
  wherever they run (Low Key, the test lake, player maps), and PROGRESS
  lists what counts on this map ([progression.md](systems/progression.md)
  *Completion per map*). **Ask the owner** whether MY MAPS should show
  before the cold open on the City (now: after it, or once a map is kept),
  and whether PLAY should go straight into a run after the reload (now: the
  map's title, so the first tap unlocks sound on iOS).
  **The crossing** (branch `claude/bridge-link`, unreleased, on 0.67.1),
  from the owner's "connect Low Key to the City via that bridge on the
  west" ([crossing.md](systems/crossing.md)): Low Key's west causeway and
  a new causeway off the City's east ring road (`j16_9`) are one bridge
  with a cut; a sea mist at each end, and through it the page reloads into
  the other map with the player handed across (car, paint, damage, speed,
  health, armour, weapons, score, hour, weather; stars a star down, one
  stays one, units coming in off the bridge). Open from the start, both
  ways, on foot too; not mid-job. One wallet: cash, the shop's upgrades
  and CRED moved to `curbside.player`, made once from every map's save
  (cash added up; [progression.md](systems/progression.md) *One wallet*).
  Low Key's bridges-out lines rewritten (the east bridge is still out).
  Since (branch `claude/bridge-endless`), from the owner's "there
  shouldn't be roadblocks on the bridge... it should just keep going": no
  barrier at a linked end; both causeways run on 250 m past the crossing
  (which stays where they ended), beyond anything the camera sees (132 m
  at most); mid-job the mist turns you round instead of a barrier; police
  roadblocks never go on the bridge. **Ask the owner** whether being
  turned back in the mist mid-job reads well.
  **Ask the owner** how long the reload feels on the phone, whether the
  mist bank (140 m) is the right length, whether 1★ should drop to 0,
  whether CRED should be shared (it is) or per map, and whether the first
  unit off the bridge (about a second after the mist lifts, ~30 m behind)
  is too soon.
- **0.36.1:** a try-out steep camera behind `?view=tilt` (`&pitch=`,
  `&fov=`; [effects-and-camera.md](systems/effects-and-camera.md)), from
  the owner's "what would it look like at a tilted angle, like a retro
  game I saw". Off by default. The owner liked 45°. **0.36.2** adds the
  see-through cut round the player (buildings, roofs, props;
  [effects-and-camera.md](systems/effects-and-camera.md)). **Ask the
  owner** how it feels on the phone (hole size, the dark floor inside it).
  Still open: things behind buildings away from the player stay hidden, and
  a turned (diagonal) view would need the controls and look-ahead turned
  with it. They also liked the
  reference's pixel-art look and saturated colours: a later step.
- **0.36.0:** people wait at the kerb to cross (their green at lights, a
  gap elsewhere, a reaction ripple stepping off), drivers wait for people
  in the road rather than pushing through, everyone pulls away from a
  green in a ripple, and the bold cross against a red when they're fed up
  ([world.md](systems/world.md) *People crossing*). Ported from the
  Cityscape demo. **Ask the owner** whether corners feel too crowded with
  people waiting, and whether the pull-away ripple slows traffic too much.
- **0.35.0:** city life, at
  the owner's request ("more pedestrian interactions, driver traits, random
  things happening"): driver traits, NPC road rage and breakdowns
  ([city-drivers.md](systems/city-drivers.md)); passers-by who chat, argue,
  jaywalk, jog, stare at their phones and react to the player
  ([city-pedestrians.md](systems/city-pedestrians.md)); a shoplifter, dog
  walkers and a runaway dog, and the W3-C delivery rush
  ([city-scenes.md](systems/city-scenes.md) *Street events*); and the owner's
  "PIT spins cars a bit too easily" (an off-centre shunt, a car stood at
  the lights, a light lean or a one-tap flick no longer spin:
  [driving-and-combat.md](systems/driving-and-combat.md) *PIT*). Built as three
  streams, reviewed together and smoke-tested. **Ask the owner** how busy
  the pavements feel on the phone (chats every 4–10 s, an argument every
  30–70 s), and whether a faster car clipping a rear corner should still
  PIT.
- **0.34.0:** PIT manoeuvres, from a player's
  request ("the back wheels don't lose grip when you try a PIT"). A shove on
  a car's rear quarter knocks its tyres loose and it spins round; the player
  scores PIT MANOEUVRE, and the police PITs (from 3★) now land on the player
  ([driving-and-combat.md](systems/driving-and-combat.md) *PIT*). **Ask the
  owner** how it feels on the phone, and whether being PIT-ed at 3★ is fair.
- **0.33.0:** KEEP IT LOUD chapter 2, six story jobs (script and cast in
  [STORY.md](STORY.md)), with new mission-engine pieces: lines said mid-job
  on the scanner's subtitle, people who march at someone, convoys, timeout
  lines ([progression.md](systems/progression.md)). **Ask the owner** how
  it plays on the phone (the device pass below).
- **Earlier (0.29–0.32):** map editor round 3 and IMPORT
  ([W3D_MAP.md](W3D_MAP.md)); dappled tree shadows; Diagnostics tools for
  hunting iPhone slowness: GPU BREAKDOWN (0.31.0) and LOW POWER TESTS
  (0.32.0), plus a frame "tail" stat; the player's pose in bug reports
  (0.32.1), then a fix for getting up tilted after being thrown off a bike
  (0.32.2). 0.32.3 is housekeeping: the docs split into `docs/systems/`,
  looks and `__ub` entries registered where they're made
  ([main-loop.md](systems/main-loop.md)), and the map editor, TEST sheet,
  LOOK panel and changelog loaded on first open. **Ask the owner** whether the "lying flat while aiming" report
  is gone with 0.32.2, and what LOW POWER TESTS showed on the phone.

## Open work, in priority order

1. **Real-device pass on the iPhone 15 Pro** (the owner, ~1.5–2 h; steps in
   [BACKLOG.md](BACKLOG.md) `device-checklist`). Settings → Perf overlay on
   Full, play, then pause → DIAGNOSTICS → SHARE and send the report (it
   carries the play log). Nothing below has been seen on a real phone:
   - *Look:* lamp streaks and neon reflections, rooftop neon at 852×340,
     searchlights, steam, cloud-shadow darkness, sun glints, the 5-star edge
     glow, the VHS glitch on WASTED/BUSTED, tree sway, fountain spray, dawn
     mist, billboards, gull size, the LOOK panel's sliders in Safari, the
     cop's silver cap band at night.
   - *Controls and UI:* BOOM's spot on touch at 852×393 and 852×340 (on foot,
     in a car, left-handed); HOSE drag-to-aim; observe pinch/twist; the
     scanner's 11 px text; the Settings sheet at 852×340; SHARE within
     WASTED's 3 s; the home-screen icon and launch screen; TOUCH TUNING's
     `TUNE` line (the numbers to bake in).
   - *Play:* the cold open (STEAL THIS CAR over the bus); s4 fairness, s5
     grenades on touch, s6 pace; KEEP IT LOUD chapter 2 (0.33.0): OPEN
     MIC's pace (a pair of wardens every 25 s), LOUDEST CITY's convoy
     splitting at lights, Todd's lines on the scanner's subtitle, DONER's
     90 s; the Night Shift chapter 2's timers; CRED pacing; how the
     witnesses' delayed heat feels; RACE CRASHER, VAN NICKED, adopted crashes
     and DOMINO pay; whether bodies, dogs, umbrellas, phone screens, coins,
     cuffed suspects, the taser's wires, the stinger strip and a stuck charge
     read at phone scale.
   - *Audio:* every station, the title theme, chase music and stings (no
     person has heard them yet); levels on foot; an ambient chase's sirens.
   - *Performance:* two smoke clouds; the Neon Mile's night crowd; walking
     past shops (drum kits warm in play).
   - **Destruction test soak** (decides whether it goes on by default): 15+
     minutes on Auto graphics with DESTRUCTION (TEST) → AUTO, BLOW A WALL
     every minute or two, watching for a tier drop or creeping p99 as the
     phone warms; SHARE at the end. Then the owner decides. Full procedure
     and the first run's numbers: [destruction-test.md](systems/destruction-test.md).
2. **1.0.0** after the device pass (the owner's call).
3. **Tuning from real play:** medals and the 5-star escape, from the play
   logs the device pass sends back ([testing.md](systems/testing.md) has the
   harnesses and baselines).
4. **Waiting on the owner:**
   - A `look.json` from the LOOK panel: commit it as `src/render/look.json` as
     it is (a test checks it's canonical; if hand-edited, re-serialise with
     `serialiseLookFile(parseLookFile(...))`), bump the version, ship. A
     constant with no slider: add a spec to `LOOK_SPECS`, or to `SHADER_LOOK`
     with its `LK_*` macro (keep `uLook` within 16 floats).
   - Map editor: the frenzy limits (`frenzyLimits.ts`) and whether the
     rectangle rule (REMOVE refused for an L) suits.
   - A bigger city (W3-A): the decisions listed in [W3A_CITY.md](W3A_CITY.md).
   - Which W3-E ideas, if any ([V2_PLAN.md](V2_PLAN.md) *W3-E*).
   - Any backend for an online leaderboard (`online-leaderboard` in BACKLOG).
   - The Old Town race's leg 1 lands a ramp jump at a corner checkpoint: keep
     it as a feature?
5. **Next features (chosen, not started):** W3-C, four street scenes (QUIET
   PLEASE march, roadworks, bin day with a tipper for Borrowed Blues, delivery
   rush; [V2_PLAN.md](V2_PLAN.md)).
6. **Known gaps, low priority:** NO KERB, NO CURBSIDE's diggers are
   works-yellow pickups until there's a digger to drive (a GLB per
   [BLENDER_TODO.md](BLENDER_TODO.md) and a `VehicleArchetype`; swap
   `DIGGER` in `missionsData.ts`); a police car retired by the police system
   takes its sticky charge with it; ambient police cars aren't on the radar;
   the scooter stands in for a motorcycle; a tow can clip a neighbour in a
   tight car park; thrown props don't start scuffles; no busker music or
   visible bags; no scaffolding, work van or water barriers; later audio
   ideas (`music-radio-life`, `music-recorded`, `police-chatter`).

## Working conventions

- Big features as **streams in separate git worktrees** (`git worktree add
  ../cs-<name> -b <branch>`, `ln -s ../curbside/node_modules`), one owner per
  file area, `main.ts` edits kept to wiring; then an independent
  review-and-fix pass, then merge and the smoke test. At most three streams
  at once on a 4-core machine (the smoke test is CPU-bound); give each its
  own smoke port and scratch dir (`smoke.mjs` starts `vite preview` with its
  output ignored, so a taken port silently tests another stream's build).
  GitHub CI, uncontended, is the arbiter before `main`.
- **Hotspots** (keep edits small, expect merge conflicts): `src/main.ts`
  (register looks and `__ub` entries at the construction site, per
  [main-loop.md](systems/main-loop.md)),
  `core/events.ts`, `game/cityLife.ts` (one `add` line per scene),
  `audio/gameAudio.ts`, `game/population.ts`, `systems/crowd.ts`,
  `core/changelog.ts`.
- **Headless WebGL:** `chromium.launch({ args: ['--use-gl=angle',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })`. SwiftShader
  runs at ~1 fps: drive tests through `window.__ub` (`startGame()`,
  `fastForward(seconds)`) and judge draw calls and correctness, not fps.
- Kill dev servers by PID: `pkill -f "vite --port …"` matches the calling
  shell's own command line and kills it.

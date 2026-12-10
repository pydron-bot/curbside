# Low Key (the island map)

The island map and the road graph it runs on. Design, stages and the
grid's reach: [../LOW_KEY.md](../LOW_KEY.md).

- **World choice** (`world/mapChoice.ts`): `WORLD` is fixed at boot from
  `?world=lowkey|city` (remembered) or the stored `curbside.world`
  (`CURBSIDE_WORLD` under Node). `ISLAND` switches the island in. Shaders
  are built from it (the lamp light below), so switching reloads the page
  (`switchWorld`). `custom:<id>` is a player's map kept on this device
  (`worldEntry`, `world/worldMap.ts`; [map-editor.md](map-editor.md)).
- **Road graph** (`world/roadGraph.ts`, tested in `tests/roadGraph.test.ts`):
  junction nodes joined by edges whose centrelines are centripetal
  Catmull–Rom curves through control points, sampled every 2 m. Lanes are
  directed edges (`lane = edge * 2 + back`); `lanePose` gives a point and
  heading at any distance along a lane, offset across it; junction discs
  (`node.radius`) are where lanes start and end, and `turnPose` is the
  curve through a junction from one lane to the next (a quadratic Bézier on
  the lanes' tangents). `turnKind` names turns by angle; `chooseNext`
  wanders (mostly straight on), `stepToward`/`distancesTo` route (Dijkstra,
  cached per goal). `nearest`/`onRoad` answer "where am I" from a spatial
  hash of the centreline segments. No allocation in the per-step queries.
- **From a map file** (0.58.0): the game plays `maps/lowkey.json`
  (`buildIslandWorld(lowKeyMap())`); the generator below wrote it, and
  `finishIsland` (lamp heads, collision, road ends, bounds) is shared by
  both. Format and loading: [map-files.md](map-files.md).
- **Content** (stage 3): the file's `content` is the starter set: the
  safehouse on the pavement up from the spawn, a tow yard at the marina
  kerb, payphones at the Palm Motel, the Strip, the marina and Seagrape,
  RICO's three jobs (SHORE LEAVE, HOT WHEELS, NOISE COMPLAINT), two races
  (NORTH SHORE RUN, SEAGRAPE LOOP), four frenzies and ten packages (yards,
  the lighthouse, the boathouse). Snapped onto the roads at load
  (world/contentSnap.ts); no gang turf, export bay, taxi fares or Chaos Run.
- **The island** (`world/lowKey.ts`, tested in `tests/lowKey.test.ts`): a
  curvilinear frame along a curving spine (`s` along, `t` to its left).
  The coast is the spine offset by smooth half-widths with noise, rounded
  into caps at the ends; the beach is a band along the south-west shore.
  Roads: the boulevard down the spine (24 m, a 4 m planted median, two
  lanes each way), a street either side, cross streets (some lined up into
  crossroads with lights), loops round both tips, and a causeway off each
  end over the water (the far nodes are `barrier` dead ends; the west
  one links to the City, the east one to Northridge, the crossing:
  [crossing.md](crossing.md); a barrier end with no shipped link gets
  `roadEnds`, a solid line across it, drawn as jersey barriers with
  flashing barrels in front, islandDressing.ts). Lots are offered along every road side and kept if they're on
  land, off the sand, clear of every road and every other lot (oriented
  boxes, separating axes): shops behind car parks on the boulevard, a
  motel, houses and trailers with driveways on the streets, a boathouse at
  the marina, a lighthouse on the south-east point. Piers off the north
  shore, the beach's fishing piers, the marina's slips, boats. Palms and
  twin lamps down the median, lamps down one side of every road, hydrants,
  bins, mailboxes and benches, and trees and palms over the open ground.
- **Land and sand fields** (`world/islandField.ts`): the coast and the beach
  rasterised on a 2 m grid and turned into signed distances (exact EDT);
  `landAt`/`coastDistance` for the sim, a half-float texture for the ground.
- **Lamps anywhere** (`world/lampField.ts`): the island's lamp heads in a
  table of 12 m cells, the 8 nearest that reach each cell. On the island
  `ubStreetLight` (render/shaderLib.ts) reads it from `uLampGrid` instead of
  walking the city's lattice, and `lampsNear` reads it on the CPU. The city
  compiles the lattice as before. A lamp post a car knocks down
  (`systems/poles.ts`, [world.md](world.md) *Poles*) is put out by uniform
  (`uOutLamps`), not by rewriting the table.
- **Collision**: a `Rect` can carry an `obb` (a rotated box inside its
  bounds); `StaticGrid` meets the box (`circleVsObbInto`). The island's
  buildings use it.
- **Drawing** (`render/island/`, built by `Look` when given the island):
  `islandGround.ts` (grass, sand, the sea shallow to deep; it writes no
  depth: on the iPhone one quad's depth is centimetres out, enough for the
  grass to break through the paving 8 mm up; drawn after the paving, only
  where the paving left the stencil clear, so each pixel is shaded once:
  [look.md](look.md) *Ground and paving*; a 6 km plane so
  the sea meets the sky; see *Beach water* below; well inland, past the
  waves' and the sand's reach, it skips the shore's work), `islandPaving.ts` (every
  road, junction, sidewalk, car park and driveway in one mesh: markings
  painted from road coordinates: lanes, stop lines and the crossings'
  zebras; a straight road is just its two ends' rows of vertices), `islandBuildings.ts` (instanced boxes with
  facades painted per kind, gable and hip roofs, neon signs from a canvas atlas,
  piers, the lighthouse's beam; see *Buildings* below), `sky.ts` (a dome following
  the camera: sunset band, sun and moon, stars, clouds; its horizon is the
  fog's colour; not drawn when every corner of the view looks down at the
  ground, as play's camera does: it's a full-screen pass). About seven
  draws for the whole island's scenery.
- **Buildings** (islandBuildings.ts, 0.55.0), all painted in the shaders
  from each box's local coordinates: houses' pitched roofs are gables or
  (45%, `aBox.z` the inset) hips, the ridge pulled in by the vertex shader
  and the ends leaning at the sides' pitch; tin seams or staggered shingle
  courses, ridge and hip caps, a light drip edge, solar panels on 22% of
  fronts (`aBox.w`). Flat roofs: a pale membrane with seams and patches,
  the parapet's coping in the walls' paint and its shadow, the hospital's
  helipad; AC units (louvred, a turning fan), vent pipes and skylights on
  the back half (`rooftop()`, KIND unit / skylight, in the walls' batch).
  Walls: houses in lap siding, board and batten or shingles, with corner
  boards, a frieze, the eaves' shade and lattice over the crawl space, a
  door in one of five Keys colours; shops and the motel in stucco with a
  cornice, the motel's upper walkway railed; trailers corrugated. Windows
  (`addWindow`): a frame, sill and glazing bars in the trim colour,
  shutters on half the houses, glass that reflects the sky brighter up the
  pane with a glint, blinds in a third; lit at night warm or TV blue,
  curtains drawn to the sides in some.
- **Junctions** (islandPaving.ts) are the convex hull of where the arriving
  roads end, over a hull of their sidewalks: the corners come out cut
  across, like a kerb's radius, not round like a roundabout.
- **Shop signs** lie on the roof's front half, leant 26° back toward the
  camera (turned half round where that reads upright), so names read from
  overhead and from the angled view: a cream board with the name in its
  colour by day, a dark one with the name in neon at night.
- **Areas** (`LOW_KEY_AREAS`, `lowKeyAreaOf` in lowKey.ts, via
  `useAreas` in districts.ts): THE STRIP, SEAGRAPE (the west end), SUNSET
  BEACH, THE MARINA, LIGHTHOUSE POINT, in the city's five District slots,
  so the area card, the scanner and the captions name them.
- **Radar** (`ui/islandMap.ts` through `useMapPainter` in cityMap.ts): the
  sea, the island, the sand, roads traced along their curves, car parks,
  buildings and piers, painted once.
- **Water** (`world/islandWater.ts`, `systems/water.ts`, tested in
  `tests/water.test.ts`): `wet(x, z)` is past the shoreline by 0.8 m, off
  a road over the water's carriageway (the causeways) and the pier decks; `deep(x, z)` the same
  past 6 m (`CAR_DEPTH`): cars drive through the shallows. A car whose
  middle runs into deep water (not flying over it) splashes (`splash` event: sound), slows
  hard, is out of play (no AI, not enterable), its driver bails out at
  0.6 s, it sinks over 5 s and is retired. On foot in the shallows (the
  first 2 m out from the shore, `WADE_OUT`; `swimsAt`) the player wades:
  slower (`WADE`), but can aim, shoot, punch and be cuffed. Further out
  the player swims (`SWIM`, under their control, slower than walking; facing the way
  they swim, no aiming, shooting or punching) drawn 1.2 m down so the sea
  hides all but the head and shoulders (`PeoplePose` `swimDepth`, eased);
  rings spread round swimmers and sinking cars (`render/island/ripples.ts`,
  glows). Swimming sounds strokes in place of footsteps (`AudioFrame.swimming`,
  `sfx.swimStroke`). On a pier's deck (`water.deck`) the player stands
  `DECK_TOP` (0.75 m) up, the marker ring with them (`PeoplePose` `standY`,
  eased, quicker up than down); the crowd and cars still sit at 0 there.
  No tyre marks on the water (`useWetGround`, fxDriving.ts).
- **The shark** (`systems/shark.ts`, tested in `tests/shark.test.ts`):
  `water.offshore(x, z)` is the distance to the nearest place to climb out
  (the coast, a causeway's road, a pier deck). Past 45 m a menace builds
  (0.12/s, +0.01/s per metre further); at 0.15 a fin shows 16 m off and
  circles, tightening to 6 m; at 1 it charges (13 m/s) and bites: the
  player dies (`shark` event: HUD notice, sound). Back inside 37 m the
  menace ebbs (0.3/s) and it swims off. Drawn as a contact shadow under
  the surface (what the overhead camera sees), island.glb's `shark` just
  under the water so only the fin and the tail's tip break it (two draws,
  the tail wagging on its bone, faster on the charge; parked underwater
  when idle so the warm-up compiles it; a code-built fin until the file's
  in; `render/island/sharkFin.ts`) and a wake ring. In god mode a current
  past 120 m still carries a swimmer back. Over the last 6 m of a charge it
  rears up out of the water (0.7 m, nose up 0.42 rad) with its jaws opening
  on island.glb's `jaw` bone (lower jaw and teeth; a gullet and upper teeth
  under the snout), and snaps them shut at the bite as it sinks back
  (`Shark.gap`, `Shark.chomp`).
- **Map choice and save**: the title has a LOW KEY / THE CITY entry
  (`switchWorld`, a reload). Low Key saves under `curbside.save.lowkey`,
  and doesn't inherit the city's legacy best.
- **Welcome sign** (`ui/welcomeSign.ts`, `welcomeSign.css`): the first
  PLAY on the island each page load (`startGame`), a sunset board slams in
  over the road under the pause button: WELCOME TO / LOW KEY in the
  wordmark's slanted black type with a turquoise neon tube behind, a
  striped sun going down into the sea, palms in silhouette, the tagline
  and a POP. plate with the roster's head count. It holds 4.2 s, then
  drifts up and fades; no input, play scene only, a plain fade with
  reduced motion. `__ub.welcomeSign`.
- **main.ts**: `lowKey` (world/islandWorld.ts) stands in for the city,
  pickups, ramps and dressing; the spawn and parked cars are the island's.
- **Stations** (`takeStations` in lowKey.ts, after the lots, with no
  draws from the seed's stream so nothing else moves): the shop (15 m+
  wide, with a car park) nearest 130 m east of the spawn becomes the
  police station (`police` lot: white walls, a blue band, glass doors,
  the POLICE sign board in the shop-sign shuffle's place, `police_sign` on
  the wall; three cruiser bays nose-in in its lot), the north-side shop
  nearest 110 m west the fire station (`fire` lot, shrunk to the
  13 × 11 m firehouse at the back of its lot, drawn by the `fire_station`
  model, not the code-drawn walls; two engine bays on the apron). Their
  doors are on the pavement in front (`island.police`, `island.fire`), the
  kerbside parked cars kept out of their bays. Units and fire trucks leave
  from them as in the city ([heat.md](heat.md),
  [city-scenes.md](city-scenes.md)); `CityLife.step(dt, only)` runs only the
  scenes marked `Scene.island` here (`main.ts` `islandScenes`;
  `?islandscenes=all` tries every one). The **hospital**
  is the shop nearest 300 m east of the spawn (`hospital` lot: white walls,
  a red band, the HOSPITAL sign, `island.hospital`): its doors on the
  pavement, the bay a call ends at on the road at the kerb before them
  (`bayX`, `bayZ`), two ambulances nose-in in its car park (`stationBays`'
  third argument). `City.hospital` hands it to `placeHospital`, so the
  medics' ambulances (scenes/medics.ts) take the knocked out there. An
  islander loaded into one (`Medics.admitted`) is admitted
  (`IslanderRoster.admit`): off the street for 6–30 game hours (half as long
  again if they were in within the last two days); `pickOut` skips them
  till `dischargeAt`. The hospital is a workplace (10–14 staff in teal
  scrubs: doctors, nurses, paramedics, orderlies). For `JUST_OUT` (6) game
  hours after discharge they come out near the hospital (`pickOut` counts it
  a haunt) and, the first time they see the player, say so (`discharged`
  barks; `hospitalBy` if the player put them there and they're not fond).
  **Visiting**: on foot within 3.5 m of the doors the action button says
  VISIT {NAME} (`IslandTalk.visitable`: the patient the player put there
  first, else whoever likes them best) and opens the talk panel with them
  in bed (`visit` / `visitGrudge` openings, `refuseTalk` if hostile; no
  threats; "· in hospital" after the title); the first visit of a stay is
  +10 (`DELTA.visit`). Walking 7 m off ends it.
- **Guards for an empty grid**: `placeSprayShops`, `placeStation` and
  `placeHospital` return the island's stand-ins when the city has no
  blocks; the pickup crates' instance colours exist even with no pickups.

- **Traffic** (`systems/laneDriver.ts`, `world/graphSignals.ts`, tested in
  `tests/laneDriver.test.ts`): `useLanes(laneHooks(graph, signals))` at
  boot makes systems/traffic.ts's `spawnAi`, `driveAi` and `rerouteAi`
  work on the graph, so Population's traffic (75% of the city's count),
  police placement and anything else that drives a driver use it
  unchanged. The route rides on the driver (`ai.lanes`: lane, distance
  along it or along the turn curve, which lane across, metres made). Each
  step the car is projected onto the route; it steers by pure pursuit for
  a point 7 m + 0.45 s ahead; its speed is the least of cruise (+3 m/s in a
  panic), the bend ahead (3.2 m/s² sideways), the turn coming up (straight
  on near cruise, corners at TURN_SPEED, braking at 3.5 m/s²), a red (or an
  amber it can stop for) and the car ahead (`clearDistance`). At a plain
  junction it waits at the line while someone's moving through it or
  coming along a main road (`major`: the boulevard; 5 s at most); a main
  road doesn't wait. Off a minor road at a `stop` junction it first comes
  to a full stop at the line. No overtaking on a one-way road.
  Stuck: backs out; shoved 14 m off: picks up the nearest lane; a
  causeway's barrier: stops with its nose 2.6 m short (by its body's
  reach, so a fire truck doesn't ram it), or queued 1.5 s behind
  someone there, and turns round where it stands (`turnAround`: legs at
  2.2 m/s on full lock, swinging toward the middle, forward until the
  nose nears the edge or barrier, back until the tail does, till it
  faces back down the road; then the lane the other way). Honks when the
  player holds it up; ordinary traffic drives by its driver's trait
  (pace, following, ambers, a late start, impatient honks, a wander, a
  speeder's pass: [city-drivers.md](city-drivers.md) *Driver traits*).
  Graph drivers run every step (no `holdAi` between
  LOD ticks). **Lights**: a signal junction's arms in two groups by axis,
  11 s green, 3 s amber, 1.5 s all-red, an offset per junction; stepped in
  `simulate` with the city's; a `traffic_signal_island` head over each
  signalled lane 1 m back from its stop line, facing the traffic (its
  lenses dark glass, `SURF.lens`), lit by glows on the lens, on its top
  and on the road (`render/island/signalGlows.ts`). A driver given a goal (`aimLanes`,
  pursuit's route mode) aims at the road the point is on (`nearest`
  within 40 m, re-aimed after 4 m) and takes `stepTowardPoint` at each
  junction: the shortest way to either end of that road or straight onto
  it, so a fire truck turns into the fire's street rather than passing
  the junction nearest it (inside a junction disc, or off the roads, it
  makes for a node with `stepToward`). The police follow the roads to you.
  **Getting round** (`overtake`): on two lanes each way, held behind
  something going under 60% of its pace within 16 m, a driver moves to the
  other lane if it's clear 9 m behind to 12 m past the gap (every 6 s at
  most, not within 22 m of either junction, where the crossings are). On a
  one-lane road, stopped 2.5 s behind something standing still mid-block
  (it stops 3.5 m further back there, room to pull out), not at a light or
  crossing, with 23 m of road past it, it pulls into the oncoming lane once
  that's clear 45 m ahead: eased over in 1.1 s, slow while swinging out,
  past it by 9 m, then back in; anything coming within 16 m sends it back
  at once. Not on a causeway (its dead end) or past a queue at the junction. Pulling over for a siren (`ai.yielding`, set by
  heat.ts): 2 m toward the kerb (kept on the road) at 3 m/s.
  **People**: a driver stops at the line while anyone on foot (the player
  too) is on its own arm's crossing or the one it'll leave the junction by,
  whatever the light (`crossingBusy`); already turning, it stops short of
  the exit's crossing. After a real stop it moves off after a beat of its
  own (the city's `goBeat`), so a queue pulls away from a green in a ripple.
- **Police roadblocks** (`systems/graphRoadblock.ts` through
  `useRoadblocks` in police.ts): the road ahead of the player followed
  straight on through junctions, 120-170 m out of view, clear of the
  junctions; cars across it.
- **Radar waypoint line** (`ui/graphRoute.ts` through `useRouter` in
  radarRoute.ts): onto the nearest road, the shortest way round the graph
  (`distancesTo` from both ends of the target's road), then in.

- **Pickups, ramps and the respray** (`world/islandExtras.ts`, tested in
  `tests/islandExtras.test.ts`): crates on the sidewalks (about one per
  70 m of road, 25 m apart, the city's odds via `pickKind`), on some pier
  ends, and a pistol, grenades and armour on the spawn's sidewalk. Six
  ramps and six kickers on straight stretches whichever way they run
  (an angled ramp's solid is a rotated box, `obb`), 120 m and 70 m apart,
  and one on the end of the longest pier at least 3 m wide: off it into
  the sea. The respray booth stands on the car park of the boulevard
  shop nearest 220 m west of the spawn (its sign becomes RESPRAY, the
  parked cars there go); its walls are rotated boxes (`obb`).
  `City.sprayShops` hands it to `placeSprayShops`, so heat.ts, the radar
  and the export garage see it. All of it draws through the landmarks
  family (`spray_booth`, `ramp`, `kicker` props).
- **People** (`systems/sidewalks.ts`, tested in `tests/sidewalks.test.ts`):
  `buildWalks` lays a polyline down each side of every road but the
  causeways, points every 6 m in the sidewalk's middle, junction to
  junction. `useWalks(walks, crossings)` in crowd.ts: a walker with `p.walk`
  heads for its walk's next point; pauses stop where they are;
  `resumeWalking` (after fleeing, fighting) snaps to the nearest walk point,
  facing on. Population's `spawnWalkers` puts a group on the sidewalk
  nearest a point in the spawn ring. The crowd is 1.05× the quality tier's (busier than the first 0.8, at the owner's ask).
- **People crossing** (`world/crosswalks.ts`, sidewalks.ts `linkCorners` /
  `chooseAtEnd`, crowd.ts `atCrossing`; tested in
  `tests/islandCrossings.test.ts`): a zebra over each arm of every junction
  of three or more roads, one at a bend (over its first arm), not on a
  causeway; an arm too short for one at each end (under 20 m between the
  discs) gets one at its busier end if there's 10 m, 2 m out from the disc, 3.2 m wide, the arm's stop line moved
  back behind it (`stopLineBack`): one table for the walkers, the drivers
  and the paving, so they agree. A junction's corners are the pavement
  between neighbouring arms (by angle); at a walk's end a walker goes on
  round the corner, or over its own arm or the corner's other one on that
  arm's crossing, never through the middle (where the straight line round a
  corner would cut over the road, the open side of a T on a bend, both walks
  are carried round it first). They wait at the kerb, each on their own line
  over: at lights on the green of the traffic alongside them
  (`GraphSignals.walkLeft`: the other group's) with more than 4 s of it left
  and nothing on or within 1.5 s of the crossing (a turner already swinging
  out of the junction counts at its full speed, and so does one indicating
  to turn in over it, `VehicleState.signal`, unless it's stopped to give
  way); elsewhere for a 4.5 s gap. Lane drivers indicate 30 m before a
  left or right turn and through it (`indicate` in laneDriver.ts; amber
  blinkers on that side's corners, `indicator` in trafficLook.ts).
  Then the city's reaction ripple, brisk pace, 1.9 m wide to drivers, and
  the bold fifth going against a red once fed up (crowd.ts's traits and
  rules, [world.md](world.md) *People crossing*). Over the boulevard's
  median it's two goes: a walker reaching the median with their green still
  on carries straight over, the rest wait on it (paved through there) for
  the other half's turn. A car bearing down: someone waiting steps back off
  the kerb, someone out on the crossing makes for the nearer kerb, someone on
  the sidewalk backs away from the road (not the city's leap sideways, which
  put them in the road); on a median, or just stepped off it, they stand
  still (they used to run back over the half they'd crossed). Over a 90 s soak at a
  busy signalled crossroads, a boulevard one and a plain one, nobody is
  struck, nobody stands in the junction, only the bold cross against the
  light; at the spawn's signalled junction the mean wait is about 12 s.
- **Islanders** (`game/islanders.ts`, tested in `tests/islanders.test.ts`;
  design in [../LOW_KEY.md](../LOW_KEY.md) *The people of Low Key*):
  `buildIslanders(island)` makes the town from the lots and the seed, the
  same people every game (seed 1337: 438; 277 locals, 141 tourists in the
  holiday-let houses and the motel, 20 city staff (`stranded`) bunking at
  the motel through the week rather than drive the bridge; 180 jobs). Each has a name, home
  lot, job lot, title and shift (five days in seven; the firehouse's 24-hour
  shift one in three), wake and sleep, a share of free time spent out, a
  temper, a body, an outfit (tourists louder, sun hats and bags; shop,
  motel and marina staff in their place's shirt on shift and on the way,
  `outfitAt`), and a height and build (a scale on the model's root). The
  island's own touches come from a stream of their own (`islandLooks`, so
  the roster doesn't move): sunglasses (45% of tourists, 20% of locals),
  visors, bucket hats and bandanas in place of most beanies, loud florals
  (pattern 5) on 30% of tourists, bucket hats on those who work the water.
  `whereAt(p, hour, day)` says home, work or out (who's out is steady per
  half-hour). `IslanderRoster` (main.ts `islanders`, on `__ub`) tracks who
  is on the street and the day count (`clock`). Population's
  `useRoster`: each island walker spawned is `pickOut`'s islander (out at
  this hour, not already on the street, likelier near their home or job;
  `CrowdPed.islander`), released when recycled; an anonymous day tripper
  only if nobody's out. `MaintainContext.hour` carries the clock. Nobody
  dies in Curbside (KO'd people get up), so `gone` is unused for now.
- **Barks** (`game/barks.ts`, `game/islandBarks.ts`, `ui/speechOverlay.ts`,
  words in `game/barkLines.ts`, cues in `game/barkTypes.ts`; tested in
  `tests/barks.test.ts`): islanders on the street say one-liners in a speech
  bubble over their head (their first name over the line). `IslandBarks`
  polls the islanders within 32 m four times a second (a `sim` frame
  system) and listens for the player's `shot` and `carjack`: hello the first
  time the player stops by someone on foot, smalltalk after (rain when it's
  raining), bumped, wanted, speeding past, admire (a flash car rolling up),
  nearMiss (Reactions reads crowd.ts `dodged`, shakes a fist and hands
  islanders on through `onDodge`, so the two never race), fleeing now and then, hurt on getting up with the player
  near, gunfire and carjack for the nearest two witnesses. `Barks` picks
  the line: fits the speaker (temper ×3, local or tourist, a job for
  `{place}` lines, the hour), never the line they said last, fills in
  `{first}`, `{job}`, `{place}`, `{time}`; what the street said lately is
  picked again only once most of the rest has been (`Barks.heard`, a
  `LineMemory`: next to nothing for the first half of the speaker's pool
  after it's heard, back to full by the whole pool). Limits: 3 bubbles, 0.7 s between
  any two (urgent cues skip it), 12 s before the same person speaks again;
  a knocked-down speaker is hushed. The overlay is a pool of 3 DOM bubbles
  moved by transform after the render (like the playtest labels), later
  ones stacked over earlier ones they'd overlap; nothing allocated in
  steady play, no draws. 625 lines; every kind of speaker has at least
  12 hellos and small talks to choose from at any hour, 10 of the other
  common cues (tests/townNews.test.ts).
- **Town news** (`game/townNews.ts`, words in `game/newsLines.ts`, tested
  in `tests/townNews.test.ts`; 0.55.0): `watchNews` notes explosions,
  shootings, carjackings, muggings, pickpockets, shark bites, cars into
  the sea, GREAT jumps, a knocked-out pedestrian hit by the player, an
  arrest and a chase of 3 stars or more (the last two where the player
  is), with the area as people say it ("the Strip", `areaName`). The same
  kind in the same area within 3 min is one story; 8 kept; a story is told
  for 20 min (`SHELF`) and at most 6 times (`TOLD_OUT`), newer ones
  likelier. Small talk passes one on 45% of the time (bubble lines of 80
  characters at most), and asked how it's going or what's good, an
  islander 40% of the time (one story a conversation): "Shots fired by
  the Strip a few minutes ago." Its own `LineMemory`. Both maps; nothing
  is noted during the title screen's demo.
- **Talk-to** (`game/talk.ts`, `game/islandTalk.ts`, `ui/talkPanel.ts`,
  words in `game/talkLines.ts`, cues in `game/talkTypes.ts`; tested in
  `tests/talk.test.ts`): on foot within 2.4 m of an islander (nearer than any
  car to get into), the action button talks: the prompt says TALK TO
  {NAME} (E / Y), the touch door button TALK (then BYE). The panel (fixed,
  bottom middle, over the touch layer) shows their name and title, their
  line, and seven choices (tap, click, or keys 1–7). The choices stay put
  but the player's words for them change (`game/playerLines.ts`, tested in
  `tests/playerLines.test.ts`): each conversation picks a wording per
  choice that suits the listener and the moment (`promptFits`: local or
  tourist, a job or none, the hour, the map, and `promptTags`: never met,
  met before, fond, a grudge, robbed before, a hospital bed, a story going
  round), specific ones three times likelier than plain, the player's
  recent ones held back by the same `LineMemory`; once picked, a choice
  moves on to a follow-up ("Who else?", "Have another $20"). A grudge's
  "Are we good?" is answered from `greetGrudge` (a line's `cue`), and the
  news wording ("Heard any news?") gets the story told for certain; once a
  story's told the news wording goes. What the player said shows small
  above the answer (`TalkTurn.said`). About 145 player lines; a button
  holds about 32 characters. The choices: how's it going, what's
  good here (tips naming real businesses, `{spot}`), who do you know (a
  real islander from the roster: family under the same roof, a coworker,
  or a neighbour, `acquaintance`), what do you do (`work`, or `idle` for
  the jobless), give $20 (`TIP`, greyed out when broke), hand over your
  cash, see you. Answers the player heard in other conversations lately
  come round again only once most of the rest have (one `LineMemory` for
  every conversation, IslandTalk's `shared`), and asked how it's going or
  what's good they may pass on the town's news. While it's open they stand facing the player (`pause`)
  and don't bark; it closes if either walks off (4.5 m), they go down or
  run, or the player gets in a car. A threat ends it by temper
  (`threatOutcome`: the nervous mostly pay, the grumpy mostly fight):
  cash handed over (`walletOf`: tourists carry more) and they run, they
  fight (fight mode whatever their street temper), or they run; any of
  them emits `mugging`, which heat treats as an assault (witnessed or
  called in like one). No line is said twice in one conversation. 448
  lines over 20 cues. On a pad, Y opens and closes it; the D-pad (or stick)
  moves a highlight over the choices, A picks, B says goodbye (menu commands,
  handed over in play by `FrontDoor.playNav`); D-pad down sets off no charges
  while talking.
- **Memory** (`game/islanderMemory.ts`, `game/islandMemoryHooks.ts`; tested
  in `tests/islanderMemory.test.ts`): each islander's attitude to the player
  (-100..100) and flags (talked, tipped, robbed, threatened, hurt, put in
  hospital, saw them at it, heard about it). Deeds (`DELTA`): first chat +5
  (later ones +2, once a day), tip +15, robbed -45, threatened -30,
  knocked down by the player -35 (`pedDown`, matched to the nearest
  downed islander), taken to hospital within 4 min of that -25, saw the
  player shoot or carjack -6 (the nearest 3, once per 20 s each). Since
  0.53.0 (tested in `tests/memoryHooks.test.ts`): shot at -40 and
  `F_THREATENED` (up and about within 2.5 m of a player's shot's line, out
  to 45 m, hit or miss; once per 15 s each), punched -20 and `F_HURT` (a
  landed punch's nearest within 2 m who isn't knocked down), and gunfire
  within 9 m a close call -12 for everyone there, not just the nearest 3.
  **Fear** (`IslandMemoryHooks.afraid`/`scare`, sim seconds, not saved):
  shot at, punched, knocked down or threatened in talk, 300 s (`FEAR`); a
  close call, 120 s. While afraid they bolt (`fleeing` bark) when the
  player comes within 12 m (IslandBarks `SHY_RANGE`), open a conversation
  with `scared` (one line, effect `flee`, no fan's gift), and do none of
  the townsfolk acts but grassing and pointing out (`Townsfolk.afraid`,
  townsfolkActs `calm`, drag-outs, lifts). The
  robbed, threatened, hurt and hospitalised's circle (family under the same
  roof, coworkers) takes 35% and `F_HEARD`. Attitudes ease toward 0 by 10 a
  game day (computed when read); flags stay. `mood`: hostile ≤ -50, cold ≤
  -15, warm ≥ 15, fan ≥ 50. Effects: the talk opening (`openingCue`:
  refuseTalk, which ends it, when hostile; greetGrudge, greetFond,
  greetAgain, greet); a threat to someone robbed before pays up at 45% of
  the odds (`complyAgain` lines); within 7 m (at most every 40 s) people who
  aren't neutral call out: fond, grudge, robbedBy, hospitalBy; the nervous
  back away from a grudge. (Someone hostile phoning the police on sight,
  and fans looking the other way at a crime, are the townsfolk's acts:
  [npc-actions.md](npc-actions.md).) Fans open a conversation with a gift
  of $10–60 once a game day (`gift` lines, `giftOf`). Saved in `SaveData.town` (sanitised on load):
  the remembered people, the day count and hospital discharges, under a
  roster signature so a changed roster drops them.
- **Power lines** (`world/islandPower.ts`, `render/island/powerLines.ts`):
  a pole every 32 m down the other side of each street from its lamps
  (`power_pole` street props, every fourth `power_pole_transformer`, each
  a 0.5 m solid), three wires per span from the model's insulators
  (`WIRES`) as crossed ribbons sagging 0.75 m: one mesh, one draw.
- **Set dressing** (`world/islandDressing.ts`, tested in
  `tests/islandDressing.test.ts`; the §16 models): a `pier_lamp` on the
  deck's edge at each lit pier's end; `buoy`s down both sides of the
  causeways (48 m apart, alternating) and off the long piers' ends,
  bobbing and rocking on the swell (propBatch.ts `FLOATING`: the buoy's
  vertex range, `uBob`, moved in the vertex shader);
  `beach_umbrella`s with a `beach_lounger` or two (knockable) and two
  `lifeguard_tower`s (a solid) on the beach's dry sand, looking out to
  sea; a third of the yard trees by houses and every other median palm
  become `flame_tree`s; `flag_string` pennants over the USED CARS lot;
  the signal heads; the boats as `boat_skiff` / `boat_cruiser` (a skiff
  or nothing where a cruiser's hull would hit a deck or another boat; each
  hull a solid box, so you swim and drive round it); the
  `lighthouse` (beam at its lantern, 19.8 m). Street props go in with the
  island's; the boats, towers and lighthouse are landmarks. island.glb
  (boats, buoy, shark) loads with props.glb on Low Key only
  (`WorldProps`' `extra`). New surfaces: `lamp_glow` / `lantern_glow` glow
  as lamps, `window_glow` lights warm at night (`SURF.window`).
- **Lived-in clutter** (`world/islandClutter.ts`): the yards (mailboxes,
  gnomes and the rest), shops, boathouses, beach, verges and the
  junctions' stop signs, last of the dressing; see
  [world.md](world.md) *Lived-in clutter*.
- **Grass** (`render/island/grassGlsl.ts`, shared by the ground and the
  boulevard's median): lush, bluer and sun-bleached stretches; dry patches,
  more toward the sand, where the turf thins to sandy soil between the
  tufts; clover in weedy patches with the odd flower (white, yellow,
  lilac); blades as streaks in three fixed directions, one favoured per
  patch (a direction that varied with position warped them into wood
  grain), coarse and fine layers each faded out by the pixel's size so the
  phone doesn't shimmer; a gust's paler sheen rolling over by day.
- **Beach water** (`render/island/islandGround.ts`): every 7 s a wave runs
  up the beach (4 m; 0.5 m on the other shores) and slides back, the sets
  staggered along the shore; its edge a lace of foam, foam left behind as
  it retreats, wet sand below the highest reach with a darker, shinier
  band just behind the water. Breakers roll in over the shallows (13 m
  apart) in step with it. Under the water: rippled sand, seagrass patches,
  caustics in the shallows (by day, the sun high), the colour going
  turquoise to deep blue by depth. The sky's tint at a glancing look and
  sparkles where the ripples catch the sun. Caustics, seagrass and the
  sparkle are skipped where they can't show (the sea fills the screen).
- **Gulls** (`systems/gulls.ts` given `IslandWorld.gulls`): up to six
  flocks off the piers' ends, longest first, 70 m apart; their cries and the
  surf are in [audio.md](audio.md) *The seaside*. The buoys get a ring on the
  water (ripples.ts) so they read as floating, not as cones.
- **City scenes on the island**: a scene that finds its places on the
  island's roads and sidewalks says so (`Scene.island`, cityLife.ts);
  main.ts steps only those there (`?islandscenes=all` tries every one, for
  testing).
- **The seaside** (`world/seaside.ts` plans it at boot, tested in
  `tests/seaside.test.ts`): anglers along the fishing piers' rails and at
  pier ends, people by the beach umbrellas (and where each wades out to,
  short of the deep), and up to five racetrack loops 22–30 m offshore,
  clear of the coast, piers, causeways and moored boats; a loop within
  160 m of an empty marina slip (lowKey.ts `slips`) gets a way in to it
  (`dock`: straight up the slip's own line from 16 m past the pier's end).
  `game/scenes/seaside.ts` (island only) peoples the nearest spots out of
  view within 110 m and takes them off past 130 m unseen: anglers from dawn
  to 8 pm (after that only under a pier lamp, till 1 am), a bite every
  25–70 s (a cheer as they reel in, the float under); one or two by an
  umbrella from 8 am to 7:30 pm, not in the rain, one now and then wading
  out for 12–30 s. Scared off, they go as anyone does, and the spot rests
  90 s. `systems/boats.ts` (tested there too) runs a skiff round each loop
  at its own pace, easing off for the turns and stopping for the player
  swimming ahead. One with a way in puts in at the marina every two or
  three laps (one boat to a slip), lies there 35–80 s, backs out and turns
  for its loop again. A swimmer is shoved off a hull (`Boats.shove`, an
  ellipse); one going faster than 2.5 m/s knocks them (3 health per m/s,
  a thud and a splash). The nearest boat under way within 130 m carries an
  outboard (`OutboardVoice`, one at a time, pitch and chop on the
  throttle). `render/island/seasideLook.ts`
  draws them (island.glb's `boat_skiff`, instanced: one draw), the rods and
  lines (line segments: one draw), and as glows the wakes, the floats'
  rings and the boats' red, green and white lights at night.
- **Standing height**: the crowd stands up on pier decks and down in the
  sea as the player does (`PeoplePose`'s `groundY`, `standHeight` in
  systems/water.ts: deeper the further out, to `SWIM_DEPTH`).
- **Pigeons** land on the sidewalks (`walkSpot` in sidewalks.ts through
  `usePigeonSpots` in pigeons.ts), or perch
  on the car parks' open ground (spread round, as in a plaza) and the
  decks of piers 3 m wide or more (strung out, standing at DECK_TOP:
  `Pigeon.floor`), whichever is nearer (`perchNear` in islandSpots.ts).
- **The pavement scenes** (`Scene.island`; places from
  `world/islandSpots.ts`, tested in `tests/islandSpots.test.ts`, handed over
  by `useIslandScenes` in `game/islandScenes.ts`, one line in main.ts):
  - *Shop doors* (`useShopSpots` in shopSpots.ts): one per boulevard shop
    (not USED CARS or the respray), a metre out from its front between the
    car park's bays, a clear way out to the sidewalk; `apron` (the car park
    and sidewalk, 16 m) is how far out `inFrontOf` reaches, so walkers on
    the sidewalk duck in out of the rain. All have neon; the bars and
    takeaways are `late`: kebab chucking-out time spills out of them
    whatever the district (it keys on the hour where any spot is late), and
    a loitering group always takes one. StreetMood, Shoplifters, Kebabs,
    Hydrants and Deliveries find them through `life.streetMood`.
  - *Kerbs by a door* (`useKerbs` in incidents.ts): `kerbOf` is the road
    straight out from a door (`graphKerb`, short of a corner's junction),
    the lane pulled in 2 m from its edge (kebab taxis, hydrants,
    deliveries). The vans and trucks that pull in somewhere along a road
    use world/kerbside.ts below; the two were built side by side and could
    become one.
  - *Runners* (`fleeWalk`, `walkOnward` in sidewalks.ts): the mugger and
    the shoplifter run along the sidewalks away from the player, over the
    roads at the junctions; the conga's leader walks them; stray dogs trot
    them (`Dog.walk` in systems/dogs.ts, put down on `walkSpot`), crossing
    at the ends and finding one again after a scare.
  - *Jaywalks* (`useCrossings` in passersBy.ts, `graphCrossing`): straight
    over a street mid-block (12 m from the junctions) to a walk opposite;
    over the boulevard by way of its median (`Crossing.refuge`: a stop on
    its middle clear of the palms and lamps, a beat and a look for a gap
    there, then the far carriageway). Back on the far side they
    walk on the way they were going (`rejoin` faces their walk along it).
  - *Buskers* (`useBuskSpots`, `islandVerges`): open ground 2.2 m behind the
    sidewalk every 15 m along the boulevard and on the sand side of the
    beach roads, off the car parks and lawns' buildings and furniture;
    the watchers stand on the sidewalk.
  - *Food carts* (`islandCarts`, in `dressing.street.vendors`): seven just
    behind the sidewalk, serving it, 90 m apart: three on the beach roads,
    three in the gaps down THE STRIP and one in SEAGRAPE, 3.5 m clear of
    any palm, tree, lamp or pole (their crowns would swallow a cart);
    solid boxes.
  - Reactions (photos, shoves) needed nothing.
  - *Rings of onlookers* (any `Gathering` crowd: fights, arguments,
    buskers, shoots): a place out in the road is pulled back across to
    the kerb on the ring's side, 0.6 m off the road (`offRoad` in
    gathering.ts, on a road graph only), so a ring on a 3 m sidewalk lines
    the kerb; at a corner, in toward the middle until it's off the road.
- **Kerbside scenes** (`world/kerbside.ts` through `useKerbs`, tested in
  `tests/kerbside.test.ts`; installed at boot for every map): `kerbPose`/`inLane` put a car at the kerb or in a lane,
  `kerbAhead` finds a mid-block kerb ahead of a lane driver (not turning,
  clear of both junctions, never on a causeway), `pickKerb` the best kerb
  within a ring of a point, `nearestDoor` the nearest lot door (`lotDoors`:
  shops and motels are shop doors). Breakdowns, double parking (the courier
  to the nearest door, else the back of the pavement), cash runs, the ice
  cream van (a "nice" stop is SUNSET BEACH), film shoots (THE STRIP, the
  `downtown` slot), funerals and buses stop by these. Accidents and road
  rage use `sameLane`/`toJunction` (trafficScenes.ts) for the lane graph;
  races run to a line across the middle of a road (50 m or longer)
  280–520 m off, the leader's way (`finishLine`; over it, `overLine`, first
  wins). RACE CRASHER: driving alongside a racer its way (within 35°, 10
  m/s or more, 30 m), 120 m or more from the line, and you're in; over the
  line first and the racer nearest it hands over its car. The line is
  drawn chequered across the road with a gold beacon at each end (brighter
  while you're in; `RaceLook`), and it's your radar blip. Turf borders are where the crew changes along a pavement
  (`graphTurfBorders`). Tows line up on the side with more room (the
  median counts) for a car on the carriageway; a parked car off it (a car
  park, a driveway) is towed from the kerb if it's within 14 m of a
  mid-block kerb lane with a clear line (no wall, furniture or other car:
  `kerbFor`): the truck stops there facing the way it came, its tail level
  with the car, and winches it out across the pavement.
- **Parking**: the island's own spots (`parked`, PARKED in main.ts) are
  filled at the start and on respawn, then topped up out of view in the
  35–150 m ring as the player goes round (`cityLife.maintainSpots`), so
  tows and thefts don't empty the car parks. Cars in them are flagged
  `parked` (alarms, reactions and tows treat them as parked; the player's
  winch won't take them). `Population` keeps which car
  holds which spot, so a spot is taken only while its own car is still
  parked on it (a car shoved off frees it, and a refill never stacks a
  copy on a spot); spots inside a lot's building box are dropped in
  `lowKey.ts`. Both caused a pile of identical cars at a shop (0.54.0).
- **Bus stops** (`world/islandStops.ts`, from islandWorld.ts): up to ten
  shelters (nine on seed 1337) at the middle of the longest boulevard and
  street lanes, 140 m apart, 28 m from junctions, clear of the stations,
  pickups and props; `BusStop.lane`/`laneS` give the bay on the graph.

## Budget

Scenery is about six draws for the whole island (ground, paving, walls,
roofs, signs, sky), well inside the iPhone's 150; the models ride the
props families' draws (none added), the shark two, the seaside two (the
boats under way, the anglers' lines). The lamp
field is one RGBA32F texture (cells × 8 slots); the land/sand field a
half-float RG texture on a 2 m grid. Nothing in the per-step water or
road queries allocates.

## Gaps

- No hidden packages (Stage 5).
- No crossing over a causeway (no sidewalks there) or an arm under 10 m;
  mid-block only jaywalkers cross.
- The buildings are still boxes (painted in detail, but no porches,
  balconies or chimneys). Boats don't hit cars in the
  water (they stop for them) or each other (their loops are apart).

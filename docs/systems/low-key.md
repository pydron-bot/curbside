# Low Key (the island map)

The island map and the road graph it runs on. Design, stages and the
grid's reach: [../LOW_KEY.md](../LOW_KEY.md).

- **World choice** (`world/mapChoice.ts`): `WORLD` is fixed at boot from
  `?world=lowkey|city` (remembered) or the stored `curbside.world`
  (`CURBSIDE_WORLD` under Node). `ISLAND` switches the island in. Shaders
  are built from it (the lamp light below), so switching reloads the page
  (`switchWorld`).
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
- **The island** (`world/lowKey.ts`, tested in `tests/lowKey.test.ts`): a
  curvilinear frame along a curving spine (`s` along, `t` to its left).
  The coast is the spine offset by smooth half-widths with noise, rounded
  into caps at the ends; the beach is a band along the south-west shore.
  Roads: the boulevard down the spine (24 m, a 4 m planted median, two
  lanes each way), a street either side, cross streets (some lined up into
  crossroads with lights), loops round both tips, and a causeway off each
  end over the water (the mainland's bridges are out: barriers at the far
  ends). Lots are offered along every road side and kept if they're on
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
  compiles the lattice as before.
- **Collision**: a `Rect` can carry an `obb` (a rotated box inside its
  bounds); `StaticGrid` meets the box (`circleVsObbInto`). The island's
  buildings use it.
- **Drawing** (`render/island/`, built by `Look` when given the island):
  `islandGround.ts` (grass, sand, wet sand, foam, the sea shallow to deep,
  glitter; a 6 km plane so the sea meets the sky), `islandPaving.ts` (every
  road, junction, sidewalk, car park and driveway in one mesh: markings
  painted from road coordinates), `islandBuildings.ts` (instanced boxes with
  facades painted per kind, gable roofs, neon signs from a canvas atlas,
  piers, boats, the lighthouse and its beam), `sky.ts` (a dome following
  the camera: sunset band, sun and moon, stars, clouds; its horizon is the
  fog's colour). About seven draws for the whole island's scenery.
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
  the causeways' carriageway and the pier decks. A car whose middle runs
  into it (not flying over it) splashes (`splash` event: sound), slows
  hard, is out of play (no AI, not enterable), its driver bails out at
  0.6 s, it sinks over 5 s and is retired. On foot in the water the player
  swims (`SWIM`, slower and sluggish) drawn 1.2 m down so the sea hides all
  but the head and shoulders (`PeoplePose` `swimDepth`, eased); rings
  spread round swimmers and sinking cars (`render/island/ripples.ts`,
  glows). Past 80 m out a current carries a swimmer back.
- **Map choice and save**: the title has a LOW KEY / THE CITY entry
  (`switchWorld`, a reload). Low Key saves under `curbside.save.lowkey`,
  and doesn't inherit the city's legacy best.
- **main.ts**: `lowKey` (world/islandWorld.ts) stands in for the city,
  pickups, ramps and dressing; the spawn and parked cars are the island's.
- **Guards for an empty grid**: `placeSprayShops`, `placeStation` and
  `placeHospital` return the island's stand-ins when the city has no
  blocks; the pickup crates' instance colours exist even with no pickups.

## Budget

Scenery is about seven draws for the whole island (ground, paving, walls,
roofs, signs, lighthouse, sky), well inside the iPhone's 150. The lamp
field is one RGBA32F texture (cells × 8 slots); the land/sand field a
half-float RG texture on a 2 m grid. Nothing in the per-step water or
road queries allocates.

## Gaps (stage 1)

- **Police** still spawn and route on the grid's lanes: when wanted they
  turn up in odd places and lose you in seconds. Stage 4 (graph pursuit).
- The radar's waypoint line (`radarRoute.ts`) routes on the grid.
- No traffic, crowds, city scenes, pigeons' perches or packages; the title
  camera drifts over an empty road.
- Tyre marks carry on over the water; a swimmer can still use weapons.

# Northridge

The third map: a mountain valley about 2 × 2 km, evergreen forest with
homes and businesses along gravel and dirt roads, a small town on the
highway, a ring of mountains and a gorge in the north. The design and the
owner's answers are in [NORTHRIDGE.md](../NORTHRIDGE.md); the models it
wants in [BLENDER_TODO.md](../BLENDER_TODO.md) §17. On the title as
NORTHRIDGE, "To the mountains" (`world/mapChoice.ts titleWorlds`, a
`peak` icon), or `?world=northridge`.

Which look a map gets: main.ts's `ridgeWays` (no city blocks, and a forest
or rural ground) picks the line bank, welcome sign, traffic mix, scenes,
forest calls and the mountain fog of the crossing.

## The map file

`tools/maps/northridge.py` (seed 4711) writes `src/world/maps/northridge.json`
: 174 nodes, 225 edges, 28 km of road, 307 lots (houses, trailers,
shops on Main Street, police, hospital, fire station), 47 surfaces, ~900
props, and the starter content. Route 9 (`highway`) runs north–south
through town from the south pass (`pass-end`, linked to `lowkey`:
[crossing.md](crossing.md)) to the gorge; Ridge Road crosses it; gravel
and dirt roads reach the rest. The generator merges the pass's last two
edges into one, `r9-pass` (`r9-a` → `pass-end`, the old mouth a `via`),
after laying out, so the 250 m run-on is one edge and the random stream
is untouched. Regenerate with
`python3 tools/maps/northridge.py` then
`CURBSIDE_WRITE_MAPS=1 npx vitest run tests/mapFiles.test.ts` (canonical form).

- **The north bridge** (`r9-bridge`, a deck over the gorge) and its run-on
  are `access: "closed"`, so the barrier stands at `gorge-s`, before the
  bridge (owner's answer 5). The run-on's end links to `northpass`, a
  placeholder: an unknown world reads as closed (`mapIsland.ts liveLink`).
  When the next map ships, open both edges and give the link its id.
- **Format additions** (`world/mapFile.ts`): grounds `woods`, `meadow`,
  `gravel`, `dirt` (the base land is forest floor), reliefs `mountain`
  and `gorge` (may reach `MOUNTAIN_REACH` 400 m past the extent; not
  counted in it), road styles `highway`, `gravel`, `dirt`
  (`roadGraph.ts ruralRoad`: no sidewalks, no crosswalks).

## Ground, relief and roads

- **Field** (`world/islandField.ts`): a map with rural grounds bakes at
  `RURAL_CELL` 4 m (not 2: ~330 ms instead of ~650 for 2 km) with a
  per-cell `rural` code (`RURAL`: forest, woods, meadow, gravel, dirt,
  lawn, mountain, gorge). `world/countryGround.ts` stamps a lawn round
  every lot and a meadow verge along every road over the forest.
- **Ground shader** (`render/island/ruralGlsl.ts`, in `islandGround.ts`
  under `#define RURAL`): forest floor, woods, meadow (gold drifts, lupine
  and paintbrush), gravel, dirt (mud and puddles in the wet), lawn. One
  more program, Northridge only.
- **Relief** (`world/relief.ts`, pure): heights over the mountain and gorge
  grounds at 8 m (by distance in from the edge, noise further up, capped
  at 96 m; the gorge 14 m down), and solid walls (oriented boxes, in
  `island.obstacles`) along the foot, left open where a deck crosses.
  `render/island/reliefMesh.ts` draws it as indexed tiles of 32×32
  samples (squares further than `SEEN_PAST` 200 m past the map's bounds
  aren't built; ~2 MB in all), Lambert, claiming its pixels in the stencil
  as the paving does. 2–4 draws near the ring, none in the town. Seen from
  straight above a height field reads flat, so the climb is drawn in: a
  hill-shade in the vertex colours (slopes exaggerated 2.6×), and in the
  fragment (`RELIEF_GLSL`, by `aRelD`, metres in from the foot) a scree
  bank at the foot, painted crowns up to a wandering treeline 22–46 m in,
  then rock with a ledge every 3 m of height, snow over ~64 m; the gorge
  is coloured per vertex (walls, moss, creek).
- **The passes**: the pocket ends across each corridor stand at ±988 and
  the barriers' links at ±978, so no camera sees past them to the sea.
- **Road looks** (`islandPaving.ts countryRoad`, same program): highway
  (gravel shoulder, white edge lines, double yellow with passing dashes),
  gravel (stones, two worn tracks), dirt (ruts, grass crown, mud in rain).

## The forest

- **Scatter** (`world/forest.ts scatterForest`, pure, at load, last in
  `buildIslandWorld`): about 20,000 trees (7,400 `fir_stand`, 5,300 `fir`,
  3,800 `spruce`, 1,800 `pine`, 1,300 `fir_young`, 700 `aspen`) and
  14,000 undergrowth, logs and rocks, from the map seed, each 64 m cell its
  own keyed stream. A 2 m mask keeps them off lots (+6 m), pads, props and
  obstacles; a clearance grid keeps trees 6 m from a road's edge (8 m from
  a highway's; stands further). Trees on the mountains' foot only (≤ 28 m
  in, small spruces): taller ones there would reach the camera. ~80 ms in
  Node. None of it is in the map file.
- **Collision**: trunks (0.4 m), a stand's core (2 m × scale), `boulder_m`
  and fallen logs are circles in a `TrunkGrid` (16 m cells, CSR typed
  arrays, allocation-free) that `StaticGrid.circles` consults in
  `touches` and `resolveCircle` (main.ts). Rays (`near`) don't see them:
  shots and sight pass between the trees.
- **Drawing**: a `forest` family (`render/worldProps.ts FOREST_FAMILY`,
  only on a map with a forest; capacity 1,600 props), sway on, no
  received shadows (as `trees`). Undergrowth, logs and rocks go in
  `street` (their kinds appended to `STREET_FAMILY`; with no geometry on
  the other maps they cost nothing there). Stand-ins
  (`render/forestModels.ts`): props.glb's `tree_tall` scaled to §17's
  sizes and recoloured (a stand is five), `tree_round` for the aspen,
  code-built cones for the `_far` trees, `palmetto`/`shrub`/`shrub_flower`
  for the undergrowth, boxes for logs, stumps and boulders. A real root of
  the same name replaces each.
- **Canopy cut** (`propBatch.ts CANOPY_K`/`CANOPY_OPEN`,
  `propUniforms.uCanopy`): in the lit pass, a swaying tree whose trunk is
  within 7 m of the player on foot (10–14 m driving, with speed:
  `look.ts canopyRadius`) has its leaves dithered away (4×4 Bayer, as the
  see-through), fading over the last 4 m; the shadow stays. Until 0.74.0
  the leaves were drawn in to the trunk, which read as trees shrinking and
  growing as you came near (thin spikes at the circle's edge).
- **Height cap** (`CANOPY_CUT`): every tree is scaled down to reach at
  most halfway up to the lowest the camera sits on foot (`uCanopy.w`,
  `WorldProps.setTreeEye(CAMERA_FOOT[0])`: 20 m on the phone, 27 on
  desktop), not the live camera, so a tree keeps its size as the view
  zooms with speed.
- **Far swap**: above 42 m of camera height (back below 36 m) the
  family draws `fir_far`, `pine_far`, `stand_far` (`FOREST_FAR`,
  `PropBatch.setFar`, a refill on the change).
- **Tiers**: low draws half the statics by a hash (`PropBatch.setThin`,
  `Look.applyTier`).
- **Capacity**: `addForest` reserves the scatter's count once
  (`PropBatch.reserve`; doubling would leave ~1.7 MB spare).
  `PropBatch.dropped` counts statics left out of the last
  refill for want of room (any family). The smoke test checks it's 0 on a
  forest drive.
- **forest.glb** loads on a map with a forest or placing its pieces
  (`look.ts`); the others never fetch it. `PropModels.load` keeps going
  when a file other than props.glb fails (its roots stay stand-ins;
  forest.glb's solid pieces as boxes).

## Models

forest.glb (§17 priorities 1–8) is in; its animals are drawn by the
wildlife ([wildlife.md](wildlife.md)) and `crow.glb` replaces the pigeons
here.
`world/countryProps.ts` (pure) says which family draws each placed piece
(street: fences, rails, mailboxes, signs, campsite, hay, pumps; landmarks:
junkyard, gas canopy, church, water tower, mill, barn, silo, big rocks),
its solid boxes and what a car knocks flying; `countryFootprint` keeps the
scatter off them. The generator places the junkyard, mill, farms, gas
station, church, water tower, welcome signs, campground, kerbside and 8
trailhead boards (`wood_sign`) where a dirt road leaves gravel or the
highway. `world/mountainFoot.ts` (pure) dresses the foot in code: a cliff
face every ~15 m facing the valley, talus fans (solid) and crags. A
stand's six trunks are solid. `fire_glow` lights like a lamp at night.

## The town

- **Buildings** (`render/island/islandBuildings.ts`, `country` flag, the
  shaders' `UB_COUNTRY` define): a country palette, log siding on about
  half the houses (gable ends too), board-and-batten and false fronts on
  signed shops, fieldstone footings, stone chimneys on 70% of houses,
  porches (the wall steps back 1.8 m over a plank deck with posts), no
  solar panels. Shop names appended to `SIGNS`.
- **Welcome sign** (`ui/welcomeSign.ts`, style `mountain`): peaks, a fir,
  FIRS · FOG · NO QUESTIONS ASKED.
- **Lines** (`game/ridgeLines.ts`, `tests/ridgeLines.test.ts`): its own
  barks and talk, plus Low Key's with anything seaside dropped and
  British spellings (holiday, Mum, petrol). A line with `country: true`
  is said only out of town, a `TOWN_TALK` one only in it (`barks.ts`
  `where`). Prompts: `playerLines.ts` voice `ridge`.
- **Traffic** (`population.ts COUNTRY_TRAFFIC_MIX`): pickup-heavy, few
  taxis. **Scenes**: those with `mountain = false` (buskers, conga,
  seaside, kebab, film shoot) don't run. **Ambience**: birdsong by day,
  an owl at night, out of town and dry (`GameAudio.forestCall`, the
  `forestCalls` frame system). **Radar** (`ui/islandMap.ts`): gravel and
  dirt in their own colours, no lane line.
- **Starter content** (in the generator): fixer MAVIS, payphones at the
  store, diner, gas station and lodge; three jobs (PIE IN THE SKY,
  PICK-UP, SAW POINT), three frenzies, 10 packages, the GRAVEL RALLY and
  ROUTE 9 RUN (`tests/mapContent.test.ts`).

## Loose ground

`world/looseGround.ts` (pure): `surfaceSampler(graph, field)` gives the
surface under a point (the road's style on a road, else the ground; null
on maps without rural ground, which drive exactly as before) and
`gripOf(surface, wetness)` its grip and top speed: gravel 0.8 / 0.92,
dirt 0.75 / 0.85, forest floor 0.7 / 0.55, meadow 0.85 / 0.8, mud
(dirt or forest floor past wetness 0.45) 0.6 / 0.6. Under snow
(`gripOf`'s third argument, the weather's `cover`) every surface keeps
0.82 / 0.95 of that past a dusting (0.25) and 0.66 / 0.86 packed (0.6),
tables made once (`SNOW_GRIP`); every car, the player's and traffic, goes
through it. No dust while snow lies. `stepVehicle`'s
`ground` scales lateral grip, cornering, a share of traction and braking,
and the top speed. In `fxDriving.ts`: dust behind cars on dry gravel and
dirt (≤ 16 a second a car, ≤ 4 a frame in all), brown ruts
(`DECAL.rut`) instead of rubber anywhere off the tarmac, a slide throws
the ground's colour. The tyre voice crunches on loose ground
(`CarSound.loose`, `crunchOf`), its noise made on first use.

## Walkers and talk

`systems/countryWalkers.ts` (pure): `walkerShare(walks, graph)` gives a
point's share of walkers, 1 by town streets and `COUNTRY_WALKERS` 0.06
by highway, gravel and dirt (64 m cells, each the mean of its
neighbourhood, read bilinear); null on maps with no rural roads. main.ts
scales `crowdScale` and the crowd's `spawnWeight` by it: ~30–40 walkers
within 90 m in town, 2–3 out in the country. `Barks.country` (set where
the share is under 0.5) keeps lines matching `TOWN_TALK` (crosswalks,
kids, the city, the island…) and the town news out of country mouths,
and `country` lines out of town ones; `say` takes the speaker's x, z.

## Measured

Build, iPhone 852×393, SwiftShader (`framecost --heap`, boot = first
frame after load; main 0.69.0 boots each within 0.2 s):

| | calls | tris | JS ms | boot s | heap MB |
|---|---|---|---|---|---|
| Northridge, spawn | 35 | 84k | 4.7 | 8.3 | 60 |
| Low Key | 40 (max 44) | 88k | 5.7 | 6.1 | 42 |
| City | 49 (max 51) | 218k | 6.1 | 8.7 | 64–68 |

On dev: the town (0, 60) 39 calls (max 41), 101k tris; the forest by the
ring (`--at -486,757`) 21 calls, 133k tris; the junkyard 22, 76k. Low Key
and the City match main. forest.glb's models took the heap from 53 to 60
MB (the owner: fine). Before them, Northridge's extra heap over Low Key
(~13 MB): the relief mesh 2.2 MB, the field (4 m, coast and rural
codes) ~1.4 MB, the relief's samples 1.1 MB, the paving 1.0 MB (Low Key 0.55), the forest batch ~1.9 MB and
its scatter/trunk arrays ~1.4 MB, and the extra programs. The arrays are
kept after upload: a lost GL context rebuilds from them.

The worst Northridge spot seen in screenshots: 54 calls, 97k tris (a gravel
road through dense forest, driving). `PropBatch.dropped` stayed 0.

With the wildlife and snow (branch `claude/northridge-wildlife`, a build
against main 0.70.0's, the same profile, `framecost --frames 30 --heap`;
JS on SwiftShader is noisy, ±2 ms run to run):

| | calls (max) | tris | JS ms | heap MB | main 0.70.0 |
|---|---|---|---|---|---|
| Northridge, spawn | 35 (37) | 84k | 10.6 | 60.3 | 35 (37), 8.3 ms, 60.3 MB |
| the town (`--at 0,60`) | 37 (39) | 99k | 8.6 | 60.3 | 37 (39), 9.3 ms |
| the forest (`--at -486,757`) | 21 | 133k | 5.1 | 60.3 | 21, 6.4 ms |
| Elk Meadow, a herd (`--at -110,368 --herd`) | 25 | 70k | 8.2 | 60.3 | — |
| the same, snow at night (`--scenario night --snow`) | 24 | 70k | 6.9 | 60.3 | — |
| the town in snow (`--snow --at 0,60`) | 38 (42) | 95k | 7.3 | 60.3 | — |
| Low Key | 42 (45) | 90k | 6.3 | 42.1 | 42 (45), 8.1 ms |
| City | 49 (51) | 218k | 7.6 | 68 | 49 (51), 10.3 ms |

Boot to the models in (`look.props.loaded`): Northridge 7.4–8.5 s (main
7.3–7.5), Low Key 4.9 (5.0), City 7.5 (7.5). The animals add no draw (the
`things` family) and no program; snow adds the flakes' draw (the rain's)
while it falls; no per-frame allocation from either (`--heap`'s top sites
match main's).

## Tests

`tests/ruralFormat.test.ts` (format, relief extent, closed links, field
codes), `tests/northridgeWorld.test.ts` (relief, ground, the scatter's
counts, clearances and keyed streams, TrunkGrid), `tests/looseGround.test.ts`,
`tests/countryWalkers.test.ts` (walker share, town talk kept in town),
`tests/ridgeLines.test.ts`, `tests/mapContent.test.ts`; the smoke test's
852×393 profile boots Northridge and drives a gravel road through the
forest (`northridgeCheck`); desktop and the offline PWA pick NORTHRIDGE
on the title and cross to Low Key and back (`ridgeCrossingCheck`).

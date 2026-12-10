# Northridge

The third map: a mountain valley about 2 × 2 km, evergreen forest with
homes and businesses along gravel and dirt roads, a small town on the
highway, a ring of mountains and a gorge in the north. The design and the
owner's answers are in [NORTHRIDGE.md](../NORTHRIDGE.md); the models it
wants in [BLENDER_TODO.md](../BLENDER_TODO.md) §17. Hidden for now: play it
with `?world=northridge` (`world/mapChoice.ts` WORLDS, `hidden: true`); not
on the title.

## The map file

`tools/maps/northridge.py` (seed 4711) writes `src/world/maps/northridge.json`
(~112 KB): 175 nodes, 226 edges, 28 km of road, 307 lots (houses, trailers,
shops on Main Street, police, hospital, fire station), 47 surfaces. Route 9
(`highway`) runs north–south through town from the south pass (`pass-end`, a
barrier: Low Key's east causeway will link here) to the gorge; Ridge Road
crosses it; gravel and dirt roads reach the rest. Regenerate with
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
  `render/island/reliefMesh.ts` draws it as tiles of 32×32 samples
  (scree, forest, rock by slope, snow over ~64 m; the gorge's walls and
  creek), Lambert with vertex colours, claiming its pixels in the stencil
  as the paving does. 2–4 draws near the ring, none in the town.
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
- **Canopy cut** (`propBatch.ts CANOPY_CUT`, `propUniforms.uCanopy`): in
  the lit pass, a swaying tree whose trunk is within 7 m of the player on
  foot (10–14 m driving, with speed: `look.ts canopyRadius`) draws its
  leaves in to its trunk over the last 4 m. No discard; the shadow stays.
- **Far swap**: above 42 m of camera height (back below 36 m) the
  family draws `fir_far`, `pine_far`, `stand_far` (`FOREST_FAR`,
  `PropBatch.setFar`, a refill on the change).
- **Tiers**: low draws half the statics by a hash (`PropBatch.setThin`,
  `Look.applyTier`).
- **Capacity**: `PropBatch.dropped` counts statics left out of the last
  refill for want of room (any family). The smoke test checks it's 0 on a
  forest drive.
- **forest.glb** isn't loaded yet: when it lands, add
  `publicUrl('assets/forest.glb')` to the files Look hands WorldProps on
  this map only (`PropModels.load` fails all if one file fails).

## Loose ground

`world/looseGround.ts` (pure): `surfaceSampler(graph, field)` gives the
surface under a point (the road's style on a road, else the ground; null
on maps without rural ground, which drive exactly as before) and
`gripOf(surface, wetness)` its grip and top speed: gravel 0.8 / 0.92,
dirt 0.75 / 0.85, forest floor 0.7 / 0.55, meadow 0.85 / 0.8, mud
(dirt or forest floor past wetness 0.45) 0.6 / 0.6. `stepVehicle`'s
`ground` scales lateral grip, cornering, a share of traction and braking,
and the top speed. In `fxDriving.ts`: dust behind cars on dry gravel and
dirt (≤ 16 a second a car, ≤ 4 a frame in all), brown ruts
(`DECAL.rut`) instead of rubber anywhere off the tarmac, a slide throws
the ground's colour. The tyre voice crunches on loose ground
(`CarSound.loose`, `crunchOf`), its noise made on first use.

## Measured

Build, iPhone 852×393, SwiftShader (`framecost --heap`, boot = first
frame after load, two runs):

| | calls | tris | JS ms | boot s | heap MB |
|---|---|---|---|---|---|
| Northridge, forest by the ring (`--at -486,757`) | 17 (max 23) | 112k | 4.2 | | |
| Northridge, spawn | 41 (max 43) | 94k | 6.0 | 9.0–10.6 | 69 |
| Low Key | 40 (max 42) | 92k | 6.2 | 7.7–8.1 | 40 |
| City | 49 (max 51) | 219k | 6.3 | 9.5–10.3 | 64 |

The worst Northridge spot seen in screenshots: 54 calls, 97k tris (a gravel
road through dense forest, driving). `PropBatch.dropped` stayed 0.

## Tests

`tests/ruralFormat.test.ts` (format, relief extent, closed links, field
codes), `tests/northridgeWorld.test.ts` (relief, ground, the scatter's
counts, clearances and keyed streams, TrunkGrid), `tests/looseGround.test.ts`;
the smoke test's 852×393 profile boots Northridge and drives a gravel road
through the forest (`northridgeCheck`).

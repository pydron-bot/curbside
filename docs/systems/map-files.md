# Map files

A map as one JSON file: what an author decides is stored, what the game
works out from it is derived at load. Plan and stages:
[../MAP_FORMAT.md](../MAP_FORMAT.md). Low Key ships as
`src/world/maps/lowkey.json`, The City as `src/world/maps/city.json`.

## The format (`world/mapFile.ts`, version 1)

```json
{
  "format": "curbside-map", "version": 1,
  "id": "lowkey", "name": "Low Key", "author": "", "seed": 1337,
  "places": { "spawn": {"x":0,"z":0,"heading":1.43}, "police": {…, "bays": […]}, "fire": {…, "frontX", "frontZ"}, "hospital": {…, "bayX", "bayZ"} },
  "surfaces": [ {"id":"island","kind":"land","ground":"grass","poly":[[x,z],…]}, {"id":"beach","kind":"land","ground":"sand","poly":[…]}, {"id":"park-5-10","kind":"park","seed":0.27,"poly":[…]} ],
  "roads": { "nodes": [{"id":"n0","x":…,"z":…,"control":"signal"}, {"id":"n9",…,"barrier":true}], "edges": [{"id":"e0","a":"n0","b":"n1","style":"boulevard","width":24,"median":4,"lanes":[2,2],"major":true,"speed":14,"via":[[x,z]]}] },
  "lots": [{"id":"L0","kind":"shop","x","z","rot","w","d","h","wall","roof","sign":"LOW TIDE BAR","seed"}, {"id":"b0","kind":"building","x","z","rot","w","d","h","style":"oldtown","seed","box":[x,z,w,d,h]}],
  "pads": [{"x","z","rot","w","d","bays"}],
  "piers": [{"id":"pier0","x","z","rot","length","width","lamp"}],
  "boats": [{"x","z","rot","length","paint"}],
  "slips": [{"pier":"pier3","side":1,"x","z","rot"}],
  "parking": [{"x","z","heading"}],
  "props": [{"kind":"palm","x","z","heading","scale"}, {"kind":"cafe_table","x","z","heading","tint":"#b8322e"}],
  "fountains": [{"x":160,"z":32}],
  "sprinklers": [{"x":-146,"z":159.54,"heading":1.5708}],
  "content": { "places": […], "payphones": […], "frenzies": […], "packages": […], "races": […], "gangs": […], "arcs": […], "contracts": {…}, "jobs": […] }
}
```

- World metres on the game's x/z; angles in radians (vehicle convention:
  facing (sin, cos)). Written to the centimetre and 1e-4 rad; a city
  lot's numbers (`style`) to 1e-9, whole: its plan (roof kit, shopfronts,
  signs) and its people are drawn from streams keyed on its exact
  corners.
- **City lots** may carry `box`, their stair hut or plant box: [x, z] in
  from the footprint's −x −z corner, its size along x and z, its height;
  `[]` for none; left out, one is seeded (the generator's odds).
- **Park water** (`world/parkWater.ts` `mapParkWater`; drawn by
  `render/waterLook.ts`, [look.md](look.md)): `fountains` stand in plazas,
  one to a plaza (the ground on top where it stands; another, or one
  anywhere else, is left out and CHECKS says so). The plaza's ground draws
  its basin round it (a plaza with none is plain paving). `sprinklers`
  stand anywhere, `heading` the middle of their sweep; their on/off
  cycles are seeded from the map's seed and where they stand. Both lists
  are left out of the file when empty. The map editor's PLACE → GROUND
  has FOUNTAIN and LAWN SPRINKLER.
- **Surfaces** may carry `seed` (0–1): a city ground's variety (whether a
  park has a basketball court and on which half, a waste lot's old slab);
  left out, seeded from the map's seed and its place in the list.
- **Props** may carry `tint` (`#rrggbb`), the colour of the model's
  `paint` surfaces (a café umbrella's stripes, a vending machine). Food
  carts (`food_cart_hotdog`, `food_cart_coffee`, `fruit_stand`) are
  staffed (`islandSpots.ts` `mapCarts`: served from in front, the queue
  along the road toward the middle of its stretch).
- **Ids** (`[A-Za-z0-9_.-]`, ≤ 40) on whatever is referred to: nodes (by
  edges), piers (by slips), lots and surfaces (by content later). Entries
  keep file order: the lots' order is the islanders' roster order.
- **Edges**: `via` are the points the curve was built through (the graph
  keeps them as `RoadGraph.specs`), not the 2 m samples. Styles (the look):
  `boulevard`, `street`, `lane`, `causeway`; behaviour is in the flags.
  `lanes` is `[a→b, b→a]`: `[n, n]` both ways, or one way `[n, 0]` (a→b)
  / `[0, n]` (b→a), n 1–4 (`GraphEdge.oneway` 1 / −1; a one-way road's
  lanes spread kerb to kerb, k = 0 the left one). `access`: `closed`
  (barriers across both ends, nobody drives it) or `pedestrian` (drawn as
  paving slabs, no markings; barriers too); omitted, open. `major: true`: a
  main road (Low Key's boulevard); traffic off the others gives way to it
  at plain junctions. Routing (`lanesFrom`, `distancesTo`, `drivable`)
  keeps to the ways traffic may drive.
- **Decks**: `deck: { height, ramp }` raises an edge (a bridge or an
  overpass; [decks.md](decks.md)). `height` 1–12 m is the road surface;
  `ramp` is one length or `[a end, b end]`, m, from the edge of each
  junction's disc (default 7 m per metre of height, written only when not
  the default; one number when both ends match). Its junctions stay on the
  ground.
- **Nodes**: `control` `signal` (lights: no arm for a lane nobody drives
  in on) or `stop` (drivers off a minor road stop at the line, then give
  way); `barrier: true` on a dead end puts a barrier across the road 1 m
  short of it (Low Key's causeways' far ends); `link: "<world id>"` on a
  barrier dead end makes it a crossing to that world (Low Key's west
  causeway and the City's east bridge: [crossing.md](crossing.md); dropped
  with a problem on a node without `barrier`). A linked end draws no
  barrier: the crossing is 250 m in from it and the road runs on out of
  sight, so a linked road wants at least 410 m (shorter, the crossing
  moves out toward the end).
- **Surfaces**: the first grass outline is the coast, the first sand the
  beach (one each until stage 2).
- **Signs** are names from lowKey.ts `SIGNS` (an unknown name draws none).
- `seed` seeds what's scattered at load (blink phases, the dressing,
  extras, clutter, power lines, parked cars, the seaside).

## Reading and writing

- `parseMapFile(textOrJson) → { map, problems }` never throws. Bad entries
  are dropped with a reason (unknown kind, style or access, an edge to a
  missing node, a repeated id, lanes that are neither the same both ways
  nor one way). A bad deck (height out of range, a ramp steeper than 1 in 4,
  or ramps that don't fit between the junctions' discs, measured along the
  curve) is reported and the road kept on the ground. An unknown `control` is reported and left off; a one-way
  road to a dead end is reported but kept. It refuses the whole map (null)
  when it isn't JSON, isn't `curbside-map`, has another version, has no
  usable id or no spawn, or covers more than `MAP_MAX_EXTENT` (2 km) either
  way. `MAP_LIMITS` caps the entries (nodes 400, edges 600, lots and pads
  1,500, props 12,000, outline points 4,000, fountains 64, sprinklers
256). Names are text only (trimmed,
  ≤ 40); the UI escapes them.
- `serializeMapFile(map)` is canonical: fixed key order, one entry per line,
  rounded numbers. A committed file must equal its own rewrite (tested).
- `world/shippedMaps.ts`: the shipped maps bundled as their text (Low Key
  ~150 KB, the City ~900 KB), each read the first time it's asked for
  (`shippedMap(id)`, `lowKeyMap()`, `testLakeMap()`, `cityMap()`; throws
  if a shipped file doesn't read), and `lowKeyIsland()` (the island the
  game plays, for tests). Reading keeps one copy of each kind's string.

## Loading (`world/mapIsland.ts`)

- `islandFromMap(map)` → `LowKeyIsland`: the road graph from the specs,
  coast and beach, lots (sign names to indices), pads, piers, boats, slips
  (pier ids to indices), props (blink phases seeded), parking, spawn and
  stations; then lowKey.ts `finishIsland`, shared with the generator: lamp
  heads (each street lamp's arm, `LAMP_ARM` the way it faces; pier ends),
  collision (lots' walls as rotated boxes, a 0.8 m trunk under every palm
  and tree, a 0.6 m post under every lamp, the barriers), `roadEnds`
  (across each `barrier` dead end but a linked one, `ROAD_END_BACK` short
  of it and 2 m past either edge; across each end at a junction of a closed or
  pedestrian road, kerb to kerb 1.6 m past the stop line, its barrels on
  the line; drawn by islandDressing.ts), bounds (coast and junctions + 60 m;
  a linked road only up to its crossing).
  islandWater.ts counts a road as dry over the water if any of its
  centreline runs off the land (the causeways).
- `buildIslandWorld(map = lowKeyMap())` (islandWorld.ts) dresses it as
  before: field, lamp table, water, power lines, dressing, carts, extras,
  bus stops, clutter, parked cars, seaside.
- `mapFromIsland(island, { id, name })` writes a generated island out
  (before `buildIslandWorld` adds to its props).

## Low Key's file and the generator

`maps/lowkey.json` was `generateLowKey(1337)` written out (0.58.0); since
stage 4 the file is the source: change it in the map editor
([map-editor.md](map-editor.md)) and EXPORT it over the file. The
generator stays for `mapFromIsland`'s test: `tests/mapFiles.test.ts`
checks Low Key's file reads cleanly and is canonical, and that a freshly
generated island written out reads back as the generator made it. Rounding to the centimetre moves some seeded scatter (a kerbside
mattress or two); tests that count rare scatter look over a few seeds.

## The City's file and map cities

`maps/city.json` (map id `city`) is the old grid City written out once
(stage 5, 0.65; the exporter and the generator are gone since): every
junction a node (signals where the grid had them, stop signs elsewhere), every road an edge 16 m wide with
a lane each way (the ring road `major`), every building a lot with a
`style` (its district; civic lots `police` and `hospital` turned to face
their street) at its exact footprint, height and roof box, the open blocks
as `park`, `plaza`, `carpark` and `waste` surfaces over one `paved`
square (each with the grid's ground `seed`, so its parks' courts are
where the grid's trees and clutter kept clear of them), the districts as
areas, the street furniture (café umbrellas and vending machines with
their colours, the food carts) as props, the park water (a fountain in
the middle of each open plaza, the grid's sprinklers with their
headings), the spray shops as `places.sprays`, the six parked cars and
the City's content. Since the crossing it also has a causeway east off
the ring road at `j16_9` out over the sea (`bridge`, to the barrier dead
end `bridge-end`, linked to Low Key), appended after the grid's roads so
nothing seeded by an edge's index moved. So the buildings' plans, shop signs and
people are the grid's, and a save from the grid City (packages by index,
story, unlocks, City memory: its roster signature) carries over
unchanged. Change it in the map editor.

What makes a map a city (any map can have them):

- **Styled lots** (`world/cityLots.ts`): a lot with a `style` (kind
  `building`, or a civic kind) is one of the City's buildings, its
  footprint a quarter-turned rectangle; `cityBuildings` gives them their
  street fronts (the grid's rule: a face within 2 m of the back of the
  pavement of the road running along it in front) and roof boxes, and they go through
  `cityMesh.ts` (chunked over their extent: `graphLayout`) and the
  building plans: roof kit, shopfronts, awnings, neon, the breaches.
- **Urban grounds** (`paved`, `park`, `plaza`, `carpark`, `waste`): the
  island ground's `URBAN` variant draws them with the City's lot shaders
  (`render/island/cityLotGlsl.ts`) and the
  buildings' contact shadows; the field keeps the zone per cell, with the
  area's paving and district, so the sidewalks take their district's
  paving; the ground draws after the paving and skips every pixel it
  covered (the stencil: [look.md](look.md) *Ground and paving*). A ground that's a rectangle along
  x and z also takes the paved cells its edge runs through (the shader
  cuts it at the exact edge; `islandField.ts` `claimRectEdges`), so no
  strip of yard shows along its far sides. Car park grounds (axis-aligned
  rectangles) get their bays (`City.carParks`, `streetSpots.ts`
  `carParkBays`, as the ground paints them, none under a building), where
  cars park as on the grid.
- **City streets** (`RoadGraph.cityStreets`, set by `graphFromMap` on a
  map with styled lots): drawn as the grid drew its roads
  (`render/island/islandPaving.ts` `CITY_STREETS`): square junctions with
  round kerb corners (`world/junctionShape.ts`: where each pair of arms'
  kerbs meet, a 2.6 m round, the pavement round it to the outer corner),
  crossings 8.8–11.3 m and stop lines 11.9 m off a 16 m junction's middle
  (the box's edge plus 0.8 m; `crosswalks.ts`, so walkers and drivers
  agree), no edge lines, the City's asphalt and paint
  (`render/roadMarksGlsl.ts`: patches,
  manholes, oil, trenches, tar snakes; a quarter of crossings in the
  district's colours), lane arrows for the ways the lane can go
  (`laneLegend`: about 72% of arriving lanes, a word on every other one,
  ONLY on a pure turn), the damp road at night with the lamps' streaks
  (from the lamp table), rain puddles, and the contact shadows on the
  pavements. Straight roads are two rows of vertices (`ribbonStations`).
- **Living as the City** (main.ts `cityWays`): a map with styled lots gets
  the City's people (citizens, not islanders) and their lines, the
  district crowd density, kerbside parking (`streetSpots.ts`
  `graphParking`), and no island welcome sign.
- **Parks and plazas** (any map with the grounds; `game/graphWorldHooks.ts`,
  in place of the grid's blocks): pigeons land on parks, plazas, car parks
  and waste lots, 4 m in from their edges (`islandSpots.ts` `perchNear`),
  tyres kick up dust off a park's lawn (`fxDriving.ts` `useLawns`), dog
  walkers come out by a park (`dogWalkers.ts` `useParkNear`) and ice
  cream vans pull in by a park or plaza (`iceCream.ts` `useNiceStops`),
  within 12 m (`cityLots.ts` `groundKindAt`, `nearGround`); buskers
  play just inside the parks and plazas along their roads
  (`islandVerges(…, open)`), as well as on the boulevard and by the beach.
- **On any map's roads**: road works on streets with room at the kerb
  (`roadworks.ts` `placeGraphRoadworks`), bus stops at the content's
  shelters first (`islandStops.ts`; on city streets the equal lanes in a
  shuffled order, and a stop's bay never in road works), the content's landmarks
  (`landmarkProps.ts` `placeMapLandmarks`: export bay, safehouse door,
  payphones, race gantries), smoke's
  wrong turns (`RoadGraph.stepAway`), delivery and job-car routing on the
  lanes, stingers across the road, fleeing suspects along it, the TEST
  teleports (`testSpots.ts`: the nearest point of the sidewalks; between
  two as near, the grid's choice), taxi fares and the Chaos Run.

## Content (`world/mapContent.ts`, `game/content.ts`)

What the activities and the story use, as data. Optional: a map without
it (testlake) plays free roam with lifts, deliveries and Borrowed Blues.
Each part turns its mode on where it's there (progressDirector.ts): a
safehouse the shop, an `exports` bay the export lists, a `yard` the tow
side job's delivery, payphones and jobs the missions, a gate job the side
modes' lock. Taxi fares and the Chaos Run need no content: they run on
any map with a road anyone drives, and count toward its 100%.

```json
"places":    [{"id":"safehouse","x":-40,"z":30,"snap":"pavement","role":"safehouse"},
              {"id":"docks","x":272,"z":224,"heading":1.5708,"role":"exports","bay":[3.6,4.6]},
              {"id":"yard","at":"docks","role":"yard"},
              {"id":"pike-stop","x":-265.5,"z":224,"snap":"pavement","shelter":true}],
"payphones": [{"id":"phone-strip","x":150,"z":30,"snap":"pavement"}],
"frenzies":  [{"id":"fz-beach","x":-300,"z":75,"snap":"pavement","goal":"knockdown","target":10,"seconds":60,"gift":"smg"}],
"packages":  [{"x":490.6,"z":51.8,"where":"plaza"}],
"races":     [{"id":"race-shore","name":"NORTH SHORE RUN","points":[[-131,50],[-74,48],…]}],
"gangs":     [{"id":"vipers","name":"…","turf":"oldtown","shirt":"#…","pants":"#…","bodies":[…],"hangouts":[{"x","z","crew":[[x,z],…]}]}],
"arcs":      [{"id":"main","name":"Odd Jobs"}, {"id":"night","name":"Night Shift","phone":"phone-docks"}],
"contracts": {"calls": [[{"who":"VEX","text":"…"}], …]},
"jobs": [
  {"id":"lk2-hotwheels","title":"HOT WHEELS","arc":"main","phone":"phone-marina","reward":800,
    "intro": [{"who":"RICO","text":"…"}], "outro": […],
    "steps": [
      {"kind":"enter","archetype":"sports","text":"STEAL A SPORTS CAR"},
      {"kind":"deliver","at":"yard","r":9,"archetype":"sports","minHealth":0.5,"text":"LEAVE IT IN THE MARINA YARD"}
    ]}
]
```

- **Points.** World (x, z), with an optional `snap`: `pavement` (the
  middle of the pavement on the nearer side, facing off the street),
  `kerb` (a car pulled in, facing that side's traffic), `lane` (the
  middle of the near lane). Or `at` a place's id, `off` [right, ahead] of
  it in its frame, for anything in a job and for places (the City's yard
  follows the export bay; Vex stands by it). Graph maps snap at load
  (world/contentSnap.ts `graphSnap`, off causeways and decks, clear of the
  junction discs).
- **Races and routes** are point lists: race checkpoints go on the nearest
  drivable road's centreline, the start in the lane `RACE_GRID_BACK` short
  of the first, facing on; legs are measured by road (`distancesTo`), and
  each checkpoint's line faces along its road. `par` (s) overrides the
  developer time. A driven car's `route` is snapped the same way.
- **Places' roles**: `safehouse` (the shop's door), `exports` (with `bay`
  half-width and half-length: the export garage, the Night Shift's docks),
  `yard` (where a towed car is paid for). One each. `shelter: true` puts a
  bus shelter there (the City's dressing reads it from the file).
- **Arcs**: `main` and `night` (the Night Shift rings after dark), each
  with its PROGRESS name; an arc's `phone` rings every job of it that names
  none. **Contracts**: the tow truck's after-dark calls (need a yard).
- **Jobs** are MissionDefs (systems/missions.ts: 12 step kinds, their
  actions and fails), plus the story's wiring as fields: `opening: true`
  (the cold open's job, `direct`, one), `opensSideModes: true` (passing it
  opens Chaos Run, races, frenzies, exports and taxi fares; none: open from
  the start), `shelf: ["ammo-charge"]` (shop items it puts on the shelf).
  Ids are what saves keep: don't rename one.
- **Reading** (`parseContent`, inside `parseMapFile`) never throws: a bad
  entry is dropped with its reason in `problems` (`content.jobs[3]: …`).
  A job goes whole if a step or action is bad, its phone or a place it
  names isn't there, or it names a tag nothing in it spawns (the cold
  open's lent `getaway` aside). Arcs come before their jobs; contracts need
  a yard. `CONTENT_LIMITS` caps each list (64 places, 32 payphones,
  64 frenzies, 200 packages, 32 races of up to 40 points, 120 jobs…).
- **Writing** (`serializeContent`) is canonical like the rest: one entry
  per line, a job as its header line and its intro, outro and steps
  blocks, empty lists left out. `tests/mapContent.test.ts` checks the City
  file is its own rewrite, every job's references, and Low Key's snapping.
- **Playing it**: `content()` (game/content.ts) is the current world's
  content resolved once at load (memoised; modules read it at their top
  level, so content.ts imports only leaves). `placeJobs` fills in each
  job's `at` points, with the safehouse and export bay where the City's
  map edits move them (systems/missionsData.ts `buildMissions`).

## Saves

Low Key's save key is `curbside.save.lowkey`, the map's id (`lowkey`).
Keys for other map files follow `curbside.save.<id>` (stage 2 onwards). A
player's map kept on this device plays as the world `custom:<id>`, its
save `curbside.save.custom:<id>` ([map-editor.md](map-editor.md)); MY
MAPS on the title keeps them ([ui.md](ui.md) *MY MAPS*: a deleted map's
progress can stay, and comes back with the map imported under the same
id).

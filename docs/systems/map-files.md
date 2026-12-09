# Map files

A map as one JSON file: what an author decides is stored, what the game
works out from it is derived at load. Plan and stages:
[../MAP_FORMAT.md](../MAP_FORMAT.md). Low Key ships as
`src/world/maps/lowkey.json`; the City is still generated (stage 5).

## The format (`world/mapFile.ts`, version 1)

```json
{
  "format": "curbside-map", "version": 1,
  "id": "lowkey", "name": "Low Key", "author": "", "seed": 1337,
  "places": { "spawn": {"x":0,"z":0,"heading":1.43}, "police": {…, "bays": […]}, "fire": {…, "frontX", "frontZ"}, "hospital": {…, "bayX", "bayZ"} },
  "surfaces": [ {"id":"island","kind":"land","ground":"grass","poly":[[x,z],…]}, {"id":"beach","kind":"land","ground":"sand","poly":[…]} ],
  "roads": { "nodes": [{"id":"n0","x":…,"z":…,"control":"signal"}, {"id":"n9",…,"barrier":true}], "edges": [{"id":"e0","a":"n0","b":"n1","style":"boulevard","width":24,"median":4,"lanes":[2,2],"major":true,"speed":14,"via":[[x,z]]}] },
  "lots": [{"id":"L0","kind":"shop","x","z","rot","w","d","h","wall","roof","sign":"LOW TIDE BAR","seed"}],
  "pads": [{"x","z","rot","w","d","bays"}],
  "piers": [{"id":"pier0","x","z","rot","length","width","lamp"}],
  "boats": [{"x","z","rot","length","paint"}],
  "slips": [{"pier":"pier3","side":1,"x","z","rot"}],
  "parking": [{"x","z","heading"}],
  "props": [{"kind":"palm","x","z","heading","scale"}]
}
```

- World metres on the game's x/z; angles in radians (vehicle convention:
  facing (sin, cos)). Written to the centimetre and 1e-4 rad.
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
  short of it (Low Key's causeways' far ends).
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
  1,500, props 12,000, outline points 4,000). Names are text only (trimmed,
  ≤ 40); the UI escapes them.
- `serializeMapFile(map)` is canonical: fixed key order, one entry per line,
  rounded numbers. A committed file must equal its own rewrite (tested).
- `world/shippedMaps.ts`: `LOW_KEY_MAP` (bundled, ~140 KB, 32 KB gzipped,
  read at load; throws if a shipped file doesn't read) and
  `lowKeyIsland()` (the island the game plays, for tests).

## Loading (`world/mapIsland.ts`)

- `islandFromMap(map)` → `LowKeyIsland`: the road graph from the specs,
  coast and beach, lots (sign names to indices), pads, piers, boats, slips
  (pier ids to indices), props (blink phases seeded), parking, spawn and
  stations; then lowKey.ts `finishIsland`, shared with the generator: lamp
  heads (each street lamp's arm, `LAMP_ARM` the way it faces; pier ends),
  collision (lots' walls as rotated boxes, a 0.8 m trunk under every palm
  and tree, a 0.6 m post under every lamp, the barriers), `roadEnds`
  (across each `barrier` dead end, `ROAD_END_BACK` short of it and 2 m
  past either edge; across each end at a junction of a closed or
  pedestrian road, kerb to kerb 1.6 m past the stop line, its barrels on
  the line; drawn by islandDressing.ts), bounds (coast and junctions + 60 m).
  islandWater.ts counts a road as dry over the water if any of its
  centreline runs off the land (the causeways).
- `buildIslandWorld(map = LOW_KEY_MAP)` (islandWorld.ts) dresses it as
  before: field, lamp table, water, power lines, dressing, carts, extras,
  bus stops, clutter, parked cars, seaside.
- `mapFromIsland(island, { id, name })` writes a generated island out
  (before `buildIslandWorld` adds to its props).

## Low Key's file and the generator

`maps/lowkey.json` is `generateLowKey(1337)` written out.
`tests/mapFiles.test.ts` checks the committed file equals a fresh export
(so a generator change shows up as a file diff) and that the file's island
matches the generator's to the rounding. To write it again:
`CURBSIDE_WRITE_MAPS=1 npx vitest run tests/mapFiles.test.ts`. Once the
editor edits Low Key (stage 4) the file becomes the source and that check
goes. Rounding to the centimetre moves some seeded scatter (a kerbside
mattress or two); tests that count rare scatter look over a few seeds.

## Saves

Low Key's save key is `curbside.save.lowkey`, the map's id (`lowkey`).
Keys for other map files follow `curbside.save.<id>` (stage 2 onwards).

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
  "roads": { "nodes": [{"id":"n0","x":…,"z":…,"control":"signal"}], "edges": [{"id":"e0","a":"n0","b":"n1","style":"boulevard","width":24,"median":4,"lanes":[2,2],"speed":14,"via":[[x,z]]}] },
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
  keeps them as `RoadGraph.specs`), not the 2 m samples. `lanes` is
  `[a→b, b→a]` and must match until one-way roads (stage 2). Styles:
  `boulevard`, `street`, `lane`, `causeway`.
- **Surfaces**: the first grass outline is the coast, the first sand the
  beach (one each until stage 2).
- **Signs** are names from lowKey.ts `SIGNS` (an unknown name draws none).
- `seed` seeds what's scattered at load (blink phases, the dressing,
  extras, clutter, power lines, parked cars, the seaside).

## Reading and writing

- `parseMapFile(textOrJson) → { map, problems }` never throws. Bad entries
  are dropped with a reason (unknown kind or style, an edge to a missing
  node, a repeated id, lanes that differ). It refuses the whole map (null)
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
  and tree, a 0.6 m post under every lamp, a barrier across each causeway's
  far end), `roadEnds`, bounds (coast and junctions + 60 m).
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

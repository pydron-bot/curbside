# Map files: every map as data

The owner's request (2026-12-09): the map editor didn't support Low Key, so
rework maps so they're flexible. Every map becomes one data file (roads,
land and water, buildings, props, places and content), loaded by one engine
and made in one editor. Players can make maps and share them as files.
How the format works now: [systems/map-files.md](systems/map-files.md).

## Decisions (with the owner)

- **Whole-map files.** The file is the map. The generators run once to
  write today's maps out.
- **Flexible means:** brand-new maps made in the editor, curved roads in new
  cities, maps exported as files players can share.
- **Port fidelity:** near enough; small differences in look are fine.
- **Content is map data:** missions, races, payphones, frenzies (and
  packages, gangs, the safehouse, the docks), so new missions can be added
  as data. A new kind of mission step still needs code once.
- **Saves:** no migration needed (one tester).
- **Low Key's content:** a small starter set (safehouse, payphones, a couple
  of races, frenzies, packages).
- **Size cap for player maps:** 2 × 2 km (`MAP_MAX_EXTENT`).
- **Bridges and overpasses:** in v1 (stage 2b).
- **Authoring:** desktop only.
- **The City:** recommended to convert it onto the road graph in stage 5
  rather than keep the grid as a test area; its name after that is open.

## Stages

Each stage is its own branch and release, smoke-tested.

1. **Format and loader; Low Key from a file.** *(0.58.0)* `world/mapFile.ts`
   (types, `parseMapFile` that never throws, canonical
   `serializeMapFile`), `world/mapIsland.ts` (`islandFromMap`,
   `mapFromIsland`), `maps/lowkey.json` written from the generator, and the
   game boots Low Key from it. The generator and the file share
   `finishIsland` (lamp heads, collision, the causeways' ends, bounds).
2. **One map engine.** *(0.59.0; 2b in 0.61.0, [decks.md](systems/decks.md))* One map interface instead of the `ISLAND` switches,
   the empty-blocks tricks (`city.blocks.length === 0`) and the hook
   installs; spawns on lanes rather than the 64 m lattice clamped to
   ±512 m; extents from the file (radar, teleport map, observe camera);
   graph upgrades: one-way (`lanes: [a→b, b→a]`), closed and pedestrian
   roads, junction controls (signal, stop, give-way) and priority instead of
   `kind === 'boulevard'`, styles split from behaviour (`causeway` →
   flags); several land, water and sand shapes; named area outlines in
   place of the five District slots. The City stays on the grid behind the
   same interface. **2b:** bridges and overpasses: edges with a height
   profile, decks drawn and solid, lookups, collision and the sim by
   level, water and roads underneath.
3. **Content as data.** *(0.62.0)* A `content` section (payphones, frenzies, packages,
   races as checkpoint lists, gangs, arcs, jobs with steps) and its loader;
   the City's 24 jobs written out as data, the story wiring (opening job,
   side-modes gate, shop unlock, Vex's contracts, Pike's stop) as job
   fields; Low Key's starter set; `placedContent` (0.57.1's stopgap) goes.
   Places become positions with a snap hint (`kerb`, `lane`, `pavement`) or
   a named place; routes become point lists snapped to the graph. Done as
   planned, with 25 jobs (the City's 12 + 13): the City's content was
   `maps/cityContent.json` (written once from the old tables, the script
   in git history at `tools/content/cityContent.mjs`) and is in its map
   file since stage 5; Low Key's is in its file.
4. **The editor for map files.** *(0.63.0, [map-editor.md](systems/map-editor.md))* Reuses today's view, undo, picks, CHANGES,
   IMPORT/EXPORT and PLAY ON; new tools: NEW MAP, roads (junctions, curve
   handles, edge and junction panels), shapes (land, water, sand, parks,
   areas), lots and pads, props and fills, places, content, checks.
   Done with PLAY ON on a player's map kept on this device (world
   `custom:<id>`, its own save); jobs, gangs and arcs edit as file text
   only. Low Key's file is the source now (the generator-equality test
   went).
5. **The City on the graph.** An exporter writes it as a graph map; urban
   buildings and ground on the graph renderer; the grid-only features
   ported (wrong-way smoke, delivery routing, RACE CRASHER, stinger
   placement, road works, breaches, fleeing suspects); the grid code and
   the grid editor removed. *(0.65.0: the exporter, the
   City's file and the urban renderer, the features ported, The City
   playing from its file and the grid editor removed are done
   ([map-files.md](systems/map-files.md) *The City's file*), and the City
   looks as the grid's did (*City streets*: its junctions, crossings,
   asphalt, arrows; its buildings' plans and people, umbrellas, carts and
   car parks from the file), so a grid save carries over whole. After
   0.66 the grid code went: the generator, its roads, ground, lamp
   lattice and map edits, the trial city sizes and `cityContent.json`;
   the City's file is `maps/city.json`.)*
6. **Player maps on the title screen.** MY MAPS, IMPORT, delete, rename.
   *(0.66.0: MY MAPS on the title lists the maps kept
   on this device with PLAY, RENAME, EXPORT and DELETE (its progress kept
   or deleted too) and IMPORT (picked, or dropped on a desktop: the
   reader's reasons shown, a taken id replaced or kept both), on the phone
   too; MAP EDITOR from it on a desktop ([ui.md](systems/ui.md) *MY
   MAPS*). With it, taxi fares and the Chaos Run count toward any map's
   100% where they run, each map's own save
   ([progression.md](systems/progression.md) *Completion per map*).)*

## The inventory (0.57.0)

What depends on the map, found before stage 1:

- **Two switches.** `ISLAND` (mapChoice.ts) picks the world at load and is
  read in main.ts, progressSave.ts and shaderLib.ts (the lamp GLSL). The
  rest goes through hooks main.ts installs for the island (`useLanes`,
  `useRouter`, `useRoadblocks`, `useWalks`, `usePigeonSpots`,
  `useIslandScenes`, `useKerbs`, `useAreas`, `useWetGround`) and through
  the island's fake `City` (`blocks: []`), which landmarks.ts, civic.ts and
  streetSpots.ts take to mean "use the stored stations".
- **Grid constants everywhere.** `BLOCK_SIZE`, `HALF_EXTENT`,
  `BLOCKS_PER_SIDE` are fixed at load, imported by ~68 files and compiled
  into every shader (`UB_HALF`, `UB_BLOCK`, `UB_BLOCKS`). The radar,
  teleport map and observe camera clamp to the city's extent (±551 m).
- **Simulation.** Dual (grid and graph paths): traffic, pursuit,
  roadblocks, crowds, dogs, pigeons, gulls, incidents, most scenes, bus
  stops, ramps, routing. Grid only: wrong-way smoke, delivery routing,
  RACE CRASHER and the modes' races, stinger placement, road works,
  breaches, `fleeAxis`, test teleports, the editor. *(Stage 5: all run on
  the graph now; the grid's paths and editor are gone.)* Island only: water,
  sinking and swimming, the shark, boats, the seaside. Traffic, police and
  route-ahead spawns sample a 64 m lattice even on the island.
- **Rendering.** The island path (ground, paving, buildings, sky, lamp
  field, signal glows) reads only the island's data: close to a general
  graph-map renderer. Island-specific: one coast ring, land always grass,
  the Keys building styles and sign list, the causeway kind. Missing for a
  graph city: tall buildings, roof kit, awnings, neon, plazas and parks.
  *(Stage 5: all there, and city streets drawn as the grid's.)*
- **Content.** The story (24 jobs), payphones, safehouse, frenzies, races,
  packages, gangs, docks are code tables in grid coordinates; until 0.57.1
  they ran on Low Key at the City's metres. The mission engine itself is
  data-shaped (12 step kinds, 5 fails, ~13 actions, no per-job code); what
  isn't data is how jobs name places and the story wiring. Rosters, ambient
  scenes, lifts and deliveries are derived and work on any map.
- **Saves** are per world (`curbside.save`, `curbside.save.lowkey`; the
  trial sizes' `curbside.save.city<N>` went with them); people memory
  checks a roster signature.
- **Graph gaps for a city.** No roundabouts or levels. One-way, closed and
  pedestrian roads, stop and signal junctions, main roads, dead ends,
  widths, medians and lanes each way are there.

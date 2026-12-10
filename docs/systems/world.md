# World

The Blender models for the street, the landmarks and the vehicles
(`public/assets/props.glb`, `pickups.glb`, `debris.glb`, `heli.glb` and the
new roots in `vehicles.glb`; see `docs/BLENDER_TODO.md`). Until a GLB
arrives the old box stand-ins draw; when it does they're dropped for good
and every new program is compiled behind the current frame.

- **Prop models** (`render/propModels.ts`): each GLB root is merged into
  one geometry with a colour and a *surface class* per vertex, taken from
  its material name: `lamp` glows at night, `light_red/amber/green` follow
  the signal cycle, `police_lamp` pulses, signs and crate stripes are
  self-lit, hazard paint catches the light, the ramp deck gets chevrons,
  red tips blink, `searchlight`/`siren_*` flash, `frenzy` takes the
  instance tint, `booth_roof` can be cut away.
- **Families** (`render/propBatch.ts`, `render/propChunks.ts`,
  `render/worldProps.ts`): a family's models are packed one after another
  into a vertex texture (RGBA32UI, two texels a vertex: position and
  surface class; normal and colour as half floats), and each prop is drawn
  as a few *chunks*, instances of a fixed run of vertices (the size picked
  per family from its models: 126 for `street`, 156 for `roofs`, a whole
  288 for `lamps`) that the vertex shader pulls from its own model's
  stretch, dropping the run past the model's end. So a prop runs only its
  own model (rounded up to whole chunks), and a family is still one draw
  call (and one in the shadow pass) with no WebGL extension: `lamps`,
  `street` (traffic lights, furniture, road works, carts and shelters),
  `roofs`, `trees`, `landmarks`, `things` (pickups, frenzy tokens,
  packages, roadblock barriers and cones, knocked-over props in flight)
  and `debris` (and `forest` on a map with one: [northridge.md](northridge.md);
  `PropBatch.dropped` counts props a refill left out for want of room). Static instances are bucketed in 32 m cells and the
  buffers (a copy per chunk) are refilled only when the view crosses a
  cell; per-frame ones are appended. One program for all of them, each
  family with its own vertex texture. Not `BatchedMesh`: it draws every
  instance as its own draw (on iOS through `WEBGL_multi_draw`, which
  Safari has had since 15 but ANGLE's Metal backend runs as a loop of
  draws; without it, as Firefox is, one WebGL call per prop), and it has
  no per-instance attributes for the props' phase, road, glow and tint.
- **Lamp short lists** (`world/streetLamps.ts` `lampsNear`,
  `render/shaderLib.ts` `lampList` / `UB_LAMP_LIST`): each prop, rubble
  chunk and flying car part carries the (at most two) street-lamp heads
  whose light can reach any of it, worked out on the CPU when it's placed
  (every frame for the moving ones), and lights from those at night
  instead of `ubStreetLight`'s walk of eight lamps per fragment. Every lamp
  left out is out of reach, so it's the same light at a quarter of the
  terms; anything bigger that more lamps reach walks the lamp table as
  before.
  Same program per family (a per-instance branch, no switch mid-play);
  rubble uses a `lampList` variant of the city's prop material, one more
  program compiled at start-up. The fx debris boxes were already on plain
  Lambert with no lamp light.
- **The City** is a map file (`src/world/maps/city.json`: world id `city`,
  saves under `curbside.save`) played on the map engine like Low Key. It
  was written once from the old grid generator (stage 5, 0.65), so its
  buildings, props, lamps and lights are where the generator put them;
  the generator, its map edits and its editor were removed after 0.66
  (`docs/HISTORY.md`). A few looks and lookups still read its 64 m
  lattice (`world/city.ts` `BLOCK_SIZE`, `BLOCKS_PER_SIDE`): steam vents
  (`world/steamVents.ts`), neon on wet roads (`render/neonReflect.ts`),
  building interiors (`world/buildingPlans.ts` `interiorAt`) and
  `districtOf` for a map with no areas.
- **Placement** (`world/islandWorld.ts`, `world/islandDressing.ts`,
  `world/landmarkProps.ts` `placeMapLandmarks`; pure, tested): a map's
  street props are its file's (lamps with the arm over the road, traffic
  lights, furniture, payphones, dumpsters, trees) plus what's derived at
  load: Low Key's dressing, the landmarks (spray booths with their mouth to
  the street, the export bay, the police sign and the safehouse door, the
  firehouse, race-start gantries with barriers and cones, ramp and kicker
  models), road works and bus stops. Nothing derived lands on a pickup, a
  payphone, a race start, the station or the safehouse door, in a bay's
  mouth, or on anything placed before it (a bucketed room check,
  `world/kerbs.ts` `Placer`).
- **Lived-in clutter** (`world/islandClutter.ts`, tested in
  `tests/clutter.test.ts`; 0.54.0): sixteen small props.glb models in the
  `street` family (no draw added; `CLUTTER_KINDS`), placed after all the
  other furniture from streams of their own. The City's (shrubs on the
  parks' grass, hedges, pots, bin bags and boxes by the dumpsters, junk
  on the waste lots) are props in its map file. Low Key (`clutterIsland`, after the bus stops, clear of every
  prop, pickup, parked car, cart and building box, the rotated `obb`
  where there is one, and of the roads' sidewalks segment by segment):
  front planting and palmettos in the yards, pots at doors, bikes,
  flamingo pairs, agaves, lawn chairs, bin bags out by the sidewalk,
  kayaks and surfboards at houses near the water; pots or palmettos at
  shop corners and boxes, pallets and bags out the back; lobster traps,
  pallets and a cooler round the boathouses; coolers by a third of the
  beach umbrellas, kayaks and boards on the sand; agaves and palmettos
  along the verges (about 1,000; some 20 ms of the island's build).
  Pots, bags, boxes, pallets, flamingos, coolers, chairs and bikes are
  knockables; the planting is drawn only. Every street prop kind has to
  be in `STREET_FAMILY` or `TREE_FAMILY` (`render/worldProps.ts`) or it
  never draws; the clutter test checks.
  Signs and ornaments (seven more kinds, also `CLUTTER_KINDS`): a
  `stop_sign` on the right kerb of each road into a junction without
  lights where three or more roads meet, facing the cars (Low Key: 1 m
  before each lane's end, off the carriageways; the City's are in its
  map file), and one `street_sign` name post per junction with lights. The stop sign's plate and the yard sign lean back so the
  overhead camera sees their faces. Low Key's yards add a `mailbox_post`
  (in a tint from `MAILBOXES`) beside the driveway's mouth at 90% of
  houses and 70% of trailers (by the path if there's no driveway), and
  sometimes gnomes (18%), a bird bath (14%), a wishing well (5%, houses)
  and a FOR SALE `yard_sign` (7%). All are knockables.
  Litter and junk (0.57.0, six more kinds, `JUNK` in `check_assets.py`):
  `tyres`, `mattress`, `milk_crates` (tinted, `CRATES`), `old_sofa`
  (tinted, `SOFAS`), `old_fridge` and `loose_litter` (cans, a cup, a
  bottle, a packet, paper; drawn only, not knockable). Low Key (`junk`, its own stream after everything
  else): tyres, sofas and fridges in trailer yards (30 / 16 / 8%; a few
  houses), a mattress or fridge out at the kerb, crates and litter behind
  shops and motels, crates round the boathouses, litter by 15% of the
  beach umbrellas.
- **Road works** (`world/roadworks.ts` `placeGraphRoadworks`,
  `tests/graphRoadworks.test.ts`): sites on two-way streets with a lane
  each way and room at the kerb (16 m, the City's), 0.75 a km, each
  closing the strip of road between the kerb and a traffic lane for 20–26
  m: a ROAD WORK A-frame facing the traffic, a taper of four
  cones out from the kerb, traffic barrels every 3 m (their lamps blink in
  a run along the line) with plastic barriers between them, two cones
  closing the far end, and behind them a mix of a trench and its spoil,
  steel plates, a skip, a mini digger and a portable toilet. The barrels
  stand `WORKS_EDGE` (5.95 m) from the centreline and a lane's traffic
  keeps to 4 ± 1.33 m (a bus), so traffic drives past without changing
  lanes; a driver pulling over for a siren stays in its lane along a
  closed kerb (`GraphSignals.kerbWorks`, set from `setRoadworks` at
  boot). Sites keep clear of the junctions. `tests/roadworks.test.ts`
  drives a car and a bus past every site, straight on, turning in from
  either side and pulling over for a siren: nothing knocked, nothing hit.
  `dressing.street.roadworks`: `{ lane, from, to, area }` (the lane, how
  far along it the site runs, the closed strip as a world rect).
- **Food carts and bus stops** (types in `world/streetStops.ts`; a map's
  from its file, `world/islandStops.ts` and `world/islandSpots.ts`): hot
  dog carts, coffee carts and fruit stands on the kerb line serving the
  pavement and just inside the parks and plazas; bus shelters on the
  building side of the pavement, open to the road, beside lanes with no
  works (one where Deacon Pike waits in Maple Flats). For people code
  (queues, a bus that stops), pure and the same every game:
  - `dressing.street.vendors: VendorSpot[]` — `{ kind ('food_cart_hotdog'
    | 'food_cart_coffee' | 'fruit_stand'), x, z, heading` (the serving
    side's facing, vehicle convention)`, serveX, serveZ` (where the first
    customer stands, facing the cart)`, queueX, queueZ` (unit step the
    queue grows along, down the pavement, away from the vendor)`, vendorX,
    vendorZ` (the vendor's spot, at the cart's end)`, setting ('kerb' |
    'park' | 'plaza') }`. The first three queue places are clear of
    anything solid; a kerb cart's queue stands on the walking line, so
    walkers will need to step round it.
  - `dressing.street.busStops: BusStop[]` — `{ x, z, heading` (the shelter,
    facing the road)`, waitX, waitZ` (in front of it under the roof's edge,
    clear of the walking line)`, stopX, stopZ, stopHeading` (where a bus
    pulls in, by the kerb beside it)`, lane, laneS }` (its lane and how far
    along it).
- **Stand-ins** (`render/propStandIns.ts`): props.glb has had models for all
  twenty round-2 kinds since 0.13.0 (10–120 tris each), so these now only
  draw for a kind the GLB lacks; each is a few boxes (five faces each, no bottom)
  tagged with the material names the GLB will use, so they light the same
  (`blink_amber` blinks, `ad_panel` / `screen` / `stripe_*` are self-lit,
  `roadwork_sign` / `barrier_orange` catch the light, `paint` takes the
  tint); a GLB root of the same name replaces its stand-in (a heavier real
  model costs only its own instances, not the family's). Contracts in
  `docs/BLENDER_TODO.md` §10.
- **Collision**: lamp posts, signal poles, bollards, dumpsters, planters,
  food carts and fruit stands, vending machines, ATMs, bus shelters (back
  and ends; open at the front, so people can stand inside), skips, mini
  diggers, portable toilets, payphones, booth and bay walls, gantry pillars
  and long barriers go into the `StaticGrid`. Hydrants, bins, newspaper
  boxes, mailboxes, benches, parking meters, recycling bins, bike racks,
  café tables, shopping carts and the road works' cones, barrels, barriers
  and signs, and race cones are *knockables* (`systems/knockables.ts`): a
  car through one at over 3 m/s sends it flying (`render/knockFx.ts`: a
  tumbling copy, dust and sparks, a 14 s geyser from a hydrant) and it's
  back 60 s later once out of sight. Long ones (benches, bike racks, café
  tables, work barriers, signs) meet people and cars as their box, so a
  barrier beside a lane is only hit by a car that leaves it. Roadblock
  barriers and cones go flying the same way. Steel plates and trenches are
  drawn only.
- **Poles** (`systems/poles.ts`, pure, tested; `render/poleFx.ts`): street
  lamps (both maps) and the city's traffic-light poles stay in the
  `StaticGrid`, solid, but a car closing on one at 9 m/s or more (a
  traffic light 11) snaps it, checked before the static collision each
  step: its box leaves the grid (`StaticGrid.remove`, back with `add`), the
  car keeps 75% of its speed (65%) and takes 30% of a wall's damage at that
  speed (before the player's crash share), and a `crash` with `prop` is
  heard. Slower, the car bumps off it as off a wall; a bike always does.
  The pole topples about its foot the way the car was going (nudged along
  the contact), quickening to the ground in 0.75 s (`toppleAngle`) and
  turning on itself so a lamp's arm lands on its side, with
  sparks and dust where it snapped and where it lands (a lamp's head pops
  in sparks), and lies there: the static prop is hidden and a copy drawn
  each frame as a dynamic instance of its family (no new draw call), with
  `PHASE_DARK` so its lamp and lenses stay dark. A lamp's light goes out:
  its head is put out of the street light in every shader by a uniform
  (`setLampsOut`, `uOutLamps`: 8 heads, the lying lamps nearest the view
  past that; nothing compiles, and the check only runs for lamps in reach
  while any is out). A traffic light's lens glows go out
  (`WorldProps.setSignalDown`); its junction's cycle runs on for traffic.
  Back up like the knockables: 60 s on, once the view is clear of it lying
  (15 m margin), or on a fresh run (`Poles.reset`); the map editor's live
  rebuild stands them all up (`Poles.replace`, `PoleFx.clear`). Bollards,
  power poles (their wires), trees and palms (stout, and the swaying
  family) stay solid; parking meters and sign posts are knockables. Ids
  are street prop indices: `StreetProps.poles` (the city) and
  `LowKeyIsland.posts` (`finishIsland`) carry each pole's box, and
  `Dressing.poles` lists them (`polesOf`).
- **Traffic lights** (`world/signals.ts`, pure, tested): a 24 s two-phase
  cycle (9 s green, 2 s amber, a beat of all-red), offset per junction,
  stepped with the simulation. The lenses are lit in the shader from one
  uniform; the lit lens throws a glow and, at night, its colour on the
  lanes. AI traffic stops for red, and for amber it can stop for, and
  queues behind; panicking and urgent drivers (police, emergency calls)
  run them. Drivers see a long vehicle as a point per body circle
  (`traffic.ts: vehicleObstacles`), and a long driver keeps its gap from
  its own nose, so a bus or fire truck in a queue neither rams the car
  ahead nor gets driven into. **Turns give way** (calm drivers; panic and
  urgent ones don't): a left-turner waits at the line until nothing moving
  on the oncoming approach would arrive before it clears the crossing
  (longer for a long vehicle), and after a stop it gives the oncoming queue
  a 1.2 s beat to pull away; stopped oncoming cars (a queue, the opposite
  left-turner) don't count, so nobody waits on each other. A right-turner
  waits while anyone is already heading into its road. Once a turner pulls
  away from the line on green it is committed. Followers never go faster
  than they could stop from in the gap ahead, and waiting behind a car
  facing the same way trips the gridlock breaker 8× later (32 s, not 4: a
  queue moves on, a wreck or a car left in the lane doesn't). A busy-junction
  Monte Carlo (`tests/junctionTurns.test.ts`: 4 cars an approach, random
  turns, 40 runs with and without a long vehicle per queue) went from 49 and
  107 contacts to none, everyone through within three light cycles.
  Drivers whose trait has no pull-off beat of its own ([*City drivers*](city-drivers.md):
  the cautious and distracted have theirs) take a short one after standing
  still 1.5 s or more (a red, the car ahead): 0.25–1.15 s, hashed from
  their cruise speed (no draw), so a queue pulls away in a ripple; a driver
  giving way for a gap goes the moment it comes. Someone on foot (or a dog)
  in the lane never trips the gridlock breaker: drivers wait for them.
- **People crossing** (`systems/crowd.ts` `atKerb` / `roadClear`, tested in `tests/crossings.test.ts`): a walker who picks a
  crossing steps up to the kerb (each to their own spot along it), faces
  over and waits. At lights they go on the parallel road's green with more
  than 4 s of it left (`TrafficSignals.greenLeft`), and only if nothing
  is on the crossing or within 1.5 s of it (a red-runner, a turner);
  elsewhere, for a 4.5 s gap. Then their own reaction (0.3–1.4 s), so a
  crowd steps off in a ripple. Out on the road they walk briskly (at least
  0.72 × walk speed), and drivers treat them as 1.9 m wide (`pedObstacleWidth`)
  so a car pulling away on its green waits for a straggler about to step
  into its lane. Over a pedestrian street there's nothing to wait for. Each
  ped's traits come from a hash of their pace (no extra draws): the bold
  fifth cross against a red once their patience (6–24 s) runs out, if
  there's a real gap (mid-block jaywalking is a passer-by scene:
  [*City life: passers-by*](city-pedestrians.md)). Anyone held up
  far too long by a car sat on the crossing gives up and walks on round the
  block. Walkers also stop now and then on the pavement for 2–7 s to look
  in a window (not joggers). A scene borrowing someone drops their crossing
  or pause (`dropWalkPlans`), and nobody out on a crossing is borrowed
  (`passer`). The soak test (24 peds round a busy signalled
  junction with respawning traffic, 12 seeds × 90 s) checks nobody is
  struck, only the bold cross against the light, and both get through.
- **Pickups, tokens, debris**: pickups are the pickups.glb models (drawn
  ×1.7 so they read from the camera) with their rings and bob; frenzy
  tokens spin and bob in the frenzy's colour; an explosion throws a run of
  car parts (door, hood, bumper, wheel, panels) in the car's paint.
- **Vehicles** (`entities/vehicle.ts`): muscle car, limo, police SUV, SWAT
  truck, ambulance, fire truck, garbage truck, tow truck, ice cream van,
  bus, scooter and police bike, each with its own handling, health, engine
  sound, skid wheels and a collision body sized to the model (a row of
  circles: a 12 m bus is five, a bike is two narrow ones;
  `VEHICLE_BODIES`, `physics.ts: bodyOf / carCircles / bodyDistance`).
  Traffic mixes them in by `TRAFFIC_MIX` (buses, limos, the trucks and the
  vans are rare), taxis, ambulances, fire trucks and the rest in their
  livery. Half the ambulances and fire trucks are on a call: lights,
  siren, 17 m/s, and traffic pulls over for them as for the police (take
  one and its lights go off). The ice cream van plays its jingle every 9 s
  within 70 m.
- **Two-wheelers**: the scooter and the police bike get off the line and
  turn quicker than a car, lean into turns (`bikeLean`, from the sideways
  pull; upright in the air), and carry a rider (`CharacterModel.riding`
  plays `Ride`, seated on the model's `<arch>_seat`). An impact over
  8 m/s throws the rider over the bars (knocked flat, hurt if it's you;
  a hit-and-run if your car did it) and leaves the bike on its side,
  scraping to a stop; whoever gets on stands it up. A police bike's light
  flare and road wash are bike-sized. A scooter is parked at the spawn corner and a few ride
  in traffic.
- **Police helicopter** (`render/heliModel.ts`): heli.glb as one mesh, one
  draw call and no shadow pass (the shadow and the searchlight pool on the
  ground stay faked); the rotors spin in the vertex shader, the
  searchlight glows and the belly strobes flash. It flies at a share of
  the camera's height on the line from the camera to its ground position,
  so it's always over its own shadow on screen.
- **Budget** (whole frame, `?debug`): on the iPhone 15 Pro profile 41 on
  foot by day, 42 at night, 43–49 driving (44 / 47 / 50 / 47 before); on
  desktop 55 / 58 on foot, 51–55 driving (57 / 60 / 63 / 60 before) —
  the families replaced more stand-in meshes than they add. Busy scenes:
  a signalled junction at night 43 (phone) / 60 (desktop), six heavy
  vehicles in view 53 / 69, a 5-star chase with the helicopter 59–64 on
  desktop. Programs: 30 on desktop, none compiled after start-up (the
  helicopter included: it is drawn speck-small for two frames on load). No
  light is ever added; nothing allocates per frame (knock-overs and debris
  write into preallocated buffers).
  Street props round 2 (iPhone profile, same spots before → after, on foot,
  2026-11-01): spawn 49 → 49, a road-works site 43 → 43, a downtown street
  with carts 33 → 33, a plaza 36 → 36; wider views (camera at 32–45 m)
  31–51 → 32–52 (a call or three either way with the people in view). No
  new draw call or program; the cost is vertices: the street family went
  from 3,276 to 5,976 vertices per instance (every instance runs every
  model's, the others dropped early), and 17–88 street instances are in
  view (capacity 1,100), so the scene's submitted triangles rose about 1.6×
  (e.g. 253k → 438k on the plaza).
  Vertex pulling (iPhone profile, 852×393, medium tier, on foot, seed 7,
  2026-11-01; whole-frame triangles submitted by day, and the prop
  families' vertex-shader runs, lit and shadow pass): spawn 190k → 47k
  triangles (props 475k → 45k vertices), a road-works site 294k → 32k
  (854k → 68k), a downtown street 125k → 48k (267k → 35k), a plaza 304k →
  49k (834k → 67k); night the same. Draw calls unchanged (props 6–10 of
  24–46); programs 22 → 23 (the rubble variant), none compiled after
  start-up. Screenshots at the same spots, day and night, match to a few
  stray shadow-edge pixels; rubble and car parts drawn from their lamp
  lists and forced onto the lamp table in the same frame match exactly.

`world.dressing` (`buildIslandWorld`: `{ street, landmarks, solids,
knockables, poles }`) is what `main.ts` reads before building the
collision grid; `look.props` (`WorldProps`) is the renderer side:
`setLandmarks`, `knock(id)` / `restore(id)`, `setSignalDown(id, down)`, `begin(view, …)` / `end()`,
and the `things` / `debris` families other presenters add to per frame
(`addMatrix`, `add`). `GraphSignals` (`main.ts: signals`, from
`useGraphWorld`) drives the lights for traffic and the renderer.

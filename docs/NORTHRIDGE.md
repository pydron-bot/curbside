# Northridge: the forest map

The owner's request (2026-12-10): a third map, "a forested area with
spread out homes and businesses", still with a police station, fire
station, hospital and a junkyard for the tow trucks; no water, so
mountains all round to keep players in; another bridge on the north to a
future map; evergreens, shrubs, rocks strewn about, dirt and gravel roads,
different wildlife; pushing the size limit as a test. Working name
**Northridge**.

The models it needs are requested in
[BLENDER_TODO.md](BLENDER_TODO.md) §17; everything below can be built on
stand-ins before they land. How the map engine works:
[map-files.md](systems/map-files.md), [low-key.md](systems/low-key.md),
[decks.md](systems/decks.md), [crossing.md](systems/crossing.md).

## What the engine can do for terrain

- **The ground is flat.** The ground is one quad at y = 0
  (`render/island/islandGround.ts`, no depth, filled after the paving).
  The sim is 2D: the only heights are a deck's (bridges and overpasses:
  road edges 1–12 m up, ramps no steeper than 1 in 4, junctions on the
  ground, parapets the whole way, the crowd stays below) and a car in the
  air. Hills you can drive on would mean a height under everything
  (cars, people, props, marks, shadows, the ground's shader). That's a big
  engine project, not part of this map.
- **Collision ignores height.** `StaticGrid` meets circles with boxes in
  plan, so a wall stops a car in the air, people, bullets and grenades.
- **The camera looks straight down** (45° lens, 20–24 m up on foot on the
  phone, 26–58 m driving; Angled is 45° from vertical, far plane 400 m).
  From overhead a mountain shows as its plan: lit and shaded slopes, snow,
  its shadow, and its sides only near the screen's edges, where tall
  things lean outward. As you drive along it the high parts slide past
  faster than the ground. That's what sells the height. Anything near the
  player and taller than about half the camera's height swells toward the
  lens, so the ring stays low where you can get close.

## The mountain ring (the plan)

- **Mountain grounds** in the map file: a new surface kind `mountain`, a
  polygon of impassable raised ground (the ring as one C-shaped outline
  round the valley, plus spurs and a crag or two). Not counted in
  `mapExtent` (like water), but capped at 400 m past it, so the valley
  itself can use the full 2 × 2 km.
- **The skirt**, drawn in code: a height field over each mountain ground,
  its height from the distance in from the edge (a field baked at 8 m, as
  the coast is at 2 m) plus noise: about 5 m at 20 m in, under 12 m for the
  first 40 m, 35 m by 120 m, peaks of 60–90 m at 250 m and beyond, where
  the camera never gets near. Shaded in its own program by slope and
  height: scree and rock on the steep, painted conifers on the gentle,
  snow on top; cloud on the peaks at dawn. Cut into ~16 sectors so only
  the ones in view draw (1–3 draws, and as many in the shadow pass). In
  the Angled view the back peaks hide the horizon; the sky's horizon band
  gets a far range painted on it (no draw).
- **Blender pieces at its foot** (§17.4): cliff faces every ~18 m along
  the edge, talus fans and crags, so up close the edge is crags, not a
  smooth slope; conifers and boulders on the lower slopes (from the forest
  family, set on the skirt's height).
- **Stopping the player**: a wall of rotated boxes along every mountain
  edge, 4 m thick, in the `StaticGrid`. It stops cars (flying ones too),
  people and shots. No road leads in except the north pass, a corridor cut
  in the ring and walled both sides. Nothing spawns there (spawns are on
  lanes and walks), and the observe camera and teleports keep to the
  bounds.

## Size and layout

A square of 2,000 m (x −1000…1000, z −1000…1000; north is −z). The valley
floor is about 1,900 m east to west and 1,700 m north to south, about
3 km², two and a half times the City. The ring rises round it, beyond the
square.

```
 north (−z)
 ^^^^^^^^^^^^^^^^^^^^^^^^^^^^ |run-on| ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
 ^^ ~~~~~~~~~~ the gorge ~~~~ |=cut=| bridge ~~~~~~~~~~~~~~~~~~~~~~~~ ^^
 ^^  LOOKOUT RIDGE            |     |       THE PASS         quarry   ^^
 ^^  campground, lookout      |     |       ski lodge (idea)          ^^
 ^^                           |     |                                 ^^
 ^^  CEDAR HOLLOW  =====Ridge Road==+==Ridge Road=====  MILL FLATS    ^^
 ^^  cabins on dirt loops     |     |      sawmill, burner, log decks ^^
 ^^  ranger station           |  NORTHRIDGE  junkyard, trailer park   ^^
 ^^                    Main St: store, diner, gas, lodge, bar,        ^^
 ^^                    church, police, fire, clinic, school           ^^
 ^^  farms         ELK MEADOW: meadows, aspens, barns, drive-in       ^^
 ^^^^^^^^^^^^^^^^^^^^^^^^^^^^ tunnel (closed) ^^^^^^^^^^^^^^^^^^^^^^^^^^
 south (+z)                Route 9 runs up the middle
```

- **Route 9**, the spine (style `highway`, 14 m: a lane each way, gravel
  shoulders, no sidewalks, `major`, 22 m/s), from a closed tunnel in the
  south ring up through Elk Meadow, the town and the forest to the pass and
  the gorge bridge. About 2 km.
- **Northridge**, the town, where Route 9 crosses **Ridge Road**: Main
  Street a few blocks long with sidewalks, kerbside parking, street lamps
  and two sets of lights. Street lamps here, at the mill and at the
  junkyard, and nowhere else.
- **Ridge Road** (paved, no sidewalks out of town) east to Mill Flats and
  west to Cedar Hollow. Off it and Route 9, **gravel roads** (8–9 m, a
  lane each way, 13 m/s) to the outlying homes and businesses, and **dirt
  roads** and logging tracks (6–7 m, 10 m/s) deeper in.
- **Mill Flats** (east): the sawmill and log yard, the wigwam burner, the
  junkyard, a trailer park, the quarry up toward the pass.
- **Cedar Hollow** (west): cabins spread along dirt loops in dense forest,
  the ranger station on its edge, the campground north of it.
- **Elk Meadow** (south): open meadows with aspen clumps, farms with barns
  and silos, the drive-in; where the elk graze.
- **Lookout Ridge and The Pass** (north): forest up to the gorge's rim,
  the fire lookout on a spur, Route 9 to the bridge.
- About 30 km of road (the City has 35), ~180 junctions and ~240 edges
  (caps 400 / 600); ~330 lots (cabins and houses ~220, trailers ~40,
  shops ~35, farm buildings ~12, civic 6), so a roster of ~700.
- Areas (in the five District slots): NORTHRIDGE (`oldtown`), MILL FLATS
  (`industrial`), CEDAR HOLLOW and ELK MEADOW (`residential`), THE PASS
  (`arts`, for want of a better slot).

## Stations and the junkyard

All as on the other maps, from the map file's places and lots:

- **Police station** on Main Street (`places.police`, a `police` lot,
  cruisers in its bays). Units drive out of it, so on a map this size a
  call at the far end takes a while.
- **Fire station** on Ridge Road just east of town (`places.fire`, the
  `fire_station` model). A wildfire (see *Ideas*) would be its big night.
- **Hospital**: NORTHRIDGE MEDICAL, a clinic on Route 9 at the south edge of
  town (`places.hospital`, ambulances in its car park).
- **Junkyard**: NORTHRIDGE SALVAGE at Mill Flats, the content's `yard`
  place (where towed cars are paid for), dressed
  with car stacks, wrecks, the crusher and a chain-link fence (§17.6).
- A respray at the gas station's garage (`places.sprays`), the safehouse a
  cabin garage near town, the export bay the mill's loading shed.

## Surfaces

- **Grounds**: the base land is forest floor; over it `woods` (open
  forest), `meadow`, lawns round the homes, `gravel` (yards, lots,
  pull-outs, the mill and junkyard), `dirt` (farmyards, the quarry), and
  `mountain`. New ground kinds in a rural variant of the ground shader
  (one more program, Northridge only): needle litter, moss, fern and root
  patterns under the forest (dark, so the gaps between trunks read as
  forest); long grass with lupine and paintbrush in the meadows; gravel's
  scatter; packed dirt with ruts and, in rain, mud and puddles. Making the
  forest the base keeps the surfaces under the cap (64; 128 would be
  safer).
- **Road styles**: `highway`, `gravel` and `dirt` in the paving shader
  (same program): gravel loose-edged into the verge with two worn tracks,
  dirt with a grass crown and ruts, no kerbs or markings on either; the
  highway's white edge lines and yellow centre. Outside town the walkers
  use the verges (no sidewalk ribbons), and crossings are only in town.
- **Driving on them**: a `surfaceAt(x, z)` (the road's style, else the
  ground's kind) feeds the vehicle step a grip and drag (gravel ~0.8,
  dirt 0.75, mud 0.6, forest floor 0.7 with a lower top speed, meadow
  0.85), so slides are longer and rally-like off the tarmac. A dust plume
  behind every car on gravel and dirt when it's dry (the lawn dust,
  generalised; capped), gravel spray in a slide, brown scuffs instead of
  black rubber, a gravel crunch under the tyres in the audio.

## Vegetation

- **How dense**: forest over about 60% of the valley. Deep forest is
  stands (a `fir_stand` is six trees on one 13 m footprint, one instance)
  every ~150 m², open woods a tree per ~80 m², meadows a tree per ~600 m²
  with aspen clumps. Roads are lined by a wall of single trees set 6 m
  back (8 m on the highway); every lot has its own clearing. About 8,000
  stands, 15,000 single trees and 10,000 undergrowth, rocks and logs:
  about 33,000 instances, made at load from the seed in keyed streams per
  64 m cell (editing one corner doesn't reshuffle the rest), none of them
  in the map file (whose props cap is 12,000; the file stays small).
- **Drawing it**: a new `forest` family (one draw, one in the shadow
  pass, the same program as every prop family, sway and dapple included).
  Static instances bucketed in 32 m cells as now; capacity ~1,000 in view.
  While the camera is high (over ~40 m, driving fast) the `_far` models
  swap in. The crowns overlap and hide most of the ground, and the dark
  forest floor fills the rest. No `discard` in the lit pass, so the
  iPhone's hidden-surface removal skips the crowns underneath.
- **Seeing the player**: crowns within ~7 m of the player on foot (10–14 m
  driving) shrink away in the vertex shader (as the spray booth's roof is
  cut, `ROOF_CUT`), in the lit pass only, so the player stays in the
  trees' shade. The Angled view's see-through cut works on the family as
  on every prop.
- **Collision**: trunks are solid (0.8 m; a stand's core 4 m), kept in a
  typed-array trunk grid rather than ~25,000 `Rect` objects. You can
  weave a car between them; the deep forest is slow going.
- **Tiers**: low draws half the forest (a hash per instance) and has no
  shadow map anyway; high and medium draw all of it.

### Budget (iPhone 15 Pro, medium, worst spot: driving through dense forest by the ring)

| | Low Key now | Northridge (estimate) |
|---|---|---|
| Draw calls | 31–35 | 38–44 (forest +2, the skirt +2–4 by the ring, crows +1) |
| Programs | as now | +2 (the rural ground, the skirt) |
| Triangles, forest | – | ≤ 100k lit + ≤ 100k shadow |
| Triangles, other dressing and skirt | – | ≤ 35k + ≤ 20k |
| JS heap after GC | City ~61 MB | ≤ the City's + 15 MB |
| Boot | – | ≤ 1 s more than Low Key's on the phone |

## Wildlife

Built in stage 5 ([wildlife.md](systems/wildlife.md)) as below, except:
no bluff charge (the bear rears up and makes off), no hawk, a moose slows
the car that hits it but doesn't dent it, traffic brakes behind a moose
but doesn't honk, and the town doesn't talk about it yet.

Out of view within ~110 m of the player and gone past ~140 m unseen, like
the seaside's people (`systems/wildlife.ts`, pure; drawn in the `things`
family, no draw added). At most about a dozen in view.

- **Deer** in twos to fives at the forest edges and meadows, grazing and
  looking up. They cross the roads at game trails (DEER XING signs mark
  them), mostly at dawn and dusk. At night one caught in the headlights
  freezes for a beat (its eyes shine), then bolts.
- **Elk** herds in Elk Meadow by day. A **moose** now and then on a
  quiet road: it stands its ground, and traffic waits behind it and honks.
- **A black bear** at dusk and night by the bins at the campground and the
  town's edge: it stands up when surprised, bluff-charges someone on foot
  who gets too close (knocks them down, like a dog's chase but heavier)
  and runs from gunfire or a horn. **Raccoons** at the bins at night,
  **rabbits** in the meadows by day, **crows** in the town, the junkyard
  and the mill (flocks, as pigeons), a **hawk** circling over the meadows,
  an **owl** on a fence post at night that flies off silently.
- **Fleeing**: cars, runners, gunfire and blasts scatter them into the
  trees, away from the threat, steering round trunks. Lane drivers stop
  for an animal in the road as they do for a dog.
- **Hit by a car**, kept in the game's tone (nobody dies in Curbside): it
  goes over and lies stunned a few seconds, then gets up and bolts into
  the trees. No blood, nothing left lying. A deer dents the car like a
  bollard; a moose is a wall (the car comes off worst and the moose
  wanders off). Bullets don't hit animals: they're gone at the first shot.
  The town talks about it ("Someone hit a deer on Route 9").

## Weather and time of day

- **Valley fog** at dawn (the morning mist, extended): haze on the forest
  floor and round the trunks, banks lying in the meadows, cloud on the
  peaks, burning off by 9.
- **Rain** turns the dirt roads to mud (darker, puddles in the ruts, less
  grip) and darkens the forest.
- **Night** is properly dark outside town: moonlight, cabin windows, the
  gas station's canopy, the burner's glow, headlights. Stars in the Angled
  view.
- **Snow** (built; [effects-and-camera.md](systems/effects-and-camera.md)
  *Weather*): about a third of the showers fall as snow (rain's streaks as
  flakes), the ground, roads, roofs, crowns and the slopes whitening
  (`uSnow` like `uWetness`), the wheels' tracks dark on the roads, lower
  grip, and wet roads as it melts.

## The north bridge (a link to a map that doesn't exist yet)

Route 9 crosses the gorge on a deck (~10 m up over a ravine; the ravine
painted, or a sunken mesh that claims its pixels in the stencil as the
paving does, so the flat ground doesn't cover it), then runs on through a
notch in the ring to its end at the map's north edge, with the cut on the
bridge and the 250 m run-on laid out now, so nothing moves when the next
map arrives.

- The end node gets `barrier: true, link: "<next map's id>"` now (a
  placeholder id until the owner names it).
- **The loader treats a link to a world this build doesn't have as
  closed**: `linked` only if the id is a shipped world (`WORLDS`) or a kept
  map. Until then it's a barrier at the end with flashing barrels and a
  ROAD CLOSED sign in the notch, and the islanders say the road north isn't open yet. The editor's
  CHECKS says so. The day the next map ships with a road linking back,
  the bridge opens with no change to this file.

## What carries over

- **Unchanged, from the map's data**: police (station, units out of it,
  pursuits, roadblocks, the helicopter, the search circle), fire, the
  hospital and ambulances, tow trucks and the tow side job (`yard`),
  traffic, people on the walks, the roster (homes and jobs from the lots),
  barks, talk-to and memory, jobs, payphones, races, frenzies, packages,
  the shop and safehouse, the respray, exports, bus stops, taxi fares, the
  Chaos Run, lifts, deliveries, Borrowed Blues, the crossing.
- **New content data**: the map file (a generator,
  `tools/maps/northridge.py`, as the test lake's), its starter content,
  shop names appended to `SIGNS`, a line bank in a mountain-town voice
  (barks, talk, the player's prompts: Low Key's talk about the beach),
  a welcome sign, area names, a traffic mix (pickups, logging trucks, few
  taxis), crowd density by area, which city scenes run here (no buskers on
  a dirt road), a forest ambience (wind in the trees, birds by day,
  crickets and owls at night), the radar's palette.
- **New code**: mountain grounds (field, skirt, wall), the rural grounds,
  the road styles and verge walks, surfaces under the tyres, the forest
  (scatter, family, cut, far swap, trunk grid), wildlife, the closed link,
  the per-map traffic mix; snow if wanted.

## Build plan

Stages 1–5 need no models (stand-ins: §17's list). **Stages 1–4 are
done**, with §17 priorities 1–8 in, the title entry and the road from Low
Key (branch `claude/northridge-town`; how they work:
[northridge.md](systems/northridge.md)).

1. ✓ **The valley**: mountain grounds, the rural grounds and road styles,
   the closed link, the generator and `maps/northridge.json`, a hidden
   world (`?world=northridge`). Free roam with traffic, people, police,
   fire, ambulances and tows. Measure draws, heap and boot.
2. ✓ **The forest**: scatter, the family on stand-ins, the canopy cut, far
   swap, trunk grid, tiers. Measure with `tools/tune/framecost.mjs` on the
   iPhone profile at the worst spots.
3. ✓ **Loose ground**: grip, dust, scuffs, the crunch, mud in the rain.
4. ✓ **The town**: signs and building looks (log siding, chimneys, porches,
   false fronts), the line bank, welcome sign, traffic mix, scenes,
   ambience, the starter content. Then on the title screen.
5. ✓ **Wildlife**: deer, buck, elk, moose, bear, raccoons, rabbits, the
   owl and crows ([wildlife.md](systems/wildlife.md); branch
   `claude/northridge-wildlife`).
6. **Models** swapped in as §17 lands, in its priority order (1–8 in and
   drawn).
7. **Weather**: ✓ snow showers (owner's answer 3); valley fog to do.
8. **The owner's picks** from the ideas.

## Performance risks

- **Placement at boot**: several passes check every prop against every
  other (`island.props.every(...)` in the carts, clutter and bus stops);
  with 33,000 trees that's quadratic. The forest must go in last or behind
  the bucketed `Placer`.
- **The field bake**: 1,060² cells at 2 m (nine times Low Key's), its
  distance transform and textures (~5 MB each side, ~18 MB of scratch).
- **The forest's vertices**, twice (the shadow pass): the 100k budget
  holds only with stands and the far swap; the in-view capacity drops
  instances silently when exceeded, so measure the worst spots.
- **Overdraw** under the crowns: fine while nothing in the lit pass
  discards.
- **The skirt's shadow**: the sun's shadow box fits the visible ground; a
  peak beside it may not cast into it (check at dawn and dusk).
- **Dust**: a plume behind every car on gravel; cap it per car and in all.
- **The paving** of 30 km of road (about the City's +8 MB), and the map
  file in the bundle (~300–500 KB without trees).
- **The radar**: 2048 px for 2.2 km is under 1 px a metre (roads still
  read); 16 MB of canvas. Paint the forest as fills, not 33,000 dots.
- **CI**: a third map in the smoke test adds a profile's worth of time.

## Ideas (the owner wants all of them, rangers excepted)

- A logging truck that sheds its logs in a chase: they roll across the road behind it.
- A sawmill side job: drive a logging truck from a landing in the woods to the mill (Borrowed Blues duty).
- The wigwam burner glowing orange over Mill Flats at night.
- ~~A ranger station on the outskirts: rangers in green pickups patrol the forest roads.~~ No (answer 6).
- A fire lookout on a spur: walk up it and the camera pulls out over the valley. *(Placed; the camera pull-out isn't done.)*
- Wildfire as an event: a stand catches, spreads tree to tree, fire trucks and a water-bomber's shadow overhead.
- A campground: tents, campfires, campers who bark about bears.
- A drive-in: the screen plays at night, and the screen's a jump. *(Plays at night; not a jump yet.)*
- A quarry: a dirt bowl with ramps, a stunt playground. *(Done: crusher, two ramps, a kicker.)*
- Gravel rally races: checkpoints on the dirt roads in a cloud of dust.
- Deer in the headlights: at night they freeze in your beams for a beat.
- A moose standoff on Route 9: traffic backs up behind it.
- Lose the police in the woods: dense forest breaks line of sight, so stars fall faster.
- Bigfoot: a rare shape at the forest edge at dusk, gone when you get near; a photo is a big CRED bonus. *(Done: SIGHTING, 1,500, for getting within 14 m.)*
- A ski lodge at the foot of the north range, chairlift towers climbing the mountain. *(Done, in the west ring by Cedar Hollow; no cable or chairs.)*
- Snow showers, a snowplough on Route 9, snowmobiles. *(Done: the plough runs any road near the player in and after snow.)*
- Chainsaw-carved bears outside a carving shop on Route 9. *(Done, with its sign.)*
- A local radio station (folk and country) for the map.
- A covered wooden bridge on a dirt road over a dry creek bed (a low deck). *(Done, on the lodge road.)*
- An old mine entrance in the ring: a hidden package inside. *(Done.)*
- Hunting season: hunters in orange on the forest roads, shots far off, no animal ever hit. *(Done: in the woods, 3 days in 5; a shot scatters animals.)*

## The owner's answers (2026-12-10)

1. The name is **Northridge**.
2. You get there **by road from Low Key's east causeway** (its bridge is
   out today): the causeway's end links to Northridge, and it arrives on
   a road through a pass in the ring (the mist reads as mountain fog on
   this side). Also on the title like the other maps.
3. **Snow sometimes**: snow showers in the weather cycle, like the rain.
4. Animals hit are **knocked down, get up and run away**. **No heat**,
   ever.
5. The north bridge is **closed before it** (ROAD CLOSED on the near
   side). The map it leads to has no name yet: a placeholder id.
6. **Town police only**, no rangers. (The ranger station idea is a
   building at most: no ranger patrols.)
7. A **flat valley** inside the mountain ring is fine; drivable hills
   maybe later.
8. **Pacific Northwest signage** (DEER XING, MILE 12, general store).
9. A **starter set** of content, like Low Key's.
10. **All of the ideas** (the rangers excepted, per 6).

Also added from the owner's list (2026-12-10): a **tunnel portal** where
Ridge Road meets the ring (closed), a scenic **overlook**, a **water-bomber**
flying over now and then, and **valley fog** at dawn. The calls made for
the owner, open to change: hunting season is 3 game days in 5 (the run
starts in it), by day only; Bigfoot shows on 35% of dusks; the
water-bomber is 40% of Northridge's flyovers; the tunnel is closed; the
fog is 0.9 of the mist's density, at most 55%.

Later (2026-12-10): the dark forest floor is **fine**; AI drivers' grip
off the tarmac **equals the player's** (checked: every vehicle's ground
comes from the same `gripOf(surface…)` in main.ts); Northridge's heap
(53 MB then, 60 MB with forest.glb's models) is **fine**.

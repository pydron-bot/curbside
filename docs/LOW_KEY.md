# Low Key: the island map, and roads of any shape

The owner asked for a second map (2026-12-08): an island town in the
Florida Keys mood (low pastel shops with big signs, palms and flame trees,
car lots, a marina, a beach, pier lamps pooling teal on the water at
night), merged with Curbside's own look (neon, headlights, the chaos, the
HUD), seen top-down or from the angled view, with a sky and a horizon,
no pixel-art filter. The owner named it **Low Key**. It's a second map
chosen on the title screen; the grid city stays as it is.

The owner also chose **curved roads** for the long run: straight grid
streets feel unnatural. So Low Key is built on a general road graph, and the
grid city's systems move onto it over time (stages below).

How it's built (files, APIs, budget, the gaps): [systems/low-key.md](systems/low-key.md).

## Stages

1. **Free roam on the island** (done, branch `claude/low-key`): drive and
   walk the island, the car park cars to steal, combat, the HUD and audio;
   no traffic, crowds or city scenes yet (they route on the grid:
   `trafficScale` and `crowdScale` are 0 there). Water: cars sink, the
   player swims back. Title-screen choice and a Settings toggle for the
   view.
2. **Traffic on the graph** (done): lane drivers through systems/traffic.ts's
   hooks, lights at `signal` nodes, giving way elsewhere. Still to come:
   overtaking, pulling over for sirens, lane changes.
3. **People on the sidewalks**: walkers along the sidewalks' ribbons,
   crossing at junctions. Then the islanders: a fixed roster of unique
   people with homes, jobs, barks, talk-to and memory (*The people of Low
   Key* below).
4. **Police and heat** on the graph (`stepToward` for pursuits, roadblocks on
   edges).
5. **Scenes and modes** on the island (races as lane lists, packages,
   payphones, its own story).
6. **The grid city on the graph**: build the city's roads as a RoadGraph
   (straight edges, right angles) and retire the `Dir`-based router, so one
   road engine runs both maps. See the grid-dependency inventory below.

## The people of Low Key

The owner wants every islander to be a person (2026-12-08): unique, tracked,
someone you can talk to and who remembers you. The island is small enough
for it, and the crowd's look system already does most of the dressing.

### How many

A census of seed 1337 (`generateLowKey`): about 25 ha of land (1 km by
300 m); 118 houses (114 m² on average, single storey), 38 trailers (70 m²),
39 shops (220 m²), a two-storey motel (34 × 11 m), the boathouse, the police
and fire stations, the lighthouse; 7 boats.

- **Residents, about 250–350.** 118 houses × 2.3 + 38 trailers × 1.8 ≈ 340
  if every home were lived in all year; a Keys town has 30–40% second homes
  and holiday lets, so about 220–250 year-round, the rest of the houses let
  to tourists.
- **Jobs, about 250–350.** The shops at 5–8 each (bars and restaurants
  more), police 12–15 across the shifts (3 on at once, the three cruiser
  bays), fire 12–15 (4–5 a shift, two engines), the motel 6–10, the marina
  5–10. More jobs than working residents (130–150): the rest would commute
  over the causeways (the west one, to the City, is open since the crossing,
  [systems/crossing.md](systems/crossing.md); the east one is still out), and
  the long drive keeps them at the motel through the week, which is a story hook.
- **Tourists, about 150–250 overnight.** The motel (~22 rooms, ~45 guests),
  ~35 holiday-let houses (~140), plus 100–200 day visitors on a good day.
- **Peak: 700–900 people**, about 3,000/km², near Key West's real density.
  At any moment only 5–10% are out on the street: 40–80 walkers on screen,
  about what the crowd runs now.

### The roster

Every islander is a record, built from the seed like the island, so the
same town every game: an id, a name, a role (resident, worker, tourist), a
home (a lot index, or a motel room), a job (a lot index and shift), a daily
routine, a look and a personality. A few hundred bytes each: under half a
megabyte for all of them, and nothing to save but changes.

- **Two tiers.** *Near* the player (the crowd's current spawn ring), an
  islander is a full CrowdPed, walking, reacting, fleeing, fighting.
  *Everyone else* is just their record: "at the dive shop till 17:00, then
  home to lot 42". Nobody far away is stepped. When the player comes near a
  place, the islanders whose routine puts them there now are placed and
  handed to the crowd; walking away hands them back to the table. The
  number simulated stays what it is today.
- **Routines** are short lists of (from, to, place) blocks per role:
  home → work → beach or bar → home for workers, motel → beach → strip →
  bar for tourists. `whereAt(person, clock)` answers which block they're in
  and, between places, how far along the route; the crowd's walks
  (`sidewalks.ts`) carry them there once they're near.
- **Population** spawns from the roster, not at random: a spawn near the
  player picks an islander who should be out on that sidewalk at this hour
  and isn't already on screen. Off-roster extras (day trippers) fill in
  when the roster can't, so the street never looks empty.
- **Saving**: only the differences from the generated roster: who's dead
  or in hospital, attitudes, anything taken or given. Under
  `curbside.save.lowkey` with the rest.
- **Hospital** (built): knocked-out islanders are taken by ambulance to
  the island's hospital and stay off the street for 6–30 game hours.
  Visiting them (at the hospital's doors), a bark on the way out ("Six
  stitches, thanks to you") and the memory of who put them there are in.
- **Death**: a rampage could empty a town of 300. Newcomers arrive over
  time (a rented house's next tourists, a new hire at an empty shop), the
  dead stay gone (their house dark, their shop with a CLOSED sign), and
  the town notices: fewer people out, more police.

### Looks: modular people

The look is a kit of parts, the same trick as painting each body part a
flat key colour and swapping each for a real one, done in 3D by the
crowd's batches (`render/characterModel.ts`) at no extra draws:

- **Body**: the five crowd bodies (`CROWD_BODIES`: slim, stocky, coat and
  the two player bodies in other clothes).
- **Colours**: skin, hair, shirt, pants, shoes, accent (`Outfit`), per
  instance.
- **Parts** (`CrowdLook`): hair (own, crop, afro, bun, bald, long), hat
  (none, beanie, ball cap, sun hat), back (own, backpack, shoulder bag,
  none), shirt pattern (plain, stripes, open jacket, accent sleeves,
  hi-vis vest). Only bodies built with variant parts take hair, hat and
  back; check which before relying on them.

About 2,400 shape combinations before colour, plenty for 900 people. To
add:

- **Height and build**: a per-person scale (height 0.92–1.08, width
  0.9–1.15), an instance scale, nearly free.
- **Island parts** (done): bucket hat, visor, bandana, sunglasses (a face
  group), a loud floral shirt pattern (`CROWD_PATTERN_GLSL` 5).
- **Looks follow roles**: staff of one shop share its colours (the dive
  shop's teal tees), the roadworker wears hi-vis, police and fire their
  uniforms off shift too, tourists the sun hats, backpacks and loud shirts.
  So people read as "the bartender" before they say anything.
- The look is picked once from the seed and stored in the record; it can
  change by time of day (a work shirt on shift, own clothes off).

### Talking: barks, talk-to and memory

Three layers, each worth having alone, built on the crowd's reactions
(Reactions, chats, arguments, `street` events).

1. **Barks**: one short line over a head (a speech bubble in the HUD
   layer, a few at most on screen), triggered by what happens: the
   player's driving ("Slow down!"), a stolen car ("That's MY car!"), the
   time and weather ("Hot one today"), the player's heat, gunfire, a
   familiar face ("Back again?"). Most of the personality for little work.
2. **Talk-to**: walk up to someone and press talk (a tap on the phone). A
   small panel: their name and job, a line that fits the moment and what
   they think of you, and two or three choices: chat, ask (about the
   island, a person, a place), threaten, pay. Talking pauses their
   routine. Scenes and missions start here (a shop owner with a problem,
   a tourist who lost something).
3. **Memory**: each islander's attitude to the player (-100..100) and a
   few flags (robbed by you, helped by you, saw you shoot). Help and they
   wave and give better prices or tips; hurt them or theirs and they
   shout, call the police, refuse to talk, or warn their friends (the
   people they work or live with take a share of the change). Attitude
   drifts back toward neutral over days. Saved in the roster's diff.

**Lines** are hand-written banks with fill-ins (name, job, place, time,
heat), picked by situation × personality (grumpy, friendly, nervous, local,
tourist) × attitude, never the same line twice running for one person. Claude
can draft big banks at build time for the owner to edit; no live AI
dialogue in the game (it needs a key and the network, costs per line, and
won't run well on the iPhone). Voiced barks later through the ElevenLabs
pipeline (Exo Genesis's tools/voice/), a few voices per personality.

### Order

1. **(done)** The roster: records, looks from the seed, homes, jobs, routines; the
   two tiers; Population spawning from it.
   Built as `game/islanders.ts` ([systems/low-key.md](systems/low-key.md)
   *Islanders*). The roster came out at 438 with 180 jobs, a little under the
   estimate above (workplaces' crews are modest).
2. **(done)** Barks ([systems/low-key.md](systems/low-key.md) *Barks*).
3. **(done)** Talk-to with choices ([systems/low-key.md](systems/low-key.md) *Talk-to*).
4. **(done)** Memory and attitudes, saved ([systems/low-key.md](systems/low-key.md) *Memory*).
5. **(done, 0.47.0)** The grid city: a roster of about 3,000 from its
   buildings and awnings, with the same barks, talk-to and memory and its
   own lines ([systems/city-people.md](systems/city-people.md)).

## The grid's reach (for stage 6)

About 75 files depend on the grid beyond types. Routing: `world/roads.ts`,
`roadRules.ts`, `signals.ts`, `systems/traffic.ts`, `pursuit.ts`,
`police.ts`, `trafficScenes.ts`, `smoke.ts`, `routeAhead.ts`, `crowd.ts`,
`dogs.ts`, `pigeons.ts`, `game/population.ts` and the scenes that put
vehicles in lanes. Placement: `city.ts`, `streetProps.ts`, `kerbs.ts`,
`streetSpots.ts`, `streetStops.ts`, `roadworks.ts`, `ramps.ts`,
`streetLamps.ts`. Drawing: `world/ground.ts` (all analytic GLSL),
`shaderLib.ts` (`UB_BLOCK`), `ui/cityMap.ts`. Content: races, missions,
packages, taxi fares, places. Queries duplicated round the code
(`blockAt`, `roadAt`, `onRoad`, `snapToLane`, `kerbOf`, `districtAt`)
want one interface that both maps implement.

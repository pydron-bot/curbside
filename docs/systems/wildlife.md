# Wildlife (Northridge)

Northridge's animals (stage 5 of [NORTHRIDGE.md](../NORTHRIDGE.md)): herds
of deer and elk on the meadows and the forest's edges, a moose on a quiet
road, a bear by the bins at dusk, raccoons at the bins by night, rabbits on
the verges, an owl on a fence post at night, and crows (instead of the
pigeons) on the verges and fields. Only on a map with rural ground (main.ts
`ridgeWays`); the City and Low Key have none and pay nothing.

The owner: "Different wildlife would be nice." "Hitting animals should not
draw police attention. They should get knocked down and run away." So an
animal is never killed, nothing is left lying, and no event it raises is a
crime: the heat never hears of it.

## Pieces

| File | What |
|---|---|
| `systems/wildlife.ts` | Pure: the animals, herds, their modes and the rules (`Wildlife`, `KINDS`, `kindWeight`, `suits`, `crossingGoal`, `inHeadlights`, `carTouches`) |
| `world/wildHabitat.ts` | Pure: `habitatSampler` (forest, woods, meadow, lawn, yard, road, town at a point; the nearest road with its normal and whether it's quiet), `wildSpots` (bins and perches from the placed props), `crowSpots` |
| `game/wildlifeLife.ts` | `WildlifeLife`: the threats each step (cars, runners, the player), the noises that startle (bus), the hooks that raise `animal` events and slow the car that hit one; obstacles for traffic |
| `render/wildlifeLook.ts` | `WildlifeLook`: each animal an instance in the `things` prop family (forest.glb's roots and poses), tumbling when hit, eyes shining in headlights (`GLOW.disc`) |

main.ts only wires: the sampler and crow spots before the pigeons, then
`new WildlifeLife(...)`, `look.addGlowSource(wildLook.draw)`, the `wildlife`
frame system (clock `sim`), `expose('wildlife')`, `wildlife.obstacles` in
traffic's obstacle pass and `wildlife.reset()` with the run.

## Behaviour

- **Coming and going**: every 0.6 s, while under `MAX_ANIMALS` (22) in
  `MAX_HERDS` (7), a herd is put down 68–112 m from the player, out of
  view, where its habitat suits it (`suits`) and weighted by the hour
  (`kindWeight`: deer most at dawn and dusk, elk by day, raccoons and the
  owl by night, a bear rare). Taken off past 145 m and out of view, or when
  its hours are over. Deer come 2–5 (a buck among 3 or more now and then),
  elk 3–6, raccoons 1–2, rabbits 1–3, the rest alone.
- **Grazing**: graze (head down), look up, wander the herd's ground
  (`roam`), steering round trunks, buildings and the relief
  (`StaticGrid.touches`: TrunkGrid circles and OBB walls included).
- **Crossing**: a herd near a road decides now and then to cross it
  (deer 14% plus up to 40% more at twilight, moose 45%, others 10%), single
  file, a beat apart, to the far side (`crossingGoal`).
- **On the road** an animal is an obstacle (`obstacles`): traffic brakes
  for it as for a dog walker. A moose on the road stands its ground.
- **Headlights**: at night a car whose beams catch one within 24 m (on
  the road, or within 14 m of it) freezes it for 0.7–1.4 s, eyes shining,
  then it bolts. The owl and the bear don't freeze.
- **Fleeing**: from a moving car within its `carReach` (less if it's going
  away), a person running or the player on foot within reach, and noise:
  gunfire and the air horn startle everything within 70 m, the horn 30 m,
  a crash or a fire 35 m, an explosion 100 m (and knocks over those within
  8 m). Fleeing from a car it bolts off the car's line to its own side,
  never down the road ahead of it. A bear rears up at a player on foot
  within 14 m instead.
- **Knocked down**: a car faster than 3 m/s that touches one (swept along
  its path, so a fast car can't skip over it), a punch, or a blast: it
  slides with a share of the car's speed, rolls away from the blow, lies
  stunned 1.5–5 s, gets up and bolts off to the side. The car loses a share
  of its speed (`mass`: a rabbit nothing, a moose 45%). The player's hit
  shakes the camera a little and holds the action a beat (big animals more).
- **Owl**: perched at 1.25 m on a fence, mailbox, sign, stump or picnic
  table; flies up and away when disturbed, dwindling out of sight.
- **Crows**: `PigeonLook` with `crow.glb` (its `wing.L` bones load as
  `wingL`) and `wary` 3 (they lift off three times as far as the City's
  pigeons); their spots on Northridge are the town's pigeon spots, open
  ground, and the verges 3 m past a road's edge (`crowSpots`).

## Events and sound

`{ type: 'animal', what: 'hit' | 'flee', kind, x, z, impact, byPlayer }`
(`core/events.ts`). Never a crime: heat, progression and the news don't
listen. `GameAudio.onAnimal`: a hit is `sfx.bodyHit` (heavier for elk,
moose, bear), a herd bolting is `sfx.hooves` (not for rabbits, raccoons or
the owl). `FxDirector.onAnimalHit`: a dust ring, and for the player's hits
on bigger animals a little trauma and hit-stop.

## Drawing and budget

One draw: the animals are instances in the `things` family (already drawn
every frame for pickups and dogs; its kinds now include `WILDLIFE_ROOTS`,
which have no geometry off Northridge), refilled each frame between
`props.begin` and `props.end`. Pose per mode: stand, stride (alternating
with stand at the stride's rate while moving), graze (head down), up (the
bear rearing); a model missing a root stands in as the dog. Sizes are the
models' times `SIZE` (`wildlifeLook.ts`). Eye shine adds flat glows (no
lights). No per-frame allocation: the threats are pooled objects.

Measured (iPhone profile, a build): a herd in Elk Meadow 25 calls, the
heap unchanged at 60.3 MB; table in [northridge.md](northridge.md)
*Measured*.

## Debugging

`window.__ub.wildlife`: `wild.put(kind, x, z, n?, heading?)`,
`wild.clear()`, `wild.spawning = false`, `wild.startle(x, z, reach)`,
`wild.knock(x, z, radius, byPlayer)`, `wild.herds`, `world.habitat(x, z)`.

## Not done (owner's call)

A bear's bluff charge, a hawk circling, the town news mentioning a hit
deer, a moose that dents the car (it only slows it), Bigfoot.

## Tests

`tests/wildlife.test.ts`: the pure rules, herds grazing and crossing at
dusk, fleeing from a car (off its line), the player and noise, steering
round a trunk, freezing in headlights at night, knocked down → up →
running (never removed), a moose on the road as an obstacle, spawning out
of view and dropping when far, the owl, and Northridge's habitats, perches,
bins and crow spots from the real map.

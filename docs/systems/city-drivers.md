# City drivers

Traffic with a temper: every AI driver has a trait, and two scenes are
built on them, NPC road rage and breakdowns. The scenes run under the
`CityLife` director ([city-life.md](city-life.md): budgets, adding a
scene); the other traffic scenes are in [city-incidents.md](city-incidents.md).

## Driver traits

`systems/driverTraits.ts` (pure; `tests/driverTraits.test.ts`, on the
City's lanes). Rolled once per driver when the population places a car
(`rollTrait`, about 55 / 12 / 12 / 10 / 11 %), on every map, kept when
a scene hands the car back (`CityLife.release`). The lane driver
(`systems/laneDriver.ts` `driveLanes`) reads `AiDriver.trait` only when
its caller passes `traits = true` (`driveAi(…, true)`: heat's ordinary
traffic path) and the driver is calm and not urgent: police, pursuits,
scene cars, panic and rage drive as a normal driver. Labels (playtest
labels, `debugLabels.ts` `TRAIT_LABELS`) show on ordinary traffic.

| Trait | Label | Cruise / corners | Following | Runs the amber | Brakes for a light | Off the line | Honks (you / dawdler / slow car) |
|---|---|---|---|---|---|---|---|
| normal | (none) | ×1 / ×1 | ×1 | judged at 7 m/s² | ×1 | its own beat | 1.5 / 2.5 / 12 s |
| speeder | SPEEDER | ×1.25 / ×1.15 | ×0.6 | 4.5 m/s² | ×1.3 | its own beat | 1 / 1.2 / 4 s |
| cautious | SUNDAY DRIVER | ×0.7 / ×0.75 | ×1.5 | 10 m/s² | ×0.7 | 1.5–2.5 s late | 4 s / never / never |
| hothead | HOTHEAD | ×1.1 / ×1.05 | ×0.55 | 6 m/s² | ×1.2 | its own beat | 0.5 / 0.7 / 2 s |
| distracted | ON PHONE (driving) | ×0.95 / ×0.9 | ×1 | 7 m/s² | ×1 | 1–3 s late | 2.5 s / never / never |

- **Pace:** cruise × the trait; corners (`TURN_SPEED`) and the bend
  ahead (its grip speed) × the corner figure.
- **Following:** the braking kept in hand for the car ahead is
  `FOLLOW_DECEL / gap` (5 m/s² for most), so behind a car at 9 m/s a
  hothead or a speeder sits about 11.5 m back (middle to middle), most
  14 m; all stop 2.6 m behind. A queue moving off a green measured on
  the City: 0.35 / 1.25 / 1.7 / 2.6 s, with a Sunday driver second
  0.35 / 2.8 / 3.2 / 4.1 s.
- **Running the amber:** it stops on an amber only if it could from its
  speed at the trait's braking (`v² ≤ 2·amber·d`); one that goes keeps
  going if it turns red (`runLight`, cleared on green, a missing light
  and once into the junction; the 1.5 s all-red covers it).
- **Brakes for a light:** the 3.5 m/s² it plans a stop at the line with,
  × the figure (a Sunday driver starts braking earlier).
- **Off the line:** after a stop a Sunday driver or someone on the phone
  waits `reactDelay` (drawn from its rand as it's free to go: `halted`,
  `react`); everyone else has the lane driver's own beat (`goBeat`,
  0.25–1.15 s after standing 1.5 s, from its cruise speed: no draw). A
  queue pulls away from a green in a ripple, with a gap behind a Sunday
  driver.
- **Overtaking (speeders):** on a one-lane two-way road, within 18 m of
  a car going its way under 60% of the speeder's pace, not in a queue at
  a light or near the junction, it pulls out at its own pace (no 6 m/s
  crawl, `passFast`) when the oncoming lane is clear 60 m and the road
  has room to get 3 m past (at the speed difference) and 8 m more before
  the junction (35 m at least: on the City's 44 m blocks, a quick pass
  past something slow early in a block). Then back in as any pass.
- **Honking** (`ai.honk`, sounded as a `horn` event by whoever drives
  the car): at the player in its way; at a car sat still near the
  junction (22 m) at a green (the dawdler; not at a stop sign or a
  give-way, where the one in front is waiting its turn); at a car ahead,
  going its way, holding it under 75% of its pace. Not in a queue at a
  light (70 m), giving way, passing, nor (the dawdler) in the junction.
  Every driver also honks once at the end of an air-horn startle (honk
  back), and a panicking one honks as it goes (0.2–0.45 s, every
  0.8–1.8 s).
- **Drifting (on the phone):** weaves up to 0.45 m either side of the
  lane line (`wander`, 0.7 rad/s; not in a junction, passing or pulled
  over), and is the rammer an accident prefers (`accidents.ts`: it
  doesn't brake; label `ACCIDENT (on phone)`). A cool screen glow
  flickers at its windscreen (`render/driversLook.ts`, up to 8 in view).
- **Hit:** `reactToHit` odds of panic / rage by trait: normal 55 / 25 %,
  speeder 45 / 40 %, cautious 55 / 5 %, hothead 20 / 70 %, distracted
  50 / 10 %.

## Road rage

`scenes/roadRage.ts`, rules in `systems/roadRage.ts` (pure;
`tests/roadRage.test.ts`, which also runs the scene on the real city).
Every 120–220 s, at most one, first after 60 s, 20–110 m from the
player; `BUSY` and `WANTED_PACE`, and not while a chase, race or
accident runs (`incident(life)`). The one in a temper is picked by
`rageScore` (hothead 1, speeder 0.6, normal 0.12, the others never; in
view ×3), the other the car 2–25 m ahead in its lane on its route.

1. **Tailgate** 2.5–4 s: sat 2.5 m off its bumper (`tailWant`), honking
   every 0.7–1.4 s. It fizzles after 14 s if they part.
2. Then by `rageOutcome` (chase / blows, the rest argue): hothead
   35 / 30 %, speeder 40 / 15 %, normal 15 / 15 %, cautious 0 / 5 %,
   distracted 10 / 10 %.
   - **Argue / blows:** the one in front brake-checks (only with 18 m of
     room to the junction), both stop with hazards on, the queue behind
     goes round (`LaneBlock`), and both drivers get out and shout for
     9–15 s. Blows: a `fight` for 12 s after 3–6 s of words. A patrol is
     called after 3 s (40%, 80% with blows) and an officer breaks it up.
     Then they get back in and drive off; one knocked out is left for the
     ambulance, their car for the tow.
   - **Chase:** the one in front panics and flees; the other goes after
     it with the police's pursuit logic (aggression 0.3, 18–26 m/s),
     honking, for 14–22 s or until 80 m behind.
3. Over at 90 s or out of range. Stealing either car mid-row lets its
   driver go; a car the player provoked into a temper of its own (heat's
   road rage, a panic) is left to it.

Street event `roadRage` (a horn), scanner topic `roadRage`; labels
`ROAD RAGE (tailgating | chasing | stopped)`.

A driver in a road rage with the *player* (heat's, from a crash) who
catches them stood still may get out and drag them from their seat:
[npc-actions.md](npc-actions.md) *Dragged out*.

## Breakdowns

`scenes/breakdowns.ts`, rules in `systems/breakdowns.ts` (pure, same
test file). Every 100–180 s, at most one, first after 50 s, 25–100 m
from the player (in view ×3); `BUSY` and `WANTED_PACE`. An ordinary car
(not a bike, service car or limo; short enough to tow) mid-block (22 m
from the junction) and 40 m from any other site in the road. On Low Key
the site and the pull-in point are a mid-block kerb ahead (`kerbAhead`,
[low-key.md](low-key.md) *Kerbside scenes*).

1. **Limp:** half stop dead in the lane, half pull in against the parked
   cars 12 m on (`breakdownStyle`).
2. **Steam:** a gush from the bonnet (12 puffs a second for 8 s, easing
   off, gone after 70 s: `steamRate`), hazards on; street event
   `breakdown` and a domino link.
3. **Wait:** the driver gets out after 1.4 s and stands at the bonnet,
   waving the traffic round in a 9 s round (`driverBeat`); 45% kick a
   tyre at 12 s. The queue behind goes round 90% of the time.
4. **Tow** after 16–28 s (asked again every 4 s until one's free; the
   driver gives up after 60 s). Over at 150 s. The car stays the
   scene's (`v.scene`, held still with no driver) until then, so the
   city's own tows don't take it early.

Driving the broken-down car off ends it with its driver left standing.
Scanner topic `breakdown`; labels `BROKEN DOWN 12s`, `(limping in)`,
`(tow called)`.

Both scenes are in the TEST menu (`ROAD RAGE`, `BREAKDOWN`: `force()`).

```ts
// systems/driverTraits.ts
rollTrait(r) · TRAITS[trait] · reactDelay(trait, r) · rageWeight(trait) · TRAIT_SHARES
driveAi(ai, car, obstacles, rand, dt, traits = false) · driveLanes(g, signals, ai, car, obstacles, rand, dt, traits = false)
// systems/roadRage.ts · systems/breakdowns.ts
rageOutcome(trait, r) · rageScore(trait, inView, r) · tailWant(gap, ahead) · chaseOver(age, limit, gap)
breakdownStyle(r) · steamRate(age) · driverBeat(t, kicks)
// scenes
life.roadRage.force() · .list · .ended { argued, fought, chased, called } · .hazards(v)
life.breakdowns.force() · .list · .counts { started, towed } · .hazards(v)
new LaneBlock(life, passShare?) · effects.emitSteam(x, z, r, g, b, y?)
// Street events: roadRage, breakdown.
```

**Budget.** No new mesh, program or draw call: the cars and drivers are
the usual batches, hazards and phone glows go in the shared glow batch,
steam in Effects' soft pool. Traits add no allocation to the lane
driver: a table lookup and a few comparisons per driver per step (a
`Math.sin` for someone on the phone, a `Math.cos` behind a car).
Measured in Node (40 drivers on the City's lanes and lights, traits on):
3.2–3.5 µs per driver step, as before them (3.2–3.4, noise ±0.4); in
the browser the `drive` section stays about 0.1 ms a step on both maps.
Measured headless (desktop, SwiftShader): 70–71 calls before, 73–79 at
most while a row or a breakdown ran, 70 after.

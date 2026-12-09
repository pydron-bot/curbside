# City drivers

Traffic with a temper: every AI driver has a trait, and two scenes are
built on them, NPC road rage and breakdowns. The scenes run under the
`CityLife` director ([city-life.md](city-life.md): budgets, adding a
scene); the other traffic scenes are in [city-incidents.md](city-incidents.md).

## Driver traits

`systems/driverTraits.ts` (pure; `tests/driverTraits.test.ts`). Rolled
once per driver when the population places a car (`rollTrait`, about
55 / 12 / 12 / 10 / 11 %), kept when a scene hands the car back
(`CityLife.release`). `AiDriver.trait` drives `driveAi` only when its
caller passes `traits = true` (heat's ordinary traffic path) and the
driver is calm and not urgent: police, pursuits, scene cars, panic and
rage drive as before. Labels (playtest labels, `debugLabels.ts`
`TRAIT_LABELS`) show on ordinary traffic.

| Trait | Label | Cruise / turn | Gap | Runs the amber | Brakes | Off the line | Honks (you / dawdler / slow car) |
|---|---|---|---|---|---|---|---|
| normal | (none) | ×1 / ×1 | ×1 | over 7 m from the line | ×1 | at once | 1.5 / 2.5 / 12 s |
| speeder | SPEEDER | ×1.25 / ×1.15 | ×0.6 | over 4.5 m | ×1.3 | at once | 1 / 1.2 / 4 s |
| cautious | SUNDAY DRIVER | ×0.7 / ×0.75 | ×1.5 | over 10 m | ×0.7 | 1.5–2.5 s late | 4 s / never / never |
| hothead | HOTHEAD | ×1.1 / ×1.05 | ×0.55 | over 6 m | ×1.2 | at once | 0.5 / 0.7 / 2 s |
| distracted | ON PHONE (driving) | ×0.95 / ×0.9 | ×1 | over 7 m | ×1 | 1–3 s late | 2.5 s / never / never |

- **Running the amber:** a driver who decides to go keeps going if it
  turns red (`runLight`, cleared on green and once into the junction).
- **Off the line:** a stopped car free to go waits its `react` beat
  first (holds under `holdAi`, the sim's level of detail).
- **Overtaking (speeders):** in a queue mid-block (over 35 m to the
  junction, light green or none) behind a car under 60% of its speed,
  when the oncoming lane is clear for 60 m (`oncomingClearOf`).
- **Honking:** at the player in its way; at a car sat still at the front
  of a queue near the junction (the dawdler, at a green); at a car
  ahead holding it under 75% of its speed.
- **Drifting (on the phone):** weaves up to 0.45 m in its lane, and is
  the rammer an accident prefers (`accidents.ts`: it doesn't brake;
  label `ACCIDENT (on phone)`). A cool screen glow flickers at its
  windscreen (`render/driversLook.ts`, up to 8 in view).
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
driveAi(ai, car, obstacles, rand, dt, signals?, traits = false) · oncomingClearOf(car, obstacles, range)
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
steam in Effects' soft pool. Traits add no allocation to `driveAi`.
Measured headless (desktop, SwiftShader): 70–71 calls before, 73–79 at
most while a row or a breakdown ran, 70 after.

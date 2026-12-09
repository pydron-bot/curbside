# NPC actions

The townsfolk acting on what they think of the player, on both maps. A
road-rager or someone with a grudge drags them out of the car; fans help them
up, tip them off, keep quiet, wave, cheer their stunts and press a little
cash on them, ask for a lift home and send the police the wrong way; foes
phone the police, point the player out, kick the parked car in or have it
towed, tut at their stunts, and come back out of hospital for payback;
family wade into a fight; and a stranger now and then lifts some cash. The memory says who thinks what ([city-people.md](city-people.md),
[low-key.md](low-key.md) *Memory*). The rules are pure in
`systems/npcActs.ts` (tested in `tests/npcActs.test.ts`, which also runs each
scene end to end on the real city). Three city scenes act them out
(`island = true`, so they run on Low Key too).

- **The townsfolk view** (`game/townsfolk.ts`): `Townsfolk` is what a scene
  can ask about a `CrowdPed`: `mood`, `temper`, `has(flags)` (memory's
  `F_*`), `related(a, b)` (their circle: family and workmates), `say(cue)`
  (a bark) and `feel(delta)` (attitude, no flag, no gossip). Strangers (no
  `islander`: drivers out of their cars, officers, extras) have no mood and
  say nothing. main.ts builds a `TownsfolkView` from the roster, its memory
  and the barks, and sets `cityLife.d.folk`. Without `folk`, nobody holds a
  grudge or a soft spot.
- **Dragged out** (`scenes/draggedOut.ts`, `cityLife.draggedOut`, one at a
  time). The player's car must be slower than `DOOR_STILL` (2.2 m/s).
  - *A road-rager:* heat's (a driver the player hit: `pursuit`, mood `rage`)
    within 16 m. It rolls `rageGoesForDoor` once per rage (hothead 0.9,
    cautious 0.15). If it goes, the chase ends, the car is held where it
    stops, and the driver gets out and runs to the driver's door.
  - *A grudge:* someone walking within 10 m of a car that has been still for
    `STOPPED_FOR` (1.2 s) storms over. The chance is `grudgeDragChance`:
    hostile, or cold at 0.3×, by temper (grumpy 0.7, never the nervous).
    Each person gets one try per 10 min, then 45 s pass before the next
    grudge. Never while wanted. They bark `dragOut`.
  - *At the door* there's a beat (`YANK_AFTER`, 0.7 s) to floor it. Faster
    than `DOOR_STILL`, or out of the car, and they give up (a shout). Then
    `Player.draggedOut` throws the player out on their back (stunned
    `DRAG_STUN`, 1.8 s; a `pedDown` that is no crime), and `draggedOut` is
    emitted (`stolen`; a door slam; a HUD notice).
  - *What happens next* is `dragOutcome`, by trait or temper:
    - Steal: they drive off in the player's car, as traffic in a panic. A
      rager's own car is left in the road (`towable`). No stealing what
      `keeps()` holds, a wreck, something burning, a bike or a police car;
      those become a fight.
    - Fight: `DRAG_FIGHT` s of punches. Back in the car and it's off.
    - Shout, then go.
  - A rager then walks back to their car and drives on. A grudge eases by
    `DRAG_RELIEF`. Knock them down first and it's over (their car left).
- **The good and the bad** (`scenes/townsfolkActs.ts`, `cityLife.folkActs`).
  Only in play and never during an activity. At most 3 passers-by are held.
  - *A hand up:* in the 6 s after the player goes down on foot, someone
    within 14 m runs over, chosen by `helpChance` (warm or fan always,
    friendly 0.35, chatty 0.15). `Player.helpedUp` gets them up within
    `HELP_UP_IN` and gives back `HELP_HEAL` health; the helper says `helpUp`.
  - *A tip-off:* while wanted, a police car within 90 m but out of view, and
    a warm or fan person within 16 m, says `warnCops` and emits `tipOff` at
    the car. main.ts's `TipOffBlip` (`game/tipOffBlip.ts`) pulses a blue
    `!` there on the radar for 6 s. One per 25 s.
  - *A grass:* someone hostile (not nervous) whom the player robbed,
    threatened or hurt (`F_ROBBED | F_THREATENED | F_HURT | F_HOSPITAL`)
    sees them within 20 m with no stars on, rolls 0.5, says `snitch` and
    gets their phone out. After `GRASS_CALL` (3.5–5.5 s) the call gets
    through as `callIn('assault')` (a `witnessCall`). It drops if they're
    knocked down, scared, fighting, or the player is 60 m off. One per 90 s;
    each person once per 15 min.
  - *A kicking:* the player's `lastDriven`, parked with the player at least
    8 m off. Someone `vandal` (hostile, or cold and grumpy) within 14 m
    rolls 0.6, walks to its flank and kicks it `VANDAL_KICKS` times for
    `VANDAL_DAMAGE` each (a `slap`), saying `vandal` on the first kick.
    Come within 4 m and they're off with a shout. One per 60 s.
  - *Family wades in:* a `pedDown` by the player on someone in the roster.
    Up to 2 of their circle within 18 m who `joinsFight` (not the nervous,
    not the fond) go into fight mode on the player for 12 s, saying
    `joinFight`.
- **More of the same** (0.50.0, also `townsfolkActs.ts`; rules
  `waveChance`, `stuntReaction`, `gives`, `callsTow`, `paysBack`):
  - *A wave:* the player on foot within 9 m, or driving under 9 m/s within
    14 m. Someone warm (0.35) or a fan (0.7) stops, faces them and waves
    (`model.hail`, `WAVE_FOR` 1.6 s) saying `wave`. One per 6 s; each person
    once per 5 min.
  - *Cheers and tuts:* on a `stunt`, up to 2 within 40 m who roll `cheer`
    (the fond 0.85; neutral chatty 0.45, friendly 0.4, laidback 0.35,
    nervous 0.15, grumpy 0.05) stop and wave saying `cheer`; one who rolls
    `tut` (the cold and hostile 0.6, nervous 0.3; neutral grumpy 0.4,
    others 0.1) says `tut` and walks on.
  - *A gift:* the player on foot, no stars. A fan within 16 m rolls
    `GIFT_ODDS` (0.35), walks up and hands over `giftAmount` ($10–40 in
    fives) through `deps.reward` (`A GIFT`), saying `gift`. One per 150 s;
    each fan once per 30 min.
  - *A tow call:* the kicking's scan, for someone `callsTow` (cold and not
    grumpy: the hostile and the cold grumpy kick it in instead) when
    `Tows.canTow` the car (no bikes, big models, police or kept cars; on
    the carriageway). On the phone by the car for `TOW_CALL` (4 s) saying
    `towCall`, then `Tows.force(car)` sends a truck. Back in the car first
    and it's off. One per 4 min.
  - *Payback:* the player on foot, no stars. Someone with `F_HOSPITAL`
    who `paysBack` (hostile and grumpy, chatty or laidback; the friendly
    and nervous grass instead) within 22 m rolls 0.7, says `payback` and
    marches over. Within 2.2 m (12 s at most) they're let go into a fight
    (`PAYBACK_FIGHT`, 14 s) and up to 2 of their circle within 18 m who
    `joinsFight` pile in. One per 2 min; each person once per 30 min.
- **Wanted, and the police about** (0.51.0, `townsfolkActs.ts`; rules
  `pointsOut`, `misleads`; heat.ts `pointedOut`, `misdirect` via
  `deps.pointedOut` / `deps.misdirect`):
  - *Pointed out:* a police car within 70 m of the player and someone
    hostile or cold within 20 m who rolls 0.5: they stop, arm up, say
    `pointOut` (a `shout`), and it counts as a sighting (`wanted.unseen`
    back to 0, the units told where the player is). One per 20 s; each
    person once per 5 min.
  - *The wrong way:* someone warm or a fan within 25 m of the player with a
    police car within 50 m of them points it off the other way: 80 m on
    from the player through them. `Heat.misdirect` (refused while a cop
    can see the player or the call's still fresh: `responding`) reports
    there and gives `MISLEAD` (5 s) of head start on losing a star. They
    say `wrongWay`. One per 30 s; each person once per 5 min.
- **A lift** (0.51.0, `modes/liftMode.ts`, rules in `modes/lift.ts`, a
  progress mode beside the taxi's): driving a car you can give a lift in
  (not a bike, a police car or a working vehicle; the taxi has its fares),
  past the cold open, no stars, nothing else on, `LIFT_FIRST` (40 s) then
  every `LIFT_EVERY` (70–150 s), someone 14–55 m ahead (a fan 0.8, warm
  0.3) whose home, or else work, is 150–900 m away stops and waves under a
  marker (`liftAsk`, the `?` blip, `A LIFT? STOP BESIDE THEM`). Stop
  beside them for a second (the taxi's pick-up rule) and they get in
  (`Population.pickUp`: off the street, still out on the roster). The radar
  routes to their door (Low Key: the lot's door, `nearestDoor`; the City:
  the pavement outside, `snapOnFoot`) with `liftTime` (40 s + 1 s per
  7 m). Within 22 m, slow, and they get out as themselves
  (`Population.dropOff`), say `liftThanks`, tip `liftTip` ($20–60) and
  like the player more (`LIFT_FOND` +10). 2★, the car losing 35% of its
  health, too slow, or the player out of the car: they get out there
  (running if it went badly), `LIFT_SOUR` −6. `Townsfolk.placeOf` gives
  their home and work.
- **Pickpockets** (`scenes/pickpockets.ts`, `cityLife.pickpockets`). On the
  clock (`pickpocket`: every 3–6 min, first after 150 s, `LOUD` holds). The
  player must be on foot with at least $15 (`deps.cash`). A passer-by who
  isn't warm or a fan, 6–25 m off, strolls up. Within 1.1 m they lift
  `pickpocketTake` (at most a quarter of the cash, $15–$80) through
  `deps.spend` (a `PICKPOCKETED -$n` notice) and run (`flee` for
  `PICKPOCKET_CATCH`, 25 s). Someone nearby barks `pickpocketed`. If the
  player floors them while they run, `deps.reward` pays it back
  (`POCKET BACK`). Witnesses don't report that (`Witnesses.isThief`).
  `force()` starts one.
- **Afraid** (0.53.0, `Townsfolk.afraid`, from `IslandMemoryHooks`; see
  [low-key.md](low-key.md) *Memory*): someone the player shot at, hurt or
  threatened in the last few minutes keeps clear of them: no help, waves,
  gifts, cheers, tow calls, kickings, payback, misdirection, lift requests
  or drag-outs (townsfolkActs `calm`). They can still grass and point the
  player out.
- **Keeping quiet** (`scenes/witnesses.ts`): a witness who is warm or a fan
  (`keepsQuiet`) looks away, and the next nearest makes the call. If
  everyone who saw it keeps quiet, `report()` still says true, and heat
  waits on a call that never comes.
- **Events:** `draggedOut { x, z, stolen }`, `pickpocketed { x, z, amount,
  back }` and `tipOff { x, z }`. GameAudio plays a door slam and the
  carjack sound, a cash pickup, and nothing for the tip-off.
- **Barks** (`game/barkTypes.ts`, both banks): `dragOut`, `joinFight`,
  `helpUp`, `warnCops`, `snitch`, `vandal`, `pickpocketed`, and since
  0.50.0 `wave`, `cheer`, `tut`, `gift`, `towCall`, `payback`, and since
  0.51.0 `liftAsk`, `liftThanks`, `pointOut`, `wrongWay`: 33 cues (`key` in
  game/barks.ts packs the cue in 6 bits since 0.51.0: room for 64).
- **Budget:** no new meshes or draw calls (passers-by and pooled cars).
  Each scene scans the crowd every 0.5–1 s, and a drag is one record, so
  nothing allocates per frame.

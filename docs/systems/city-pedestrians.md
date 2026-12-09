# City life: passers-by

Small things ordinary people do on the pavement, run by the `CityLife`
director like any scene ([city-life.md](city-life.md)). Rules are pure and
tested in `systems/passersBy.ts` (`tests/passersBy.test.ts`, with
end-to-end runs of each scene on a real city); the scenes are
`scenes/chats.ts` (Chats, Arguments), `jaywalkers.ts`, `walkers.ts`
(Joggers, PhoneZombies) and `reactions.ts`, sharing `scenes/passersBy.ts`
(`passer`: who's free, `standAt`, `walkOff` / `rejoin`: back on their way
round the block they were walking, or the one over the road).

Only `street` civilians walking about are borrowed (never officers, gangs,
story people or anyone a scene holds), within the scenes' 24-person
`PEOPLE_CAP`, keeping 8 of it free for the incidents' crowds
(`ambientRoom`: the dog walkers too). A borrowed walker stands with
`standAt` (the goal put `ARREST_STOP` past the spot, so they stand on it,
not 0.6 m short). Someone the player hits mid-scene is let go as they are
(`letGo`), so a fighter swings back rather than walking off; anyone
borrowed puts their phone away (`CityLife.borrow`). Jaywalkers are held in
a timed race, a quiet mission and the cold open; reactions to the player
(`react`) by the busy scenes' holds (`BUSY`), photos only by the title.

- **Stop and chat** (`chat`: every 4–10 s, at most 3, within 60 m): two
  walkers within 3.2 m of each other (`meets`) stop face to face 1.2 m
  apart (`chatSpot`) with a wave each, and talk 4–10 s; after 3 s a
  passer-by within 4 m may join (30% a second) as a third in the circle.
  A goodbye wave and they walk on the way they were going. Walkers step
  round them (`Pavement`'s sidestep). About 6 a minute round the player,
  a third of them with a joiner.
- **Arguments** (`argue`: every 30–70 s, one at a time, 8–55 m off, on
  screen first): two passers-by within 2.8 m stand 1.5 m apart and have
  it out for 9–15 s: a beat every 1.1 s turn about (a finger jab, the
  punch clip, or the arms up), `argue` (a rant) every ~2.2 s. Up to 4
  watch in a ring (Gathering crowd); other walkers give them a 2.4 m
  berth. A quarter (`ARGUE_BLOWS`; more with a fighter) come to blows
  through `Fights.argument` (which also respects the fights' own clock):
  a scuffle like any other. About one a minute.
- **Jaywalkers** (`jaywalk`: every 9–20 s, at most 2, 8–55 m, out of view
  only within 30 m): a walker mid-block (12 m or more from a corner,
  `jaywalkTarget`) waits at the kerb 0.6–1.4 s (up to 5 s for a 2.2 s gap
  in traffic; 35% are chancers and go anyway), crosses at a walk, and
  breaks into a run with a car under 3 s away (`threatIn`: any car
  heading for the stretch they've still to cross). The car's driver honks
  (70%, once) under 2.2 s; traffic brakes for them as for anyone (every
  crowd ped is a traffic obstacle). A car passing fast within 1.5 m
  (`nearMiss`), or one they leapt clear of (`dodge`), gets a shaken fist and
  an `OI!`; one that stamped on its brakes (from over 6 m/s to under 1.5
  within 8 m, `hardStop`) gets a step to the bonnet and a flat hand on it
  (`slap`: a thud, no damage). Over the road, they walk on round that block
  the way they were going. About 4 a minute (the clock), 25 s at most. On
  Low Key: over a street (not the boulevard) to the sidewalk opposite,
  then on along it (`useCrossings`) ([low-key.md](low-key.md) *The pavement scenes*).
- **Phone zombies** (`phone`): 12% of new walkers (rolled once, out of
  view) are on their phone: the one-handed phone pose at 0.34 pace (~0.75
  m/s against 1.0–1.5), screens lit after dark (`peopleLook`, 6 screens at
  most with the witnesses' and photographers'). Now and then (every 10–24
  s, within 45 m) one walks into a post, bollard or lamppost
  (`StaticGrid.touches`, a 0.12 m probe 0.42 m ahead) or a person: a
  stagger back, `bump` (a clonk), the phone down, a look left and right
  (1.9 s), and on. The person walked into is jolted and says something
  40% of the time (always with a temper). About one a minute.
- **Joggers** (`jog`: at most 6 within 70 m): walkers rolled out of view
  by `jogShare(hour, rain)`: 3% at midday, 16% at 07:30 and 18:30, none
  from 22:30 to 05:00, cut by up to 85% in rain (and they don't slow for
  it). 3.2–3.8 m/s round the loop in bright sporty colours (`setOutfit`),
  weaving round walkers ahead. The passer-by scenes leave them be.
- **Reacting to the player** (`react`: at most 4 at once, while in play):
  - Bump someone on foot (walking into them, `BUMP_SPEED` 1.2 m/s) or
    barge them (`Fights.lookForBarges`, which hands what doesn't become a
    scuffle to `fights.bumped`): `bumpReaction` by temper, a shove back
    (4 m/s on the player, a `punch` event) or `OI!` with the arms up; 6 s
    before the same person minds again.
  - Leap clear of the player's car (crowd.ts `dodge` marks
    `PedAgent.dodged`): once they land, a shaken fist after it, 1.6–2.4 s
    (60% of the calm, 95% of the rest).
  - `photo` (every 12–30 s, within 40 m): a flash car (sports, limo,
    muscle) stopped near the kerb, the player's own first: 1–2 calm
    passers-by within 15 m stand 2.6 m off it and take pictures for 3.5–6.5
    s (phone up, a shutter and a screen flash every 1–2.2 s); it moving
    over 3 m/s ends it.

Labels: `CHATTING`, `ARGUING`, `ONLOOKER`, `JAYWALKING` (`(hurrying)`),
`JAYWALKER (fist)` / `(slap)`, `ON PHONE`, `OOPS (walked into it)`,
`JOGGING`, `SHAKING FIST`, `SHOVING BACK`, `SHOUTING (OI!)`,
`PHOTOGRAPHING`. TEST menu: PAVEMENT CHAT, ARGUMENT, JAYWALKER, ON THEIR
PHONE, JOGGER, PHOTO OF A FLASH CAR (`sceneStarter.ts`).

```ts
life.scenes: Chats ('chats') · Arguments ('arguments') · Jaywalkers ('jaywalkers') · PhoneZombies ('phones') · Joggers ('joggers') · Reactions ('reactions')
scene.force() → boolean          // each: the nearest passers-by / car to the player
fights.argument(a, b) → boolean   // an argument come to blows (false: the fights' clock says no)
fights.bumped = (c, hard) => …    // the player walked or barged into c, no scuffle (Reactions)
phones.has(c) · .phones · .oops   reactions.acts · .snaps   chats.chats   arguments.args   jaywalkers.walkers   joggers.joggers
PedAgent.jog · .dodged            // a jogger (runs at pace × runSpeed); the car they last leapt clear of
// Events: street what: shout · argue · slap · bump · photo (and horn from a jaywalker's car).
```

**Budget.** No mesh, program or batch: everyone is already in the crowd's
batches, the screens and flashes are quads in the shared glow batch (6 at
most), outfits are palette changes. Hot paths compare squared distances;
records are pooled. Headless (dev server, SwiftShader, iPhone 852×393, a
seeded run standing at the spawn at 17:00, 10 game minutes): 63 chats (23
with a third), 12 arguments, 41 jaywalkers, 9 phone bumps, joggers 1.0 on
average (3 at most), 3.4 on their phone; nobody left out of walking, no
errors. Draw calls over 12 frames 10 s apart, same seed: 71.1 (75 at most)
with these scenes switched off, 69.9 (74) with them on.

# City life: street scenes

Scenes run by the `CityLife` director; the director, budgets and how to add a scene are in [city-life.md](city-life.md).

**People** (`scenes/buses.ts`, `iceCream.ts`, `vendors.ts`, `buskers.ts`,
`fights.ts`, `muggings.ts`, `witnesses.ts`, `pavement.ts`; rules in
`systems/streetPeople.ts` and `systems/witnesses.ts`, tested). The scenes
hold at most 24 people between them (`scenes/people.ts` PEOPLE_CAP: on
top of the crowd's own count, so past it queues and crowds stop drawing
people in).

- **Bus stops**: the 86 shelters (`dressing.street.busStops`, `life.stops`)
  are the only stops. The four nearest within 110 m gather riders over
  time: passers-by drift over and wait in a line along the front facing
  the road (a Gathering crowd placed by `shelterSpot`, 4–5 each, giving up
  after 70–150 s), and one coming into range out of view may already have
  one or two waiting. A bus near the player (in traffic, or brought in
  every 45–90 s while people wait and none is about) turns at junctions
  toward the nearest shelter with riders (`routeToward`), pulls in at its
  bay (`pullIn` to stopX/Z), hisses open (`busStop`): one or two step off
  the middle door and walk on, the riders walk to the front door and
  vanish into it, and it pulls out once they're aboard (4–14 s). It stops
  at an empty shelter 30% of the time.
  On Low Key the shelters are islandStops.ts's and a bus decides to pull
  in only within 36 m of the stop ([low-key.md](low-key.md)).
- **The ice cream van**: one in traffic within 150 m (or one brought in
  every 90–180 s) pulls in mid-block at the kerb (`BUS_PULL_IN`), beside a
  park or open plaza (anywhere else 25% of the time), every 30–60 s;
  `iceCream` plays the jingle; passers-by queue at the hatch on the
  pavement side (Gathering queue, 6, one served every 3.2 s: a cheer and
  `iceCreamServed`); it shuts after 16–40 s and drives on. Take it while
  it's open and the queue comes after you: *VAN NICKED*, below. On Low
  Key it pulls in 20 m ahead on its road (`kerbAhead`), by the beach ([low-key.md](low-key.md) *The pavement scenes*).
- **Food carts** (`dressing.street.vendors`): the five nearest within 90 m
  get a vendor at `vendorX/Z` (put there out of view) and a queue at the
  serving side, served every 4.5 s. How readily people join follows the
  hour (`cartBusyness`: a lunch peak at 13:00 and an evening one at
  18:30, near nothing in the small hours); a cart coming into range at a
  busy hour may already have a customer or two. A kerb cart's first
  customer stands on the walking line; the rest step off it toward the
  shopfronts (`cartSpot`), and **walkers step round** anyone a scene holds
  standing (`Pavement`: eased across their way, `sidestep`, before the
  static collision), so nobody walks through a queue or jams on it. Low
  Key's six carts stand behind the sidewalk, serving it ([low-key.md](low-key.md) *The pavement scenes*).
- **Buskers**: every 50–120 s (not while wanted) a busker sets up at the
  edge of an open plaza or a park 25–90 m off, out of view, facing the
  pavement, and dances (the Cheer clip, a wave every few beats) for
  70–110 s; up to 7 passers-by watch in an arc in front (Gathering crowd)
  for 12–28 s each, and now and then one tips: a coin glints in an arc
  into the hat (`peopleLook`). On Low Key: open ground behind the
  sidewalk on the boulevard and by the beach (`useBuskSpots`).
- **Scuffles** (at most two, `BUSY`): someone running (a ped fleeing,
  or the player sprinting) barges a walker (`barges`): the player knocks
  them into whoever's beside them and those two square up; a fleeing ped
  is gone after by the one they barged (any temper, or a calm one 40% of
  the time). Also a stray round from someone else's gun (a temper, or one
  in three, goes for a passer-by who fired it) and someone pushing in at a
  cart or the ice cream van (`Fights.queueJump`). A shove each way, then
  the one shoved backs down and walks off (35% if calm, 10% if not), or
  6–10 s of fists (`setOn` both ways; knocked over, the other stands over
  them till they're up). 30% end in a knockout (the loser starts low), the
  ambulance comes for them; otherwise the more hurt walks off and the
  other raises a fist. Up to 7 watch in a ring (Gathering crowd).
- **Muggings** (every 90–180 s, `BUSY`): a passer-by on screen 10–40 m
  off is rushed by someone close by, who snatches their bag (`mugging`)
  and sprints corner to corner round the blocks, crossing at the corners
  (`nextCorner`), ringed in red; the victim shouts and points (waving,
  facing them) for 5 s. Knock the mugger over and the bag drops (a pulsing
  amber ring, 45 s): walk over it to hand it back (`bagReturned`, the
  victim cheers: HAVE-A-GO HERO, the `haveAGo` award and **$50** through
  `deps.reward` → `progress.pay`; cash, not CRED; the taser floors one
  too). Knocking the mugger
  down isn't an assault (`PedAgent.suspect` while they run) nor called in
  by passers-by. Ignored,
  they get away (65 m clear, or 35 s). On Low Key the mugger runs along
  the sidewalks, away from the player (`fleeWalk`), over at the junctions.
- **Witnesses** (`heat.ts` hook `witnesses`, `scenes/witnesses.ts`): a
  **lesser crime** (`DELAYED_CRIMES`: knocking a civilian down, a
  carjacking) that only passers-by saw (on screen, no police within 60 m)
  goes to whoever saw it: within 26 m and facing within 75° of it (or
  right beside it), the five nearest. The nearest calls it in on their
  phone (the one-handed aim pose with nothing in the hand, `CrowdPed.phone`,
  and a lit screen in the glow batch); one in five of the rest calls too
  (at most two per crime), half film it, the rest run. The call takes
  3–5 s; it gets through (`heat.called(crime)`: the heat lands and the
  police get a fix on you, `witnessCall`) unless every caller is knocked
  down or scared off, or you get 45 m from them first. A second crime
  close by while a call is on goes on the same call. With nobody who saw
  it (or no phone free: 6 at once), heat counts it at once as before.
  Gunfire, explosions and everything against the police stay immediate.
  After a named-mayhem stamp (Effects and camera, *Named mayhem*),
  `witnesses.film(x, z)` stops up to four passers-by walking in view (not
  within 6 m) to film it for 3–5 s: people already on the street, inside
  the scenes' people cap and the 6 phones, no call made.
- **Fires and fire trucks** (`scenes/fireCrews.ts`; rules in
  `systems/emergency.ts` FireBoard): a car that blows up leaves its wreck
  burning (the fire follows it if it's shoved), a grenade or rocket within
  4.5 m of a building sets the wall alight. A fire flares up over 2.5 s,
  burns 75 s and dies down over the last 12 (a blast within 5 m feeds it
  instead); 6 at most (a new one takes the oldest's place). After 4 s a
  fire within 150 m with 20 s still to burn calls a fire truck
  (ServiceRun, `#c3191c`, lights and siren). It always pulls out of the
  fire station (`depot`: `world/landmarks.ts` placeFireStation, on the
  road at its door; never one claimed from traffic), cruising at 18 m/s,
  top 25, given 150 s to get there. It pulls up, the siren stops
  (lights on), two firefighters (`ped_stocky`, tan coat, yellow helmet)
  step down, walk to either side of the fire and hose it: 7 s for a full
  fire with one hose, half that with two (hosed down, it never flares
  back); then back in and home to the station with the lights off
  (`ServiceRun.goHome`: it pulls up at the door and waits there until
  out of view, then it's retired; with no depot, off as traffic). Burnt
  out before it got there, it turns for home too (take the truck while they're
  out and they hose on by hand: *Borrowed Blues*). 2 trucks at most; none behind
  the title, in a timed race or quiet mission, or the cold open (fires there burn out by
  themselves). The look (`render/emergencyLook.ts` fireLook): bigger
  flame particles than a burning car's, smoke from 3 m downwind (it's
  drawn over the flames), embers, a flickering orange pool on the ground
  (brighter at night); arcing water drops (streaks in the smoke pool,
  started along their flight so a slow frame still shows a jet) and steam
  where they land. Nothing hurts anyone (a molotov's fire still does).
  Street events: `fire`, `fireTruck`, `hose` (the pump's hiss), `fireOut`.
- **Tow trucks** (`scenes/tows.ts`; `towPose`, `towPriority`, `winch` in
  `systems/emergency.ts`): every 30–60 s (`BUSY`: none in a timed race,
  the cold open or behind the title; less often while wanted) a tow truck (`tow_truck`,
  `#e8b923`, claimed in traffic within 140 m or brought in) comes for a
  car within 110 m: a wreck whose fire is out (the player's included)
  (or a crash or dumped getaway car flagged `towable`) first, then an abandoned car, then, one pick in two, a parked one;
  never a car still burning, a bike or a bus (anything up to a fire
  engine goes: `MAX_REACH` 6.2 m half-length), an activity's car, or the
  car the player just left unless it's a wreck. On Low Key a car left off
  the road (on a verge, a lawn, the sand) counts too (0.57.0; before, only
  one on the carriageway or at a kerb). First at 20 s, then every
  30–60 s (0.57.0; was 45–90 s). It
  drives over, then lines up 3 m to the side of the car and just beyond
  it, tail to it, facing the way it came (`pullIn`), so the car goes on
  the hook by its nose or its back; winches it up over 2.5 s (`tow`
  event) and drives off as calm traffic with the car riding along the
  truck's own path (`TowTrail`: breadcrumbs of the truck's middle, the car
  that far back along them; pushed straight back off the hook while the
  truck reverses), with no speed of its own, so no skids. The amber beacon on the cab
  turns throughout (towLook). Both are retired once far and unseen (or
  40 s towing unseen). Take the truck, knock its driver out or get into
  the towed car and the tow's off: the car stays, an ordinary abandoned
  car. One at a time (a crash's own follow-on tow, V2-10, may come while
  another's out: two at most). A truck stays claimed until its tow is done
  (`hauling`), so no other errand takes it mid-tow. On Low Key only cars on
  the carriageway are taken, and the truck lines up on the side with more
  room.
- **Car alarms** (`scenes/alarms.ts`, `AlarmBoard`): a crash against a
  parked car (any car's: the contact point on its body, ±0.6 m), a bullet
  into one, or a blast within 14 m sets its alarm off: the four
  indicators flash amber at 2 Hz with a wash on the road (alarmLook), and
  a `street` event `alarm` every 1.6 s plays one cycle of its siren
  (`sfx.carAlarm`: whoops, a hi-lo two-tone, or chirps and two honks, one
  per spot, through a little distorted horn speaker). It stops after
  20 s, or when the car's driven off (getting in clears `parked`), towed,
  wrecked or recycled; set off again, it starts over. 4 at once; not
  behind the title.

**Borrowed Blues** (V2-09; `scenes/serviceTools.ts`, rules pure and
tested in `systems/serviceTools.ts`, `tests/serviceTools.test.ts`). Steal
a service vehicle and its tool works, on one action slot (the fire
button's: left click / J, the pad's X, the touch car FIRE button showing
the tool's icon and name; no drive-by from these three). `main.ts` hands
the press, the hold and the aim to `cityLife.tools.control()` each frame
and caps the player's throttle through `tools.limit()`; the pay is
[*Progression*](progression.md), [*Borrowed Blues duty*](progression.md).

- **Hose (fire truck):** held, the roof monitor (0.45 × the body's reach
  ahead, 2.7 m up) sprays a cone 16 m long, ±13° (`hoseHit`), cut short by
  the first building in its way (`clipJet`). It points where you aim (the
  mouse cursor, the right stick, or a drag on the touch HOSE button, read
  like the twin-stick aim pad), else at a burning fire within 60° of the
  nose, else straight on (`hoseHeading`). Everyone in it is knocked flat
  and back along the jet (6 m/s at the nozzle, half at the far end, down
  2.2 s, each at most once in 1.4 s: `pedDown`, cause `water`, the
  player's: assault, as a punch); a moving bike's rider is thrown off;
  cars are shoved along it (9 m/s²); a car that has caught (burning down
  to its blast) is doused, its health lifted just over the fire line
  (`douse`); a fire it reaches goes out at three crew hoses' pace (a full
  fire in ~2.3 s; `FireBoard.hose`, `street` `fireOut`). The jet is
  Effects' soft pool (64 drops a second at 17 m/s, streaks along their
  flight) with steam where it lands on a fire and a splash off the road
  (`render/emergencyLook.ts` `toolsLook`). **Stranded crews:** take a fire
  truck from a fire while its crew is out and the two firefighters stay
  on the pavement, wave after it and hose on by hand at a crew's pace, so
  the borrowed monitor beats them to it if you're quick; out (or burnt
  out), they walk off as passers-by.
- **Chime (ice cream van):** a press plays the jingle (and again every
  6 s, for 30 s; press again to stop it). Parked (under 0.8 m/s) while it
  plays, the van anchors a queue at its hatch (a `Gathering` queue, up to
  9, recruited from calm passers-by within 45 m, `roomFor` permitting)
  that's never served: it waits there, a lure, while you get out and do
  what you like. Drive the van 6 m off and they run after it (*VAN
  NICKED*, below: unpaid, it's your queue); 15 s after the chime stops
  they're let go, walking on (`Chime`).
- **Winch (tow truck):** a press, stopped (under 3 m/s), hooks the car
  whose nearer end is closest to the hook (0.6 m behind the truck's tail)
  within 4.5 m (`hookDistance`): a wreck whose fire is out, a crash or
  dumped getaway left `towable`, or an abandoned car; never a parked one,
  one someone's driving or a scene's using, a police car, a bike, anything
  burning or longer than a pickup, or one already delivered (`hookable`).
  It's winched on over 1.6 s (the truck held to a crawl) and trails on the
  hook as the city's tows do (`towedPose` while it comes up, then
  `TowTrail` along the truck's own path), carried with no speed of
  its own; the truck is held to 15 m/s with no nitro (`capThrottle`). A
  press away from the yard drops it where it is; stopped in the docks
  yard, it's delivered (`tool` `deliver` with its condition). Get out and
  the car stays hooked to the parked truck; get into another vehicle and
  it's dropped. An amber beacon turns on the cab while a car's on.
- **The guard:** the player's borrowed vehicle (the one they're in, or
  left standing as their last) and the car on its hook are never taken by
  the city: `CityLife.keeps(v)` (`d.keep` plus `tools.guards(v)`) is what
  `ServiceRun.call`'s claim, the ice cream van and bus scenes' adoption,
  the tow trucks' pick, the double-parking and accident picks ask, a city
  tow truck on its way drops a car the player hooks first, and population
  upkeep keeps the hooked car. Ambulance, bus and police duty wait for a
  later version.

```ts
life.tools.control(pressed, held, aimHeading | null)   // main.ts, every frame (the fire slot in one of the three)
life.tools.limit(controls)                              // the player's controls, each step: the tow cap
life.tools.truck · .tool · .hooked · .delivered · .yard · .hosing · .chime · .queue · .guards(v)
life.keeps(v)                                            // no scene may take it (an activity's, or the guard's)
// Events: { type: 'tool', tool: 'hose' | 'chime' | 'winch', what, x, z, condition?, wrecked? } with what:
//   hoseOn · spray (the pump, every 1.1 s) · hoseOff · fireOut · chime · queue · release · hook · unhook · deliver · noHook.
```

**Budget:** no mesh, program or batch: the jet and steam are the soft
pool's particles, the beacon and the yard's ring the glow batch, the
queue people already on the street. iPhone profile (852×393, `medium`),
the ice cream van and a busker forced beside the spawn, a borrowed fire
truck turned on the five people in reach and hosing for 60 frames: 49
draw calls before the truck, 60 with it in view (its model and shadow
pass), 58.8 on average (61 at most) while it hosed and knocked four of
them flat.

**VAN NICKED** (V2-12; rules pure and tested in `systems/vanNicked.ts`,
`tests/crashers.test.ts`; `scenes/vanNicked.ts`). Drive off in an ice
cream van while people are queueing at it and the queue comes after you
on foot.

- **Whose queue:** the city's van taken while it's open (`IceCream` hands
  its queue to `life.vanNicked.take()` as the player gets in) pays
  `vanNicked` (300) and its stamp with two or more queueing, once (a van
  the player's left has no driver to open it again). The player's own
  chime queue (*Borrowed Blues*) chases the same way when they drive off
  from it, and pays nothing (it's your van, and the chime is free).
- **Off after it:** they stand staring until the van's 5 m from where it
  stood (`NICK_OFF`; 8 s of it not going and they walk on, unpaid), then
  `street` `vanNicked` (a record scratch: the van's music dragged to a
  stop; the scanner's QUEUE IN PURSUIT line) and they run at the player
  (in the van or out of it, at an officer's 5 m/s, in a ring round them:
  `surroundSpot`), waving their arms. Each gives up after 9–15 s of their
  own, or once the player's 32 m ahead of them; a 1.6 s glare and they
  walk on as passers-by. Caught up, they stand round you waving; nobody
  throws a punch.
- **Not heat:** held by the scene (`agent.scene`), they're no witness and
  make no call; none of it touches the police. They aren't `suspect`
  either: knocking one down (hosed, run over, punched) is an assault like
  anyone else's, and they drop out of the chase (handed back to the
  street, so the ambulance comes for the knocked out). The carjack itself
  is a carjack as ever.
- **Ice cream after all:** one who reaches the van parked with its chime
  playing (`tools.chime.on` and anchored) joins the chime queue there.

```ts
life.vanNicked.take(van, gathering, own, moving) → n   // drain a queue into the chase (IceCream on the theft, ServiceTools on the chime's release)
life.vanNicked.chasers · .van · .chasing · .own · .counts { city, own, paid, gaveUp, queued }
```

A headless check, `tools/tune/crashers.mjs` ([*Tuning harnesses*](testing.md)):
2026-11-02, the dev server, two runs of 12 races and 6 vans (the rendered
frames make runs differ a little). Races (a sports car put beside the
leader, a bot driving the route): all 24 joined, won 9 and 7 (in 10–16
s), the rest beaten; the RACE CRASHER stamp on every win; every prize
pulled up 10–20 m past the line (before the fix to finish it there,
100–250 m back where it was when the player crossed), its driver out
5–20 s after the win, and taken through the real enter button with no
carjack. Vans (the van forced open beside the player, taken through the
enter button and driven off at half throttle): 12 queues of 6, all chased
from 1.25 s, VAN NICKED paid and stamped, the nearest chaser 1.4–2.7 m
from the van, all given up in 5–12 s, and no star from any of it (one
passer-by's call, about the carjack). **Budget:** nothing new drawn: the
chasers are the queue (people already out), the markers and the prize's
ring the glow batch.

## Street events (shoplifters, dog walkers, the delivery rush)

Three scenes for the street's small dramas (V2 W3; rules pure and tested
in `systems/shoplifting.ts`, `dogWalks.ts`, `deliveries.ts`,
`tests/cityEvents.test.ts`; drawn by `render/cityEventsLook.ts`). Each is
on the TEST menu's scenes tab and a title highlight.

**Shoplifter** (`scenes/shoplifters.ts`, clock `shoplift`: every 100–200
s, BUSY and WANTED_PACE; `shopliftChance`: 9–19 h always, 7–21 h half,
else 5%). A thief bursts out of a shopfront 10–50 m off in view with a
bag of goods (the `package` model held in front, a red ring at their
feet) and runs the pavements corner to corner (on Low Key out of a
boulevard shop's door and along the sidewalks, `fleeWalk`); `street` `shoplift` (the
shop door, the scanner). A security guard in black follows 0.8 s later
in bursts (2.4 s sprint in every 4: `guardSprints`), shouting, and gives
up after 9–14 s (a shaken fist, back inside). The thief is `suspect`
(knocking them down is no assault) and gets away after 32 s or 65 m.
Floor them (car, punch, taser) and the goods drop in a pulsing amber
ring for 45 s, the guard minding them; walk over them and they're handed
back (`goodsReturned`): the guard cheers, $40 (`deps.reward`, HAVE-A-GO
HERO) and the `haveAGo` award and stamp at most once in 90 s
(`heroDue`). No patrol car joins (a pursuit needs a vehicle).

**Dog walkers** (`scenes/dogWalkers.ts`, `life.dogWalks`; clocks
`dogWalk`, unheld, and `dogBolt`, BUSY). Up to 3 passers-by walk a dog,
recruited 25–90 m off out of view, dropped past 110 m: most in the
suburbs and by the parks, mornings (7–9:30) and evenings (17–20), some at
midday, almost none at night (`walkersWanted`). The dog is a `DogPack`
dog in mode `led` (`walked`, steered to a goal) at heel, a lead (the
`dog_lead` stand-in, stretched hand to collar) between them; strays and
walked dogs share 6. Gunfire or a knock makes it slip; otherwise every
80–160 s one in view 8–45 m off **bolts** (`dogLoose`, the scanner):
15–30 s of 12–24 m legs at 6.2 m/s, out across the road (traffic brakes
for it: `obstacles()`), barking, the owner running after it calling,
then loose, sniffing about while the owner walks up. Reach it on foot
(1.5 m, 2 s after it slips) and it follows a step behind you
(`dogCaught`); bring it within 2.6 m of its owner (or let them reach you)
and they cheer: GOOD BOY, $25, no CRED (`dogHome`). The owner reaching it
loose ends it too; after 80 s they give up and it's a stray.

**Delivery rush** (W3-C; `scenes/deliveries.ts`, `life.deliveries`;
clock `delivery`: every 14–32 s up to 3, BUSY; weighted by `mealRush`:
12–14 and 18–21:30 in full, half an hour's ease either side). Scooters in
delivery orange with a food box (`package`) come in off-screen and ride
2–4 legs between the takeaways (the shopfront spots, neon first) and the
doors (`pickParkingSpot`), pulling in at the kerb 2.5–4.5 s (`delivery`)
before riding off as traffic. With food on board they're urgent (ambers,
gaps, overtakes, 16 m/s); 30% of those legs run the reds too. Knocked off
or wrecked, the food goes everywhere (`dinnerSpill`: bits in the soft
pool, the scanner); the player's doing is the `dinnersRuined` award (200)
and DINNER'S RUINED stamp. Take a moped and the order's yours
(`deliveryTaken`; `modes/deliveryMode.ts`): a door 180–420 m off, on the
radar and in the docks-orange ring and beacon, `12 + dist/9` s on the
clock. Stopped within 8 m of it (or on foot within 3 m with the moped
within 30 m): `delivered` and a tip through `deps.reward`: `(15 + 0.12 ×
dist × (1 + time to spare)) × condition` (each crash over 3 m/s knocks
the food, being thrown off −0.5), late a token $5 × condition, below 0.25
nothing. 30 s late, 25 s off the moped, 80 m from it or wrecked: cancelled
or lost.

```ts
life.dogWalks.walkers · .runaway · .force() · .bolt() · .obstacles(add) · .counts { slipped, returned, owner, lost }
life.deliveries.riders · .mine (the player's order) · .spills / .spilt · .result · .force() · .counts
// Shoplifters: life.scenes (kind 'shoplift') .lifts · .force()
```

A headless check (2026-12-07, dev server, SwiftShader): shoplifter
ignored (chase, fist, back in; gone in 32 s), tripped (goods, $40, HERO
stamp); a dog caught and returned ($25), another left to its owner;
riders picking up and dropping off, one knocked off (spill), one taken
and delivered (tip paid, DELIVERED banner). Over 6 min of 3 riders
always out, 3 of 18 came off by themselves (all urgent ones before the
red-light rule: 7 of 14). **Budget:** no mesh, program or batch: the
riders are traffic scooters, the dogs the pack's, the box, goods and
leads the props' `things` family, the rings the glow batch, the spill
the soft pool. Draw calls 54–74 through the run (64 before the first).

## Street scenes (W3-C: the march, roadworks, bin day, parcel vans)

Four scenes for the City's streets (rules pure and tested in
`systems/streetScenes.ts`, `tests/streetScenes.test.ts`; drawn by
`render/streetScenesLook.ts`). Each is on the TEST menu's scenes tab, a
title highlight (by its hours), a scanner topic and a job's `scene`. They
step on every map but start only where `cityStreets(life)` (the City, or
a map built from its lots: not Low Key) and never on Northridge
(`mountain = false`); `force()` ignores the hour and district. Lines are
the barks' existing `tut` and `cheer` cues, said by named passers-by
nearby (scene-made people are strangers).

**QUIET PLEASE march** (`scenes/quietMarch.ts`, `life.march`; clock
`march`: every 220–380 s, one, BUSY at WANTED_PACE; 10–17 h in Glass
Heights and Cobble Row, `marchTime`). A pro-Mayor rally, 9–12 in navy and
white, three abreast in rows 1.5 m apart, walks 1.15 m/s down the lane of
a plain two-way street (`laneRun`: three blocks straight on through the
junctions, two at least; a `RoadPath` sampled every metre), starting
45–120 m off out of view. Placards (the `placard` stand-in, bobbing to
the chant) and a QUIET PLEASE banner across the front row. A police car
9 m ahead, lights and no siren, drives at their pace as a rolling
roadblock (a scene driver: no lights stop it) and pulls away 13 m from
the end; the traffic behind is held by the marchers themselves (people
are obstacles) and honks. They chant every 3.6 s (`march`: the chant,
the scanner). The traders' counter-protest (3–5, red placards) is put on
the far corner once it's out of view; at the end the two face off 14 s
(chant, cheers), then everyone's handed back. A car of the player's
bearing down (5 m/s, within 11 m ahead and 2.6 m of its line) scatters
everyone within 16 m (`scatter`, ~3.5 s; they fall back in unless fewer
than 4 are standing). The player's air horn within its reach + 6 m: they
stop and shake their fists (`jeer`, BOOs), the traders and a passer-by
cheer. Two marchers knocked down by the player: DISPERSED (400, stamp
QUIET PLEASE WENT HOME EARLY), once a march. Over after 260 s at most.

**Roadworks** (`scenes/roadCrews.ts`, `life.roadworks`; clock
`roadworks`: every 200–320 s, one, held by the title and activities;
7–20 h). One lane of a plain street closed 12–26 m into it, 50–130 m off
out of view (not on a lane with fixed works, near a bus stop, a landmark
or a car): a taper of cones, barrels every 2.6 m on the lane's inner
edge, a barrier across each end, the trench and its steel plate, a sign
before each side, the crew's white pickup inside (hazards), and two
temporary lights (`traffic_light` at 0.6, a red or green lens in the glow
batch). `ShuttleLights`: the closed side 9 s green, an all-red until the
stretch is clear (2.5–14 s), the other side 7 s, all-red, and round.
Each side's red is a stop-line obstacle (`CityLife.obstacles`: the
closed side's 3 m before the works, the other's 16 m past them, so a car
coming round never meets anyone inside `PASS_ABORT`); on the closed
side's green, cars within 16 m of the works are sent round through the
other lane (laneDriver's `passWant`, held on till past), and queued cars
on both sides don't overtake by themselves. As the other side's turn
comes, the front of the closed queue jumps the red 30% of the time and
the other side waits and honks till it's through. Three in hi-vis: one
digs at the trench, one fetches from the pickup, one by the lights
waving the traffic on. The player's car knocks cones and barrels flying
(`ConeField`: up, spinning, settling on their sides; `cones`); four in
3 s is DIVERSION (200, stamp STRAIGHT THROUGH THE ROADWORKS), once a
site; the crew scatter and a passer-by tuts. Packed up 150–240 s in,
once out of view.

**Bin day** (`scenes/binDay.ts`, `life.binDay`; clock `binDay`: every
160–280 s, one, held by the title and activities; 6–11 h in Maple Flats
and Cobble Row, `binTime`). Bins (`trash_bin`, a third `recycling_bin`)
out on one kerb every 7–10 m for two blocks, clear of the junctions
(`binSpots`); the green lorry (`garbage_truck`, a scene driver) creeps
4 m/s from stop to stop (`lorryStops`: one for two bins within 11 m, one
for a bin on its own), waiting at a red before each junction. At a stop
the lane's blocked (LaneBlock: the queue honks, the odd driver goes
round), hazards on, and its two in hi-vis wheel each bin to the back,
tip it (1.5 s, `binTip`: the lift's hiss and a clatter) and wheel it
back, already walking to the next pair's bins as it moves up; on after
both are back (at least 5 s, at most 28). After the last stop the crew
climb in and it goes as traffic; the bins stay out until the street's
out of view (60 s at most). Take the lorry and the round's off: the crew
shout and wave after it, a passer-by tuts.

**The tipper** (Borrowed Blues' fourth tool: `toolFor('garbage_truck')`
is `tip`; `scenes/serviceTools.ts`, card BIN LORRY · TIP RUBBISH). A
press drops a pile of rubbish across the road 2.2 m behind the lorry's
tail (`Slicks`: one every 3 s, 4 at once, each lying 70 s; `tool` `tip`,
the same hiss and a heavier clatter; `noTip` while it reloads). The pile
(bags, boxes and litter strewn by its seed, a puff of dust as it lands)
is 3.4 m across: any car on it gets `RUBBISH` grip (0.32, top 0.75) in
place of the ground's (main.ts), and one hitting it at 6 m/s or more
slews round (a 2.2–3.2 rad/s twist, a sideways shove; once a pile per
car); the first of the city's drivers to slew on each is FLY-TIPPING (250,
stamp THEY SKIDDED ON YOUR RUBBISH; `tool` `skid`).

**Parcel vans** (the delivery rush's vans; `scenes/parcelVans.ts`,
`life.parcelVans`; clock `parcels`: every 35–75 s, two at once, held by
the title and activities; `parcelRush`: none before 8 or after 20, most
round 11:30 and 17). A van in traffic 30–130 m off (or one brought in)
double-parks mid-block in its lane, hazards on (LaneBlock as above). Its
courier in red dashes (sprints) out: the parcels stacked on the pavement
by the back doors, one per door (1–3 doors found along the kerb), then
one at a time to each doorstep and back (`parcel`); then back in, and
the van drives on as traffic 7–14 s to stop again (2–3 stops a round).
On foot, walk over a parcel (1.2 m; on a doorstep or the stack) and it's
yours: $10–35 through `deps.reward` (PORCH PIRATE, `parcelNicked`, the
scanner); the courier, if within 26 m, shouts and shakes a fist, and a
passer-by tuts. Parcels on doorsteps lie 90 s, with a faint amber ring
while the player's on foot within 25 m.

```ts
life.march.list · .force() · .counts { started, scattered, jeered, dispersed, facedOff }
life.roadworks.sites (lights, cones, poles, truck, crew, jumper) · .obstacles(add) · .force() · .counts
life.binDay.rounds (bins, stops, crew, lorry) · .force() · .counts { rounds, tipped, stops, taken }
life.parcelVans.runs · .parcels · .force() · .counts { vans, stops, delivered, nicked }
life.tools.slicks (Slicks) · .gripAt(x, z)
```

A headless check (2026-12-10, dev server, SwiftShader, fixed seed): the
march walks 172 m and faces off; scattered by a car, jeers at the horn;
the roadworks' lights cycle with cars sent round and a red-light jumper,
DIVERSION through the cones; the lorry works 6 stops (9 bins tipped) and
leaves; taken, the crew shout and its tipper's piles slew a car
(FLY-TIPPING); a van's courier delivers to 2 doors over 2 stops, and a
parcel's nicked ($13–32). **Budget:** no mesh, program or batch: the
people are the crowd's, the cars traffic models, the placards,
packages, cones, barrels, bins, barriers, signs, temporary lights and
rubbish the props' `street` and `things` families, the lenses, hazards
and rings the glow batch, the dust the soft pool. iPhone profile
(`framecost.mjs --scenario scene`, 0.35×, 30 frames, the player on foot
at the scene): standing downtown with none 47 calls, JS 6.6 ms; the
march 51 (JS 7.9), roadworks 47–49 (8.3); in Maple Flats with none 33–37
(6.5), bin day 40–42 (8.3), a parcel van 35 (6.1); 35 programs
throughout. The scenes' own JS: 0.17 → 0.22–0.36 ms a frame.

## Station bays

The police station's cruisers (2 on the kerb in the city, 3 nose-in in
Low Key's lot) and the fire station's two engines on its apron
(`stationBays` in `world/landmarks.ts`) are parked cars:
`CityLife.maintainBays` (both maps, with population upkeep) fills an
empty bay within 150 m of the player while it's out of view, through
`Population.parkAtBay` (flagged `parked` and `bay`: outside
PARKED_COUNT, recycled when far like any parked car, never towed). They
can be stolen like any parked car; the units that answer a call are
fresh ones from the door, not these.

# The crossing (one map to the other over the bridge)

The owner's request (2026-12-10): "Connect Low Key to the City via that
bridge on the west. I don't mind if it's not a seamless transition." Low
Key's west causeway and a new causeway off the City's east ring road are
one long bridge with a cut in the middle: drive (or walk) out along either
and a sea mist thickens; through it the page reloads into the other map
and you come out of the same mist on the far bridge, driving in, with
everything you had. Open from the start, both ways.

## How it plays

- **The mist** (`ui/crossingMist.ts`, `.css`): a screen-wide bank over the
  3D view, under the HUD and the thumbs (z 5; a DOM layer, no draw call,
  `display: none` when clear). On a linked road it thickens from
  `MIST_FROM` (140 m from the road's end) to solid at `CROSS_AT` (30 m),
  as the square of how far in (`mistAt`), pale by day and blue-grey at
  night (`uNight`). The barrier still stands 1 m short of the end, unseen.
- **Through it** (free roam, alive and free, on the road: not swimming):
  the world holds (`ProgressDirector.frozen`), the mist closes over 0.35 s
  with LEAVING LOW KEY / THE CITY, an open chain is banked, the save is
  flushed and 0.55 s in the page reloads into the other world
  (`switchWorld`, which also makes it the title's choice next time).
- **The reload**: `index.html`'s inline script reads the hand-off before
  anything loads and puts the same mist and card up at once, so the load
  never shows the title or a bare page; `CrossingMist` takes the element
  over. At boot `waitingHandoff` reads the record once (and clears it):
  instead of the title, play starts (`frontDoor.play()`; the cold open is
  waived for the page, `OpeningMode.waive`, so it's still due for the
  City's own PLAY), and the player is put `ARRIVE_AT` (52 m) in from the
  far road's end, in the same lane and at the same angle to the road. The
  world holds under the mist at least 0.6 s and until the props are in
  (`look.props.loaded`, at most 4 s), then the mist thins over 0.9 s to
  the bank's level there and clears as they drive in.
- **On foot** the same: walk out into the mist and come out walking on the
  far bridge. By boat or swimming, no (the sea is the sea).
- **Busy** (a job, a race, a fare, a lift, a Chaos Run): no mist; the
  barrier stops you, and within 70 m the feed says THE BRIDGE TO THE CITY
  CAN WAIT · FINISH THIS FIRST (once per approach).
- **Sound**: no title tap on the far side, so the first touch, click or
  key in play unlocks audio (iOS needs a gesture).

## What crosses (`Handoff`, game/crossing.ts)

The car (archetype, paint as 0xrrggbb, health and max health, burning,
burst tyres, forward speed; heading kept against the road, capped at
0.6 rad), or on foot their speed; health, armour, every weapon and its
ammo and the one in hand; the run's score and the nitro; the hour, the
weather (`WeatherCycle.save/restore`) and the night level (the mist's
colour before the game's up); the stars. Cash, the shop's upgrades and
CRED aren't in it: they're the shared save ([progression.md](progression.md)
*One wallet*), flushed before the reload.

- **Stored** in sessionStorage (`curbside.crossing`; localStorage if that's
  blocked), read once and removed at boot. Ignored when older than a
  minute (`HANDOFF_MAX_AGE`), for another world, or not a record;
  every field is checked and clamped (`readHandoff`): an archetype this
  build doesn't know comes across on foot, unknown weapons stay behind.
  A failed write leaves you this side (a feed line).
- **The stars** (`starsAfterCrossing`): a star down, but one stays one
  (5→4, 4→3, 3→2, 2→1, 1→1, 0→0): the bridge alone never shakes them.
  The far side's police pick the chase up: the level is forced (a fresh
  call: dispatch tracks you for the first seconds, the search circle on
  you) and, for 24 s while the mist hides it or it's off screen, units
  come in off the bridge behind you (`PoliceContext.entry`, set through
  `Heat.entry`: 12 to 30 m from the end in turn, as traffic (turning at
  the end, or parked out of view by the sim LOD) can block one, rolling
  in at speed; never within 22 m of you)
  instead of out of the station.

## Map data

- A barrier dead end with `link: "<world id>"` goes on to that world
  ([map-files.md](map-files.md) *Nodes*). `crossingRoads(map, graph)`
  lists each with its road's centreline from the end inward; arriving
  uses the far map's road that links back to where they came from (none:
  boot as usual, at the title). Low Key's `n10` (the west causeway's far
  end) links to `city`; the City's `bridge-end` (a causeway, `bridge`,
  off `j16_9` at the east ring road, x 512, z 64, out over the sea to
  825, −25) links to `lowkey`. The two far ends point the same way
  (tested), 18 m wide, one lane each way, the island's markings (a
  causeway in a city map isn't drawn as a city street), buoys down both
  sides. Low Key's east causeway stays out (a barrier, no link).
- The map editor keeps a link through edits; removing the barrier drops it.

## Code

- `game/crossing.ts` (pure, `tests/crossing.test.ts`): the roads
  (`crossingRoads`, `onRoad`, `pointIn`, `turnFromRoad`), `mistAt`,
  `starsAfterCrossing`, the record (`readHandoff`, `storeHandoff`,
  `takeHandoff`).
- `game/crossingRuntime.ts`: `Crossing` (per frame on the `real` clock:
  the bank, crossing, the arrival's hold and thinning, the police entry),
  `waitingHandoff`. main.ts makes it after the director and MY MAPS,
  `frameSystems.add('crossing', …)`, `__ub.crossing`; the boot shows the
  title only when there's no arrival.
- Cost: one distance check a frame off the bridge; on it a walk over
  ~70 centreline points and a style write when the mist changes by 1%.

## Open

- The hand-off is per tab: a second tab on another map keeps its own
  cash in memory and the last to save wins the shared wallet.
- The reload is as long as a boot (about 2–4 s on the phone, under the
  mist). **Ask the owner** how long it feels on the iPhone, and whether
  the mist bank is the right length (from 140 m).

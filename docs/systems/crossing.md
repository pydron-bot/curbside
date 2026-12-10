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
  `MIST_FROM` (140 m from the crossing point, the cut) to solid at
  `CROSS_AT` (30 m), as the square of how far in (`mistAt`), pale by day
  and blue-grey at night (`uNight`); on Northridge's side mountain fog,
grey-green (`CrossingMist` kind `mountain`, and index.html's boot veil
when the record goes `to` northridge).
- **The bridge runs on** (the owner: "it should just keep going"): no
  barrier; the road carries on `LINK_RUN_ON` (250 m) past the cut to its
  end. The widest view along it (Angled at 852×340, top speed, camera at
  65 m) sees 132 m (overhead 103; 852×393 118; 1280×720 102), so at most
  102 m past the cut before the crossing fires, and arriving at 52 m the
  road behind runs on out of view too. Traffic drives on out and turns at
  the end, unseen. The bounds stop 60 m past the cut (lowKey.ts
  `finishIsland`), so the radar's and full map's scale is as before and
  the bridge runs off the map's edge.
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
- **Busy** (a job, a race, a fare, a lift, a Chaos Run): within 70 m the
  feed says THE BRIDGE TO THE CITY CAN WAIT · FINISH THIS FIRST (once per
  approach); the mist thickens as ever and, through it, turns you round
  out of sight: you come out of it `ARRIVE_AT` in, heading back in at the
  same speed in the other lane (THE MIST TURNS YOU BACK), the mist
  thinning as on arriving. In a car or on foot.
- **Police** never put a roadblock on a linked road (`graphRoadblock.ts`).
- **Sound**: no title tap on the far side, so the first touch, click or
  key in play unlocks audio (iOS needs a gesture), as after a map picked
  on the title ([ui.md](ui.md) *The title's map picks*).

## What crosses (`Handoff`, game/crossing.ts)

The car (archetype, paint as 0xrrggbb, health and max health, burning,
burst tyres, forward speed; heading kept against the road, capped at
0.6 rad), or on foot their speed; health, armour, every weapon and its
ammo and the one in hand; the run's score and the nitro; the hour, the
weather (`WeatherCycle.save/restore`; Northridge's snow too, arriving
as rain and no cover on a map where it never snows) and the night level (the mist's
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
  instead of out of the station. The entry points are measured from the
  cut, in the solid mist.

## Map data

- A barrier dead end with `link: "<world id>"` goes on to that world
  ([map-files.md](map-files.md) *Nodes*); the graph marks it `linked` (no
  barrier). `crossingRoads(map, graph)` lists each with its road's
  centreline from the end inward, distances (`ds`) from the cut
  (negative out on the run-on, which counts as through the mist;
  `runOnFor` shortens the run-on on a road too short for it); arriving
  uses the far map's road that links back to where they came from (none:
  boot as usual, at the title). Low Key's `n10` (the west causeway's far
  end, −990.5, 270.9) links to `city`; the City's `bridge-end` (a
  causeway, `bridge`, off `j16_9` at the east ring road, x 512, z 64, out
  over the sea to 1051, −132) links to `lowkey`. Each runs straight on
  250 m from where it ended in 0.68.0 (that point a `via` now), so the
  cut, and the mist, are where they were. The two far ends point the same way
  (tested), 18 m wide, one lane each way, the island's markings (a
  causeway in a city map isn't drawn as a city street), buoys down both
  sides.
- **Low Key ↔ Northridge**: Low Key's east causeway end `n11` (934.2,
  −584.4) links to `northridge`; its 250 m run-on starts at the old
  barrier (791.2, −379.3, a `via` now, the cut). Northridge's `pass-end`
  (−40, 978) links to `lowkey` down `r9-pass`, the south pass, 250 m on
  from the cut. The notice reads THE ROAD TO… where the linked edge isn't
  a causeway (`CrossingRoad.bridge`). Low Key's lines say the east bridge
  is open to the mountains.
- The map editor keeps a link through edits; removing the barrier drops it.

## Code

- `game/crossing.ts` (pure, `tests/crossing.test.ts`): the roads
  (`LINK_RUN_ON`, `runOnFor`, `crossingRoads`, `onRoad`, `pointIn`,
  `turnFromRoad`), `mistAt`,
  `starsAfterCrossing`, the record (`readHandoff`, `storeHandoff`,
  `takeHandoff`).
- `game/crossingRuntime.ts`: `Crossing` (per frame on the `real` clock:
  the bank, crossing or turning back, the arrival's hold and thinning,
  the police entry),
  `waitingHandoff`. main.ts makes it after the director and MY MAPS,
  `frameSystems.add('crossing', …)`, `__ub.crossing`; the boot shows the
  title only when there's no arrival.
- Cost: one distance check a frame away from the bridge; within ~420 m
  of its end a walk over ~200 centreline points and a style write
  when the mist changes by 1%.

## Open

- By boat, or swimming out past the cut, the run-on's end can be seen
  (the mist is only on the road).
- The hand-off is per tab: a second tab on another map keeps its own
  cash in memory and the last to save wins the shared wallet (the owner:
  noted).

The owner's calls (2026-12-10): the reload feels right, the 140 m mist is
the right length, 1★ stays 1★, CRED and perks are kept across maps, the
first unit off the bridge is fine.

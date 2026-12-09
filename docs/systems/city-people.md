# The City's people

Low Key's people ([low-key.md](low-key.md) *Islanders*, *Barks*, *Talk-to*,
*Memory*; design in [../LOW_KEY.md](../LOW_KEY.md) *The people of Low Key*)
on the grid city: a fixed roster of named people the crowd is made of, who
bark, can be talked to and remember the player. Everything past the roster
is Low Key's code, unchanged: the roster (`IslanderRoster`), `Barks` and
`IslandBarks`, `Conversation` and `IslandTalk`, `IslanderMemory` and its
hooks, the hospital stays. main.ts builds one roster for the map it boots
(`islanders`: Low Key's, or `buildCitizens`'), and picks the line banks by
map.

- **Places** (`Place` in `game/islanders.ts`): homes and workplaces by
  index, `{ x, z, spot }`, `spot` the name talk-to may mention (`{spot}`).
  Low Key's are its lots (`islandPlaces`, one per lot, same indices: the
  saved roster doesn't move); the city's come out of `buildCitizens`.
- **Roster** (`game/citizens.ts`, tested in `tests/citizens.test.ts`):
  `buildCitizens(city, plans)` with the look's building plans (`look.plans`),
  the same people every game (seed 1337: 2,978; 2,633 locals, 345 hotel
  guests; 1,613 jobs at 505 workplaces; 20 ms to build on desktop). Both
  maps build on `TownBuilder` (names, looks, households, round-robin
  hiring), Low Key's draws kept in their old order.
  - *Homes:* `CITY_HOUSEHOLDS` (1,240) spread over the buildings by floor
    space above any shops (storeys of 3.2 m) × the district's share that's
    homes (`LIVING`: Maple Flats all, Cobble Row 0.7, Neon Mile 0.6, Glass
    Heights 0.25, Rustwater 0.06). Each household is a flat, its own place
    at the building's middle, so the same block's other flats are its
    neighbours. Households are smaller than the island's (`FLAT_SIZES`).
  - *Guests:* a building with a HOTEL awning is a hotel (named from
    `HOTEL_NAMES`); `CITY_GUESTS` (350) over them by size, a room each
    (role `tourist`, title *Visiting*).
  - *Jobs:* 55% of the shopfronts with a trade on the awning
    (world/shopSigns.ts `awningSign`) are someone's business, each under a
    name of its own (the trade's `names`, else "{surname}'s {noun}": "Hayes's
    Bakery") with its titles and shifts (`TRADES`); Glass Heights' biggest
    shopless blocks are offices (`OFFICE_NAMES`), Rustwater's biggest sheds
    yards (`YARD_NAMES`, hi-vis); the hotels; the police and fire stations,
    the hospital (scrubs) and the Pay 'n' Spray bays, at their landmarks
    (`placeStation`, `placeFireStation`, `placeHospital`,
    `placeSprayShops`). Stations and hospital hire first; the rest in a
    shuffled round-robin. 62% of locals work; jobs left over are commuters'
    from out of town (not in the roster). Others are retired, students,
    between jobs, at home (`IDLE`).
- **The crowd:** the grid's walkers (`Population.trySpawnCluster`) come from
  `pickOut` like the island's (out at this hour, likelier near home or
  work, 120 m), else anonymous. Scenes' people (`life.addPed`: drivers,
  officers, buskers) stay anonymous. At 15:00 about 1,000 are out across
  the city, at 04:00 about 80.
- **Lines:** `game/cityBarkLines.ts` (`CITY_BARK_LINES`, 638 lines) and
  `game/cityTalkLines.ts` (`CITY_TALK_LINES`, 470), same cues and fill-ins
  as the island's, in the city's voice (British, the Quiet Streets Act and
  its wardens, the five districts, rain, roadworks, pigeons). Barks keep a
  memory of what the street said lately (`Barks.heard`, game/lineMemory.ts) and pick another
  while one fits, so a busy pavement doesn't echo; the town's news
  ([low-key.md](low-key.md) *Town news*) goes round the City too, by
  district ("by Glass Heights").
- **Reactions and barks** both see a dodge: scenes/reactions.ts reads
  crowd.ts `dodged` (the shaken fist) and hands the person on through
  `onDodge` to `IslandBarks.nearMiss` (the word). A bump gets Reactions' shove or OI! and a `bumped` line.
- **Save:** `SaveData.town` in the city's own save (each map saves apart),
  under the roster's signature, as on Low Key.

```ts
buildCitizens(city, plans, seed?) → { people: Islander[], places: Place[] }
islandPlaces(island) → Place[]                    // Low Key's lots as places
new TownBuilder(rand, firsts?, lasts?, idle?)     // .household · .workers · .staff · .hire · .idleTitles
CITY_BARK_LINES · CITY_TALK_LINES · CITY_HOUSEHOLDS · CITY_GUESTS
__ub.islanders (the roster on either map) · __ub.barks · __ub.talk · __ub.townMemory
```

**Budget.** Nothing drawn: the crowd's batches and the 3 DOM bubbles as on
Low Key. `pickOut` scans the roster once per walker spawned (~0.17 ms on
desktop for 2,978; a few spawns a second). About 3,000 small records and
1,758 places in memory.

**Gaps.** A map edit's live rebuild (the map editor) keeps the roster built
at boot: someone may live in a block the edit removed until the next load.
Hostile people don't call the police and fans give nothing extra (as on Low
Key; the next step, NPC actions).

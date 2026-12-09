# Bridges and overpasses (decks)

A road-graph edge can be raised on a deck: a bridge over water or an
overpass over another road. The file's `deck: { height, ramp }` is in
[map-files.md](map-files.md); the test lake (`?world=testlake`,
`tools/maps/testlake.py`) has one of each: `high`, 6.5 m over `mid-n`, and
`lake-br`, 4.5 m over the lake. Low Key has none, so nothing here runs
there (`Decks.any`, `createIslandDecks` returns null).

## The road graph (`world/roadGraph.ts`)

- `GraphEdge.deck` (`DeckSpec { height, rampA, rampB }`), `RoadGraph.raised`.
  Junctions stay on the ground: a ramp starts at the edge of its node's
  disc (`radius`) and is eased (smoothstep) up to `height`.
- `heightAt(edge, s)`, `slopeAt(edge, s)`.
- Lookups by level: `nearest(x, z, max, out, y = 0)` only sees road
  within `LEVEL_SLACK` (2.5 m) of the asker's height `y`, and says the
  road's height in `out.height`; `onRoad(x, z, y)`. Every caller that
  doesn't pass `y` asks about the ground, as before.
- `floorAt(x, z, y)`: the surface under someone at height `y` (a deck's
  height on its road out to `DECK_LIP` past the kerb, else 0).
  `underDeck(x, z, pad, minHeight)`: under a deck (a scan of the raised
  edges; for placement and once a frame for the view).

## Levels in the sim (`world/decks.ts`)

- Every vehicle and person carries a `floor` (the surface's height under
  them). `VehicleState.y` stays local, over the floor, so stunts and flying
  work unchanged; drawn at floor + y. Levels differ by more than
  `LEVEL_GAP` (2 m): `sameLevel`, `offLevel` (traffic obstacles), and
  `bodiesMayTouch` compares y + floor.
- `planDecks(graph)` (in `finishIsland`, `island.decks`): parapet boxes
  along both kerbs from ramp foot to ramp foot. All are solid to bodies up
  on a deck (`upOnDeck`: floor over `DECK_ON`, 1 m); where the deck is
  lower than `DECK_CLEAR` (4.2 m) they are also solid on the ground (with
  the island's obstacles), so the low ends of a ramp are walls from the
  side. Columns under the span (off the roads under it) are ground solids.
  The ramps' low stretches are solid to the crowd (`ramps`).
- `Decks` (main.ts): `deckGrid` / `rampGrid`; `ride(car)` after the static
  collisions: up and down the ramps with the road; over a deck's edge it
  drops (launched); in the air it keeps its floor until it is over a lower
  one; a car put somewhere else (respawn) just takes the new floor.
  `stand(ped)`: the player on foot climbs the ramps; someone past a parapet
  (out of a car pulled up against it) is put back inside the kerb.
  Parapets run the whole deck, so in v1 a car leaves a deck only at its
  ends (or over the top, flying).
- Traffic: lane drivers route along the graph as before (a raised edge is
  an edge); `routeFrom`, `tight`, turning round and rerouting look up roads
  on the car's floor; give-way, the car-ahead and oncoming checks skip
  other levels (`offLevel`); pursuit aims on the target's floor and routes
  when it's on another level. The player's floor goes to the police
  (`Suspect.floor`).
- Pedestrians: the crowd stays on the ground in v1 (no pavements or
  crosswalks on raised edges, the ramps solid to them); cars up on a deck
  are left out of the crowd's, poles' and knockables' collisions. Only the
  player on foot goes up.
- Water: `wet` and `deep` take a floor (islandWater.ts, `Wet`,
  `swimsAt`, `standHeight`): under a bridge is water, on its deck is dry.
- Placement skips raised edges like causeways (crosswalks, spots,
  kerbside, sidewalks, turf, stops, power); stunt ramps keep 35 m and power
  poles 18 m from a deck.

## Drawing (`render/island/islandDecks.ts`)

Two meshes in all, whatever the number of decks (+2 draws on the test
lake; 50–52 at its start against 51 before):

- **The deck**: the road surface (the paving's road kind, with its
  markings, stop lines and crossings), parapets (inner face, top, and a
  dark fascia down to the deck's underside, `DECK_THICK`) and concrete
  columns with caps. It is the paving's shader program
  (`pavingMaterial(true)`, same cache key, so no new compile) with a
  concrete kind (`K_CONCRETE`: panels, a joint every 6 m), depth-writing,
  `renderOrder` 3.
- **The shadow**: a transparent ribbon thrown down-sun by the deck's
  height in the vertex shader (`aLift`; faded at night) and a skirt along
  each parapet foot that isn't thrown, so an east-west deck (the sun along
  it) still reads as raised from above. Roads and water underneath are
  drawn as before.
- **The hole**: under a deck (`PlayerView.under`, `Decks.over`) the deck's
  fragments over the player are discarded in a dithered circle
  (`DECK_HOLE`, 3.2 m on foot, reach + 3 m driving), so you see yourself
  underneath.
- Vehicles, their shadows and glows, and people are drawn at their floor;
  the camera rises with the player's floor (`CameraRig.floor`, eased) and
  the player's ring sits 0.25 m over a deck so a ramp doesn't cut it.

## Not in v1

Junctions on decks (nodes stay on the ground); NPC pedestrians on decks;
leaving a deck other than at its ends; teleporting onto a deck (you land
underneath); no tyre marks on decks or ramps (marks lie on the ground);
the shadow isn't broken by the columns; the City has no decks.

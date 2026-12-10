# The City's police station and hospital

Since 0.49.0 the City's police station and hospital are buildings of their
own, as on Low Key, rather than a door on the pavement with the cruisers at
the kerb and a red cross painted by the hospital's. The fire station (a
firehouse on an open block, `placeFireStation`) was already one.

## Placement (the map file)

The City's station and hospital are civic lots in its map file (kinds
`police` and `hospital`, written from the grid generator's carving: the
biggest building fronting the door's pavement, its front set back 8 m for
a forecourt), with the doors and bays as places; `buildIslandWorld` puts
them in `city.station` and `city.hospital` (`Building.civic`,
`Building.front`), which `placeStation` and `placeHospital` return, and
`stationBays` / `CityLife.maintainBays` fill the bays (four cruisers, two
ambulances, nose-in either side of a walkway). Low Key's are its own
(`world/lowKey.ts` `takeStations`).

## Look (`world/cityMesh.ts`, `world/buildingPlans.ts`)

No new draw calls: the building's instance carries it.

- `aInfo.z` (shopSides) gains `civic code << 4 | front << 6` (police 1,
  hospital 2). Walls `#e8e8e3`, drawn with the residential style (no
  curtain glass). `wallSurface` adds a band at 3.1–3.6 m (blue or red) and,
  on the front, glass double doors lit at night. `roofSurface` adds the
  hospital's red cross or the station's blue roof band.
- `planBuilding`: civic buildings get no shopfronts, roof neon, pool or
  roof kit; the hospital a membrane roof and no roof props (the cross shows).
- A canopy over the doors lettered POLICE or HOSPITAL (`SHOP_WORDS`, the
  awning-sign glow `SHOP_SIGN + word + 1`), and painted bay lines.
- `landmarkProps`: the police sign goes on the set-back front.

## Ambulances out of the hospital (`scenes/medics.ts`, both maps)

The ambulance's `ServiceSpec` has `depot: life.hospitalDoor` and
`depotRange` 260 m: a call that close to the hospital gets one pulling out
of its doors (`CityLife.spawnCarAt`, like the fire trucks); further, one in
traffic within 140 m or one off-screen as before. With the patient on
board it drives back (`ServiceRun.goHome`, lights on), pulls up and, out of
sight, goes in; far off and unseen it's handed back to traffic.
`hospitalDoor(h)` (`world/streetSpots.ts`) faces from the doors to the kerb
bay, since `Hospital.heading` is the kerb's in the City and the door's on
Low Key.

Tests: `tests/civic.test.ts`.

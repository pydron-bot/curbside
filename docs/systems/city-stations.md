# The City's police station and hospital

Since 0.49.0 the City's police station and hospital are buildings of their
own, as on Low Key, rather than a door on the pavement with the cruisers at
the kerb and a red cross painted by the hospital's. The fire station (a
firehouse on an open block, `placeFireStation`) was already one.

## Placement (`world/civic.ts`)

`buildCity(seed, edits)` is `generateCity` then `carveCivic`; main.ts, the
map editor's preview and the live rebuild (`game/liveMap.ts`) use it. Tests
and anything that only reads the grid may still call `generateCity`.

- `placeStation` and `placeHospital` pick the doors as before (map edits
  move them). `carve` takes the biggest building fronting that door's
  pavement (front 0.3–5 m behind the door, its middle within 18 m along,
  front ≥ 9 m, depth ≥ 16 m), sets its front back by `CIVIC_RECESS` (8 m)
  for a forecourt, drops a `roofBox` that no longer fits, and marks it
  (`Building.civic`: `'police' | 'hospital'`, `Building.front`: the side
  index, 0 −z, 1 +x, 2 +z, 3 −x).
- The door moves to the middle of that front, on the pavement. Bays go
  nose-in across the forecourt either side of a 2.4 m walkway at a 3.2 m
  pitch: four cruisers, two ambulances. `city.station` and `city.hospital`
  carry the door and bays; `placeStation` and `placeHospital` return those
  from then on, and `stationBays` / `CityLife.maintainBays` fill them like
  Low Key's.
- No building fits (a heavily edited map): the door and the kerb bays stay
  as before. Low Key (no blocks) places its own (`world/lowKey.ts`
  `takeStations`); `carveCivic` leaves it alone.
- Pure and deterministic, no draws from the seed's streams: everything else
  generates as before. The buildings changing changes the City roster's
  signature (`game/citizens.ts`), so City memory resets once on 0.49.0.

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

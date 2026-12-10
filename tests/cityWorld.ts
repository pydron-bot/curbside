/**
 * The City as the game plays it, for tests: built from its map file on the
 * map engine with the graph hooks installed (drivers' lanes and lights,
 * routing, roadblocks, sidewalks, pigeons, kerbs, scenes), as main.ts does
 * at boot. Memoised per test file.
 */
import { useGraphWorld } from '../src/game/graphWorldHooks';
import type { City } from '../src/world/city';
import type { GraphSignals } from '../src/world/graphSignals';
import { buildIslandWorld, type IslandWorld } from '../src/world/islandWorld';
import { cityMap } from '../src/world/shippedMaps';

let world: IslandWorld | null = null;
let lights: GraphSignals | null = null;

/** The City's world, its hooks installed. */
export function cityWorld(): IslandWorld {
  if (!world) {
    world = buildIslandWorld(cityMap());
    lights = useGraphWorld(world);
    // Drivers pulling over for a siren stay in lane past road works at the kerb (main.ts).
    lights.setRoadworks(world.dressing.street.roadworks);
  }
  return world;
}

/** The City (its buildings, obstacles, stations). */
export const theCity = (): City => cityWorld().city;

/** The City's traffic lights (the drivers and walkers read them). */
export function citySignals(): GraphSignals {
  cityWorld();
  return lights!;
}

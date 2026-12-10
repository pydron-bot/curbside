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
import { useWalks } from '../src/systems/crowd';
import { buildWalks, linkCorners, type Walks } from '../src/systems/sidewalks';
import { buildCrosswalks } from '../src/world/crosswalks';
import { SIDEWALK_W } from '../src/world/lowKey';
import type { RoadGraph } from '../src/world/roadGraph';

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

/** Walk `g`'s sidewalks (its crossings, `signals` for its lights), as useGraphWorld installs a map's; returns them. */
export function useGraphWalks(g: RoadGraph, signals: GraphSignals | null = null): Walks {
  const walks = buildWalks(g, SIDEWALK_W / 2);
  const crosswalks = buildCrosswalks(g);
  useWalks(walks, { crosswalks, links: linkCorners(walks, g, crosswalks), signals });
  return walks;
}

/** After a test installed another map's hooks: the City's back, if this file built it. */
export function restoreCity(): void {
  if (world) lights = useGraphWorld(world);
}

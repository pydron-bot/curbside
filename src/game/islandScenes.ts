/**
 * Low Key's places handed to the city's pavement scenes at boot (main.ts):
 * shop doors (world/shopSpots.ts useShopSpots), kerbs on the road graph
 * (systems/incidents.ts useKerbs), jaywalks over the streets
 * (systems/passersBy.ts useCrossings) and buskers' pitches
 * (scenes/buskers.ts useBuskSpots). The rest find the sidewalks themselves
 * (systems/crowd.ts activeWalks). Built by world/islandSpots.ts.
 */
import { useKerbs } from '../systems/incidents';
import { useCrossings } from '../systems/passersBy';
import { walkSpot, type Walks } from '../systems/sidewalks';
import { districtAt } from '../world/districts';
import { inRect } from '../world/islandExtras';
import { graphCrossing, graphKerb, islandShopSpots, islandVerges } from '../world/islandSpots';
import type { IslandWorld } from '../world/islandWorld';
import { SIDEWALK_W } from '../world/lowKey';
import { useShopSpots } from '../world/shopSpots';
import { JAYWALK_CORNER } from '../systems/passersBy';
import { useBuskSpots } from './scenes/buskers';
import { len2 } from '../core/len';

/** Buskers stand this far behind the sidewalk (their watchers on it), m, a pitch every this far along. */
const BUSK_BACK = 2.2;
const BUSK_STEP = 15;

export function useIslandScenes(world: IslandWorld, walks: Walks): void {
  const { island, water } = world;
  const g = island.graph;
  useShopSpots(islandShopSpots(island, districtAt));
  useKerbs({
    out: (x, z, outX, outZ, out) => graphKerb(g, x, z, outX, outZ, out),
  });
  const solids = world.dressing.solids;
  // Over to a sidewalk that's there (not the sea, not a building); a median's stop clear of its palms and lamps.
  const onMedian = (x: number, z: number) => !solids.some((o) => inRect(o, x, z, 0.8)) && !island.props.some((p) => len2(p.x - x, p.z - z) < 1.2);
  useCrossings(
    (x, z, out) =>
      graphCrossing(g, x, z, SIDEWALK_W / 2, JAYWALK_CORNER, out) && walkSpot(walks, out.x, out.z, 4.5) !== null && (!out.refuge || onMedian(out.mx!, out.mz!)),
  );
  const clear = (x: number, z: number) => !water.wet(x, z) && !island.obstacles.some((o) => inRect(o, x, z, 1.5)) && !solids.some((o) => inRect(o, x, z, 1.5));
  useBuskSpots(islandVerges(island, BUSK_BACK, BUSK_STEP, clear));
}

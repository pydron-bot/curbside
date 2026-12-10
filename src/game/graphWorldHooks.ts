/**
 * Hand a road-graph world (a map file: Low Key or another) to the systems
 * that otherwise run on the grid: the radar's painter and router, the
 * drivers' lanes and lights, roadblocks, the sidewalks, pigeons, the
 * scenes' doors and kerbs. Called once at boot, before those systems run
 * (each keeps the grid's behaviour until its hook is installed).
 */
import { useMapPainter } from '../ui/cityMap';
import { islandMapPainter } from '../ui/islandMap';
import { useRouter } from '../ui/radarRoute';
import { graphRoute } from '../ui/graphRoute';
import { GraphSignals } from '../world/graphSignals';
import { useWorldBounds, worldHalfSide } from '../world/worldBounds';
import { useLanes } from '../systems/traffic';
import { laneHooks } from '../systems/laneDriver';
import { useRoadblocks } from '../systems/police';
import { graphRoadblockSpot } from '../systems/graphRoadblock';
import { buildWalks, linkCorners, walkSpot } from '../systems/sidewalks';
import { useWalks } from '../systems/crowd';
import { usePigeonSpots } from '../systems/pigeons';
import { buildCrosswalks } from '../world/crosswalks';
import { perchNear } from '../world/islandSpots';
import { inRect } from '../world/islandExtras';
import { SIDEWALK_W } from '../world/lowKey';
import { lotDoors, useKerbs } from '../world/kerbside';
import type { IslandWorld } from '../world/islandWorld';
import { useIslandScenes } from './islandScenes';
import { useParkNear } from './scenes/dogWalkers';
import { useNiceStops } from './scenes/iceCream';
import { useLawns } from '../render/fxDriving';
import { groundBoxes, groundKindAt, nearGround } from '../world/cityLots';

/** Beside a park: within about the grid's half a road and sidewalk of one, m. */
const PARK_NEAR = 12;

/** Install the world's hooks; returns its traffic lights (the glows and the walkers' crossings read them). */
export function useGraphWorld(world: IslandWorld): GraphSignals {
  const g = world.island.graph;
  useWorldBounds(world.island.bounds);
  useMapPainter(islandMapPainter(world.island, world.city.buildings), worldHalfSide());
  const signals = new GraphSignals(g);
  useLanes(laneHooks(g, signals));
  useRouter((px, pz, tx, tz, out) => graphRoute(g, px, pz, tx, tz, out));
  useRoadblocks((px, pz, vx, vz, view) => graphRoadblockSpot(g, px, pz, vx, vz, view));
  // People walk the sidewalks (systems/sidewalks.ts), not round blocks.
  const obstacles = world.island.obstacles;
  const walks = buildWalks(g, SIDEWALK_W / 2, (x, z) => world.water.wet(x, z) || obstacles.some((o) => inRect(o, x, z, 0.4)));
  const crosswalks = buildCrosswalks(g);
  useWalks(walks, { crosswalks, links: linkCorners(walks, g, crosswalks), signals });
  // Pigeons land on the sidewalks, the car parks and the wide piers (the grid city's blocks would put them anywhere, the sea included).
  usePigeonSpots((x, z) => {
    const walk = walkSpot(walks, x, z, 40);
    const perch = perchNear(world.island, x, z, 40);
    return perch && (!walk || perch.d < Math.hypot(walk.x - x, walk.z - z)) ? perch : walk;
  });
  // Shop doors, jaywalks and buskers' pitches for the city's scenes (game/islandScenes.ts).
  useIslandScenes(world, walks);
  // The scenes' kerbs and doors (world/kerbside.ts): where vans pull in, sets go up, couriers knock, kebab taxis wait.
  useKerbs({ graph: g, doors: lotDoors(world.island.lots) });
  // The city's parks: dust off their lawns under the wheels, dog walkers out by them, ice cream vans by them and the plazas (the grid's blocks did these).
  const { field, island } = world;
  useLawns((x, z) => groundKindAt(field, island.shapes, x, z) === 'park');
  const parks = groundBoxes(island.shapes, 'park');
  const nice = [...parks, ...groundBoxes(island.shapes, 'plaza')];
  useParkNear((x, z) => nearGround(parks, x, z, PARK_NEAR));
  useNiceStops((x, z) => nearGround(nice, x, z, PARK_NEAR));
  return signals;
}

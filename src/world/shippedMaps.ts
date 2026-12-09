/**
 * The maps that ship with the game, as map files (world/mapFile.ts). Read
 * once at load; the tests fail on any problem in a committed file.
 * Bundled like `maps/city.json` (shippedMap.ts): the boot is synchronous.
 */
import lowKeyRaw from './maps/lowkey.json';
import testLakeRaw from './maps/testlake.json';
import cityRaw from './maps/city-graph.json';
import type { LowKeyIsland } from './lowKey';
import { parseMapFile, type MapFile } from './mapFile';
import { islandFromMap } from './mapIsland';

function shipped(raw: unknown): MapFile {
  const { map, problems } = parseMapFile(raw);
  if (!map) throw new Error(`a shipped map doesn't read: ${problems.join('; ')}`);
  return map;
}

/** Low Key, the island. */
export const LOW_KEY_MAP: MapFile = shipped(lowKeyRaw);
/** A small hand-laid town for testing the map engine (`?world=testlake`; tools/maps/testlake.py writes it). */
export const TEST_LAKE_MAP: MapFile = shipped(testLakeRaw);

/** The City as a map file (tools/maps/cityExport.mjs wrote it from the grid generator). */
export const CITY_MAP: MapFile = shipped(cityRaw);

const SHIPPED: readonly MapFile[] = [LOW_KEY_MAP, TEST_LAKE_MAP, CITY_MAP];

/** A shipped map file by id (a graph world's id, world/mapChoice.ts), or null. */
export function shippedMap(id: string): MapFile | null {
  return SHIPPED.find((m) => m.id === id) ?? null;
}

/** Low Key's island as the game plays it (tests use this rather than the generator). */
export const lowKeyIsland = (): LowKeyIsland => islandFromMap(LOW_KEY_MAP);

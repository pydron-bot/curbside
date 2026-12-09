/**
 * The maps that ship with the game, as map files (world/mapFile.ts). Read
 * once at load; the tests fail on any problem in a committed file.
 * Bundled like `maps/city.json` (shippedMap.ts): the boot is synchronous.
 */
import lowKeyRaw from './maps/lowkey.json';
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

/** Low Key's island as the game plays it (tests use this rather than the generator). */
export const lowKeyIsland = (): LowKeyIsland => islandFromMap(LOW_KEY_MAP);

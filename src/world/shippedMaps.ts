/**
 * The maps that ship with the game, as map files (world/mapFile.ts). Kept as
 * their text and read the first time each is asked for (most pages play one
 * map and never open another); the tests fail on any problem in a committed
 * file. Bundled, so the boot is synchronous.
 */
import lowKeyText from './maps/lowkey.json?raw';
import testLakeText from './maps/testlake.json?raw';
import cityText from './maps/city.json?raw';
import northridgeText from './maps/northridge.json?raw';
import type { LowKeyIsland } from './lowKey';
import { parseMapFile, type MapFile } from './mapFile';
import { islandFromMap } from './mapIsland';

/** Each shipped map's text by its id (the id in the file: the tests check they agree). */
const TEXTS: Readonly<Record<string, string>> = { lowkey: lowKeyText, testlake: testLakeText, city: cityText, northridge: northridgeText };
/** The shipped maps' ids, in the editor's order: Low Key, the test lake, The City, Northridge. */
export const SHIPPED_IDS: readonly string[] = Object.keys(TEXTS);
const read = new Map<string, MapFile>();

/** A shipped map file by id (a graph world's id, world/mapChoice.ts), or null. */
export function shippedMap(id: string): MapFile | null {
  const text = TEXTS[id];
  if (text === undefined) return null;
  let map = read.get(id);
  if (!map) {
    const r = parseMapFile(JSON.parse(text));
    if (!r.map) throw new Error(`a shipped map doesn't read: ${r.problems.join('; ')}`);
    map = r.map;
    read.set(id, map);
  }
  return map;
}

/** Low Key, the island. */
export const lowKeyMap = (): MapFile => shippedMap('lowkey')!;
/** A small hand-laid town for testing the map engine (`?world=testlake`; tools/maps/testlake.py writes it). */
export const testLakeMap = (): MapFile => shippedMap('testlake')!;
/** The City (written once from the old grid generator; edited in the map editor since). */
export const cityMap = (): MapFile => shippedMap('city')!;

/** Low Key's island as the game plays it (tests use this rather than the generator). */
export const lowKeyIsland = (): LowKeyIsland => islandFromMap(lowKeyMap());

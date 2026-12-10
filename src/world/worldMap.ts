/**
 * The map file this page plays (world/mapChoice.ts): a shipped map (world/shippedMaps.ts) or a player's
 * map kept on this device (world/customMaps.ts). Read once. A kept map that
 * no longer reads (storage edited by hand) plays Low Key rather than not
 * starting.
 */
import { customMapId, readCustomMapText } from './customMaps';
import { WORLD } from './mapChoice';
import { parseMapFile, type MapFile } from './mapFile';
import { lowKeyMap, shippedMap } from './shippedMaps';

let read: MapFile | undefined;

/** A world's map file: shipped, or kept here (null for one that isn't there). */
export function mapForWorld(world: string): MapFile | null {
  const mapId = customMapId(world);
  if (!mapId) return shippedMap(world);
  const text = readCustomMapText(mapId);
  const r = text === null ? null : parseMapFile(text);
  if (r?.problems.length) console.warn(`map ${mapId}: ${r.problems.join('; ')}`);
  return r?.map ?? null;
}

/** The map file this page plays. */
export function worldMap(): MapFile {
  read ??= mapForWorld(WORLD) ?? lowKeyMap();
  return read;
}

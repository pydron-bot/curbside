/**
 * The map file this page plays, when it plays one (a graph world,
 * world/mapChoice.ts): a shipped map (world/shippedMaps.ts) or a player's
 * map kept on this device (world/customMaps.ts). Read once. A kept map that
 * no longer reads (storage edited by hand) plays Low Key rather than not
 * starting.
 */
import { customMapId, readCustomMapText } from './customMaps';
import { WORLD, WORLD_ENTRY, worldEntry } from './mapChoice';
import { parseMapFile, type MapFile } from './mapFile';
import { LOW_KEY_MAP, shippedMap } from './shippedMaps';

let read: MapFile | null | undefined;

/** A world's map file: shipped, or kept here (null for the grid city, or one that isn't there). */
export function mapForWorld(world: string): MapFile | null {
  const mapId = customMapId(world);
  if (!mapId) {
    const entry = worldEntry(world);
    return entry?.kind === 'graph' ? shippedMap(entry.map ?? world) : null;
  }
  const text = readCustomMapText(mapId);
  const r = text === null ? null : parseMapFile(text);
  if (r?.problems.length) console.warn(`map ${mapId}: ${r.problems.join('; ')}`);
  return r?.map ?? null;
}

/** The map file this page plays (null on the grid city). */
export function worldMap(): MapFile | null {
  if (read === undefined) {
    read = WORLD_ENTRY.kind === 'graph' ? (mapForWorld(WORLD) ?? LOW_KEY_MAP) : null;
  }
  return read;
}

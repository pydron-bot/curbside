/**
 * The map file this page plays (world/mapChoice.ts): a shipped map (world/shippedMaps.ts) or a player's
 * map kept on this device (world/customMaps.ts). Read once. A kept map that
 * no longer reads (storage edited by hand) plays Low Key rather than not
 * starting.
 */
import { customMapId, readCustomMapText } from './customMaps';
import { WORLD } from './mapChoice';
import { readShippedSync } from './mapCache';
import { parseMapFile, type MapFile } from './mapFile';
import { loadShippedMap } from './mapLoader';

let read: MapFile | undefined;

/** A world's map file: shipped (if already loaded or sync-registered), or kept here (null for one that isn't there). */
export function mapForWorld(world: string): MapFile | null {
  const mapId = customMapId(world);
  if (!mapId) return readShippedSync(world);
  const text = readCustomMapText(mapId);
  const r = text === null ? null : parseMapFile(text);
  if (r?.problems.length) console.warn(`map ${mapId}: ${r.problems.join('; ')}`);
  return r?.map ?? null;
}

/** Load only the active world's map chunk before boot (main.ts awaits this once). */
export async function loadWorldMap(world: string = WORLD): Promise<MapFile> {
  if (world === WORLD && read) return read;
  const mapId = customMapId(world);
  const map = mapId ? mapForWorld(world) : await loadShippedMap(world);
  const resolved = map ?? (await loadShippedMap('lowkey'))!;
  if (world === WORLD) read = resolved;
  return resolved;
}

/** The map file this page plays (preloaded via top-level await below). */
export function worldMap(): MapFile {
  read ??= mapForWorld(WORLD) ?? readShippedSync('lowkey') ?? undefined;
  if (!read) throw new Error(`worldMap() called before loadWorldMap() for ${WORLD}`);
  return read;
}

// Fetch only this page's active map chunk before any dependent module (gangs, content, main) runs.
await loadWorldMap();

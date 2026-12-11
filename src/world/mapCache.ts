/**
 * Shared cache of parsed shipped map files (world/mapFile.ts). Separated from
 * shippedMaps.ts so the browser bundle can lazy-load only the active map
 * (world/mapLoader.ts) without pulling all four map JSONs into app.js, while
 * tests and the lazy map editor still access shippedMaps.ts synchronously.
 */
import type { MapFile } from './mapFile';

/** The shipped maps' ids, in the editor's order: Low Key, the test lake, The City, Northridge. */
export const SHIPPED_IDS: readonly string[] = ['lowkey', 'testlake', 'city', 'northridge'];

const cache = new Map<string, MapFile>();
let syncReader: ((id: string) => MapFile | null) | null = null;

export function getCachedMap(id: string): MapFile | null {
  return cache.get(id) ?? null;
}

export function setCachedMap(id: string, map: MapFile): void {
  cache.set(id, map);
}

/** Called by shippedMaps.ts when imported (tests, lazy editor) so sync lookups work without async preload. */
export function registerSyncMapReader(reader: (id: string) => MapFile | null): void {
  syncReader = reader;
}

/** Read a shipped map synchronously if already loaded or if the sync bundle (shippedMaps.ts) is present. */
export function readShippedSync(id: string): MapFile | null {
  return cache.get(id) ?? syncReader?.(id) ?? null;
}

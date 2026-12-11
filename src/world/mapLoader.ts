/**
 * Async per-map loader for shipped map files. Each map JSON splits into its
 * own Vite chunk (vite.config.ts LAZY_SRC), so a tab only downloads, parses
 * and retains the single map it plays (switching maps reloads the page).
 * Workbox still precaches every chunk for offline PWA play and bridge crossings.
 */
import { getCachedMap, setCachedMap } from './mapCache';
import { parseMapFile, type MapFile } from './mapFile';

const LOADERS: Readonly<Record<string, () => Promise<{ default: string }>>> = {
  lowkey: () => import('./maps/lowkey.json?raw'),
  testlake: () => import('./maps/testlake.json?raw'),
  city: () => import('./maps/city.json?raw'),
  northridge: () => import('./maps/northridge.json?raw'),
};

/** Fetch (once), parse and cache a shipped map by id, or null for an unknown id. */
export async function loadShippedMap(id: string): Promise<MapFile | null> {
  const hit = getCachedMap(id);
  if (hit) return hit;
  const load = LOADERS[id];
  if (!load) return null;
  const mod = await load();
  const r = parseMapFile(JSON.parse(mod.default));
  if (!r.map) throw new Error(`a shipped map doesn't read: ${r.problems.join('; ')}`);
  setCachedMap(id, r.map);
  return r.map;
}

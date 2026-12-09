/**
 * Which map this page plays: the grid city, or a road-graph map read from a
 * map file (Low Key, the island, is one: docs/systems/map-files.md). Fixed
 * at boot, like the city size: shaders, the save key and the whole world
 * are built from it, so the title screen's choice stores it and reloads
 * the page.
 *
 * `?world=<id>` in the URL wins (then is remembered); otherwise the stored
 * choice; CURBSIDE_WORLD under Node (tests, tools). A player's map kept on
 * this device (world/customMaps.ts, the graph editor's PLAY ON) is the world
 * `custom:<map id>`.
 */
import { customMapId, customMapName, readCustomMapText } from './customMaps';

export type WorldId = string;

export interface WorldEntry {
  id: WorldId;
  name: string;
  /** The grid city or a map file on the road graph. */
  kind: 'grid' | 'graph';
  /** Reachable by `?world=` only, not offered on the title screen (test maps). */
  hidden?: boolean;
  /** A player's map kept on this device (world/customMaps.ts). */
  custom?: true;
  /** The map file it plays, when not the one with its id (world/shippedMaps.ts). */
  map?: string;
}

/** The shipped worlds; a graph world's id is its map file's id (world/shippedMaps.ts). */
export const WORLDS: readonly WorldEntry[] = [
  { id: 'city', name: 'THE CITY', kind: 'grid' },
  { id: 'lowkey', name: 'LOW KEY', kind: 'graph' },
  { id: 'testlake', name: 'TEST LAKE', kind: 'graph', hidden: true },
  // The City on the road graph (stage 5 of docs/MAP_FORMAT.md), its own save while it's tried out.
  { id: 'citygraph', name: 'THE CITY', kind: 'graph', hidden: true, map: 'city' },
];

/** Where the title screen's choice is kept. */
export const WORLD_KEY = 'curbside.world';

export const WORLD: WorldId = chosenWorld();
export const WORLD_ENTRY: WorldEntry = worldEntry(WORLD)!;
/** Playing a map file on the road graph (Low Key or another) rather than the grid city. */
export const GRAPH_WORLD = WORLD_ENTRY.kind === 'graph';

/** A shipped world, or a player's map that's kept here; null if neither. */
export function worldEntry(id: WorldId): WorldEntry | null {
  const shipped = WORLDS.find((w) => w.id === id);
  if (shipped) return shipped;
  const mapId = customMapId(id);
  if (!mapId || readCustomMapText(mapId) === null) return null;
  return { id, name: (customMapName(mapId) ?? mapId).toUpperCase(), kind: 'graph', hidden: true, custom: true };
}

function valid(v: unknown): v is WorldId {
  return typeof v === 'string' && worldEntry(v) !== null;
}

function chosenWorld(): WorldId {
  let asked: string | null | undefined;
  try {
    asked = new URLSearchParams(globalThis.location?.search ?? '').get('world');
  } catch {
    asked = null;
  }
  if (valid(asked)) {
    storeWorld(asked);
    return asked;
  }
  try {
    const stored = globalThis.localStorage?.getItem(WORLD_KEY);
    if (valid(stored)) return stored;
  } catch {
    // Storage blocked: the city.
  }
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.CURBSIDE_WORLD;
  return valid(env) ? env : 'city';
}

function storeWorld(w: WorldId): void {
  try {
    globalThis.localStorage?.setItem(WORLD_KEY, w);
  } catch {
    // Not remembered; the URL still works.
  }
}

/** Switch worlds: remember the choice and reload into it (dropping any `?world=` that would override it). */
export function switchWorld(w: WorldId): void {
  storeWorld(w);
  const url = new URL(location.href);
  url.searchParams.delete('world');
  location.replace(url.toString());
}

/** The save key for a world: the city's is the original, each map file's its own. */
export function worldSaveKey(w: WorldId): string {
  return w === 'city' ? 'curbside.save' : `curbside.save.${w}`;
}

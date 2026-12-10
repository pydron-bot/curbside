/**
 * Which map this page plays: a map file on the road graph (The City, Low
 * Key: docs/systems/map-files.md). Fixed at boot: shaders, the save key and the whole world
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
  /** Reachable by `?world=` only, not offered on the title screen (test maps). */
  hidden?: boolean;
  /** A player's map kept on this device (world/customMaps.ts). */
  custom?: true;
  /** What OBSERVE watches there ("Watch the island"; lower case, with its article). */
  place: string;
}

/** The shipped worlds; a world's id is its map file's id (world/shippedMaps.ts). */
export const WORLDS: readonly WorldEntry[] = [
  { id: 'city', name: 'THE CITY', place: 'the city' },
  { id: 'lowkey', name: 'LOW KEY', place: 'the island' },
  { id: 'testlake', name: 'TEST LAKE', hidden: true, place: 'the lake' },
  // The forest valley (docs/NORTHRIDGE.md).
  { id: 'northridge', name: 'NORTHRIDGE', place: 'the valley' },
];

/** A player's own map's place; their copy of a shipped map keeps that map's. */
const CUSTOM_PLACE = 'your map';

/** How the title screen offers the other shipped maps from `here`: each one's line under its name and its icon. */
export function titleWorlds(here: WorldId): Array<{ id: WorldId; name: string; sub: string; icon: 'sun' | 'peak' | 'map' }> {
  const SUB: Record<string, string> = { city: here === 'lowkey' ? 'To the mainland' : 'Back to the city', lowkey: 'To the island', northridge: 'To the mountains' };
  const ICON: Record<string, 'sun' | 'peak' | 'map'> = { city: 'map', lowkey: 'sun', northridge: 'peak' };
  return WORLDS.filter((w) => !w.hidden && w.id !== here).map((w) => ({ id: w.id, name: w.name, sub: SUB[w.id] ?? 'Another map', icon: ICON[w.id] ?? 'map' }));
}

/** Where the title screen's choice is kept. */
export const WORLD_KEY = 'curbside.world';

export const WORLD: WorldId = chosenWorld();
export const WORLD_ENTRY: WorldEntry = worldEntry(WORLD)!;

/** A shipped world, or a player's map that's kept here; null if neither. */
export function worldEntry(id: WorldId): WorldEntry | null {
  const shipped = WORLDS.find((w) => w.id === id);
  if (shipped) return shipped;
  const mapId = customMapId(id);
  if (!mapId || readCustomMapText(mapId) === null) return null;
  const place = WORLDS.find((w) => w.id === mapId)?.place ?? CUSTOM_PLACE;
  return { id, name: (customMapName(mapId) ?? mapId).toUpperCase(), hidden: true, custom: true, place };
}

/** OBSERVE's line under its name on the title: "Watch the city", "Watch the island". */
export function watchLine(w: Pick<WorldEntry, 'place'>): string {
  return `Watch ${w.place}`;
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

/**
 * Switch worlds: remember the choice and reload into it (dropping any
 * `?world=` that would override it). `play`: that page goes straight into a
 * run instead of its title (a map picked on the title or in MY MAPS).
 */
export function switchWorld(w: WorldId, opts: { play?: boolean } = {}): void {
  storeWorld(w);
  if (opts.play) markPlayOnLoad(w);
  const url = new URL(location.href);
  url.searchParams.delete('world');
  location.replace(url.toString());
}

/** The save key for a world: the city's is the original, each map file's its own. */
export function worldSaveKey(w: WorldId): string {
  return w === 'city' ? 'curbside.save' : `curbside.save.${w}`;
}

/** A map picked to play waits here over the reload (this tab only): that page starts a run, no title. */
export const PLAY_ON_LOAD_KEY = 'curbside.playOnLoad';
/** Older than this the pick is stale (the reload never came), ms. */
const PLAY_ON_LOAD_FOR = 60_000;

type FlagStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function sessionStore(): FlagStore | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

/** Mark the next load of `w` to go straight into a run. Blocked storage: it lands on the title. */
export function markPlayOnLoad(w: WorldId, s: FlagStore | null = sessionStore(), now = Date.now()): void {
  try {
    s?.setItem(PLAY_ON_LOAD_KEY, JSON.stringify({ world: w, at: now }));
  } catch {
    // The title, as before.
  }
}

/** Was this load of `w` picked to play (read once and cleared)? Another world's or a stale mark: no. */
export function takePlayOnLoad(w: WorldId, s: FlagStore | null = sessionStore(), now = Date.now()): boolean {
  let text: string | null = null;
  try {
    text = s?.getItem(PLAY_ON_LOAD_KEY) ?? null;
    s?.removeItem(PLAY_ON_LOAD_KEY);
  } catch {
    return false;
  }
  if (!text) return false;
  try {
    const v = JSON.parse(text) as { world?: unknown; at?: unknown } | null;
    return v?.world === w && typeof v.at === 'number' && Math.abs(now - v.at) <= PLAY_ON_LOAD_FOR;
  } catch {
    return false;
  }
}

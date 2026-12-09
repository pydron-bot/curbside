/**
 * Player maps kept on this device (docs/systems/map-editor.md): map files
 * the graph editor saves, one storage entry each, played as the world
 * `custom:<map id>` (world/mapChoice.ts; its save under worldSaveKey).
 * A leaf: text in and out, no parsing (world/worldMap.ts reads them), so
 * mapChoice can ask what's there at boot.
 */

/** A player map's world id is this and its map id. */
export const CUSTOM_PREFIX = 'custom:';
/** Each map's text is kept under this and its id. */
export const CUSTOM_MAP_KEY = 'curbside.mapfile.';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

function store(s?: Store | null): Store | null {
  if (s !== undefined) return s;
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export const customWorldId = (mapId: string): string => `${CUSTOM_PREFIX}${mapId}`;
/** The map id a world id plays, if it's a player map's. */
export const customMapId = (world: string): string | null => (world.startsWith(CUSTOM_PREFIX) ? world.slice(CUSTOM_PREFIX.length) : null);

/** A kept map's text, or null. */
export function readCustomMapText(mapId: string, s?: Store | null): string | null {
  try {
    return store(s)?.getItem(CUSTOM_MAP_KEY + mapId) ?? null;
  } catch {
    return null;
  }
}

/** Keep a map's text; false if storage refused it (private mode, full). */
export function writeCustomMapText(mapId: string, text: string, s?: Store | null): boolean {
  try {
    const st = store(s);
    if (!st) return false;
    st.setItem(CUSTOM_MAP_KEY + mapId, text);
    return true;
  } catch {
    return false;
  }
}

export function removeCustomMap(mapId: string, s?: Store | null): void {
  try {
    store(s)?.removeItem(CUSTOM_MAP_KEY + mapId);
  } catch {
    // Nothing kept.
  }
}

/** The ids of the maps kept here, sorted. */
export function listCustomMaps(s?: Store | null): string[] {
  const out: string[] = [];
  try {
    const st = store(s);
    if (!st) return out;
    for (let i = 0; i < st.length; i++) {
      const k = st.key(i);
      if (k?.startsWith(CUSTOM_MAP_KEY)) out.push(k.slice(CUSTOM_MAP_KEY.length));
    }
  } catch {
    // Storage blocked: none.
  }
  return out.sort();
}

/** A kept map's name without parsing the whole of it (the title and the welcome sign), or null. */
export function customMapName(mapId: string, s?: Store | null): string | null {
  const text = readCustomMapText(mapId, s);
  if (!text) return null;
  const m = /"name"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(text.slice(0, 2000));
  try {
    return m ? String(JSON.parse(m[1])) : mapId;
  } catch {
    return mapId;
  }
}

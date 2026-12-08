/**
 * Which world this page plays: the grid city or Low Key, the island
 * (docs/LOW_KEY.md). Fixed at boot, like the city size: shaders, the save
 * key and the whole world are built from it, so the title screen's MAP
 * choice stores it and reloads the page.
 *
 * `?world=lowkey` / `?world=city` in the URL wins (then is remembered);
 * otherwise the stored choice; CURBSIDE_WORLD under Node (tests, tools).
 */
export type WorldId = 'city' | 'lowkey';
export const WORLDS: readonly WorldId[] = ['city', 'lowkey'];
export const WORLD_NAMES: Record<WorldId, string> = { city: 'THE CITY', lowkey: 'LOW KEY' };

/** Where the title screen's choice is kept. */
export const WORLD_KEY = 'curbside.world';

export const WORLD: WorldId = chosenWorld();
/** Playing Low Key: the island's roads, scenery and lamps instead of the grid city's. */
export const ISLAND = WORLD === 'lowkey';

function valid(v: unknown): v is WorldId {
  return typeof v === 'string' && (WORLDS as readonly string[]).includes(v);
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

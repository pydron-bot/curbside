/**
 * The persistent save: cash, lifetime stats, best scores per mode, medals,
 * collectibles found, activities completed and purchases. One versioned JSON
 * record in localStorage (`curbside.save`). Loading never throws: missing,
 * blocked or corrupt storage gives a fresh save (a corrupt record is kept
 * aside as `curbside.save.corrupt` rather than silently overwritten), and
 * every field is sanitised, so a hand-edited or half-written save can't put
 * NaN cash or a string medal into the game. Pure logic (storage is passed
 * in), unit-tested.
 */

import { defaultCred, sanitiseCred, type CredSave } from './cred';
import type { TownSave } from './islanderMemory';
import { SIDE_MODES_UNLOCK } from './opening';
import { WORLD, WORLDS, worldSaveKey } from '../world/mapChoice';
import { SHARED_KEY, applyShared, migrateShared, sanitiseShared, sharedFrom, type SharedSave } from './sharedSave';

/** Each map saves apart (The City's is `curbside.save`, Low Key's `curbside.save.lowkey`): its own map, its own progress. */
export const SAVE_KEY = worldSaveKey(WORLD);
export const SAVE_VERSION = 1;
/** Where the free-roam best score lived before the save existed. */
const LEGACY_BEST_KEY = 'curbside.best';

export type Medal = 'bronze' | 'silver' | 'gold';
export const MEDALS: readonly Medal[] = ['bronze', 'silver', 'gold'];

/** Whole-career counters, shown on the PROGRESS page. */
export interface LifetimeStats {
  /** Seconds actually played (not paused, not the title). */
  playTime: number;
  /** Chaos points scored, every mode. */
  chaosPoints: number;
  cashEarned: number;
  cashSpent: number;
  /** The most cash a single chain banked. */
  bestChain: number;
  bestCombo: number;
  knockouts: number;
  carsWrecked: number;
  carjacks: number;
  wasted: number;
  busted: number;
  /** Highest wanted level reached. */
  maxStars: number;
  fares: number;
  exportsDelivered: number;
  /** Repeat jobs passed after the story (also where the replay rotation is). */
  jobsReplayed: number;
}

export interface SaveData {
  v: number;
  cash: number;
  stats: LifetimeStats;
  /** Best score per mode id ('free', 'chaosRun'). */
  best: Record<string, number>;
  /** Best medal per activity id ('chaosRun', 'race-harbour', ...). */
  medals: Record<string, Medal>;
  /** Best race times, seconds, per race id. */
  raceTimes: Record<string, number>;
  /** Indices of hidden packages found. */
  packages: number[];
  /** Frenzy ids beaten. */
  frenzies: string[];
  /** Export orders delivered from the current list, and lists finished. */
  exports: { done: string[]; lists: number };
  taxi: { bestStreak: number };
  /** Story missions passed, by id. */
  missions: string[];
  /** Purchases and perks ('scanner', 'armour', ...). */
  unlocks: string[];
  /** The old first-run pointers' step (3 = done). Unused since the cold open replaced them; kept for older builds. */
  tutorial: number;
  /** The cold open has run (game/opening.ts): PLAY starts at the spawn corner from now on. */
  opening: boolean;
  /** Each gang's respect for the player, -100..100 by gang id (game/gangs.ts); missing is 0. */
  respect: Record<string, number>;
  /** CRED earned, levels cashed in and perk ranks (game/cred.ts). */
  cred: CredSave;
  /** Low Key: what its islanders remember of the player, and who's in hospital (game/islanderMemory.ts). */
  town?: TownSave;
  /** Cash, the shop's upgrades and CRED are the shared record's (game/sharedSave.ts), copied here for older builds. */
  sharedWallet?: boolean;
}

export function defaultStats(): LifetimeStats {
  return {
    playTime: 0,
    chaosPoints: 0,
    cashEarned: 0,
    cashSpent: 0,
    bestChain: 0,
    bestCombo: 1,
    knockouts: 0,
    carsWrecked: 0,
    carjacks: 0,
    wasted: 0,
    busted: 0,
    maxStars: 0,
    fares: 0,
    exportsDelivered: 0,
    jobsReplayed: 0,
  };
}

export function defaultSave(): SaveData {
  return {
    v: SAVE_VERSION,
    cash: 0,
    stats: defaultStats(),
    best: { free: 0 },
    medals: {},
    raceTimes: {},
    packages: [],
    frenzies: [],
    exports: { done: [], lists: 0 },
    taxi: { bestStreak: 0 },
    missions: [],
    unlocks: [],
    tutorial: 0,
    opening: false,
    respect: {},
    cred: defaultCred(),
  };
}

/** The old first-run pointers' last step. */
const TUTORIAL_STEPS = 3;
/** A save from before the pointers (or the cold open) with this much play (s) is a veteran's: no need of either. */
const TUTORIAL_SKIP_PLAYED = 120;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A finite number ≥ 0 (whole if `int`), else `fallback`. */
function num(v: unknown, fallback = 0, int = true): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return fallback;
  return int ? Math.floor(v) : v;
}
const strings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((s): s is string => typeof s === 'string'))] : []);
function numberMap(v: unknown, int = true): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isObj(v)) return out;
  for (const [k, n] of Object.entries(v)) {
    const x = num(n, -1, int);
    if (x >= 0) out[k] = x;
  }
  return out;
}

/**
 * Any parsed JSON (or nothing) → a valid current-version save. Unknown or
 * broken fields fall back to their defaults one by one, so a single bad
 * value doesn't cost the whole save. A save from a newer build keeps the
 * fields this one understands, carries the ones it doesn't through untouched
 * and keeps its version, so an older build (a second tab, a PWA before its
 * update applies) can't wipe a newer one's progress on its next write.
 */
export function migrateSave(raw: unknown, legacyBest = 0): SaveData {
  const save = defaultSave();
  if (isObj(raw)) {
    const known = save as unknown as Obj;
    for (const [k, v] of Object.entries(raw)) if (!(k in known)) known[k] = v;
    save.cash = num(raw.cash);
    const stats = isObj(raw.stats) ? raw.stats : {};
    const s = save.stats as unknown as Record<string, number>;
    for (const key of Object.keys(s)) s[key] = num(stats[key], s[key], key !== 'playTime');
    save.best = numberMap(raw.best);
    if (isObj(raw.medals)) {
      for (const [k, m] of Object.entries(raw.medals)) if (MEDALS.includes(m as Medal)) save.medals[k] = m as Medal;
    }
    save.raceTimes = numberMap(raw.raceTimes, false);
    if (Array.isArray(raw.packages)) {
      save.packages = [...new Set(raw.packages.filter((i): i is number => Number.isInteger(i) && i >= 0))].sort((a, b) => a - b);
    }
    save.frenzies = strings(raw.frenzies);
    if (isObj(raw.exports)) save.exports = { done: strings(raw.exports.done), lists: num(raw.exports.lists) };
    if (isObj(raw.taxi)) save.taxi = { bestStreak: num(raw.taxi.bestStreak) };
    save.missions = strings(raw.missions);
    save.unlocks = strings(raw.unlocks);
    const veteran = save.stats.playTime >= TUTORIAL_SKIP_PLAYED;
    save.tutorial = Math.min(TUTORIAL_STEPS, num(raw.tutorial, veteran ? TUTORIAL_STEPS : 0));
    if (typeof raw.opening === 'boolean') save.opening = raw.opening;
    else if (veteran) {
      // From before the cold open: a veteran keeps PLAY as it was, and the side modes they had.
      save.opening = true;
      if (!save.unlocks.includes(SIDE_MODES_UNLOCK)) save.unlocks.push(SIDE_MODES_UNLOCK);
    }
    save.cred = sanitiseCred(raw.cred);
    if (isObj(raw.respect)) {
      save.respect = {};
      for (const [k, r] of Object.entries(raw.respect)) {
        if (typeof r === 'number' && Number.isFinite(r)) save.respect[k] = Math.max(-100, Math.min(100, Math.round(r)));
      }
    }
    const town = sanitiseTown(raw.town);
    if (town) save.town = town;
    if (raw.sharedWallet === true) save.sharedWallet = true;
    else delete save.sharedWallet;
  }
  // The free-roam best predates the save: carry it over.
  save.best.free = Math.max(save.best.free ?? 0, num(legacyBest));
  save.v = Math.max(SAVE_VERSION, isObj(raw) ? num(raw.v) : 0);
  return save;
}

/** A saved town, or undefined if it's not one: numbers checked, attitudes clamped. */
function sanitiseTown(raw: unknown): TownSave | undefined {
  if (!isObj(raw) || typeof raw.sig !== 'string' || !isObj(raw.people)) return undefined;
  const people: TownSave['people'] = {};
  for (const [k, v] of Object.entries(raw.people)) {
    if (!/^\d+$/.test(k) || !Array.isArray(v) || v.length !== 4 || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) continue;
    people[k] = [Math.max(-100, Math.min(100, v[0])), v[1] & 255, Math.max(0, v[2]), Math.max(0, v[3])];
  }
  return { sig: raw.sig, day: Math.max(0, Math.floor(num(raw.day))), people };
}

/** What this build has: its packages and the ids it knows (each optional). */
export interface KnownIds {
  /** The packages' indices on the map this page plays (a number n: 0 to n − 1). */
  packages?: number | readonly number[];
  frenzies?: readonly string[];
  missions?: readonly string[];
  /** The current export list's order ids. */
  exportOrders?: readonly string[];
}

/**
 * Drop ids this build doesn't have (a hand edit, another build's) so they
 * can't count toward completion, the export list or the package perks.
 * In place; the director calls it at boot with the game's data.
 */
export function pruneSave(save: SaveData, known: KnownIds): void {
  const pk = known.packages;
  if (pk !== undefined) save.packages = save.packages.filter((i) => (typeof pk === 'number' ? i < pk : pk.includes(i)));
  const keep = (ids: string[], of: readonly string[] | undefined) => (of ? ids.filter((id) => of.includes(id)) : ids);
  save.frenzies = keep(save.frenzies, known.frenzies);
  save.missions = keep(save.missions, known.missions);
  save.exports.done = keep(save.exports.done, known.exportOrders);
}

/** The bits of the Storage API the save needs (localStorage, or a fake in tests). */
export type SaveStorage = Pick<Storage, 'getItem' | 'setItem'>;

function storage(): SaveStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // blocked (some private modes throw on access)
  }
}

/**
 * Read the save; never throws. The legacy best is only carried over into a
 * fresh save: once a save exists it owns the bests (the score HUD still
 * writes `curbside.best`, during a Chaos Run too, so it can't be trusted).
 * The wallet, upgrades and CRED come from the shared record (made from
 * every map's save the first time: sharedSave.ts).
 */
export function loadSave(store: SaveStorage | null = storage()): SaveData {
  const save = loadMapSave(store);
  if (store) withShared(save, store);
  return save;
}

function loadMapSave(store: SaveStorage | null): SaveData {
  if (!store) return defaultSave();
  const legacy = (): number => {
    if (WORLD !== 'city') return 0; // the city's old best isn't another map's
    try {
      return Number(store.getItem(LEGACY_BEST_KEY)) || 0;
    } catch {
      return 0; // no legacy best
    }
  };
  let text: string | null = null;
  try {
    text = store.getItem(SAVE_KEY);
  } catch {
    return migrateSave(null, legacy());
  }
  if (!text) return migrateSave(null, legacy());
  try {
    return migrateSave(JSON.parse(text));
  } catch {
    // Corrupt: keep it aside for a human to look at, start fresh.
    try {
      store.setItem(`${SAVE_KEY}.corrupt`, text);
    } catch {
      // Full or blocked: nothing more to do.
    }
    return migrateSave(null, legacy());
  }
}

/** The shared record, or null if there's none (or it doesn't read). */
export function readShared(store: SaveStorage): SharedSave | null {
  try {
    const text = store.getItem(SHARED_KEY);
    return text ? sanitiseShared(JSON.parse(text)) : null;
  } catch {
    return null;
  }
}

/** Every map's save in `store`, as stored, by key (the shipped maps' keys, and every `curbside.save.*` a listing finds). */
export function mapSavesIn(store: SaveStorage): Array<{ key: string; save: unknown }> {
  const keys = new Set(WORLDS.map((w) => worldSaveKey(w.id)));
  const list = store as Partial<Pick<Storage, 'key' | 'length'>>;
  try {
    if (typeof list.length === 'number' && typeof list.key === 'function') {
      for (let i = 0; i < list.length; i++) {
        const k = list.key(i);
        if (k && (k === 'curbside.save' || k.startsWith('curbside.save.')) && !k.endsWith('.corrupt')) keys.add(k);
      }
    }
  } catch {
    // No listing: the shipped maps' keys.
  }
  const out: Array<{ key: string; save: unknown }> = [];
  for (const key of keys) {
    try {
      const text = store.getItem(key);
      if (text) out.push({ key, save: JSON.parse(text) });
    } catch {
      // Unreadable: left out.
    }
  }
  return out;
}

/**
 * The shared part into `save`: from the shared record or, the first time,
 * made from every map's save; then each of those is marked as a copy of
 * the wallet, so a lost shared record is made again without adding the
 * same cash twice.
 */
function withShared(save: SaveData, store: SaveStorage): void {
  let shared = readShared(store);
  if (!shared) {
    const saves = mapSavesIn(store);
    shared = migrateShared(saves.map((s) => s.save));
    try {
      store.setItem(SHARED_KEY, JSON.stringify(shared));
      for (const { key, save: raw } of saves) {
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw) || (raw as Record<string, unknown>).sharedWallet === true) continue;
        store.setItem(key, JSON.stringify({ ...raw, cash: shared.cash, sharedWallet: true }));
      }
    } catch {
      // Blocked or full: made again next time, from the same saves.
    }
  }
  applyShared(save, shared);
}

/** Write the save; false if storage is unavailable or full. */
export function storeSave(save: SaveData, store: SaveStorage | null = storage()): boolean {
  if (!store) return false;
  try {
    store.setItem(SAVE_KEY, JSON.stringify({ ...save, sharedWallet: true }));
    store.setItem(SHARED_KEY, JSON.stringify(sharedFrom(save, readShared(store))));
    return true;
  } catch {
    return false; // private mode / quota: progress lasts this session only
  }
}

/**
 * The player's side of the save, shared by every map: the wallet, the
 * shop's upgrades and CRED (levels and perks). Each map's own record
 * (progressSave.ts, `curbside.save` / `curbside.save.<id>`) keeps what was
 * done there: packages, jobs, frenzies, races, completion, its people's
 * memory, its stats. The crossing (game/crossing.ts) carries one player
 * between maps, so their cash and kit go with them.
 *
 * Kept in `curbside.player`. Before it existed every map had its own
 * wallet: the first load after makes it from them all (`migrateShared`):
 * their cash added up, the upgrades any of them bought, the CRED of the
 * one with the most. A map's record written since carries `sharedWallet`
 * (its cash is a copy of the shared one, for an older build), so a lost
 * shared record is rebuilt without counting the same cash twice.
 * Pure logic (storage passed in), unit-tested.
 */
import { defaultCred, sanitiseCred, type CredSave } from './cred';

export const SHARED_KEY = 'curbside.player';
export const SHARED_VERSION = 1;
/** The shop's upgrades (modes/shop.ts SHOP_ITEMS of kind 'upgrade'; a test checks): bought once, any map. */
export const SHARED_UNLOCKS: readonly string[] = ['armour', 'spraycard', 'scanner'];

export interface SharedSave {
  v: number;
  cash: number;
  unlocks: string[];
  cred: CredSave;
}

/** The fields of a map's save the shared part covers. */
export interface WalletFields {
  cash: number;
  unlocks: string[];
  cred: CredSave;
  /** Its cash is the shared wallet's (written since the wallet was shared). */
  sharedWallet?: boolean;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const cashOf = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const sharedIds = (v: unknown): string[] => (Array.isArray(v) ? SHARED_UNLOCKS.filter((id) => v.includes(id)) : []);

export function defaultShared(): SharedSave {
  return { v: SHARED_VERSION, cash: 0, unlocks: [], cred: defaultCred() };
}

/** A stored shared record, or null if it isn't one (then it's made again from the maps' saves). */
export function sanitiseShared(raw: unknown): SharedSave | null {
  if (!isObj(raw) || typeof raw.v !== 'number') return null;
  // A newer build's fields are carried through untouched, and its version kept.
  const out = { ...raw, v: Math.max(SHARED_VERSION, Math.floor(raw.v) || 0), cash: cashOf(raw.cash), unlocks: sharedIds(raw.unlocks), cred: sanitiseCred(raw.cred) };
  return out as SharedSave;
}

/**
 * The shared record made from every map's save (raw, as stored; anything
 * not an object is skipped): cash from before the wallet was shared added
 * up, plus the most any shared-wallet copy says; the upgrades any bought;
 * the CRED of the save with the most.
 */
export function migrateShared(saves: readonly unknown[]): SharedSave {
  const out = defaultShared();
  let copy = 0;
  let best = -1;
  for (const s of saves) {
    if (!isObj(s)) continue;
    if (s.sharedWallet === true) copy = Math.max(copy, cashOf(s.cash));
    else out.cash += cashOf(s.cash);
    for (const id of sharedIds(s.unlocks)) if (!out.unlocks.includes(id)) out.unlocks.push(id);
    const cred = sanitiseCred(s.cred);
    if (cred.total > best) {
      best = cred.total;
      out.cred = cred;
    }
  }
  out.cash += copy;
  out.unlocks.sort((a, b) => SHARED_UNLOCKS.indexOf(a) - SHARED_UNLOCKS.indexOf(b));
  return out;
}

/** Put the shared part into a map's save (in place): its own unlocks (the story's gates, package perks) kept. */
export function applyShared(save: WalletFields, shared: SharedSave): void {
  save.cash = shared.cash;
  save.unlocks = [...save.unlocks.filter((id) => !SHARED_UNLOCKS.includes(id)), ...shared.unlocks];
  save.cred = { ...shared.cred, perks: { ...shared.cred.perks } };
  save.sharedWallet = true;
}

/** The shared part of a map's save, to write (keeping a newer build's extra fields from `prev`). */
export function sharedFrom(save: WalletFields, prev: SharedSave | null = null): SharedSave {
  return { ...(prev ?? {}), v: Math.max(SHARED_VERSION, prev?.v ?? 0), cash: save.cash, unlocks: sharedIds(save.unlocks), cred: save.cred };
}

import { describe, expect, it } from 'vitest';
import { defaultSave, loadSave, mapSavesIn, storeSave, type SaveStorage } from '../src/game/progressSave';
import { SHARED_KEY, SHARED_UNLOCKS, applyShared, migrateShared, sanitiseShared, sharedFrom } from '../src/game/sharedSave';
import { SHOP_ITEMS } from '../src/game/modes/shop';

/** A Storage with a listing (key/length), as localStorage has. */
function storage(init: Record<string, string> = {}): SaveStorage & Pick<Storage, 'key' | 'length'> & { data: Record<string, string> } {
  const data = { ...init };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => void (data[k] = v),
    key: (i) => Object.keys(data)[i] ?? null,
    get length() {
      return Object.keys(data).length;
    },
  };
}

const old = (cash: number, unlocks: string[], credTotal: number, extra: object = {}) => JSON.stringify({ ...defaultSave(), cash, unlocks, cred: { total: credTotal, picked: 0, perks: {} }, ...extra });

describe('the shared wallet', () => {
  it('shares exactly the shop upgrades', () => {
    expect([...SHARED_UNLOCKS].sort()).toEqual(SHOP_ITEMS.filter((i) => i.kind === 'upgrade').map((i) => i.id).sort());
  });

  it('is made from every map: cash added up, upgrades any bought, the most CRED', () => {
    const s = migrateShared([
      JSON.parse(old(5000, ['scanner', 'sideModes', 'perk-pistol'], 400)),
      JSON.parse(old(1200, ['spraycard'], 150)),
      'junk',
      null,
    ]);
    expect(s.cash).toBe(6200);
    expect(s.unlocks).toEqual(['spraycard', 'scanner']);
    expect(s.cred.total).toBe(400);
  });

  it("doesn't count a shared-wallet copy twice", () => {
    const s = migrateShared([JSON.parse(old(900, [], 0, { sharedWallet: true })), JSON.parse(old(900, [], 0, { sharedWallet: true })), JSON.parse(old(300, [], 0))]);
    expect(s.cash).toBe(1200);
  });

  it("goes into a map's save over its own, keeping the map's own unlocks", () => {
    const save = defaultSave();
    save.cash = 50;
    save.unlocks = ['sideModes', 'scanner', 'perk-smg'];
    applyShared(save, { v: 1, cash: 999, unlocks: ['armour'], cred: { total: 10, picked: 0, perks: {} } });
    expect(save.cash).toBe(999);
    expect(save.unlocks.sort()).toEqual(['armour', 'perk-smg', 'sideModes']);
    expect(save.cred.total).toBe(10);
    expect(sharedFrom(save).unlocks).toEqual(['armour']);
  });

  it('reads back sanitised, keeping a newer build\'s fields', () => {
    expect(sanitiseShared(null)).toBeNull();
    expect(sanitiseShared({ v: 1, cash: -5, unlocks: ['armour', 'x', 3] })).toMatchObject({ cash: 0, unlocks: ['armour'] });
    expect(sanitiseShared({ v: 3, cash: 10, unlocks: [], future: 1 })).toMatchObject({ v: 3, future: 1 });
  });
});

describe('the save with the shared wallet', () => {
  it('migrates old per-map saves once: the City\'s wallet plus Low Key\'s cash', () => {
    const store = storage({ 'curbside.save': old(5000, ['scanner'], 400), 'curbside.save.lowkey': old(1200, ['spraycard'], 150), 'curbside.save.lowkey.corrupt': '{' });
    const save = loadSave(store);
    expect(save.cash).toBe(6200);
    expect(save.unlocks).toEqual(expect.arrayContaining(['scanner', 'spraycard']));
    expect(JSON.parse(store.data[SHARED_KEY]).cash).toBe(6200);
    // Spent here, then read again (on either map): one wallet.
    save.cash = 6000;
    storeSave(save, store);
    expect(loadSave(store).cash).toBe(6000);
    expect(JSON.parse(store.data['curbside.save']).sharedWallet).toBe(true);
  });

  it('rebuilds a lost shared record without doubling the cash', () => {
    const store = storage({ 'curbside.save': old(5000, [], 0), 'curbside.save.lowkey': old(1200, [], 0) });
    const save = loadSave(store);
    storeSave(save, store);
    delete store.data[SHARED_KEY];
    // Both maps' records were marked as copies when the wallet was made.
    expect(JSON.parse(store.data['curbside.save.lowkey'])).toMatchObject({ cash: 6200, sharedWallet: true });
    expect(loadSave(store).cash).toBe(6200);
  });

  it('lists the maps\' saves, a player\'s map\'s too, never the corrupt copies', () => {
    const store = storage({ 'curbside.save': old(1, [], 0), 'curbside.save.custom:mine': old(2, [], 0), 'curbside.save.corrupt': '{}', 'curbside.settings': '{}' });
    expect(mapSavesIn(store).map((s) => (s.save as { cash: number }).cash).sort()).toEqual([1, 2]);
  });
});

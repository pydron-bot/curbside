/**
 * The safehouse shop: what cash buys. Upgrades are permanent (saved as
 * unlocks); ammo is a bundle added to what you carry. Prices are tuned so a
 * 20-minute session (a few banked chains, a frenzy or two, a race, some
 * fares) affords a couple of things. Pure data and rules, unit-tested.
 */
import type { WeaponKind } from '../../systems/weapons';
import { SPRAY_COST } from '../heat';
import { content } from '../content';

/** upgrade: permanent unlock; ammo: a bundle for a gun; armour: a vest that tops armour up to full. */
export type ShopItemKind = 'upgrade' | 'ammo' | 'armour';

export interface ShopItem {
  id: string;
  kind: ShopItemKind;
  name: string;
  blurb: string;
  price: number;
  /** For ammo: which gun. */
  weapon?: WeaponKind;
  /** Only on the shelf once this story job is passed (a mission id). */
  after?: string;
}

/** On the shelf from the start, unless a story job puts it there (shelvedBy). */
const shelf = (item: ShopItem): ShopItem => {
  const after = shelvedBy(item.id);
  return after ? { ...item, after } : item;
};

/** The story job that puts `item` on the shelf (the content's `shelf`: the City's RIBBON CUTTING hands you the first sticky charges), if any. */
function shelvedBy(item: string): string | undefined {
  return content().jobs.find((j) => j.shelf?.includes(item))?.id;
}

/** Pay 'n' Spray's usual price (heat.ts), and with the spray card. */
export const SPRAY_PRICE = SPRAY_COST;
export const SPRAY_PRICE_CARD = 100;
/** Extra max health from the TOUGH SKIN upgrade. */
export const TOUGH_SKIN_HEALTH = 50;

export const SHOP_ITEMS: readonly ShopItem[] = ([
  {
    id: 'armour',
    kind: 'upgrade',
    name: 'TOUGH SKIN',
    blurb: `+${TOUGH_SKIN_HEALTH} max health, every life`,
    price: 3000,
  },
  {
    id: 'spraycard',
    kind: 'upgrade',
    name: "PAY 'N' SPRAY CARD",
    blurb: `Resprays cost $${SPRAY_PRICE_CARD} instead of $${SPRAY_PRICE}`,
    price: 1500,
  },
  {
    id: 'scanner',
    kind: 'upgrade',
    name: 'PACKAGE SCANNER',
    blurb: 'Hidden packages show on the radar',
    price: 2000,
  },
  { id: 'vest', kind: 'armour', name: 'BODY ARMOUR', blurb: 'A full vest: soaks up hits before health', price: 600 },
  { id: 'ammo-pistol', kind: 'ammo', name: 'PISTOL ROUNDS', blurb: '+24 rounds (and the pistol)', price: 150, weapon: 'pistol' },
  { id: 'ammo-smg', kind: 'ammo', name: 'SMG DRUM', blurb: '+90 rounds (and the SMG)', price: 400, weapon: 'smg' },
  { id: 'ammo-shotgun', kind: 'ammo', name: 'SHOTGUN SHELLS', blurb: '+12 shells (and the shotgun)', price: 300, weapon: 'shotgun' },
  { id: 'ammo-grenade', kind: 'ammo', name: 'GRENADES', blurb: 'A bag of grenades', price: 500, weapon: 'grenade' },
  // W3-B: the non-lethal and getaway kit, a crate's worth each (WEAPONS[k].pickupAmmo).
  { id: 'ammo-horn', kind: 'ammo', name: 'AIR HORN', blurb: '+6 blasts: scatters a crowd, sets off car alarms', price: 200, weapon: 'horn' },
  { id: 'ammo-taser', kind: 'ammo', name: 'TASER', blurb: '+4 cartridges: drops one person, no harm done', price: 450, weapon: 'taser' },
  { id: 'ammo-stinger', kind: 'ammo', name: 'STINGERS', blurb: '+2 spike strips: burst the tyres behind you', price: 500, weapon: 'stinger' },
  { id: 'ammo-smoke', kind: 'ammo', name: 'SMOKE GRENADES', blurb: '+2 canisters: the police lose you in the cloud', price: 600, weapon: 'smoke' },
  { id: 'ammo-charge', kind: 'ammo', name: 'STICKY CHARGES', blurb: '+2 charges: stick one on, set it off when you like', price: 700, weapon: 'charge' },
] as ShopItem[]).map(shelf);

export type BuyCheck = 'ok' | 'owned' | 'broke' | 'locked';

/**
 * Can `item` be bought with `cash`, given the unlocks held (for armour: a
 * vest already full) and the story jobs passed? 'locked': not on the shelf yet.
 */
export function canBuy(item: ShopItem, cash: number, owned: (id: string) => boolean, passed: (job: string) => boolean = () => true): BuyCheck {
  if (item.after !== undefined && !passed(item.after)) return 'locked';
  if ((item.kind === 'upgrade' || item.kind === 'armour') && owned(item.id)) return 'owned';
  return cash >= item.price ? 'ok' : 'broke';
}

/** The respray price with or without the card (perks can make it free). */
export function sprayPrice(card: boolean): number {
  return card ? SPRAY_PRICE_CARD : SPRAY_PRICE;
}

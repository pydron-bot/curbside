/**
 * What an awning says: about half the city's awnings carry the shop's trade
 * in big pixel capitals across the top (CAFE, PAWN, LAUNDRY...: generic
 * trades, never a brand), picked from the district's sort of shops; some are
 * striped. Seeded per shop from where it stands on its own stream, so the
 * rest of the city's plans don't move. Pure data: cityMesh.ts encodes it in
 * the awning's aGlow and propMaterial draws it.
 */
import type { Building } from './city';
import type { District } from './districts';
import type { Shopfront } from './buildingPlans';
import { keyedStream } from './random';

/** Every trade an awning can show (the shader's word table: indices are stable within a build). */
export const SHOP_WORDS = [
  'CAFE', 'PIZZA', 'BAR', 'HOTEL', 'PAWN', 'DELI', 'BOOKS', 'NAILS', 'LIQUOR', 'DINER',
  'TACOS', 'NOODLES', 'GYM', 'BARBER', 'FLOWERS', 'BAKERY', 'LAUNDRY', 'VIDEO', 'SUSHI', 'GROCERY',
  'RECORDS', 'TATTOO', 'DONUTS', 'PHONES', 'CASH', 'SHOES', 'PETS', 'TOOLS', 'TIRES', 'ARCADE',
  'COFFEE', 'BURGERS', 'THRIFT', 'GALLERY', 'WINE', 'BAGELS', 'PHARMACY', 'DRY CLEAN', 'LOANS', 'PARTS',
  // The station's and the hospital's signs over their doors (world/civic.ts), never a shop's.
  'POLICE', 'HOSPITAL',
] as const;
export type ShopWord = (typeof SHOP_WORDS)[number];
/** Longest word the shader's table holds. */
export const SHOP_WORD_MAX = 9;

/** The trades on each district's awnings. */
const TRADES: Record<District, readonly ShopWord[]> = {
  downtown: ['HOTEL', 'BAR', 'SUSHI', 'COFFEE', 'PHONES', 'PHARMACY', 'SHOES', 'NOODLES', 'DELI', 'WINE'],
  industrial: ['PAWN', 'CASH', 'LIQUOR', 'DINER', 'TOOLS', 'TIRES', 'PARTS', 'LOANS', 'BURGERS', 'TACOS'],
  arts: ['RECORDS', 'TATTOO', 'BOOKS', 'CAFE', 'VIDEO', 'GALLERY', 'THRIFT', 'ARCADE', 'BAR', 'NOODLES'],
  oldtown: ['BAKERY', 'DELI', 'BOOKS', 'FLOWERS', 'BARBER', 'PIZZA', 'WINE', 'CAFE', 'BAGELS', 'HOTEL'],
  residential: ['LAUNDRY', 'NAILS', 'PIZZA', 'DONUTS', 'TACOS', 'PETS', 'GROCERY', 'GYM', 'DRY CLEAN', 'BARBER'],
};

export interface AwningSign {
  /** Index into SHOP_WORDS, or -1 for a blank awning. */
  word: number;
  /** Striped canvas (the awning's colour and cream). */
  stripes: boolean;
}

const SALT = 0x5195;

/** The lettering and canvas of one shop's awning. */
export function awningSign(shop: Shopfront, b: Building, citySeed: number): AwningSign {
  const face = shop.side === 0 ? b.minZ : shop.side === 1 ? b.maxX : shop.side === 2 ? b.maxZ : b.minX;
  const rand = keyedStream(citySeed, SALT + shop.side, Math.round(shop.from * 16), Math.round(face * 16));
  const district: District = b.district;
  const stripes = rand() < 0.3;
  const trades = TRADES[district] ?? TRADES.residential;
  const pick = trades[Math.floor(rand() * trades.length)];
  // Short awnings only take short words (each letter ~0.6 m across).
  const fits = pick.length * 0.6 <= shop.to - shop.from - 0.4;
  const word = rand() < 0.55 && fits ? SHOP_WORDS.indexOf(pick) : -1;
  return { word, stripes };
}

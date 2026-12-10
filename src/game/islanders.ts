/**
 * Low Key's people (docs/LOW_KEY.md, *The people of Low Key*): every
 * islander a record built from the island's seed, so the same town every
 * game: a name, a home, maybe a job and its shift, a temper, a look. Only
 * the ones near the player are on the street (Population spawns them from
 * here, game/population.ts); everyone else is just their record and where
 * their day says they are (`whereAt`). Pure data, no three.js.
 */
import type { BodyKind } from './bodies';
import { CAP_COLOURS, pickCrowdBody } from './bodies';
import { HAIR, PANTS, SHIRTS, SKIN, randomCrowdLook } from './crowdLook';
import type { Outfit } from '../render/characterModel';
import { SIGNS, type LowKeyIsland, type Lot } from '../world/lowKey';
import { mulberry32 } from '../world/random';

export type IslanderRole = 'local' | 'tourist';
/** How they take to people (the barks and talk-to pick lines by it). */
export type Temper = 'friendly' | 'grumpy' | 'nervous' | 'laidback' | 'chatty';
export const TEMPERS: readonly Temper[] = ['friendly', 'grumpy', 'nervous', 'laidback', 'chatty'];

/**
 * Somewhere people live or work, by index (an islander's `home` and `job`):
 * a lot on Low Key, a flat block, a shop or a station in the city. `spot` is
 * its name when it's worth a mention in talk ("SHRIMP HUT", "Garza's Deli").
 */
export interface Place {
  x: number;
  z: number;
  spot?: string | null;
}

/** Low Key's lots as places (one per lot, same indices): shops by their signs, the marina by name. */
export function islandPlaces(island: LowKeyIsland): Place[] {
  return island.lots.map((l) => ({ x: l.x, z: l.z, spot: l.kind === 'boathouse' ? 'the marina' : l.kind === 'shop' && l.sign >= 0 ? SIGNS[l.sign].name : null }));
}

/** Where someone's day has them: indoors at home, indoors at work, or out on the street. */
export type Whereabouts = 'home' | 'work' | 'out';

export interface Islander {
  id: number;
  first: string;
  last: string;
  role: IslanderRole;
  /** Their lot (a house, a trailer, the motel). */
  home: number;
  /** Where they work (a lot), or -1. */
  job: number;
  /** "Bartender at LOW TIDE BAR", "Retired", "On holiday". */
  title: string;
  /** Hours on shift, 0..24; `end` past 24 runs over midnight. Both 0 without a job. */
  shiftStart: number;
  shiftEnd: number;
  /** Bed and up, hours (`sleep` past 24 is after midnight). */
  sleep: number;
  wake: number;
  /** Share of their free waking hours spent out and about, 0..1. */
  outShare: number;
  temper: Temper;
  body: BodyKind;
  outfit: Outfit;
  /** The shirt they wear on shift (their workplace's), or null. */
  uniform: string | null;
  /** Works here but lives in the city: bunks at the motel through the week rather than drive the bridge. */
  stranded: boolean;
  /** Scale: height on y, build on x and z. */
  height: number;
  build: number;
}

const FIRST = [
  'Abel', 'Ada', 'Alma', 'Andre', 'Bea', 'Benny', 'Carla', 'Cliff', 'Cora', 'Dale', 'Delia', 'Dex', 'Dora', 'Earl', 'Edie', 'Eli',
  'Esme', 'Faye', 'Flo', 'Gil', 'Gus', 'Hal', 'Hattie', 'Hector', 'Ida', 'Inez', 'Ivan', 'Jada', 'Jo', 'Joel', 'June', 'Kai',
  'Kit', 'Lacey', 'Lena', 'Lou', 'Luis', 'Mae', 'Mags', 'Marco', 'Mavis', 'Milo', 'Nell', 'Nico', 'Nora', 'Otis', 'Paz', 'Pearl',
  'Rae', 'Ray', 'Reggie', 'Rita', 'Rosa', 'Rudy', 'Sal', 'Sonny', 'Stella', 'Tess', 'Theo', 'Trini', 'Vera', 'Vic', 'Wade', 'Wren',
  'Yara', 'Zeke',
];
const LAST = [
  'Alvarez', 'Ambrose', 'Barlow', 'Batiste', 'Booker', 'Calloway', 'Castillo', 'Crane', 'Dade', 'Delgado', 'Duval', 'Ellery',
  'Finch', 'Flores', 'Gaines', 'Garza', 'Greer', 'Haddock', 'Hale', 'Ibarra', 'Jessup', 'Keel', 'Lark', 'Lowry', 'Marsh', 'Mendez',
  'Moss', 'Nash', 'Navarro', 'Oakes', 'Ortega', 'Pike', 'Pruitt', 'Quill', 'Reyes', 'Rook', 'Sandoval', 'Shaw', 'Soto', 'Strand',
  'Tate', 'Teague', 'Underhill', 'Vance', 'Varga', 'Wick', 'Wilde', 'Yates', 'Zamora',
];

/** Staff a workplace takes [min, max], and the job titles it hands out (first is the boss's). */
export interface Workplace {
  staff: readonly [number, number];
  titles: readonly string[];
  /** Shifts it runs, [start, end] hours. */
  shifts: ReadonlyArray<readonly [number, number]>;
}
const GENERIC_SHOP: Workplace = { staff: [2, 5], titles: ['Owner', 'Clerk', 'Clerk'], shifts: [[9, 17], [13, 21]] };
const BAR: Workplace = { staff: [4, 8], titles: ['Owner', 'Bartender', 'Server', 'Cook', 'Barback'], shifts: [[16, 26], [12, 20]] };
const KITCHEN: Workplace = { staff: [4, 8], titles: ['Owner', 'Cook', 'Server', 'Server', 'Dishwasher'], shifts: [[6, 14], [13, 21]] };
/** By sign name; anything else is a GENERIC_SHOP. */
const SHOPS: Record<string, Workplace> = {
  'SUNNY SIDE DINER': KITCHEN,
  'SHRIMP HUT': KITCHEN,
  'KEY LIME PIES': { staff: [2, 4], titles: ['Baker', 'Baker', 'Clerk'], shifts: [[5, 13], [10, 18]] },
  'FROZEN CUSTARD': { staff: [3, 5], titles: ['Owner', 'Scooper'], shifts: [[11, 19], [15, 23]] },
  'LOW TIDE BAR': BAR,
  'TIKI LOUNGE': BAR,
  'BAIT & BEER': { staff: [2, 4], titles: ['Owner', 'Clerk'], shifts: [[5, 13], [12, 20]] },
  'GULL GAS': { staff: [3, 5], titles: ['Manager', 'Attendant'], shifts: [[6, 14], [14, 22], [22, 30]] },
  'LIQUOR': { staff: [2, 4], titles: ['Owner', 'Clerk'], shifts: [[10, 18], [16, 24]] },
  'TATTOO': { staff: [2, 3], titles: ['Owner', 'Tattoo artist'], shifts: [[12, 22]] },
  'USED CARS': { staff: [2, 4], titles: ['Owner', 'Salesperson'], shifts: [[9, 18]] },
  'SCOOTERS': { staff: [2, 3], titles: ['Owner', 'Mechanic', 'Rental clerk'], shifts: [[8, 17]] },
  'SURF SHACK': { staff: [2, 4], titles: ['Owner', 'Instructor', 'Clerk'], shifts: [[7, 15], [11, 19]] },
  'TACKLE BOX': { staff: [2, 3], titles: ['Owner', 'Clerk'], shifts: [[6, 14], [11, 19]] },
  'REEF PAWN': { staff: [2, 3], titles: ['Owner', 'Clerk'], shifts: [[10, 19]] },
  'RESPRAY': { staff: [2, 3], titles: ['Owner', 'Painter'], shifts: [[8, 18]] },
  // Northridge's.
  'GENERAL STORE': { staff: [2, 4], titles: ['Owner', 'Clerk', 'Stock clerk'], shifts: [[6, 14], [12, 21]] },
  'RIDGE GAS': { staff: [3, 5], titles: ['Manager', 'Attendant', 'Mechanic'], shifts: [[6, 14], [14, 22]] },
  'TIMBER DINER': KITCHEN,
  'ELK LODGE': BAR,
  'STUMP BAR': BAR,
  'HARDWARE': { staff: [2, 4], titles: ['Owner', 'Clerk'], shifts: [[7, 17]] },
  'FEED & SEED': { staff: [2, 3], titles: ['Owner', 'Clerk'], shifts: [[7, 16]] },
  'TRADING POST': { staff: [2, 3], titles: ['Owner', 'Trader'], shifts: [[9, 18]] },
  'BAKERY': { staff: [2, 4], titles: ['Baker', 'Baker', 'Clerk'], shifts: [[4, 12], [8, 16]] },
  'CHAINSAW ART': { staff: [1, 2], titles: ['Carver', 'Carver'], shifts: [[8, 17]] },
  'SALVAGE': { staff: [3, 5], titles: ['Owner', 'Tow driver', 'Yard hand', 'Crusher operator'], shifts: [[7, 17]] },
  'MOTOR LODGE': { staff: [3, 5], titles: ['Manager', 'Desk clerk', 'Housekeeper'], shifts: [[7, 15], [15, 23]] },
};
const BY_KIND: Partial<Record<Lot['kind'], Workplace>> = {
  police: { staff: [10, 13], titles: ['Chief', 'Sergeant', 'Officer', 'Officer', 'Officer', 'Dispatcher'], shifts: [[7, 19], [19, 31]] },
  fire: { staff: [9, 12], titles: ['Captain', 'Firefighter', 'Firefighter', 'Engineer'], shifts: [[7, 31]] },
  motel: { staff: [5, 8], titles: ['Manager', 'Desk clerk', 'Housekeeper', 'Housekeeper', 'Night clerk'], shifts: [[7, 15], [15, 23]] },
  boathouse: { staff: [4, 7], titles: ['Harbourmaster', 'Dockhand', 'Boat mechanic', 'Charter captain'], shifts: [[6, 14], [10, 18]] },
  lighthouse: { staff: [1, 1], titles: ['Lighthouse keeper'], shifts: [[18, 30]] },
  hospital: { staff: [10, 14], titles: ['Chief of medicine', 'Nurse', 'Doctor', 'Nurse', 'Paramedic', 'Paramedic', 'Orderly', 'Receptionist'], shifts: [[7, 19], [19, 31]] },
};
function workplaceOf(lot: Lot): Workplace | null {
  if (lot.kind === 'shop') return SHOPS[SIGNS[lot.sign]?.name ?? ''] ?? GENERIC_SHOP;
  return BY_KIND[lot.kind] ?? null;
}
/** The name on the door, for titles: the sign's, else the kind's. */
function placeName(lot: Lot): string {
  if (lot.kind === 'police') return 'the police station';
  if (lot.kind === 'fire') return 'the fire station';
  if (lot.kind === 'lighthouse') return 'the lighthouse';
  if (lot.kind === 'hospital') return 'the hospital';
  if (lot.kind === 'boathouse') return 'the marina';
  if (lot.kind === 'motel') return 'the PALM MOTEL';
  return SIGNS[lot.sign]?.name ?? 'a shop';
}

/** Share of houses let to tourists; the rest are lived in. */
export const HOLIDAY_LET_SHARE = 0.32;
/** Motel rooms, and the share booked. */
export const MOTEL_ROOMS = 22;
const MOTEL_BOOKED = 0.8;
/** Share of locals who work (the rest are retired, kids, between jobs). */
const WORKING_SHARE = 0.62;

/** Household sizes: weights for 1, 2, 3, 4, 5. */
const HOUSE_LOCALS = [0.25, 0.38, 0.17, 0.14, 0.06];
const TRAILER_LOCALS = [0.42, 0.4, 0.13, 0.05];
const LET_TOURISTS = [0, 0.3, 0.15, 0.4, 0.15];
const ROOM_TOURISTS = [0.3, 0.6, 0.1];

/** Hospital staff's scrubs. */
const SCRUBS = '#5fb8b0';

/** Tourists' shirts: louder than the locals'. */
const LOUD = ['#ff6f91', '#3fc1c9', '#ffd23f', '#f4f1de', '#ff9f1c', '#7bd389', '#9b5de5', '#ef476f'];

export function weighted(weights: readonly number[], rand: () => number): number {
  let r = rand() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) if ((r -= weights[i]) <= 0) return i;
  return weights.length - 1;
}
export const pick = <T>(list: readonly T[], rand: () => number): T => list[Math.floor(rand() * list.length)];

/** A workplace being staffed: its index in the places, what it is, its name on titles and the shirt its staff wear on shift. */
export interface Hiring {
  i: number;
  w: Workplace;
  /** "LOW TIDE BAR", "the hospital": the part of a title after "at". */
  name: string;
  uniform: string | null;
  /** Staff it wants, and has. */
  want: number;
  hired: number;
}

/**
 * Makes a town's people on one random stream, in a fixed order, so the same
 * town comes out of the same seed: households with names, looks and days,
 * then jobs round the workplaces. Low Key (buildIslanders) and the city
 * (game/citizens.ts) both build on it.
 */
export class TownBuilder {
  readonly people: Islander[] = [];
  private readonly used = new Set<string>();

  constructor(
    readonly rand: () => number,
    private readonly firsts: readonly string[] = FIRST,
    private readonly lasts: readonly string[] = LAST,
    /** Titles of those without a job: [tourists, locals (until `idleTitles`)]. */
    private readonly idle: readonly [string, string] = ['On holiday', 'Retired'],
  ) {}

  /** A first and last name nobody has yet (`last` given: a family's). */
  name(last?: string): [string, string] {
    const rand = this.rand;
    let f = '';
    let l = '';
    for (let t = 0; t < 60; t++) {
      f = pick(this.firsts, rand);
      l = last ?? pick(this.lasts, rand);
      if (!this.used.has(f + l)) break;
    }
    this.used.add(f + l);
    return [f, l];
  }

  add(role: IslanderRole, home: number, last?: string): Islander {
    const rand = this.rand;
    const people = this.people;
    const [first, l] = this.name(last);
    const body = pickCrowdBody(rand);
    const { look, accent } = randomCrowdLook(body, rand);
    const tourist = role === 'tourist';
    // Tourists: sun hats, bags and loud shirts; the stocky body's own hair is its ball cap.
    if (tourist && rand() < 0.35 && !(body === 'ped_stocky' && look.hair === 0)) look.hat = 3;
    if (tourist && look.back === 0 && rand() < 0.4) look.back = 1 + Math.floor(rand() * 2);
    const capped = body === 'ped_stocky' && look.hair === 0;
    const outfit: Outfit = {
      shirt: pick(tourist ? LOUD : SHIRTS, rand),
      pants: pick(PANTS, rand),
      skin: pick(SKIN, rand),
      hair: pick(capped ? CAP_COLOURS : HAIR, rand),
      accent,
      look,
    };
    const p: Islander = {
      id: people.length,
      first,
      last: l,
      role,
      home,
      job: -1,
      title: tourist ? this.idle[0] : this.idle[1],
      shiftStart: 0,
      shiftEnd: 0,
      sleep: tourist ? 23.5 + rand() * 2.5 : 21.5 + rand() * 3,
      wake: tourist ? 7.5 + rand() * 2.5 : 5.5 + rand() * 2.5,
      outShare: tourist ? 0.55 + rand() * 0.3 : 0.15 + rand() * 0.35,
      temper: pick(TEMPERS, rand),
      body,
      outfit,
      uniform: null,
      stranded: false,
      height: 0.93 + rand() * 0.14,
      build: 0.92 + rand() * 0.18,
    };
    people.push(p);
    return p;
  }

  /** A household of 1 + weighted(sizes) at `home`, most sharing a surname. */
  household(role: IslanderRole, home: number, sizes: readonly number[]): void {
    const n = 1 + weighted(sizes, this.rand);
    let family: string | undefined;
    for (let i = 0; i < n; i++) {
      const p = this.add(role, home, i > 0 && this.rand() < 0.75 ? family : undefined);
      family ??= p.last;
    }
  }

  /** The working share of the locals, shuffled: who gets the jobs, in hiring order. */
  workers(share: number): Islander[] {
    const rand = this.rand;
    const workers = this.people.filter((p) => p.role === 'local' && rand() < share);
    for (let i = workers.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [workers[i], workers[j]] = [workers[j], workers[i]];
    }
    return workers;
  }

  /** `p` takes the next job at `place`: the boss's title first, then round the rest, a shift each in turn. */
  hire(p: Islander, place: Hiring): void {
    const rand = this.rand;
    const titles = place.w.titles;
    const t = place.hired === 0 ? titles[0] : titles[1 + ((place.hired - 1) % Math.max(1, titles.length - 1))] ?? titles[0];
    const [start, end] = place.w.shifts[place.hired % place.w.shifts.length];
    p.job = place.i;
    p.title = `${t} at ${place.name}`;
    p.shiftStart = start;
    p.shiftEnd = end;
    p.uniform = place.uniform;
    // Work round the shift: up a little before it, to bed after it.
    p.wake = start - 1.5 - rand();
    p.sleep = Math.max(p.wake + 15, end + 1.5 + rand() * 2);
    place.hired++;
  }

  /** Round-robin, so every place gets someone before any gets its full crew. Returns how many were hired. */
  staff(workers: readonly Islander[], places: readonly Hiring[]): number {
    let w = 0;
    for (let hiredAny = true; hiredAny && w < workers.length; ) {
      hiredAny = false;
      for (const place of places) {
        if (w >= workers.length) break;
        if (place.hired >= place.want) continue;
        this.hire(workers[w++], place);
        hiredAny = true;
      }
    }
    return w;
  }

  /** The locals still without a job get one of `titles` (retired, between jobs...). */
  idleTitles(titles: readonly string[]): void {
    for (const p of this.people) if (p.role === 'local' && p.job < 0) p.title = pick(titles, this.rand);
  }
}

/** Build the island's people from its lots (the same people for the same island and seed). */
export function buildIslanders(island: LowKeyIsland, seed = island.seed): Islander[] {
  const rand = mulberry32((seed ^ 0x51a4d3) >>> 0);
  const town = new TownBuilder(rand);
  island.lots.forEach((lot, i) => {
    if (lot.kind === 'house') {
      if (rand() < HOLIDAY_LET_SHARE) town.household('tourist', i, LET_TOURISTS);
      else town.household('local', i, HOUSE_LOCALS);
    } else if (lot.kind === 'trailer') town.household('local', i, TRAILER_LOCALS);
    else if (lot.kind === 'motel') {
      for (let r = 0; r < MOTEL_ROOMS; r++) if (rand() < MOTEL_BOOKED) town.household('tourist', i, ROOM_TOURISTS);
    }
  });

  // Jobs: each workplace takes its staff from the working locals.
  const workers = town.workers(WORKING_SHARE);
  const places: Hiring[] = island.lots
    .map((lot, i) => ({ lot, i, w: workplaceOf(lot) }))
    .filter((p): p is { lot: Lot; i: number; w: Workplace } => p.w !== null)
    .map((p) => {
      const want = p.w.staff[0] + Math.floor(rand() * (p.w.staff[1] - p.w.staff[0] + 1));
      const shirt = pick(SHIRTS, rand);
      const kind = p.lot.kind;
      // The shop's own colour on shift (police and fire are the police system's, not the crowd's).
      const uniform = kind === 'hospital' ? SCRUBS : kind === 'shop' || kind === 'motel' || kind === 'boathouse' ? shirt : null;
      return { i: p.i, w: p.w, name: placeName(p.lot), uniform, want, hired: 0 };
    });
  town.staff(workers, places);
  // The jobs left are the city commuters'. The bridge is a long drive (and
  // the fog), so they bunk at the motel through the week (the trailers are full).
  const motel = island.lots.findIndex((l) => l.kind === 'motel');
  if (motel >= 0) {
    for (const place of places) {
      while (place.hired < place.want) {
        const p = town.add('local', motel);
        p.stranded = true;
        p.outShare *= 0.5;
        town.hire(p, place);
      }
    }
  }
  // The rest of the locals who don't work.
  town.idleTitles(['Retired', 'Retired', 'Retired', 'Between jobs', 'Works from home', 'Fishing guide']);
  islandLooks(town.people, seed);
  return town.people;
}

/**
 * The island's own touches on everyone's look, from a stream of their own
 * (so the roster and its names don't move): sunglasses, visors, bucket hats
 * and bandanas, loud florals on the tourists, and bucket hats on the people
 * who work the water.
 */
function islandLooks(people: Islander[], seed: number): void {
  const rand = mulberry32((seed ^ 0x2c71b9) >>> 0);
  for (const p of people) {
    const look = p.outfit.look;
    if (!look) continue;
    const tourist = p.role === 'tourist';
    // The stocky body's own hair is its ball cap: no second hat over it.
    const capped = p.body === 'ped_stocky' && look.hair === 0;
    if (rand() < (tourist ? 0.45 : 0.2)) look.face = 1;
    if (rand() < (tourist ? 0.3 : 0.06)) look.pattern = 5;
    const water = /fish|marina|boat|dive|bait|charter|dock/i.test(p.title);
    if (capped) continue;
    const r = rand();
    if (water && r < 0.55) look.hat = 5;
    else if (look.hat === 0 || look.hat === 1) {
      // Beanies are rare in the Keys: most become a visor, a bucket hat or a bandana.
      if (r < (tourist ? 0.12 : 0.08)) look.hat = 4;
      else if (r < (tourist ? 0.2 : 0.14)) look.hat = 5;
      else if (r < (tourist ? 0.22 : 0.19)) look.hat = 6;
      else if (look.hat === 1) look.hat = 0;
    }
  }
}

/** Is `hour` (0..24) inside [from, to), where `to` may run past 24? */
export function within(hour: number, from: number, to: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  const a = ((from % 24) + 24) % 24;
  const len = to - from;
  if (len <= 0) return false;
  if (len >= 24) return true;
  const d = (h - a + 24) % 24;
  return d < len;
}

/** A steady 0..1 per person and half-hour, so who's out doesn't flicker between calls. */
function slotHash(id: number, hour: number, day: number): number {
  let h = (id * 374761393 + Math.floor(hour * 2) * 668265263 + day * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** A stay in hospital after being knocked out, game hours [least, most]. */
export const HOSPITAL_STAY: readonly [number, number] = [6, 30];

/** How long either side of a shift they're out walking there or home, hours. */
const COMMUTE = 0.5;

/** Do they work on game day `day`? Five days in seven; a 24-hour shift one day in three. */
export function worksOn(p: Islander, day: number): boolean {
  if (p.job < 0) return false;
  if (p.shiftEnd - p.shiftStart >= 24) return (day + p.id) % 3 === 0;
  return (day + p.id) % 7 < 5;
}

/** Where `p` is at `hour` on game day `day`. */
export function whereAt(p: Islander, hour: number, day = 0): Whereabouts {
  if (worksOn(p, day)) {
    if (within(hour, p.shiftStart, p.shiftEnd)) return 'work';
    if (within(hour, p.shiftStart - COMMUTE, p.shiftStart) || within(hour, p.shiftEnd, p.shiftEnd + COMMUTE)) return 'out';
  }
  if (!within(hour, p.wake, p.sleep + (p.sleep < p.wake ? 24 : 0))) return 'home';
  return slotHash(p.id, hour, day) < p.outShare ? 'out' : 'home';
}

/** What `p` wears at `hour`: their own clothes, or the workplace's shirt on shift and on the way. */
export function outfitAt(p: Islander, hour: number, day = 0): Outfit {
  if (!p.uniform || !worksOn(p, day)) return p.outfit;
  const onShift = within(hour, p.shiftStart - COMMUTE, p.shiftEnd + COMMUTE);
  return onShift ? { ...p.outfit, shirt: p.uniform, look: p.outfit.look && { ...p.outfit.look, pattern: 0 } } : p.outfit;
}

/** Discharged this recently (game hours): just out of hospital. */
export const JUST_OUT = 6;

/** "Rosa Delgado". */
export const fullName = (p: Islander): string => `${p.first} ${p.last}`;

/**
 * The island's people and who of them is on the street now. Population asks
 * `pickOut` for someone to put on a sidewalk and hands them back with
 * `release` when they're recycled.
 */
export class IslanderRoster {
  /** 1 while that islander is on the street as a crowd ped. */
  readonly onStreet: Uint8Array;
  /** 1 once they're dead (kept off the street for good). */
  readonly gone: Uint8Array;
  /** Per islander: in hospital until this game hour (day × 24 + hour), else 0. */
  readonly dischargeAt: Float64Array;
  /** Taken in so far. */
  admissions = 0;

  /** Game days gone by (counted from the hour wrapping past midnight, `clock`). */
  day = 0;
  private lastHour = -1;

  constructor(
    readonly people: readonly Islander[],
    readonly places: readonly Place[],
    /** The hospital's doors, if there is one: the just-discharged come out near it. */
    private readonly hospital: { x: number; z: number } | null = null,
  ) {
    this.onStreet = new Uint8Array(people.length);
    this.gone = new Uint8Array(people.length);
    this.dischargeAt = new Float64Array(people.length);
  }

  /** Discharged within the last JUST_OUT game hours (they come out near the hospital, and say so)? */
  justOut(id: number, hour: number): boolean {
    const at = this.dischargeAt[id];
    if (at <= 0) return false;
    const since = this.hoursNow(hour) - at;
    return since >= 0 && since < JUST_OUT;
  }

  /** The game clock in hours since day 0 (`clock` keeps the day). */
  private hoursNow(hour: number): number {
    return this.day * 24 + hour;
  }

  /**
   * Taken to hospital at `hour`: off the street for a stay of HOSPITAL_STAY
   * hours (longer for the KO'd again soon after). Returns the discharge,
   * in game hours from day 0.
   */
  admit(id: number, hour: number): number {
    const now = this.hoursNow(hour);
    const again = this.dischargeAt[id] > now - 48 ? 1.5 : 1;
    const [lo, hi] = HOSPITAL_STAY;
    // A steady stay per person: no draws, so nothing else moves.
    const stay = (lo + ((id * 7919) % 97) / 96 * (hi - lo)) * again;
    this.dischargeAt[id] = now + stay;
    this.admissions++;
    return this.dischargeAt[id];
  }

  /** In hospital at `hour` today? */
  inHospital(id: number, hour: number): boolean {
    return this.dischargeAt[id] > this.hoursNow(hour);
  }

  /** Who's in hospital now (ids), for the radar and the debug handle. */
  patients(hour: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.people.length; i++) if (this.inHospital(i, hour)) out.push(i);
    return out;
  }

  /**
   * Someone whose day has them out at `hour`, not already on the street,
   * likelier the nearer their home or work is to (x, z); -1 if nobody is.
   * One weighted pick over the roster (no allocation).
   */
  pickOut(hour: number, day: number, x: number, z: number, rand: () => number): number {
    let best = -1;
    let total = 0;
    const now = day * 24 + hour;
    for (let i = 0; i < this.people.length; i++) {
      if (this.onStreet[i] || this.gone[i] || this.dischargeAt[i] > now) continue;
      const p = this.people[i];
      if (whereAt(p, hour, day) !== 'out') continue;
      const home = this.places[p.home];
      let d = (home.x - x) ** 2 + (home.z - z) ** 2;
      if (p.job >= 0) {
        const job = this.places[p.job];
        d = Math.min(d, (job.x - x) ** 2 + (job.z - z) ** 2);
      }
      // Just out of hospital: they come out by its doors.
      const h = this.hospital;
      if (h && this.dischargeAt[i] > 0 && now - this.dischargeAt[i] < JUST_OUT) {
        d = Math.min(d, (h.x - x) ** 2 + (h.z - z) ** 2);
      }
      // Near their haunts most, but anyone can be anywhere on a 1 km island.
      const weight = 1 / (1 + d / 120 ** 2);
      total += weight;
      if (rand() * total < weight) best = i;
    }
    return best;
  }

  /** Keep the day count from the game hour (call with the hour now); returns the day. */
  clock(hour: number): number {
    if (this.lastHour >= 0 && hour < this.lastHour - 12) this.day++;
    this.lastHour = hour;
    return this.day;
  }

  take(id: number): void {
    this.onStreet[id] = 1;
  }

  release(id: number): void {
    this.onStreet[id] = 0;
  }

  /** How many are out at `hour` (for tuning and the census test). */
  countOut(hour: number, day = 0): number {
    let n = 0;
    for (const p of this.people) if (!this.gone[p.id] && whereAt(p, hour, day) === 'out') n++;
    return n;
  }
}


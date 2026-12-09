/**
 * The City's lived-in touches, placed after all the other street furniture
 * (each from a stream of its own, so nothing that was there moves): shrubs
 * and flowering bushes in the parks' grass (off the gravel paths, the
 * flower bed, a basketball court and out from under the trees' canopies),
 * clipped hedges along some parks' edges with a gap in the middle of each
 * side, potted plants on plaza corners and either side of some shopfronts,
 * bin bags and cardboard boxes beside the alleys' dumpsters (now and then
 * crates, tyres, a mattress, a sofa, a fridge or a scatter of rubbish by them), litter by
 * some bins and bus shelters, and pallets, boxes, bags, tyres, mattresses,
 * sofas and fridges dumped on the waste lots. Pure data, like streetProps.ts,
 * which calls it with its placer.
 */
import type { BuildingPlan } from './buildingPlans';
import { BLOCK_SIZE, isCarPark, lotBytes, mergedAway, type City } from './city';
import type { District } from './districts';
import { WALK_LINE, type Placer } from './kerbs';
import { mulberry32 } from './random';
import type { StreetProp, StreetPropKind } from './streetProps';

/** Every kind the lived-in pass places, on either map (world/islandClutter.ts too): the rest of the furniture was there first. */
export const CLUTTER_KINDS: ReadonlySet<StreetPropKind> = new Set<StreetPropKind>([
  'shrub',
  'shrub_flower',
  'hedge',
  'palmetto',
  'agave',
  'potted_plant',
  'trash_bags',
  'cardboard_boxes',
  'pallets',
  'lawn_flamingo',
  'cooler',
  'surfboards',
  'kayak',
  'lawn_chairs',
  'lobster_traps',
  'bicycle',
  'stop_sign',
  'street_sign',
  'mailbox_post',
  'yard_sign',
  'garden_gnome',
  'bird_bath',
  'wishing_well',
  'tyres',
  'mattress',
  'milk_crates',
  'old_sofa',
  'loose_litter',
  'old_fridge',
]);

/** Shrubs per park block (a merged park gets as many per block it covers), and a clump's spread, m. */
const PARK_SHRUBS = [7, 13] as const;
const CLUMP = 1.4;
/** The park's ground (world/ground.ts `lot`, kind park): the gravel ring this far in from the edge, the diagonals' half width, the bed and its gravel ring's radius, m. */
const RING = [1.6, 3.6] as const;
const DIAGONAL = 1.1;
const BED = 5.6;
/** The basketball court's apron's half sizes and its offset from the middle along z, m (a fifth of parks). */
const COURT = [13, 8, 15] as const;
/** A hedge's half length and how far in from the park's edge it stands, m. */
const HEDGE_HALF = 1.4;
const HEDGE_IN = 0.8;
/** Shopfronts with a pair of potted plants, by district. */
const POTS: Readonly<Record<District, number>> = {
  oldtown: 0.12,
  arts: 0.1,
  residential: 0.09,
  downtown: 0.05,
  industrial: 0,
};
/** Bags and boxes beside a dumpster: chances, and how far along from its middle, m (clear of the room it takes). */
const BAGS = 0.7;
const BOXES = 0.45;
const BESIDE = 1.85;
/** ...and something else past the bags, and the room it takes, m. */
const PAST = 0.55;
const ROOM_PAST: Partial<Record<StreetPropKind, number>> = { tyres: 0.7, mattress: 1.0, milk_crates: 0.45, loose_litter: 0.6, old_sofa: 1.0, old_fridge: 0.9 };

export function placeClutter(city: City, plans: readonly BuildingPlan[], placed: readonly StreetProp[], placer: Placer): void {
  const bytes = lotBytes(city);
  city.blocks.forEach((b, k) => {
    if (mergedAway(b)) return;
    const rand = mulberry32((city.seed ^ 0x5e7b ^ (b.bx * 73856093) ^ (b.bz * 19349663)) >>> 0);
    if (b.kind === 'park') dressPark(city, b.interior, bytes[k] / 255, b.district, rand, placer);
    else if (b.kind === 'plaza' && !isCarPark(city, bytes, k)) potPlaza(b.interior, rand, placer);
    else if (b.kind === 'lot') junk(b.interior, rand, placer);
  });
  potShopfronts(city, plans, placer);
  besideDumpsters(city.seed, placed, placer);
  litter(city.seed, placed, placer);
}

/** A tint for the painted junk (crates, sofas), else none. */
function paintFor(kind: StreetPropKind, rand: () => number): string | undefined {
  if (kind === 'milk_crates') return CRATES[Math.floor(rand() * CRATES.length)];
  if (kind === 'old_sofa') return SOFAS[Math.floor(rand() * SOFAS.length)];
  return undefined;
}

/** A scatter of cans, cups and paper beside some bins and bus shelters, off the walking line's middle. */
function litter(seed: number, placed: readonly StreetProp[], placer: Placer): void {
  for (const p of placed) {
    const chance = p.kind === 'trash_bin' ? LITTER_BIN : p.kind === 'bus_shelter' ? LITTER_SHELTER : 0;
    if (!chance) continue;
    const rand = mulberry32((seed ^ 0x1177e ^ Math.round(p.x * 31 + p.z * 977)) >>> 0);
    if (rand() >= chance) continue;
    // Either side along the kerb (the shelter's long side, the bin's line): (cos h, −sin h).
    const along = (p.kind === 'bus_shelter' ? 2.4 : 1.1) * (rand() < 0.5 ? 1 : -1);
    const x = p.x + Math.cos(p.heading) * along;
    const z = p.z - Math.sin(p.heading) * along;
    if (placer.clear(x, z, 0.5)) placer.put('loose_litter', x, z, rand() * Math.PI * 2, 0.9 + rand() * 0.3);
  }
}

/** Is (lx, lz), from the park's middle, on its grass with `r` to spare (not on a path, the bed or a court)? */
export function onParkGrass(lx: number, lz: number, hx: number, hz: number, seed: number, r: number): boolean {
  const edge = Math.max(Math.abs(lx) - hx, Math.abs(lz) - hz);
  if (edge > -RING[1] - r) return false;
  if (Math.abs(Math.abs(lx) - Math.abs(lz)) < DIAGONAL + r) return false;
  if (Math.hypot(lx, lz) < BED + r) return false;
  if (fract(seed * 7.13) < 0.22) {
    const cz = lz - (fract(seed * 3.31) < 0.5 ? COURT[2] : -COURT[2]);
    if (Math.abs(lx) < COURT[0] + r && Math.abs(cz) < COURT[1] + r) return false;
  }
  return true;
}

function dressPark(city: City, r: { minX: number; minZ: number; maxX: number; maxZ: number }, seed: number, district: District, rand: () => number, placer: Placer): void {
  const cx = (r.minX + r.maxX) / 2;
  const cz = (r.minZ + r.maxZ) / 2;
  const hx = (r.maxX - r.minX) / 2;
  const hz = (r.maxZ - r.minZ) / 2;
  const blocks = Math.max(1, Math.round(((hx * 2) / BLOCK_SIZE) * ((hz * 2) / BLOCK_SIZE) * 1.3));
  const trees = city.trees.filter((t) => t.x > r.minX - 4 && t.x < r.maxX + 4 && t.z > r.minZ - 4 && t.z < r.maxZ + 4);
  // Out from under a canopy: seen from above it would hide them.
  const clearOfTrees = (x: number, z: number, rr: number) => trees.every((t) => Math.hypot(t.x - x, t.z - z) > t.radius * 0.9 + rr);
  const flowering = district === 'oldtown' || district === 'residential' ? 0.4 : 0.25;
  const want = (PARK_SHRUBS[0] + Math.floor(rand() * (PARK_SHRUBS[1] - PARK_SHRUBS[0]))) * blocks;
  let n = 0;
  for (let tries = 0; tries < want * 8 && n < want; tries++) {
    const x0 = r.minX + rand() * hx * 2;
    const z0 = r.minZ + rand() * hz * 2;
    const clump = 1 + Math.floor(rand() * 3);
    for (let i = 0; i < clump && n < want; i++) {
      const x = i === 0 ? x0 : x0 + (rand() - 0.5) * CLUMP * 2;
      const z = i === 0 ? z0 : z0 + (rand() - 0.5) * CLUMP * 2;
      const scale = 0.9 + rand() * 0.5;
      const rr = 0.75 * scale;
      if (!onParkGrass(x - cx, z - cz, hx, hz, seed, rr) || !clearOfTrees(x, z, rr) || !placer.clear(x, z, rr)) continue;
      placer.put(rand() < flowering ? 'shrub_flower' : 'shrub', x, z, rand() * Math.PI * 2, scale);
      n++;
    }
  }
  // Hedges round the edge, on the strip of grass outside the gravel ring: a side or two, a gap in each side's middle.
  for (let side = 0; side < 4; side++) {
    if (rand() >= 0.3) continue;
    const alongX = side % 2 === 0;
    const half = alongX ? hx : hz;
    const out = (alongX ? hz : hx) - HEDGE_IN;
    const sign = side < 2 ? -1 : 1;
    for (let u = -half + 1 + HEDGE_HALF; u + HEDGE_HALF <= half - 1; u += HEDGE_HALF * 2 + 0.05) {
      if (Math.abs(u) < 2.5 + HEDGE_HALF) continue;
      const x = alongX ? cx + u : cx + sign * out;
      const z = alongX ? cz + sign * out : cz + u;
      if (!clearOfTrees(x, z, 0.6) || !placer.clear(x, z, 0.5)) continue;
      placer.put('hedge', x, z, alongX ? 0 : Math.PI / 2);
    }
  }
}

/** Big pots on a plaza's corners, inside its darker border. */
function potPlaza(r: { minX: number; minZ: number; maxX: number; maxZ: number }, rand: () => number, placer: Placer): void {
  if (rand() >= 0.6) return;
  for (const [x, z] of [
    [r.minX + 2.2, r.minZ + 2.2],
    [r.maxX - 2.2, r.minZ + 2.2],
    [r.minX + 2.2, r.maxZ - 2.2],
    [r.maxX - 2.2, r.maxZ - 2.2],
  ]) {
    if (placer.clear(x, z, 0.6)) placer.put('potted_plant', x, z, rand() * Math.PI * 2, 1.35);
  }
}

/** What else gets dumped on a waste lot. */
const JUNK: readonly StreetPropKind[] = ['pallets', 'pallets', 'cardboard_boxes', 'trash_bags', 'tyres', 'tyres', 'mattress', 'old_sofa', 'old_fridge', 'milk_crates', 'loose_litter'];
/** Past a dumpster's bags, now and then: what else got left. */
const PAST_BAGS: readonly StreetPropKind[] = ['milk_crates', 'milk_crates', 'loose_litter', 'loose_litter', 'tyres', 'tyres', 'mattress', 'old_sofa', 'old_fridge'];
/** Crates' paints: the dairy's blue and red, a supermarket's green, black. */
const CRATES = ['#2f5fb8', '#c8342b', '#3d8f4a', '#2a2c30', '#e8b923'];
/** A sofa's worn covers. */
const SOFAS = ['#7a5a3c', '#5d6b4a', '#8a3c34', '#4a5470', '#9a8a6a', '#6a4a6a'];
/** Chances of a scatter of litter by a bin, by a bus shelter. */
const LITTER_BIN = 0.18;
const LITTER_SHELTER = 0.35;

function junk(r: { minX: number; minZ: number; maxX: number; maxZ: number }, rand: () => number, placer: Placer): void {
  const n = 3 + Math.floor(rand() * 4);
  for (let k = 0; k < n; k++) {
    const x = r.minX + 4 + rand() * (r.maxX - r.minX - 8);
    const z = r.minZ + 4 + rand() * (r.maxZ - r.minZ - 8);
    const kind = JUNK[Math.floor(rand() * JUNK.length)];
    const heading = rand() * Math.PI * 2;
    if (placer.clear(x, z, 1)) placer.put(kind, x, z, heading, 1, 0, paintFor(kind, rand));
  }
}

/** A pair of pots either side of some shopfronts, against the wall, clear of the walking line. */
function potShopfronts(city: City, plans: readonly BuildingPlan[], placer: Placer): void {
  city.buildings.forEach((b, i) => {
    const rand = mulberry32((city.seed ^ 0x9077 ^ Math.round(b.minX * 31 + b.minZ * 977)) >>> 0);
    for (const shop of plans[i]?.shopfronts ?? []) {
      if (rand() >= POTS[b.district] || shop.to - shop.from < 3) continue;
      const scale = 0.85 + rand() * 0.25;
      for (const u of [shop.from + 0.45, shop.to - 0.45]) {
        const p = facePoint(b, shop.side, u, 0.75);
        if (fromCentreline(p.x, p.z) - 0.35 < WALK_LINE + 0.4 || !placer.clear(p.x, p.z, 0.4)) continue;
        placer.put('potted_plant', p.x, p.z, rand() * Math.PI * 2, scale);
      }
    }
  });
}

/** Bin bags and boxes along the wall either side of the alleys' (and the waste lots') dumpsters. */
function besideDumpsters(seed: number, placed: readonly StreetProp[], placer: Placer): void {
  for (const d of placed) {
    if (d.kind !== 'dumpster') continue;
    // A stream per dumpster, so a map edit elsewhere leaves this one's bags be.
    const rand = mulberry32((seed ^ 0xba95 ^ Math.round(d.x * 31 + d.z * 977)) >>> 0);
    // Along its long side (the model's x): (cos h, −sin h).
    const ax = Math.cos(d.heading);
    const az = -Math.sin(d.heading);
    const first = rand() < 0.5 ? 1 : -1;
    const bags = rand() < BAGS;
    const boxes = rand() < BOXES;
    if (bags) {
      const x = d.x + ax * BESIDE * first;
      const z = d.z + az * BESIDE * first;
      if (placer.clear(x, z, 0.55)) placer.put('trash_bags', x, z, d.heading + (rand() - 0.5) * 0.8);
    }
    if (boxes) {
      const x = d.x - ax * BESIDE * first;
      const z = d.z - az * BESIDE * first;
      if (placer.clear(x, z, 0.5)) placer.put('cardboard_boxes', x, z, d.heading + (rand() - 0.5) * 0.6);
    }
    // Further along past the bags, now and then (drawn last: the bags and boxes stay where they were).
    if (rand() < PAST) {
      const kind = PAST_BAGS[Math.floor(rand() * PAST_BAGS.length)];
      const room = ROOM_PAST[kind] ?? 0.6;
      const heading = d.heading + (rand() - 0.5) * 0.8;
      const tint = paintFor(kind, rand);
      // Past the bags, past the boxes, or out in front or behind (whichever side the alley has room on).
      const along = BESIDE + 0.5 + room;
      const out = 0.7 + 0.4 + room;
      for (const [u, v] of [[along * first, 0], [-along * first, 0], [0, out], [0, -out]]) {
        const x = d.x + ax * u + az * v;
        const z = d.z + az * u - ax * v;
        if (!placer.clear(x, z, room)) continue;
        placer.put(kind, x, z, heading, 1, 0, tint);
        break;
      }
    }
  }
}

/** A point `out` m in front of face `side` of building b, `u` along it (world x for N/S faces, z for E/W): as frontages.ts. */
function facePoint(b: { minX: number; minZ: number; maxX: number; maxZ: number }, side: number, u: number, out: number): { x: number; z: number } {
  switch (side) {
    case 0:
      return { x: u, z: b.minZ - out };
    case 1:
      return { x: b.maxX + out, z: u };
    case 2:
      return { x: u, z: b.maxZ + out };
    default:
      return { x: b.minX - out, z: u };
  }
}

/** Distance from the nearest road centreline, m. */
function fromCentreline(x: number, z: number): number {
  const dx = Math.abs(x - Math.round(x / BLOCK_SIZE) * BLOCK_SIZE);
  const dz = Math.abs(z - Math.round(z / BLOCK_SIZE) * BLOCK_SIZE);
  return Math.min(dx, dz);
}

function fract(v: number): number {
  return v - Math.floor(v);
}

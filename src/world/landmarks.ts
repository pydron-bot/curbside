/**
 * Places the police's fixed points in the city: the station the player is
 * released at after an arrest, and the Pay 'n' Spray bays that lose the
 * police. Derived from the city layout (pure, deterministic per seed), so
 * the radar, the markers and the rules all agree.
 *
 * A spray bay sits at the road edge of an open lot (a plaza or car park,
 * else a park with nothing in the way), so you drive off the street,
 * across the pavement and straight in.
 */
import { BLOCK_SIZE, HALF_EXTENT, ROAD_WIDTH, SIDEWALK, CORE_OFFSET, blockInterior, core, isCarPark, lotBytes, mergedAway, type City, type Rect } from './city';
import { len2 } from '../core/len';
import { landmarkEdit, type LandmarkId } from './mapEdits';

export interface SprayShop {
  id: string;
  /** Centre of the bay, m. */
  x: number;
  z: number;
  /** Direction you drive in (vehicle convention: (sin h, cos h)). */
  heading: number;
  /** Half the bay's width (across the way in) and length (along it), m. */
  halfWidth: number;
  halfLength: number;
}

export interface Station {
  /** The front door, on the pavement. */
  x: number;
  z: number;
  /** Facing out to the road. */
  heading: number;
  /** Where its vehicles stand parked out front (cruisers at the kerb, engines on the apron). */
  bays?: ParkBay[];
}

export interface ParkBay {
  x: number;
  z: number;
  heading: number;
}

/** A station bay with the car it keeps: a cruiser at the police station, an engine at the firehouse, an ambulance at Low Key's hospital. */
export interface StationBay extends ParkBay {
  archetype: 'police' | 'firetruck' | 'ambulance';
  paint: string;
}

/** Cruisers' and engines' paint (the units' own, systems/police.ts and scenes/fireCrews.ts). */
export const CRUISER_PAINT = '#f2f2f2';
export const ENGINE_PAINT = '#c3191c';
/** scenes/medics.ts AMBULANCE's. */
export const AMBULANCE_PAINT = '#f4f4f0';

/** Every bay the stations keep filled (game/cityLife.ts maintainBays). */
export function stationBays(police: Station | null, fire: FireStation | null, hospital: Station | null = null): StationBay[] {
  const out: StationBay[] = [];
  for (const b of hospital?.bays ?? []) out.push({ ...b, archetype: 'ambulance', paint: AMBULANCE_PAINT });
  for (const b of police?.bays ?? []) out.push({ ...b, archetype: 'police', paint: CRUISER_PAINT });
  for (const b of fire?.bays ?? []) out.push({ ...b, archetype: 'firetruck', paint: ENGINE_PAINT });
  return out;
}

/** The fire station: its door (Station) and the `fire_station` model's front face, middle, on the ground. */
export interface FireStation extends Station {
  frontX: number;
  frontZ: number;
}

/** The firehouse (the `fire_station` model): across its front and front to back, m... */
export const FIREHOUSE_W = 13;
export const FIREHOUSE_D = 11;
/** ...and the apron before its doors, where the engines stand, m. */
export const FIREHOUSE_APRON = 9;
/** Its two bay doors' middles, m either side of the front's middle. */
export const FIREHOUSE_DOOR_X = 3.2;
/** The fire station goes on the open lot nearest this block (between the spawn corner and the hospital). */
const FIRE_TARGET = [9, 5] as const;
/** The station's cruisers park at the kerb this far either side of its door, m. */
const CRUISER_BAYS = [-9, 9] as const;
/** Kerbside parking: from the road's centreline (world/streetSpots.ts PARK_OFFSET). */
const KERB_PARK = ROAD_WIDTH / 2 - 1.1;

/** Bay size: a car (4.6 × 1.9 m) with room to spare. */
const BAY_HALF_WIDTH = 3.6;
const BAY_HALF_LENGTH = 4.6;
/** Bays go near these blocks (one per quarter of the city, a little in from the edges). */
const SHOP_TARGETS: ReadonlyArray<readonly [number, number]> = [
  [4, 4],
  [11, 4],
  [4, 11],
  [11, 11],
];
/** The station goes on the block nearest this one (a short drive from the spawn corner). */
const STATION_TARGET = [6, 9] as const;
/** Pavement path: midway across the sidewalk, from the road centreline. */
const WALK_INSET = ROAD_WIDTH / 2 + SIDEWALK / 2;

/** The spray bays' slots (the map file's landmark ids), in SHOP_TARGETS order: one per quarter. */
export const SPRAY_SLOTS: readonly LandmarkId[] = ['spray-nw', 'spray-ne', 'spray-sw', 'spray-se'];

export function placeSprayShops(city: City): SprayShop[] {
  // Low Key (no grid blocks) places its own (world/islandExtras.ts).
  if (city.blocks.length === 0) return city.sprayShops ?? [];
  return sprayShopSlots(city).map((s) => s.shop);
}

/**
 * The spray bays with the slot each fills. A slot the map edits move
 * (round 3) takes its block's bay if that's an open lot with room (else
 * it's placed as generated: the checks say why); the others go near their
 * targets as ever, round the moved ones and a moved docks yard.
 */
export function sprayShopSlots(city: City): Array<{ slot: LandmarkId; shop: SprayShop }> {
  const fixed = new Map<LandmarkId, SprayShop>();
  const used = new Set<string>();
  if (city.edits?.landmarks?.length) {
    for (const id of ['docks' as const, ...SPRAY_SLOTS]) {
      const e = landmarkEdit(city.edits, id);
      const b = e && city.blocks.find((q) => q.bx === core(e.at[0]) && q.bz === core(e.at[1]));
      if (!b || b.kind === 'buildings' || mergedAway(b) || used.has(`${b.bx},${b.bz}`)) continue;
      const bay = bayFor(b.bx, b.bz, city);
      if (!bay) continue;
      used.add(`${b.bx},${b.bz}`);
      if (id !== 'docks') fixed.set(id, bay);
    }
  }
  const out: Array<{ slot: LandmarkId; shop: SprayShop }> = [];
  SHOP_TARGETS.forEach(([cx, cz], i) => {
    const slot = SPRAY_SLOTS[i];
    const moved = fixed.get(slot);
    if (moved) return void out.push({ slot, shop: moved });
    const shop = nearestBay(city, cx, cz, used);
    if (shop) out.push({ slot, shop });
  });
  return out;
}

/** The bay on the open lot nearest core block (cx, cz) not in `used` (which gains it). */
function nearestBay(city: City, cx: number, cz: number, used: Set<string>): SprayShop | null {
  const tx = core(cx);
  const tz = core(cz);
  const blocks = [...city.blocks]
    .filter((b) => b.kind !== 'buildings' && !used.has(`${b.bx},${b.bz}`))
    .sort((a, b) => len2(a.bx - tx, a.bz - tz) - len2(b.bx - tx, b.bz - tz));
  for (const b of blocks) {
    const shop = bayFor(b.bx, b.bz, city);
    if (!shop) continue;
    used.add(`${b.bx},${b.bz}`);
    return shop;
  }
  return null;
}

/**
 * A bay in block (bx, bz) on the side facing the city centre (more traffic
 * goes past), or any side whose bay is clear of obstacles; null if none is.
 * (Also places the docks' export garage, src/game/modes/places.ts.)
 */
export function bayFor(bx: number, bz: number, city: City): SprayShop | null {
  // A merged block's whole interior (round 3): its sides are all on roads.
  const r = city.blocks.find((b) => b.bx === bx && b.bz === bz && b.merge)?.interior ?? blockInterior(bx, bz);
  const cx = (r.minX + r.maxX) / 2;
  const cz = (r.minZ + r.maxZ) / 2;
  // Sides as [outward x, outward z]; try the one facing the centre first.
  const sides: Array<[number, number]> = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  sides.sort((a, b) => a[0] * cx + a[1] * cz - (b[0] * cx + b[1] * cz));
  for (const [ox, oz] of sides) {
    // Bay centre just inside the lot edge on that side; you drive in against the outward normal.
    const halfSpan = ox !== 0 ? (r.maxX - r.minX) / 2 : (r.maxZ - r.minZ) / 2;
    const x = cx + ox * (halfSpan - BAY_HALF_LENGTH - 0.4);
    const z = cz + oz * (halfSpan - BAY_HALF_LENGTH - 0.4);
    const shop: SprayShop = {
      id: `spray-${bx - CORE_OFFSET}-${bz - CORE_OFFSET}`, // core blocks: the same id at any city size
      x,
      z,
      heading: Math.atan2(-ox, -oz),
      halfWidth: BAY_HALF_WIDTH,
      halfLength: BAY_HALF_LENGTH,
    };
    const box = shopRect(shop, 1);
    if (city.obstacles.some((o) => overlaps(o, box))) continue;
    return shop;
  }
  return null;
}

/** Is (x, z) inside the bay (grown by `margin`)? */
export function inShop(shop: SprayShop, x: number, z: number, margin = 0): boolean {
  const fx = Math.sin(shop.heading);
  const fz = Math.cos(shop.heading);
  const rx = x - shop.x;
  const rz = z - shop.z;
  const along = rx * fx + rz * fz;
  const across = rx * fz - rz * fx;
  return Math.abs(along) < shop.halfLength + margin && Math.abs(across) < shop.halfWidth + margin;
}

/** The bay's axis-aligned footprint (bays face along an axis), grown by `margin`. */
export function shopRect(shop: SprayShop, margin = 0): Rect {
  const alongX = Math.abs(Math.sin(shop.heading)) > 0.5;
  const hx = (alongX ? shop.halfLength : shop.halfWidth) + margin;
  const hz = (alongX ? shop.halfWidth : shop.halfLength) + margin;
  return { minX: shop.x - hx, minZ: shop.z - hz, maxX: shop.x + hx, maxZ: shop.z + hz };
}

/**
 * The police station: the pavement outside the middle of a built-up block
 * near STATION_TARGET, on its south side, facing the road.
 */
export function placeStation(city: City): Station {
  // Low Key places its own (world/islandWorld.ts); the City's has its building (world/civic.ts).
  if (city.station) return city.station;
  if (city.blocks.length === 0) return { x: 0, z: 0, heading: 0 };
  const tx = core(STATION_TARGET[0]);
  const tz = core(STATION_TARGET[1]);
  let best = city.blocks[0];
  let bestD = Infinity;
  // Moved by the map edits (round 3): onto that block if it's built up.
  const moved = builtBlockAt(city, 'station');
  for (const b of moved ? [] : city.blocks) {
    if (b.kind !== 'buildings' || mergedAway(b)) continue;
    const d = len2(b.bx - tx, b.bz - tz);
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  if (moved) best = moved;
  const x0 = -HALF_EXTENT + best.bx * BLOCK_SIZE;
  // A merged block's south side is its last row's (round 3).
  const z0 = -HALF_EXTENT + (best.bz + (best.merge ? best.merge.h - 1 : 0)) * BLOCK_SIZE;
  // Between two street lamps (they stand every 16 m along the block side).
  const x = x0 + BLOCK_SIZE * 0.375;
  const road = z0 + BLOCK_SIZE;
  // Two cruisers at the kerb either side, facing the way that side's traffic goes (west).
  const bays = CRUISER_BAYS.map((dx) => ({ x: x + dx, z: road - KERB_PARK, heading: -Math.PI / 2 }));
  return { x, z: road - WALK_INSET, heading: 0, bays };
}

/**
 * The fire station: a firehouse on the south side of the open lot nearest
 * FIRE_TARGET (a car park or a park with room: a plaza has its fountain), its doors toward the
 * road behind an apron where the engines stand nose out; its door (where
 * trucks pull out) on the pavement in front. Clear of the spray bays, the
 * docks, the police station and anything standing on the lot. Null if no
 * lot has room (it never comes to that on the shipped map).
 */
export function placeFireStation(city: City): FireStation | null {
  // Low Key places its own (world/lowKey.ts).
  if (city.blocks.length === 0) return city.fireStation ?? null;
  const tx = core(FIRE_TARGET[0]);
  const tz = core(FIRE_TARGET[1]);
  const taken = [...placeSprayShops(city), placeStation(city)];
  const bytes = lotBytes(city);
  const blocks = city.blocks
    // Not an open plaza: its fountain stands in the middle (world/parkWater.ts).
    .filter((b, i) => b.kind !== 'buildings' && !b.merge && !mergedAway(b) && (b.kind !== 'plaza' || isCarPark(city, bytes, i)))
    .sort((a, b) => len2(a.bx - tx, a.bz - tz) - len2(b.bx - tx, b.bz - tz));
  for (const b of blocks) {
    const r = blockInterior(b.bx, b.bz);
    if (taken.some((t) => t.x > r.minX - 12 && t.x < r.maxX + 12 && t.z > r.minZ - 12 && t.z < r.maxZ + 12)) continue;
    const frontZ = r.maxZ - FIREHOUSE_APRON;
    for (const dx of [0, -10, 10]) {
      const x = (r.minX + r.maxX) / 2 + dx;
      // The house and its apron, with a metre round them.
      const site: Rect = { minX: x - FIREHOUSE_W / 2 - 1, minZ: frontZ - FIREHOUSE_D - 1, maxX: x + FIREHOUSE_W / 2 + 1, maxZ: r.maxZ + 1 };
      if (site.minX < r.minX || site.maxX > r.maxX || city.obstacles.some((o) => overlaps(o, site))) continue;
      const road = r.maxZ + SIDEWALK + ROAD_WIDTH / 2;
      const apron = frontZ + FIREHOUSE_APRON / 2;
      return {
        x,
        z: road - WALK_INSET,
        heading: 0,
        frontX: x,
        frontZ,
        bays: [-FIREHOUSE_DOOR_X, FIREHOUSE_DOOR_X].map((ox) => ({ x: x + ox, z: apron, heading: 0 })),
      };
    }
  }
  return null;
}

/** The firehouse's walls as a solid, from its station (the apron stays open). */
export function firehouseRect(fs: FireStation): Rect {
  const fx = Math.sin(fs.heading);
  const fz = Math.cos(fs.heading);
  const cx = fs.frontX - fx * (FIREHOUSE_D / 2);
  const cz = fs.frontZ - fz * (FIREHOUSE_D / 2);
  const alongX = Math.abs(fx) > 0.5;
  const hx = (alongX ? FIREHOUSE_D : FIREHOUSE_W) / 2;
  const hz = (alongX ? FIREHOUSE_W : FIREHOUSE_D) / 2;
  return { minX: cx - hx, minZ: cz - hz, maxX: cx + hx, maxZ: cz + hz };
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
}


/** The built-up block the map edits move landmark `id` (the station, the hospital) to, or null (no edit, or not built up there). */
export function builtBlockAt(city: City, id: LandmarkId): City['blocks'][number] | null {
  const e = landmarkEdit(city.edits, id);
  if (!e) return null;
  return city.blocks.find((b) => b.bx === core(e.at[0]) && b.bz === core(e.at[1]) && b.kind === 'buildings') ?? null;
}

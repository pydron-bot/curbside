/**
 * Procedural city layout. Pure data (no three.js) so it's testable and the
 * renderer, collision and later AI all read the same description.
 *
 * Layout: a square grid of BLOCK_SIZE blocks. Road centrelines run along the
 * block edges (multiples of BLOCK_SIZE from the origin), so (0,0) is an
 * intersection. Each block is a road band, a sidewalk ring, then a buildable
 * interior that becomes buildings, a park or a plaza.
 *
 * Size (W3-A): the shipped city is the 16 × 16 core. A bigger one (`?city=24`
 * in the URL, CURBSIDE_CITY=24 under Node) adds a ring of blocks round it and
 * leaves the core exactly as it was, block for block: the core is generated
 * first from the same stream, the ring after from its own. Hand-placed spots
 * are written in core blocks (`core()`) so they stay put.
 */
import { type District } from './districts';
import type { FireStation, SprayShop, Station } from './landmarks';

export const BLOCK_SIZE = 64;
export const ROAD_WIDTH = 16;
/** A street's lane centre from its centreline, m. */
export const LANE_OFFSET = ROAD_WIDTH / 4;
export const SIDEWALK = 3;
/** Today's city, kept in the middle of any bigger one. */
export const CORE_BLOCKS = 16;
/** Sizes the city can be built at: the core plus whole 256 m chunks (4 blocks) of ring. */
export const CITY_SIZES: readonly number[] = [16, 24, 32];
export const BLOCKS_PER_SIDE = chosenSize();
/** Ring blocks on each side of the core (0 for the shipped city). */
export const CORE_OFFSET = (BLOCKS_PER_SIDE - CORE_BLOCKS) / 2;
/** Block index of core block `b`: hand-placed spots are written in core blocks. */
export const core = (b: number): number => b + CORE_OFFSET;
/** Is block (bx, bz) part of the core? */
export const inCoreBlock = (bx: number, bz: number): boolean =>
  bx >= CORE_OFFSET && bz >= CORE_OFFSET && bx < CORE_OFFSET + CORE_BLOCKS && bz < CORE_OFFSET + CORE_BLOCKS;

/** The size asked for: `?city=N` in the page's URL, or CURBSIDE_CITY under Node (tests, tools); else the core. */
function chosenSize(): number {
  let asked: string | null | undefined;
  try {
    asked = new URLSearchParams(globalThis.location?.search ?? '').get('city');
  } catch {
    asked = null;
  }
  asked ??= (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.CURBSIDE_CITY;
  const n = Number(asked);
  return CITY_SIZES.includes(n) ? n : CORE_BLOCKS;
}
/** Half the city's extent; roads at ±HALF_EXTENT are the outer ring road. */
export const HALF_EXTENT = (BLOCKS_PER_SIDE * BLOCK_SIZE) / 2;
/** Boundary walls sit just outside the outer ring road. */
export const WORLD_LIMIT = HALF_EXTENT + ROAD_WIDTH / 2 + 1;

export interface Rect {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  /** A rotated box inside these bounds (Low Key's buildings): collision meets it instead of the bounds. */
  obb?: Obb;
}

/** An oriented box: centre, half sizes across (hx) and along the facing (hz), and the facing (vehicle convention). */
export interface Obb {
  cx: number;
  cz: number;
  hx: number;
  hz: number;
  /** Facing: local +z is (sin rot, cos rot); local +x is (cos rot, −sin rot). */
  rot: number;
}

export interface Building extends Rect {
  height: number;
  /** 0..1, used to pick a colour. */
  tint: number;
  district: District;
  /** Optional rooftop box (AC unit / stairwell), in world coords. */
  roofBox?: Rect & { height: number };
  /** The police station or the hospital (the map file's), and the side its doors face (0 -z, 1 +x, 2 +z, 3 -x). */
  civic?: 'police' | 'hospital';
  front?: number;
  /** Which faces front a street (a bit per side, as `front`): a map file's (world/cityLots.ts); else the grid's block says. */
  street?: number;
}

export interface Tree {
  x: number;
  z: number;
  /** Canopy radius, m. */
  radius: number;
}

export interface City {
  seed: number;
  buildings: Building[];
  trees: Tree[];
  /** Static obstacles for collision: buildings, tree trunks, boundary walls. */
  obstacles: Rect[];
  /** A map file on the road graph (Low Key): no grid blocks; its stations and shops are stored here, not found on the grid. */
  graph?: true;
  /** A graph map's police station, which placeStation takes. */
  station?: Station;
  /** A graph map's fire station, which placeFireStation takes. */
  fireStation?: FireStation;
  /** A graph map's hospital (doors, ambulances' parked bays, the kerbside bay), which placeHospital takes. */
  hospital?: Station & { bayX: number; bayZ: number };
  /** A graph map's respray bays, which placeSprayShops takes. */
  sprayShops?: SprayShop[];
  /** A graph map's car parks (its `carpark` grounds that are rectangles along x and z), which carParkBays fills with bays. */
  carParks?: Rect[];
}

/** Interior of block (bx, bz), bx/bz in 0..BLOCKS_PER_SIDE-1. */
export function blockInterior(bx: number, bz: number): Rect {
  const inset = ROAD_WIDTH / 2 + SIDEWALK;
  const x0 = -HALF_EXTENT + bx * BLOCK_SIZE;
  const z0 = -HALF_EXTENT + bz * BLOCK_SIZE;
  return { minX: x0 + inset, minZ: z0 + inset, maxX: x0 + BLOCK_SIZE - inset, maxZ: z0 + BLOCK_SIZE - inset };
}

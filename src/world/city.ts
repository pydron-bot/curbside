/**
 * A world's city as the systems read it: its buildings, trees, obstacles and
 * stations (built from its map file by world/islandWorld.ts). Pure data (no
 * three.js).
 *
 * Also the City's street measures: its map file was laid out on a 64 m
 * lattice (roads along multiples of BLOCK_SIZE, so (0, 0) is a crossing,
 * 16 m wide with 3 m pavements), and a few looks and lookups still use it
 * (steam vents, neon on wet roads, building interiors, districts).
 */
import { type District } from './districts';
import type { FireStation, SprayShop, Station } from './landmarks';

export const BLOCK_SIZE = 64;
export const ROAD_WIDTH = 16;
/** A street's lane centre from its centreline, m. */
export const LANE_OFFSET = ROAD_WIDTH / 4;
export const SIDEWALK = 3;
/** The City's 64 m street lattice is 16 blocks a side (its map file was laid out on it). */
export const BLOCKS_PER_SIDE = 16;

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
  /** Which faces front a street (a bit per side, as `front`): from the map file (world/cityLots.ts). */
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

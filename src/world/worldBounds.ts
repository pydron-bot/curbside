/**
 * What the map covers, m: the grid city's walls, or a graph map's bounds
 * (world/lowKey.ts finishIsland: its land and roads with a margin). The
 * radar and teleport map are drawn over it, the observe camera kept in it.
 * Set once at boot, before those are made.
 */
import { HALF_EXTENT, WORLD_LIMIT } from './city';

export interface Bounds {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export const WORLD_BOUNDS: Bounds = { minX: -WORLD_LIMIT, minZ: -WORLD_LIMIT, maxX: WORLD_LIMIT, maxZ: WORLD_LIMIT };
/** How far inside the bounds the observe camera keeps: the city's ring road runs just inside its walls. */
export let WORLD_INSET = WORLD_LIMIT - HALF_EXTENT;

/** A graph map's bounds in place of the city's walls (boot only). */
export function useWorldBounds(b: Bounds): void {
  Object.assign(WORLD_BOUNDS, { minX: b.minX, minZ: b.minZ, maxX: b.maxX, maxZ: b.maxZ });
  WORLD_INSET = 0;
}

/** Half the side of the square, centred on the origin, that holds the map. */
export function worldHalfSide(): number {
  return Math.max(-WORLD_BOUNDS.minX, -WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxX, WORLD_BOUNDS.maxZ);
}

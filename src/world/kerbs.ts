/**
 * The kerbs as the placing modules (roadworks.ts, islandStops.ts,
 * frontages.ts) see them: the lines things stand on, and how a module puts
 * a prop down. Pure data.
 */
import { ROAD_WIDTH, SIDEWALK } from './city';
import type { StreetPropKind } from './streetProps';

/** Kerb line (lamps, hydrants, bins): this far from the road centreline, m. */
export const KERB_LINE = ROAD_WIDTH / 2 + 0.5;
/** Benches stand back against the building side of the pavement, m from the centreline. */
export const BENCH_LINE = ROAD_WIDTH / 2 + SIDEWALK - 0.45;
/** The line people walk down the middle of the pavement (systems/crowd.ts), m from the centreline. */
export const WALK_LINE = ROAD_WIDTH / 2 + SIDEWALK / 2;

/**
 * How the placing modules (roadworks.ts, islandStops.ts, frontages.ts) put
 * things down: a check that a spot is clear of markers, bays and everything
 * placed so far, and the put itself (which claims the spot).
 */
export interface Placer {
  clear(x: number, z: number, r: number): boolean;
  /** Clear for something in the road: also of the `reserve` points. */
  clearRoad(x: number, z: number, r: number): boolean;
  put(kind: StreetPropKind, x: number, z: number, heading: number, scale?: number, phase?: number, tint?: string): number;
  /** Claim more room for something long (a shelter's ends). */
  claim(x: number, z: number, r: number): void;
}

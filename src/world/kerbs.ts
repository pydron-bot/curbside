/**
 * How the placing modules (roadworks.ts, islandStops.ts) put things down:
 * a check that a spot is clear of markers, bays and everything placed so
 * far, and the put itself (which claims the spot).
 */
import type { StreetPropKind } from './streetProps';

export interface Placer {
  clear(x: number, z: number, r: number): boolean;
  /** Clear for something in the road: also of the `reserve` points. */
  clearRoad(x: number, z: number, r: number): boolean;
  put(kind: StreetPropKind, x: number, z: number, heading: number, scale?: number, phase?: number, tint?: string): number;
  /** Claim more room for something long (a shelter's ends). */
  claim(x: number, z: number, r: number): void;
}

/**
 * Water in the parks (pure; tests/parkWater.test.ts): fountains and lawn
 * sprinklers, and the sprinklers' cycle. render/waterLook.ts makes them
 * spray.
 */
import { type City, type Rect } from './city';

export interface Fountain {
  x: number;
  z: number;
}

export interface Sprinkler {
  x: number;
  z: number;
  /** The middle of its sweep, radians (0 = +X): out from the park's middle. */
  facing: number;
  /** Where it is in its on/off cycle at time 0, s. */
  phase: number;
}

/** One sprinkler cycle (on, then off), s. */
export const SPRINKLER_CYCLE = 75;
/** Of which it runs this long, s. */
export const SPRINKLER_ON = 45;

/**
 * The map's fountains and sprinklers. The grid City's (a fountain in every
 * open plaza, sprinklers in its parks) went with its blocks; a map file
 * places none yet, so there are none.
 */
export function planParkWater(_city: City, _solids: readonly Rect[] = []): { fountains: Fountain[]; sprinklers: Sprinkler[] } {
  return { fountains: [], sprinklers: [] };
}

/** Is a sprinkler with this phase running at time t (s)? */
export function sprinklerOn(phase: number, t: number): boolean {
  return (((t + phase) % SPRINKLER_CYCLE) + SPRINKLER_CYCLE) % SPRINKLER_CYCLE < SPRINKLER_ON;
}

/** A sprinkler's jet direction at time t: an oscillating fan, ±65° about its facing over 7 s. */
export function sprinklerAngle(s: Sprinkler, t: number): number {
  return s.facing + Math.sin(((t + s.phase) / 7) * Math.PI * 2) * 1.13;
}

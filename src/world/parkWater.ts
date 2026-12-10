/**
 * Water in the parks (pure; tests/parkWater.test.ts): fountains in the
 * plazas and lawn sprinklers in the parks. A map file lists them
 * (`fountains`, `sprinklers`: mapParkWater).
 * render/waterLook.ts makes them spray; the plaza's ground draws the basin.
 */
import type { MapFile, Pt } from './mapFile';
import { keyedStream } from './random';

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

export interface ParkWater {
  fountains: Fountain[];
  sprinklers: Sprinkler[];
}

/** A map's fountain: the plaza it stands in (index into the map's surfaces), whose ground draws its basin round it. */
export interface PlazaFountain extends Fountain {
  surface: number;
}

/** One sprinkler cycle (on, then off), s. */
export const SPRINKLER_CYCLE = 75;
/** Of which it runs this long, s. */
export const SPRINKLER_ON = 45;

/**
 * A map file's park water. A fountain stands in a plaza (the ground on top
 * where it is; the first in each: the plaza draws one basin), so one
 * anywhere else is left out; a sprinkler stands anywhere, its place in its
 * on/off cycle seeded from the map's seed and where it is.
 */
export function mapParkWater(map: Pick<MapFile, 'seed' | 'surfaces' | 'fountains' | 'sprinklers'>): { fountains: PlazaFountain[]; sprinklers: Sprinkler[] } {
  const fountains: PlazaFountain[] = [];
  for (const f of map.fountains) {
    const surface = topSurface(map.surfaces, f.x, f.z);
    if (surface < 0 || map.surfaces[surface].kind !== 'plaza' || fountains.some((q) => q.surface === surface)) continue;
    fountains.push({ x: f.x, z: f.z, surface });
  }
  const sprinklers = map.sprinklers.map((s) => ({
    x: s.x,
    z: s.z,
    facing: Math.PI / 2 - s.heading,
    phase: keyedStream(map.seed, 0x5a71, Math.round(s.x * 100), Math.round(s.z * 100))() * SPRINKLER_CYCLE,
  }));
  return { fountains, sprinklers };
}

/** A sprinkler's facing (radians from +X) as a map heading (facing (sin, cos)), in (−π, π]. */
export function sprinklerHeading(facing: number): number {
  const h = Math.atan2(Math.cos(facing), Math.sin(facing));
  return h <= -Math.PI ? h + Math.PI * 2 : h;
}

/** The ground on top at (x, z): the last surface holding it (they paint in order), or −1. */
function topSurface(surfaces: MapFile['surfaces'], x: number, z: number): number {
  for (let k = surfaces.length - 1; k >= 0; k--) if (inside(surfaces[k].poly, x, z)) return k;
  return -1;
}

/** Even-odd point-in-polygon. */
function inside(poly: readonly Pt[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}


/** Is a sprinkler with this phase running at time t (s)? */
export function sprinklerOn(phase: number, t: number): boolean {
  return (((t + phase) % SPRINKLER_CYCLE) + SPRINKLER_CYCLE) % SPRINKLER_CYCLE < SPRINKLER_ON;
}

/** A sprinkler's jet direction at time t: an oscillating fan, ±65° about its facing over 7 s. */
export function sprinklerAngle(s: Sprinkler, t: number): number {
  return s.facing + Math.sin(((t + s.phase) / 7) * Math.PI * 2) * 1.13;
}

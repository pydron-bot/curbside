/**
 * What a car's tyres are on (Northridge: docs/systems/northridge.md *Loose
 * ground*): the road's style (paved, gravel or dirt) where it's on a road,
 * else the country's ground under it (forest floor, meadow, a gravel yard,
 * a dirt track), and the grip and top speed each gives (mud in the wet,
 * less again under snow).
 * A map with no country ground has no sampler and drives as it always has.
 * Pure: no three.js.
 */
import { RURAL, ruralAt, type IslandField } from './islandField';
import type { RoadGraph, RoadHit } from './roadGraph';

export const SURFACE = { paved: 0, gravel: 1, dirt: 2, forest: 3, meadow: 4 } as const;
export type Surface = (typeof SURFACE)[keyof typeof SURFACE];

/** Grip (lateral grip, cornering, a share of traction and braking) and top speed, as shares of the tarmac's. */
export interface GroundGrip {
  readonly grip: number;
  readonly top: number;
}

/** Per surface: tarmac; gravel, rally-loose; dirt; the forest floor, slow going; meadow grass. */
export const GROUND_GRIP: readonly GroundGrip[] = [
  { grip: 1, top: 1 },
  { grip: 0.8, top: 0.92 },
  { grip: 0.75, top: 0.85 },
  { grip: 0.7, top: 0.55 },
  { grip: 0.85, top: 0.8 },
];
/** Dirt and the forest floor once the rain has soaked them. */
export const MUD: GroundGrip = { grip: 0.6, top: 0.6 };
/** Wetness (fxWeather, 0..1) past which dirt and forest floor are mud. */
export const MUD_WETNESS = 0.45;

/** Snow lying (fxWeather cover, 0..1) past which it's a dusting / packed snow. */
export const SNOW_DUST = 0.25;
export const SNOW_DEEP = 0.6;
/** Grip and top speed under a dusting and under packed snow, as shares of the bare surface's. */
const DUST_TAKE: GroundGrip = { grip: 0.82, top: 0.95 };
const DEEP_TAKE: GroundGrip = { grip: 0.66, top: 0.86 };
const under = (take: GroundGrip) => GROUND_GRIP.map((g) => ({ grip: g.grip * take.grip, top: g.top * take.top }));
/** Per surface, under a dusting and under packed snow (made once: no allocation per car per step). */
export const SNOW_GRIP: readonly (readonly GroundGrip[])[] = [under(DUST_TAKE), under(DEEP_TAKE)];

/** The grip a surface gives at this wetness and snow cover (0: none, the city's always). */
export function gripOf(surface: Surface, wetness: number, snow = 0): GroundGrip {
  if (snow > SNOW_DUST) return SNOW_GRIP[snow > SNOW_DEEP ? 1 : 0][surface];
  if (wetness > MUD_WETNESS && (surface === SURFACE.dirt || surface === SURFACE.forest)) return MUD;
  return GROUND_GRIP[surface];
}

/**
 * What a vehicle runs on: tyres, a quad's knobblies (at home off the tarmac)
 * or a snowmobile's skis and track (best on snow, anywhere; slow on bare
 * ground and worse on tarmac).
 */
export type Ride = 'tyres' | 'quad' | 'sled';

const QUAD_GRIP: readonly GroundGrip[] = [
  { grip: 1, top: 1 },
  { grip: 0.92, top: 1 },
  { grip: 0.9, top: 1 },
  { grip: 0.85, top: 0.85 },
  { grip: 0.95, top: 1 },
];
const QUAD_MUD: GroundGrip = { grip: 0.8, top: 0.85 };
const QUAD_SNOW: readonly (readonly GroundGrip[])[] = [DUST_TAKE, DEEP_TAKE].map((t) => QUAD_GRIP.map((g) => ({ grip: g.grip * t.grip, top: g.top * t.top })));
/** A snowmobile on bare ground: tarmac grinds its skis, grass and dirt let it slide along. */
const SLED_BARE: readonly GroundGrip[] = [
  { grip: 0.7, top: 0.5 },
  { grip: 0.75, top: 0.65 },
  { grip: 0.8, top: 0.75 },
  { grip: 0.75, top: 0.65 },
  { grip: 0.85, top: 0.8 },
];
/** On snow, wherever: the forest floor and the meadows as good as a road. */
const SLED_SNOW: GroundGrip = { grip: 1, top: 1 };

/** The grip a surface gives this ride at this wetness and snow cover (tyres: gripOf's). */
export function rideGrip(ride: Ride, surface: Surface, wetness: number, snow = 0): GroundGrip {
  if (ride === 'tyres') return gripOf(surface, wetness, snow);
  if (ride === 'sled') return snow > SNOW_DUST ? SLED_SNOW : SLED_BARE[surface];
  if (snow > SNOW_DUST) return QUAD_SNOW[snow > SNOW_DEEP ? 1 : 0][surface];
  if (wetness > MUD_WETNESS && (surface === SURFACE.dirt || surface === SURFACE.forest)) return QUAD_MUD;
  return QUAD_GRIP[surface];
}

/** Is it loose (dust when dry, brown ruts, the crunch)? */
export function isLoose(surface: Surface): boolean {
  return surface === SURFACE.gravel || surface === SURFACE.dirt;
}

/** How loud the tyres crunch on it (the tyre voice's gravel band), 0..1. */
export function crunchOf(surface: Surface): number {
  return surface === SURFACE.gravel ? 1 : surface === SURFACE.dirt ? 0.55 : surface === SURFACE.forest ? 0.4 : surface === SURFACE.meadow ? 0.15 : 0;
}

/** The country ground's codes (islandField RURAL) as surfaces. */
const OF_RURAL: readonly Surface[] = [SURFACE.forest, SURFACE.forest, SURFACE.meadow, SURFACE.gravel, SURFACE.dirt, SURFACE.meadow, SURFACE.forest, SURFACE.forest];

/** How far from a road's centreline it's looked for, m (wider than any road's half). */
const REACH = 12;

/**
 * The surface at (x, z) (at height y: a bridge's deck is its road's), or
 * null for a map without country ground (its every road is paved and its
 * grass drives like tarmac, as before).
 */
export function surfaceSampler(graph: RoadGraph, field: IslandField): ((x: number, z: number, y?: number) => Surface) | null {
  if (!field.rural) return null;
  const hit: RoadHit = { edge: -1, s: 0, lateral: 0, dist: 0, node: -1 };
  const junction = new Uint8Array(graph.nodes.length);
  graph.nodes.forEach((n, i) => {
    let style: Surface = SURFACE.dirt;
    for (const e of n.edges) {
      const k = graph.edges[e].kind;
      if (k !== 'gravel' && k !== 'dirt') {
        style = SURFACE.paved;
        break;
      }
      if (k === 'gravel') style = SURFACE.gravel;
    }
    junction[i] = style;
  });
  return (x, z, y = 0) => {
    const h = graph.nearest(x, z, REACH, hit, y);
    if (h) {
      if (h.node >= 0) return junction[h.node] as Surface;
      const E = graph.edges[h.edge];
      if (h.dist <= E.width / 2) return E.kind === 'gravel' ? SURFACE.gravel : E.kind === 'dirt' ? SURFACE.dirt : SURFACE.paved;
    }
    if (y > 0.5) return SURFACE.paved;
    const code = ruralAt(field, x, z);
    return code < 0 || code > RURAL.gorge ? SURFACE.paved : OF_RURAL[code];
  };
}

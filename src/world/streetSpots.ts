/**
 * Fixed and picked places for the city's everyday life (game/cityLife.ts):
 * the hospital the ambulances drive to, kerbside parking spots and the
 * bays of the car parks, and where people stand in a queue or a crowd (the
 * bus shelters and food carts are world/streetStops.ts). Derived from the
 * map (pure, deterministic per seed), so the scenes, the markers and the
 * radar agree. Traffic keeps right; parked cars stand against the kerb
 * clear of the junctions and the lane traffic drives in.
 */
import { ROAD_WIDTH, type City } from './city';
import { len2 } from '../core/len';
import { kerbGraph, kerbPose, type KerbSpot } from './kerbside';
import { laneOf, type RoadGraph, type RoadHit } from './roadGraph';

/** A parked car's middle from the road centreline, m (a sedan is 1.9 m across: 1 m clear of the lane, 0.15 m off the kerb). */
export const PARK_OFFSET = ROAD_WIDTH / 2 - 1.1;
/** Parked cars keep this far from a junction's disc, m. */
const PARK_CLEAR = 4;
/** A van pulls in to the kerb this far from the centreline (half a lane toward the kerb), m. */
export const BUS_PULL_IN = ROAD_WIDTH / 4 + 1.6;

/** A kerbside spot on the roads: where a car stands and its heading. */
export interface RoadSpot {
  x: number;
  z: number;
  /** Vehicle heading (nose along (sin h, cos h)). */
  heading: number;
}

export interface Hospital {
  /** The doors, on the pavement. */
  x: number;
  z: number;
  /** Where an ambulance pulls up (on the road, kerbside). */
  bayX: number;
  bayZ: number;
  heading: number;
}

/** Somewhere to keep clear of (landmarks, pickups, ramps), with a radius, m. */
export interface Avoid {
  x: number;
  z: number;
  r: number;
}

/** The point `offset` m right of the road's centreline beside a parking spot (pickParkingSpot's: PARK_OFFSET out). */
export function spotLane(s: RoadSpot, offset: number, out = { x: 0, z: 0 }): { x: number; z: number } {
  // Right of the heading is (−cos h, sin h): back in toward the middle by the difference.
  const back = PARK_OFFSET - offset;
  out.x = s.x + Math.cos(s.heading) * back;
  out.z = s.z - Math.sin(s.heading) * back;
  return out;
}

function clear(x: number, z: number, avoid: readonly Avoid[]): boolean {
  for (const a of avoid) if (len2(a.x - x, a.z - z) < a.r) return false;
  return true;
}

/**
 * The hospital as a door its ambulances pull out of (systems/police.ts
 * stationSpawnPoint): facing from the doors out to the kerb bay
 * (`heading` is the kerb's in the City and the door's on Low Key).
 */
export function hospitalDoor(h: Hospital): { x: number; z: number; heading: number } {
  const dx = h.bayX - h.x;
  const dz = h.bayZ - h.z;
  return { x: h.x, z: h.z, heading: dx * dx + dz * dz > 0.01 ? Math.atan2(dx, dz) : h.heading };
}

/** The map's hospital (world/lowKey.ts takeStations); on a map without one, at the police station. */
export function placeHospital(city: City): Hospital {
  const h = city.hospital;
  if (h) return { x: h.x, z: h.z, bayX: h.bayX, bayZ: h.bayZ, heading: h.heading };
  const st = city.station ?? { x: 0, z: 0, heading: 0 };
  return { x: st.x, z: st.z, bayX: st.x, bayZ: st.z, heading: st.heading };
}


/**
 * A kerbside parking spot near (x, z): a random segment within `lo`..`hi`
 * m (by its node), a random bay along it. Null if the pick lands off the
 * map or too close to something in `avoid`; callers just try again.
 */
export function pickParkingSpot(x: number, z: number, lo: number, hi: number, rand: () => number, avoid: readonly Avoid[], out: RoadSpot): RoadSpot | null {
  const a = rand() * Math.PI * 2;
  const r = lo + rand() * (hi - lo);
  return graphParking(kerbGraph(), x + Math.cos(a) * r, z + Math.sin(a) * r, x, z, lo, hi, rand, avoid, out);
}

/**
 * Where the `i`th person in a queue stands: at a serving hatch on the
 * kerb side of something at (x, z) facing `heading` (`side` m to its
 * right), then back along the pavement a pace apart, each facing the
 * hatch. Written into `out`.
 */
export function queueSpot(x: number, z: number, heading: number, side: number, i: number, out: { x: number; z: number; heading: number }): { x: number; z: number; heading: number } {
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  // Right of a vehicle heading h is (-cos h, sin h).
  const rx = -fz;
  const rz = fx;
  const back = i * 0.95;
  out.x = x + rx * side - fx * back;
  out.z = z + rz * side - fz * back;
  // The first faces the hatch; the rest the back of the one before.
  out.heading = i === 0 ? Math.atan2(-rx, -rz) : heading;
  return out;
}

/** A car park's bays: 2.6 m wide, 5 m deep, in double rows either side of 6 m aisles (as world/ground.ts paints them). */
const BAY_PITCH = 2.6;
const BAY_ROWS = 16;

export interface Bay {
  x: number;
  z: number;
  /** Nose-in, toward the aisle. */
  heading: number;
}

/**
 * Every bay of the map's car park grounds (city.carParks), its middle and
 * the way a car parked nose-in faces, as render/island/cityLotGlsl.ts
 * paints them. Rows that the painted area cuts short are left out.
 */
export function carParkBays(city: City): Bay[] {
  const out: Bay[] = [];
  for (const r of city.carParks ?? []) baysIn((r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2, (r.maxX - r.minX) / 2 - 1.5, (r.maxZ - r.minZ) / 2 - 1.5, out);
  // Not under a building that stands on the car park (a fire station's).
  return out.filter((b) => !city.obstacles.some((o) => b.x > o.minX - 1.5 && b.x < o.maxX + 1.5 && b.z > o.minZ - 3 && b.z < o.maxZ + 3));
}

/** The bays of a car park round (cx, cz), its painted area `spanX` by `spanZ` m from the middle each way. */
function baysIn(cx: number, cz: number, spanX: number, spanZ: number, out: Bay[]): void {
  for (let row = 0; row * BAY_ROWS < 2 * spanZ; row++) {
    // [bays 5][aisle 6][bays 5] from the span's edge; cars face the aisle.
    for (const [from, heading] of [
      [2.5, 0],
      [13.5, Math.PI],
    ] as const) {
      const v = row * BAY_ROWS + from;
      if (v + 2.5 > 2 * spanZ) continue;
      for (let k = 0; (k + 1) * BAY_PITCH <= 2 * spanX; k++) {
        out.push({ x: cx - spanX + (k + 0.5) * BAY_PITCH, z: cz - spanZ + v, heading });
      }
    }
  }
}

/**
 * A bay near (x, z), `lo`..`hi` m away, clear of `avoid`: one picked at
 * random among those that qualify (the caller checks it isn't taken).
 * Null if there are none.
 */
export function pickBay(bays: readonly Bay[], x: number, z: number, lo: number, hi: number, rand: () => number, avoid: readonly Avoid[]): Bay | null {
  let pick: Bay | null = null;
  let seen = 0;
  for (const b of bays) {
    if (Math.abs(b.x - x) > hi || Math.abs(b.z - z) > hi) continue;
    const d = len2(b.x - x, b.z - z);
    if (d < lo || d > hi || !clear(b.x, b.z, avoid)) continue;
    // Reservoir sampling: each qualifying bay equally likely, nothing allocated.
    if (rand() * ++seen < 1) pick = b;
  }
  return pick;
}

/**
 * Where the `i`th of a crowd stands round something at (x, z) (a busker,
 * a fight, a wreck): on rings `radius` m out and a pace further for each
 * ring after, spread round the circle (an arc of `arc` rad centred on
 * `facing`, if given), each facing the middle. Written into `out`.
 */
export function crowdSpot(x: number, z: number, radius: number, i: number, out: { x: number; z: number; heading: number }, facing = 0, arc = Math.PI * 2): { x: number; z: number; heading: number } {
  const perRing = Math.max(3, Math.floor((arc * radius) / 1.1));
  const ring = Math.floor(i / perRing);
  const k = i % perRing;
  const r = radius + ring * 0.9;
  // Fill from the middle of the arc outward, alternating sides; offset each ring by half a place.
  const step = arc / perRing;
  const side = k % 2 === 0 ? 1 : -1;
  const a = facing + side * Math.ceil(k / 2) * step + (ring % 2) * step * 0.5;
  out.x = x + Math.sin(a) * r;
  out.z = z + Math.cos(a) * r;
  out.heading = Math.atan2(x - out.x, z - out.z);
  return out;
}

const PARK_HIT: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
const PARK_KERB: KerbSpot = { lane: 0, s: 0, x: 0, z: 0, heading: 0 };

/**
 * pickParkingSpot on a map's roads: at the kerb of the street nearest
 * (px, pz), on a side picked at random, where there's room beside the lane
 * (a City-wide street: one lane each way, 15 m or more, not a causeway),
 * clear of the junctions.
 */
function graphParking(g: RoadGraph, px: number, pz: number, x: number, z: number, lo: number, hi: number, rand: () => number, avoid: readonly Avoid[], out: RoadSpot): RoadSpot | null {
  const h = g.nearest(px, pz, 40, PARK_HIT);
  const back = rand() < 0.5 ? 0 : 1;
  if (!h || h.node >= 0) return null;
  const E = g.edges[h.edge];
  // No kerb on a causeway (or a deck): nobody parks on a bridge.
  if (E.width < 15 || E.lanes !== 1 || E.oneway !== 0 || E.deck || E.kind === 'causeway') return null;
  const lane = laneOf(h.edge, back);
  if (!g.drivable(lane)) return null;
  const s = back === 0 ? h.s : E.length - h.s;
  if (s < g.laneStart(lane) + PARK_CLEAR || s > g.laneEnd(lane) - PARK_CLEAR) return null;
  // The grid's PARK_OFFSET from the middle, as far in from this road's kerb.
  const k = kerbPose(g, lane, s, PARK_OFFSET - ROAD_WIDTH / 2, PARK_KERB);
  if (!clear(k.x, k.z, avoid)) return null;
  const d = len2(k.x - x, k.z - z);
  if (d < lo || d > hi) return null;
  out.x = k.x;
  out.z = k.z;
  out.heading = k.heading;
  return out;
}

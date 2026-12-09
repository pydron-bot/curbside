/**
 * A map file's city: its lots with a `style` as the City's buildings
 * (world/city.ts Building: the shapes cityMesh.ts, buildingPlans.ts, the
 * roster, the breaches and the neon read), and its city grounds (`paved`,
 * `park`, `plaza`, `carpark`, `waste`) as the ground shader's zones. Pure
 * data, no three.js.
 */
import type { Building, Rect } from './city';
import { DISTRICTS, DISTRICT_STYLES, PAVINGS, type District } from './districts';
import type { IslandField } from './islandField';
import { SIDEWALK_W, landKind, type GroundShape, type Lot, type LowKeyIsland } from './lowKey';
import { URBAN_GROUNDS } from './mapFile';
import { keyedStream } from './random';
import type { RoadGraph, RoadHit } from './roadGraph';

/** A face within this of its road's sidewalk is a street front (buildingPlans.ts's STREET_GAP). */
const STREET_GAP = 2;
/** Facing (vehicle convention) of each side (cityMesh's: 0 −z, 1 +x, 2 +z, 3 −x). */
const SIDE_OUT: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/** Is this lot a city building (drawn by cityMesh.ts in its district's look)? */
export const isCityLot = (l: Lot): boolean => l.style !== undefined;

/** The side (0 −z, 1 +x, 2 +z, 3 −x) a quarter-turned lot faces. */
export function sideOf(rot: number): number {
  const q = ((Math.round(rot / (Math.PI / 2)) % 4) + 4) % 4;
  // rot 0 faces +z, a quarter turn +x, a half −z, three quarters −x.
  return [2, 1, 0, 3][q];
}

/** A lot's footprint on the ground (a quarter turn swaps its frontage and depth). */
export function lotRect(l: Lot): Rect {
  const odd = Math.abs(Math.sin(l.rot)) > 0.5;
  const hx = (odd ? l.d : l.w) / 2;
  const hz = (odd ? l.w : l.d) / 2;
  return { minX: l.x - hx, minZ: l.z - hz, maxX: l.x + hx, maxZ: l.z + hz };
}

/** The island's city lots as buildings, in lot order. */
export function cityBuildings(island: LowKeyIsland): Building[] {
  const out: Building[] = [];
  const hit: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
  for (const l of island.lots) {
    if (!isCityLot(l)) continue;
    const b: Building = { ...lotRect(l), height: l.h, tint: l.seed, district: l.style! };
    if (l.kind === 'police' || l.kind === 'hospital') {
      b.civic = l.kind;
      b.front = sideOf(l.rot);
    }
    b.street = streetSides(island.graph, b, hit);
    // A stair hut or plant box on most roofs (the generator's odds), from the building's own stream.
    const rand = keyedStream(island.seed, 0x40b0, Math.round(b.minX * 16), Math.round(b.minZ * 16));
    const w = b.maxX - b.minX;
    const d = b.maxZ - b.minZ;
    if (!b.civic && w > 8 && d > 8 && rand() < 0.6) {
      const bw = 2 + rand() * 3;
      const bd = 2 + rand() * 3;
      const ox = b.minX + 1 + rand() * (w - bw - 2);
      const oz = b.minZ + 1 + rand() * (d - bd - 2);
      b.roofBox = { minX: ox, minZ: oz, maxX: ox + bw, maxZ: oz + bd, height: 0.8 + rand() * 1.4 };
    }
    out.push(b);
  }
  return out;
}

/** Which faces front a street (bit per side): within STREET_GAP of the nearest road's sidewalk, with the road in front. */
function streetSides(g: RoadGraph, b: Rect, hit: RoadHit): number {
  let bits = 0;
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  for (let side = 0; side < 4; side++) {
    const [ox, oz] = SIDE_OUT[side];
    const mx = ox > 0 ? b.maxX : ox < 0 ? b.minX : cx;
    const mz = oz > 0 ? b.maxZ : oz < 0 ? b.minZ : cz;
    const h = g.nearest(mx + ox, mz + oz, 40, hit);
    if (!h || h.node >= 0) continue;
    const kerb = g.edges[h.edge].width / 2 + SIDEWALK_W;
    if (h.dist + 1 - kerb > STREET_GAP) continue;
    // The road is out in front, not behind the building.
    const back = g.nearest(mx - ox, mz - oz, 40, { ...hit });
    if (back && back.edge === h.edge && back.dist < h.dist) continue;
    bits |= 1 << side;
  }
  return bits;
}

/** The city grounds' zone table: per shape (by index), what it is and the frame its pattern is laid out in. */
export interface UrbanZone {
  /** URBAN_GROUNDS index (0 paved … 4 waste), the ground shader's lot kind. */
  kind: number;
  /** Middle and half sizes of its bounding box, m. */
  cx: number;
  cz: number;
  hx: number;
  hz: number;
  /** An axis-aligned rectangle (its edge is exact, not the field's 2 m cells). */
  rect: boolean;
  /** 0..1, for variety (a park's court, a waste lot's slab). */
  seed: number;
}

/** The ground shader's zones, by shape index (shapes that aren't city grounds read as kind −1). */
export function urbanZones(shapes: readonly GroundShape[], seed: number): UrbanZone[] {
  return shapes.map((s, i) => {
    const kind = URBAN_GROUNDS.indexOf(s.kind as (typeof URBAN_GROUNDS)[number]);
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let k = 0; k < s.poly.length; k += 2) {
      minX = Math.min(minX, s.poly[k]);
      maxX = Math.max(maxX, s.poly[k]);
      minZ = Math.min(minZ, s.poly[k + 1]);
      maxZ = Math.max(maxZ, s.poly[k + 1]);
    }
    let rect = s.poly.length === 8;
    for (let k = 0; rect && k < 8; k += 2) rect = (s.poly[k] === minX || s.poly[k] === maxX) && (s.poly[k + 1] === minZ || s.poly[k + 1] === maxZ);
    return { kind: landKind(s.kind) && s.kind !== 'land' ? kind : -1, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, hx: (maxX - minX) / 2, hz: (maxZ - minZ) / 2, rect, seed: keyedStream(seed, 0x2077, i, kind)() };
  });
}

/**
 * Per field cell (RGBA bytes): the zone on top (shape index + 1, 0 none), the
 * paving of the area there (districts.ts PAVINGS index, for the yards and
 * the sidewalks), and a random byte.
 */
export function urbanCells(field: IslandField, styleAt: (x: number, z: number) => District): Uint8Array {
  const n = field.cols * field.rows;
  const out = new Uint8Array(n * 4);
  const urban = field.urban;
  for (let r = 0; r < field.rows; r++) {
    for (let c = 0; c < field.cols; c++) {
      const i = r * field.cols + c;
      const x = field.minX + (c + 0.5) * field.cell;
      const z = field.minZ + (r + 0.5) * field.cell;
      out[i * 4] = urban ? urban[i] : 0;
      out[i * 4 + 1] = PAVINGS.indexOf(DISTRICT_STYLES[styleAt(x, z)].paving);
      out[i * 4 + 2] = DISTRICTS.indexOf(styleAt(x, z));
      out[i * 4 + 3] = 0;
    }
  }
  return out;
}

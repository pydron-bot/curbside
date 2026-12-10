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
import type { RoadGraph } from './roadGraph';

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
  const roads = new RoadLines(island.graph);
  for (const l of island.lots) {
    if (!isCityLot(l)) continue;
    const b: Building = { ...lotRect(l), height: l.h, tint: l.seed, district: l.style! };
    if (l.kind === 'police' || l.kind === 'hospital') {
      b.civic = l.kind;
      b.front = sideOf(l.rot);
    }
    b.street = streetSides(roads, b);
    // A stair hut or plant box on most roofs: the file's (the City's are the grid generator's), or the generator's odds
    // from the building's own stream.
    const rand = keyedStream(island.seed, 0x40b0, Math.round(b.minX * 16), Math.round(b.minZ * 16));
    const w = b.maxX - b.minX;
    const d = b.maxZ - b.minZ;
    const box = l.box;
    if (box && !b.civic) {
      if (box.length === 5 && box[0] >= 0 && box[1] >= 0 && box[0] + box[2] <= w && box[1] + box[3] <= d) {
        const ox = b.minX + box[0];
        const oz = b.minZ + box[1];
        b.roofBox = { minX: ox, minZ: oz, maxX: ox + box[2], maxZ: oz + box[3], height: box[4] };
      }
    } else if (!b.civic && w > 8 && d > 8 && rand() < 0.6) {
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

/**
 * Which faces front a street (bit per side): the grid City's rule, a face
 * within STREET_GAP of the sidewalk's back edge of the road running along it
 * in front (a centreline parallel to the face, which the face's middle
 * looks straight out at).
 */
function streetSides(roads: RoadLines, b: Rect): number {
  let bits = 0;
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  for (let side = 0; side < 4; side++) {
    const [ox, oz] = SIDE_OUT[side];
    const mx = ox > 0 ? b.maxX : ox < 0 ? b.minX : cx;
    const mz = oz > 0 ? b.maxZ : oz < 0 ? b.minZ : cz;
    if (roads.ahead(mx, mz, ox, oz) < STREET_GAP) bits |= 1 << side;
  }
  return bits;
}

/** The roads' centrelines as straight pieces, bucketed for streetSides. */
class RoadLines {
  private readonly cells = new Map<number, number[]>();
  /** Per piece: ax, az, bx, bz, the sidewalk's back edge from the centreline. */
  private readonly pieces: number[] = [];
  private static readonly CELL = 32;

  constructor(g: RoadGraph) {
    g.edges.forEach((E, e) => {
      if (E.deck || E.kind === 'causeway') return;
      const back = E.width / 2 + SIDEWALK_W;
      // A straight road from node to node (exact); a curved one by its samples.
      const pts = g.specs[e].via?.length ? Array.from(E.xs, (x, i) => [x, E.zs[i]]) : [[g.nodes[E.a].x, g.nodes[E.a].z], [g.nodes[E.b].x, g.nodes[E.b].z]];
      for (let i = 0; i + 1 < pts.length; i++) this.add(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], back);
    });
  }

  private add(ax: number, az: number, bx: number, bz: number, back: number): void {
    const k = this.pieces.length / 5;
    this.pieces.push(ax, az, bx, bz, back);
    const C = RoadLines.CELL;
    for (let x = Math.floor(Math.min(ax, bx) / C) - 1; x <= Math.floor(Math.max(ax, bx) / C) + 1; x++) {
      for (let z = Math.floor(Math.min(az, bz) / C) - 1; z <= Math.floor(Math.max(az, bz) / C) + 1; z++) {
        const key = x * 100003 + z;
        const list = this.cells.get(key);
        if (list) list.push(k);
        else this.cells.set(key, [k]);
      }
    }
  }

  /** How far past its sidewalk's back edge the road straight out from (x, z) along (ox, oz) is, m (Infinity: none within reach). */
  ahead(x: number, z: number, ox: number, oz: number): number {
    const C = RoadLines.CELL;
    let best = Infinity;
    for (const k of this.cells.get(Math.floor(x / C) * 100003 + Math.floor(z / C)) ?? []) {
      const p = this.pieces;
      const ax = p[k * 5], az = p[k * 5 + 1], bx = p[k * 5 + 2], bz = p[k * 5 + 3];
      const dx = bx - ax, dz = bz - az;
      const len = Math.hypot(dx, dz);
      // Parallel to the face (across the way out), and alongside it.
      if (len < 1e-6 || Math.abs((dx * ox + dz * oz) / len) > 0.2) continue;
      const t = ((x - ax) * dx + (z - az) * dz) / (len * len);
      if (t < 0 || t > 1) continue;
      const out = (ax - x) * ox + (az - z) * oz;
      if (out > 0) best = Math.min(best, out - p[k * 5 + 4]);
    }
    return best;
  }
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
  /** 0..1, for variety (a park's court, a waste lot's slab): the shape's own, or seeded. */
  seed: number;
  /** A plaza's fountain (world/parkWater.ts), from its middle, m: its basin is drawn there; null, plain paving. */
  fountain: [dx: number, dz: number] | null;
}

/** The ground shader's zones, by shape index (shapes that aren't city grounds read as kind −1); `fountains` by the shape they stand in. */
export function urbanZones(shapes: readonly GroundShape[], seed: number, fountains: readonly { x: number; z: number; surface: number }[] = []): UrbanZone[] {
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
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const f = s.kind === 'plaza' ? fountains.find((q) => q.surface === i) : undefined;
    return {
      kind: landKind(s.kind) && s.kind !== 'land' ? kind : -1,
      cx,
      cz,
      hx: (maxX - minX) / 2,
      hz: (maxZ - minZ) / 2,
      rect,
      seed: s.seed ?? keyedStream(seed, 0x2077, i, kind)(),
      fountain: f ? [f.x - cx, f.z - cz] : null,
    };
  });
}

/**
 * Per field cell (RGBA bytes): the zone on top (shape index + 1, 0 none), the
 * paving of the area there (districts.ts PAVINGS index, for the yards and
 * the sidewalks), its district (DISTRICTS index), and 1 where the paving
 * covers the whole cell (`paved`, pavedCells), so the ground needn't draw it.
 */
export function urbanCells(field: IslandField, styleAt: (x: number, z: number) => District, paved: Uint8Array | null = null): Uint8Array {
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
      out[i * 4 + 3] = paved ? paved[i] : 0;
    }
  }
  return out;
}

/**
 * The field's cells the road paving (render/island/islandPaving.ts) covers
 * whole: inside a road's ribbon and its sidewalks (none on a causeway),
 * clear of its ends, or well inside a junction. Conservative: a cell it
 * misses is only drawn twice.
 */
export function pavedCells(field: IslandField, g: RoadGraph): Uint8Array {
  const out = new Uint8Array(field.cols * field.rows);
  const cell = field.cell;
  // A cell is covered when its middle is this far inside the paving's edge.
  const slack = cell * Math.SQRT1_2 + 0.1;
  const mark = (x0: number, z0: number, x1: number, z1: number, inside: (x: number, z: number) => boolean) => {
    const c0 = Math.max(0, Math.floor((x0 - field.minX) / cell));
    const c1 = Math.min(field.cols - 1, Math.floor((x1 - field.minX) / cell));
    const r0 = Math.max(0, Math.floor((z0 - field.minZ) / cell));
    const r1 = Math.min(field.rows - 1, Math.floor((z1 - field.minZ) / cell));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (out[r * field.cols + c]) continue;
        if (inside(field.minX + (c + 0.5) * cell, field.minZ + (r + 0.5) * cell)) out[r * field.cols + c] = 1;
      }
    }
  };
  g.edges.forEach((E) => {
    if (E.deck) return;
    const half = E.width / 2 + (E.kind === 'causeway' ? 0 : SIDEWALK_W) - slack;
    const lo = g.nodes[E.a].radius + 4;
    const hi = E.length - g.nodes[E.b].radius - 4;
    if (half <= 0 || hi <= lo) return;
    // Segment by segment along the centreline's samples.
    for (let i = 0; i + 1 < E.xs.length; i++) {
      if (E.cum[i + 1] < lo || E.cum[i] > hi) continue;
      const ax = E.xs[i], az = E.zs[i], bx = E.xs[i + 1], bz = E.zs[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-6) continue;
      const tx = (bx - ax) / len, tz = (bz - az) / len;
      const s0 = Math.max(0, lo - E.cum[i]), s1 = Math.min(len, hi - E.cum[i]);
      mark(Math.min(ax, bx) - half, Math.min(az, bz) - half, Math.max(ax, bx) + half, Math.max(az, bz) + half, (x, z) => {
        const along = (x - ax) * tx + (z - az) * tz;
        return along >= s0 && along <= s1 && Math.abs((z - az) * tx - (x - ax) * tz) <= half;
      });
    }
  });
  g.nodes.forEach((N) => {
    if (N.radius <= 0 || N.edges.some((e) => g.edges[e].deck)) return;
    const r = Math.min(...N.edges.map((e) => g.edges[e].width / 2)) * 0.7 - slack;
    if (r > 0) mark(N.x - r, N.z - r, N.x + r, N.z + r, (x, z) => Math.hypot(x - N.x, z - N.z) <= r);
  });
  return out;
}

/** The `carpark` grounds that are rectangles along x and z (as the ground paints their bays: urbanZones' `rect`). */
export function carParkRects(shapes: readonly GroundShape[]): Rect[] {
  const out: Rect[] = [];
  for (const s of shapes) {
    if (s.kind !== 'carpark' || s.poly.length !== 8) continue;
    const xs = [s.poly[0], s.poly[2], s.poly[4], s.poly[6]];
    const zs = [s.poly[1], s.poly[3], s.poly[5], s.poly[7]];
    const r = { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
    if (xs.every((x) => x === r.minX || x === r.maxX) && zs.every((z) => z === r.minZ || z === r.maxZ)) out.push(r);
  }
  return out;
}

/** The city ground on top at (x, z) (the field's cell: `paved`, `park`…), or null off the city's grounds. */
export function groundKindAt(field: IslandField, shapes: readonly GroundShape[], x: number, z: number): GroundShape['kind'] | null {
  const u = field.urban;
  if (!u) return null;
  const c = Math.floor((x - field.minX) / field.cell);
  const r = Math.floor((z - field.minZ) / field.cell);
  if (c < 0 || r < 0 || c >= field.cols || r >= field.rows) return null;
  const k = u[r * field.cols + c];
  return k > 0 ? shapes[k - 1].kind : null;
}

/** Bounding boxes of the grounds of a kind, for nearGround. */
export function groundBoxes(shapes: readonly GroundShape[], kind: GroundShape['kind']): Rect[] {
  return shapes
    .filter((s) => s.kind === kind)
    .map((s) => {
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (let i = 0; i < s.poly.length; i += 2) {
        minX = Math.min(minX, s.poly[i]);
        maxX = Math.max(maxX, s.poly[i]);
        minZ = Math.min(minZ, s.poly[i + 1]);
        maxZ = Math.max(maxZ, s.poly[i + 1]);
      }
      return { minX, minZ, maxX, maxZ };
    });
}

/** Is (x, z) within `r` of one of these boxes (in one counts)? */
export function nearGround(boxes: readonly Rect[], x: number, z: number, r: number): boolean {
  for (const b of boxes) {
    const dx = Math.max(b.minX - x, 0, x - b.maxX);
    const dz = Math.max(b.minZ - z, 0, z - b.maxZ);
    if (dx * dx + dz * dz <= r * r) return true;
  }
  return false;
}

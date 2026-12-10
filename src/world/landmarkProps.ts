/**
 * The landmarks as props.glb models: a spray-booth shell over each Pay 'n'
 * Spray bay and the export garage over the docks' bay (both open toward the
 * road, walls solid), the POLICE sign on the station's wall, the firehouse
 * on its lot (world/landmarks.ts placeFireStation), the roller door
 * over the safehouse, a payphone at each mission phone, a chequered gantry
 * over every race's first straight with jersey barriers and cones beside it,
 * and the ramp and kicker models on the stunt ramps. Pure data, derived from
 * the same placements the rules use (world/landmarks.ts, game/modes/places.ts,
 * game/modes/races.ts, world/ramps.ts), so model, glow and rule agree.
 */
import { ROAD_WIDTH, type Rect } from './city';
import { SIDEWALK_W } from './lowKey';
import type { Pose, RoadGraph, RoadHit } from './roadGraph';
import { type SprayShop } from './landmarks';
import type { Knockable } from './streetProps';

export interface LandmarkProp {
  kind: string;
  x: number;
  z: number;
  y: number;
  heading: number;
  /** Scale across (model x), up, along (model z). */
  sx: number;
  sy: number;
  sz: number;
}

export interface Landmarks {
  props: LandmarkProp[];
  solids: Rect[];
  /** Cones a car scatters (prop = index into props). */
  knockables: Knockable[];
  /** Places the street furniture keeps clear of. */
  avoid: Array<{ x: number; z: number; r: number }>;
}

/** The spray booth's walls in its own frame (mouth at -z), thickened so nothing fast slips through, m. */
export const BOOTH_WALLS: readonly Rect[] = [
  { minX: -3.15, minZ: -4.5, maxX: -2.7, maxZ: 4.65 },
  { minX: 2.7, minZ: -4.5, maxX: 3.15, maxZ: 4.65 },
  { minX: -3.15, minZ: 4.2, maxX: 3.15, maxZ: 4.65 },
];
const EXPORT_WALLS: readonly Rect[] = [
  { minX: -3.65, minZ: -5, maxX: -3.15, maxZ: 5.15 },
  { minX: 3.15, minZ: -5, maxX: 3.65, maxZ: 5.15 },
  { minX: -3.65, minZ: 4.65, maxX: 3.65, maxZ: 5.15 },
];
/** The gantry spans the road: its pillars stand on the kerb lines either side, m from the middle. */
const GANTRY_HALF_SPAN = ROAD_WIDTH / 2 + 0.6;
/** The model's pillars are 8.6 m from its middle (built to span the road, so drawn at 1:1). */
const GANTRY_MODEL_HALF = 8.6;
/** Down the race's first leg from the start crossing, clear of the junction, its signals and lamps, m. */
const GANTRY_ALONG = 21;

type Kit = Landmarks & {
  put(kind: string, x: number, z: number, heading: number, sx?: number, sy?: number, sz?: number, y?: number): number;
  /** A rect in a prop's own frame (x across, z along its heading), turned into the world (headings are quarter turns). */
  solid(x: number, z: number, heading: number, r: Rect): void;
};

function landmarkKit(): Kit {
  const props: LandmarkProp[] = [];
  const solids: Rect[] = [];
  return {
    props,
    solids,
    knockables: [],
    avoid: [],
    put: (kind, x, z, heading, sx = 1, sy = 1, sz = 1, y = 0) => props.push({ kind, x, z, y, heading, sx, sy, sz }) - 1,
    solid(x, z, heading, r) {
      const s = Math.round(Math.sin(heading));
      const c = Math.round(Math.cos(heading));
      // Local (lx, lz) → world (x + lx·c + lz·s, z - lx·s + lz·c).
      const ax = x + r.minX * c + r.minZ * s;
      const az = z - r.minX * s + r.minZ * c;
      const bx = x + r.maxX * c + r.maxZ * s;
      const bz = z - r.maxX * s + r.maxZ * c;
      solids.push({ minX: Math.min(ax, bx), minZ: Math.min(az, bz), maxX: Math.max(ax, bx), maxZ: Math.max(az, bz) });
    },
  };
}

/** A payphone a step back from the pavement path, facing the road (people walk past in front). */
function payphone(kit: Kit, px: number, pz: number, at: { inX: number; inZ: number; heading: number }): void {
  const x = px + at.inX * 1.1;
  const z = pz + at.inZ * 1.1;
  kit.put('payphone', x, z, at.heading);
  kit.solid(x, z, at.heading, { minX: -0.3, minZ: -0.22, maxX: 0.3, maxZ: 0.2 });
  kit.avoid.push({ x, z, r: 1.6 });
}

/** A race's start gantry over a road `half` m kerb to middle, its pavements `walk` m wide: pillars, barriers and cones. */
function gantry(kit: Kit, r: { x: number; z: number; heading: number }, half: number, walk: number): void {
  const { put, solid, avoid, knockables } = kit;
  const span = GANTRY_HALF_SPAN - ROAD_WIDTH / 2 + half;
  const fx = Math.sin(r.heading);
  const fz = Math.cos(r.heading);
  const ax = fz; // across the road (the gantry's own x)
  const az = -fx;
  const gx = r.x + fx * GANTRY_ALONG;
  const gz = r.z + fz * GANTRY_ALONG;
  put('start_gantry', gx, gz, r.heading, span / GANTRY_MODEL_HALF);
  for (let side = -1; side <= 1; side += 2) {
    const px = gx + ax * span * side;
    const pz = gz + az * span * side;
    solid(px, pz, 0, { minX: -0.3, minZ: -0.3, maxX: 0.3, maxZ: 0.3 });
    avoid.push({ x: px, z: pz, r: 2.5 });
    // A jersey barrier on the pavement just past each pillar, along the road.
    const off = half + walk - 0.6;
    const bx = r.x + fx * (GANTRY_ALONG + 4) + ax * off * side;
    const bz = r.z + fz * (GANTRY_ALONG + 4) + az * off * side;
    put('road_barrier_long', bx, bz, r.heading + Math.PI / 2);
    solid(bx, bz, r.heading + Math.PI / 2, { minX: -2, minZ: -0.3, maxX: 2, maxZ: 0.3 });
    avoid.push({ x: bx, z: bz, r: 2.6 });
    // Cones along the kerb before the gantry.
    for (let k = 0; k < 3; k++) {
      const along = GANTRY_ALONG - 3 - k * 2.2;
      const cx = r.x + fx * along + ax * (half - 0.4) * side;
      const cz = r.z + fz * along + az * (half - 0.4) * side;
      const i = put('traffic_cone', cx, cz, 0);
      knockables.push({ prop: i, x: cx, z: cz, radius: 0.3 });
    }
  }
}

export interface MapLandmarkInput {
  graph: RoadGraph;
  /** What a door or a phone backs onto (the lots' footprints). */
  walls: readonly Rect[];
  docks: SprayShop | null;
  safehouse: { x: number; z: number } | null;
  payphones: ReadonlyArray<{ x: number; z: number }>;
  raceStarts: ReadonlyArray<{ x: number; z: number; heading: number }>;
}

/**
 * A map's landmarks (on a road graph; the station, the firehouse, the spray
 * shops and the ramps are islandDressing.ts's and islandExtras.ts's): the
 * export bay, the safehouse door on the wall behind its spot, the payphones
 * and the races' start gantries, each faced to its nearest road.
 */
export function placeMapLandmarks(input: MapLandmarkInput): Landmarks {
  const kit = landmarkKit();
  const g = input.graph;
  const hit: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
  const pose: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  /** From a spot: the unit step away from the nearest road, and the heading that faces it. */
  const away = (x: number, z: number) => {
    const h = g.nearest(x, z, 60, hit);
    let dx = 0;
    let dz = 1;
    if (h && h.node < 0) {
      const p = g.centre(h.edge, h.s, pose);
      const side = h.lateral >= 0 ? 1 : -1;
      dx = -p.tz * side;
      dz = p.tx * side;
    } else if (h) {
      const n = g.nodes[h.node];
      const l = Math.hypot(x - n.x, z - n.z) || 1;
      dx = (x - n.x) / l;
      dz = (z - n.z) / l;
    }
    return { inX: dx, inZ: dz, heading: Math.atan2(-dx, -dz) };
  };
  const d = input.docks;
  if (d) {
    kit.put('export_bay', d.x, d.z, d.heading);
    for (const w of EXPORT_WALLS) kit.solid(d.x, d.z, d.heading, w);
  }
  const home = input.safehouse;
  if (home) {
    const a = away(home.x, home.z);
    const t = wallAhead(input.walls, home.x, home.z, a.inX, a.inZ, SIDEWALK_W + 2) ?? SIDEWALK_W / 2;
    kit.put('safehouse_door', home.x + a.inX * t, home.z + a.inZ * t, a.heading);
  }
  for (const p of input.payphones) payphone(kit, p.x, p.z, away(p.x, p.z));
  for (const r of input.raceStarts) {
    const h = g.nearest(r.x, r.z, 40, hit);
    gantry(kit, r, h ? (h.node >= 0 ? g.nodes[h.node].radius : g.edges[h.edge].width / 2) : ROAD_WIDTH / 2, SIDEWALK_W);
  }
  return kit;
}

/** How far from (x, z) along unit (dx, dz) the first of `walls` starts, within `reach` m (null: none). */
function wallAhead(walls: readonly Rect[], x: number, z: number, dx: number, dz: number, reach: number): number | null {
  let best: number | null = null;
  for (const w of walls) {
    // Slab test: where the ray enters the rect.
    let t0 = 0;
    let t1 = reach;
    for (const [o, v, lo, hi] of [
      [x, dx, w.minX, w.maxX],
      [z, dz, w.minZ, w.maxZ],
    ]) {
      if (Math.abs(v) < 1e-9) {
        if (o < lo || o > hi) t0 = Infinity;
        continue;
      }
      const a = (lo - o) / v;
      const b = (hi - o) / v;
      t0 = Math.max(t0, Math.min(a, b));
      t1 = Math.min(t1, Math.max(a, b));
    }
    if (t0 <= t1 && (best === null || t0 < best)) best = t0;
  }
  return best;
}

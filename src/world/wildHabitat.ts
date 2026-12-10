/**
 * Where Northridge's animals live (systems/wildlife.ts): the country's
 * ground under a point as a habitat (forest, open woods, meadow, a lawn, a
 * gravel or dirt yard; a road; the town's streets), the nearest road for a
 * crossing, and the bins and perches among the map's props. Pure: no
 * three.js.
 */
import { RURAL, ruralAt, type IslandField } from './islandField';
import type { RoadGraph, RoadHit, Pose } from './roadGraph';
import { HABITAT, type Habitat, type RoadNear, type WildSpots } from '../systems/wildlife';

/** Props that draw raccoons and bears (bins), and that an owl perches on (posts and rails). */
export const BIN_KINDS: ReadonlySet<string> = new Set(['bear_bin', 'trash_bin', 'dumpster', 'recycling_bin', 'trash_bags']);
export const PERCH_KINDS: ReadonlySet<string> = new Set(['split_rail_fence', 'mailbox_rural', 'mailbox_row', 'wood_sign', 'deer_sign', 'guard_rail', 'stump', 'stump_cut', 'picnic_table']);

/** The country's ground codes (RURAL) as habitats. */
const OF_RURAL: readonly Habitat[] = [HABITAT.forest, HABITAT.woods, HABITAT.meadow, HABITAT.yard, HABITAT.yard, HABITAT.lawn, HABITAT.none, HABITAT.none];

export interface HabitatSampler {
  habitat(x: number, z: number): Habitat;
  road(x: number, z: number, reach: number, out: RoadNear): boolean;
}

/**
 * The habitat and road queries over a map's road graph and field.
 * `townAt(x, z)` is the town's share there (countryWalkers: 1 in town, ~0
 * out in the country); null on a map without one.
 */
export function habitatSampler(graph: RoadGraph, field: IslandField, townAt: ((x: number, z: number) => number) | null): HabitatSampler {
  const hit: RoadHit = { edge: -1, s: 0, lateral: 0, dist: 0, node: -1 };
  const pose: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  return {
    habitat(x, z) {
      if (graph.nearest(x, z, 9, hit) && hit.dist <= graph.edges[hit.edge].width / 2) return HABITAT.road;
      if (townAt && townAt(x, z) >= 0.5) return HABITAT.town;
      const code = ruralAt(field, x, z);
      return code < 0 || code > RURAL.gorge ? HABITAT.none : OF_RURAL[code];
    },
    road(x, z, reach, out) {
      // Roads on decks (the gorge bridge) don't count: nothing crosses up there.
      if (!graph.nearest(x, z, reach, hit)) return false;
      const E = graph.edges[hit.edge];
      if (E.deck) return false;
      graph.centre(hit.edge, hit.s, pose);
      out.x = pose.x;
      out.z = pose.z;
      const dx = x - pose.x;
      const dz = z - pose.z;
      const d = Math.hypot(dx, dz);
      // The side it's on (at the centreline itself, either: the right).
      out.nx = d > 0.05 ? dx / d : pose.tz;
      out.nz = d > 0.05 ? dz / d : -pose.tx;
      out.half = E.width / 2;
      out.dist = d;
      out.quiet = E.kind === 'gravel' || E.kind === 'dirt';
      return true;
    },
  };
}

/** The map's bins and perches as x, z pairs. */
export function wildSpots(props: readonly { kind: string; x: number; z: number }[]): WildSpots {
  const bins: number[] = [];
  const perches: number[] = [];
  for (const p of props) {
    if (BIN_KINDS.has(p.kind)) bins.push(p.x, p.z);
    else if (PERCH_KINDS.has(p.kind)) perches.push(p.x, p.z);
  }
  return { bins: new Float32Array(bins), perches: new Float32Array(perches) };
}

/** A crow flock settles on open ground: the verge this far out from a road's edge, m. */
const VERGE_OUT = 3;

/**
 * Northridge's crows (the pigeons' flocks drawn from crow.glb) settle on
 * open ground: a meadow, a lawn, a yard, or the verge of the road nearest
 * the point; in town, where `town` (the map's own pigeon spots: sidewalks,
 * car parks) says. Never under the forest's crowns.
 */
export function crowSpots(
  s: HabitatSampler,
  town: ((x: number, z: number) => { x: number; z: number; open: boolean; alongX: boolean; y?: number } | null) | null,
): (x: number, z: number) => { x: number; z: number; open: boolean; alongX: boolean } | null {
  const road: RoadNear = { x: 0, z: 0, nx: 0, nz: 0, half: 0, dist: 0, quiet: false };
  const open = (h: Habitat) => h === HABITAT.meadow || h === HABITAT.lawn || h === HABITAT.yard;
  return (x, z) => {
    const h = s.habitat(x, z);
    if (h === HABITAT.town) return town?.(x, z) ?? null;
    if (open(h)) return { x, z, open: true, alongX: false };
    if (!s.road(x, z, 40, road)) return null;
    const out = road.half + VERGE_OUT;
    const vx = road.x + road.nx * out;
    const vz = road.z + road.nz * out;
    return open(s.habitat(vx, vz)) ? { x: vx, z: vz, open: false, alongX: Math.abs(road.nz) > Math.abs(road.nx) } : null;
  };
}

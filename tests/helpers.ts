import { mulberry32 } from '../src/world/random';
import { activeWalks, newPed, resumeWalking, type PedAgent } from '../src/systems/crowd';

export const random = (seed: number) => mulberry32(seed);

/** A City race's checkpoints as grid crossings (they're written in metres, on the crossings). */
export const raceNodes = (r: { points: ReadonlyArray<readonly [number, number]> }): Array<[number, number]> => r.points.map(([x, z]) => [x / 64, z / 64]);

/** The way a leg along one grid road runs (0 N, 1 E, 2 S, 3 W: world/roads.ts Dir). */
export const legDir = (a: readonly [number, number], b: readonly [number, number]): 0 | 1 | 2 | 3 => (b[0] > a[0] ? 1 : b[0] < a[0] ? 3 : b[1] > a[1] ? 2 : 0);

/** The City's streets run every 64 m, 16 m wide, a lane each way 4 m off the middle (its map file, as the grid laid them). */
export const CITY_BLOCK = 64;
const STEP: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/** A point on the City's right-hand lane travelling `d` (0 N, 1 E, 2 S, 3 W), `along` m past crossing (ix, iz). */
export function cityLane(ix: number, iz: number, d: 0 | 1 | 2 | 3, along: number, out = { x: 0, z: 0 }): { x: number; z: number } {
  const [vx, vz] = STEP[d];
  out.x = ix * CITY_BLOCK + vx * along - vz * 4;
  out.z = iz * CITY_BLOCK + vz * along + vx * 4;
  return out;
}

/** The heading (nose along (sin h, cos h)) of travel `d`. */
export const cityHeading = (d: 0 | 1 | 2 | 3): number => Math.atan2(STEP[d][0], STEP[d][1]);

/**
 * The City's pavement corner `c` (0 NW, 1 NE, 2 SE, 3 SW) of the block
 * whose north-west corner is crossing (bx − 8, bz − 8): the middle of its
 * 3 m pavements (the grid's block corners, 9.5 m in from the crossings).
 */
export function cityCorner(bx: number, bz: number, c: number, out = { x: 0, z: 0 }): { x: number; z: number } {
  const k = c & 3;
  const x0 = (bx - 8) * CITY_BLOCK;
  const z0 = (bz - 8) * CITY_BLOCK;
  out.x = k === 1 || k === 2 ? x0 + CITY_BLOCK - 9.5 : x0 + 9.5;
  out.z = k >= 2 ? z0 + CITY_BLOCK - 9.5 : z0 + 9.5;
  return out;
}

/**
 * Someone on foot on the City's pavement round block (bx, bz): `t` of the
 * way along its edge `edge` from that corner, walking the nearest sidewalk
 * once there are sidewalks (theCity()).
 */
export function pedOnBlock(bx: number, bz: number, edge: number, t: number, rand: () => number): PedAgent {
  const a = cityCorner(bx, bz, edge);
  const b = cityCorner(bx, bz, edge + 1);
  const p = newPed(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, rand);
  if (activeWalks()) resumeWalking(p);
  return p;
}

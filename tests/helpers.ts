import { mulberry32 } from '../src/world/random';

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

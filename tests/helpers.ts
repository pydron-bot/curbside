import { mulberry32 } from '../src/world/random';

export const random = (seed: number) => mulberry32(seed);

/** A City race's checkpoints as grid crossings (they're written in metres, on the crossings). */
export const raceNodes = (r: { points: ReadonlyArray<readonly [number, number]> }): Array<[number, number]> => r.points.map(([x, z]) => [x / 64, z / 64]);

/** The way a leg along one grid road runs (0 N, 1 E, 2 S, 3 W: world/roads.ts Dir). */
export const legDir = (a: readonly [number, number], b: readonly [number, number]): 0 | 1 | 2 | 3 => (b[0] > a[0] ? 1 : b[0] < a[0] ? 3 : b[1] > a[1] ? 2 : 0);

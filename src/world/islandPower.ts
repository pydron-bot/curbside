/**
 * Low Key's power lines: wooden poles down the other side of each street
 * from its lamps (lowKey.ts puts the lamps on side e % 2 ? −1 : +1), three
 * wires slung pole to pole. The poles are street props (`power_pole`, a box
 * stand-in until props.glb has one, docs/BLENDER_TODO.md §16); the wires are
 * drawn in code (render/island/powerLines.ts). Pure.
 */
import type { Rect } from './city';
import type { LowKeyIsland } from './lowKey';
import type { StreetProp } from './streetProps';

/** Pole spacing along a street, m. */
const SPACING = 32;
/** Out from the road's edge (the kerb line, as the lamps), m. */
const KERB = 0.6;
/** Wires hang from the insulators (props.glb's `wire_l`, `wire_c`, `wire_r`): across the pole (local x) and up, m. */
export const WIRES: ReadonlyArray<readonly [x: number, y: number]> = [
  [-1.05, 8.68],
  [0, 9.24],
  [1.05, 8.68],
];
/** Poles further apart than this (a gap where one was left out) aren't wired, m. */
const MAX_SPAN = SPACING * 1.6;

export interface PowerLines {
  poles: StreetProp[];
  solids: Rect[];
  /** Wired pairs, as indices into `poles`. */
  spans: Array<[number, number]>;
}

/** `free(x, z)`: nothing in the way there (dry land, no building, no other prop). */
export function placePowerLines(island: LowKeyIsland, free: (x: number, z: number) => boolean): PowerLines {
  const g = island.graph;
  const poles: StreetProp[] = [];
  const solids: Rect[] = [];
  const spans: Array<[number, number]> = [];
  const P = { x: 0, z: 0, tx: 0, tz: 1 };
  for (let e = 0; e < g.edges.length; e++) {
    const E = g.edges[e];
    if (E.kind !== 'street' || E.deck) continue;
    const side = e % 2 === 0 ? -1 : 1;
    const ra = g.nodes[E.a].radius;
    const rb = g.nodes[E.b].radius;
    let last = -1;
    for (let s = ra + 6; s < E.length - rb - 4; s += SPACING) {
      g.centre(e, s, P);
      // Out to this side: right of a→b is (−tz, tx).
      const nx = -P.tz * side;
      const nz = P.tx * side;
      const off = E.width / 2 + KERB;
      const x = P.x + nx * off;
      const z = P.z + nz * off;
      if (!free(x, z)) {
        last = -1;
        continue;
      }
      const i = poles.length;
      // Crossarm across the road: the model's +Z along it.
      // Every fourth pole carries a transformer can (same insulators: the wires don't care).
      poles.push({ kind: i % 4 === 2 ? 'power_pole_transformer' : 'power_pole', x, z, heading: Math.atan2(P.tx, P.tz), scale: 1, phase: 0, eastWest: false });
      solids.push({ minX: x - 0.25, minZ: z - 0.25, maxX: x + 0.25, maxZ: z + 0.25 });
      if (last >= 0 && Math.hypot(poles[last].x - x, poles[last].z - z) < MAX_SPAN) spans.push([last, i]);
      last = i;
    }
  }
  return { poles, solids, spans };
}

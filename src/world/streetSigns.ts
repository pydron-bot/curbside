/**
 * The City's junction signs: a stop sign facing each approach to a junction
 * without lights, where three or four roads meet, and a street-name post on
 * one corner of each junction with lights. Placed by streetProps.ts after
 * the other furniture, through its placer (nothing that was there moves),
 * from each junction alone (a map edit only changes the junctions it
 * touches). Pure data.
 */
import { BLOCK_SIZE, HALF_EXTENT, ROAD_WIDTH } from './city';
import type { Placer } from './kerbs';
import { DIRS, DIR_VEC, MAX_NODE, canLeave, type Dir } from './roads';
import { STREET_ROAD, roadRules } from './roadRules';
import { SIGNAL_BACK, hasSignals } from './signals';

/** On the pavement just off the kerb, to the right of the arriving lane, m from the road's centreline. */
const SIGN_SIDE = ROAD_WIDTH / 2 + 0.55;
/** A name post on the corner: this far along each road from the junction's middle, m (off the crossing's line). */
const CORNER = [ROAD_WIDTH / 2 + 0.55, ROAD_WIDTH / 2 + 2.6] as const;

export function placeStreetSigns(placer: Placer): void {
  for (let ix = -MAX_NODE; ix <= MAX_NODE; ix++) {
    for (let iz = -MAX_NODE; iz <= MAX_NODE; iz++) {
      // The roads that meet here (the map edits' pedestrian streets and removed roads aren't).
      let roads = 0;
      for (const d of DIRS) if (canGo(ix, iz, d)) roads++;
      if (roads < 3) continue;
      const cx = ix * BLOCK_SIZE;
      const cz = iz * BLOCK_SIZE;
      if (hasSignals(ix, iz)) {
        // One corner, the same one every game.
        const k = cornerOf(ix, iz);
        const sx = k & 1 ? 1 : -1;
        const sz = k & 2 ? 1 : -1;
        const along = k & 4 ? 1 : 0;
        const x = cx + sx * CORNER[along];
        const z = cz + sz * CORNER[1 - along];
        if (inside(x, z) && placer.clear(x, z, 0.35)) placer.put('street_sign', x, z, 0);
        continue;
      }
      for (const d of DIRS) {
        const v = DIR_VEC[d];
        // Traffic arriving heading d, from the neighbour behind it.
        if (!canLeave(ix - v.x, iz - v.z, d) || roadRules().streetAt(ix, iz, ((d + 2) % 4) as Dir) !== STREET_ROAD) continue;
        // Right of travel is (-v.z, v.x); facing the cars.
        const x = cx - v.x * SIGNAL_BACK - v.z * SIGN_SIDE;
        const z = cz - v.z * SIGNAL_BACK + v.x * SIGN_SIDE;
        if (inside(x, z) && placer.clear(x, z, 0.35)) placer.put('stop_sign', x, z, Math.atan2(-v.x, -v.z));
      }
    }
  }
}

/** A road leaving (ix, iz) heading d that cars use (on the map, not a pedestrian street or removed). */
function canGo(ix: number, iz: number, d: Dir): boolean {
  const v = DIR_VEC[d];
  return Math.abs(ix + v.x) <= MAX_NODE && Math.abs(iz + v.z) <= MAX_NODE && roadRules().streetAt(ix, iz, d) === STREET_ROAD;
}

const inside = (x: number, z: number) => Math.abs(x) < HALF_EXTENT && Math.abs(z) < HALF_EXTENT;

/** 0..7: which corner (bits 0, 1) and which of its two roads (bit 2), hashed from the junction. */
function cornerOf(ix: number, iz: number): number {
  let h = Math.imul(ix + 211, 0x2c1b3c6d) ^ Math.imul(iz + 97, 0x297a2d39);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return (h >>> 13) & 7;
}

/**
 * A map file's named areas (THE STRIP, SUNSET BEACH): outlines, each with a
 * name (the area card, the scanner, the captions) and the District it
 * behaves as (crowds, moods, scenes: world/districts.ts). The first outline
 * that holds a point is its area; a point outside them all is in the
 * nearest. Baked to a grid once, so a lookup is a table read. Pure.
 */
import type { District } from './districts';
import { insidePoly, polyDistance } from './lowKey';

export interface Area {
  name: string;
  style: District;
  /** A closed outline, x, z pairs. */
  poly: Float32Array;
}

/** The lookup grid's cell, m. */
const CELL = 8;

/** Which area (index into `areas`) a point is in; -1 with no areas. Outside `bounds`, the nearest edge cell's. */
export function areaLookup(areas: readonly Area[], bounds: { minX: number; minZ: number; maxX: number; maxZ: number }): (x: number, z: number) => number {
  if (areas.length === 0) return () => -1;
  const cols = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) / CELL));
  const rows = Math.max(1, Math.ceil((bounds.maxZ - bounds.minZ) / CELL));
  const grid = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) grid[r * cols + c] = areaAt(areas, bounds.minX + (c + 0.5) * CELL, bounds.minZ + (r + 0.5) * CELL);
  }
  return (x, z) => {
    // (`|| 0`: a point not yet placed, NaN, reads as the corner rather than no area.)
    const c = Math.min(cols - 1, Math.max(0, Math.floor((x - bounds.minX) / CELL) || 0));
    const r = Math.min(rows - 1, Math.max(0, Math.floor((z - bounds.minZ) / CELL) || 0));
    return grid[r * cols + c];
  };
}

/** The first area holding (x, z), else the nearest outline's. */
export function areaAt(areas: readonly Area[], x: number, z: number): number {
  let near = 0;
  let nearD = Infinity;
  for (let i = 0; i < areas.length; i++) {
    if (insidePoly(areas[i].poly, x, z)) return i;
    const d = polyDistance(areas[i].poly, x, z);
    if (d < nearD) {
      nearD = d;
      near = i;
    }
  }
  return near;
}

/**
 * Street lamps anywhere (Low Key's, along curved roads): the heads bucketed
 * into a grid of cells, each holding the LAMP_FIELD_SLOTS heads nearest it
 * that can reach into it. The shaders read the same table from a texture
 * (render/shaderLib.ts, the island's `ubStreetLight`), and lampsNear reads it
 * on the CPU. The grid city doesn't use it: its lamps are a lattice the
 * shaders walk analytically. Pure data, no three.js.
 */
import { len2 } from '../core/len';
import { LAMP_REACH2 } from './streetLamps';

/** Heads per cell (the shader's terms per fragment, as the city lattice's eight). */
export const LAMP_FIELD_SLOTS = 8;
/** Cell side, m. */
export const LAMP_FIELD_CELL = 12;
/** An empty slot: far away, it adds no light. */
export const LAMP_FAR = 1e5;

/** Read in the functions: streetLamps imports this module back. */
const reach0 = (): number => Math.sqrt(LAMP_REACH2);

export interface LampField {
  minX: number;
  minZ: number;
  cols: number;
  rows: number;
  /** Per cell LAMP_FIELD_SLOTS (x, z) pairs, row-major: (row * cols + col) * SLOTS * 2. */
  slots: Float32Array;
}

export function buildLampField(heads: ArrayLike<number>, minX: number, minZ: number, maxX: number, maxZ: number): LampField {
  const cell = LAMP_FIELD_CELL;
  const cols = Math.max(1, Math.ceil((maxX - minX) / cell));
  const rows = Math.max(1, Math.ceil((maxZ - minZ) / cell));
  const slots = new Float32Array(cols * rows * LAMP_FIELD_SLOTS * 2).fill(LAMP_FAR);
  const found: Array<{ x: number; z: number; d: number }> = [];
  const REACH = reach0();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x0 = minX + c * cell;
      const z0 = minZ + r * cell;
      found.length = 0;
      for (let i = 0; i < heads.length; i += 2) {
        const x = heads[i], z = heads[i + 1];
        // Distance from the head to the cell's square.
        const dx = Math.max(x0 - x, 0, x - (x0 + cell));
        const dz = Math.max(z0 - z, 0, z - (z0 + cell));
        if (dx * dx + dz * dz >= REACH * REACH) continue;
        found.push({ x, z, d: len2(x - (x0 + cell / 2), z - (z0 + cell / 2)) });
      }
      found.sort((a, b) => a.d - b.d);
      const o = (r * cols + c) * LAMP_FIELD_SLOTS * 2;
      for (let k = 0; k < Math.min(found.length, LAMP_FIELD_SLOTS); k++) {
        slots[o + k * 2] = found[k].x;
        slots[o + k * 2 + 1] = found[k].z;
      }
    }
  }
  return { minX, minZ, cols, rows, slots };
}

let active: LampField | null = null;

/** Use `field` for lampsNear (the island at boot; null: the city's lattice). */
export function setLampField(field: LampField | null): void {
  active = field;
}

export function lampField(): LampField | null {
  return active;
}

/**
 * The field's heads that can reach anything within `radius` of (x, z), as
 * lampsNear (world/streetLamps.ts) returns them: the first `max` written to
 * `out` from `o`, the count of all of them returned. Reads the cell under
 * the point, so a radius past a cell's reach margin may miss some.
 */
export function fieldLampsNear(f: LampField, x: number, z: number, radius: number, out: Float32Array, o: number, max: number): number {
  const c = Math.floor((x - f.minX) / LAMP_FIELD_CELL);
  const r = Math.floor((z - f.minZ) / LAMP_FIELD_CELL);
  if (c < 0 || r < 0 || c >= f.cols || r >= f.rows) return 0;
  const reach = reach0() + radius;
  const base = (r * f.cols + c) * LAMP_FIELD_SLOTS * 2;
  let n = 0;
  for (let k = 0; k < LAMP_FIELD_SLOTS; k++) {
    const hx = f.slots[base + k * 2];
    if (hx >= LAMP_FAR) break;
    const hz = f.slots[base + k * 2 + 1];
    if ((hx - x) * (hx - x) + (hz - z) * (hz - z) >= reach * reach) continue;
    if (n < max) {
      out[o + n * 2] = hx;
      out[o + n * 2 + 1] = hz;
    }
    n++;
  }
  return n;
}

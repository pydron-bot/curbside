/**
 * The country's ground round what people made (Northridge): a lawn round
 * every home and business, and a grassy verge along every road through the
 * forest (the trees stand back from it: world/forest.ts). Stamped into the
 * field's rural kinds at load (world/islandField.ts RURAL), over the forest
 * floor and open woods only, so a gravel yard or a meadow keeps its own.
 * Pure data.
 */
import { RURAL, type IslandField } from './islandField';
import type { Lot } from './lowKey';
import type { RoadGraph } from './roadGraph';

/** A lawn reaches this far past a lot's walls (more in front, toward its road), m. */
const LAWN_SIDE = 7;
const LAWN_FRONT = 12;
/** A road's grass verge, past its edge, m. */
const VERGE = 4.5;

export function stampCountryGround(field: IslandField, lots: readonly Lot[], graph: RoadGraph): void {
  const u = field.rural;
  if (!u) return;
  const { cols, rows, cell, minX, minZ } = field;
  const set = (c: number, r: number, code: number) => {
    if (c < 0 || r < 0 || c >= cols || r >= rows) return;
    const i = r * cols + c;
    if (u[i] === RURAL.forest || u[i] === RURAL.woods || (code === RURAL.lawn && u[i] === RURAL.meadow)) u[i] = code;
  };
  for (const l of lots) {
    const fx = Math.sin(l.rot), fz = Math.cos(l.rot);
    const tx = fz, tz = -fx;
    const hw = l.w / 2 + LAWN_SIDE;
    // Local z from the back (−) to the front (+), the lawn reaching further toward the road.
    const back = -l.d / 2 - LAWN_SIDE, front = l.d / 2 + LAWN_FRONT;
    const reach = Math.hypot(hw, Math.max(-back, front));
    const c0 = Math.floor((l.x - reach - minX) / cell), c1 = Math.floor((l.x + reach - minX) / cell);
    const r0 = Math.floor((l.z - reach - minZ) / cell), r1 = Math.floor((l.z + reach - minZ) / cell);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const dx = minX + (c + 0.5) * cell - l.x, dz = minZ + (r + 0.5) * cell - l.z;
        const a = dx * tx + dz * tz, b = dx * fx + dz * fz;
        if (Math.abs(a) <= hw && b >= back && b <= front) set(c, r, RURAL.lawn);
      }
    }
  }
  for (const E of graph.edges) {
    const reach = E.width / 2 + VERGE;
    const span = Math.ceil(reach / cell);
    for (let i = 0; i < E.xs.length; i++) {
      const pc = Math.floor((E.xs[i] - minX) / cell), pr = Math.floor((E.zs[i] - minZ) / cell);
      for (let r = pr - span; r <= pr + span; r++) {
        for (let c = pc - span; c <= pc + span; c++) {
          const dx = minX + (c + 0.5) * cell - E.xs[i], dz = minZ + (r + 0.5) * cell - E.zs[i];
          if (dx * dx + dz * dz <= reach * reach) set(c, r, RURAL.meadow);
        }
      }
    }
  }
}

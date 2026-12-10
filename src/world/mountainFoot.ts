/**
 * The mountains' foot dressed (Northridge: docs/systems/northridge.md *Models*):
 * forest.glb's cliff faces along every mountain edge, facing the valley,
 * about 16 m apart so their ragged ends overlap; a talus fan spilling from
 * every third, and now and then a crag a little way up the slope. The
 * solid wall along the foot is the relief's (world/relief.ts); the talus
 * adds its own box in front of it. Kept low (the halfway rule: nothing near
 * the player reaches past half way up to the lens, 10 m on foot on the
 * phone). Pure data, from the relief alone: the same every load.
 */
import type { Rect } from './city';
import type { LandmarkProp } from './landmarkProps';
import { obbRect } from './lowKey';
import { reliefEdges, reliefHeight, type Relief } from './relief';

/** Cliffs at least this far apart along the foot, m (each is 22 m wide). */
const SPACING = 15;
/** A crag's scale: its 12 m spire on the bank comes to about 10 m. */
const CRAG_SCALE = 0.62;

export interface MountainFoot {
  props: LandmarkProp[];
  /** The talus fans' boxes (the cliffs stand behind the relief's wall). */
  solids: Rect[];
}

/** No cliff within this of a piece set into the foot (the tunnel's portal, the mine's mouth), m. */
const CUT_CLEAR = 16;

/** `cut`: pieces set into the foot themselves (the tunnel's portal, the mine): no cliff over them. */
export function dressMountainFoot(relief: Relief, bounds: { minX: number; minZ: number; maxX: number; maxZ: number }, cut: ReadonlyArray<{ x: number; z: number }> = []): MountainFoot {
  const segs = reliefEdges(relief);
  const props: LandmarkProp[] = [];
  const solids: Rect[] = [];
  const placed = new Map<number, Array<[number, number]>>();
  const key = (x: number, z: number) => Math.floor(x / SPACING) * 4096 + Math.floor(z / SPACING);
  const near = (x: number, z: number) => {
    const cx = Math.floor(x / SPACING), cz = Math.floor(z / SPACING);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const [px, pz] of placed.get((cx + dx) * 4096 + cz + dz) ?? []) if ((px - x) ** 2 + (pz - z) ** 2 < SPACING * SPACING) return true;
      }
    }
    return false;
  };
  let n = 0;
  for (let k = 0; k < segs.length; k += 6) {
    const mx = (segs[k] + segs[k + 2]) / 2, mz = (segs[k + 1] + segs[k + 3]) / 2;
    const nx = segs[k + 4], nz = segs[k + 5];
    // Mountains only (a gorge's rim drops away), inside the map (past it nobody comes near).
    if (reliefHeight(relief, mx + nx * 8, mz + nz * 8) <= 0.5) continue;
    if (mx < bounds.minX - 20 || mx > bounds.maxX + 20 || mz < bounds.minZ - 20 || mz > bounds.maxZ + 20) continue;
    if (near(mx, mz) || cut.some((c) => (c.x - mx) ** 2 + (c.z - mz) ** 2 < CUT_CLEAR * CUT_CLEAR)) continue;
    const list = placed.get(key(mx, mz)) ?? [];
    list.push([mx, mz]);
    placed.set(key(mx, mz), list);
    const h = hash(mx, mz);
    // Facing the valley; the model's foot is 3 m in front of its origin, so the origin goes 3 m in.
    const heading = Math.atan2(-nx, -nz);
    const across = 0.9 + 0.25 * frac(h * 7.1);
    props.push({ kind: frac(h * 3.3) < 0.65 ? 'cliff_face' : 'cliff_face_b', x: mx + nx * 3, z: mz + nz * 3, y: 0, heading: heading + (frac(h * 5.7) - 0.5) * 0.12, sx: across, sy: 0.85 + 0.25 * frac(h * 9.3), sz: 1 });
    if (n % 3 === 1) {
      // A fan of boulders at its foot, its wide end against the cliff.
      const tx = mx - nx * 3.4, tz = mz - nz * 3.4;
      props.push({ kind: 'talus', x: tx, z: tz, y: 0, heading, sx: 0.9 + 0.2 * frac(h * 11.1), sy: 1, sz: 0.9 + 0.2 * frac(h * 13.7) });
      solids.push(obbRect({ cx: tx - nx * 0.4, cz: tz - nz * 0.4, hx: 3.6, hz: 2.6, rot: heading }));
    }
    if (n % 11 === 5) {
      // A crag a little way up the bank.
      const gx = mx + nx * 11, gz = mz + nz * 11;
      props.push({ kind: 'crag', x: gx, z: gz, y: reliefHeight(relief, gx, gz) - 0.6, heading: h * 6.283, sx: CRAG_SCALE, sy: CRAG_SCALE, sz: CRAG_SCALE });
    }
    n++;
  }
  return { props, solids };
}

const frac = (v: number) => v - Math.floor(v);
function hash(x: number, z: number): number {
  return frac(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453);
}

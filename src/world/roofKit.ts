/**
 * Rooftop kit: the small stuff that makes a flat roof read as a working roof
 * from the camera above. Ducts from the AC units to the stair bulkhead (or
 * out over the parapet), pipe runs on supports, an access hatch, skylights,
 * drains, paver paths, a safety rail round tall downtown roofs, crates and
 * pallets. All boxes and cylinders in the city mesh's existing batches: no
 * draw calls, a few hundred triangles a roof.
 *
 * Planned on its own stream (adding it moved nothing else in the city),
 * clear of the rooftop props, the pool's deck and the roof sign's lean.
 */
import type { Rect } from './city';
import type { District, RoofType } from './districts';
import { keyedStream } from './random';

export interface RoofKitPiece extends Rect {
  shape: 'box' | 'cyl';
  /** Where it stands and how tall it is, m. */
  y0: number;
  height: number;
  /** sRGB hex. */
  colour: string;
  /** Night glow (cityMesh aGlow). */
  glow: number;
  /** Fixed to a rooftop prop (a duct, pad or conduit), so it may touch it. */
  attached?: boolean;
}

/** What planRoofKit needs to know about a roof. */
export interface RoofKitInput extends Rect {
  height: number;
  district: District;
  roof: RoofType;
  /** The rooftop props, the stair bulkhead (`housing`) among them. */
  props: ReadonlyArray<Rect & { kind: string; height: number }>;
  /** Rects to keep clear (the pool with its deck, the roof sign's footprint). */
  keepClear: readonly Rect[];
}

/** The roofs that get kit: flat ones (a garden roof takes only the edge stuff). */
const FLAT: ReadonlySet<RoofType> = new Set(['tar', 'gravel', 'metal', 'membrane', 'garden']);
/** Kit keeps this far in from the roof's edge (the parapet rim is ~0.34 m). */
const EDGE = 0.6;
/** Downtown roofs at least this tall get a safety rail round the edge. */
const RAIL_HEIGHT = 28;

const GALVANISED = ['#9aa1a8', '#8e959c', '#a7adb2'];
const PIPE: Readonly<Record<District, readonly string[]>> = {
  downtown: ['#8a8f96', '#a63a32'],
  residential: ['#8a8f96', '#6b7078'],
  arts: ['#8a8f96', '#a63a32', '#3f7f8f'],
  oldtown: ['#6b7078', '#8a8f96'],
  industrial: ['#d6ad35', '#8a8f96', '#a63a32'],
};

export function planRoofKit(r: RoofKitInput, citySeed: number): RoofKitPiece[] {
  if (!FLAT.has(r.roof)) return [];
  const rand = keyedStream(citySeed, 0x7a11, Math.round(r.minX * 16), Math.round(r.minZ * 16));
  const y0 = r.height;
  const inner: Rect = { minX: r.minX + EDGE, minZ: r.minZ + EDGE, maxX: r.maxX - EDGE, maxZ: r.maxZ - EDGE };
  const iw = inner.maxX - inner.minX;
  const id = inner.maxZ - inner.minZ;
  if (iw < 3 || id < 3) return [];
  const out: RoofKitPiece[] = [];
  const garden = r.roof === 'garden';
  const blocked: Rect[] = [...r.props, ...r.keepClear];
  const inside = (q: Rect) => q.minX >= inner.minX && q.maxX <= inner.maxX && q.minZ >= inner.minZ && q.maxZ <= inner.maxZ;
  const clear = (q: Rect, gap: number, except: readonly Rect[] = []) =>
    inside(q) && !blocked.some((o) => !except.includes(o) && overlaps(o, q, gap));
  const put = (shape: RoofKitPiece['shape'], q: Rect, base: number, height: number, colour: string, glow = 0, block = true, attached = false) => {
    out.push({ shape, minX: q.minX, minZ: q.minZ, maxX: q.maxX, maxZ: q.maxZ, y0: base, height, colour, glow, ...(attached ? { attached } : {}) });
    if (block) blocked.push(q);
  };
  const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)];
  const longX = iw >= id;

  // Access: the stair bulkhead if there is one, else a hatch.
  let access: Rect | null = r.props.find((p) => p.kind === 'housing') ?? null;
  if (!access && !garden) {
    for (let t = 0; t < 10 && !access; t++) {
      const q = square(inner.minX + rand() * (iw - 1), inner.minZ + rand() * (id - 1), 1.0);
      if (!clear(q, 0.4)) continue;
      put('box', q, y0, 0.3, '#5b5e63');
      out.push({ ...shrink(q, 0.08), shape: 'box', y0: y0 + 0.3, height: 0.05, colour: '#7d8187', glow: 0 });
      access = q;
    }
  }

  // Ducts: each AC unit runs an L of galvanised duct to the access, or straight out to the nearest edge.
  const duct = GALVANISED[Math.floor(rand() * GALVANISED.length)];
  for (const ac of r.props.filter((p) => p.kind === 'ac').slice(0, 4)) {
    if (garden) break;
    const [ax, az] = centre(ac);
    // Each way round: its legs and the elbow's corner (null: one straight run).
    const legs: [Rect[], [number, number] | null][] = [];
    if (access) {
      const [tx, tz] = centre(access);
      const hx = (access.maxX - access.minX) / 2;
      const hz = (access.maxZ - access.minZ) / 2;
      // x then z (ending at the access's near face), or z then x.
      legs.push([[seg(ax, az, tx, az, 0.42), seg(tx, az, tx, tz - Math.sign(tz - az) * hz, 0.42)], [tx, az]]);
      legs.push([[seg(ax, az, ax, tz, 0.42), seg(ax, tz, tx - Math.sign(tx - ax) * hx, tz, 0.42)], [ax, tz]]);
    } else {
      const toEdge: [number, number, number][] = [
        [ax - inner.minX, inner.minX + 0.22, az],
        [inner.maxX - ax, inner.maxX - 0.22, az],
        [az - inner.minZ, ax, inner.minZ + 0.22],
        [inner.maxZ - az, ax, inner.maxZ - 0.22],
      ];
      toEdge.sort((a, b) => a[0] - b[0]);
      const [, ex, ez] = toEdge[0];
      legs.push([[seg(ax, az, ex, ez, 0.42)], null]);
    }
    for (const [path, elbow] of legs) {
      const except = access ? [ac, access] : [ac];
      if (!path.every((q) => len(q) < 0.05 || clear(q, 0.15, except))) continue;
      for (const q of path) if (len(q) >= 0.05) put('box', q, y0, 0.32, duct, 0, true, true);
      if (elbow) out.push({ ...square(elbow[0], elbow[1], 0.5, true), shape: 'box', y0, height: 0.38, colour: duct, glow: 0, attached: true });
      break;
    }
  }

  // Concrete pads under the plant (flat, drawn under it: they don't block).
  if (!garden) {
    for (const pl of r.props) {
      if (pl.kind !== 'ac' && pl.kind !== 'tank') continue;
      const pad = shrink(pl, -0.25);
      if (inside(pad)) out.push({ ...pad, shape: 'box', y0, height: 0.05, colour: '#aaa79f', glow: 0, attached: true });
    }
  }

  // Conduit from each dish and antenna to the access.
  if (access && !garden) {
    const [tx, tz] = centre(access);
    for (const d of r.props.filter((p) => p.kind === 'dish' || p.kind === 'antenna').slice(0, 2)) {
      const [dx, dz] = centre(d);
      const path = [seg(dx, dz, tx, dz, 0.1), seg(tx, dz, tx, tz, 0.1)];
      if (path.every((q) => clear(q, 0.05, [d, access!]))) for (const q of path) put('box', q, y0, 0.08, '#3a3c40', 0, false, true);
    }
  }

  // Plumbing vent stacks and mushroom exhaust fans: the dots that make a roof read as a roof from above.
  if (!garden) {
    const stacks = Math.min(8, Math.round(((iw * id) / 45) * (0.5 + rand())));
    for (let k = 0, t = 0; k < stacks && t < stacks * 4; t++) {
      const q = square(inner.minX + 0.2 + rand() * (iw - 0.4), inner.minZ + 0.2 + rand() * (id - 0.4), 0.18, true);
      if (!clear(q, 0.3)) continue;
      put('cyl', q, y0, 0.55 + rand() * 0.4, '#5e6166');
      k++;
    }
    const fans = Math.min(3, Math.floor(((iw * id) / 110) * (0.4 + rand())));
    for (let k = 0, t = 0; k < fans && t < fans * 5; t++) {
      const q = square(inner.minX + 0.5 + rand() * (iw - 1), inner.minZ + 0.5 + rand() * (id - 1), 0.75, true);
      if (!clear(q, 0.4)) continue;
      put('cyl', q, y0, 0.3, '#8f959c');
      out.push({ ...shrink(q, -0.08), shape: 'cyl', y0: y0 + 0.3, height: 0.1, colour: '#5a5e64', glow: 0 });
      k++;
    }
  }

  // Pipe runs on little supports, across the roof's short way, edge to edge.
  const runs = garden ? 0 : iw * id > 300 ? 2 : iw * id > 90 ? 1 : 0;
  for (let k = 0; k < runs; k++) {
    const colour = pick(PIPE[r.district]);
    for (let t = 0; t < 6; t++) {
      const at = longX ? inner.minX + 1 + rand() * (iw - 2) : inner.minZ + 1 + rand() * (id - 2);
      const q: Rect = longX
        ? { minX: at - 0.07, maxX: at + 0.07, minZ: inner.minZ, maxZ: inner.maxZ }
        : { minZ: at - 0.07, maxZ: at + 0.07, minX: inner.minX, maxX: inner.maxX };
      if (!clear(q, 0.2)) continue;
      put('box', q, y0 + 0.22, 0.14, colour);
      const span = longX ? id : iw;
      for (let s = 0.8; s < span - 0.4; s += 2.4) {
        const sx = longX ? at : inner.minX + s;
        const sz = longX ? inner.minZ + s : at;
        out.push({ ...square(sx, sz, 0.22, true), shape: 'box', y0, height: 0.22, colour: '#3d3f44', glow: 0 });
      }
      break;
    }
  }

  // Skylights: a frame and a pane, faintly lit at night (the metal roof paints its own).
  if (!garden && r.roof !== 'metal') {
    const n = Math.min(4, Math.floor(((iw * id) / 80) * (0.3 + rand())));
    for (let k = 0, t = 0; k < n && t < 12; t++) {
      const [w, d] = longX ? [1.6, 1.1] : [1.1, 1.6];
      const x = inner.minX + rand() * (iw - w);
      const z = inner.minZ + rand() * (id - d);
      const q = { minX: x, minZ: z, maxX: x + w, maxZ: z + d };
      if (!clear(q, 0.4)) continue;
      put('box', q, y0, 0.25, '#6d7177');
      out.push({ ...shrink(q, 0.1), shape: 'box', y0: y0 + 0.25, height: 0.08, colour: '#36495b', glow: 0.35 });
      k++;
    }
  }

  // Drains near two corners.
  for (const [cx, cz] of [
    [inner.minX + 0.5, inner.minZ + 0.5],
    [inner.maxX - 0.5, inner.maxZ - 0.5],
  ]) {
    const q = square(cx, cz, 0.36, true);
    if (clear(q, 0.1)) put('cyl', q, y0, 0.03, '#1b1c1f');
  }

  // A paver path from the access toward the middle of the roof (loose-laid roofs).
  if (access && (r.roof === 'tar' || r.roof === 'gravel')) {
    const [sx, sz] = centre(access);
    const mx = (inner.minX + inner.maxX) / 2;
    const mz = (inner.minZ + inner.maxZ) / 2;
    const alongX = Math.abs(mx - sx) >= Math.abs(mz - sz);
    const dir = alongX ? Math.sign(mx - sx) || 1 : Math.sign(mz - sz) || 1;
    const start = alongX ? (dir > 0 ? access.maxX : access.minX) : dir > 0 ? access.maxZ : access.minZ;
    for (let s = 0.55, k = 0; k < 9; s += 0.85, k++) {
      const px = alongX ? start + dir * s : sx;
      const pz = alongX ? sz : start + dir * s;
      const q = square(px, pz, 0.6, true);
      if (!clear(q, 0.1)) break;
      put('box', q, y0, 0.03, '#b9b6ae');
    }
  }

  // Tall downtown roofs: a safety rail on posts round the edge (sides clear of the roof sign).
  if (r.district === 'downtown' && r.height >= RAIL_HEIGHT) {
    const e = 0.55;
    const box: Rect = { minX: r.minX + e, minZ: r.minZ + e, maxX: r.maxX - e, maxZ: r.maxZ - e };
    const sides: Rect[] = [
      { minX: box.minX, maxX: box.maxX, minZ: box.minZ - 0.04, maxZ: box.minZ + 0.04 },
      { minX: box.maxX - 0.04, maxX: box.maxX + 0.04, minZ: box.minZ, maxZ: box.maxZ },
      { minX: box.minX, maxX: box.maxX, minZ: box.maxZ - 0.04, maxZ: box.maxZ + 0.04 },
      { minX: box.minX - 0.04, maxX: box.minX + 0.04, minZ: box.minZ, maxZ: box.maxZ },
    ];
    for (const s of sides) {
      if (r.keepClear.some((o) => overlaps(o, s, 0))) continue;
      out.push({ ...s, shape: 'box', y0: y0 + 0.95, height: 0.06, colour: '#9ca2aa', glow: 0 });
      const alongX = s.maxX - s.minX > s.maxZ - s.minZ;
      const lo = alongX ? s.minX : s.minZ;
      const hi = alongX ? s.maxX : s.maxZ;
      const c = alongX ? (s.minZ + s.maxZ) / 2 : (s.minX + s.maxX) / 2;
      for (let a = lo; a <= hi + 0.01; a += (hi - lo) / Math.max(1, Math.round((hi - lo) / 3))) {
        out.push({ ...square(alongX ? a : c, alongX ? c : a, 0.07, true), shape: 'box', y0, height: 0.95, colour: '#9ca2aa', glow: 0 });
      }
    }
  }

  // Odds and ends: crates in the arts quarter and homes, pallet stacks at the docks.
  const clutter = r.district === 'industrial' ? 3 : r.district === 'arts' || r.district === 'residential' ? 2 : 0;
  for (let k = 0, t = 0; k < clutter && t < 10; t++) {
    const pallet = r.district === 'industrial';
    const [w, d] = pallet ? [1.2, 1.0] : [0.6, 0.6];
    const x = inner.minX + rand() * (iw - w);
    const z = inner.minZ + rand() * (id - d);
    const q = { minX: x, minZ: z, maxX: x + w, maxZ: z + d };
    if (!clear(q, 0.3)) continue;
    if (pallet) {
      const stack = 1 + Math.floor(rand() * 3);
      put('box', q, y0, 0.15 * stack, '#9c7b52');
    } else {
      put('box', q, y0, 0.5, pick(['#8a6a45', '#7d5f3d', '#5e6b74']));
    }
    k++;
  }
  return out;
}

function overlaps(a: Rect, b: Rect, gap: number): boolean {
  return a.minX < b.maxX + gap && b.minX < a.maxX + gap && a.minZ < b.maxZ + gap && b.minZ < a.maxZ + gap;
}

function centre(r: Rect): [number, number] {
  return [(r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2];
}

/** A square `size` across: from its min corner, or (centred) round a point. */
function square(x: number, z: number, size: number, centred = false): Rect {
  const o = centred ? size / 2 : 0;
  return { minX: x - o, minZ: z - o, maxX: x - o + size, maxZ: z - o + size };
}

function shrink(r: Rect, by: number): Rect {
  return { minX: r.minX + by, minZ: r.minZ + by, maxX: r.maxX - by, maxZ: r.maxZ - by };
}

/** An axis-aligned run from (x0, z0) to (x1, z1), `w` wide. */
function seg(x0: number, z0: number, x1: number, z1: number, w: number): Rect {
  const h = w / 2;
  return { minX: Math.min(x0, x1) - h, maxX: Math.max(x0, x1) + h, minZ: Math.min(z0, z1) - h, maxZ: Math.max(z0, z1) + h };
}

function len(r: Rect): number {
  return Math.max(r.maxX - r.minX, r.maxZ - r.minZ) - 0.42;
}

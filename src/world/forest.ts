/**
 * The country's trees, undergrowth and rocks (Northridge: docs/systems/northridge.md),
 * scattered at load from the map's seed over its grounds (world/islandField.ts
 * RURAL): stands of firs in the deep forest, single trees in the open woods,
 * a few in the meadows (aspens in clumps), one in some yards, and on the
 * mountains' lower slopes (set on the skirt's height). None of it is in the
 * map file. Each 64 m cell draws from its own keyed stream, so editing one
 * corner doesn't reshuffle the rest.
 *
 * Kept clear of roads (6 m back from the edge, 8 m from a highway's), lots
 * (each its clearing), pads and whatever else stands there. Trunks are
 * solid: a TrunkGrid of circles (typed arrays, not 25,000 Rects) that the
 * collision grid also asks (world/collision.ts `circles`). Pure data.
 */
import type { Contact, CircleObstacles } from './collision';
import { RURAL, ruralAt, type IslandField } from './islandField';
import type { LowKeyIsland } from './lowKey';
import { reliefHeight, reliefInside, type Relief } from './relief';
import { keyedStream } from './random';
import { countryFootprint } from './countryProps';

/** The forest family's trees (render/worldProps.ts FOREST_FAMILY); §17 priority 9's appended, so the first six keep their codes. */
export const FOREST_KINDS = ['fir', 'spruce', 'pine', 'fir_young', 'fir_stand', 'aspen', 'cedar', 'fir_tall', 'snag', 'pine_stand', 'spruce_stand'] as const;
export type ForestKind = (typeof FOREST_KINDS)[number];
/** Drawn instead while the camera is high (render/forestModels.ts); a kind left out keeps its own. */
export const FOREST_FAR: Partial<Record<ForestKind, string>> = { fir: 'fir_far', spruce: 'fir_far', pine: 'pine_far', fir_stand: 'stand_far', fir_tall: 'fir_far', pine_stand: 'stand_far', spruce_stand: 'stand_far' };
/** Undergrowth, logs, stumps and rocks (the street family). */
export const UNDER_KINDS = ['fern', 'salal', 'tall_grass', 'wildflowers', 'log_fallen', 'log_short', 'stump', 'boulder_s', 'boulder_m', 'stump_cut', 'boulder_l', 'rock_cluster', 'rock_slab'] as const;
export type UnderKind = (typeof UNDER_KINDS)[number];

/** Scatter cell (each its own random stream), m. */
const CELL = 64;
/** Trees' grid spacing (one candidate per square, jittered), m. */
const TREE_STEP = 10;
const UNDER_STEP = 12;
/** Clear of a road's edge by this much (a highway's: HIGHWAY_GAP), m; the undergrowth comes closer. */
const ROAD_GAP = 6;
const HIGHWAY_GAP = 8;
const UNDER_ROAD_GAP = 2.2;
/** A lot's clearing reaches this far past its walls; a pad's this far, m. */
const LOT_CLEAR = 6;
const PAD_CLEAR = 2;
/** A stand's footprint, m (radius). */
const STAND_R = 6.5;
/** Each stand's trunks (forest.glb's fir_stand, pine_stand, spruce_stand: x, z in its frame), and how thick each stands, m. */
const STAND_TRUNKS = [0, 0, 3.6, -1.8, -3.4, -2.4, -2.6, 3.0, 2.8, 3.2, 4.8, 0.4];
const PINE_STAND_TRUNKS = [0, 0, 4.2, -1.6, -4, -1.2, -1, 3.6, 3, 3.2, -5.6, 2, 1.6, -4];
const SPRUCE_STAND_TRUNKS = [0, 0, -2, 2.6, -2.7, -1.4, 2.8, -1.6, 1.4, 2.8];
const STAND_TRUNK_R = 0.45;
/** A single tree's trunk, m (radius); a cedar's flares wider. */
const TRUNK_R = 0.4;
const CEDAR_TRUNK_R = 0.55;
/** The old growth's height, of its model's 12 m: still the tallest, but kept off the lens. */
const TALL_HEIGHT = 0.85;
/** Old growth stands only this far from a road's edge, m. */
const TALL_FROM_ROAD = 26;
/**
 * On the mountains: trees from this far in to this far, thinning out; only
 * the foot (≤ ~7 m up), or the camera (20–27 m up on foot) would be in the
 * crowns. Further up the skirt paints its forest.
 */
const SLOPE_FROM = 8;
const SLOPE_TO = 28;

export interface Scatter {
  count: number;
  x: Float32Array;
  z: Float32Array;
  y: Float32Array;
  heading: Float32Array;
  /** Uniform scale across; height's own. */
  scale: Float32Array;
  height: Float32Array;
  kind: Uint8Array;
}

export interface Forest {
  trees: Scatter;
  under: Scatter;
  trunks: TrunkGrid;
}

/** Where things can't stand, at 2 m: a mask (lots, pads, props, obstacles) and each cell's clearance from the nearest road's edge. */
const GRID = 2;

export function scatterForest(island: LowKeyIsland, field: IslandField, relief: Relief | null, seed: number): Forest | null {
  if (!field.rural) return null;
  const b = island.bounds;
  const cols = Math.ceil((b.maxX - b.minX) / GRID);
  const rows = Math.ceil((b.maxZ - b.minZ) / GRID);
  const blocked = new Uint8Array(cols * rows);
  // Clearance past the nearest road's edge, in quarter metres from −4 m (255: 59.75 m or more).
  const clear = new Uint8Array(cols * rows).fill(255);
  const cellOf = (x: number, z: number) => {
    const c = Math.floor((x - b.minX) / GRID), r = Math.floor((z - b.minZ) / GRID);
    return c >= 0 && r >= 0 && c < cols && r < rows ? r * cols + c : -1;
  };
  const stampRect = (cx: number, cz: number, hx: number, hz: number, rot: number) => {
    const s = Math.sin(rot), c = Math.cos(rot);
    const reach = Math.hypot(hx, hz);
    const c0 = Math.floor((cx - reach - b.minX) / GRID), c1 = Math.floor((cx + reach - b.minX) / GRID);
    const r0 = Math.floor((cz - reach - b.minZ) / GRID), r1 = Math.floor((cz + reach - b.minZ) / GRID);
    for (let r = Math.max(0, r0); r <= Math.min(rows - 1, r1); r++) {
      for (let k = Math.max(0, c0); k <= Math.min(cols - 1, c1); k++) {
        const dx = b.minX + (k + 0.5) * GRID - cx, dz = b.minZ + (r + 0.5) * GRID - cz;
        // Local x across is (cos, −sin), z along is (sin, cos).
        if (Math.abs(dx * c - dz * s) <= hx && Math.abs(dx * s + dz * c) <= hz) blocked[r * cols + k] = 1;
      }
    }
  };
  for (const l of island.lots) stampRect(l.x, l.z, l.w / 2 + LOT_CLEAR, l.d / 2 + LOT_CLEAR, l.rot);
  for (const p of island.pads) stampRect(p.x, p.z, p.w / 2 + PAD_CLEAR, p.d / 2 + PAD_CLEAR, p.rot);
  for (const p of island.props) {
    const [hx, hz] = countryFootprint(p.kind);
    stampRect(p.x, p.z, hx * p.scale + 0.5, hz * p.scale + 0.5, p.heading);
  }
  for (const o of island.obstacles) stampRect((o.minX + o.maxX) / 2, (o.minZ + o.maxZ) / 2, (o.maxX - o.minX) / 2 + 1, (o.maxZ - o.minZ) / 2 + 1, 0);
  for (const s of island.parked) stampRect(s.x, s.z, 2, 3.5, s.heading);
  const g = island.graph;
  for (const E of g.edges) {
    const hw = E.width / 2;
    const reach = hw + 12;
    const span = Math.ceil(reach / GRID);
    // A highway keeps its trees further back (encoded as less clearance).
    const off = hw + (E.kind === 'highway' ? HIGHWAY_GAP - ROAD_GAP : 0) - 4;
    let lastX = Infinity, lastZ = Infinity;
    for (let i = 0; i < E.xs.length; i++) {
      const ex = E.xs[i], ez = E.zs[i];
      // Samples 3 m apart are enough (under 0.3 m out at a road's edge) and halve this, the scatter's dearest pass.
      if (i < E.xs.length - 1 && (ex - lastX) ** 2 + (ez - lastZ) ** 2 < 9) continue;
      lastX = ex;
      lastZ = ez;
      const pc = Math.floor((ex - b.minX) / GRID), pr = Math.floor((ez - b.minZ) / GRID);
      for (let r = Math.max(0, pr - span); r <= Math.min(rows - 1, pr + span); r++) {
        const dz = b.minZ + (r + 0.5) * GRID - ez;
        for (let c = Math.max(0, pc - span); c <= Math.min(cols - 1, pc + span); c++) {
          const dx = b.minX + (c + 0.5) * GRID - ex;
          const k = r * cols + c;
          // Only a cell this sample brings nearer costs a square root.
          const near = clear[k] * 0.25 + off;
          const d2 = dx * dx + dz * dz;
          if (near > 0 && d2 >= near * near) continue;
          const q = Math.max(0, Math.min(255, Math.round((Math.sqrt(d2) - off) * 4)));
          if (q < clear[k]) clear[k] = q;
        }
      }
    }
  }
  for (const n of g.nodes) {
    if (n.radius <= 0) continue;
    const i = cellOf(n.x, n.z);
    if (i >= 0) blocked[i] = 1;
  }
  const clearAt = (x: number, z: number) => {
    const i = cellOf(x, z);
    return i < 0 ? -4 : clear[i] / 4 - 4;
  };
  // The centre and six points round a circle.
  const ringX = [0, 1, 0.5, -0.5, -1, -0.5, 0.5], ringZ = [0, 0, 0.866, 0.866, 0, -0.866, -0.866];
  const free = (x: number, z: number, r: number, gap: number) => {
    for (let k = 0; k < 7; k++) {
      const i = cellOf(x + ringX[k] * r, z + ringZ[k] * r);
      if (i < 0 || blocked[i] || clear[i] / 4 - 4 < gap) return false;
    }
    return true;
  };

  const trees = scatter(24000);
  const under = scatter(16000);
  const tk = (k: ForestKind) => FOREST_KINDS.indexOf(k);
  const uk = (k: UnderKind) => UNDER_KINDS.indexOf(k);
  const x0 = Math.floor(b.minX / CELL), x1 = Math.floor(b.maxX / CELL);
  const z0 = Math.floor(b.minZ / CELL), z1 = Math.floor(b.maxZ / CELL);
  for (let cz = z0; cz <= z1; cz++) {
    for (let cx = x0; cx <= x1; cx++) {
      const rand = keyedStream(seed, 0xf0e5, cx, cz);
      for (let gz = 0; gz < CELL; gz += TREE_STEP) {
        for (let gx = 0; gx < CELL; gx += TREE_STEP) {
          const x = cx * CELL + gx + rand() * TREE_STEP, z = cz * CELL + gz + rand() * TREE_STEP;
          const roll = rand(), pick = rand(), size = rand(), turn = rand() * Math.PI * 2;
          const inMountain = relief ? reliefInside(relief, x, z) : -1e6;
          if (inMountain > -3) {
            // The mountains' lower slopes: thinning with height, none in a gorge.
            if (!relief || inMountain < SLOPE_FROM || inMountain > SLOPE_TO) continue;
            const y = reliefHeight(relief, x, z);
            if (y < 0.5 || roll > 0.75 * (1 - inMountain / SLOPE_TO)) continue;
            add(trees, x, z, y - 0.3, turn, pick < 0.55 ? tk('spruce') : pick < 0.8 ? tk('fir_young') : tk('fir'), size * 0.6);
            continue;
          }
          const ground = ruralAt(field, x, z);
          if (ground === RURAL.forest) {
            if (roll < 0.45) {
              if (free(x, z, STAND_R * 0.75, ROAD_GAP + STAND_R * 0.6)) add(trees, x, z, 0, turn, standKind(x, z), size);
              else if (free(x, z, 1.5, ROAD_GAP)) addSingle(trees, x, z, turn, single(pick, x, z, ground, clearAt(x, z)), size);
            } else if (roll < 0.8 && free(x, z, 1.5, ROAD_GAP)) addSingle(trees, x, z, turn, single(pick, x, z, ground, clearAt(x, z)), size);
          } else if (ground === RURAL.woods) {
            if (roll < 0.78 && free(x, z, 1.5, ROAD_GAP)) addSingle(trees, x, z, turn, pick < 0.12 ? tk('fir_young') : single(pick, x, z, ground, clearAt(x, z)), size);
          } else if (ground === RURAL.meadow) {
            // Aspens in clumps and in groves where the meadow meets the trees, the odd young fir or pine.
            const clump = Math.sin(x * 0.021 + 1.3) * Math.sin(z * 0.017 - 0.7);
            const edge = meadowEdge(field, x, z);
            const p = clump > 0.55 ? 0.6 : edge && clump > -0.2 ? 0.5 : 0.08;
            if (roll < p && free(x, z, 1.5, ROAD_GAP)) add(trees, x, z, 0, turn, clump > 0.55 || edge || pick < 0.5 ? tk('aspen') : pick < 0.8 ? tk('fir_young') : tk('pine'), size);
          } else if (ground === RURAL.lawn) {
            if (roll < 0.05 && free(x, z, 1.5, ROAD_GAP)) add(trees, x, z, 0, turn, pick < 0.5 ? tk('aspen') : tk('fir'), size);
          }
        }
      }
      // Undergrowth, logs and rocks: in the trees, along the verges, a few in the meadows.
      for (let gz = 0; gz < CELL; gz += UNDER_STEP) {
        for (let gx = 0; gx < CELL; gx += UNDER_STEP) {
          const x = cx * CELL + gx + rand() * UNDER_STEP, z = cz * CELL + gz + rand() * UNDER_STEP;
          const roll = rand(), pick = rand(), size = rand(), turn = rand() * Math.PI * 2;
          if (relief && reliefInside(relief, x, z) > -2) continue;
          const ground = ruralAt(field, x, z);
          if (ground < 0 || ground === RURAL.gravel || ground === RURAL.dirt || ground === RURAL.lawn) continue;
          const i = cellOf(x, z);
          if (i < 0 || blocked[i] || clearAt(x, z) < UNDER_ROAD_GAP) continue;
          let kind: UnderKind | null = null;
          if (ground === RURAL.meadow) {
            kind = roll < 0.3 ? 'tall_grass' : roll < 0.42 ? 'wildflowers' : roll < 0.45 ? 'boulder_s' : null;
          } else {
            kind = roll < 0.35 ? 'fern' : roll < 0.5 ? 'salal' : roll < 0.56 ? 'stump' : roll < 0.6 ? 'log_fallen' : roll < 0.63 ? 'log_short' : roll < 0.7 ? 'boulder_s' : roll < 0.73 ? 'boulder_m' : null;
            // Now and then a big rock, an outcrop or a cut stump where nothing else went.
            if (!kind && roll > 0.9) kind = pick < 0.25 ? 'boulder_l' : pick < 0.4 ? 'rock_cluster' : pick < 0.55 ? 'rock_slab' : ground === RURAL.woods && pick < 0.8 ? 'stump_cut' : null;
            const reach = kind === 'log_fallen' ? 4.5 : kind === 'boulder_m' ? 1.2 : kind === 'boulder_l' || kind === 'rock_cluster' ? 2.2 : kind === 'rock_slab' ? 3.2 : 0;
            if (kind && reach && !free(x, z, reach, UNDER_ROAD_GAP + 2)) kind = null;
          }
          if (kind) add(under, x, z, 0, turn, uk(kind), size + pick * 0.01);
        }
      }
    }
  }
  return { trees, under, trunks: trunksOf(trees, under, b) };
}

function singleConifer(pick: number): number {
  return FOREST_KINDS.indexOf(pick < 0.5 ? 'fir' : pick < 0.75 ? 'spruce' : pick < 0.92 ? 'pine' : 'fir_young');
}

/**
 * Low, damp ground (a slow wobble over the valley, wetter toward the north
 * creek and the gorge): where the cedars grow. 0..1 and up.
 */
export function dampAt(x: number, z: number): number {
  return 0.5 + 0.35 * Math.sin(x * 0.0093 + 0.4) * Math.sin(z * 0.0071 - 1.2) + 0.25 * Math.sin((x - z) * 0.0047 + 2.1) - z * 0.00018;
}

/** Dry, open ground (the pines' stands) and the spruces' (cold ground toward the north and the ring): 0..1. */
const dryAt = (x: number, z: number) => 0.5 + 0.5 * Math.sin(x * 0.0061 - 0.8) * Math.sin(z * 0.0083 + 0.5);
const coldAt = (x: number, z: number) => 0.5 + 0.4 * Math.sin(x * 0.0057 + 2.3) * Math.sin(z * 0.0049 - 0.3) - z * 0.0003;

/** The deep forest's stand here: firs mostly, pines on dry ground, spruces on cold. */
function standKind(x: number, z: number): number {
  if (dampAt(x, z) < 0.62 && dryAt(x, z) > 0.72) return FOREST_KINDS.indexOf('pine_stand');
  if (coldAt(x, z) > 0.72) return FOREST_KINDS.indexOf('spruce_stand');
  return FOREST_KINDS.indexOf('fir_stand');
}

/**
 * A single tree in the forest or open woods: cedars on damp ground, the
 * old growth (a broken top) deep in where no road comes near, a snag now
 * and then, else the conifers' mix.
 */
function single(pick: number, x: number, z: number, ground: number, clear: number): number {
  if (pick > 0.975) return FOREST_KINDS.indexOf('snag');
  if (dampAt(x, z) > 0.78 && pick < 0.6) return FOREST_KINDS.indexOf('cedar');
  if (ground === RURAL.forest && clear > TALL_FROM_ROAD && pick > 0.4 && pick < 0.5) return FOREST_KINDS.indexOf('fir_tall');
  return singleConifer(pick);
}

/** Within ~14 m of the trees' edge, on the meadow's side? */
function meadowEdge(field: IslandField, x: number, z: number): boolean {
  for (let k = 0; k < 4; k++) {
    const g = ruralAt(field, x + EDGE_X[k], z + EDGE_Z[k]);
    if (g === RURAL.forest || g === RURAL.woods) return true;
  }
  return false;
}
const EDGE_X = [14, -14, 0, 0], EDGE_Z = [0, 0, 14, -14];

/** One more single tree: the old growth drawn a little under its model's height. */
function addSingle(s: Scatter, x: number, z: number, heading: number, kind: number, size: number): void {
  add(s, x, z, 0, heading, kind, size);
  if (kind === FOREST_KINDS.indexOf('fir_tall')) s.height[s.count - 1] *= TALL_HEIGHT;
}

function scatter(cap: number): Scatter {
  return { count: 0, x: new Float32Array(cap), z: new Float32Array(cap), y: new Float32Array(cap), heading: new Float32Array(cap), scale: new Float32Array(cap), height: new Float32Array(cap), kind: new Uint8Array(cap) };
}

/** One more into the scatter (dropped past its capacity, which the tests keep well clear of). */
function add(s: Scatter, x: number, z: number, y: number, heading: number, kind: number, size: number): void {
  if (s.count >= s.x.length) return;
  const i = s.count++;
  s.x[i] = x;
  s.z[i] = z;
  s.y[i] = y;
  s.heading[i] = heading;
  // A spread of sizes: 0.8 to 1.2 across, the height its own a little.
  s.scale[i] = 0.8 + size * 0.4;
  s.height[i] = s.scale[i] * (0.92 + ((size * 7.31) % 1) * 0.16);
  s.kind[i] = kind;
}

/** Trunk circles of a scatter: x, z, r. */
function trunksOf(trees: Scatter, under: Scatter, b: { minX: number; minZ: number; maxX: number; maxZ: number }): TrunkGrid {
  const xs: number[] = [], zs: number[] = [], rs: number[] = [];
  const stands = new Map<number, number[]>([
    [FOREST_KINDS.indexOf('fir_stand'), STAND_TRUNKS],
    [FOREST_KINDS.indexOf('pine_stand'), PINE_STAND_TRUNKS],
    [FOREST_KINDS.indexOf('spruce_stand'), SPRUCE_STAND_TRUNKS],
  ]);
  const cedar = FOREST_KINDS.indexOf('cedar');
  for (let i = 0; i < trees.count; i++) {
    const spots = stands.get(trees.kind[i]);
    if (!spots) {
      xs.push(trees.x[i]);
      zs.push(trees.z[i]);
      rs.push(trees.kind[i] === cedar ? CEDAR_TRUNK_R : TRUNK_R);
      continue;
    }
    // A stand's trunks (forest.glb's), turned and scaled with it.
    const s = trees.scale[i], c = Math.cos(trees.heading[i]), sn = Math.sin(trees.heading[i]);
    for (let k = 0; k < spots.length; k += 2) {
      const lx = spots[k] * s, lz = spots[k + 1] * s;
      xs.push(trees.x[i] + lx * c + lz * sn);
      zs.push(trees.z[i] - lx * sn + lz * c);
      rs.push(STAND_TRUNK_R);
    }
  }
  const log = UNDER_KINDS.indexOf('log_fallen');
  const rocks = new Map<number, number>([
    [UNDER_KINDS.indexOf('boulder_m'), 0.8],
    [UNDER_KINDS.indexOf('boulder_l'), 1.5],
    [UNDER_KINDS.indexOf('rock_cluster'), 1.8],
  ]);
  for (let i = 0; i < under.count; i++) {
    const rock = rocks.get(under.kind[i]);
    if (rock !== undefined) {
      xs.push(under.x[i]);
      zs.push(under.z[i]);
      rs.push(rock * under.scale[i]);
    } else if (under.kind[i] === log) {
      // A fallen log along its heading: three circles.
      const fx = Math.sin(under.heading[i]), fz = Math.cos(under.heading[i]);
      for (const a of [-2.6, 0, 2.6]) {
        xs.push(under.x[i] + fx * a * under.scale[i]);
        zs.push(under.z[i] + fz * a * under.scale[i]);
        rs.push(0.4);
      }
    }
  }
  return new TrunkGrid(Float32Array.from(xs), Float32Array.from(zs), Float32Array.from(rs), b);
}

/** Cell of the trunk grid, m. */
const TRUNK_CELL = 16;

/**
 * Solid circles (trunks, a stand's core, boulders, logs) in a uniform grid
 * of typed arrays: each cell's circles listed once (a circle in every cell
 * its box touches). Queried with circles, allocation-free.
 */
export class TrunkGrid implements CircleObstacles {
  private readonly cols: number;
  private readonly rows: number;
  private readonly minX: number;
  private readonly minZ: number;
  /** Per cell, its first entry in `list`; cols * rows + 1 long. */
  private readonly start: Int32Array;
  private readonly list: Int32Array;

  constructor(
    readonly x: Float32Array,
    readonly z: Float32Array,
    readonly r: Float32Array,
    b: { minX: number; minZ: number; maxX: number; maxZ: number },
  ) {
    this.minX = b.minX;
    this.minZ = b.minZ;
    this.cols = Math.max(1, Math.ceil((b.maxX - b.minX) / TRUNK_CELL));
    this.rows = Math.max(1, Math.ceil((b.maxZ - b.minZ) / TRUNK_CELL));
    const n = this.cols * this.rows;
    const counts = new Int32Array(n + 1);
    const each = (i: number, fn: (cell: number) => void) => {
      const c0 = this.col(x[i] - r[i]), c1 = this.col(x[i] + r[i]);
      const r0 = this.row(z[i] - r[i]), r1 = this.row(z[i] + r[i]);
      for (let rr = r0; rr <= r1; rr++) for (let c = c0; c <= c1; c++) fn(rr * this.cols + c);
    };
    for (let i = 0; i < x.length; i++) each(i, (c) => counts[c + 1]++);
    for (let c = 0; c < n; c++) counts[c + 1] += counts[c];
    this.start = counts;
    this.list = new Int32Array(counts[n]);
    const fill = counts.slice(0, n);
    for (let i = 0; i < x.length; i++) each(i, (c) => (this.list[fill[c]++] = i));
  }

  get count(): number {
    return this.x.length;
  }

  private col(x: number): number {
    return Math.min(this.cols - 1, Math.max(0, Math.floor((x - this.minX) / TRUNK_CELL)));
  }

  private row(z: number): number {
    return Math.min(this.rows - 1, Math.max(0, Math.floor((z - this.minZ) / TRUNK_CELL)));
  }

  /** Does a circle at (x, z) of radius `rad` touch a trunk? */
  touches(x: number, z: number, rad: number): boolean {
    const c0 = this.col(x - rad), c1 = this.col(x + rad), r0 = this.row(z - rad), r1 = this.row(z + rad);
    for (let rr = r0; rr <= r1; rr++) {
      for (let c = c0; c <= c1; c++) {
        const cell = rr * this.cols + c;
        for (let k = this.start[cell]; k < this.start[cell + 1]; k++) {
          const i = this.list[k];
          const dx = x - this.x[i], dz = z - this.z[i], rr2 = rad + this.r[i];
          if (dx * dx + dz * dz < rr2 * rr2) return true;
        }
      }
    }
    return false;
  }

  /** Push a circle out of every trunk it overlaps (pos in place); the deepest contact into `out`. */
  resolveCircle(pos: { x: number; z: number }, rad: number, out: Contact): boolean {
    const c0 = this.col(pos.x - rad), c1 = this.col(pos.x + rad), r0 = this.row(pos.z - rad), r1 = this.row(pos.z + rad);
    let found = false;
    for (let rr = r0; rr <= r1; rr++) {
      for (let c = c0; c <= c1; c++) {
        const cell = rr * this.cols + c;
        for (let k = this.start[cell]; k < this.start[cell + 1]; k++) {
          const i = this.list[k];
          const dx = pos.x - this.x[i], dz = pos.z - this.z[i];
          const reach = rad + this.r[i];
          const d2 = dx * dx + dz * dz;
          if (d2 >= reach * reach) continue;
          const d = Math.sqrt(d2);
          const nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0;
          const depth = reach - d;
          pos.x += nx * depth;
          pos.z += nz * depth;
          if (!found || depth > out.depth) {
            out.nx = nx;
            out.nz = nz;
            out.depth = depth;
          }
          found = true;
        }
      }
    }
    return found;
  }
}

/** The trees' and the undergrowth's counts by kind (tests, the perf notes). */
export function forestCounts(f: Forest): Record<string, number> {
  const out: Record<string, number> = {};
  for (let i = 0; i < f.trees.count; i++) out[FOREST_KINDS[f.trees.kind[i]]] = (out[FOREST_KINDS[f.trees.kind[i]]] ?? 0) + 1;
  for (let i = 0; i < f.under.count; i++) out[UNDER_KINDS[f.under.kind[i]]] = (out[UNDER_KINDS[f.under.kind[i]]] ?? 0) + 1;
  return out;
}


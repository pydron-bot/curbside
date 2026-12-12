/**
 * Low Key's paving in one mesh, one draw call: the roads as ribbons along
 * their curved centrelines (asphalt, edge lines, the double yellow, lane
 * dashes, the boulevard's planted median, one-way roads' lanes kerb to
 * kerb, pedestrian streets' paving slabs, stop lines and people's
 * crossings at the junctions (world/crosswalks.ts),
 * junction discs, sidewalks along both kerbs with rounded corners round the
 * junctions, and the car parks and driveways. Each vertex carries what it
 * is and its road coordinates; the fragment shader paints from those.
 *
 * City streets (a map with city lots, RoadGraph.cityStreets) are drawn as
 * the grid City drew its roads: square junctions with round kerb corners
 * (world/junctionShape.ts), crossings just off them, the City's asphalt
 * (render/roadMarksGlsl.ts) with lane arrows and words before the
 * junctions, crossings in their part of town's colours, and the damp road
 * catching the lamps at night.
 */
import { BufferAttribute, BufferGeometry, Mesh, MeshLambertMaterial, NotEqualStencilFunc, ReplaceStencilOp, Vector4, type DataTexture, type Material } from 'three';
import { CITY_LOT_GLSL } from './cityLotGlsl';
import { VALLEY_FOG } from './ruralGlsl';
import { UB_COMMON, UB_STREET_LIGHT, after, replace, useWorldUniforms } from '../shaderLib';
import { ISLAND_GRASS_GLSL } from './grassGlsl';
import type { LowKeyIsland } from '../../world/lowKey';
import { SIDEWALK_W } from '../../world/lowKey';
import { laneOf, ruralRoad, type Pose, type RoadGraph, type RoadKind } from '../../world/roadGraph';
import { CROSSWALK_HALF, crosswalkS, stopLineBack } from '../../world/crosswalks';
import { armOf, junctionArms, kerbIn, outerCorner, roundPoint, walkFrom, type Arm } from '../../world/junctionShape';
import { ARROW, ROAD_MARKS_GLSL, ROAD_WORDS } from '../roadMarksGlsl';
import { LAMP_FIELD_CELL, LAMP_FIELD_SLOTS } from '../../world/lampField';

/** Road flags (aRoad.w, a bit field). */
const ROAD_CAUSEWAY = 1;
const ROAD_ONE_WAY = 2;
const ROAD_PEDESTRIAN = 4;
/** The country's road styles (8 × 1 highway, 2 gravel, 3 dirt): no sidewalk, no zebras. */
const ROAD_STYLE = 8;
const STYLE_OF: Partial<Record<RoadKind, number>> = { highway: 1, gravel: 2, dirt: 3 };
/** A junction's surface: asphalt if any paved road meets there, else gravel if any gravel one does, else dirt. */
function junctionStyle(g: RoadGraph, n: number): number {
  let style = 3;
  for (const e of g.nodes[n].edges) {
    const k = g.edges[e].kind;
    if (!ruralRoad(k) || k === 'highway') return 0;
    if (k === 'gravel') style = 2;
  }
  return style;
}

/** Surface kinds (aKind). */
export const K_ROAD = 0;
const K_JUNCTION = 1;
const K_WALK = 2;
const K_PARK = 3;
const K_DRIVE = 4;
/** Bare concrete: the decks' parapets, sides and columns (islandDecks.ts); u, v in metres, aSurf.w a shade. */
export const K_CONCRETE = 5;

/**
 * Height over the ground, m. The layers are stacked by draw order, not
 * height (the mesh writes no depth): kept under the tyre marks (1.8 cm),
 * contact shadows and ground glows (the player's ring), which draw over it.
 */
const Y_PAVE = 0.008;
const Y_WALK = Y_PAVE;
const Y_PAD = Y_PAVE;
const Y_ROAD = Y_PAVE;
const Y_JUNCTION = Y_PAVE;

/** Draw order, bottom up: the city's sidewalk filler round junctions, sidewalks, car parks and driveways, roads, junctions. */
const L_FILL = 0;
const L_WALK = 1;
const L_PAD = 2;
const L_ROAD = 3;
const L_JUNCTION = 4;

/** A straight run needs no samples between its ends; a bend one wherever it has turned this much since the last, rad (≲1 cm off the curve). */
const BEND_STEP = 0.02;
/** Segments in a kerb's quarter round. */
const ROUND_STEPS = 6;
/** No legend (arrow or word) on a lane end (aMarks.z). */
const NO_ARROW = 5;
/** A lane gets an arrow this often, and a word (one in two of those it could have) as the grid City painted them. */
const ARROW_SHARE = 0.72;
/** The legends reach this far from the junction's middle on the grid City's 16 m roads, where its box ends 8 m out, m. */
const LEGEND_REACH = 27 - 8;

export class Builder {
  pos: number[] = [];
  /** Normals, if any vertex was given one (else all straight up). */
  nrm: number[] = [];
  /** kind, u (across, m), v (along, m), shade (concrete; 0 is 1) */
  a0: number[] = [];
  /** half width, median, lanes, flags (ROAD_* bits) */
  a1: number[] = [];
  /** where the stop lines are at the start and the end, and the crossings' middle lines (v, m; negative: none) */
  a2: number[] = [];
  /** City streets: where the junction boxes end at the start and the end (v, m; negative: none), the lane ends' legends, a per-road seed. */
  a3: number[] = [];
  /** What the next vertices carry in a3. */
  marks: readonly number[] = NONE;
  /** Triangles per layer (L_*), joined bottom up. */
  layers: number[][] = [[], [], [], [], []];
  idx: number[] = this.layers[L_WALK];

  /** Add triangles to `layer` from now on. */
  on(layer: number): void {
    this.idx = this.layers[layer];
  }

  vert(x: number, y: number, z: number, kind: number, u: number, v: number, p1: readonly number[], p2: readonly number[], nx = 0, ny = 1, nz = 0, shade = 0): number {
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.a0.push(kind, u, v, shade);
    this.a1.push(...p1);
    this.a2.push(...p2);
    this.a3.push(...this.marks);
    return this.pos.length / 3 - 1;
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, c, a, c, d);
  }

  /** A flat triangle, wound to face up whatever order its corners come in. */
  tri(a: number, b: number, c: number): void {
    const p = this.pos;
    const cross = (p[b * 3] - p[a * 3]) * (p[c * 3 + 2] - p[a * 3 + 2]) - (p[b * 3 + 2] - p[a * 3 + 2]) * (p[c * 3] - p[a * 3]);
    if (cross < 0) this.idx.push(a, b, c);
    else if (cross > 0) this.idx.push(a, c, b);
  }

  /**
   * The geometry. `topFirst`: the triangles in reverse (the top layer's
   * last triangle first), for drawing with the stencil's first-wins (see
   * createIslandPaving): the same picture as drawing them in order.
   */
  build(topFirst = false): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nrm), 3));
    g.setAttribute('aSurf', new BufferAttribute(new Float32Array(this.a0), 4));
    g.setAttribute('aRoad', new BufferAttribute(new Float32Array(this.a1), 4));
    g.setAttribute('aStops', new BufferAttribute(new Float32Array(this.a2), 4));
    g.setAttribute('aMarks', new BufferAttribute(new Float32Array(this.a3), 4));
    const idx = this.layers.flat();
    if (topFirst) {
      const n = idx.length;
      const rev = new Array<number>(n);
      for (let t = 0; t < n; t += 3) {
        rev[n - 3 - t] = idx[t];
        rev[n - 2 - t] = idx[t + 1];
        rev[n - 1 - t] = idx[t + 2];
      }
      g.setIndex(rev);
    } else g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }
}
const NONE = [0, 0, 0, 0] as const;

/** A map's city (islandGround.ts's zone texture): its sidewalks take the district's paving there, and the buildings' contact shadows. */
export interface UrbanPaving {
  zones: DataTexture;
  origin: [number, number];
  cell: number;
  size: [number, number];
  /** The ground's contact shadows and their square (min x, min z, side). */
  ao?: DataTexture;
  aoInfo?: [number, number, number];
}

/**
 * Where along edge `e`, from `s0` to `s1`, to put a row of vertices: the
 * ends, and between them every 2 m sample where the road has bent BEND_STEP
 * since the last row (none on a straight).
 */
export function ribbonStations(g: RoadGraph, e: number, s0: number, s1: number, out: number[] = []): number[] {
  out.length = 0;
  if (s1 - s0 < 1e-3) return out;
  const n = Math.max(2, Math.ceil((s1 - s0) / 2) + 1);
  out.push(s0);
  let kept = heading(g, e, s0);
  for (let i = 1; i < n - 1; i++) {
    const next = heading(g, e, s0 + ((s1 - s0) * (i + 1)) / (n - 1));
    if (Math.abs(angleDiff(next, kept)) <= BEND_STEP) continue;
    const s = s0 + ((s1 - s0) * i) / (n - 1);
    out.push(s);
    kept = heading(g, e, s);
  }
  out.push(s1);
  return out;
}
const HP: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
const heading = (g: RoadGraph, e: number, s: number): number => (g.centre(e, s, HP), Math.atan2(HP.tz, HP.tx));
const angleDiff = (a: number, b: number): number => {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/**
 * The legend painted on the lanes arriving at node `n` along edge `e`
 * (aMarks.z's code: arrow kind + 6 × (word + 1)), as the grid City did: an
 * arrow on most lanes for a way out that's there, and every other one a word
 * (ONLY on a pure turn lane). NO_ARROW for none.
 */
export function laneLegend(g: RoadGraph, e: number, n: number, reach: number): number {
  const E = g.edges[e];
  const lane = laneOf(e, E.b === n ? 0 : 1);
  // On two-way streets of the City's kind, with room for the legend before the middle of the road.
  if (E.oneway !== 0 || E.median > 0.1 || E.access === 'pedestrian' || E.kind === 'causeway' || E.deck || !g.drivable(lane)) return NO_ARROW;
  if (E.length / 2 < reach + LEGEND_REACH) return NO_ARROW;
  let straight = false, left = false, right = false;
  for (const out of g.lanesFrom(n, OUT_LANES)) {
    if (out >> 1 === e) continue;
    const k = g.turnKind(lane, out);
    if (k === 'straight') straight = true;
    else if (k === 'left') left = true;
    else if (k === 'right') right = true;
  }
  const kinds: number[] = [];
  if (straight) kinds.push(ARROW.straight);
  if (left) kinds.push(ARROW.left);
  if (right) kinds.push(ARROW.right);
  if (straight && left) kinds.push(ARROW.straightLeft);
  if (straight && right) kinds.push(ARROW.straightRight);
  const h = hash(e * 2 + (E.b === n ? 0 : 1));
  const arrow = h < ARROW_SHARE && kinds.length ? kinds[Math.floor(hash(h * 977 + 3) * kinds.length)] : NO_ARROW;
  let word = -1;
  if (hash(h * 613 + 7) < 0.5) {
    const turnOnly = arrow === ARROW.left || arrow === ARROW.right;
    word = turnOnly ? ROAD_WORDS.indexOf('ONLY') : [0, 1, 2, 4][Math.floor(hash(h * 389 + 11) * 4)];
  }
  return arrow + 6 * (word + 1);
}
const OUT_LANES: number[] = [];
const hash = (v: number): number => {
  const x = Math.sin(v * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};

export function createIslandPaving(island: LowKeyIsland, urban: UrbanPaving | null = null): Mesh {
  const g = island.graph;
  const city = g.cityStreets && urban !== null;
  const b = new Builder();
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  const none = NONE;
  const stations: number[] = [];

  for (let e = 0; e < g.edges.length; e++) {
    const E = g.edges[e];
    // A bridge or an overpass is drawn up on its deck (islandDecks.ts), not here.
    if (E.deck) continue;
    const ra = g.nodes[E.a].radius;
    const rb = g.nodes[E.b].radius;
    const armA = city ? armOf(g, e, E.a) : null;
    const armB = city ? armOf(g, e, E.b) : null;
    // The ribbon runs into the junction disc a little (islands), or to where its kerbs reach the box (city streets).
    const s0 = armA ? Math.min(kerbIn(armA, 'right'), kerbIn(armA, 'left')) : Math.max(0, ra - 1);
    const s1 = E.length - (armB ? Math.min(kerbIn(armB, 'right'), kerbIn(armB, 'left')) : Math.max(0, rb - 1));
    const hw = E.width / 2;
    const flags = (E.kind === 'causeway' ? ROAD_CAUSEWAY : 0) | (E.oneway !== 0 ? ROAD_ONE_WAY : 0) | (E.access === 'pedestrian' ? ROAD_PEDESTRIAN : 0) | ((STYLE_OF[E.kind] ?? 0) * ROAD_STYLE);
    const p1 = [hw, E.median, E.lanes, flags];
    // Stop lines short of each junction, on the side arriving there (if traffic does), behind its crossing if it has one.
    const stopA = ra > 0 && g.drivable(e * 2 + 1) ? ra + stopLineBack(g, e * 2 + 1) : -1;
    const stopB = rb > 0 && g.drivable(e * 2) ? E.length - rb - stopLineBack(g, e * 2) : -1;
    const p2 = [stopA, stopB, crosswalkS(g, e, E.a), crosswalkS(g, e, E.b)];
    if (city) {
      const legendA = armA ? laneLegend(g, e, E.a, armA.reach) : NO_ARROW;
      const legendB = armB ? laneLegend(g, e, E.b, armB.reach) : NO_ARROW;
      b.marks = [armA ? armA.reach : -1, armB ? E.length - armB.reach : -1, legendA + 64 * legendB, e % 4096];
    }
    b.on(L_ROAD);
    let prevL = -1, prevR = -1;
    for (const s of ribbonStations(g, e, s0, s1, stations)) {
      g.centre(e, s, P);
      // Right of a→b is (−tz, tx).
      const rx = -P.tz, rz = P.tx;
      const L = b.vert(P.x - rx * hw, Y_ROAD, P.z - rz * hw, K_ROAD, -hw, s, p1, p2);
      const R = b.vert(P.x + rx * hw, Y_ROAD, P.z + rz * hw, K_ROAD, hw, s, p1, p2);
      if (prevL >= 0) b.quad(prevL, prevR, R, L);
      prevL = L;
      prevR = R;
    }
    b.marks = NONE;
    // No sidewalks on a causeway or out in the country (the walkers keep to the verge).
    if (E.kind === 'causeway' || ruralRoad(E.kind)) continue;
    // Sidewalks either side, u running 0 at the kerb out to SIDEWALK_W: on city streets from past the corners' rounds (from the node on a flat side).
    b.on(L_WALK);
    for (const side of [-1, 1]) {
      const w0 = armA ? walkFrom(armA, side > 0 ? 'right' : 'left') : s0;
      const w1 = E.length - (armB ? walkFrom(armB, side > 0 ? 'left' : 'right') : E.length - s1);
      let prevIn = -1, prevOut = -1;
      for (const s of ribbonStations(g, e, w0, w1, stations)) {
        g.centre(e, s, P);
        const rx = -P.tz * side, rz = P.tx * side;
        const kerb = b.vert(P.x + rx * hw, Y_WALK, P.z + rz * hw, K_WALK, 0, s, none, none);
        const out = b.vert(P.x + rx * (hw + SIDEWALK_W), Y_WALK, P.z + rz * (hw + SIDEWALK_W), K_WALK, SIDEWALK_W, s, none, none);
        if (prevIn >= 0) {
          b.tri(prevIn, kerb, out);
          b.tri(prevIn, out, prevOut);
        }
        prevIn = kerb;
        prevOut = out;
      }
    }
  }

  // Junctions: the convex hull of where the roads arriving there end
  // (corners cut across like a kerb's radius), over a hull of their sidewalks.
  // City streets: a box with round kerb corners, the hull only filling under the sidewalks.
  const arms = city ? junctionArms(g) : null;
  for (let n = 0; n < g.nodes.length; n++) {
    const N = g.nodes[n];
    if (N.radius <= 0) continue;
    const causeway = N.edges.some((e) => g.edges[e].kind === 'causeway');
    const road: number[] = [];
    const walk: number[] = [];
    for (const e of N.edges) {
      const E = g.edges[e];
      const d = Math.min(N.radius, E.length / 2);
      g.centre(e, E.a === n ? d : E.length - d, P);
      const hw = E.width / 2;
      // No sidewalk up a deck's ramp, nor on a country road.
      const ww = E.deck || ruralRoad(E.kind) ? hw : hw + SIDEWALK_W;
      for (const side of [-1, 1]) {
        road.push(P.x - P.tz * hw * side, P.z + P.tx * hw * side);
        walk.push(P.x - P.tz * ww * side, P.z + P.tx * ww * side);
      }
    }
    // A country junction's surface (its style, in the road's flags' place).
    const jp1 = [0, 0, 0, junctionStyle(g, n) * ROAD_STYLE];
    const fan = (pts: number[], kind: number, y: number, u: number) => {
      const hull = convexHull(pts);
      const p1 = kind === K_JUNCTION ? jp1 : none;
      const c = b.vert(N.x, y, N.z, kind, u, 0, p1, none);
      const ring = [];
      for (let k = 0; k < hull.length; k += 2) ring.push(b.vert(hull[k], y, hull[k + 1], kind, u, k, p1, none));
      // The hull runs anticlockwise in (x, z); from above (+y) that's clockwise: wind c, k+1, k.
      for (let k = 0; k < ring.length; k++) b.idx.push(c, ring[(k + 1) % ring.length], ring[k]);
    };
    const junction = arms?.[n];
    if (junction && !causeway) {
      b.on(L_FILL);
      fan(walk, K_WALK, Y_WALK, SIDEWALK_W);
      cityJunction(b, g, n, junction);
      continue;
    }
    b.on(L_WALK);
    if (!causeway) fan(walk, K_WALK, Y_WALK, SIDEWALK_W);
    b.on(L_JUNCTION);
    fan(road, K_JUNCTION, Y_JUNCTION, 0);
  }

  // Car parks and driveways.
  b.on(L_PAD);
  for (const p of island.pads) {
    const s = Math.sin(p.rot), c = Math.cos(p.rot);
    const kind = p.bays ? K_PARK : K_DRIVE;
    const pr = [p.w / 2, p.d / 2, 0, 0];
    const corner = (u: number, v: number) => b.vert(p.x + c * u + s * v, Y_PAD, p.z - s * u + c * v, kind, u, v, pr, none);
    const v0 = corner(-p.w / 2, -p.d / 2);
    const v1 = corner(p.w / 2, -p.d / 2);
    const v2 = corner(p.w / 2, p.d / 2);
    const v3 = corner(-p.w / 2, p.d / 2);
    b.idx.push(v0, v2, v1, v0, v3, v2);
  }

  // Its layers stack by draw order, not depth: none written (nor by the
  // ground, islandGround.ts), so marks on the road a centimetre up still draw
  // over it. Drawn top layer first, each pixel only by the first triangle to
  // reach it (the stencil), and before the ground, which skips what it
  // covered (islandGround.ts): every pixel of the street is shaded once, not
  // by the ground and each layer in turn (on the iPhone the City's paving
  // and ground drew ~1.7 fragments per pixel, the GPU's biggest cost).
  const geo = b.build(true);
  const mat = pavingMaterial(false, urban, city, g.edges.some((E) => ruralRoad(E.kind)));
  coverStencil(mat);
  const mesh = new Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.renderOrder = PAVING_ORDER;
  mesh.name = 'island-paving';
  return mesh;
}

/** Draw order: the paving, then the ground (islandGround.ts GROUND_ORDER), after everything opaque that stands on them. */
export const PAVING_ORDER = 1;
/** The stencil value the paving leaves where it's drawn; the ground keeps off it. */
export const PAVED = 1;

/** Draw only where nothing paved yet, and mark it paved: the first triangle to reach a pixel is the one seen. */
function coverStencil(mat: Material): void {
  mat.stencilWrite = true;
  mat.stencilRef = PAVED;
  mat.stencilFunc = NotEqualStencilFunc;
  mat.stencilZPass = ReplaceStencilOp;
}

/**
 * A city junction: the box (a fan from the node through each arm's kerb
 * ends), the asphalt out to each corner's round, and the sidewalk round
 * it out to the pavements' outer corner (u, the distance from the kerb,
 * for the kerb's lip).
 */
function cityJunction(b: Builder, g: RoadGraph, n: number, arms: readonly Arm[]): void {
  const N = g.nodes[n];
  const none = NONE;
  const ring: number[] = [];
  for (const a of arms) {
    for (const side of ['left', 'right'] as const) {
      const c = side === 'right' ? a.right : a.left;
      const s = side === 'right' ? 1 : -1;
      // Right of the way out is (−dz, dx).
      const x = c ? c.cx : N.x + a.dx * a.reach - a.dz * a.hw * s;
      const z = c ? c.cz : N.z + a.dz * a.reach + a.dx * a.hw * s;
      ring.push(b.vert(x, Y_JUNCTION, z, K_JUNCTION, 0, 0, none, none));
    }
  }
  b.on(L_JUNCTION);
  const mid = b.vert(N.x, Y_JUNCTION, N.z, K_JUNCTION, 0, 0, none, none);
  for (let k = 0; k < ring.length; k++) b.tri(mid, ring[k], ring[(k + 1) % ring.length]);
  const p = { x: 0, z: 0 };
  for (const a of arms) {
    const c = a.right;
    if (!c || c.r <= 0) continue;
    // Asphalt from where the kerbs meet out to the round.
    b.on(L_JUNCTION);
    const apex = b.vert(c.cx, Y_JUNCTION, c.cz, K_JUNCTION, 0, 0, none, none);
    const round: number[] = [];
    for (let k = 0; k <= ROUND_STEPS; k++) {
      roundPoint(c, k / ROUND_STEPS, p);
      round.push(b.vert(p.x, Y_JUNCTION, p.z, K_JUNCTION, 0, 0, none, none));
    }
    for (let k = 0; k < ROUND_STEPS; k++) b.tri(apex, round[k], round[k + 1]);
    // The sidewalk round the corner: from the kerb's round out to the pavements' corner.
    b.on(L_WALK);
    const q = outerCorner(c, SIDEWALK_W, { x: 0, z: 0 });
    const arc = (c.r * (Math.PI - c.phi)) / ROUND_STEPS;
    let prev = -1, prevX = 0, prevZ = 0;
    for (let k = 0; k <= ROUND_STEPS; k++) {
      roundPoint(c, k / ROUND_STEPS, p);
      const kerb = b.vert(p.x, Y_WALK, p.z, K_WALK, 0, k * arc, none, none);
      if (prev >= 0) {
        const u = Math.hypot(q.x - (p.x + prevX) / 2, q.z - (p.z + prevZ) / 2);
        const corner = b.vert(q.x, Y_WALK, q.z, K_WALK, u, (k - 0.5) * arc, none, none);
        b.tri(corner, prev, kerb);
      }
      prev = kerb;
      prevX = p.x;
      prevZ = p.z;
    }
  }
}

/**
 * A hole through the decks over the player when they're under one (x, y, z
 * of their feet, radius; radius 0: none), so a bridge never hides who you
 * are (Look.render sets it each frame).
 */
export const DECK_HOLE = { value: new Vector4() };

/**
 * The paving's material: painted from each vertex's kind and road
 * coordinates. The decks' (islandDecks.ts) is the same program writing
 * depth, so what's under a deck stays under it.
 */
export function pavingMaterial(depthWrite: boolean, urban: UrbanPaving | null = null, city = false, country = false): MeshLambertMaterial {
  const mat = new MeshLambertMaterial({ color: '#ffffff', depthWrite });
  mat.onBeforeCompile = (shader) => {
    useWorldUniforms(shader);
    shader.uniforms.uDeckHole = DECK_HOLE;
    if (urban) {
      shader.uniforms.uZones = { value: urban.zones };
      shader.uniforms.uZoneOrigin = { value: urban.origin };
      shader.uniforms.uZoneSize = { value: urban.size };
      shader.defines = { ...shader.defines, URBAN: '', FIELD_CELL: urban.cell.toFixed(3) };
      if (city && urban.ao && urban.aoInfo) {
        shader.uniforms.uAo = { value: urban.ao };
        shader.uniforms.uAoInfo = { value: urban.aoInfo };
        shader.defines.CITY_STREETS = '';
      }
    }
    // Country roads (Northridge's) only where the map has them: Direct3D (ANGLE on Windows) inlines
    // every call, and a road shader carrying them everywhere lost the GL context on load there.
    if (country) shader.defines = { ...shader.defines, COUNTRY_ROADS: '', VALLEY_FOG: VALLEY_FOG.toFixed(2) };
    shader.vertexShader = after(
      shader.vertexShader,
      '#include <common>',
      `attribute vec4 aSurf;
      attribute vec4 aRoad;
      attribute vec4 aStops;
      attribute vec4 aMarks;
      varying vec4 vSurf;
      varying vec4 vRoad;
      varying vec4 vStops;
      varying vec4 vMarks;
      varying vec3 vPaveW;`,
    );
    shader.vertexShader = after(
      shader.vertexShader,
      '#include <project_vertex>',
      `vSurf = aSurf; vRoad = aRoad; vStops = aStops; vMarks = aMarks;
      vPaveW = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
    );
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <common>',
      `varying vec4 vSurf;
      varying vec4 vRoad;
      varying vec4 vStops;
      varying vec4 vMarks;
      varying vec3 vPaveW;
      ${UB_COMMON}
      ${UB_STREET_LIGHT}
      ${ISLAND_GRASS_GLSL}
      ${urban ? URBAN_PAVING_GLSL : ''}
      ${urban && city ? CITY_STREETS_GLSL : ''}
      ${PAVING_GLSL}
      uniform vec4 uDeckHole;`,
    );
    // Over the player (2 m or more above their feet), a round hole with a dithered rim. Decks only:
    // the paving on the ground is never over anyone, and a discard there would keep the GPU from
    // testing its stencil before shading.
    if (depthWrite) {
      shader.fragmentShader = after(
        shader.fragmentShader,
        '#include <clipping_planes_fragment>',
        `if (uDeckHole.w > 0.0 && vPaveW.y > uDeckHole.y + 2.0) {
          float d = length(vPaveW.xz - uDeckHole.xz) / uDeckHole.w;
          if (d < 1.0 && (d < 0.75 || ubHash(floor(gl_FragCoord.xy)) > (d - 0.75) * 4.0)) discard;
        }`,
      );
    }
    shader.fragmentShader = replace(shader.fragmentShader, '#include <color_fragment>', `diffuseColor.rgb = pFog(pSnow(paving())) * ubCloudShade(vPaveW.xz);`);
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <emissivemap_fragment>',
      `vec3 up = vec3(0.0, 1.0, 0.0);
      #ifdef CITY_STREETS
      // The damp road: a glossy share of the lamps' light, and their heads' streaks in it.
      vec3 pLamp = ubStreetLight(vPaveW, up);
      totalEmissiveRadiance += pGlow + diffuseColor.rgb * pLamp + pSheen * 0.3 * pLamp + (diffuseColor.rgb + pSheen * 0.25) * (ubSirenWash(vPaveW, up) + ubBlastFlash(vPaveW, up));
      if (pSheen > 0.0) totalEmissiveRadiance += uLampColor * (pLampGlints(vPaveW.xz) * pSheen * (0.55 + 0.6 * uWetness));
      #else
      totalEmissiveRadiance += diffuseColor.rgb * (ubStreetLight(vPaveW, up) + ubSirenWash(vPaveW, up) + ubBlastFlash(vPaveW, up));
      #endif`,
    );
  };
  const key = (urban ? (city ? 'curbside-island-paving-city' : 'curbside-island-paving-urban') : 'curbside-island-paving') + (country ? '-country' : '') + (depthWrite ? '-deck' : '');
  mat.customProgramCacheKey = () => key;
  return mat;
}

/** The city's sidewalks: the paving of the district they're in (cityLotGlsl.ts), from the ground's zone texture. */
const URBAN_PAVING_GLSL = /* glsl */ `
vec3 srgb(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }
uniform sampler2D uZones;
uniform vec2 uZoneOrigin;
uniform vec2 uZoneSize;
${CITY_LOT_GLSL}
/** The district's paving style at w (districts.ts PAVINGS), or -1 off the city. */
float urbanPaving(vec2 w) {
  vec2 c = floor((w - uZoneOrigin) / FIELD_CELL);
  if (c.x < 0.0 || c.y < 0.0 || c.x >= uZoneSize.x || c.y >= uZoneSize.y) return -1.0;
  vec4 z = texelFetch(uZones, ivec2(c), 0) * 255.0;
  return z.r > 0.5 ? z.g : -1.0;
}
/** The district at w (DISTRICTS index), or -1 off the city. */
float urbanDistrict(vec2 w) {
  vec2 c = floor((w - uZoneOrigin) / FIELD_CELL);
  if (c.x < 0.0 || c.y < 0.0 || c.x >= uZoneSize.x || c.y >= uZoneSize.y) return -1.0;
  return texelFetch(uZones, ivec2(c), 0).b * 255.0;
}
`;

/**
 * City streets (RoadGraph.cityStreets): the grid City's road, in a road's
 * u (across, + right of a→b) and v (along). vMarks: where the junction boxes
 * end at the start and the end (v; negative: a dead end), the two ends'
 * legends (arrow + 6 × (word + 1), the b end's × 64), a seed. Positions
 * along are measured as on the grid's 16 m roads, from the junction's
 * middle with its box 8 m out (aa), so the patches, crossings, stop lines,
 * arrows and words sit where the grid put them.
 */
const CITY_STREETS_GLSL = /* glsl */ `
uniform sampler2D uAo;
uniform vec3 uAoInfo;
${ROAD_MARKS_GLSL}
/** How glossy the road is here at night, and light it gives off (puddles), set by paving(). */
float pSheen = 0.0;
vec3 pGlow = vec3(0.0);

float pAo(vec2 w) { return texture(uAo, (w - uAoInfo.xy) / uAoInfo.z).r; }

/** One lamp head's streak in the damp road (the grid ground's gGlint). */
float pGlint(vec2 wp, vec2 lamp) {
  float t = cameraPosition.y / (cameraPosition.y + UB_LAMP_H);
  vec2 at = cameraPosition.xz + (lamp - cameraPosition.xz) * t;
  vec2 toward = cameraPosition.xz - at;
  float len = length(toward);
  vec2 u = len > 0.01 ? toward / len : vec2(0.0, 1.0);
  vec2 d = wp - at;
  float along = dot(d, u);
  float across = d.x * u.y - d.y * u.x;
  float a = along > 0.0 ? along / 3.6 : along / 1.3;
  return exp(-a * a - (across * across) / 0.16);
}

/** The streaks of the lamp heads listed for wp's cell (the lamp table, world/lampField.ts). */
float pLampGlints(vec2 wp) {
  ivec2 c = ivec2(floor((wp - uLampGridInfo.xy) * ${(1 / LAMP_FIELD_CELL).toFixed(6)}));
  if (c.x < 0 || c.y < 0 || float(c.x) >= uLampGridInfo.z || float(c.y) >= uLampGridInfo.w) return 0.0;
  float sum = 0.0;
  for (int k = 0; k < ${LAMP_FIELD_SLOTS / 2}; k++) {
    vec4 h = texelFetch(uLampGrid, ivec2(c.x * ${LAMP_FIELD_SLOTS / 2} + k, c.y), 0);
    if (h.x > 9.0e4) break;
    sum += pGlint(wp, h.xy);
    if (h.z < 9.0e4) sum += pGlint(wp, h.zw);
  }
  return sum;
}

/** Rain: everything darker, puddles (most along the gutters: gutter 1) get Fresnel sky/sun reflection and Lagarde ripple normals. */
vec3 pWet(vec2 w, vec3 c, float gutter) {
  if (uWetness <= 0.0) return c;
  float puddle = smoothstep(0.74 - 0.12 * uWetness, 0.82 - 0.12 * uWetness, ubFbm(w * 0.35 + 20.0)) * uWetness * gutter;
  c *= 1.0 - 0.35 * uWetness - 0.45 * puddle;
  vec3 pv = normalize(cameraPosition - vPaveW);
  vec2 ripSlope = vec2(0.0);
  float rippleRing = 0.0;
  if (uRain > 0.02 && puddle > 0.01) {
    vec2 cell = floor(w / 0.9);
    vec2 at = (cell + 0.25 + 0.5 * vec2(ubHash(cell), ubHash(cell + 7.0))) * 0.9;
    float t = fract(uTime * 0.9 + ubHash(cell + 3.0));
    vec2 dVec = w - at;
    float dLen = length(dVec) + 1e-4;
    float ring = 1.0 - smoothstep(0.0, 0.04, abs(dLen - t * 0.42));
    rippleRing = ring * (1.0 - t) * step(ubHash(cell + 11.0), uRain);
    ripSlope = (dVec / dLen) * sin((dLen - t * 0.42) * 38.0) * rippleRing * 0.24;
  }
  vec3 pN = normalize(vec3(ripSlope.x, 1.0, ripSlope.y));
  float pFres = 0.04 + 0.96 * pow(1.0 - clamp(dot(pN, pv), 0.0, 1.0), 4.0);
  vec3 pHalf = normalize(pv + normalize(uSunDir));
  float pSunSpec = pow(max(dot(pN, pHalf), 0.0), 72.0) * (1.0 - uNight) * max(uSunDir.y, 0.0);
  pGlow += puddle * (uSkyTint * (0.04 + 0.22 * pFres) * (1.0 - uNight) + (vec3(0.10, 0.13, 0.20) * (0.08 + 0.28 * pFres) + uLampColor * 0.05 * pFres) * uNight + vec3(1.0, 0.95, 0.85) * pSunSpec * 0.45);
  if (rippleRing > 0.001) {
    pGlow += puddle * rippleRing * (uSkyTint * 0.08 * (1.0 - uNight) + (vec3(0.28, 0.34, 0.46) * 0.22 + uLampColor * 0.10) * uNight);
  }
  return c;
}

/** Night damp: a darker road with glossy patches, most along the gutters (kerb: m in from the kerb). */
vec3 pDamp(vec2 w, vec3 c, float kerb) {
  if (uNight <= 0.01) return c;
  float damp = smoothstep(0.42, 0.78, ubFbm(w * 0.22 + 7.0));
  float gutterBias = 1.0 - 0.5 * smoothstep(0.8, 4.0, kerb);
  pSheen = uNight * (0.3 + 0.7 * damp) * gutterBias * LK_WET;
  return c * (1.0 - 0.2 * uNight);
}

/** A city street (no median). */
vec3 cityStreet(vec2 w, float u, float v, float hw, float lanes, float oneWay, float px) {
  float av = max(fwidth(v), 0.01);
  float aaA = vMarks.x >= 0.0 ? 8.0 + (v - vMarks.x) : 1.0e4;
  float aaB = vMarks.y >= 0.0 ? 8.0 + (vMarks.y - v) : 1.0e4;
  bool nearA = aaA <= aaB;
  float aa = min(aaA, aaB);
  // Signed along (+ toward the a end's junction) and across, as the grid's a and b.
  float a = nearA ? aa : -aa;
  float b = u;
  // Per-edge constants arrive interpolated (11.99999 as often as 12): round them before
  // they're hashed or decoded, or the patches, trenches, tar snakes, legends and styled
  // crossings flip on and off in hairlines across the road.
  float seg = floor(vMarks.w + 0.5);
  float marks = floor(vMarks.z + 0.5);
  float laneW = hw / lanes * (1.0 + oneWay);
  float laneB = hw * 0.5;
  // The lane arriving at the nearer junction (traffic keeps right; every lane of a one-way road).
  float incoming = oneWay > 0.5 ? 1.0 : step(a * b, 0.0);
  vec3 c = asphalt(w, a, b, 1.0, incoming, laneB, px, seg);

  vec3 white = srgb(0.86, 0.85, 0.80);
  vec3 yellow = srgb(0.88, 0.66, 0.16);
  float edgeIn = hw - 0.4;
  float hasCrossing = step(0.0, nearA ? vStops.z : vStops.w);
  float stopV = nearA ? vStops.x : vStops.y;
  float stopAA = stopV > 0.0 ? (nearA ? 8.0 + stopV - vMarks.x : 8.0 + vMarks.y - stopV) : -1.0;
  // The middle lines start past the stop line (and the crossing).
  float lineFrom = max(hasCrossing > 0.5 ? 12.4 : 8.4, stopAA + 0.5);
  float centre = 0.0;
  float dashes = 0.0;
  if (oneWay > 0.5) {
    float k = (fract((u + hw) / laneW + 0.5) - 0.5) * laneW;
    float acrossL = (u + hw) / laneW;
    dashes = ubLine(k, 0.07, px) * step(0.5, acrossL) * step(acrossL, lanes - 0.5);
  } else {
    centre = (ubLine(b - 0.13, 0.065, px) + ubLine(b + 0.13, 0.065, px)) * step(lineFrom, aa);
    if (lanes > 1.5) dashes = ubLine(abs(b) - laneW, 0.07, px) * step(abs(b), hw - laneW * 0.5);
  }
  dashes *= step(0.55, fract(v / 7.0)) * step(lineFrom, aa);
  // Stop line across the arriving lanes.
  float stop = stopAA > 0.0 ? ubLine(aa - stopAA, 0.2, av) * (oneWay > 0.5 ? ubBand(b, -edgeIn, edgeIn, px) : ubBand(abs(b), 0.35, edgeIn, px)) * incoming : 0.0;
  // Zebra crossing just off the junction's box.
  float inBox = hasCrossing * ubBand(aa, 8.8, 11.3, av) * ubBand(abs(b), 0.0, edgeIn, px);
  float zebra = inBox * ubLine(fract((b + edgeIn) / 1.2) - 0.27, 0.27, px / 1.2);
  // Lane arrows and the odd word on the approach, each lane's own: lu across the lane toward the driver's right.
  float legend = 0.0;
  if (incoming > 0.5 && aa > 13.5 && aa < 27.0 && abs(b) > 1.0) {
    float code = nearA ? mod(marks, 64.0) : floor(marks / 64.0);
    int kind = int(mod(code, 6.0) + 0.5);
    int word = int(floor(code / 6.0) + 0.5) - 1;
    float lu = (fract(abs(b) / laneW) - 0.5) * laneW;
    if (kind < 5) legend = gArrow(lu, 18.8 - aa, kind, px);
    if (word >= 0) legend = max(legend, gWord(lu, 25.6 - aa, word, px));
  }
  float rawWhite = max(max(max(stop, zebra), legend * 0.9), dashes);
  if (rawWhite > 0.001 || centre > 0.001 || inBox > 0.0) {
    float wear = 0.72 + 0.28 * ubNoise(w * 2.3 + 5.0);
    float whiteCover = rawWhite * wear;
    float yellowCover = centre * wear;
    vec4 paint = vec4(whiteCover >= yellowCover ? white : yellow, max(whiteCover, yellowCover));
    // About one crossing in four is painted in its part of town's style, faded; the rest stay white.
    if (inBox > 0.0 && stop < 0.5 && yellowCover < 0.5 && ubHash(vec2(seg, sign(a) * 3.0 + 17.0)) < 0.26) {
      float district = urbanDistrict(w);
      if (district >= 0.0) paint = gStyledCrossing(district, floor((b + edgeIn) / 1.2), zebra, inBox, white, wear);
    }
    c = mix(c, paint.rgb, paint.a);
  }
  // Gutter: a darker, grimier strip along the kerb.
  float kerb = hw - abs(u);
  c *= 0.72 + 0.28 * smoothstep(0.0, 0.45, kerb);
  c = pDamp(w, c, kerb);
  return pWet(w, c, mix(0.45, 1.0, 1.0 - smoothstep(0.6, 3.0, kerb)));
}

/** A city junction's box: plain asphalt, damp at night. */
vec3 cityJunction(vec2 w, float px) {
  vec3 c = asphalt(w, 0.0, 0.0, 0.0, 0.0, 4.0, px, 0.0);
  c = pDamp(w, c, 4.0);
  return pWet(w, c, 0.45);
}
`;

const PAVING_GLSL = /* glsl */ `
#define CW_HALF ${CROSSWALK_HALF.toFixed(2)}
vec3 srgbP(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }

vec3 asphaltAt(vec2 w) {
  float big = ubNoise(w * 0.05);
  float mid = ubNoise(w * 0.4);
  float fine = ubHash(floor(w * 9.0));
  vec3 c = srgbP(0.31, 0.32, 0.35) * (0.88 + 0.16 * big + 0.08 * mid + 0.07 * fine);
  // Darker patches of newer tar.
  float patch_ = smoothstep(0.72, 0.76, ubNoise(w * 0.07 + 13.0));
  return mix(c, srgbP(0.27, 0.27, 0.29), patch_ * 0.4);
}

/**
 * A country road (Northridge), u across from the middle, v along: the
 * highway's asphalt with white edge lines and a double yellow, a gravel
 * shoulder each side; gravel with two worn tracks and loose edges into the
 * verge; dirt with a grass crown and ruts (puddles in them in the rain).
 * A junction passes a u far from the middle (no tracks, no edge).
 */
#ifdef COUNTRY_ROADS
vec3 countryRoad(vec2 w, float u, float v, float hw, float style, float wpx, float aa, float av) {
  float au = abs(u);
  float edgeWob = (ubNoise(w * 0.8) - 0.5) * 0.9 + (ubNoise(w * 3.1) - 0.5) * 0.3;
  vec3 c;
  float crownMix = 0.0;
  float vergeMix = 0.0;
  if (style < 1.5) {
    c = asphaltAt(w);
    float shoulder = smoothstep(-0.05, 0.05, au - (hw - 1.1) + edgeWob * 0.25);
    if (shoulder > 0.001) {
      vec3 grav = srgbP(0.5, 0.47, 0.42) * (0.8 + 0.35 * ubNoise(w * 7.0));
      c = mix(c, grav, shoulder);
    }
    float paint = ubLine(au - (hw - 1.45), 0.08, aa) * (1.0 - shoulder);
    float y = max(ubLine(u - 0.17, 0.065, aa), ubLine(u + 0.17, 0.065, aa));
    if (y > 0.001) {
      // Passing zones: the near line broken on long stretches.
      float pass = step(0.6, ubNoise(vec2(v * 0.004, 3.0)));
      y = mix(y, max(ubLine(u - 0.17, 0.065, aa), ubLine(u + 0.17, 0.065, aa) * step(0.5, fract(v / 9.0))), pass);
      paint = max(paint, y);
    }
    if (paint > 0.001) {
      vec3 ink = mix(srgbP(0.9, 0.9, 0.86), srgbP(0.93, 0.72, 0.2), y);
      paint *= 0.7 + 0.3 * ubNoise(w * 1.3);
      c = mix(c, ink, paint * 0.9);
    }
    vergeMix = smoothstep(hw - 0.4, hw, au + edgeWob * 0.3);
  } else {
    // The wheels' tracks: a lane each way, the tracks a car's width apart in each.
    float lane = hw * 0.5;
    float t1 = abs(au - (lane - 0.8)), t2 = abs(au - (lane + 0.8));
    float track = 1.0 - smoothstep(0.25, 0.65, min(t1, t2));
    if (style < 2.5) {
      c = mix(srgbP(0.52, 0.49, 0.43), srgbP(0.6, 0.56, 0.48), ubNoise(w * 0.45));
      float fine = 1.0 - smoothstep(0.04, 0.18, wpx);
      if (fine > 0.001) c *= mix(1.0, 0.78 + 0.45 * (ubNoise(w * 11.0) * 0.6 + ubNoise(w * 23.0) * 0.4), fine * (1.0 - track * 0.6));
      c = mix(c, srgbP(0.45, 0.42, 0.37), track * 0.45);
      c = mix(c, c * 0.7, uWetness * 0.5);
      // Loose stones spill into the verge.
      float loose = smoothstep(hw - 1.6, hw - 0.1, au + edgeWob);
      if (loose > 0.001) vergeMix = loose * (0.55 + 0.45 * smoothstep(0.4, 0.6, ubNoise(w * 2.2)));
    } else {
      c = mix(srgbP(0.42, 0.32, 0.21), srgbP(0.5, 0.39, 0.26), ubNoise(w * 0.5));
      c *= 0.9 + 0.2 * ubNoise(w * 4.1);
      c = mix(c, srgbP(0.32, 0.24, 0.16), track * 0.5);
      // Mud and puddles in the ruts in the rain.
      if (uWetness > 0.001) {
        c = mix(c, srgbP(0.2, 0.15, 0.1), uWetness * (0.35 + 0.4 * track));
        float puddle = uWetness * track * smoothstep(0.55, 0.7, ubNoise(w * 0.35 + vec2(0.0, 4.0)));
        c = mix(c, srgbP(0.12, 0.13, 0.15), puddle * 0.8);
      }
      // The grass crown up the middle, and the verge creeping in at the edges.
      if (au < 1.3) {
        float crown = (1.0 - smoothstep(0.35, 0.9, au + (ubNoise(w * 1.7) - 0.5) * 0.5)) * step(au, 50.0);
        crownMix = crown * 0.8;
      }
      vergeMix = smoothstep(hw - 1.2, hw, au + edgeWob);
    }
  }
  // One islandGrass call site (Direct3D inlines every call), skipped across the paved/gravel interior.
  if (crownMix > 0.001 || vergeMix > 0.001) {
    vec3 verge = islandGrass(w, -100.0) * vec3(0.95, 1.0, 0.8);
    if (crownMix > 0.001) c = mix(c, verge * 0.85, crownMix);
    if (vergeMix > 0.001) c = mix(c, verge, vergeMix);
  }
  return c;
}
#endif

vec3 paving() {
  float kind = vSurf.x;
  float u = vSurf.y;
  float v = vSurf.z;
  vec2 w = vPaveW.xz;
  vec2 dw = fwidth(w);
  float wpx = max(dw.x, dw.y);
#ifdef COUNTRY_ROADS
  // One call for a country road or junction (each call is inlined in full on Direct3D).
  {
    float cs = floor(floor(vRoad.w + 0.5) / 8.0);
    bool road = kind < 0.5;
    if (!road && (kind > 1.5 || cs < 1.5)) cs = 0.0;
    float caa = max(fwidth(u), 0.01);
    float cav = max(fwidth(v), 0.01);
    // A junction passes a u far from the middle (no tracks, no edge).
    vec4 r = road ? vec4(u, v, vRoad.x, caa) : vec4(100.0, 0.0, 200.0, 0.01);
    if (cs > 0.5) return countryRoad(w, r.x, r.y, r.z, cs, wpx, r.w, road ? cav : 0.01);
  }
#endif
  vec3 white = srgbP(0.9, 0.9, 0.86);
  vec3 yellow = srgbP(0.93, 0.72, 0.2);
  if (kind < 0.5) {
    // Road: u across (+ right of a→b), v along.
    float hw = vRoad.x;
    float med = vRoad.y;
    float lanes = vRoad.z;
    float flags = floor(vRoad.w + 0.5);
    float causeway = mod(flags, 2.0);
    float oneWay = mod(floor(flags * 0.5), 2.0);
    float au = abs(u);
    float aa = max(fwidth(u), 0.01);
    float av = max(fwidth(v), 0.01);
    if (mod(flags, 8.0) > 3.5) {
      // A pedestrian street: paving slabs kerb to kerb, no markings.
      vec3 c = srgbP(0.76, 0.75, 0.71) * (0.92 + 0.1 * ubNoise(w * 0.9) + 0.04 * ubHash(floor(w * 5.0)));
      float jv = ubLine(fract(v / 1.5) - 0.5, 0.47, max(fwidth(v / 1.5), 0.01));
      float ju = ubLine(fract(u / 1.5) - 0.5, 0.47, max(fwidth(u / 1.5), 0.01));
      return c * (1.0 - 0.12 * (1.0 - jv * ju));
    }
    // One way: its lanes spread over the whole width (no median, no middle line).
    if (oneWay > 0.5) med = 0.0;
#ifdef CITY_STREETS
    // A causeway keeps the island's markings (the City's bridge to Low Key reads as the same road).
    if (med < 0.1 && causeway < 0.5) return cityStreet(w, u, v, hw, lanes, oneWay, wpx);
#endif
    // Inside a people's crossing (the band either side of its middle line)?
    float zebra = 0.0;
    if (vStops.z > 0.0) zebra = max(zebra, 1.0 - smoothstep(CW_HALF - av, CW_HALF + av, abs(v - vStops.z)));
    if (vStops.w > 0.0) zebra = max(zebra, 1.0 - smoothstep(CW_HALF - av, CW_HALF + av, abs(v - vStops.w)));
    vec3 c = asphaltAt(w);
    // Worn darker strips where the wheels run.
    float laneW = (hw - med * 0.5) / lanes * (1.0 + oneWay);
    // Lanes counted from the median (both ways), or from the left kerb (one way).
    float acrossL = oneWay > 0.5 ? (u + hw) / laneW : (au - med * 0.5) / laneW;
    float inLane = fract(acrossL);
    c *= 1.0 - 0.06 * (1.0 - smoothstep(0.08, 0.16, abs(inLane - 0.27))) - 0.06 * (1.0 - smoothstep(0.08, 0.16, abs(inLane - 0.73)));
    float paint = 0.0;
    vec3 ink = white;
    // Edge lines.
    paint = max(paint, ubLine(au - (hw - 0.45), 0.08, aa));
    if (med > 0.1) {
      // The median: a kerbed strip of grass, a yellow line along each side of it.
      if (au < med * 0.5) {
        float kerb = smoothstep(med * 0.5 - 0.35, med * 0.5 - 0.25, au);
        // Paved through where people cross, to wait on halfway.
        if (zebra > 0.0) return mix(srgbP(0.74, 0.73, 0.69) * (0.92 + 0.1 * ubNoise(w * 0.9)), srgbP(0.86, 0.85, 0.8), kerb);
        vec3 grass = islandGrass(w, -100.0);
        return mix(grass, srgbP(0.78, 0.77, 0.72), kerb);
      }
      float y = ubLine(au - (med * 0.5 + 0.35), 0.07, aa);
      ink = mix(ink, yellow, y);
      paint = max(paint, y);
    } else if (oneWay > 0.5) {
      // No middle line: white dashes between every lane, kerb to kerb.
      float k = (fract(acrossL + 0.5) - 0.5) * laneW;
      float dash = ubLine(k, 0.07, aa) * step(0.5, acrossL) * step(acrossL, lanes - 0.5) * step(0.55, fract(v / 7.0));
      paint = max(paint, dash);
    } else if (causeway < 0.5) {
      // Double yellow down the middle.
      float y = max(ubLine(u - 0.17, 0.065, aa), ubLine(u + 0.17, 0.065, aa));
      ink = mix(ink, yellow, y);
      paint = max(paint, y);
    } else {
      float y = ubLine(u, 0.08, aa) * step(0.5, fract(v / 6.0));
      ink = mix(ink, yellow, y);
      paint = max(paint, y);
    }
    // Lane dashes between lanes going the same way.
    if (lanes > 1.5 && oneWay < 0.5) {
      float dash = ubLine(au - (med * 0.5 + laneW), 0.07, aa) * step(0.55, fract(v / 7.0));
      paint = max(paint, dash);
    }
    // Stop lines across the arriving side just short of a junction.
    float stopA = vStops.x;
    float stopB = vStops.y;
    // (All the way across on a one-way road.)
    if (stopA > 0.0 && (u < -med * 0.5 || oneWay > 0.5)) paint = max(paint, ubLine(v - stopA, 0.22, av));
    if (stopB > 0.0 && (u > med * 0.5 || oneWay > 0.5)) paint = max(paint, ubLine(v - stopB, 0.22, av));
    // A zebra over it: bars along the road, 0.6 m on, 0.6 m off, kerb to median (no lane lines through it).
    if (zebra > 0.0) {
      float bar = ubLine(fract(u / 1.2) - 0.5, 0.25, max(fwidth(u / 1.2), 0.01)) * step(med * 0.5 + 0.3, au) * step(au, hw - 0.3);
      paint = mix(paint, bar, zebra);
    }
    // Paint wears through in places.
    paint *= 0.75 + 0.25 * ubNoise(w * 1.3);
    return mix(c, ink, paint * 0.9);
  }
#ifdef CITY_STREETS
  if (kind < 1.5) return cityJunction(w, wpx);
#else
  if (kind < 1.5) return asphaltAt(w);
#endif
  if (kind < 2.5) {
    // Sidewalk: in a city, the district's paving; elsewhere pale concrete slabs with 1.5 m joints.
    vec3 c;
#ifdef URBAN
    float style = urbanPaving(w);
    if (style >= 0.0) {
      c = cityPaving(w, vec2(v, u), style, -u, max(fwidth(v), 0.01));
    } else
#endif
    {
      c = srgbP(0.74, 0.73, 0.69) * (0.92 + 0.1 * ubNoise(w * 0.9) + 0.04 * ubHash(floor(w * 5.0)));
      float joint = ubLine(fract(v / 1.5) - 0.5, 0.47, max(fwidth(v / 1.5), 0.01));
      c *= 1.0 - 0.12 * (1.0 - joint);
    }
    float kerb = 1.0 - smoothstep(0.18, 0.28, u);
    c = mix(c, srgbP(0.86, 0.85, 0.8), kerb);
#ifdef CITY_STREETS
    // The buildings' contact shadows, and the rain.
    c *= mix(0.5, 1.0, pAo(w));
    c = pWet(w, c, 0.2);
#endif
    return c;
  }
  if (kind > 4.5) {
    // Bare concrete (a deck's sides, parapets, columns): weathered panels, joints every 6 m along.
    vec3 c = srgbP(0.67, 0.66, 0.62) * (0.9 + 0.08 * ubNoise(vec2(v * 0.6, u * 1.7) + w * 0.05) + 0.03 * ubHash(floor(vec2(v, u) * 6.0)));
    float joint = ubLine(fract(v / 6.0) - 0.5, 0.49, max(fwidth(v / 6.0), 0.004));
    float shade = vSurf.w > 0.0 ? vSurf.w : 1.0;
    return c * shade * (1.0 - 0.2 * (1.0 - joint));
  }
  // Car parks (bays) and driveways (plain concrete).
  float hu = vRoad.x;
  float hv = vRoad.y;
  if (kind < 3.5) {
    vec3 c = asphaltAt(w) * 1.04;
    float aa = max(fwidth(u), 0.01);
    float bay = ubLine(fract((u + hu) / 2.7) * 2.7 - 1.35, 0.06, aa) * step(-hv + 1.0, v) * step(v, hv - 3.5);
    float back = ubLine(v - (hv - 3.5), 0.06, aa) * step(abs(u), hu - 0.3);
    return mix(c, white, max(bay, back) * 0.85);
  }
  vec3 c = srgbP(0.7, 0.69, 0.65) * (0.9 + 0.12 * ubNoise(w * 1.1));
  float crack = ubLine(fract(v / 3.0) - 0.5, 0.48, 0.02);
  return c * (0.9 + 0.1 * crack);
}

/**
 * Snow lying on the paving (Northridge's showers, uSnow): in drifts as it
 * starts, over most of it as it builds. On a road the wheels keep two dark
 * tracks a lane open and churn the rest to grey slush (a paved one, salted,
 * more than gravel or dirt; a junction all over); its edges and the walks
 * keep it all; the walls of a deck catch little.
 */
vec3 pSnow(vec3 c) {
// Only where it snows (a map with country roads): kept out of the other maps' programs for Direct3D.
#ifndef COUNTRY_ROADS
  return c;
#else
  if (uSnow <= 0.0) return c;
  vec2 w = vPaveW.xz;
  float kind = vSurf.x;
  float s = clamp(uSnow * 1.4 * (0.55 + 0.9 * ubFbm(w * 0.11 + 9.0)) - 0.25, 0.0, 0.95);
  vec3 snow = srgbP(0.8, 0.82, 0.86) * (0.94 + 0.08 * ubNoise(w * 2.3));
  if (kind < 0.5) {
    float style = floor(floor(vRoad.w + 0.5) / 8.0);
    float paved = step(style, 1.5);
    float au = abs(vSurf.y);
    float hw = vRoad.x;
    float lane = hw * 0.5;
    float track = (1.0 - smoothstep(0.3, 0.85, min(abs(au - (lane - 0.8)), abs(au - (lane + 0.8))))) * (0.8 + 0.2 * ubNoise(w * 0.6));
    float onRoad = 1.0 - smoothstep(hw - 1.4, hw - 0.5, au);
    s *= mix(1.0, mix(mix(1.0, 0.35, track), mix(0.6, 0.06, track), paved), onRoad);
    snow = mix(snow, srgbP(0.58, 0.59, 0.61), onRoad * mix(0.25, 0.5, paved));
  } else if (kind < 1.5) {
    // A junction: churned by every turn.
    s *= 0.5;
    snow = mix(snow, srgbP(0.58, 0.59, 0.61), 0.45);
  } else if (kind > 4.5) s *= 0.3;
  return mix(c, snow, s);
#endif
}

/** The valley's dawn fog over a country road (ruralGlsl.ts valleyFog: the same patches as the ground beside it). */
vec3 pFog(vec3 c) {
#ifndef COUNTRY_ROADS
  return c;
#else
  if (uMist < 0.01) return c;
  return mix(c, ubMistColour(), ubMist(vPaveW.xz, 0.0, VALLEY_FOG) * 0.55);
#endif
}
`;

/** Convex hull of points (x0, z0, x1, z1, ...), anticlockwise in (x, z) (Andrew's monotone chain). */
export function convexHull(pts: readonly number[]): number[] {
  const idx: number[] = [];
  for (let i = 0; i < pts.length / 2; i++) idx.push(i);
  idx.sort((a, b) => pts[a * 2] - pts[b * 2] || pts[a * 2 + 1] - pts[b * 2 + 1]);
  const cross = (o: number, a: number, b: number) =>
    (pts[a * 2] - pts[o * 2]) * (pts[b * 2 + 1] - pts[o * 2 + 1]) - (pts[a * 2 + 1] - pts[o * 2 + 1]) * (pts[b * 2] - pts[o * 2]);
  const lower: number[] = [];
  for (const i of idx) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], i) <= 0) lower.pop();
    lower.push(i);
  }
  const upper: number[] = [];
  for (let k = idx.length - 1; k >= 0; k--) {
    const i = idx[k];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], i) <= 0) upper.pop();
    upper.push(i);
  }
  const out: number[] = [];
  for (const i of [...lower.slice(0, -1), ...upper.slice(0, -1)]) out.push(pts[i * 2], pts[i * 2 + 1]);
  return out;
}

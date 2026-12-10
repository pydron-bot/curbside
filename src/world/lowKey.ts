/**
 * Low Key: a long, thin island town (about 950 × 300 m) on curved roads
 * (docs/LOW_KEY.md). Everything here is pure data from a seed, no three.js:
 * the coast, the beach, the road graph (world/roadGraph.ts), the lots and
 * their buildings, piers, street props, parked cars and the spawn.
 *
 * Layout works in a curvilinear frame along the island's spine: `s` metres
 * along it, `t` metres to its left (north). The boulevard runs down the
 * spine with a planted median, a street runs either side of it, and cross
 * streets join the three; the island's ends round off into caps, and a
 * causeway leaves each end over the water.
 */
import { len2 } from '../core/len';
import { mulberry32 } from './random';
import { RoadGraph, sampleCurve, type EdgeSpec, type NodeSpec, type Pose } from './roadGraph';
import { stopLineBack } from './crosswalks';
import type { Obb, Rect } from './city';
import { FIREHOUSE_APRON, FIREHOUSE_D, FIREHOUSE_DOOR_X, FIREHOUSE_W, type FireStation, type Station } from './landmarks';
import type { Area } from './areas';
import type { District } from './districts';
import type { SurfaceKind } from './mapFile';
import { planDecks, type DeckPlan } from './decks';

export type { Obb } from './city';
import type { StreetProp, StreetPropKind } from './streetProps';
import { LAMP_ARM } from './streetLamps';
import { runOnFor } from '../game/crossing';

/** `building`: a city building (its look from `style`: world/cityLots.ts). */
export type LotKind = 'house' | 'trailer' | 'shop' | 'motel' | 'boathouse' | 'lighthouse' | 'police' | 'fire' | 'hospital' | 'building';

export interface Lot {
  kind: LotKind;
  /** Footprint centre; the front faces (sin rot, cos rot), toward its road. */
  x: number;
  z: number;
  rot: number;
  /** Frontage width and depth, m. */
  w: number;
  d: number;
  /** Wall height, m. */
  h: number;
  /** Indices into the island palettes. */
  wall: number;
  roof: number;
  /** Shop sign (index into SIGNS), or -1. */
  sign: number;
  /** 0..1, for small variations (windows, awnings; a city building's wall colour). */
  seed: number;
  /** Drawn as a city building in this district's look (world/cityLots.ts), not as the island's. */
  style?: District;
  /** A city building's roof box, from its map file (mapFile.ts RoofBoxSpec). */
  box?: readonly [number, number, number, number, number] | readonly [];
}

/** A flat paved area: car parks in front of shops, driveways. */
export interface Pad {
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
  /** Painted bays across its width. */
  bays: boolean;
}

export interface Pier {
  /** Where it leaves the shore, and its heading out over the water. */
  x: number;
  z: number;
  rot: number;
  length: number;
  width: number;
  /** A lamp at the end (the teal pools on the water at night). */
  lamp: boolean;
}

export interface Slip {
  /** The pier it's beside (in `piers`), and which side (+1 right of its heading out, −1 left). */
  pier: number;
  side: number;
  /** Where a boat lies in it, bow in to the shore. */
  x: number;
  z: number;
  rot: number;
}

export interface Boat {
  x: number;
  z: number;
  rot: number;
  length: number;
  /** Palette index for the hull stripe. */
  paint: number;
}

export interface ParkSpot {
  x: number;
  z: number;
  heading: number;
  /** Always this vehicle (a map file's `archetype`), never left empty. */
  archetype?: string;
}

/** A shape of ground: land (grass, or one of the city's grounds), sand on the land, or water (a lake, a bay) cut out of it. A closed outline, x, z pairs. */
export interface GroundShape {
  kind: SurfaceKind;
  poly: Float32Array;
  /** 0..1, a city ground's variety (mapFile.ts MapSurface.seed); left out, seeded. */
  seed?: number;
  /** A gorge's floor, m below the ground (mapFile.ts MapSurface.depth); left out, GORGE_DEPTH. */
  depth?: number;
}

/** Is this ground land (grass or a city ground) rather than sand or water? */
export const landKind = (k: SurfaceKind): boolean => k !== 'sand' && k !== 'water';

export interface LowKeyIsland {
  seed: number;
  graph: RoadGraph;
  /** Land, sand and water, painted in order (world/islandField.ts): sand shows only on land, water cuts lakes out of it. */
  shapes: GroundShape[];
  /** The first land outline (the coastline: boats, the seaside) and the first sand (the beach), x, z pairs; empty if none. */
  coast: Float32Array;
  beach: Float32Array;
  /** Named areas (world/areas.ts). */
  areas: Area[];
  lots: Lot[];
  pads: Pad[];
  piers: Pier[];
  boats: Boat[];
  /** The marina's empty slips: a moored boat's place beside a slip pier with none in it (a boat under way can put in there). */
  slips: Slip[];
  props: StreetProp[];
  /** Lamp heads, x, z pairs (posts' heads over the road, pier-end lamps). */
  lamps: number[];
  parked: ParkSpot[];
  spawn: ParkSpot;
  /** The barriers across roads (dead ends, closed and pedestrian roads): the middle of the line, the heading of the drivers it stops, and the width it's lined across less ROAD_END_OVER each side. */
  roadEnds: Array<{ x: number; z: number; heading: number; width: number }>;
  /** The police station (its door on the boulevard's sidewalk, its cruisers' bays) and the fire station (the `fire_station` model), or null. */
  police: Station | null;
  fire: FireStation | null;
  /** The hospital (a boulevard shop taken over): its doors, the ambulance bay at the kerb, its ambulances' bays; or null. */
  hospital: IslandHospital | null;
  /** Respray booths the map places (the bay's middle, facing in); without them a shop with a car park takes one (world/islandExtras.ts). */
  sprays?: ParkSpot[];
  /** Collision: buildings (rotated: `obb`), tree trunks, posts, the causeways' end barriers. */
  obstacles: Rect[];
  /** The street lamps' posts among `obstacles` (by index into `props`): a car at speed knocks one down (systems/poles.ts). */
  posts: Array<{ prop: number; rect: Rect }>;
  /** Bridges and overpasses: their parapets, ramps and columns (world/decks.ts). */
  decks: DeckPlan;
  /** Everything worth drawing, with a margin: the ground and the sea extend past it. */
  bounds: Rect;
}

/** Shop signs: name and neon colour (sRGB hex). */
export const SIGNS: ReadonlyArray<{ name: string; colour: string }> = [
  { name: 'SUNNY SIDE DINER', colour: '#ff5a7a' },
  { name: 'LOW TIDE BAR', colour: '#3fe0ff' },
  { name: 'GULL GAS', colour: '#ffd23f' },
  { name: 'REEF PAWN', colour: '#ffb03f' },
  { name: 'WASH & FOLD', colour: '#8cf0ff' },
  { name: 'SURF SHACK', colour: '#5dff9a' },
  { name: 'TACKLE BOX', colour: '#ff7b3f' },
  { name: 'TIKI LOUNGE', colour: '#ff4fd8' },
  { name: 'KEY LIME PIES', colour: '#b6ff4f' },
  { name: 'SALT & SAND', colour: '#ffe9a8' },
  { name: 'SCOOTERS', colour: '#4fa8ff' },
  { name: 'FROZEN CUSTARD', colour: '#ff9ad5' },
  { name: 'LIQUOR', colour: '#ff3b3b' },
  { name: 'USED CARS', colour: '#ffd23f' },
  { name: 'TATTOO', colour: '#c77dff' },
  { name: 'SHRIMP HUT', colour: '#ff8a5c' },
  { name: 'BAIT & BEER', colour: '#7dffcf' },
  { name: 'LAUNDRY', colour: '#8cf0ff' },
  { name: 'PALM MOTEL', colour: '#ff5a7a' },
  { name: 'MARINA', colour: '#3fe0ff' },
  { name: 'RESPRAY', colour: '#5dff9a' },
  { name: 'POLICE', colour: '#4fa8ff' },
  { name: 'HOSPITAL', colour: '#ff4a5a' },
  // Northridge's (tools/maps/northridge.py): appended, so the island's indices stay put.
  { name: 'GENERAL STORE', colour: '#ffd98a' },
  { name: 'RIDGE GAS', colour: '#5dff9a' },
  { name: 'TIMBER DINER', colour: '#ff6a4f' },
  { name: 'ELK LODGE', colour: '#ffb03f' },
  { name: 'STUMP BAR', colour: '#ff4fd8' },
  { name: 'HARDWARE', colour: '#4fa8ff' },
  { name: 'FEED & SEED', colour: '#b6ff4f' },
  { name: 'TRADING POST', colour: '#ffe9a8' },
  { name: 'BAKERY', colour: '#ff9ad5' },
  { name: 'CHAINSAW ART', colour: '#ff8a5c' },
  { name: 'SALVAGE', colour: '#ffd23f' },
  { name: 'MOTOR LODGE', colour: '#3fe0ff' },
];
/** The island generator's signs: the ones before Northridge's. */
const ISLAND_SIGNS = 23;
export const SIGN_MOTEL = 18;
export const SIGN_MARINA = 19;
export const SIGN_RESPRAY = 20;
export const SIGN_POLICE = 21;
export const SIGN_HOSPITAL = 22;

/** Wall paints (sRGB): Florida pastels and a few whites. */
export const WALLS: readonly string[] = ['#f4c7b8', '#f7e3a1', '#b9e4d0', '#a9d2ef', '#f2b5c9', '#efe9dc', '#d9c2ef', '#f6d0a0', '#c9e8a8', '#ffffff', '#e5d3b3', '#9fd8e0'];
/** Roofs: tin greys, terracotta, browns, faded teal. */
export const ROOFS: readonly string[] = ['#8b9096', '#b45a3c', '#6d4c3d', '#5f8f8a', '#a7a49b', '#7e5a44', '#4f6a7a', '#c0b8a8'];

// --- The frame along the spine ---

const SPINE_CTRL = [
  { x: -420, z: 30 },
  { x: -290, z: -5 },
  { x: -150, z: -25 },
  { x: 0, z: -10 },
  { x: 140, z: 15 },
  { x: 280, z: 5 },
  { x: 400, z: -35 },
];

export const BOULEVARD_W = 24;
export const BOULEVARD_MEDIAN = 4;
export const STREET_W = 12;
export const SIDEWALK_W = 3;
/** An empty marina slip's boat lies this far out along its pier, m. */
const SLIP_ALONG = 15;
/** The side streets' offsets from the spine, m (north +, south −). */
const NORTH_T = 74;
const SOUTH_T = -72;

class Frame {
  readonly xs: number[] = [];
  readonly zs: number[] = [];
  readonly cum: number[] = [];
  readonly length: number;

  constructor() {
    const p = sampleCurve(SPINE_CTRL, 2);
    for (let i = 0; i < p.length; i += 2) {
      this.xs.push(p[i]);
      this.zs.push(p[i + 1]);
      const n = this.xs.length - 1;
      this.cum.push(n === 0 ? 0 : this.cum[n - 1] + len2(p[i] - this.xs[n - 1], p[i + 1] - this.zs[n - 1]));
    }
    this.length = this.cum[this.cum.length - 1];
  }

  /** World point at (s, t); past either end the spine carries on straight. */
  at(s: number, t: number): { x: number; z: number } {
    const n = this.xs.length;
    let i: number;
    if (s <= 0) i = 0;
    else if (s >= this.length) i = n - 2;
    else {
      let lo = 0;
      let hi = n - 1;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (this.cum[m] <= s) lo = m;
        else hi = m;
      }
      i = lo;
    }
    const dx = this.xs[i + 1] - this.xs[i];
    const dz = this.zs[i + 1] - this.zs[i];
    const l = len2(dx, dz) || 1;
    const k = (s - this.cum[i]) / l;
    const tx = dx / l;
    const tz = dz / l;
    // Left of travel (north for the eastward spine) is (tz, −tx).
    return { x: this.xs[i] + dx * k + tz * t, z: this.zs[i] + dz * k - tx * t };
  }

  /** Unit direction of the spine at s. */
  dir(s: number): { x: number; z: number } {
    const a = this.at(s - 1, 0);
    const b = this.at(s + 1, 0);
    const l = len2(b.x - a.x, b.z - a.z) || 1;
    return { x: (b.x - a.x) / l, z: (b.z - a.z) / l };
  }
}

/** Smooth piecewise curve through (u, v) keys. */
function keyed(keys: ReadonlyArray<readonly [number, number]>, u: number): number {
  if (u <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (u <= keys[i][0]) {
      const [u0, v0] = keys[i - 1];
      const [u1, v1] = keys[i];
      const k = (u - u0) / (u1 - u0);
      return v0 + (v1 - v0) * k * k * (3 - 2 * k);
    }
  }
  return keys[keys.length - 1][1];
}

const NORTH_KEYS = [
  [0, 96],
  [0.12, 118],
  [0.4, 124],
  [0.62, 116],
  [0.85, 150],
  [1, 158],
] as const;
const SOUTH_KEYS = [
  [0, 104],
  [0.1, 132],
  [0.42, 134],
  [0.52, 112],
  [0.8, 118],
  [1, 150],
] as const;
/** The beach's width (sand from the waterline inward) along the south shore. */
const BEACH_KEYS = [
  [0, 30],
  [0.06, 44],
  [0.4, 44],
  [0.5, 0],
  [1, 0],
] as const;

function shoreNoise(s: number, salt: number): number {
  return 4 * Math.sin(s / 37 + salt) + 2.5 * Math.sin(s / 13 + salt * 2.3) + 5 * Math.sin(s / 97 + salt * 0.7);
}

// --- Geometry helpers ---

/** Even-odd point-in-polygon. */
export function insidePoly(poly: ArrayLike<number>, x: number, z: number): boolean {
  let inside = false;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2], zi = poly[i * 2 + 1];
    const xj = poly[j * 2], zj = poly[j * 2 + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance from (x, z) to a closed polygon's outline. */
export function polyDistance(poly: ArrayLike<number>, x: number, z: number): number {
  let best = Infinity;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = poly[j * 2], az = poly[j * 2 + 1];
    const dx = poly[i * 2] - ax, dz = poly[i * 2 + 1] - az;
    const l2 = dx * dx + dz * dz || 1;
    let t = ((x - ax) * dx + (z - az) * dz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = ax + dx * t - x, pz = az + dz * t - z;
    const d = px * px + pz * pz;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

/** Corners of an oriented box (x, z pairs). */
export function obbCorners(b: Obb): number[] {
  const s = Math.sin(b.rot), c = Math.cos(b.rot);
  // Local +x is (c, −s), local +z (the facing) is (s, c).
  const out: number[] = [];
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) out.push(b.cx + c * b.hx * u + s * b.hz * v, b.cz - s * b.hx * u + c * b.hz * v);
  return out;
}

/** A parked car's half width and half length, m (about a sedan's). */
const CAR_HALF = [0.95, 2.2] as const;

/** Do two oriented boxes overlap (separating axis test)? */
export function obbOverlap(a: Obb, b: Obb): boolean {
  const ca = obbCorners(a), cb = obbCorners(b);
  for (const r of [a.rot, b.rot]) {
    for (const [ax, az] of [[Math.cos(r), -Math.sin(r)], [Math.sin(r), Math.cos(r)]]) {
      let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
      for (let i = 0; i < 8; i += 2) {
        const p = ca[i] * ax + ca[i + 1] * az;
        const q = cb[i] * ax + cb[i + 1] * az;
        amin = Math.min(amin, p);
        amax = Math.max(amax, p);
        bmin = Math.min(bmin, q);
        bmax = Math.max(bmax, q);
      }
      if (amax < bmin || bmax < amin) return false;
    }
  }
  return true;
}

/** An oriented box's bounding rect, carrying the box for collision. */
export function obbRect(b: Obb): Rect & { obb: Obb } {
  const c = obbCorners(b);
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < 8; i += 2) {
    minX = Math.min(minX, c[i]);
    maxX = Math.max(maxX, c[i]);
    minZ = Math.min(minZ, c[i + 1]);
    maxZ = Math.max(maxZ, c[i + 1]);
  }
  return { minX, minZ, maxX, maxZ, obb: b };
}

// --- The generator ---

const headingOf = (x: number, z: number): number => Math.atan2(x, z);
/** A dead end's barrier (a causeway's far end): this far back from the road's end, m, and this far past either edge. */
const ROAD_END_BACK = 1;
const ROAD_END_OVER = 2;
/** A closed or pedestrian road's barriers: this far out past the stop line, m (its barrels on the line). */
const ROAD_SHUT_OUT = 1.6;

export function generateLowKey(seed = 1337): LowKeyIsland {
  const rand = mulberry32(seed ^ 0x10e4e1);
  const F = new Frame();
  const L = F.length;
  const u = (s: number) => Math.min(1, Math.max(0, s / L));
  const tNorth = (s: number) => keyed(NORTH_KEYS, u(s)) + shoreNoise(s, 1.3);
  const tSouth = (s: number) => -(keyed(SOUTH_KEYS, u(s)) + shoreNoise(s, 4.1));

  // Coast: north shore west → east, the east cap, south shore east → west, the west cap.
  const coastPts: number[] = [];
  const push = (p: { x: number; z: number }) => coastPts.push(p.x, p.z);
  for (let s = 0; s <= L; s += 6) push(F.at(s, tNorth(s)));
  capArc(F, L, tNorth(L), tSouth(L), 1, push);
  for (let s = L; s >= 0; s -= 6) push(F.at(s, tSouth(s)));
  capArc(F, 0, tSouth(0), tNorth(0), -1, push);
  const coast = Float32Array.from(coastPts);

  // Beach: between the south shore and a line its width inland.
  const beachPts: number[] = [];
  const beachEnd = L * 0.5;
  for (let s = -40; s <= beachEnd; s += 6) {
    const w = keyed(BEACH_KEYS, u(s)) + 3 * Math.sin(s / 23);
    const p = F.at(s, tSouth(s) + Math.max(0, w));
    beachPts.push(p.x, p.z);
  }
  for (let s = beachEnd; s >= -40; s -= 6) {
    const p = F.at(s, tSouth(s) - 30);
    beachPts.push(p.x, p.z);
  }
  // Round the west tip: the sand follows the cap's south half.
  const beach = Float32Array.from(beachPts);

  // --- Roads ---
  const nodes: NodeSpec[] = [];
  const edges: EdgeSpec[] = [];
  const node = (p: { x: number; z: number }, signal = false) => (nodes.push({ x: p.x, z: p.z, signal }), nodes.length - 1);
  const wob = () => (rand() - 0.5) * 10;

  // Cross streets: north and south of the boulevard, some lined up into crossroads.
  const sN: number[] = [];
  for (let s = 26 + rand() * 10; s < L - 40; s += 105 + rand() * 30) sN.push(s);
  sN[sN.length - 1] = Math.max(sN[sN.length - 1], L - 60);
  const sS: number[] = [];
  for (let s = 30 + rand() * 10; s < L - 40; s += 110 + rand() * 30) {
    const near = sN.find((v) => Math.abs(v - s) < 35);
    sS.push(near !== undefined && rand() < 0.6 ? near : s);
  }
  sS[sS.length - 1] = Math.max(sS[sS.length - 1], L - 55);
  sS[0] = Math.min(sS[0], sN[0] + 4);

  // Boulevard junctions: every cross street's foot (merging close ones).
  const bS = [...new Set([...sN, ...sS])].sort((a, b) => a - b);
  const bMerged: number[] = [];
  for (const s of bS) if (bMerged.length === 0 || s - bMerged[bMerged.length - 1] > 14) bMerged.push(s);
  const snapB = (s: number) => bMerged.reduce((a, b) => (Math.abs(b - s) < Math.abs(a - s) ? b : a));
  const bNode = new Map<number, number>();
  for (const s of bMerged) {
    const crossroads = sN.some((v) => snapB(v) === s) && sS.some((v) => snapB(v) === s);
    bNode.set(s, node(F.at(s, 0), crossroads));
  }

  // The boulevard's ends: past the last junctions to the island's tips, then causeways over the water.
  const westTip = node(F.at(-tNorth(0) * 0.55, 0));
  const eastEnd = node(F.at(L + 35, 0), true);
  const boulevard = (a: number, b: number, sa: number, sb: number) => {
    const via: Array<{ x: number; z: number }> = [];
    for (let s = sa + 30; s < sb - 15; s += 30) via.push(F.at(s, 0));
    edges.push({ a, b, kind: 'boulevard', width: BOULEVARD_W, median: BOULEVARD_MEDIAN, lanes: 2, major: true, via });
  };
  boulevard(westTip, bNode.get(bMerged[0])!, -tNorth(0) * 0.55, bMerged[0]);
  for (let i = 0; i + 1 < bMerged.length; i++) boulevard(bNode.get(bMerged[i])!, bNode.get(bMerged[i + 1])!, bMerged[i], bMerged[i + 1]);
  boulevard(bNode.get(bMerged[bMerged.length - 1])!, eastEnd, bMerged[bMerged.length - 1], L + 35);

  // West causeway: straight on along the spine, out over the water.
  const wDir = F.dir(0);
  const wTip = F.at(-tNorth(0) * 0.55, 0);
  const westFar = node({ x: wTip.x - wDir.x * 300, z: wTip.z - wDir.z * 300 + 40 });
  // The mainland's bridges are out: a barrier across each causeway's far end.
  nodes[westFar].barrier = true;
  edges.push({ a: westTip, b: westFar, kind: 'causeway', width: 18, lanes: 1, via: [{ x: wTip.x - wDir.x * 120, z: wTip.z - wDir.z * 120 + 4 }] });
  // East causeway: east off the tip, swinging north-east over the water.
  const eTip = F.at(L + 35, 0);
  const eDir = F.dir(L);
  const eastFar = node({ x: eTip.x + eDir.x * 230 + 140, z: eTip.z + eDir.z * 230 - 260 });
  nodes[eastFar].barrier = true;
  edges.push({
    a: eastEnd,
    b: eastFar,
    kind: 'causeway',
    width: 18,
    lanes: 1,
    via: [
      { x: eTip.x + eDir.x * 120, z: eTip.z + eDir.z * 120 - 10 },
      { x: eTip.x + eDir.x * 210 + 50, z: eTip.z + eDir.z * 210 - 110 },
    ],
  });

  // Side streets, with their cross streets down to the boulevard.
  const sideStreet = (ss: number[], t: number): number[] => {
    const ids = ss.map((s) => node(F.at(s, t + wob())));
    for (let i = 0; i + 1 < ids.length; i++) {
      const via: Array<{ x: number; z: number }> = [];
      for (let s = ss[i] + 28; s < ss[i + 1] - 20; s += 28 + rand() * 8) via.push(F.at(s, t + wob() * 0.8));
      edges.push({ a: ids[i], b: ids[i + 1], kind: 'street', width: STREET_W, via });
    }
    for (let i = 0; i < ids.length; i++) {
      const sb = snapB(ss[i]);
      const mid = F.at((ss[i] + sb) / 2 + wob() * 0.6, t / 2 + wob() * 0.4);
      edges.push({ a: bNode.get(sb)!, b: ids[i], kind: 'street', width: STREET_W, via: [mid] });
    }
    return ids;
  };
  const north = sideStreet(sN, NORTH_T);
  const south = sideStreet(sS, SOUTH_T);

  // The east cap's loop round the tip, through the boulevard's end.
  const nLast = sN[sN.length - 1];
  const sLast = sS[sS.length - 1];
  edges.push({ a: north[north.length - 1], b: eastEnd, kind: 'street', width: STREET_W, via: [F.at((nLast + L) / 2 + 20, NORTH_T + 6), F.at(L + 20, 62)] });
  edges.push({ a: eastEnd, b: south[south.length - 1], kind: 'street', width: STREET_W, via: [F.at(L + 25, -60), F.at((sLast + L) / 2 + 20, SOUTH_T - 4)] });
  // The west tip's loop: round the cap from the north street's end to the south street's, crossing the boulevard.
  const wLoopN = node(F.at(-30, 44));
  const wLoopS = node(F.at(-26, -46));
  edges.push({ a: north[0], b: wLoopN, kind: 'street', width: STREET_W, via: [F.at(sN[0] - 30, NORTH_T - 4)] });
  edges.push({ a: wLoopN, b: westTip, kind: 'street', width: STREET_W, via: [F.at(-52, 18)] });
  edges.push({ a: westTip, b: wLoopS, kind: 'street', width: STREET_W, via: [F.at(-50, -20)] });
  edges.push({ a: wLoopS, b: south[0], kind: 'street', width: STREET_W, via: [F.at(sS[0] - 30, SOUTH_T + 4)] });

  const graph = new RoadGraph(nodes, edges);
  const onLand = (x: number, z: number, margin: number) => insidePoly(coast, x, z) && polyDistance(coast, x, z) > margin;
  const onSand = (x: number, z: number) => insidePoly(beach, x, z);
  const roadClear = (x: number, z: number, margin: number) => {
    const h = graph.nearest(x, z, 30, HIT);
    if (!h) return true;
    if (h.node >= 0) return false;
    return h.dist > graph.edges[h.edge].width / 2 + margin;
  };

  // --- Lots along the roads ---
  const lots: Lot[] = [];
  const boxes: Obb[] = [];
  const pads: Pad[] = [];
  const parked: ParkSpot[] = [];
  const free = (b: Obb, margin: number) => {
    const c = obbCorners(b);
    for (let i = 0; i < 8; i += 2) if (!onLand(c[i], c[i + 1], margin) || onSand(c[i], c[i + 1]) || !roadClear(c[i], c[i + 1], SIDEWALK_W + 0.5)) return false;
    if (!onLand(b.cx, b.cz, margin) || !roadClear(b.cx, b.cz, SIDEWALK_W + 0.5)) return false;
    return !boxes.some((o) => obbOverlap(o, b));
  };
  const signs = shuffled(rand, SIGNS.slice(0, ISLAND_SIGNS).map((_, i) => i).filter((i) => i !== SIGN_MOTEL && i !== SIGN_MARINA && i !== SIGN_RESPRAY && i !== SIGN_POLICE && i !== SIGN_HOSPITAL));
  let nextSign = 0;
  let motel = false;

  const P = { x: 0, z: 0, tx: 0, tz: 1 };
  /** Walk one side of an edge, offering a lot every `step` metres to `place` (side +1 right of a→b, −1 left). */
  const walk = (e: number, side: 1 | -1, place: (x: number, z: number, faceRot: number, ox: number, oz: number, nx: number, nz: number) => number) => {
    const E = graph.edges[e];
    const ra = graph.nodes[E.a].radius;
    const rb = graph.nodes[E.b].radius;
    let s = ra + 10;
    while (s < E.length - rb - 10) {
      graph.centre(e, s, P);
      // Outward normal on this side.
      const nx = -P.tz * side;
      const nz = P.tx * side;
      const used = place(P.x, P.z, headingOf(-nx, -nz), P.tx, P.tz, nx, nz);
      s += used > 0 ? used : 6;
    }
  };

  // Shops on the boulevard: set back behind a car park.
  for (let e = 0; e < graph.edges.length; e++) {
    if (graph.edges[e].kind !== 'boulevard') continue;
    for (const side of [1, -1] as const) {
      walk(e, side, (x, z, rot, tx, tz, nx, nz) => {
        if (rand() < 0.18) return 14;
        const isMotel = !motel && rand() < 0.15;
        const w = isMotel ? 34 : 13 + rand() * 9;
        const d = isMotel ? 11 : 11 + rand() * 5;
        const park = 13;
        const off = BOULEVARD_W / 2 + SIDEWALK_W + park + d / 2;
        const b: Obb = { cx: x + nx * off, cz: z + nz * off, hx: w / 2, hz: d / 2, rot };
        if (!free(b, 4)) return 8;
        boxes.push(b);
        const sign = isMotel ? SIGN_MOTEL : signs[nextSign++ % signs.length];
        if (isMotel) motel = true;
        lots.push({ kind: isMotel ? 'motel' : 'shop', x: b.cx, z: b.cz, rot, w, d, h: isMotel ? 6.6 : 4.4 + rand() * 1.2, wall: Math.floor(rand() * WALLS.length), roof: Math.floor(rand() * ROOFS.length), sign, seed: rand() });
        const po = BOULEVARD_W / 2 + SIDEWALK_W + park / 2 + 0.5;
        pads.push({ x: x + nx * po, z: z + nz * po, rot, w: w + 4, d: park, bays: true });
        for (let k = 0; k < 3; k++) {
          if (rand() < 0.45) continue;
          const along = (k - 1) * (w / 3.2);
          parked.push({ x: x + nx * (po + 1.5) + tx * along, z: z + nz * (po + 1.5) + tz * along, heading: rot + Math.PI + (rand() - 0.5) * 0.08 });
        }
        return w + 6 + rand() * 6;
      });
    }
  }

  // Houses and trailers along the streets, a driveway each.
  for (let e = 0; e < graph.edges.length; e++) {
    if (graph.edges[e].kind !== 'street') continue;
    for (const side of [1, -1] as const) {
      walk(e, side, (x, z, rot, tx, tz, nx, nz) => {
        if (rand() < 0.1) return 10;
        const trailer = rand() < 0.22;
        const w = trailer ? 5 : 9 + rand() * 3.5;
        const d = trailer ? 14 : 9 + rand() * 3.5;
        const setback = 5 + rand() * 3;
        const off = STREET_W / 2 + SIDEWALK_W + setback + d / 2;
        const b: Obb = { cx: x + nx * off, cz: z + nz * off, hx: w / 2, hz: d / 2, rot };
        if (!free(b, 3)) return 6;
        boxes.push(b);
        lots.push({ kind: trailer ? 'trailer' : 'house', x: b.cx, z: b.cz, rot, w, d, h: trailer ? 2.8 : 3.1 + rand() * 0.5, wall: Math.floor(rand() * WALLS.length), roof: Math.floor(rand() * ROOFS.length), sign: -1, seed: rand() });
        // A driveway beside the house, sometimes with a car on it.
        const dw = 3.4;
        const side2 = rand() < 0.5 ? 1 : -1;
        const along = side2 * (w / 2 + dw / 2 + 0.4);
        const dOff = STREET_W / 2 + SIDEWALK_W + setback / 2 + 3;
        const dx = x + nx * dOff + tx * along;
        const dz = z + nz * dOff + tz * along;
        const drive: Obb = { cx: dx, cz: dz, hx: dw / 2, hz: 3.5, rot };
        if (free(drive, 2)) {
          pads.push({ x: dx, z: dz, rot, w: dw, d: setback + 6, bays: false });
          if (rand() < 0.45) parked.push({ x: dx, z: dz, heading: rot + (rand() < 0.5 ? 0 : Math.PI) });
        }
        return w + 7 + rand() * 6;
      });
    }
  }

  // --- Piers off the north shore and the beach, a marina at the east ---
  const piers: Pier[] = [];
  const boats: Boat[] = [];
  const slips: Slip[] = [];
  const shoreOut = (s: number, north: boolean) => {
    const t = north ? tNorth(s) : tSouth(s);
    const a = F.at(s, t - (north ? 2 : -2));
    const b = F.at(s, t + (north ? 10 : -10));
    const l = len2(b.x - a.x, b.z - a.z);
    return { x: a.x, z: a.z, rot: headingOf((b.x - a.x) / l, (b.z - a.z) / l) };
  };
  for (let s = 40; s < L * 0.78; s += 34 + rand() * 40) {
    if (rand() < 0.35) continue;
    const p = shoreOut(s, true);
    const length = 16 + rand() * 14;
    piers.push({ ...p, length, width: 2.2, lamp: rand() < 0.6 });
    if (rand() < 0.55) {
      const side = rand() < 0.5 ? 1 : -1;
      const k = 0.55 + rand() * 0.3;
      boats.push({
        x: p.x + Math.sin(p.rot) * length * k + Math.cos(p.rot) * side * 3.2,
        z: p.z + Math.cos(p.rot) * length * k - Math.sin(p.rot) * side * 3.2,
        rot: p.rot + (rand() - 0.5) * 0.2,
        length: 6 + rand() * 4,
        paint: Math.floor(rand() * WALLS.length),
      });
    }
  }
  // The fishing pier off the beach.
  const fp = shoreOut(L * 0.2, false);
  piers.push({ ...fp, length: 70, width: 4, lamp: true });
  const fp2 = shoreOut(L * 0.38, false);
  piers.push({ ...fp2, length: 34, width: 3, lamp: true });
  // Marina: a row of slips off the north shore near the east end, boats in them.
  for (let k = 0; k < 6; k++) {
    const s = L * 0.83 + k * 13;
    const p = shoreOut(s, true);
    piers.push({ ...p, length: 30, width: 2.4, lamp: k % 2 === 0 });
    for (const side of [1, -1]) {
      if (rand() < 0.3) {
        slips.push({
          pier: piers.length - 1,
          side,
          x: p.x + Math.sin(p.rot) * SLIP_ALONG + Math.cos(p.rot) * side * 3.4,
          z: p.z + Math.cos(p.rot) * SLIP_ALONG - Math.sin(p.rot) * side * 3.4,
          rot: p.rot + Math.PI,
        });
        continue;
      }
      const along = 8 + rand() * 16;
      boats.push({
        x: p.x + Math.sin(p.rot) * along + Math.cos(p.rot) * side * 3.4,
        z: p.z + Math.cos(p.rot) * along - Math.sin(p.rot) * side * 3.4,
        rot: p.rot + (rand() < 0.5 ? 0 : Math.PI),
        length: 7 + rand() * 5,
        paint: Math.floor(rand() * WALLS.length),
      });
    }
  }
  // The marina's boathouse on the shore behind the slips.
  {
    const s = L * 0.83 + 32;
    const p = F.at(s, tNorth(s) - 16);
    const d = F.dir(s);
    const rot = headingOf(d.z, -d.x);
    const b: Obb = { cx: p.x, cz: p.z, hx: 11, hz: 6, rot };
    if (!boxes.some((o) => obbOverlap(o, b))) {
      boxes.push(b);
      lots.push({ kind: 'boathouse', x: p.x, z: p.z, rot, w: 22, d: 12, h: 5.5, wall: 9, roof: 3, sign: SIGN_MARINA, seed: rand() });
    }
  }
  // The lighthouse on the south-east point.
  {
    const p = F.at(L + 60, tSouth(L) * 0.72);
    const b: Obb = { cx: p.x, cz: p.z, hx: 3, hz: 3, rot: 0 };
    if (insidePoly(coast, p.x, p.z) && !boxes.some((o) => obbOverlap(o, b))) {
      boxes.push(b);
      lots.push({ kind: 'lighthouse', x: p.x, z: p.z, rot: 0, w: 6, d: 6, h: 22, wall: 9, roof: 1, sign: -1, seed: rand() });
    }
  }

  // --- Street props ---
  const props: StreetProp[] = [];
  const prop = (kind: StreetPropKind, x: number, z: number, heading: number, scale = 1) => props.push({ kind, x, z, heading, scale, phase: rand() * 10, eastWest: false });
  const clearOfLots = (x: number, z: number, r: number) => !boxes.some((b) => len2(b.cx - x, b.cz - z) < Math.max(b.hx, b.hz) + r + 1 && obbOverlap(b, { cx: x, cz: z, hx: r, hz: r, rot: 0 }));
  const padHit = (x: number, z: number) => pads.some((p) => obbOverlap({ cx: p.x, cz: p.z, hx: p.w / 2, hz: p.d / 2, rot: p.rot }, { cx: x, cz: z, hx: 0.6, hz: 0.6, rot: 0 }));

  for (let e = 0; e < graph.edges.length; e++) {
    const E = graph.edges[e];
    if (E.kind === 'causeway') continue;
    const ra = graph.nodes[E.a].radius + 4;
    const rb = graph.nodes[E.b].radius + 4;
    if (E.kind === 'boulevard') {
      // The median: palms and twin lamps alternating.
      let k = 0;
      for (let s = ra + 6; s < E.length - rb; s += 13, k++) {
        graph.centre(e, s, P);
        if (!onLand(P.x, P.z, 2)) continue;
        if (k % 2 === 0) {
          prop('palm', P.x, P.z, rand() * 6.28, 0.9 + rand() * 0.35);
        } else {
          // Two lamps back to back, an arm over each carriageway.
          for (const side of [1, -1]) {
            const dx = -P.tz * side;
            const dz = P.tx * side;
            prop('streetlamp', P.x - dx * 0.3, P.z - dz * 0.3, headingOf(dx, dz));
          }
        }
      }
    }
    // Lamps down one side of every road, every 34 m; hydrants, bins and benches here and there.
    const lampSide = e % 2 === 0 ? 1 : -1;
    for (let s = ra + 8; s < E.length - rb; s += 34) {
      graph.centre(e, s, P);
      const nx = -P.tz * lampSide;
      const nz = P.tx * lampSide;
      const off = E.width / 2 + 0.6;
      const x = P.x + nx * off, z = P.z + nz * off;
      if (!onLand(x, z, 1) || !roadClear(x, z, 0.3)) continue;
      prop('streetlamp', x, z, headingOf(-nx, -nz));
    }
    for (let s = ra + 20; s < E.length - rb; s += 45 + rand() * 40) {
      graph.centre(e, s, P);
      const side = rand() < 0.5 ? 1 : -1;
      const nx = -P.tz * side;
      const nz = P.tx * side;
      const off = E.width / 2 + 1.2;
      const x = P.x + nx * off, z = P.z + nz * off;
      if (!onLand(x, z, 1) || !roadClear(x, z, 0.5) || padHit(x, z)) continue;
      const r = rand();
      prop(r < 0.35 ? 'hydrant' : r < 0.7 ? 'trash_bin' : r < 0.85 ? 'mailbox' : 'bench', x, z, headingOf(-nx, -nz));
    }
  }

  // Trees and palms over the open ground: yards, verges, the scrub at the ends.
  const trees: Array<{ x: number; z: number; r: number }> = [];
  const bx0 = Math.min(...coastPts.filter((_, i) => i % 2 === 0));
  const bx1 = Math.max(...coastPts.filter((_, i) => i % 2 === 0));
  const bz0 = Math.min(...coastPts.filter((_, i) => i % 2 === 1));
  const bz1 = Math.max(...coastPts.filter((_, i) => i % 2 === 1));
  const tryTree = (x: number, z: number) => {
    const sand = onSand(x, z);
    if (!onLand(x, z, sand ? 6 : 2.5) || !roadClear(x, z, SIDEWALK_W + 1.5) || !clearOfLots(x, z, 2) || padHit(x, z)) return;
    if (trees.some((t) => len2(t.x - x, t.z - z) < 6.5)) return;
    const palm = sand || rand() < 0.35;
    if (sand && rand() < 0.6) return;
    const r = palm ? 1.5 : 2.6 + rand() * 1.4;
    trees.push({ x, z, r });
    prop(palm ? 'palm' : rand() < 0.75 ? 'tree_round' : 'tree_tall', x, z, rand() * 6.28, palm ? 0.85 + rand() * 0.45 : 0.85 + rand() * 0.5);
  };
  for (let i = 0; i < 5200; i++) tryTree(bx0 + rand() * (bx1 - bx0), bz0 + rand() * (bz1 - bz0));

  // --- The stations: two of the boulevard's shops taken over (no draws, so nothing else moves) ---
  const spawnAt = F.at(L * 0.45, 0);
  const stations = takeStations(lots, boxes, pads, spawnAt);
  // Nor a spot a later building landed on (a house over a shop's car park): a car put back there is shoved out by
  // the walls, its spot looks empty, and upkeep puts another there, and another (a pile of the same car).
  const parkedKept = parked.filter(
    (p) => !stations.cleared.some((c) => len2(p.x - c.x, p.z - c.z) < c.r) && !boxes.some((o) => obbOverlap(o, { cx: p.x, cz: p.z, hx: CAR_HALF[0], hz: CAR_HALF[1], rot: p.heading })),
  );
  parked.length = 0;
  parked.push(...parkedKept);

  // Spawn: on the boulevard near the middle, heading east.
  const mid = F.at(L * 0.45, -BOULEVARD_W / 4 - BOULEVARD_MEDIAN / 4);
  const md = F.dir(L * 0.45);
  const spawn: ParkSpot = { x: mid.x, z: mid.z, heading: headingOf(md.x, md.z) };

  const shapes: GroundShape[] = [
    { kind: 'land', poly: coast },
    { kind: 'sand', poly: beach },
  ];
  return finishIsland({ seed, graph, shapes, areas: lowKeyAreas(coast, beach, lots), lots, pads, piers, boats, slips, props, parked, spawn, police: stations.police, fire: stations.fire, hospital: stations.hospital });
}

/** What an island is made of: the rest (lamp heads, collision, the causeways' ends, bounds) follows from it. */
export type IslandParts = Omit<LowKeyIsland, 'lamps' | 'obstacles' | 'posts' | 'roadEnds' | 'bounds' | 'coast' | 'beach' | 'decks'>;

/** Trees and palms stand on a trunk (collision), m either side. */
const TRUNK_HALF = 0.4;
/** A street lamp's post, m either side. */
const POST_HALF = 0.3;
const TREE_KINDS: ReadonlySet<string> = new Set(['palm', 'tree_round', 'tree_tall']);

/**
 * The island from its parts, as the generator and a map file (world/mapIsland.ts) both build it:
 * lamp heads off the street lamps' arms and the piers' ends, collision (the
 * lots' walls, trunks, lamp posts, barriers across the dead ends marked
 * `barrier` and both ends of closed and pedestrian roads), and the bounds
 * with a margin.
 */
export function finishIsland(parts: IslandParts): LowKeyIsland {
  const { graph, shapes, lots, piers, props } = parts;
  const coast = shapes.find((s) => landKind(s.kind))?.poly ?? new Float32Array(0);
  const beach = shapes.find((s) => s.kind === 'sand')?.poly ?? new Float32Array(0);
  const lamps: number[] = [];
  const obstacles: Rect[] = lots.map((l) => obbRect({ cx: l.x, cz: l.z, hx: l.w / 2, hz: l.d / 2, rot: l.rot }));
  const posts: LowKeyIsland['posts'] = [];
  props.forEach((p, i) => {
    if (TREE_KINDS.has(p.kind)) obstacles.push({ minX: p.x - TRUNK_HALF, minZ: p.z - TRUNK_HALF, maxX: p.x + TRUNK_HALF, maxZ: p.z + TRUNK_HALF });
    else if (p.kind === 'streetlamp') {
      // The arm reaches out the way the lamp faces.
      lamps.push(p.x + Math.sin(p.heading) * LAMP_ARM, p.z + Math.cos(p.heading) * LAMP_ARM);
      const rect = { minX: p.x - POST_HALF, minZ: p.z - POST_HALF, maxX: p.x + POST_HALF, maxZ: p.z + POST_HALF };
      obstacles.push(rect);
      posts.push({ prop: i, rect });
    }
  });
  // Barriers: across the road just short of a dead end marked so (the causeways'
  // far ends: the mainland's bridges are out; not one linked to another map,
  // whose road runs on out of sight), a little past either edge; and
  // across both ends of a closed or pedestrian road, kerb to kerb (the
  // sidewalks stay open), out past the stop line so the crossing stays clear.
  const roadEnds: LowKeyIsland['roadEnds'] = [];
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  /** A barrier `s` m along edge `e`, facing drivers going a→b (`ab`) or b→a, `over` m past either edge. */
  const bar = (e: number, s: number, ab: boolean, over: number) => {
    const E = graph.edges[e];
    graph.centre(e, s, P);
    const heading = ab ? headingOf(P.tx, P.tz) : headingOf(-P.tx, -P.tz);
    // The dressing (islandDressing.ts) lines it ROAD_END_OVER past either edge of `width`.
    roadEnds.push({ x: P.x, z: P.z, heading, width: E.width + 2 * (over - ROAD_END_OVER) });
    obstacles.push(obbRect({ cx: P.x, cz: P.z, hx: E.width / 2 + over, hz: 0.5, rot: heading }));
  };
  for (let n = 0; n < graph.nodes.length; n++) {
    const N = graph.nodes[n];
    if (!N.barrier || N.linked || N.edges.length !== 1) continue;
    const e = N.edges[0];
    const E = graph.edges[e];
    if (E.a === E.b) continue;
    bar(e, E.b === n ? E.length - ROAD_END_BACK : ROAD_END_BACK, E.b === n, ROAD_END_OVER);
  }
  for (let e = 0; e < graph.edges.length; e++) {
    const E = graph.edges[e];
    if (E.access === 'open') continue;
    // Its ends at junctions (a dead end needs none: nobody gets in that way); on a stub too short for two, one in the middle.
    const sa = graph.nodes[E.a].edges.length > 1 ? graph.nodes[E.a].radius + stopLineBack(graph, e * 2 + 1) + ROAD_SHUT_OUT : -1;
    const sb = graph.nodes[E.b].edges.length > 1 ? E.length - graph.nodes[E.b].radius - stopLineBack(graph, e * 2) - ROAD_SHUT_OUT : Infinity;
    if (sa >= sb) bar(e, E.length / 2, true, 0);
    else {
      if (sa >= 0) bar(e, sa, true, 0);
      if (sb < Infinity) bar(e, sb, false, 0);
    }
  }
  // Bridges and overpasses: solid from the ground where they're low, and their columns.
  const decks = planDecks(graph);
  obstacles.push(...decks.ground);
  // Lamps at the piers' ends.
  for (const p of piers) {
    if (!p.lamp) continue;
    lamps.push(p.x + Math.sin(p.rot) * (p.length - 1), p.z + Math.cos(p.rot) * (p.length - 1));
  }
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  const add = (x: number, z: number) => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  };
  // (Not the mountains round a valley: off the map, out of reach, as the sea is.)
  for (const s of shapes) if (landKind(s.kind) && s.kind !== 'mountain') for (let i = 0; i < s.poly.length; i += 2) add(s.poly[i], s.poly[i + 1]);
  graph.nodes.forEach((n, i) => {
    if (!n.linked || n.edges.length !== 1) return add(n.x, n.z);
    // A linked road's run-on past its crossing stays off the map (the radar's scale): the bounds stop at the cut.
    const E = graph.edges[n.edges[0]];
    const runOn = runOnFor(E.length);
    graph.centre(n.edges[0], E.b === i ? E.length - runOn : runOn, P);
    add(P.x, P.z);
  });
  const bounds = { minX: minX - 60, minZ: minZ - 60, maxX: maxX + 60, maxZ: maxZ + 60 };
  return { ...parts, coast, beach, lamps, obstacles, posts, roadEnds, bounds, decks };
}

/** The police station takes the boulevard shop nearest this far east of the spawn, the fire station one on the north side this far west, m. */
const POLICE_EAST = 130;
/** The hospital: the shop nearest this far east of the spawn, so an ambulance's trip is a drive, m. */
const HOSPITAL_EAST = 300;
const FIRE_WEST = 110;
/** Its cruisers stand in its car park's bays this far either side of the middle, m. */
const CRUISER_ALONG = [-4.2, 0, 4.2] as const;

/**
 * Turn three boulevard shops into the stations, in place: the hospital
 * (white, a red band, HOSPITAL, two ambulances in its car park), the police (white
 * walls, a POLICE sign, its car park kept for cruisers) and the fire
 * station (the `fire_station` model on the lot's front, its apron over the
 * car park, the lot's box shrunk to the firehouse's walls). Their car
 * parks' parked cars go (`cleared`). Not the respray's (islandExtras.ts
 * takes a shop 220 m west of the spawn) or USED CARS (its flags).
 */
function takeStations(lots: Lot[], boxes: Obb[], pads: Pad[], spawn: { x: number; z: number }) {
  const cleared: Array<{ x: number; z: number; r: number }> = [];
  const used = new Set<number>();
  const pick = (tx: number, tz: number, ok: (l: Lot) => boolean): number => {
    let best = -1;
    let bestD = Infinity;
    lots.forEach((l, i) => {
      if (l.kind !== 'shop' || used.has(i) || SIGNS[l.sign]?.name === 'USED CARS' || !ok(l)) return;
      const d = len2(l.x - tx, l.z - tz);
      if (d < bestD) ((bestD = d), (best = i));
    });
    if (best >= 0) used.add(best);
    return best;
  };
  // A lot's car park: in front, facing the same way.
  const padOf = (l: Lot) => pads.find((p) => Math.abs(p.rot - l.rot) < 1e-6 && len2(p.x - l.x, p.z - l.z) < l.d / 2 + p.d + 2 && p.bays) ?? null;
  // The door: the sidewalk's middle in front of the car park, facing the road.
  const doorOf = (l: Lot, pad: Pad) => {
    const fx = Math.sin(l.rot);
    const fz = Math.cos(l.rot);
    const out = pad.d / 2 + SIDEWALK_W / 2 - 0.5;
    return { x: pad.x + fx * out, z: pad.z + fz * out, heading: l.rot };
  };

  let police: Station | null = null;
  const pi = pick(spawn.x + POLICE_EAST, spawn.z, (l) => l.w >= 15 && padOf(l) !== null);
  if (pi >= 0) {
    const l = lots[pi];
    const pad = padOf(l)!;
    l.kind = 'police';
    l.sign = SIGN_POLICE;
    l.wall = WALLS.indexOf('#ffffff');
    l.roof = ROOFS.indexOf('#4f6a7a');
    l.h = Math.max(l.h, 5.2);
    pad.bays = true;
    const fx = Math.sin(l.rot), fz = Math.cos(l.rot);
    const tx = fz, tz = -fx;
    cleared.push({ x: pad.x, z: pad.z, r: Math.max(pad.w, pad.d) / 2 + 1 });
    // Nose in to the building, as the shops' cars park.
    const bays = CRUISER_ALONG.map((a) => ({ x: pad.x + fx * 1.5 + tx * a, z: pad.z + fz * 1.5 + tz * a, heading: l.rot + Math.PI }));
    police = { ...doorOf(l, pad), bays };
  }

  let fire: FireStation | null = null;
  // North of the boulevard (facing south, down the screen), so FIRE on its roof reads upright.
  const fi = pick(spawn.x - FIRE_WEST, spawn.z, (l) => l.w >= FIREHOUSE_W + 1 && l.d >= FIREHOUSE_D && Math.cos(l.rot) > 0.7 && padOf(l) !== null);
  if (fi >= 0) {
    const l = lots[fi];
    const pad = padOf(l)!;
    const fx = Math.sin(l.rot), fz = Math.cos(l.rot);
    const frontX = l.x + fx * (l.d / 2);
    const frontZ = l.z + fz * (l.d / 2);
    // The firehouse's walls, back from the lot's front.
    l.kind = 'fire';
    l.sign = -1;
    l.w = FIREHOUSE_W;
    l.d = FIREHOUSE_D;
    l.x = frontX - fx * (FIREHOUSE_D / 2);
    l.z = frontZ - fz * (FIREHOUSE_D / 2);
    boxes[fi] = { cx: l.x, cz: l.z, hx: FIREHOUSE_W / 2, hz: FIREHOUSE_D / 2, rot: l.rot };
    pad.bays = false;
    cleared.push({ x: pad.x, z: pad.z, r: Math.max(pad.w, pad.d) / 2 + 1 });
    const tx = fz, tz = -fx;
    const apron = FIREHOUSE_APRON / 2;
    // Engines nose out on the apron, one before each door.
    const bays = [-FIREHOUSE_DOOR_X, FIREHOUSE_DOOR_X].map((a) => ({ x: frontX + fx * apron + tx * a, z: frontZ + fz * apron + tz * a, heading: l.rot }));
    fire = { ...doorOf(l, pad), bays, frontX, frontZ };
  }
  let hospital: IslandHospital | null = null;
  const hi = pick(spawn.x + HOSPITAL_EAST, spawn.z, (l) => l.w >= 15 && padOf(l) !== null);
  if (hi >= 0) {
    const l = lots[hi];
    const pad = padOf(l)!;
    l.kind = 'hospital';
    l.sign = SIGN_HOSPITAL;
    l.wall = WALLS.indexOf('#ffffff');
    l.roof = ROOFS.indexOf('#a7a49b');
    l.h = Math.max(l.h, 6.2);
    pad.bays = true;
    const fx = Math.sin(l.rot), fz = Math.cos(l.rot);
    const tx = fz, tz = -fx;
    cleared.push({ x: pad.x, z: pad.z, r: Math.max(pad.w, pad.d) / 2 + 1 });
    const door = doorOf(l, pad);
    // Two ambulances nose in to the building; the bay a call ends at is on the road, at the kerb before the doors.
    const bays = [-3, 3].map((a) => ({ x: pad.x + fx * 1.5 + tx * a, z: pad.z + fz * 1.5 + tz * a, heading: l.rot + Math.PI }));
    hospital = { ...door, bays, bayX: door.x + fx * HOSPITAL_KERB, bayZ: door.z + fz * HOSPITAL_KERB };
  }
  return { police, fire, hospital, cleared };
}

/** The ambulance bay: out from the doors over the sidewalk's outer half and into the kerb lane, m. */
const HOSPITAL_KERB = SIDEWALK_W / 2 + 2.2;

/** Low Key's hospital: a Station (doors, the ambulances' parked bays) with the kerbside bay a call ends at. */
export interface IslandHospital extends Station {
  bayX: number;
  bayZ: number;
}

const HIT = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };

/** Round an end of the island: an arc from the shore point at (s, tFrom) to (s, tTo), bulging `dir` along the spine (+1 east). */
function capArc(F: Frame, s: number, tFrom: number, tTo: number, dir: 1 | -1, push: (p: { x: number; z: number }) => void): void {
  const mid = (tFrom + tTo) / 2;
  const r = Math.abs(tFrom - tTo) / 2;
  const reach = r * 0.85;
  const n = 22;
  for (let i = 1; i < n; i++) {
    const a = (i / n) * Math.PI;
    const t = mid + (tFrom - mid) * Math.cos(a);
    const ds = Math.sin(a) * reach * (1 + 0.06 * Math.sin(i * 1.7));
    push(F.at(s + dir * ds, t));
  }
}

function shuffled<T>(rand: () => number, a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Low Key's areas as outlines (world/areas.ts), first match wins: round the
 * marina's boathouse and the lighthouse, the beach and its shore, then the
 * west end (SEAGRAPE) and the rest (THE STRIP).
 */
export function lowKeyAreas(coast: ArrayLike<number>, beach: ArrayLike<number>, lots: readonly Lot[]): Area[] {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < coast.length; i += 2) {
    x0 = Math.min(x0, coast[i]);
    x1 = Math.max(x1, coast[i]);
    z0 = Math.min(z0, coast[i + 1]);
    z1 = Math.max(z1, coast[i + 1]);
  }
  const m = 120;
  const box = (ax: number, bx: number) => Float32Array.of(ax, z0 - m, bx, z0 - m, bx, z1 + m, ax, z1 + m);
  const ring = (cx: number, cz: number, r: number) => {
    const out = new Float32Array(48);
    for (let i = 0; i < 24; i++) {
      out[i * 2] = cx + Math.cos((i / 24) * Math.PI * 2) * r;
      out[i * 2 + 1] = cz + Math.sin((i / 24) * Math.PI * 2) * r;
    }
    return out;
  };
  const out: Area[] = [];
  const marina = lots.find((l) => l.kind === 'boathouse');
  const light = lots.find((l) => l.kind === 'lighthouse');
  if (marina) out.push({ name: 'THE MARINA', style: 'industrial', poly: ring(marina.x, marina.z, 90) });
  if (light) out.push({ name: 'LIGHTHOUSE POINT', style: 'oldtown', poly: ring(light.x, light.z, 110) });
  if (beach.length >= 6) out.push({ name: 'SUNSET BEACH', style: 'arts', poly: grown(beach, 25) });
  out.push({ name: 'SEAGRAPE', style: 'residential', poly: box(x0 - m, -170) });
  out.push({ name: 'THE STRIP', style: 'downtown', poly: box(-170, x1 + m) });
  return out;
}

/** A closed outline pushed out by `by` m (each corner along its edges' outward normals, mitred, the mitre capped). */
function grown(poly: ArrayLike<number>, by: number): Float32Array {
  const n = poly.length / 2;
  let area2 = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) area2 += poly[j * 2] * poly[i * 2 + 1] - poly[i * 2] * poly[j * 2 + 1];
  const out = area2 > 0 ? 1 : -1;
  const res = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n, q = (i + 1) % n;
    const ex = poly[i * 2] - poly[p * 2], ez = poly[i * 2 + 1] - poly[p * 2 + 1];
    const fx = poly[q * 2] - poly[i * 2], fz = poly[q * 2 + 1] - poly[i * 2 + 1];
    const el = Math.hypot(ex, ez) || 1, fl = Math.hypot(fx, fz) || 1;
    // Outward normals of the edges either side (for an anticlockwise outline, (dz, −dx)).
    const n1x = (ez / el) * out, n1z = (-ex / el) * out;
    const n2x = (fz / fl) * out, n2z = (-fx / fl) * out;
    let mx = n1x + n2x, mz = n1z + n2z;
    const ml = Math.hypot(mx, mz) || 1;
    mx /= ml;
    mz /= ml;
    const k = Math.min(2, 1 / Math.max(0.5, mx * n1x + mz * n1z));
    res[i * 2] = poly[i * 2] + mx * by * k;
    res[i * 2 + 1] = poly[i * 2 + 1] + mz * by * k;
  }
  return res;
}

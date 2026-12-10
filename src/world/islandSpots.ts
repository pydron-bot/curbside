/**
 * Low Key's places for the city's pavement scenes (game/islandScenes.ts
 * hands them over at boot): shop doors from the boulevard's shops (the
 * kerb out front of one is kerbside.ts graphKerb), a straight
 * way over a street for a jaywalker, open ground behind the sidewalk for a
 * busker, and a few food carts by the beach and on the boulevard. The grid
 * city works these out from its blocks; the island has no blocks, only
 * its road graph, lots and car parks. Pure, tested in
 * tests/islandSpots.test.ts.
 */
import type { Crossing } from '../systems/passersBy';
import type { Rect } from './city';
import type { District } from './districts';
import { SIDEWALK_W, SIGNS, insidePoly, obbRect, polyDistance, type LowKeyIsland, type Lot, type Pad } from './lowKey';
import type { Pose, RoadGraph, RoadHit } from './roadGraph';
import type { ShopSpot } from './shopSpots';
import type { VendorKind, VendorSpot } from './streetStops';
import type { StreetProp } from './streetProps';
import { inRect } from './islandExtras';
import { areaLookup } from './areas';
import { graphKerb, type Kerb } from './kerbside';
import { DECK_TOP } from './islandWater';
import { len2 } from '../core/len';

/** Late places: chucking-out time spills out of these (ShopSpot.late). Every island shop has a neon sign. */
const LATE = new Set(['LOW TIDE BAR', 'TIKI LOUNGE', 'BAIT & BEER', 'LIQUOR', 'SHRIMP HUT', 'SUNNY SIDE DINER']);
/** Not a door people use: a car lot and the respray (its booth is on the car park). */
const NO_DOOR = new Set(['USED CARS', 'RESPRAY']);
/** The spot stands this far out from the shop's wall (under the awning band), m. */
const DOOR_OUT = 1;

const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
const KERB: Kerb = { x: 0, z: 0, laneX: 0, laneZ: 0, heading: 0 };
const HIT: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };

/** The car park in front of a shop lot (lowKey.ts lays one per boulevard shop), or null. */
function padOf(island: LowKeyIsland, l: Lot): Pad | null {
  for (const p of island.pads) if (p.bays && Math.abs(p.rot - l.rot) < 1e-6 && len2(p.x - l.x, p.z - l.z) < l.d / 2 + p.d + 2) return p;
  return null;
}

/**
 * A door per boulevard shop: on its front, between the car park's middle
 * bay and one beside it (so walkers come in between the parked cars),
 * `out` toward the road. Walkers on the sidewalk past the car park count
 * as in front of it (`apron`).
 */
export function islandShopSpots(island: LowKeyIsland, areaAt: (x: number, z: number) => District): ShopSpot[] {
  const out: ShopSpot[] = [];
  for (const l of island.lots) {
    const name = SIGNS[l.sign]?.name;
    if (l.kind !== 'shop' || !name || NO_DOOR.has(name)) continue;
    const pad = padOf(island, l);
    if (!pad) continue;
    const fx = Math.sin(l.rot);
    const fz = Math.cos(l.rot);
    // Along the front (the lot's local +x).
    const ax = Math.cos(l.rot);
    const az = -Math.sin(l.rot);
    const apron = pad.d + SIDEWALK_W;
    // Either gap between the bays (the seed's first), or the middle: one with a clear way out to the sidewalk.
    const way = l.seed < 0.5 ? -1 : 1;
    let x = 0;
    let z = 0;
    let found = false;
    for (const along of [way * (l.w / 6.4), -way * (l.w / 6.4), 0]) {
      x = l.x + fx * (l.d / 2 + DOOR_OUT) + ax * along;
      z = l.z + fz * (l.d / 2 + DOOR_OUT) + az * along;
      if ((found = clearWay(island, x, z, fx, fz, apron))) break;
    }
    // Its road straight out front (not a corner's, round the side).
    if (!found || len2(graphKerb(island.graph, x, z, fx, fz, KERB).x - x, KERB.z - z) > apron + 10) continue;
    out.push({ x, z, outX: fx, outZ: fz, alongX: ax, alongZ: az, half: 1.6, neon: true, late: LATE.has(name) || undefined, apron, district: areaAt(x, z) });
  }
  return out;
}

/** Nothing built (a wall, a trunk, a post) on the way from (x, z) `far` m out along (fx, fz)? */
function clearWay(island: LowKeyIsland, x: number, z: number, fx: number, fz: number, far: number): boolean {
  for (let k = 0; k <= far; k += 1) if (island.obstacles.some((o) => inRect(o, x + fx * k, z + fz * k, 0.4))) return false;
  return true;
}

/**
 * A jaywalker at (x, z) on the walking line `inset` m out from a street's
 * edge, at least `corner` m from either junction: the walking line straight
 * over the road, into `out` (nx, nz: the way over). False in a junction,
 * off the walking line, near a corner, or on the boulevard and the
 * causeways (a planted median, and no sidewalk).
 */
export function graphCrossing(g: RoadGraph, x: number, z: number, inset: number, corner: number, out: Crossing): boolean {
  const hit = g.nearest(x, z, 24, HIT);
  if (!hit || hit.node >= 0) return false;
  const E = g.edges[hit.edge];
  // Over the boulevard only by way of its median (a stop on it); never a causeway.
  if (E.kind === 'causeway' || E.deck || (E.kind === 'boulevard' && !(E.median > 0))) return false;
  const line = E.width / 2 + inset;
  if (Math.abs(Math.abs(hit.lateral) - line) > 1.5) return false;
  if (hit.s < g.nodes[E.a].radius + corner || hit.s > E.length - g.nodes[E.b].radius - corner) return false;
  g.centre(hit.edge, hit.s, P);
  const side = hit.lateral >= 0 ? 1 : -1;
  // Toward the far side: against this side's outward normal.
  out.nx = P.tz * side;
  out.nz = -P.tx * side;
  out.x = P.x + out.nx * line;
  out.z = P.z + out.nz * line;
  out.refuge = E.median > 0;
  out.mx = P.x;
  out.mz = P.z;
  return true;
}

/** A place just behind a sidewalk, facing the road. */
export interface Verge {
  x: number;
  z: number;
  /** Toward the road (the game's (sin, cos)). */
  heading: number;
  /** Along the sidewalk, unit. */
  alongX: number;
  alongZ: number;
  edge: number;
  /** By the beach (else on the boulevard, or in a park or plaza). */
  beach: boolean;
}

/**
 * Open ground `back` m behind the sidewalk, every `step` m along the
 * boulevard and the roads by the beach, facing the road: on land
 * (`clear`), off the car parks and driveways, clear of the buildings and
 * the street furniture, with no other road nearer. Where buskers and food
 * carts go. `open`: also along any road into a park or a plaza (a map
 * city's: the grid's buskers stood just inside them).
 */
export function islandVerges(island: LowKeyIsland, back: number, step: number, clear: (x: number, z: number) => boolean, open = false): Verge[] {
  const g = island.graph;
  const out: Verge[] = [];
  const near = 2.5;
  const grounds = open ? island.shapes.filter((q) => q.kind === 'park' || q.kind === 'plaza') : [];
  for (let e = 0; e < g.edges.length; e++) {
    const E = g.edges[e];
    if (E.kind === 'causeway' || E.deck) continue;
    const s0 = g.nodes[E.a].radius + 14;
    const s1 = E.length - g.nodes[E.b].radius - 14;
    for (const side of [1, -1]) {
      const off = (E.width / 2 + SIDEWALK_W + back) * side;
      for (let s = s0; s <= s1; s += step) {
        g.centre(e, s, P);
        const x = P.x - P.tz * off;
        const z = P.z + P.tx * off;
        // By the beach: on the sand side of the road, the sand a few steps off.
        const beach = insidePoly(island.beach, x, z) || polyDistance(island.beach, x, z) < 8;
        if (E.kind !== 'boulevard' && !beach && !grounds.some((q) => insidePoly(q.poly, x, z))) continue;
        if (!clear(x, z)) continue;
        const hit = g.nearest(x, z, 40, HIT);
        if (!hit || hit.edge !== e || hit.node >= 0) continue;
        if (island.pads.some((p) => inBox(p.x, p.z, p.rot, p.w / 2 + 1, p.d / 2 + 1, x, z))) continue;
        if (island.lots.some((l) => inBox(l.x, l.z, l.rot, l.w / 2 + 2, l.d / 2 + 2, x, z))) continue;
        if (island.props.some((p) => len2(p.x - x, p.z - z) < near)) continue;
        // Facing the road: against the outward normal.
        out.push({ x, z, heading: Math.atan2(P.tz * side, -P.tx * side), alongX: P.tx, alongZ: P.tz, edge: e, beach });
      }
    }
  }
  return out;
}

/** Is (x, z) inside the box at (cx, cz) turned `rot` with half-sizes hx (across) and hz (along its facing)? */
function inBox(cx: number, cz: number, rot: number, hx: number, hz: number, x: number, z: number): boolean {
  const dx = x - cx;
  const dz = z - cz;
  const s = Math.sin(rot);
  const c = Math.cos(rot);
  return Math.abs(dx * c - dz * s) <= hx && Math.abs(dx * s + dz * c) <= hz;
}

/** Cart sizes (half the width, half the depth), m: streetProps.ts SOLID_HALF. */
const CART: Readonly<Record<VendorKind, readonly [number, number]>> = {
  food_cart_hotdog: [0.8, 0.4],
  food_cart_coffee: [0.75, 0.4],
  fruit_stand: [1.0, 0.5],
};
/** Carts by the beach, on the boulevard down THE STRIP and in SEAGRAPE, at least CART_GAP m apart. */
const CARTS_BEACH = 3;
const CARTS_STRIP = 3;
const CARTS_SEAGRAPE = 1;
const CART_GAP = 90;
const BEACH_KINDS: readonly VendorKind[] = ['food_cart_hotdog', 'fruit_stand', 'food_cart_coffee'];
const BOULEVARD_KINDS: readonly VendorKind[] = ['food_cart_coffee', 'food_cart_hotdog', 'fruit_stand'];

/**
 * A few food carts just behind the sidewalk, serving it (the island has no
 * kerbside pavement wide enough to stand one on): by the beach and in the
 * gaps between the boulevard's shops, most down THE STRIP. The models (street props), their
 * solids, and the spots for the vendors' scene (game/scenes/vendors.ts).
 */
export function islandCarts(island: LowKeyIsland, clear: (x: number, z: number) => boolean): { vendors: VendorSpot[]; props: StreetProp[]; solids: Rect[] } {
  const vendors: VendorSpot[] = [];
  const props: StreetProp[] = [];
  const solids: Rect[] = [];
  const verges = islandVerges(island, 1.1, 9, clear);
  const at = areaLookup(island.areas, island.bounds);
  const areaOf = (x: number, z: number): District | undefined => island.areas[at(x, z)]?.style;
  const take = (beach: boolean, n: number, kinds: readonly VendorKind[], area?: District) => {
    let k = 0;
    for (const v of verges) {
      if (k >= n) return;
      if (v.beach !== beach || (area && areaOf(v.x, v.z) !== area) || vendors.some((c) => len2(c.x - v.x, c.z - v.z) < CART_GAP)) continue;
      const kind = kinds[k % kinds.length];
      const [half, depth] = CART[kind];
      const fx = Math.sin(v.heading);
      const fz = Math.cos(v.heading);
      // The first customer just off the serving side; the queue along the sidewalk, away from the vendor at the cart's end.
      const serve = depth + 0.75;
      const way = k % 2 === 0 ? 1 : -1;
      vendors.push({
        kind,
        x: v.x,
        z: v.z,
        heading: v.heading,
        serveX: v.x + fx * serve,
        serveZ: v.z + fz * serve,
        queueX: v.alongX * way,
        queueZ: v.alongZ * way,
        vendorX: v.x - v.alongX * way * (half + 0.55),
        vendorZ: v.z - v.alongZ * way * (half + 0.55),
        setting: 'park',
      });
      props.push({ kind, x: v.x, z: v.z, heading: v.heading, scale: 1, phase: 0, eastWest: false });
      solids.push(obbRect({ cx: v.x, cz: v.z, hx: half, hz: depth, rot: v.heading }));
      k++;
    }
  };
  take(true, CARTS_BEACH, BEACH_KINDS);
  take(false, CARTS_STRIP, BOULEVARD_KINDS, 'downtown');
  take(false, CARTS_SEAGRAPE, BOULEVARD_KINDS, 'residential');
  return { vendors, props, solids };
}

/** A cart in the map file serves its kerb (from the pavement) this far out from its front, or (in a park or plaza) toward the road this far, m: world/streetStops.ts's carts. */
const SERVE_KERB = 0.45;
const SERVE_LOT = 0.75;

/**
 * The food carts a map file stands (The City's, where the grid put them):
 * each its vendor's spot (game/scenes/vendors.ts) as the grid laid them out,
 * served from in front, the vendor at one end, the queue along the road
 * toward the middle of the block, and its solid.
 */
export function mapCarts(island: LowKeyIsland): { vendors: VendorSpot[]; solids: Rect[] } {
  const g = island.graph;
  const vendors: VendorSpot[] = [];
  const solids: Rect[] = [];
  for (const p of island.props) {
    const size = (CART as Record<string, readonly [number, number]>)[p.kind];
    if (!size) continue;
    const [half, depth] = size;
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    const hit = g.nearest(p.x, p.z, 40, HIT);
    const kerb = hit !== null && hit.node < 0 && hit.dist < g.edges[hit.edge].width / 2 + SIDEWALK_W / 2;
    const serve = depth + (kerb ? SERVE_KERB : SERVE_LOT);
    // Along the road (either way), the queue toward the middle of its stretch.
    let ax = fz, az = -fx;
    if (hit && hit.node < 0) {
      g.centre(hit.edge, g.edges[hit.edge].length / 2, P);
      if ((P.x - p.x) * ax + (P.z - p.z) * az < 0) (ax = -ax), (az = -az);
    }
    const plaza = island.shapes.some((s) => s.kind === 'plaza' && insidePoly(s.poly, p.x, p.z));
    vendors.push({
      kind: p.kind as VendorKind,
      x: p.x,
      z: p.z,
      heading: p.heading,
      serveX: p.x + fx * serve,
      serveZ: p.z + fz * serve,
      queueX: ax,
      queueZ: az,
      vendorX: p.x - ax * (half + 0.55),
      vendorZ: p.z - az * (half + 0.55),
      setting: kerb ? 'kerb' : plaza ? 'plaza' : 'park',
    });
    solids.push(obbRect({ cx: p.x, cz: p.z, hx: half, hz: depth, rot: p.heading }));
  }
  return { vendors, solids };
}

/** Pigeons on a car park stay this far in from its edges; on a pier, this far from either end; only piers at least this wide; m. */
const PERCH_IN = 2.5;
const PERCH_PIER_END = 3;
const PERCH_PIER_WIDTH = 3;
/** ...and on a city's open ground (a park, a plaza, a car park, a waste lot), this far in from its edges, m (the grid's 4 m in from the sidewalk). */
const PERCH_GROUND_IN = 4;
/** City grounds pigeons land on (the grid's open blocks). */
const PERCH_GROUNDS: ReadonlySet<string> = new Set(['park', 'plaza', 'carpark', 'waste']);

/**
 * Where a pigeon flock lands near (x, z) besides the sidewalks: the open
 * ground of a car park pad or a city's park, plaza, car park or waste lot
 * (spread round), or along a wide pier's deck (strung
 * out along whichever axis it runs nearer). The nearer of the two within
 * `reach`, as (x, z, open, alongX, y: the deck's height) like systems/pigeons.ts's spots; null if
 * neither. Pure.
 */
export function perchNear(island: LowKeyIsland, x: number, z: number, reach: number): { x: number; z: number; open: boolean; alongX: boolean; y: number; d: number } | null {
  let best: { x: number; z: number; open: boolean; alongX: boolean; y: number; d: number } | null = null;
  for (const p of island.pads) {
    // Into the car park's frame, clamped inside it, and back.
    const c = Math.cos(p.rot), s = Math.sin(p.rot);
    const dx = x - p.x, dz = z - p.z;
    const u = Math.max(-(p.w / 2 - PERCH_IN), Math.min(p.w / 2 - PERCH_IN, dx * c - dz * s));
    const v = Math.max(-(p.d / 2 - PERCH_IN), Math.min(p.d / 2 - PERCH_IN, dx * s + dz * c));
    const px = p.x + u * c + v * s, pz = p.z - u * s + v * c;
    const d = len2(px - x, pz - z);
    if (d < reach && (!best || d < best.d)) best = { x: px, z: pz, open: true, alongX: true, y: 0, d };
  }
  for (const g of island.shapes) {
    if (!PERCH_GROUNDS.has(g.kind)) continue;
    // Clamped inside its bounding box (in from the edges), and still on it.
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < g.poly.length; i += 2) {
      x0 = Math.min(x0, g.poly[i]);
      x1 = Math.max(x1, g.poly[i]);
      z0 = Math.min(z0, g.poly[i + 1]);
      z1 = Math.max(z1, g.poly[i + 1]);
    }
    if (x1 - x0 < PERCH_GROUND_IN * 2 || z1 - z0 < PERCH_GROUND_IN * 2) continue;
    const px = Math.max(x0 + PERCH_GROUND_IN, Math.min(x1 - PERCH_GROUND_IN, x));
    const pz = Math.max(z0 + PERCH_GROUND_IN, Math.min(z1 - PERCH_GROUND_IN, z));
    const d = len2(px - x, pz - z);
    if (d < reach && (!best || d < best.d) && insidePoly(g.poly, px, pz)) best = { x: px, z: pz, open: true, alongX: true, y: 0, d };
  }
  for (const p of island.piers) {
    if (p.width < PERCH_PIER_WIDTH || p.length < PERCH_PIER_END * 2 + 4) continue;
    const fx = Math.sin(p.rot), fz = Math.cos(p.rot);
    const along = Math.max(PERCH_PIER_END, Math.min(p.length - PERCH_PIER_END, (x - p.x) * fx + (z - p.z) * fz));
    const px = p.x + fx * along, pz = p.z + fz * along;
    const d = len2(px - x, pz - z);
    if (d < reach && (!best || d < best.d)) best = { x: px, z: pz, open: false, alongX: Math.abs(fx) >= Math.abs(fz), y: DECK_TOP, d };
  }
  return best;
}

/**
 * Low Key's things to find and use, placed on the generated island (the
 * grid's versions are world/pickups.ts, ramps.ts and landmarks.ts): weapon
 * crates on the sidewalks, the pier ends and the beach; stunt ramps and
 * kickers on its straight east-west and north-south stretches, and one off
 * the end of a pier into the sea; a respray booth on a boulevard shop's car
 * park. Pure and the same every game.
 */
import type { Rect } from './city';
import { obbRect, type LowKeyIsland, type ParkSpot, SIDEWALK_W, SIGN_RESPRAY } from './lowKey';
import { BOOTH_WALLS, type LandmarkProp } from './landmarkProps';
import type { SprayShop } from './landmarks';
import { pickKind, type Pickup, type PickupKind } from './pickups';
import { RAMP_SIZES, type Ramp, type RampKind } from './ramps';
import { mulberry32 } from './random';
import { DIRS, dirHeading, type Dir } from './roads';
import type { Pose } from './roadGraph';

export interface IslandExtras {
  pickups: Pickup[];
  ramps: Ramp[];
  sprayShops: SprayShop[];
  /** The booth and the ramps as landmark props, and the booth's walls. */
  props: LandmarkProp[];
  solids: Rect[];
  /** The island's parking spots less the ones the booth stands on. */
  parked: ParkSpot[];
}

/** Crates along the sidewalks, one per this many metres of road (give or take). */
const PICKUP_EVERY = 70;
const RAMPS = 6;
const KICKERS = 6;
const RAMP_SPACING = 120;
const KICKER_SPACING = 70;
/** A stretch of road straight enough for a ramp: its heading this far back and on within this of the ramp's, m, rad. */
const STRAIGHT_BACK = 20;
const STRAIGHT_ON = 24;
const STRAIGHT_SLACK = 0.06;
/** A ramp's clear run before and after (no junction), m. */
const RAMP_CLEAR = 24;
/** The booth's half sizes (the bay inside its walls), m. */
const BAY_HALF_WIDTH = 2.7;
const BAY_HALF_LENGTH = 4.4;

export function placeIslandExtras(island: LowKeyIsland, wet: (x: number, z: number) => boolean): IslandExtras {
  const rand = mulberry32(island.seed ^ 0x1e7a);
  const g = island.graph;
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  const blocked = (x: number, z: number, r: number) => wet(x, z) || island.obstacles.some((o) => inRect(o, x, z, r));

  // --- Respray: the boulevard shop nearest a spot west of the spawn, its car park.
  const props: LandmarkProp[] = [];
  const solids: Rect[] = [];
  const sprayShops: SprayShop[] = [];
  let parked = island.parked;
  /** A booth over the bay at (x, z), driven into heading `heading`. */
  const booth = (id: string, x: number, z: number, heading: number) => {
    const s = Math.sin(heading);
    const c = Math.cos(heading);
    props.push({ kind: 'spray_booth', x, z, y: 0, heading, sx: 1, sy: 1, sz: 1 });
    for (const w of BOOTH_WALLS) {
      // The wall's middle in the booth's frame (x across, z in), turned into the world.
      const lx = (w.minX + w.maxX) / 2;
      const lz = (w.minZ + w.maxZ) / 2;
      solids.push(obbRect({ cx: x + lx * c + lz * s, cz: z - lx * s + lz * c, hx: (w.maxX - w.minX) / 2, hz: (w.maxZ - w.minZ) / 2, rot: heading }));
    }
    sprayShops.push({ id, x, z, heading, halfWidth: BAY_HALF_WIDTH, halfLength: BAY_HALF_LENGTH });
    parked = parked.filter((p) => Math.hypot(p.x - x, p.z - z) > 8);
  };
  // The map's own booths, if it places them.
  (island.sprays ?? []).forEach((b, i) => booth(`spray-${i}`, b.x, b.z, b.heading));
  const want = { x: island.spawn.x - 220, z: island.spawn.z };
  const shops = island.lots
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => l.kind === 'shop')
    .sort((a, b) => Math.hypot(a.l.x - want.x, a.l.z - want.z) - Math.hypot(b.l.x - want.x, b.l.z - want.z));
  for (const { l } of sprayShops.length ? [] : shops) {
    // The pad in front of it: same facing, nearest.
    const pad = island.pads.find((p) => Math.abs(p.rot - l.rot) < 1e-6 && Math.hypot(p.x - l.x, p.z - l.z) < l.d / 2 + p.d + 2 && p.bays);
    if (!pad) continue;
    // Drive in from the road, toward the shop (its front faces the road).
    booth('spray-island', pad.x, pad.z, l.rot + Math.PI);
    l.sign = SIGN_RESPRAY;
    break;
  }

  /** Ramps and kickers this far from a deck's raised part at least, m. */
  const RAMP_DECK_CLEAR = 35;
  // --- Ramps and kickers: where a road runs straight (whichever way it runs), a clear run-up and landing.
  const ramps: Ramp[] = [];
  const spots: Array<{ x: number; z: number; heading: number }> = [];
  for (let e = 0; e < g.edges.length; e++) {
    const E = g.edges[e];
    // Not where no car gets (a closed road behind its barriers, a pedestrian street).
    if (E.kind === 'causeway' || E.deck || E.access !== 'open') continue;
    for (let s = g.nodes[E.a].radius + RAMP_CLEAR; s < E.length - g.nodes[E.b].radius - RAMP_CLEAR; s += 8) {
      g.centre(e, Math.max(0, s - STRAIGHT_BACK), P);
      const back = Math.atan2(P.tx, P.tz);
      g.centre(e, Math.min(E.length, s + STRAIGHT_ON), P);
      const on = Math.atan2(P.tx, P.tz);
      g.centre(e, s, P);
      const ang = Math.atan2(P.tx, P.tz);
      if (Math.abs(wrap(back - ang)) > STRAIGHT_SLACK || Math.abs(wrap(on - ang)) > STRAIGHT_SLACK) continue;
      // Not where a jump would fly into a bridge or an overpass.
      if (g.underDeck(P.x, P.z, RAMP_DECK_CLEAR)) continue;
      // Either way along it.
      spots.push({ x: P.x, z: P.z, heading: rand() < 0.5 ? ang : wrap(ang + Math.PI) });
    }
  }
  shuffle(spots, rand);
  const far = (x: number, z: number, d: number) => Math.hypot(x - island.spawn.x, z - island.spawn.z) > 40 && ramps.every((r) => Math.hypot(r.x - x, r.z - z) > d);
  for (const [kind, count, spacing] of [['ramp', RAMPS, RAMP_SPACING], ['kicker', KICKERS, KICKER_SPACING]] as Array<[RampKind, number, number]>) {
    let n = 0;
    for (const p of spots) {
      if (n >= count) break;
      if (!far(p.x, p.z, spacing)) continue;
      ramps.push({ kind, x: p.x, z: p.z, dir: nearestDir(p.heading), heading: p.heading, ...RAMP_SIZES[kind] });
      n++;
    }
  }
  // Off the end of the longest pier wide enough to take a car: into the sea.
  const pier = island.piers.filter((p) => p.width >= 3 && p.length >= 25).sort((a, b) => b.length - a.length)[0];
  if (pier) {
    const along = pier.length - RAMP_SIZES.ramp.length / 2 - 1;
    ramps.push({ id: 'pier-ramp', kind: 'ramp', x: pier.x + Math.sin(pier.rot) * along, z: pier.z + Math.cos(pier.rot) * along, dir: nearestDir(pier.rot), heading: pier.rot, ...RAMP_SIZES.ramp });
  }
  // The pier's jump is the wooden pier_ramp model (the same footprint and lip as `ramp`).
  for (const r of ramps) props.push({ kind: r.id === 'pier-ramp' ? 'pier_ramp' : r.kind, x: r.x, z: r.z, y: 0, heading: r.heading, sx: 1, sy: 1, sz: 1 });

  // --- Crates: on the sidewalks, clear of buildings, ramps and the booth; the pier ends; the beach.
  const pickups: Pickup[] = [];
  const clear = (x: number, z: number) =>
    !blocked(x, z, 1.2) && solids.every((o) => !inRect(o, x, z, 1.5)) && ramps.every((r) => Math.hypot(r.x - x, r.z - z) > 8) && pickups.every((p) => Math.hypot(p.x - x, p.z - z) > 25);
  const put = (kind: PickupKind, x: number, z: number) => {
    if (clear(x, z)) pickups.push({ x, z, kind, respawnAt: 0 });
  };
  for (let e = 0; e < g.edges.length; e++) {
    const E = g.edges[e];
    if (E.kind === 'causeway' || E.deck) continue;
    const n = Math.max(1, Math.round((E.length / PICKUP_EVERY) * (0.6 + rand() * 0.8)));
    for (let i = 0; i < n; i++) {
      const s = g.nodes[E.a].radius + rand() * Math.max(1, E.length - g.nodes[E.a].radius - g.nodes[E.b].radius);
      g.centre(e, s, P);
      const side = rand() < 0.5 ? 1 : -1;
      const off = E.width / 2 + SIDEWALK_W / 2;
      put(pickKind(rand), P.x - P.tz * off * side, P.z + P.tx * off * side);
    }
  }
  for (const p of island.piers) {
    if (rand() < 0.5) continue;
    const along = p.length - 2;
    put(rand() < 0.5 ? 'health' : pickKind(rand), p.x + Math.sin(p.rot) * along, p.z + Math.cos(p.rot) * along);
  }
  // Something to play with at the start: on the sidewalk the spawn's beside, either way along.
  const sp = island.spawn;
  const hit = g.nearest(sp.x, sp.z, 30, { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 });
  if (hit) {
    const E = g.edges[hit.edge];
    const side = hit.lateral >= 0 ? 1 : -1;
    const off = E.width / 2 + SIDEWALK_W / 2;
    for (const [kind, along] of [['pistol', 8], ['grenade', 18], ['armour', 28]] as Array<[PickupKind, number]>) {
      g.centre(hit.edge, Math.max(0, Math.min(E.length, hit.s + along)), P);
      // + lateral is to the right of a→b: (−tz, tx).
      const x = P.x - P.tz * off * side;
      const z = P.z + P.tx * off * side;
      if (!blocked(x, z, 0.8)) pickups.push({ x, z, kind, respawnAt: 0 });
    }
  }

  return { pickups, ramps, sprayShops, props, solids, parked };
}

/** Is (x, z) within r of the rect (its rotated box, when it has one)? */
export function inRect(o: Rect, x: number, z: number, r: number): boolean {
  if (x < o.minX - r || x > o.maxX + r || z < o.minZ - r || z > o.maxZ + r) return false;
  const b = o.obb;
  if (!b) return true;
  const dx = x - b.cx;
  const dz = z - b.cz;
  const s = Math.sin(b.rot);
  const c = Math.cos(b.rot);
  // Across is (c, −s), along the facing (s, c).
  return Math.abs(dx * c - dz * s) <= b.hx + r && Math.abs(dx * s + dz * c) <= b.hz + r;
}

function nearestDir(heading: number): Dir {
  return DIRS.reduce((a, d) => (Math.abs(wrap(heading - dirHeading(d))) < Math.abs(wrap(heading - dirHeading(a))) ? d : a));
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function shuffle<T>(a: T[], rand: () => number): void {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
}

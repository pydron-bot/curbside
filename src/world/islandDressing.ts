/**
 * Low Key's set dressing from the §16 models (docs/BLENDER_TODO.md): lamps
 * on the piers' ends, channel buoys along the causeways and off the piers,
 * umbrellas, loungers and lifeguard towers on the beach, flame trees in the
 * house yards and down the boulevard's median, pennants over the used-car
 * lot, a span-wire signal head over every signalled lane, and the boats and
 * the lighthouse as models. Pure: world/islandWorld.ts adds the street
 * props to the island's and the rest to the landmarks.
 */
import type { Rect } from './city';
import { GraphSignals } from './graphSignals';
import type { LandmarkProp } from './landmarkProps';
import { SIGNS, insidePoly, obbOverlap, obbRect, type LowKeyIsland, type Obb } from './lowKey';
import { mulberry32 } from './random';
import type { Pose, RoadGraph } from './roadGraph';
import type { StreetProp, StreetPropKind } from './streetProps';

/** The span-wire signal head over a lane: back from the stop line, m, and its lenses' heights (red, amber, green), m. */
export const SIGNAL_HEAD_BACK = 1;
export const SIGNAL_LENS_Y = [5.78, 5.5, 5.22] as const;
/** Boats this long or more are cabin cruisers, the rest skiffs, m. */
const CRUISER_FROM = 7.5;
/** The hulls' half beam and half length (island.glb), m. */
const HULL = { boat_cruiser: [1.6, 4.5], boat_skiff: [0.95, 2.5] } as const;
/** Gull flocks round the shore, and how far apart, m. */
const GULL_FLOCKS = 6;
const GULL_APART = 70;
/** A jersey barrier's length (road_barrier_long, along its x), m, with a little gap. */
const ROAD_BARRIER_LEN = 4.2;
/** Buoys down the causeways: this far apart, and out from the road's edge, m. */
const BUOY_EVERY = 48;
const BUOY_OUT = 8;
/** Beach umbrellas: on the dry sand this far up from the sea, m, and this far apart. */
const BEACH_UP = [7, 20] as const;
const UMBRELLA_GAP = 9;

export interface IslandDressing {
  /** Street-family props (pier lamps, buoys, the beach's umbrellas and loungers, pennants, signal heads). */
  props: StreetProp[];
  /** Big ones (boats, the lighthouse, lifeguard towers). */
  landmarks: LandmarkProp[];
  /** What you can't walk, swim or drive through (the towers' legs, the boats' hulls). */
  solids: Rect[];
  /** Where the gulls wheel (systems/gulls.ts): off the ends of the piers, the longest first, spread round the shore. */
  gulls: Array<{ x: number; z: number }>;
}

/** Where a lane's signal head hangs (over the lane, back from its stop line), and its facing (toward the traffic). */
export function signalHead(g: RoadGraph, lane: number, out: Pose): number {
  const width = g.edges[lane >> 1].width;
  g.lanePose(lane, g.laneEnd(lane) - SIGNAL_HEAD_BACK, width / 4, out);
  return Math.atan2(-out.tx, -out.tz);
}

export interface DressingWater {
  wet(x: number, z: number): boolean;
  /** Signed distance to the coast, m (+ on land). */
  shore(x: number, z: number): number;
}

export function dressIsland(island: LowKeyIsland, water: DressingWater): IslandDressing {
  const rand = mulberry32(island.seed ^ 0xd2e55);
  const g = island.graph;
  const props: StreetProp[] = [];
  const landmarks: LandmarkProp[] = [];
  const solids: Rect[] = [];
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  const hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
  const prop = (kind: StreetPropKind, x: number, z: number, heading: number, scale = 1) => props.push({ kind, x, z, heading, scale, phase: rand() * 10, eastWest: false });
  const offRoad = (x: number, z: number, r: number) => {
    const h = g.nearest(x, z, 40, hit);
    return !h || h.dist > g.edges[h.edge].width / 2 + r;
  };
  const clearOfLots = (x: number, z: number, r: number) => island.obstacles.every((o) => x < o.minX - r || x > o.maxX + r || z < o.minZ - r || z > o.maxZ + r);
  /** The way to the sea from (x, z): the shore distance's downhill. */
  const seaward = (x: number, z: number) => Math.atan2(water.shore(x - 1, z) - water.shore(x + 1, z), water.shore(x, z - 1) - water.shore(x, z + 1));

  // --- Piers: a lamp at the end of the lit ones (on the deck's edge, clear of a car), a buoy off the end of the long ones.
  for (const p of island.piers) {
    const fx = Math.sin(p.rot), fz = Math.cos(p.rot);
    if (p.lamp) {
      const along = p.length - 1;
      const side = p.width / 2 - 0.25;
      prop('pier_lamp', p.x + fx * along + fz * side, p.z + fz * along - fx * side, p.rot);
    }
    if (p.length >= 25) {
      const x = p.x + fx * (p.length + 7), z = p.z + fz * (p.length + 7);
      if (water.wet(x, z)) prop('buoy', x, z, rand() * 6.28);
    }
  }

  // --- Buoys marking the channel down both sides of the causeways.
  for (let e = 0; e < g.edges.length; e++) {
    const E = g.edges[e];
    if (E.kind !== 'causeway') continue;
    let k = 0;
    for (let s = BUOY_EVERY / 2; s < E.length; s += BUOY_EVERY, k++) {
      g.centre(e, s, P);
      const side = k % 2 === 0 ? 1 : -1;
      const off = E.width / 2 + BUOY_OUT;
      const x = P.x - P.tz * off * side, z = P.z + P.tx * off * side;
      if (water.wet(x, z) && water.shore(x, z) < -6) prop('buoy', x, z, rand() * 6.28);
    }
  }

  // --- Road barriers (the causeways' ends, closed roads): a row of jersey barriers across the road (the solid
  // is lowKey.ts's), flashing barrels in front of them.
  for (const end of island.roadEnds) {
    const fx = Math.sin(end.heading), fz = Math.cos(end.heading);
    const n = Math.ceil((end.width + 4) / ROAD_BARRIER_LEN);
    for (let k = 0; k < n; k++) {
      const off = (k - (n - 1) / 2) * ROAD_BARRIER_LEN;
      landmarks.push({ kind: 'road_barrier_long', x: end.x + fz * off, z: end.z - fx * off, y: 0, heading: end.heading, sx: 1, sy: 1, sz: 1 });
    }
    for (let k = 0; k < 5; k++) {
      const off = (k - 2) * (end.width / 5);
      prop('traffic_barrel', end.x - fx * 1.6 + fz * off, end.z - fz * 1.6 - fx * off, rand() * 6.28);
    }
  }

  // --- Boats: the models, scaled to their berths' lengths a little. The berths
  // are tighter than a cruiser in places: a skiff goes in instead, or nothing,
  // rather than a hull through a deck or another boat.
  const decks: Obb[] = island.piers.map((p) => ({ cx: p.x + Math.sin(p.rot) * (p.length - 1) / 2, cz: p.z + Math.cos(p.rot) * (p.length - 1) / 2, hx: p.width / 2, hz: (p.length + 1) / 2, rot: p.rot }));
  const hulls: Obb[] = [];
  for (const b of island.boats) {
    for (const kind of b.length >= CRUISER_FROM ? (['boat_cruiser', 'boat_skiff'] as const) : (['boat_skiff'] as const)) {
      const [hx, hz] = HULL[kind];
      const s = Math.min(1.15, Math.max(0.9, b.length / (hz * 2)));
      const hull: Obb = { cx: b.x, cz: b.z, hx: hx * s + 0.2, hz: hz * s + 0.2, rot: b.rot };
      if (decks.some((d) => obbOverlap(d, hull)) || hulls.some((h) => obbOverlap(h, hull))) continue;
      hulls.push(hull);
      landmarks.push({ kind, x: b.x, z: b.z, y: 0, heading: b.rot, sx: s, sy: s, sz: s });
      // Solid: you swim (or drive) round a hull, not through it.
      solids.push(obbRect({ cx: b.x, cz: b.z, hx: hx * s, hz: hz * s, rot: b.rot }));
      break;
    }
  }

  // --- The lighthouse (its lot stays the collision box): the door toward the island.
  const lh = island.lots.find((l) => l.kind === 'lighthouse');
  if (lh) landmarks.push({ kind: 'lighthouse', x: lh.x, z: lh.z, y: 0, heading: seaward(lh.x, lh.z) + Math.PI, sx: 1, sy: 1, sz: 1 });

  // --- The stations: the firehouse model on its lot's front (the lot is its walls), the POLICE sign and blue lamp over the station's door.
  const fire = island.fire;
  if (fire) landmarks.push({ kind: 'fire_station', x: fire.frontX, z: fire.frontZ, y: 0, heading: fire.heading, sx: 1, sy: 1, sz: 1 });
  const police = island.lots.find((l) => l.kind === 'police');
  if (police) {
    const fx = Math.sin(police.rot), fz = Math.cos(police.rot);
    landmarks.push({ kind: 'police_sign', x: police.x + fx * (police.d / 2), z: police.z + fz * (police.d / 2), y: 0, heading: police.rot, sx: 1, sy: 1, sz: 1 });
  }

  // --- The beach: lifeguard towers, then umbrellas with a lounger or two, all looking out to sea.
  const beach = island.beach;
  let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
  for (let i = 0; i < beach.length; i += 2) {
    bx0 = Math.min(bx0, beach[i]);
    bx1 = Math.max(bx1, beach[i]);
    bz0 = Math.min(bz0, beach[i + 1]);
    bz1 = Math.max(bz1, beach[i + 1]);
  }
  const placed: Array<{ x: number; z: number; r: number }> = [];
  const onBeach = (x: number, z: number, r: number, up: readonly [number, number]) => {
    const sh = water.shore(x, z);
    return (
      insidePoly(beach, x, z) &&
      sh > up[0] &&
      sh < up[1] &&
      offRoad(x, z, r + 2) &&
      clearOfLots(x, z, r + 1) &&
      island.props.every((p) => Math.hypot(p.x - x, p.z - z) > r + 1.5) &&
      island.piers.every((p) => pierClear(p, x, z, r + 1)) &&
      placed.every((q) => Math.hypot(q.x - x, q.z - z) > q.r + r)
    );
  };
  for (const at of [0.3, 0.72]) {
    for (let tries = 0; tries < 60; tries++) {
      const x = bx0 + (bx1 - bx0) * (at + (rand() - 0.5) * 0.16);
      const z = bz0 + rand() * (bz1 - bz0);
      if (!onBeach(x, z, 4, [10, 22])) continue;
      const heading = seaward(x, z);
      landmarks.push({ kind: 'lifeguard_tower', x, z, y: 0, heading, sx: 1, sy: 1, sz: 1 });
      solids.push(obbRect({ cx: x, cz: z, hx: 1.4, hz: 1.4, rot: heading }));
      placed.push({ x, z, r: 6 });
      break;
    }
  }
  for (let tries = 0; tries < 900; tries++) {
    const x = bx0 + rand() * (bx1 - bx0);
    const z = bz0 + rand() * (bz1 - bz0);
    if (!onBeach(x, z, UMBRELLA_GAP / 2, BEACH_UP)) continue;
    const sea = seaward(x, z);
    const fx = Math.sin(sea), fz = Math.cos(sea);
    prop('beach_umbrella', x, z, sea + (rand() - 0.5) * 0.6);
    placed.push({ x, z, r: UMBRELLA_GAP / 2 });
    // Loungers beside it, side by side, their feet to the sea.
    const n = rand() < 0.45 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const across = (n === 1 ? (rand() < 0.5 ? -1 : 1) : i === 0 ? -1 : 1) * 1.1;
      prop('beach_lounger', x + fz * across - fx * 0.3, z - fx * across - fz * 0.3, sea + (rand() - 0.5) * 0.2);
    }
  }

  // --- Flame trees: some of the yard trees by houses, and every other palm down the boulevard's median.
  const houses = island.lots.filter((l) => l.kind === 'house');
  let yard = 0;
  let median = 0;
  for (const p of island.props) {
    if (p.kind === 'tree_round' || p.kind === 'tree_tall') {
      if (!houses.some((h) => Math.hypot(h.x - p.x, h.z - p.z) < Math.max(h.w, h.d) / 2 + 10)) continue;
      if (yard++ % 3 !== 0) continue;
      p.kind = 'flame_tree';
      p.scale = 0.85 + (p.scale - 0.85) * 0.5;
    } else if (p.kind === 'palm') {
      const h = g.nearest(p.x, p.z, 4, hit);
      if (!h || g.edges[h.edge].kind !== 'boulevard' || Math.abs(h.lateral) > 1) continue;
      if (median++ % 2 !== 1) continue;
      p.kind = 'flame_tree';
      p.scale = 0.9;
    }
  }

  // --- Pennants strung along the used-car lot's front.
  const lot = island.lots.find((l) => l.sign >= 0 && SIGNS[l.sign].name === 'USED CARS');
  const pad = lot && island.pads.find((p) => Math.abs(p.rot - lot.rot) < 1e-6 && Math.hypot(p.x - lot.x, p.z - lot.z) < lot.d / 2 + p.d + 2);
  if (pad) {
    const fx = Math.sin(pad.rot), fz = Math.cos(pad.rot);
    const n = Math.max(1, Math.floor(pad.w / 10.5));
    for (let i = 0; i < n; i++) {
      const across = (i - (n - 1) / 2) * 10.5;
      for (const along of [pad.d / 2 - 0.4, 0]) prop('flag_string', pad.x + fx * along + fz * across, pad.z + fz * along - fx * across, pad.rot);
    }
  }

  // --- A signal head over every lane that arrives at a working light.
  const signals = new GraphSignals(g);
  for (let lane = 0; lane < g.edges.length * 2; lane++) {
    if (!signals.signalled(lane)) continue;
    const heading = signalHead(g, lane, P);
    prop('traffic_signal_island', P.x, P.z, heading);
  }

  // --- Gulls: a flock off the end of a pier, the longest first, none crowding another.
  const gulls: IslandDressing['gulls'] = [];
  for (const p of [...island.piers].sort((a, b) => b.length - a.length)) {
    const x = p.x + Math.sin(p.rot) * (p.length + 6), z = p.z + Math.cos(p.rot) * (p.length + 6);
    if (gulls.length < GULL_FLOCKS && gulls.every((f) => Math.hypot(f.x - x, f.z - z) > GULL_APART)) gulls.push({ x, z });
  }

  return { props, landmarks, solids, gulls };
}

/** Is (x, z) at least `r` clear of the pier's deck? */
function pierClear(p: LowKeyIsland['piers'][number], x: number, z: number, r: number): boolean {
  const s = Math.sin(p.rot), c = Math.cos(p.rot);
  const dx = x - p.x, dz = z - p.z;
  const along = dx * s + dz * c;
  const across = dx * c - dz * s;
  return along < -1 - r || along > p.length + r || Math.abs(across) > p.width / 2 + r;
}

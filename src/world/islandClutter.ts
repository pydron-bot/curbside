/**
 * Low Key's lived-in touches, placed after everything else on the island
 * (from a stream of their own): planting along the houses' fronts and
 * sides (bushes, hibiscus, palmettos), and in the yards lawn flamingos,
 * agaves, plastic chairs, a bike by the door, pots either side of it, bin
 * bags put out at the sidewalk, and kayaks and surfboards at the houses
 * near the water; pots and palmettos at the shops' front corners and
 * boxes, pallets and bags out the back; lobster traps, pallets and coolers
 * round the marina's boathouse; coolers by the beach umbrellas, surfboards
 * stood in the sand and kayaks pulled up near the waterline; and agaves,
 * palmettos and bushes along the roadside verges. Pure data:
 * world/islandWorld.ts adds them to the island's street props.
 */
import type { Rect } from './city';
import { StaticGrid } from './collision';
import { GraphSignals } from './graphSignals';
import type { Pose } from './roadGraph';
import { SIDEWALK_W, insidePoly, type Lot, type LowKeyIsland } from './lowKey';
import { mulberry32 } from './random';
import type { StreetProp, StreetPropKind } from './streetProps';

/** What's there already, to keep clear of: a point and the room it takes, m. */
/** Every kind the lived-in pass places: the rest of the furniture was there first. */
export const CLUTTER_KINDS: ReadonlySet<StreetPropKind> = new Set<StreetPropKind>([
  'shrub',
  'shrub_flower',
  'hedge',
  'palmetto',
  'agave',
  'potted_plant',
  'trash_bags',
  'cardboard_boxes',
  'pallets',
  'lawn_flamingo',
  'cooler',
  'surfboards',
  'kayak',
  'lawn_chairs',
  'lobster_traps',
  'bicycle',
  'stop_sign',
  'street_sign',
  'mailbox_post',
  'yard_sign',
  'garden_gnome',
  'bird_bath',
  'wishing_well',
  'tyres',
  'mattress',
  'milk_crates',
  'old_sofa',
  'loose_litter',
  'old_fridge',
]);

export interface Taken {
  x: number;
  z: number;
  r: number;
}

export interface ClutterGround {
  wet(x: number, z: number): boolean;
  /** Signed distance to the coast, m (+ on land). */
  shore(x: number, z: number): number;
  /** On a city ground (world/cityLots.ts): no verge planting there. */
  urban?(x: number, z: number): boolean;
}

/** Room each new kind takes, m. */
const ROOM: Partial<Record<StreetPropKind, number>> = {
  shrub: 0.7,
  shrub_flower: 0.7,
  palmetto: 0.8,
  agave: 0.6,
  potted_plant: 0.35,
  lawn_flamingo: 0.4,
  lawn_chairs: 1.0,
  bicycle: 0.4,
  trash_bags: 0.55,
  cardboard_boxes: 0.5,
  pallets: 0.75,
  kayak: 1.7,
  surfboards: 0.6,
  cooler: 0.35,
  lobster_traps: 0.9,
  mailbox_post: 0.3,
  yard_sign: 0.4,
  garden_gnome: 0.3,
  bird_bath: 0.4,
  wishing_well: 0.95,
  tyres: 0.7,
  mattress: 1.0,
  milk_crates: 0.45,
  old_sofa: 1.0,
  loose_litter: 0.6,
  old_fridge: 0.9,
};
/** Houses near the water (the coast within this, m) keep kayaks and surfboards. */
const WATERSIDE = 45;
/** The paints of the painted things. */
const COOLERS = ['#d0342c', '#2f6fc0', '#2fb5a8', '#f2f2f2'];
const KAYAKS = ['#f2c21b', '#f07a1e', '#d0342c', '#2fb5a8', '#8bd03c'];
const BOARDS = ['#f2f2f2', '#2fb5a8', '#f4a3c0', '#f2c21b', '#3f7fd8'];
/** Mailboxes: black, white, silver, the odd painted one. */
const MAILBOXES = ['#22252a', '#22252a', '#f2f2f2', '#9aa3ab', '#9aa3ab', '#2fb5a8', '#d0342c'];
const BIKES = ['#2fb5a8', '#f07a5a', '#9ad0b5', '#f2c21b', '#d0342c', '#7a5fd0'];
/** Plastic crates and worn sofa covers. */
const CRATES = ['#2f5fb8', '#c8342b', '#3d8f4a', '#2a2c30', '#e8b923'];
const SOFAS = ['#7a5a3c', '#5d6b4a', '#8a3c34', '#4a5470', '#9a8a6a', '#6a4a6a'];

export function clutterIsland(island: LowKeyIsland, ground: ClutterGround, taken: readonly Taken[], solids: readonly Rect[]): StreetProp[] {
  const rand = mulberry32((island.seed ^ 0x11fe5) >>> 0);
  const g = island.graph;
  const out: StreetProp[] = [];
  // What's already standing, by 8 m cell (each thing under the cell size across, so a 3×3 look covers it).
  const PCELL = 8;
  const placed = new Map<number, Taken[]>();
  const pkey = (x: number, z: number) => (Math.floor(x / PCELL) + 4096) * 8192 + Math.floor(z / PCELL) + 4096;
  const take = (t: Taken) => {
    const k = pkey(t.x, t.z);
    const list = placed.get(k);
    if (list) list.push(t);
    else placed.set(k, [t]);
  };
  const free = (x: number, z: number, r: number) => {
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) for (const q of placed.get(pkey(x + i * PCELL, z + j * PCELL)) ?? []) if (Math.hypot(q.x - x, q.z - z) <= q.r + r) return false;
    return true;
  };
  for (const t of taken) take(t);
  const hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
  const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)];

  // Every road's segments, bucketed by the cells they reach (to the sidewalk's back edge and a margin):
  // the nearest centreline isn't enough where a narrow street meets a wide boulevard.
  const CELL = 32;
  const segs: number[] = [];
  const cells = new Map<number, number[]>();
  const key = (cx: number, cz: number) => (cx + 1000) * 4096 + cz + 1000;
  for (const e of g.edges) {
    const reach = e.width / 2 + SIDEWALK_W + 3;
    for (let i = 0; i + 1 < e.xs.length; i++) {
      const at = segs.length;
      segs.push(e.xs[i], e.zs[i], e.xs[i + 1], e.zs[i + 1], e.width / 2 + SIDEWALK_W);
      const x0 = Math.floor((Math.min(e.xs[i], e.xs[i + 1]) - reach) / CELL);
      const x1 = Math.floor((Math.max(e.xs[i], e.xs[i + 1]) + reach) / CELL);
      const z0 = Math.floor((Math.min(e.zs[i], e.zs[i + 1]) - reach) / CELL);
      const z1 = Math.floor((Math.max(e.zs[i], e.zs[i + 1]) + reach) / CELL);
      for (let cx = x0; cx <= x1; cx++)
        for (let cz = z0; cz <= z1; cz++) {
          const list = cells.get(key(cx, cz));
          if (list) list.push(at);
          else cells.set(key(cx, cz), [at]);
        }
    }
  }
  /** Off the roads and their sidewalks (junctions too) with `r` to spare (r under the 3 m margin). */
  const offStreet = (x: number, z: number, r: number, pavement = SIDEWALK_W) => {
    for (const o of cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      const ax = segs[o];
      const az = segs[o + 1];
      const dx = segs[o + 2] - ax;
      const dz = segs[o + 3] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(ax + dx * t - x, az + dz * t - z) < segs[o + 4] - SIDEWALK_W + pavement + r) return false;
    }
    // A junction's disc is its widest road's half plus 2 m: inside the 3 m sidewalks' reach above.
    return true;
  };
  // The pads (driveways, car parks) with their turn worked out once, and a reach to skip the far ones.
  const pads = island.pads.map((p) => ({ x: p.x, z: p.z, s: Math.sin(p.rot), c: Math.cos(p.rot), hw: p.w / 2, hd: p.d / 2, reach: Math.hypot(p.w, p.d) / 2 }));
  const onPad = (x: number, z: number, r: number) =>
    pads.some((p) => {
      const dx = x - p.x;
      const dz = z - p.z;
      if (Math.abs(dx) > p.reach + r || Math.abs(dz) > p.reach + r) return false;
      return Math.abs(dx * p.c - dz * p.s) < p.hw + r && Math.abs(dx * p.s + dz * p.c) < p.hd + r;
    });
  // A rotated building meets its own box, not the bounds round it (a tilted shop's back corner has room for its bins).
  const walls = new StaticGrid([...island.obstacles, ...solids]);
  const inside = (x: number, z: number, r: number) =>
    walls.near(x, z, r).some((o) => {
      if (x <= o.minX - r || x >= o.maxX + r || z <= o.minZ - r || z >= o.maxZ + r) return false;
      const b = o.obb;
      if (!b) return true;
      const s = Math.sin(b.rot);
      const c = Math.cos(b.rot);
      const dx = x - b.cx;
      const dz = z - b.cz;
      return Math.abs(dx * c - dz * s) < b.hx + r && Math.abs(dx * s + dz * c) < b.hz + r;
    });
  const onPier = (x: number, z: number, r: number) =>
    island.piers.some((p) => {
      const s = Math.sin(p.rot);
      const c = Math.cos(p.rot);
      const dx = x - p.x;
      const dz = z - p.z;
      const along = dx * s + dz * c;
      return along > -1 - r && along < p.length + r && Math.abs(dx * c - dz * s) < p.width / 2 + r;
    });
  // The cheap checks first: most tries fail on something already there.
  const clear = (x: number, z: number, r: number) =>
    free(x, z, r) && !onPad(x, z, r) && !onPier(x, z, r) && !inside(x, z, r) && offStreet(x, z, r) && !ground.wet(x, z) && ground.shore(x, z) > 1 + r;
  const put = (kind: StreetPropKind, x: number, z: number, heading: number, scale = 1, tint?: string) => {
    const r = (ROOM[kind] ?? 0.5) * scale;
    if (!clear(x, z, r)) return false;
    out.push(
      tint
        ? {
            kind,
            x,
            z,
            heading,
            scale,
            phase: rand() * 10,
            eastWest: false,
            tint,
          }
        : { kind, x, z, heading, scale, phase: rand() * 10, eastWest: false },
    );
    take({ x, z, r });
    return true;
  };
  /** A point `u` across and `v` along the lot's front (toward its road) from its middle. */
  const at = (l: Lot, u: number, v: number) => {
    const s = Math.sin(l.rot);
    const c = Math.cos(l.rot);
    return { x: l.x + u * c + v * s, z: l.z - u * s + v * c };
  };
  const plant = (): StreetPropKind => {
    const r = rand();
    return r < 0.35 ? 'shrub' : r < 0.7 ? 'shrub_flower' : 'palmetto';
  };

  junctionSigns();
  for (const l of island.lots) {
    if (l.kind === 'house' || l.kind === 'trailer') yard(l);
    else if (l.kind === 'shop' || l.kind === 'motel') shop(l);
    else if (l.kind === 'boathouse') marina(l);
  }
  beach();
  verges();
  // Junk last, from a stream of its own, so everything above stays where it was.
  junk();
  return out;

  /**
   * A stop sign on the right kerb of each road arriving at a junction without lights where three or more
   * meet, facing the cars; a street-name post at each junction with lights.
   */
  function junctionSigns(): void {
    const signals = new GraphSignals(g);
    const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
    const named = new Set<number>();
    // On the pavement, so off the carriageways only (a crossing road can be close where they meet at a slant),
    // clear of what's there, the buildings and the water.
    const sign = (kind: StreetPropKind, x: number, z: number, heading: number) => {
      if (!offStreet(x, z, 0.2, 0) || !free(x, z, 0.35) || inside(x, z, 0.2) || onPad(x, z, 0.2) || onPier(x, z, 0.3) || ground.wet(x, z)) return;
      out.push({ kind, x, z, heading, scale: 1, phase: 0, eastWest: false });
      take({ x, z, r: 0.35 });
    };
    for (let lane = 0; lane < g.edges.length * 2; lane++) {
      const node = g.laneTo(lane);
      // Not facing a way nobody drives in (one-way out, closed, on foot).
      if (g.nodes[node].edges.length < 3 || !g.drivable(lane)) continue;
      const width = g.edges[lane >> 1].width;
      if (signals.signalled(lane)) {
        // The names once per junction, on the far kerb of the first road in (the lights' pole is on the near one).
        if (named.has(node)) continue;
        named.add(node);
        g.lanePose(lane, g.laneEnd(lane) - 1, -(width / 2 + 0.6), P);
        sign('street_sign', P.x, P.z, 0);
        continue;
      }
      g.lanePose(lane, g.laneEnd(lane) - 1, width / 2 + 0.6, P);
      sign('stop_sign', P.x, P.z, Math.atan2(-P.tx, -P.tz));
    }
  }

  /** The lot's driveway (a pad without bays along its side), as (across, front end along) in the lot's frame; null if none. */
  function driveway(l: Lot): { u: number; v: number; hw: number } | null {
    const s = Math.sin(l.rot);
    const c = Math.cos(l.rot);
    for (const p of island.pads) {
      if (p.bays || Math.abs(p.rot - l.rot) > 1e-6) continue;
      const dx = p.x - l.x;
      const dz = p.z - l.z;
      const u = dx * c - dz * s;
      const v = dx * s + dz * c;
      if (Math.abs(u) > l.w / 2 + p.w + 1 || Math.abs(v) > l.d / 2 + p.d) continue;
      return { u, v: v + p.d / 2, hw: p.w / 2 };
    }
    return null;
  }

  function yard(l: Lot): void {
    const trailer = l.kind === 'trailer';
    const front = l.d / 2;
    // The mailbox on its post at the sidewalk, beside the driveway's mouth (else by the front path), facing the road.
    if (rand() < (trailer ? 0.7 : 0.9)) {
      const d = driveway(l);
      const h = d ? null : g.nearest(l.x, l.z, 40, hit);
      const setback = h ? h.dist - g.edges[h.edge].width / 2 - SIDEWALK_W - l.d / 2 : 0;
      const p = d ? at(l, d.u - Math.sign(d.u) * (d.hw + 0.5), d.v - 0.45) : at(l, 1.1, front + setback - 0.45);
      if (d || h) put('mailbox_post', p.x, p.z, l.rot + (rand() - 0.5) * 0.1, 1, pick(MAILBOXES));
    }
    // Planting along the front, a gap at the door.
    if (rand() < (trailer ? 0.45 : 0.7)) {
      for (let u = -l.w / 2 + 0.7; u <= l.w / 2 - 0.7; u += 1.7) {
        if (Math.abs(u) < 1.3 || rand() > 0.75) continue;
        const p = at(l, u, front + 0.9);
        put(plant(), p.x, p.z, rand() * 6.28, 0.7 + rand() * 0.25);
      }
    }
    // Down a side or two.
    for (const side of [-1, 1]) {
      if (rand() > 0.3) continue;
      for (let v = -l.d / 2 + 1; v <= l.d / 2 - 1; v += 2.2) {
        const p = at(l, side * (l.w / 2 + 0.9), v);
        put(rand() < 0.5 ? 'shrub' : 'palmetto', p.x, p.z, rand() * 6.28, 0.7 + rand() * 0.25);
      }
    }
    // Pots either side of the door.
    if (rand() < 0.35) {
      for (const u of [-1, 1]) {
        const p = at(l, u, front + 0.45);
        put('potted_plant', p.x, p.z, rand() * 6.28, 0.8 + rand() * 0.2);
      }
    }
    // A bike leant by the door, along the wall.
    if (rand() < 0.2) {
      const p = at(l, (rand() < 0.5 ? -1 : 1) * 2.2, front + 0.55);
      put('bicycle', p.x, p.z, l.rot + Math.PI / 2, 1, pick(BIKES));
    }
    // The front yard: flamingos, an agave or two, chairs.
    const yardAt = () => at(l, (rand() - 0.5) * l.w, front + 2.5 + rand() * 3);
    // Flamingos come in pairs, a touch big so they read from the camera.
    if (rand() < 0.22) {
      const p = yardAt();
      const h = l.rot + (rand() - 0.5) * 1.2;
      put('lawn_flamingo', p.x, p.z, h, 1.4);
      put('lawn_flamingo', p.x + Math.cos(l.rot) * 0.7, p.z - Math.sin(l.rot) * 0.7, h + 0.5, 1.3);
    }
    for (let k = rand() < 0.3 ? 1 + Math.floor(rand() * 2) : 0; k > 0; k--) {
      const p = yardAt();
      put('agave', p.x, p.z, rand() * 6.28, 0.8 + rand() * 0.4);
    }
    // Lawn ornaments: gnomes (big enough to see), a bird bath, now and then a wishing well.
    for (let k = rand() < 0.18 ? 1 + Math.floor(rand() * 3) : 0; k > 0; k--) {
      const p = yardAt();
      put('garden_gnome', p.x, p.z, l.rot + (rand() - 0.5) * 1.2, 1.5 + rand() * 0.2);
    }
    if (rand() < 0.14) {
      const p = yardAt();
      put('bird_bath', p.x, p.z, rand() * 6.28, 1.1);
    }
    if (!trailer && rand() < 0.05) {
      const p = yardAt();
      put('wishing_well', p.x, p.z, l.rot + (rand() - 0.5) * 0.6);
    }
    // For sale: a board out front by the sidewalk, facing the road.
    if (rand() < 0.07) {
      const h = g.nearest(l.x, l.z, 40, hit);
      if (h) {
        const setback = h.dist - g.edges[h.edge].width / 2 - SIDEWALK_W - l.d / 2;
        const p = at(l, (rand() < 0.5 ? -1 : 1) * (1.6 + rand() * Math.max(0, l.w / 2 - 2)), front + setback - 1.3);
        put('yard_sign', p.x, p.z, l.rot + (rand() - 0.5) * 0.2, 1.2);
      }
    }
    if (rand() < (trailer ? 0.3 : 0.18)) {
      const p = yardAt();
      put('lawn_chairs', p.x, p.z, l.rot + (rand() - 0.5) * 0.8);
    }
    // Bin bags put out at the sidewalk.
    if (rand() < 0.12) {
      const h = g.nearest(l.x, l.z, 40, hit);
      if (h) {
        const setback = h.dist - g.edges[h.edge].width / 2 - SIDEWALK_W - l.d / 2;
        const p = at(l, (rand() - 0.5) * l.w, front + setback - 0.7);
        put('trash_bags', p.x, p.z, l.rot + (rand() - 0.5));
      }
    }
    // By the water: a kayak in the side yard, boards against the wall.
    if (ground.shore(l.x, l.z) < WATERSIDE) {
      const side = rand() < 0.5 ? -1 : 1;
      if (rand() < 0.4) {
        const p = at(l, side * (l.w / 2 + 2), (rand() - 0.5) * l.d * 0.6);
        put('kayak', p.x, p.z, l.rot + (rand() - 0.5) * 0.3, 1, pick(KAYAKS));
      }
      if (rand() < 0.3) {
        const p = at(l, -side * (l.w / 2 + 0.6), (rand() - 0.5) * l.d * 0.5);
        put('surfboards', p.x, p.z, l.rot - (side * Math.PI) / 2, 1, pick(BOARDS));
      }
    }
  }

  function shop(l: Lot): void {
    // Pots or palmettos at the front corners, beside the walls (the car park is in front).
    if (rand() < 0.5) {
      const kind: StreetPropKind = rand() < 0.5 ? 'potted_plant' : 'palmetto';
      for (const side of [-1, 1]) {
        const p = at(l, side * (l.w / 2 + 0.8), l.d / 2 - 1);
        put(kind, p.x, p.z, rand() * 6.28, kind === 'potted_plant' ? 1.2 : 0.85);
      }
    }
    // Out the back: boxes, pallets, bags.
    if (rand() < 0.6) {
      for (let k = 1 + Math.floor(rand() * 3); k > 0; k--) {
        const p = at(l, (rand() - 0.5) * (l.w - 2), -l.d / 2 - 1.1);
        put(pick(['cardboard_boxes', 'pallets', 'trash_bags'] as const), p.x, p.z, l.rot + (rand() - 0.5) * 0.6);
      }
    }
  }

  function marina(l: Lot): void {
    const kinds: StreetPropKind[] = ['lobster_traps', 'lobster_traps', 'pallets', 'cooler', 'lobster_traps'];
    for (const kind of kinds) {
      for (let tries = 0; tries < 12; tries++) {
        const side = Math.floor(rand() * 4);
        const off = 1.2 + rand() * 2.5;
        const u = side === 0 ? -l.w / 2 - off : side === 1 ? l.w / 2 + off : (rand() - 0.5) * l.w;
        const v = side === 2 ? -l.d / 2 - off : side === 3 ? l.d / 2 + off : (rand() - 0.5) * l.d;
        const p = at(l, u, v);
        if (put(kind, p.x, p.z, l.rot + (rand() - 0.5) * 0.5, 1, kind === 'cooler' ? pick(COOLERS) : undefined)) break;
      }
    }
  }

  function beach(): void {
    // A cooler by a third of the umbrellas.
    for (const p of island.props) {
      if (p.kind !== 'beach_umbrella' || rand() > 0.35) continue;
      const tint = pick(COOLERS);
      for (let k = 0, a = rand() * 6.28; k < 6; k++, a += 1.05) if (put('cooler', p.x + Math.sin(a) * 1.5, p.z + Math.cos(a) * 1.5, rand() * 6.28, 1, tint)) break;
    }
    let bx0 = Infinity,
      bx1 = -Infinity,
      bz0 = Infinity,
      bz1 = -Infinity;
    for (let i = 0; i < island.beach.length; i += 2) {
      bx0 = Math.min(bx0, island.beach[i]);
      bx1 = Math.max(bx1, island.beach[i]);
      bz0 = Math.min(bz0, island.beach[i + 1]);
      bz1 = Math.max(bz1, island.beach[i + 1]);
    }
    const seaward = (x: number, z: number) => Math.atan2(ground.shore(x - 1, z) - ground.shore(x + 1, z), ground.shore(x, z - 1) - ground.shore(x, z + 1));
    const sand = (want: number, kind: StreetPropKind, up: readonly [number, number], paints: readonly string[]) => {
      for (let tries = 0, n = 0; tries < want * 40 && n < want; tries++) {
        const x = bx0 + rand() * (bx1 - bx0);
        const z = bz0 + rand() * (bz1 - bz0);
        const sh = ground.shore(x, z);
        if (!insidePoly(island.beach, x, z) || sh < up[0] || sh > up[1]) continue;
        // Kayaks lie along the shore, boards face the sea.
        const sea = seaward(x, z);
        if (put(kind, x, z, kind === 'kayak' ? sea + Math.PI / 2 + (rand() - 0.5) * 0.5 : sea + Math.PI, 1, pick(paints))) n++;
      }
    };
    sand(5, 'kayak', [3.5, 7], KAYAKS);
    sand(5, 'surfboards', [6, 18], BOARDS);
  }

  function verges(): void {
    // Along the streets and the boulevard, just off the sidewalk: an agave, a palmetto or a bush, often in twos.
    const P = { x: 0, z: 0, tx: 0, tz: 1 };
    for (let e = 0; e < g.edges.length; e++) {
      const E = g.edges[e];
      if (E.kind !== 'street' && E.kind !== 'boulevard') continue;
      for (let s = 6 + rand() * 10; s < E.length - 6; s += 12 + rand() * 14) {
        for (const side of [-1, 1]) {
          if (rand() > 0.35) continue;
          g.centre(e, s, P);
          const off = E.width / 2 + SIDEWALK_W + 1.2 + rand() * 1.6;
          const x = P.x - P.tz * off * side;
          const z = P.z + P.tx * off * side;
          const r = rand();
          const kind: StreetPropKind = r < 0.45 ? 'agave' : r < 0.8 ? 'palmetto' : 'shrub';
          if (ground.urban?.(x, z)) continue;
          if (!put(kind, x, z, rand() * 6.28, 0.75 + rand() * 0.35)) continue;
          if (rand() < 0.5) put(kind === 'agave' ? 'agave' : 'shrub', x + P.tx * 1.5, z + P.tz * 1.5, rand() * 6.28, 0.6 + rand() * 0.3);
        }
      }
    }
  }

  /**
   * Junk and litter: tyres, an old sofa or a fridge in a trailer's yard (now and then a house's), a mattress or
   * a fridge put out at the sidewalk, crates and a scatter of rubbish out the back of the shops and the
   * marina, litter by some of the beach's umbrellas.
   */
  function junk(): void {
    const jr = mulberry32((island.seed ^ 0x7a5e1) >>> 0);
    const one = <T>(list: readonly T[]) => list[Math.floor(jr() * list.length)];
    const tries = (n: number, spot: () => { x: number; z: number } | null, kind: StreetPropKind, heading: () => number, tint?: () => string) => {
      for (let k = 0; k < n; k++) {
        const p = spot();
        if (p && put(kind, p.x, p.z, heading(), 1, tint?.())) return;
      }
    };
    for (const l of island.lots) {
      const yardAt = () => at(l, (jr() < 0.5 ? -1 : 1) * (l.w / 2 + 1 + jr() * 2.5), (jr() - 0.5) * l.d * 0.8);
      const backAt = () => at(l, (jr() - 0.5) * (l.w - 2), -l.d / 2 - 1.2 - jr() * 1.2);
      const kerbAt = () => {
        const h = g.nearest(l.x, l.z, 40, hit);
        if (!h) return null;
        const setback = h.dist - g.edges[h.edge].width / 2 - SIDEWALK_W - l.d / 2;
        return at(l, (jr() - 0.5) * l.w, l.d / 2 + setback - 1);
      };
      const turned = () => l.rot + (jr() - 0.5) * 1.2;
      if (l.kind === 'trailer' || l.kind === 'house') {
        const trailer = l.kind === 'trailer';
        if (jr() < (trailer ? 0.3 : 0.05)) tries(4, yardAt, 'tyres', () => jr() * 6.28);
        if (jr() < (trailer ? 0.16 : 0.02)) tries(4, yardAt, 'old_sofa', turned, () => one(SOFAS));
        if (jr() < (trailer ? 0.08 : 0.015)) tries(4, yardAt, 'old_fridge', turned);
        if (jr() < (trailer ? 0.05 : 0.02)) tries(2, kerbAt, jr() < 0.6 ? 'mattress' : 'old_fridge', () => l.rot + Math.PI / 2 + (jr() - 0.5) * 0.4);
      } else if (l.kind === 'shop' || l.kind === 'motel') {
        if (jr() < 0.45) tries(4, backAt, 'milk_crates', turned, () => one(CRATES));
        if (jr() < 0.35) tries(4, backAt, 'loose_litter', () => jr() * 6.28);
        if (jr() < 0.08) tries(4, backAt, 'tyres', () => jr() * 6.28);
      } else if (l.kind === 'boathouse') {
        if (jr() < 0.6) tries(8, () => at(l, (jr() - 0.5) * (l.w + 4), (jr() < 0.5 ? -1 : 1) * (l.d / 2 + 1.5 + jr() * 2)), 'milk_crates', turned, () => one(CRATES));
      }
    }
    for (const p of island.props) {
      if (p.kind !== 'beach_umbrella' || jr() > 0.15) continue;
      for (let k = 0, a = jr() * 6.28; k < 6; k++, a += 1.05) if (put('loose_litter', p.x + Math.sin(a) * 2.2, p.z + Math.cos(a) * 2.2, jr() * 6.28)) break;
    }
  }
}

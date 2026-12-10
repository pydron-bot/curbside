/**
 * A map file as the island the game plays (world/lowKey.ts's shapes), and
 * back: `islandFromMap` builds the road graph and finishes the island
 * (lamp heads, collision, the barriers, bounds: lowKey.ts
 * finishIsland); `mapFromIsland` writes a generated island out as a map
 * file (how `maps/lowkey.json` was made, tests/mapFiles.test.ts).
 *
 * Pure: no three.js.
 */
import { finishIsland, SIGNS, type LowKeyIsland, type Lot } from './lowKey';
import { mulberry32 } from './random';
import { RoadGraph, type EdgeSpec, type NodeSpec } from './roadGraph';
import { emptyContent } from './mapContent';
import { MAP_FORMAT, MAP_VERSION, type MapFile, type MapSpot, type Pt } from './mapFile';
import { worldEntry } from './mapChoice';

/**
 * Does a road's `link` go anywhere in this build: a shipped world (WORLDS)
 * or a map kept on this device? A link to one that isn't (Northridge's
 * north bridge, to a map still to come) is a barrier dead end until it is.
 */
export const liveLink = (id: string | undefined): boolean => !!id && worldEntry(id) !== null;

const flat = (poly: readonly Pt[]): Float32Array => {
  const out = new Float32Array(poly.length * 2);
  poly.forEach(([x, z], i) => {
    out[i * 2] = x;
    out[i * 2 + 1] = z;
  });
  return out;
};
const pairs = (a: ArrayLike<number>): Pt[] => {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < a.length; i += 2) out.push([a[i], a[i + 1]]);
  return out;
};
/** Low Key's shapes' ids, in the generator's order. */
const SHAPE_IDS = ['island', 'beach'];
const spot = (s: MapSpot) => ({ x: s.x, z: s.z, heading: s.heading });

/** A map file's road graph (all islandFromMap builds of its roads; game/content.ts snaps the content to it). */
export function graphFromMap(map: MapFile): RoadGraph {
  const nodeIndex = new Map(map.roads.nodes.map((n, i) => [n.id, i]));
  const nodes: NodeSpec[] = map.roads.nodes.map((n) => ({ x: n.x, z: n.z, signal: n.control === 'signal', stop: n.control === 'stop', barrier: !!n.barrier, linked: liveLink(n.link) }));
  const edges: EdgeSpec[] = map.roads.edges.map((e) => ({
    a: nodeIndex.get(e.a)!,
    b: nodeIndex.get(e.b)!,
    via: e.via?.map(([x, z]) => ({ x, z })),
    kind: e.style,
    width: e.width,
    median: e.median ?? 0,
    // One-way: [n, 0] a→b, [0, n] b→a.
    lanes: Math.max(e.lanes[0], e.lanes[1]),
    oneway: e.lanes[1] === 0 ? 1 : e.lanes[0] === 0 ? -1 : undefined,
    access: e.access,
    major: e.major,
    speed: e.speed,
    deck: e.deck ? { height: e.deck.height, rampA: e.deck.ramp[0], rampB: e.deck.ramp[1] } : undefined,
  }));
  const g = new RoadGraph(nodes, edges);
  g.cityStreets = map.lots.some((l) => !!l.style);
  return g;
}

/** The island a map file describes. Its first land outline is the coast, its first sand the beach. */
export function islandFromMap(map: MapFile): LowKeyIsland {
  const signIndex = new Map(SIGNS.map((s, i) => [s.name, i]));
  const lots: Lot[] = map.lots.map((l) => {
    const lot: Lot = { kind: l.kind, x: l.x, z: l.z, rot: l.rot, w: l.w, d: l.d, h: l.h, wall: l.wall, roof: l.roof, sign: l.sign ? (signIndex.get(l.sign) ?? -1) : -1, seed: l.seed };
    // A city building keeps to a quarter turn (its walls are drawn along x and z).
    if (l.style) Object.assign(lot, { style: l.style, rot: Math.round(l.rot / (Math.PI / 2)) * (Math.PI / 2) }, l.box ? { box: l.box } : {});
    return lot;
  });
  const pierIndex = new Map(map.piers.map((p, i) => [p.id, i]));
  // Blink phases aren't map data: seeded here.
  const phase = mulberry32(map.seed ^ 0x9a5e);
  const { police, fire, hospital } = map.places;
  return finishIsland({
    seed: map.seed,
    graph: graphFromMap(map),
    shapes: map.surfaces.map((s) => ({ kind: s.kind, poly: flat(s.poly), ...(s.seed === undefined ? {} : { seed: s.seed }), ...(s.depth === undefined ? {} : { depth: s.depth }) })),
    areas: map.areas.map((a) => ({ name: a.name, style: a.style, poly: flat(a.poly) })),
    lots,
    pads: map.pads.map((p) => ({ ...p })),
    piers: map.piers.map(({ id: _id, ...p }) => p),
    boats: map.boats.map((b) => ({ ...b })),
    slips: map.slips.map((s) => ({ pier: pierIndex.get(s.pier)!, side: s.side, x: s.x, z: s.z, rot: s.rot })),
    props: map.props.map((p) => ({ kind: p.kind, x: p.x, z: p.z, heading: p.heading, scale: p.scale, phase: phase() * 10, eastWest: false, ...(p.tint ? { tint: p.tint } : {}) })),
    parked: map.parking.map((s) => (s.archetype ? { ...spot(s), archetype: s.archetype } : spot(s))),
    spawn: spot(map.places.spawn),
    police: police ? { ...spot(police), bays: police.bays.map(spot) } : null,
    fire: fire ? { ...spot(fire), bays: fire.bays.map(spot), frontX: fire.frontX, frontZ: fire.frontZ } : null,
    hospital: hospital ? { ...spot(hospital), bays: hospital.bays.map(spot), bayX: hospital.bayX, bayZ: hospital.bayZ } : null,
    ...(map.places.sprays ? { sprays: map.places.sprays.map(spot) } : {}),
  });
}

/**
 * A generated island as a map file (before buildIslandWorld dresses it: the
 * dressing, extras and clutter are placed again at load). Road edges keep
 * the points their curves were built through, not the samples.
 */
export function mapFromIsland(island: LowKeyIsland, meta: { id: string; name: string; author?: string }): MapFile {
  const g = island.graph;
  return {
    format: MAP_FORMAT,
    version: MAP_VERSION,
    id: meta.id,
    name: meta.name,
    author: meta.author ?? '',
    seed: island.seed,
    content: emptyContent(),
    places: {
      spawn: spot(island.spawn),
      ...(island.police ? { police: { ...spot(island.police), bays: (island.police.bays ?? []).map(spot) } } : {}),
      ...(island.fire ? { fire: { ...spot(island.fire), bays: (island.fire.bays ?? []).map(spot), frontX: island.fire.frontX, frontZ: island.fire.frontZ } } : {}),
      ...(island.hospital ? { hospital: { ...spot(island.hospital), bays: (island.hospital.bays ?? []).map(spot), bayX: island.hospital.bayX, bayZ: island.hospital.bayZ } } : {}),
      ...(island.sprays?.length ? { sprays: island.sprays.map(spot) } : {}),
    },
    surfaces: island.shapes.map((s, i) => ({ id: SHAPE_IDS[i] ?? `${s.kind}${i}`, kind: s.kind, poly: pairs(s.poly), ...(s.seed === undefined ? {} : { seed: s.seed }), ...(s.depth === undefined ? {} : { depth: s.depth }) })),
    areas: island.areas.map((a, i) => ({ id: `area${i}`, name: a.name, style: a.style, poly: pairs(a.poly) })),
    roads: {
      nodes: g.nodes.map((n, i) => ({
        id: `n${i}`,
        x: n.x,
        z: n.z,
        ...(n.signal ? { control: 'signal' as const } : n.stop ? { control: 'stop' as const } : {}),
        ...(n.barrier ? { barrier: true as const } : {}),
      })),
      edges: g.edges.map((e, i) => {
        const via = g.specs[i]?.via;
        return {
          id: `e${i}`,
          a: `n${e.a}`,
          b: `n${e.b}`,
          style: e.kind,
          width: e.width,
          ...(e.median ? { median: e.median } : {}),
          lanes: [e.oneway < 0 ? 0 : e.lanes, e.oneway > 0 ? 0 : e.lanes] as [number, number],
          ...(e.access !== 'open' ? { access: e.access } : {}),
          ...(e.major ? { major: true as const } : {}),
          speed: e.speed,
          ...(e.deck ? { deck: { height: e.deck.height, ramp: [e.deck.rampA, e.deck.rampB] as [number, number] } } : {}),
          ...(via?.length ? { via: via.map((p): Pt => [p.x, p.z]) } : {}),
        };
      }),
    },
    lots: island.lots.map((l, i) => ({ id: `L${i}`, kind: l.kind, x: l.x, z: l.z, rot: l.rot, w: l.w, d: l.d, h: l.h, wall: l.wall, roof: l.roof, ...(l.sign >= 0 ? { sign: SIGNS[l.sign].name } : {}), seed: l.seed, ...(l.style ? { style: l.style } : {}) })),
    pads: island.pads.map((p) => ({ ...p })),
    piers: island.piers.map((p, i) => ({ id: `pier${i}`, ...p })),
    boats: island.boats.map((b) => ({ ...b })),
    slips: island.slips.map((s) => ({ pier: `pier${s.pier}`, side: s.side as 1 | -1, x: s.x, z: s.z, rot: s.rot })),
    parking: island.parked.map((s) => (s.archetype ? { ...spot(s), archetype: s.archetype } : spot(s))),
    props: island.props.map((p) => ({ kind: p.kind, x: p.x, z: p.z, heading: p.heading, scale: p.scale })),
    fountains: [],
    sprinklers: [],
  };
}

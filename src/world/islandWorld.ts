/**
 * Low Key as the game boots it: the island (its map file, world/mapIsland.ts), its baked
 * land and sand fields, its lamp table, and the shapes the rest of the game
 * already takes for the city: a City (no grid blocks: its buildings are
 * the island's, rotated, so the obstacles carry an `obb`), a Dressing (the
 * island's street props as knockables and solids), and parking spots.
 * Pure data.
 */
import type { City } from './city';
import type { Dressing } from './dressing';
import { buildLampField, type LampField } from './lampField';
import { bakeIslandField, RURAL_CELL, type IslandField } from './islandField';
import { isRuralKind } from './mapFile';
import { bakeRelief, reliefHeight, type Relief } from './relief';
import { dressMountainFoot } from './mountainFoot';
import { stampCountryGround } from './countryGround';
import { scatterForest, type Forest } from './forest';
import { obbRect, type LowKeyIsland } from './lowKey';
import { COUNTRY_KNOCK, COUNTRY_RAISED, COUNTRY_SOLIDS, type CountryPropKind } from './countryProps';
import { areaLookup } from './areas';
import type { MapFile } from './mapFile';
import { islandFromMap } from './mapIsland';
import { lowKeyMap } from './shippedMaps';
import { useAreas } from './districts';
import { islandWater, type IslandWater } from './islandWater';
import { inRect, placeIslandExtras, type IslandExtras } from './islandExtras';
import { placePowerLines, type PowerLines } from './islandPower';
import { dressIsland } from './islandDressing';
import { planSeaside, type SeasidePlan } from './seaside';
import { islandCarts, mapCarts } from './islandSpots';
import { placeIslandBusStops } from './islandStops';
import { clutterIsland, type Taken } from './islandClutter';
import { polesOf, type StreetProps } from './streetProps';
import { mapParkWater, type ParkWater } from './parkWater';
import { carParkRects, cityBuildings, isCityLot, urbanCells, urbanZones, type UrbanZone } from './cityLots';
import { placeGraphRoadworks } from './roadworks';
import { placeMapLandmarks } from './landmarkProps';
import { LANDMARK_KNOCK_ID } from './dressing';
import type { Knockable } from './streetProps';
import { mapContent } from '../game/content';
import type { Placer } from './kerbs';
import { keyedStream } from './random';
import type { KnockableItem } from '../systems/knockables';
import type { ParkingSpot } from '../game/population';
import { VEHICLE_SPECS, type VehicleArchetype } from '../entities/vehicle';

export interface IslandWorld {
  island: LowKeyIsland;
  field: IslandField;
  lamps: LampField;
  city: City;
  dressing: Dressing;
  /** Cars parked round the island at the start of a life. */
  parked: ParkingSpot[];
  /** The sea you sink and swim in (not the causeways or the piers). */
  water: IslandWater;
  /** Weapon crates, stunt ramps (and the pier jump) and the respray booth (world/islandExtras.ts). */
  extras: IslandExtras;
  /** Poles (among the street props) and the wires between them (world/islandPower.ts). */
  power: PowerLines;
  /** Where the gulls wheel: off the piers' ends (world/islandDressing.ts). */
  gulls: Array<{ x: number; z: number }>;
  /** Anglers' spots on the piers, beachgoers' by the umbrellas, boats' loops offshore (world/seaside.ts). */
  seaside: SeasidePlan;
  /** The map's city, if it has any (city buildings or grounds): its zones and per-cell ground for the ground shader (world/cityLots.ts). */
  urban: { zones: UrbanZone[]; cells: Uint8Array } | null;
  /** Its fountains (each in its plaza) and sprinklers (world/parkWater.ts). */
  parkWater: ParkWater;
  /** Its mountains and gorges (world/relief.ts), or null with none; their walls are among the island's obstacles. */
  relief: Relief | null;
  /** A country map's trees, undergrowth and rocks (world/forest.ts), or null; its trunks join the collision grid (main.ts). */
  forest: Forest | null;
}

/** Knock these flying, as the city's furniture. */
const KNOCKABLE: Record<string, number> = {
  hydrant: 0.35,
  trash_bin: 0.45,
  mailbox: 0.4,
  bench: 0.9,
  beach_umbrella: 0.5,
  beach_lounger: 0.7,
  // The lived-in clutter (world/islandClutter.ts).
  potted_plant: 0.35,
  trash_bags: 0.5,
  cardboard_boxes: 0.5,
  pallets: 0.6,
  lawn_flamingo: 0.35,
  cooler: 0.35,
  lawn_chairs: 0.9,
  bicycle: 0.5,
  stop_sign: 0.25,
  street_sign: 0.25,
  mailbox_post: 0.3,
  yard_sign: 0.4,
  garden_gnome: 0.25,
  bird_bath: 0.4,
  wishing_well: 0.85,
  tyres: 0.55,
  mattress: 0.95,
  milk_crates: 0.4,
  old_sofa: 0.95,
  old_fridge: 0.85,
  // Northridge's kerbside (world/countryProps.ts).
  ...COUNTRY_KNOCK,
};
/** Trees take more room round their trunks. */
const TREES = new Set(['tree_round', 'tree_tall', 'palm', 'flame_tree']);
/** The paint of a map's own parked vehicles (a spot with an archetype). */
const OWN_PAINT: Partial<Record<VehicleArchetype, string>> = { snowmobile: '#c8342b', atv: '#3d8f4a', snowplough: '#e8782a' };
const PAINTS = ['#c8342b', '#2f6fc0', '#e8b923', '#f2f2f2', '#2fb5a8', '#7a3fb0', '#e86a2b', '#3d8f4a', '#d9d6cc', '#1d1f26', '#9ad0f5', '#f4a3c0'];
const ARCHETYPES: VehicleArchetype[] = ['sedan', 'sedan', 'compact', 'compact', 'van', 'sports', 'pickup', 'taxi', 'scooter'];
/** A country map's driveways: pickups first, estates, the odd quad or motorhome. */
const COUNTRY_PARKED: VehicleArchetype[] = ['pickup', 'pickup', 'pickup', 'sedan', 'wagon', 'wagon', 'van', 'compact', 'atv', 'rv', 'muscle'];

/** A food cart stands at least this far from any of the island's props (a palm's trunk, a lamp), m. */
const CART_CLEAR = 3.5;

/** The island world a map file describes (Low Key's, shipped, by default). */
export function buildIslandWorld(map: MapFile = lowKeyMap()): IslandWorld {
  const island = islandFromMap(map);
  const seed = map.seed;
  // The city's buildings stand in the collision grid as themselves (the breaches find their faces there).
  const buildings = cityBuildings(island);
  let k0 = 0;
  island.lots.forEach((l, i) => {
    if (isCityLot(l)) island.obstacles[i] = buildings[k0++];
  });
  // The country's 2 km at the coast's 2 m would be nine times Low Key's field: its grounds are coarse enough at 4.
  const field = bakeIslandField(island.shapes, island.bounds, island.shapes.some((s) => isRuralKind(s.kind)) ? RURAL_CELL : 2);
  stampCountryGround(field, island.lots, island.graph);
  /** On a city ground (the yards, parks, plazas): no power lines or verge planting there. */
  const urbanAt = (x: number, z: number): boolean => {
    const u = field.urban;
    if (!u) return false;
    const c = Math.floor((x - field.minX) / field.cell);
    const r = Math.floor((z - field.minZ) / field.cell);
    return c >= 0 && r >= 0 && c < field.cols && r < field.rows && u[r * field.cols + c] > 0;
  };
  const b = island.bounds;
  const lamps = buildLampField(island.lamps, b.minX, b.minZ, b.maxX, b.maxZ);

  const water = islandWater(island, field);
  // Power poles down the streets (before the street props are listed: they're among them).
  // None near a bridge or an overpass: the wires would run through its deck (a pole left out leaves a gap too wide to wire).
  const power = placePowerLines(
    island,
    (x, z) => !water.wet(x, z) && !urbanAt(x, z) && !island.obstacles.some((o) => inRect(o, x, z, 0.6)) && island.props.every((p) => Math.hypot(p.x - x, p.z - z) > 2.5) && !island.graph.underDeck(x, z, 18),
  );
  island.props.push(...power.poles);
  // The §16 models: pier lamps, buoys, the beach, flame trees, pennants, signal heads, boats, the lighthouse.
  const dressed = dressIsland(island, water);
  island.props.push(...dressed.props);
  // The map's own food carts (the City's), then a few behind the sidewalks, by the beach and on the boulevard (game/scenes/vendors.ts staffs them).
  const ownCarts = mapCarts(island);
  // Out from under the palms and trees (their crowns would swallow a cart), off the poles and lamps.
  const carts = islandCarts(
    island,
    (x, z) =>
      !water.wet(x, z) &&
      !island.obstacles.some((o) => inRect(o, x, z, 1.5)) &&
      !dressed.solids.some((o) => inRect(o, x, z, 1.5)) &&
      island.props.every((p) => Math.hypot(p.x - x, p.z - z) > CART_CLEAR),
  );
  island.props.push(...carts.props);
  // Road works on the streets wide enough for them (roadworks.ts): cones, barrels and kit at the kerb.
  const works = placeGraphRoadworks(island.graph, keyedStream(island.seed, 0x60ad, 0, 0), streetPlacer(island, (x, z) => water.wet(x, z) || urbanAt(x, z)));
  const knockables: KnockableItem[] = [];
  const solids: City['obstacles'] = [...power.solids, ...dressed.solids, ...ownCarts.solids, ...carts.solids, ...countrySolids(island)];
  island.props.forEach((p, i) => {
    const r = KNOCKABLE[p.kind];
    if (r !== undefined) knockables.push({ id: i, kind: p.kind, x: p.x, z: p.z, radius: r });
  });
  const street: StreetProps = { props: island.props, solids, knockables: knockables.map((k) => ({ prop: k.id, x: k.x, z: k.z, radius: k.radius })), poles: island.posts, roadworks: works, vendors: [...ownCarts.vendors, ...carts.vendors], busStops: [] };
  const extras = placeIslandExtras(island, (x, z) => water.wet(x, z));
  // Bus shelters along the boulevard and the streets (scenes/buses.ts runs the buses to them), the content's own first.
  const play = mapContent(map);
  const busStops = placeIslandBusStops(
    island,
    (x, z, r) => !water.wet(x, z) && !island.obstacles.some((o) => inRect(o, x, z, r)) && !solids.some((o) => inRect(o, x, z, r)) && extras.pickups.every((p) => Math.hypot(p.x - x, p.z - z) > r + 1.5),
    play.shelters,
    works.map((w) => w.area),
  );
  island.props.push(...busStops.props);
  solids.push(...busStops.solids);
  street.busStops = busStops.stops;
  // The lived-in touches last (world/islandClutter.ts): yards, shop backs, the marina, the beach, the verges.
  const taken: Taken[] = [
    ...island.props.map((p) => ({ x: p.x, z: p.z, r: TREES.has(p.kind) ? 1.2 : 0.8 })),
    ...extras.pickups.map((p) => ({ x: p.x, z: p.z, r: 1.5 })),
    ...extras.parked.map((p) => ({ x: p.x, z: p.z, r: 2.6 })),
    ...extras.props.map((p) => ({ x: p.x, z: p.z, r: 4 })),
    ...carts.vendors.map((v) => ({ x: v.x, z: v.z, r: 2 })),
  ];
  const clutter = clutterIsland(island, { wet: (x, z) => water.wet(x, z), shore: (x, z) => water.shore(x, z), urban: urbanAt }, taken, [...solids, ...extras.solids]);
  for (const p of clutter) {
    const id = island.props.push(p) - 1;
    const r = KNOCKABLE[p.kind];
    if (r !== undefined) street.knockables.push({ prop: id, x: p.x, z: p.z, radius: r });
    if (r !== undefined) knockables.push({ id, kind: p.kind, x: p.x, z: p.z, radius: r });
  }
  // The content's landmarks: the export bay, the safehouse door, the payphones, the race gantries.
  const marks = placeMapLandmarks({
    graph: island.graph,
    walls: island.obstacles,
    docks: play.docks,
    safehouse: play.safehouse,
    payphones: play.payphones,
    raceStarts: play.races.map((r) => ({ x: r.points[0][0], z: r.points[0][1], heading: r.start.heading })),
  });
  const landmarks = { props: [...extras.props, ...dressed.landmarks], solids: [...extras.solids, ...marks.solids], knockables: [] as Knockable[], avoid: marks.avoid };
  for (const k of marks.knockables) {
    const prop = landmarks.props.push(marks.props[k.prop]) - 1;
    landmarks.knockables.push({ ...k, prop });
    knockables.push({ id: LANDMARK_KNOCK_ID + prop, kind: marks.props[k.prop].kind, x: k.x, z: k.z, radius: k.radius });
  }
  marks.props.forEach((p, i) => marks.knockables.some((k) => k.prop === i) || landmarks.props.push(p));
  // The lamp posts knock down (their boxes are in island.obstacles); the power poles hold up wires, so they stay.
  const dressing: Dressing = { street, landmarks, solids: [...solids, ...landmarks.solids], knockables, poles: polesOf(street) };

  // The stations on the boulevard (world/lowKey.ts takeStations); the spawn stands in if a seed had no shop to spare.
  const station = island.police ?? { x: island.spawn.x, z: island.spawn.z, heading: 0 };
  const city: City = { seed, buildings, trees: [], obstacles: island.obstacles, station, fireStation: island.fire ?? undefined, hospital: island.hospital ?? undefined, sprayShops: extras.sprayShops, carParks: carParkRects(island.shapes) };

  // A share of the island's parking spots get a car; the rest stay empty for the ones people drive in.
  const parked: ParkingSpot[] = [];
  let k = seed;
  const next = () => ((k = (k * 1103515245 + 12345) >>> 0) / 4294967296);
  const pool = field.rural ? COUNTRY_PARKED : ARCHETYPES;
  for (const s of extras.parked) {
    const own = s.archetype && s.archetype in VEHICLE_SPECS ? (s.archetype as VehicleArchetype) : null;
    if (own) {
      parked.push({ archetype: own, paint: OWN_PAINT[own] ?? PAINTS[0], x: s.x, z: s.z, heading: s.heading });
      continue;
    }
    if (next() > 0.5) continue;
    const archetype = pool[Math.floor(next() * pool.length)];
    parked.push({ archetype, paint: PAINTS[Math.floor(next() * PAINTS.length)], x: s.x, z: s.z, heading: s.heading });
  }
  const areaOf = areaLookup(island.areas, island.bounds);
  useAreas(island.areas, areaOf);
  const parkWater = mapParkWater(map);
  const urban = field.urban || buildings.length ? { zones: urbanZones(island.shapes, seed, parkWater.fountains), cells: urbanCells(field, (x, z) => island.areas[areaOf(x, z)]?.style ?? 'downtown') } : null;
  // The mountains' and gorges' walls go in last, after everything placed above has checked the obstacles.
  const relief = bakeRelief(island.shapes, openDeckAt(island));
  // Cliffs, talus and crags along the mountains' foot (world/mountainFoot.ts), before the forest keeps clear of them.
  if (relief) {
    // Not over the tunnel's portal or the mine's mouth (set into the foot themselves).
    const cut = island.props.filter((p) => p.kind === 'tunnel_portal' || p.kind === 'mine_entrance');
    const foot = dressMountainFoot(relief, island.bounds, cut);
    landmarks.props.push(...foot.props);
    island.obstacles.push(...foot.solids);
  }
  raiseCountryProps(island, relief);
  // The forest last of all: everything it keeps clear of is placed (and none of the passes above walk its 30,000 trees).
  const forest = scatterForest(island, field, relief, seed);
  if (relief) island.obstacles.push(...relief.walls);
  return { island, field, lamps, city, dressing, parked, water, extras, power, gulls: dressed.gulls, seaside: planSeaside(island, water), urban, parkWater, relief, forest };
}

/** The solid parts of forest.glb's pieces the map places (world/countryProps.ts): car stacks, the barn, the mill's posts. */
function countrySolids(island: LowKeyIsland): City['obstacles'] {
  const out: City['obstacles'] = [];
  for (const p of island.props) {
    const boxes = COUNTRY_SOLIDS[p.kind as CountryPropKind];
    if (!boxes) continue;
    const c = Math.cos(p.heading), sn = Math.sin(p.heading), k = p.scale;
    for (const [x, z, hx, hz] of boxes) out.push(obbRect({ cx: p.x + (x * c + z * sn) * k, cz: p.z + (-x * sn + z * c) * k, hx: hx * k, hz: hz * k, rot: p.heading }));
  }
  return out;
}

/** The props that stand on the slope (countryProps.ts COUNTRY_RAISED): the lift's towers. */
function raiseCountryProps(island: LowKeyIsland, relief: Relief | null): void {
  if (!relief) return;
  for (const p of island.props) if (COUNTRY_RAISED.has(p.kind)) p.y = reliefHeight(relief, p.x, p.z);
}

/** Is (x, z) on an open bridge's deck (where a gorge's rim gets no wall)? */
function openDeckAt(island: LowKeyIsland): (x: number, z: number) => boolean {
  const g = island.graph;
  const decks = g.edges.filter((E) => E.deck && E.access === 'open');
  return (x, z) =>
    decks.some((E) => {
      const reach = E.width / 2 + 0.5;
      for (let i = 0; i < E.xs.length; i++) if (Math.hypot(E.xs[i] - x, E.zs[i] - z) < reach) return true;
      return false;
    });
}

/** Cell size of streetPlacer's lookup of what's already standing, m. */
const PLACER_CELL = 4;

/** A street-prop placer over the island (roadworks.ts): clear of its lots, its props and `blocked` ground (`clearRoad` takes the kerb strip, so not `blocked` there). */
function streetPlacer(island: LowKeyIsland, blocked: (x: number, z: number) => boolean): Placer {
  const cells = new Map<number, number[]>();
  const key = (cx: number, cz: number) => (cx + 4096) * 8192 + (cz + 4096);
  const add = (x: number, z: number) => {
    const k = key(Math.floor(x / PLACER_CELL), Math.floor(z / PLACER_CELL));
    const list = cells.get(k);
    if (list) list.push(x, z);
    else cells.set(k, [x, z]);
  };
  for (const p of island.props) add(p.x, p.z);
  const near = (x: number, z: number, r: number): boolean => {
    const c0 = Math.floor((x - r - 1) / PLACER_CELL), c1 = Math.floor((x + r + 1) / PLACER_CELL);
    const r0 = Math.floor((z - r - 1) / PLACER_CELL), r1 = Math.floor((z + r + 1) / PLACER_CELL);
    for (let cx = c0; cx <= c1; cx++) {
      for (let cz = r0; cz <= r1; cz++) {
        const list = cells.get(key(cx, cz));
        if (!list) continue;
        for (let i = 0; i < list.length; i += 2) if (Math.hypot(list[i] - x, list[i + 1] - z) < r + 0.5) return true;
      }
    }
    return false;
  };
  const clearRoad = (x: number, z: number, r: number) => !near(x, z, r) && !island.obstacles.some((o) => inRect(o, x, z, r)) && !island.graph.underDeck(x, z, 4);
  return {
    clear: (x, z, r) => clearRoad(x, z, r) && !blocked(x, z),
    clearRoad,
    put(kind, x, z, heading, scale = 1, phase = 0, tint) {
      add(x, z);
      return island.props.push({ kind, x, z, heading, scale, phase, eastWest: false, ...(tint ? { tint } : {}) }) - 1;
    },
    claim: (x, z) => add(x, z),
  };
}

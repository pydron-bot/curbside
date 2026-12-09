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
import { bakeIslandField, type IslandField } from './islandField';
import type { LowKeyIsland } from './lowKey';
import { areaLookup } from './areas';
import type { MapFile } from './mapFile';
import { islandFromMap } from './mapIsland';
import { LOW_KEY_MAP } from './shippedMaps';
import { useAreas } from './districts';
import { islandWater, type IslandWater } from './islandWater';
import { inRect, placeIslandExtras, type IslandExtras } from './islandExtras';
import { placePowerLines, type PowerLines } from './islandPower';
import { dressIsland } from './islandDressing';
import { planSeaside, type SeasidePlan } from './seaside';
import { islandCarts } from './islandSpots';
import { placeIslandBusStops } from './islandStops';
import { clutterIsland, type Taken } from './islandClutter';
import { polesOf, type StreetProps } from './streetProps';
import { cityBuildings, isCityLot, urbanCells, urbanZones, type UrbanZone } from './cityLots';
import type { KnockableItem } from '../systems/knockables';
import type { ParkingSpot } from '../game/population';
import type { VehicleArchetype } from '../entities/vehicle';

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
};
/** Trees take more room round their trunks. */
const TREES = new Set(['tree_round', 'tree_tall', 'palm', 'flame_tree']);
const PAINTS = ['#c8342b', '#2f6fc0', '#e8b923', '#f2f2f2', '#2fb5a8', '#7a3fb0', '#e86a2b', '#3d8f4a', '#d9d6cc', '#1d1f26', '#9ad0f5', '#f4a3c0'];
const ARCHETYPES: VehicleArchetype[] = ['sedan', 'sedan', 'compact', 'compact', 'van', 'sports', 'pickup', 'taxi', 'scooter'];

/** A food cart stands at least this far from any of the island's props (a palm's trunk, a lamp), m. */
const CART_CLEAR = 3.5;

/** The island world a map file describes (Low Key's, shipped, by default). */
export function buildIslandWorld(map: MapFile = LOW_KEY_MAP): IslandWorld {
  const island = islandFromMap(map);
  const seed = map.seed;
  // The city's buildings stand in the collision grid as themselves (the breaches find their faces there).
  const buildings = cityBuildings(island);
  let k0 = 0;
  island.lots.forEach((l, i) => {
    if (isCityLot(l)) island.obstacles[i] = buildings[k0++];
  });
  const field = bakeIslandField(island.shapes, island.bounds);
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
  // A few food carts behind the sidewalks, by the beach and on the boulevard (game/scenes/vendors.ts staffs them).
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
  const knockables: KnockableItem[] = [];
  const solids: City['obstacles'] = [...power.solids, ...dressed.solids, ...carts.solids];
  island.props.forEach((p, i) => {
    const r = KNOCKABLE[p.kind];
    if (r !== undefined) knockables.push({ id: i, kind: p.kind, x: p.x, z: p.z, radius: r });
  });
  const street: StreetProps = { props: island.props, solids, knockables: knockables.map((k) => ({ prop: k.id, x: k.x, z: k.z, radius: k.radius })), poles: island.posts, roadworks: [], vendors: carts.vendors, busStops: [], propEditProblems: [] };
  const extras = placeIslandExtras(island, (x, z) => water.wet(x, z));
  // Bus shelters along the boulevard and the streets (scenes/buses.ts runs the buses to them).
  const busStops = placeIslandBusStops(
    island,
    (x, z, r) => !water.wet(x, z) && !island.obstacles.some((o) => inRect(o, x, z, r)) && !solids.some((o) => inRect(o, x, z, r)) && extras.pickups.every((p) => Math.hypot(p.x - x, p.z - z) > r + 1.5),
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
  const landmarks = { props: [...extras.props, ...dressed.landmarks], solids: extras.solids, knockables: [], avoid: [] };
  // The lamp posts knock down (their boxes are in island.obstacles); the power poles hold up wires, so they stay.
  const dressing: Dressing = { street, landmarks, solids: [...solids, ...extras.solids], knockables, poles: polesOf(street) };

  // The stations on the boulevard (world/lowKey.ts takeStations); the spawn stands in if a seed had no shop to spare.
  const station = island.police ?? { x: island.spawn.x, z: island.spawn.z, heading: 0 };
  const city: City = { seed, graph: true, blocks: [], buildings, trees: [], obstacles: island.obstacles, station, fireStation: island.fire ?? undefined, hospital: island.hospital ?? undefined, sprayShops: extras.sprayShops };

  // A share of the island's parking spots get a car; the rest stay empty for the ones people drive in.
  const parked: ParkingSpot[] = [];
  let k = seed;
  const next = () => ((k = (k * 1103515245 + 12345) >>> 0) / 4294967296);
  for (const s of extras.parked) {
    if (next() > 0.5) continue;
    const archetype = ARCHETYPES[Math.floor(next() * ARCHETYPES.length)];
    parked.push({ archetype, paint: PAINTS[Math.floor(next() * PAINTS.length)], x: s.x, z: s.z, heading: s.heading });
  }
  const areaOf = areaLookup(island.areas, island.bounds);
  useAreas(island.areas, areaOf);
  const urban = field.urban || buildings.length ? { zones: urbanZones(island.shapes, seed), cells: urbanCells(field, (x, z) => island.areas[areaOf(x, z)]?.style ?? 'downtown') } : null;
  return { island, field, lamps, city, dressing, parked, water, extras, power, gulls: dressed.gulls, seaside: planSeaside(island, water), urban };
}

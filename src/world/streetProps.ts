/**
 * Street furniture: the kinds a map's props can be (render/worldProps.ts
 * draws them) and what a map's dressing holds: the props, their solid
 * parts for the collision grid, what a car knocks flying
 * (systems/knockables.ts) and the poles that snap (systems/poles.ts), with
 * the road works, food carts and bus stops (world/islandDressing.ts and
 * world/islandStops.ts place them). Pure data, no three.js.
 */
import type { Rect } from './city';
import type { Roadworks } from './roadworks';
import type { BusStop, VendorSpot } from './streetStops';
import type { PoleItem } from '../systems/poles';
import { COUNTRY_PROP_KINDS } from './countryProps';

export const STREET_PROP_KINDS = [
  'streetlamp',
  'traffic_light',
  'hydrant',
  'bench',
  'trash_bin',
  'bollard',
  'newspaper_box',
  'mailbox',
  'dumpster',
  'tree_round',
  'tree_tall',
  'palm',
  // Low Key's power lines (world/islandPower.ts).
  'power_pole',
  'power_pole_transformer',
  // Low Key's kerbside, shore and beach (world/islandDressing.ts).
  'flame_tree',
  'pier_lamp',
  'buoy',
  'beach_umbrella',
  'beach_lounger',
  'traffic_signal_island',
  'flag_string',
  'parking_meter',
  'planter',
  'bike_rack',
  'recycling_bin',
  'shopping_cart',
  'cafe_table',
  'vending_machine',
  'atm',
  'bus_shelter',
  'food_cart_hotdog',
  'food_cart_coffee',
  'fruit_stand',
  'traffic_cone',
  'traffic_barrel',
  'work_barrier',
  'roadwork_sign',
  'steel_plate',
  'work_trench',
  'skip',
  'mini_digger',
  'portable_toilet',
  // Lived-in (world/clutter.ts, world/islandClutter.ts): foliage and clutter on both maps.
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
  // Signs and lawn ornaments (world/islandClutter.ts).
  'stop_sign',
  'street_sign',
  'mailbox_post',
  'yard_sign',
  'garden_gnome',
  'bird_bath',
  'wishing_well',
  // Litter and dumped junk (world/clutter.ts, world/islandClutter.ts).
  'tyres',
  'mattress',
  'milk_crates',
  'old_sofa',
  'loose_litter',
  'old_fridge',
  // Northridge's, from forest.glb (world/countryProps.ts): the junkyard, the kerbside, the town, mill and farm, big rocks.
  ...COUNTRY_PROP_KINDS,
  // Stunt ramps a map sets down itself (Northridge's quarry): world/islandExtras.ts makes them ramps, drawn with the landmarks.
  'ramp',
  'kicker',
] as const;
export type StreetPropKind = (typeof STREET_PROP_KINDS)[number];

export interface StreetProp {
  kind: StreetPropKind;
  x: number;
  z: number;
  /** Facing (vehicle convention: the model's +Z toward (sin, cos)). */
  heading: number;
  scale: number;
  /** Traffic lights: the junction's cycle offset (s) and whether these lenses face east-west traffic. Others: a blink phase. */
  phase: number;
  eastWest: boolean;
  /** Colour (sRGB hex) for the model's `paint` surfaces (a vending machine's body). */
  tint?: string;
  /** Stood this high off the ground (a lift tower up the slope: world/countryProps.ts COUNTRY_RAISED), m. */
  y?: number;
}

/** Something a car knocks flying instead of stopping dead at: where, how far it reaches, which prop. */
export interface Knockable {
  /** Index into StreetProps.props. */
  prop: number;
  x: number;
  z: number;
  radius: number;
  /** Half-sizes of its box (benches), which people collide with instead of the radius, m. */
  hx?: number;
  hz?: number;
}

/** A pole that's solid but snaps under a fast car (systems/poles.ts): which prop, and its box in the collision grid. */
export interface Pole {
  /** Index into StreetProps.props. */
  prop: number;
  rect: Rect;
}

export interface StreetProps {
  props: StreetProp[];
  /** Solid footprints for the collision grid (lamp posts, signal poles, bollards, dumpsters...). */
  solids: Rect[];
  knockables: Knockable[];
  /** Poles a car at speed knocks down (systems/poles.ts): which prop, and its box among `solids`. */
  poles: Pole[];
  /** Road-works sites at the kerb (roadworks.ts): traffic keeps to its lane past them. */
  roadworks: Roadworks[];
  /** Food carts and fruit stands, with where their customers stand (streetStops.ts). */
  vendors: VendorSpot[];
  /** Bus shelters, with where people wait and where a bus pulls in (streetStops.ts). */
  busStops: BusStop[];
}

/** The street's poles as systems/poles.ts takes them (ids: the props' indices, as the knockables'). */
export function polesOf(street: StreetProps): PoleItem[] {
  return street.poles.map(({ prop, rect }) => {
    const p = street.props[prop];
    return { id: prop, kind: p.kind, x: p.x, z: p.z, heading: p.heading, rect };
  });
}

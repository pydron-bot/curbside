/**
 * The map's fixed points for the emergency services and the police: the
 * station the player is released at after an arrest, the fire station,
 * and the Pay 'n' Spray bays that lose the police (the map places them:
 * world/islandWorld.ts, islandExtras.ts), so the radar, the markers and
 * the rules all agree. Their shapes and the bays the services park in.
 */
import { type City, type Rect } from './city';

export interface SprayShop {
  id: string;
  /** Centre of the bay, m. */
  x: number;
  z: number;
  /** Direction you drive in (vehicle convention: (sin h, cos h)). */
  heading: number;
  /** Half the bay's width (across the way in) and length (along it), m. */
  halfWidth: number;
  halfLength: number;
}

export interface Station {
  /** The front door, on the pavement. */
  x: number;
  z: number;
  /** Facing out to the road. */
  heading: number;
  /** Where its vehicles stand parked out front (cruisers at the kerb, engines on the apron). */
  bays?: ParkBay[];
}

export interface ParkBay {
  x: number;
  z: number;
  heading: number;
}

/** A station bay with the car it keeps: a cruiser at the police station, an engine at the firehouse, an ambulance at Low Key's hospital. */
export interface StationBay extends ParkBay {
  archetype: 'police' | 'firetruck' | 'ambulance';
  paint: string;
}

/** Cruisers' and engines' paint (the units' own, systems/police.ts and scenes/fireCrews.ts). */
export const CRUISER_PAINT = '#f2f2f2';
export const ENGINE_PAINT = '#c3191c';
/** scenes/medics.ts AMBULANCE's. */
export const AMBULANCE_PAINT = '#f4f4f0';

/** Every bay the stations keep filled (game/cityLife.ts maintainBays). */
export function stationBays(police: Station | null, fire: FireStation | null, hospital: Station | null = null): StationBay[] {
  const out: StationBay[] = [];
  for (const b of hospital?.bays ?? []) out.push({ ...b, archetype: 'ambulance', paint: AMBULANCE_PAINT });
  for (const b of police?.bays ?? []) out.push({ ...b, archetype: 'police', paint: CRUISER_PAINT });
  for (const b of fire?.bays ?? []) out.push({ ...b, archetype: 'firetruck', paint: ENGINE_PAINT });
  return out;
}

/** The fire station: its door (Station) and the `fire_station` model's front face, middle, on the ground. */
export interface FireStation extends Station {
  frontX: number;
  frontZ: number;
}

/** The firehouse (the `fire_station` model): across its front and front to back, m... */
export const FIREHOUSE_W = 13;
export const FIREHOUSE_D = 11;
/** ...and the apron before its doors, where the engines stand, m. */
export const FIREHOUSE_APRON = 9;
/** Its two bay doors' middles, m either side of the front's middle. */
export const FIREHOUSE_DOOR_X = 3.2;
/** The map's Pay 'n' Spray bays (world/islandExtras.ts). */
export function placeSprayShops(city: City): SprayShop[] {
  return city.sprayShops ?? [];
}

/** Is (x, z) inside the bay (grown by `margin`)? */
export function inShop(shop: SprayShop, x: number, z: number, margin = 0): boolean {
  const fx = Math.sin(shop.heading);
  const fz = Math.cos(shop.heading);
  const rx = x - shop.x;
  const rz = z - shop.z;
  const along = rx * fx + rz * fz;
  const across = rx * fz - rz * fx;
  return Math.abs(along) < shop.halfLength + margin && Math.abs(across) < shop.halfWidth + margin;
}

/** The bay's axis-aligned footprint (bays face along an axis), grown by `margin`. */
export function shopRect(shop: SprayShop, margin = 0): Rect {
  const alongX = Math.abs(Math.sin(shop.heading)) > 0.5;
  const hx = (alongX ? shop.halfLength : shop.halfWidth) + margin;
  const hz = (alongX ? shop.halfWidth : shop.halfLength) + margin;
  return { minX: shop.x - hx, minZ: shop.z - hz, maxX: shop.x + hx, maxZ: shop.z + hz };
}

/** The map's police station (world/islandWorld.ts), or a stand-in at the origin on a map without one. */
export function placeStation(city: City): Station {
  return city.station ?? { x: 0, z: 0, heading: 0 };
}

/** The map's fire station, or null. */
export function placeFireStation(city: City): FireStation | null {
  return city.fireStation ?? null;
}

/** The firehouse's walls as a solid, from its station (the apron stays open). */
export function firehouseRect(fs: FireStation): Rect {
  const fx = Math.sin(fs.heading);
  const fz = Math.cos(fs.heading);
  const cx = fs.frontX - fx * (FIREHOUSE_D / 2);
  const cz = fs.frontZ - fz * (FIREHOUSE_D / 2);
  const alongX = Math.abs(fx) > 0.5;
  const hx = (alongX ? FIREHOUSE_D : FIREHOUSE_W) / 2;
  const hz = (alongX ? FIREHOUSE_W : FIREHOUSE_D) / 2;
  return { minX: cx - hx, minZ: cz - hz, maxX: cx + hx, maxZ: cz + hz };
}

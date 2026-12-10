/**
 * Places people stop at: bus shelters and food carts (world/islandStops.ts
 * places them on a map), and what whoever brings them to life reads
 * (people queueing at a cart, waiting at a stop, a bus pulling in):
 * `dressing.street.vendors` and `dressing.street.busStops`, the same every
 * game. Pure data.
 */

export type VendorKind = 'food_cart_hotdog' | 'food_cart_coffee' | 'fruit_stand';

/**
 * A food cart or stand. Customers stand at (serveX, serveZ) facing it; a
 * queue grows from there in steps of (queueX, queueZ) (a unit vector, along
 * the pavement, away from the vendor); the vendor stands at (vendorX,
 * vendorZ), at the cart's end. All in world metres, on open pavement or lot.
 */
export interface VendorSpot {
  kind: VendorKind;
  /** The cart's middle. */
  x: number;
  z: number;
  /** The way its serving side faces (vehicle convention: toward (sin, cos)). */
  heading: number;
  serveX: number;
  serveZ: number;
  queueX: number;
  queueZ: number;
  vendorX: number;
  vendorZ: number;
  /** Where it stands: on a downtown kerb, in a park, or on a plaza. */
  setting: 'kerb' | 'park' | 'plaza';
}

/**
 * A bus stop: the shelter (facing the road), where people wait (in front
 * of it, under the roof's edge, clear of the walking line), and where a bus
 * pulls in (beside it, near the kerb, on `lane`).
 */
export interface BusStop {
  x: number;
  z: number;
  heading: number;
  waitX: number;
  waitZ: number;
  stopX: number;
  stopZ: number;
  /** The bus's heading at the stop. */
  stopHeading: number;
  /** The lane the bus pulls in on (roadGraph.ts) and the stop's distance along it, m. */
  lane: number;
  laneS: number;
}

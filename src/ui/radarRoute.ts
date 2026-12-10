/**
 * The radar's waypoint line from the player to a target, along the map's
 * roads (ui/graphRoute.ts, installed at boot by game/graphWorldHooks.ts);
 * until a map's installed, a straight line. Pure.
 */

/**
 * Write the route from (px, pz) to (tx, tz) into `out` as x0, z0, x1, z1, …
 * (reused, no allocation once it has grown) and return the number of points.
 */
export function roadRoute(px: number, pz: number, tx: number, tz: number, out: number[]): number {
  return router(px, pz, tx, tz, out);
}

export type Router = (px: number, pz: number, tx: number, tz: number, out: number[]) => number;
let router: Router = straight;
/** The map's roads' router (null: a straight line). */
export function useRouter(r: Router | null): void {
  router = r ?? straight;
}

function straight(px: number, pz: number, tx: number, tz: number, out: number[]): number {
  out[0] = px;
  out[1] = pz;
  out[2] = tx;
  out[3] = tz;
  return 2;
}

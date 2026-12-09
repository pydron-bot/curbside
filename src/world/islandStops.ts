/**
 * Low Key's bus stops: a shelter on the pavement half way along the long
 * stretches of the boulevard and the streets, a stop's worth apart, each
 * with its bay in the kerb lane (scenes/buses.ts pulls in there; the
 * stop's `lane` and `laneS` tell it which lane it's on). Where a shelter
 * would stand on a lamp, a pole, a crate, a building or the sea, it tries
 * a little along, then gives up on that side. The same numbers as the
 * grid's shelters (world/streetStops.ts), measured from the kerb. Pure.
 */
import type { Rect } from './city';
import { obbRect, type LowKeyIsland } from './lowKey';
import { kerbPose, newKerb } from './kerbside';
import { laneOf } from './roadGraph';
import type { BusStop } from './streetStops';
import type { StreetProp } from './streetProps';
import { len2 } from '../core/len';

/** The shelter's middle, where people wait (under its front) and where the bus stops, from the kerb, m (+ onto the pavement). */
const SHELTER_OUT = 2.5;
const WAIT_OUT = 2.0;
const BUS_OUT = -1.7;
/** Stops at least this far apart, m, and this far from a junction; this many at most. */
const APART = 140;
const CLEAR = 28;
const MAX_STOPS = 10;
/** Tried this far either way along from the stretch's middle, m. */
const NUDGE = [0, -12, 12, -24, 24] as const;
/** Clear of the stations' doors (their bays), m. */
const STATION_CLEAR = 30;
/** The shelter's walls in its own frame (+z to the road): the back and the two ends (streetProps.ts's bus_shelter solids). */
const WALLS: ReadonlyArray<readonly [cx: number, cz: number, hx: number, hz: number]> = [
  [0, -0.39, 1.72, 0.06],
  [-1.66, -0.06, 0.06, 0.39],
  [1.66, -0.06, 0.06, 0.39],
];

export interface IslandStops {
  stops: BusStop[];
  /** The shelters (street props). */
  props: StreetProp[];
  /** Their walls (rotated boxes). */
  solids: Rect[];
}

/**
 * The island's stops. `free(x, z, r)`: nothing in the way within `r` m of
 * a point (no sea, building, crate); the island's own street props are
 * checked here.
 */
export function placeIslandBusStops(island: LowKeyIsland, free: (x: number, z: number, r: number) => boolean): IslandStops {
  const g = island.graph;
  const out: IslandStops = { stops: [], props: [], solids: [] };
  // Longest stretches first: the boulevard's and the streets' (not the causeways', nor the lanes').
  const lanes: number[] = [];
  for (let e = 0; e < g.edges.length; e++) {
    const k = g.edges[e].kind;
    // Not up on a deck either (no sidewalk there).
    if ((k !== 'boulevard' && k !== 'street') || g.edges[e].deck) continue;
    // Only by lanes the buses drive (one way up a one-way street; none on a closed or pedestrian one).
    for (const lane of [laneOf(e, 0), laneOf(e, 1)]) if (g.drivable(lane)) lanes.push(lane);
  }
  const room = (lane: number) => g.laneEnd(lane) - g.laneStart(lane);
  lanes.sort((a, b) => room(b) - room(a) || a - b);
  const stations = [island.police, island.fire].filter((s) => s !== null);
  const K = newKerb();
  const at = (lane: number, s: number, out1: number, along = 0) => kerbPose(g, lane, s + along, out1, K);
  for (const lane of lanes) {
    if (out.stops.length >= MAX_STOPS) break;
    if (room(lane) < 2 * CLEAR) continue;
    const mid = (g.laneStart(lane) + g.laneEnd(lane)) / 2;
    for (const d of NUDGE) {
      const s = mid + d;
      const p = at(lane, s, SHELTER_OUT);
      const x = p.x;
      const z = p.z;
      if (out.stops.some((o) => len2(o.x - x, o.z - z) < APART)) break;
      if (stations.some((o) => len2(o.x - x, o.z - z) < STATION_CLEAR)) break;
      // The shelter's ends and middle clear of the street furniture and whatever else.
      let ok = true;
      for (const a of [-1.3, 0, 1.3]) {
        const q = at(lane, s, SHELTER_OUT, a);
        if (!free(q.x, q.z, 0.7) || island.props.some((o) => len2(o.x - q.x, o.z - q.z) < 1.4)) ok = false;
      }
      const w = at(lane, s, WAIT_OUT);
      if (!ok || !free(w.x, w.z, 0.4)) continue;
      const wx = w.x;
      const wz = w.z;
      const bus = at(lane, s, BUS_OUT);
      const toRoad = bus.heading + Math.PI / 2;
      const facing = Math.atan2(Math.sin(toRoad), Math.cos(toRoad));
      out.stops.push({ x, z, heading: facing, waitX: wx, waitZ: wz, stopX: bus.x, stopZ: bus.z, stopHeading: bus.heading, dir: 0, ix: 0, iz: 0, lane, laneS: s });
      out.props.push({ kind: 'bus_shelter', x, z, heading: facing, scale: 1, phase: 0, eastWest: false });
      const sn = Math.sin(facing);
      const cs = Math.cos(facing);
      for (const [lx, lz, hx, hz] of WALLS) out.solids.push(obbRect({ cx: x + cs * lx + sn * lz, cz: z - sn * lx + cs * lz, hx, hz, rot: facing }));
      break;
    }
  }
  return out;
}

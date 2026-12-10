import { cityWorld, citySignals, theCity } from './cityWorld';
import { describe, expect, it } from 'vitest';
import { VEHICLE_BODIES, VEHICLE_SPECS, createVehicleState, stepVehicle, type VehicleArchetype, type VehicleState } from '../src/entities/vehicle';
import { buildMissions } from '../src/systems/missionsData';
import { Knockables } from '../src/systems/knockables';
import { collideVehicleStatic } from '../src/systems/physics';
import { driveAi, spawnAiAt } from '../src/systems/traffic';
import { SAFEHOUSE, placeDocks } from '../src/game/modes/places';
import { ROAD_WIDTH } from '../src/world/city';
import { StaticGrid, circleVsRect } from '../src/world/collision';
import { laneBack, laneEdge, type Pose, type RoadHit } from '../src/world/roadGraph';
import { WORKS_EDGE } from '../src/world/roadworks';
import { random } from './helpers';

const city = theCity();
const world = cityWorld();
const g = world.island.graph;
const dressing = world.dressing;
const { street } = dressing;
const WORKS = new Set(['traffic_cone', 'traffic_barrel', 'work_barrier', 'roadwork_sign', 'steel_plate', 'work_trench', 'skip', 'mini_digger', 'portable_toilet']);
const DT = 1 / 60;
/** The City's streets are 16 m wide, one lane each way, its lanes 4 m off the middle. */
const LANE_OFFSET = ROAD_WIDTH / 4;

/** Distance from the nearest road centreline. */
function fromCentreline(x: number, z: number): number {
  const dx = Math.abs(x - Math.round(x / 64) * 64);
  const dz = Math.abs(z - Math.round(z / 64) * 64);
  return Math.min(dx, dz);
}

const inArea = (x: number, z: number, m = 0.5) => street.roadworks.some((w) => x > w.area.minX - m && x < w.area.maxX + m && z > w.area.minZ - m && z < w.area.maxZ + m);
const HIT: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
/** The heading of `lane`'s traffic nearest (x, z). */
function laneHeading(lane: number, x: number, z: number): number {
  const h = g.nearest(x, z, 20, HIT)!;
  const E = g.edges[laneEdge(lane)];
  g.lanePose(lane, laneBack(lane) ? E.length - h.s : h.s, 0, P);
  return Math.atan2(P.tx, P.tz);
}

describe('road works', () => {
  it('puts a dozen or more sites round the city, each with its sign, cones, barrels and kit', () => {
    expect(street.roadworks.length).toBeGreaterThanOrEqual(12);
    for (const w of street.roadworks) {
      const inside = street.props.filter((p) => WORKS.has(p.kind) && p.x >= w.area.minX - 0.5 && p.x <= w.area.maxX + 0.5 && p.z >= w.area.minZ - 0.5 && p.z <= w.area.maxZ + 0.5);
      const count = (k: string) => inside.filter((p) => p.kind === k).length;
      expect(count('roadwork_sign')).toBe(1);
      expect(count('traffic_cone')).toBe(6);
      expect(count('traffic_barrel')).toBeGreaterThanOrEqual(4);
      expect(count('work_barrier')).toBe(count('traffic_barrel') - 1);
      expect(inside.length).toBeGreaterThan(count('traffic_cone') + 2 * count('traffic_barrel'));
      // The sign faces the traffic coming up to it.
      const sign = inside.find((p) => p.kind === 'roadwork_sign')!;
      expect(Math.cos(sign.heading - laneHeading(w.lane!, sign.x, sign.z))).toBeCloseTo(-1);
    }
    // Every piece of kit is in a site.
    for (const p of street.props) if (WORKS.has(p.kind) && p.kind !== 'traffic_cone' && p.kind !== 'traffic_barrel') expect(inArea(p.x, p.z), p.kind).toBe(true);
  });

  it('closes only the strip between the kerb and the lane: nothing reaches into the traffic', () => {
    // A bus keeps to LANE_OFFSET ± 1.33 m: the closest anything comes is the barrel line.
    const busEdge = LANE_OFFSET + VEHICLE_BODIES.bus.halfWidth;
    for (const k of street.knockables) {
      const p = street.props[k.prop];
      if (!WORKS.has(p.kind) || !inArea(p.x, p.z)) continue; // barrels stand on industrial kerbs too
      const reach = k.hx !== undefined ? Math.min(k.hx, k.hz!) : k.radius;
      expect(fromCentreline(k.x, k.z) - reach, p.kind).toBeGreaterThan(busEdge + 0.2);
      expect(fromCentreline(k.x, k.z), p.kind).toBeLessThan(ROAD_WIDTH / 2);
    }
    for (const r of dressing.solids) {
      const x = (r.minX + r.maxX) / 2;
      const z = (r.minZ + r.maxZ) / 2;
      if (!inArea(x, z)) continue;
      const half = Math.min(r.maxX - r.minX, r.maxZ - r.minZ) / 2;
      expect(fromCentreline(x, z) - half).toBeGreaterThan(WORKS_EDGE);
    }
    for (const w of street.roadworks) {
      expect(fromCentreline((w.area.minX + w.area.maxX) / 2, (w.area.minZ + w.area.maxZ) / 2)).toBeCloseTo((5.7 + ROAD_WIDTH / 2) / 2);
    }
  });

  it("keeps off the ring road and every mission's parked cars", () => {
    const cars: Array<{ x: number; z: number }> = [];
    for (const m of buildMissions(placeDocks(city), SAFEHOUSE)) {
      for (const s of m.steps) for (const a of [...(s.start ?? []), ...(s.done ?? [])]) if (a.do === 'spawnCar') cars.push(a);
    }
    for (const w of street.roadworks) {
      expect(g.edges[laneEdge(w.lane!)].major).toBeFalsy();
      for (const c of cars) expect(inArea(c.x, c.z, 3)).toBe(false);
    }
  });

  it('tells drivers which lanes have works at the kerb', () => {
    const signals = citySignals();
    for (const w of street.roadworks) expect(signals.kerbWorks(w.lane!)).toBe(true);
    const w = street.roadworks[0];
    expect(signals.kerbWorks(w.lane! ^ 1)).toBe(false);
  });

  /** Drive `archetype` up every site's lane from 40 m before it; count what it knocks and hits. */
  function drivePast(archetype: VehicleArchetype, yielding: boolean): { knocks: number; hits: number; through: number } {
    const knockables = new Knockables(dressing.knockables);
    const grid = new StaticGrid(dressing.solids);
    const lights = citySignals();
    const rand = random(11);
    let knocks = 0;
    let hits = 0;
    let through = 0;
    for (const w of street.roadworks) {
      const start = g.laneStart(w.lane!);
      const p = g.lanePose(w.lane!, start + 2, g.laneOffset(laneEdge(w.lane!)), P);
      const s = spawnAiAt(p.x, p.z, Math.atan2(P.tx, P.tz), rand)!;
      const car: VehicleState = { ...createVehicleState(s.x, s.z, s.heading), body: VEHICLE_BODIES[archetype] };
      const cars = [car];
      const end = g.lanePose(w.lane!, Math.min(g.laneEnd(w.lane!), start + w.to + 14), 0, { x: 0, z: 0, tx: 0, tz: 1 });
      for (let i = 0; i < 60 * 60; i++, lights.step(DT)) {
        if (yielding) s.driver.yielding = 1;
        stepVehicle(car, driveAi(s.driver, car, [], rand, DT), VEHICLE_SPECS[archetype], DT);
        knockables.step(cars, DT, () => knocks++);
        if (collideVehicleStatic(car, grid) > 0.5) hits++;
        // Past the site's far end.
        if ((car.x - end.x) * end.tx + (car.z - end.z) * end.tz > 0) {
          through++;
          break;
        }
      }
    }
    return { knocks, hits, through };
  }

  it('lets traffic past in its lane, a bus too, and a driver pulling over for a siren stays in the lane', () => {
    const n = street.roadworks.length;
    for (const archetype of ['sedan', 'bus'] as const) {
      for (const yielding of [false, true]) {
        const r = drivePast(archetype, yielding);
        expect(r, `${archetype} ${yielding ? 'yielding' : 'cruising'}`).toEqual({ knocks: 0, hits: 0, through: n });
      }
    }
  });
});

describe('vendors and bus stops', () => {
  const solids = new StaticGrid([...city.obstacles, ...dressing.solids]);
  const blocked = (x: number, z: number, r: number) => solids.near(x, z, r).some((b) => circleVsRect(x, z, r, b) !== null);

  it('gives each cart a model, a free spot to be served at facing it, a queue along the pavement and a vendor', () => {
    expect(street.vendors.length).toBeGreaterThan(20);
    for (const v of street.vendors) {
      const prop = street.props.find((p) => p.x === v.x && p.z === v.z)!;
      expect(prop.kind).toBe(v.kind);
      expect(prop.heading).toBe(v.heading);
      // The serving side faces the customer.
      const dx = v.serveX - v.x;
      const dz = v.serveZ - v.z;
      expect((dx * Math.sin(v.heading) + dz * Math.cos(v.heading)) / Math.hypot(dx, dz)).toBeCloseTo(1);
      expect(Math.hypot(v.queueX, v.queueZ)).toBeCloseTo(1);
      // The queue runs along the kerb, square to the serving direction.
      expect(Math.abs(v.queueX * Math.sin(v.heading) + v.queueZ * Math.cos(v.heading))).toBeLessThan(1e-9);
      for (let k = 0; k < 3; k++) expect(blocked(v.serveX + v.queueX * k, v.serveZ + v.queueZ * k, 0.3), `queue ${k} at ${v.kind}`).toBe(false);
      expect(blocked(v.vendorX, v.vendorZ, 0.3)).toBe(false);
    }
    for (const k of ['food_cart_hotdog', 'food_cart_coffee', 'fruit_stand']) expect(street.vendors.some((v) => v.kind === k), k).toBe(true);
  });

  it('puts bus shelters by lanes with no works, open to the road, with a bus stop', () => {
    expect(street.busStops.length).toBeGreaterThan(30);
    // Deacon Pike's stop in Maple Flats (the content's shelter).
    expect(street.busStops.some((s) => Math.hypot(s.x + 266.5, s.z - 224) < 1.5)).toBe(true);
    const signals = citySignals();
    for (const s of street.busStops) {
      expect(street.props.some((p) => p.kind === 'bus_shelter' && p.x === s.x && p.z === s.z && p.heading === s.heading)).toBe(true);
      expect(signals.kerbWorks(s.lane!)).toBe(false);
      expect(blocked(s.waitX, s.waitZ, 0.3)).toBe(false);
      // The bus by the kerb on the lane's side.
      expect(fromCentreline(s.stopX, s.stopZ)).toBeGreaterThan(LANE_OFFSET);
      expect(fromCentreline(s.stopX, s.stopZ)).toBeLessThan(ROAD_WIDTH / 2 - 1.3);
    }
  });
});

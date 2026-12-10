import { theCity } from './cityWorld';
import { describe, expect, it, vi } from 'vitest';
import type { ColorRepresentation } from 'three';
import { COUNTRY_ARCHETYPES, VEHICLE_HEALTH, createVehicleState, type VehicleArchetype } from '../src/entities/vehicle';
import {
  COUNTRY_TRAFFIC_MIX,
  CROWD_COUNT,
  CROWD_DESPAWN,
  MAX_IDLE_VEHICLES,
  PARKED_COUNT,
  Population,
  TRAFFIC_COUNT,
  TRAFFIC_DESPAWN,
  TRAFFIC_MIX,
  VIEW_MARGIN,
  inRect,
  type MaintainContext,
  type ParkingSpot,
  type Vehicle,
} from '../src/game/population';
import type { CarMesh } from '../src/render/carMesh';
import type { CharacterModel, Outfit } from '../src/render/characterModel';
import { CROWD_BODIES } from '../src/game/bodies';
import { spawnAiAt } from '../src/systems/traffic';
import { createDamage } from '../src/systems/damage';
import { WORLD_LIMIT, type Rect } from '../src/world/city';
import { random, pedOnBlock } from './helpers';

/** Population with fake meshes/models, counting what it builds. */
function setup(seed = 1) {
  const vehicles: Vehicle[] = [];
  const created = { vehicles: 0, models: 0, resets: 0, outfits: [] as Outfit[] };
  const makeVehicle = (archetype: VehicleArchetype, paint: ColorRepresentation, x = 0, z = 0): Vehicle => {
    created.vehicles++;
    const sim = createVehicleState(x, z);
    return {
      archetype,
      paint,
      sim,
      prev: { ...sim },
      mesh: { root: { visible: true }, frontWheels: [] } as unknown as CarMesh,
      ai: null,
      damage: createDamage(VEHICLE_HEALTH[archetype]),
      wreckAge: 0,
      charred: false,
    };
  };
  const pop = new Population(
    vehicles,
    {
      createVehicle: (a, p) => makeVehicle(a, p),
      resetVehicle: (v) => {
        created.resets++;
        v.damage = createDamage(VEHICLE_HEALTH[v.archetype]);
        v.charred = false;
      },
      createPedModel: (outfit, body) => {
        created.models++;
        created.outfits.push(outfit);
        return { root: { visible: true }, dispose: vi.fn(), reset: vi.fn(), setOutfit: vi.fn(), bodyKind: body } as unknown as CharacterModel;
      },
    },
    random(seed),
  );
  return { pop, vehicles, created, makeVehicle };
}

/** A view rectangle like the on-foot camera's (±18 × ±8 m on an iPhone in landscape). */
function viewAround(x: number, z: number, hw = 18, hh = 8): Rect {
  return { minX: x - hw, maxX: x + hw, minZ: z - hh, maxZ: z + hh };
}

function ctx(x: number, z: number, extra: Partial<MaintainContext> = {}): MaintainContext {
  return { x, z, vx: 0, vz: 0, view: viewAround(x, z), keep: [], ...extra };
}

theCity();

describe('population: recycling', () => {
  it('keeps the vehicle list bounded through endless carjacks and ejections', () => {
    const { pop, vehicles, created } = setup(7);
    const rand = random(99);
    pop.maintain(ctx(0, 0, { seed: true }));
    let px = 0;
    let pz = 0;
    for (let i = 0; i < 400; i++) {
      // Wander round the city, pulling drivers out of nearby cars as we go.
      px = Math.max(-480, Math.min(480, px + (rand() - 0.5) * 60));
      pz = Math.max(-480, Math.min(480, pz + (rand() - 0.5) * 60));
      const victim = vehicles.find((v) => v.ai);
      if (victim) {
        victim.ai = null;
        victim.sim.x = px + 5;
        victim.sim.z = pz;
      }
      pop.maintain(ctx(px, pz));
      expect(vehicles.length).toBeLessThanOrEqual(Population.maxVehicles());
    }
    expect(created.vehicles).toBeLessThanOrEqual(Population.maxVehicles());
    // Abandoned cars near the player are capped too.
    const idle = vehicles.filter((v) => !v.ai);
    expect(idle.length).toBeLessThanOrEqual(MAX_IDLE_VEHICLES + 1);
  });

  it('never strands cars off the map when placement fails near a corner', () => {
    const { pop, vehicles } = setup(9);
    for (let i = 0; i < 200; i++) {
      for (const v of vehicles) v.ai = null; // force fresh spawns every call
      pop.maintain(ctx(515, 515));
    }
    for (const v of vehicles) {
      expect(Math.abs(v.sim.x)).toBeLessThan(WORLD_LIMIT);
      expect(Math.abs(v.sim.z)).toBeLessThan(WORLD_LIMIT);
    }
    expect(vehicles.length).toBeLessThanOrEqual(Population.maxVehicles());
  });

  it('recycles far-away driverless and wrecked cars, but never the kept ones', () => {
    const { pop, vehicles, makeVehicle } = setup(3);
    const mine = makeVehicle('sports', '#fff', 0, 0);
    const parked = makeVehicle('police', '#fff', 10, 0);
    const wreck = makeVehicle('sedan', '#333', 20, 0);
    wreck.damage.wrecked = true;
    wreck.charred = true;
    vehicles.push(mine, parked, wreck);
    pop.maintain(ctx(0, 0, { keep: [mine] }));
    expect(vehicles).toContain(parked);
    // Player drives 600 m away (in another car).
    for (let i = 0; i < 20; i++) pop.maintain(ctx(600, 0, { keep: [mine] }));
    expect(vehicles).toContain(mine);
    // The parked police car was recycled: gone, or back as ordinary traffic out here.
    if (vehicles.includes(parked)) {
      expect(parked.ai).not.toBeNull();
      expect(parked.archetype).not.toBe('police');
      expect(Math.hypot(parked.sim.x - 600, parked.sim.z)).toBeLessThan(TRAFFIC_DESPAWN);
    }
    // The wreck may come back as traffic, but only restyled and repaired.
    if (vehicles.includes(wreck)) {
      expect(wreck.charred).toBe(false);
      expect(wreck.damage.wrecked).toBe(false);
      expect(wreck.ai).not.toBeNull();
    }
  });

  it('puts the spawn point\'s parked cars back on respawn, reusing retired cars', () => {
    const { pop, vehicles, created } = setup(21);
    const parked: ParkingSpot[] = [
      { archetype: 'police', paint: '#f2f2f2', x: 5.5, z: 34, heading: Math.PI },
      { archetype: 'sports', paint: '#e8b923', x: -22, z: -5.5, heading: -Math.PI / 2 },
    ];
    pop.maintain(ctx(9.5, 9.5, { seed: true, parked }));
    const atSpot = (spot: ParkingSpot) =>
      vehicles.find((v) => !v.ai && Math.hypot(v.sim.x - spot.x, v.sim.z - spot.z) < 0.01);
    for (const spot of parked) expect(atSpot(spot)?.archetype).toBe(spot.archetype);
    // One gets wrecked, then the player drives far away: both are recycled.
    atSpot(parked[1])!.damage.wrecked = true;
    atSpot(parked[1])!.charred = true;
    for (let i = 0; i < 10; i++) pop.maintain(ctx(600, 0));
    for (const spot of parked) expect(atSpot(spot)).toBeUndefined();
    const built = created.vehicles;
    // Wasted out there; respawn at the start.
    pop.maintain(ctx(9.5, 9.5, { seed: true, parked }));
    for (const spot of parked) {
      const car = atSpot(spot)!;
      expect(car.archetype).toBe(spot.archetype);
      expect(car.paint).toBe(spot.paint);
      expect(car.mesh.root.visible).toBe(true);
      expect(car.charred).toBe(false);
      expect(car.damage.wrecked).toBe(false);
    }
    expect(created.vehicles).toBe(built); // all from the spare pool
    // Spots that already have a car aren't doubled up.
    const n = vehicles.length;
    pop.maintain(ctx(9.5, 9.5, { seed: true, parked }));
    expect(vehicles.length).toBe(n);
    expect(vehicles.length).toBeLessThanOrEqual(Population.maxVehicles());
  });

  it("never piles copies on a map spot whose car was shoved off it (a wall or a bump), until that car's gone", () => {
    const { pop, vehicles } = setup(5);
    const spot: ParkingSpot = { archetype: 'compact', paint: '#e8b923', x: 40, z: 0, heading: 0 };
    const copies = () => vehicles.filter((v) => v.archetype === 'compact' && v.paint === '#e8b923' && v.parked).length;
    expect(pop.parkSpot(spot)).not.toBeNull();
    // Shoved 6 m off it, again and again (as a building's wall did): no second car, by upkeep or a respawn's fill.
    for (let i = 0; i < 20; i++) {
      for (const v of vehicles) if (v.parked && v.archetype === 'compact') v.sim.x = spot.x + 6;
      pop.parkSpot(spot);
      pop.maintain(ctx(9.5, 9.5, { seed: true, parked: [spot] }));
    }
    expect(copies()).toBe(1);
    // Taken by the player (no longer parked): the spot gets a car again.
    const first = vehicles.find((v) => v.parked && v.archetype === 'compact')!;
    first.parked = false;
    expect(pop.parkSpot(spot)).not.toBeNull();
    expect(copies()).toBe(1);
  });

  it('recycles a hopelessly stuck AI car once it is off-screen', () => {
    const { pop, vehicles } = setup(4);
    pop.maintain(ctx(0, 0, { seed: true }));
    const stuck = vehicles.find((v) => v.ai)!;
    stuck.sim.x = 30;
    stuck.sim.z = 30;
    stuck.ai!.stalled = 60;
    pop.maintain(ctx(0, 0, { view: viewAround(30, 30) })); // on screen: left alone
    expect(vehicles).toContain(stuck);
    pop.maintain(ctx(0, 0)); // off screen: recycled
    expect(stuck.ai === null || stuck.ai.stalled === 0).toBe(true);
  });

  it('dresses the crowd in a mix of bodies, and only reuses a pooled model for the same body', () => {
    const { pop, created } = setup(21);
    for (let i = 0; i < 20; i++) pop.maintain(ctx(i % 2 ? 400 : -400, 0, { seed: true }));
    const seen = new Set(pop.crowd.map((c) => c.model.bodyKind));
    for (const [kind] of CROWD_BODIES) expect(seen.has(kind), kind).toBe(true);
    expect(seen.has('cop')).toBe(false);
    const before = created.models;
    // A story character: their own body, their own colours (no random outfit), never a pooled crowd model.
    const tuna = pop.addPed(pedOnBlock(5, 5, 0, 0.5, random(3)), undefined, 'tuna');
    expect(tuna.model.bodyKind).toBe('tuna');
    expect(created.models).toBe(before + 1);
    expect(created.outfits[created.outfits.length - 1]).toEqual({});
    pop.removePed(tuna);
    const again = pop.addPed(pedOnBlock(5, 5, 0, 0.5, random(4)), undefined, 'tuna');
    expect(again.model).toBe(tuna.model); // the pooled one, reset
    expect(again.model.reset).toHaveBeenCalled();
    expect(created.models).toBe(before + 1);
    // Dressed up as someone else (the Collector in white), then back as themselves:
    // every slot is set, so nothing of the white suit is left on Deacon Pike.
    pop.removePed(again);
    const collector = pop.addPed(pedOnBlock(5, 5, 0, 0.5, random(5)), { shirt: '#e5e5e5' }, 'tuna');
    pop.removePed(collector);
    const self = pop.addPed(pedOnBlock(5, 5, 0, 0.5, random(6)), undefined, 'tuna');
    expect(self.model).toBe(tuna.model);
    const last = vi.mocked(self.model.setOutfit).mock.calls.at(-1)![0];
    expect(Object.keys(last).sort()).toEqual(['accent', 'hair', 'look', 'pants', 'shirt', 'shoes', 'skin']);
    expect(Object.values(last).every((c) => c === undefined)).toBe(true);
  });

  it('reuses ped models instead of building new ones', () => {
    const { pop, created } = setup(5);
    for (let i = 0; i < 60; i++) pop.maintain(ctx(i % 2 ? 400 : -400, 0, { seed: true }));
    // Each teleport swaps the whole crowd; pooled models make that free.
    // (Pools are per body, so each crowd body adds a little slack.)
    expect(created.models).toBeLessThanOrEqual(CROWD_COUNT * 2 + 4 * CROWD_BODIES.length);
    expect(pop.stats.spareModels).toBeLessThanOrEqual(40);
  });
});

describe('population: density and placement', () => {
  it('a seed pass fills the streets near the player, all of it out of view', () => {
    const { pop, vehicles } = setup(11);
    const view = viewAround(9.5, 9.5);
    pop.maintain(ctx(9.5, 9.5, { view, seed: true }));
    expect(pop.crowd.length).toBe(CROWD_COUNT);
    expect(vehicles.filter((v) => v.ai).length).toBe(TRAFFIC_COUNT);
    const near = pop.crowd.filter((c) => Math.hypot(c.agent.s.x - 9.5, c.agent.s.z - 9.5) < 45);
    expect(near.length).toBeGreaterThanOrEqual(CROWD_COUNT / 2);
    for (const c of pop.crowd) expect(inRect(c.agent.s.x, c.agent.s.z, view, VIEW_MARGIN - 1)).toBe(false);
    for (const v of vehicles) expect(inRect(v.sim.x, v.sim.z, view, VIEW_MARGIN)).toBe(false);
  });

  it('never spawns into the camera view while driving, even with a wide view', () => {
    const { pop, vehicles } = setup(12);
    let x = -300;
    const z = 0;
    const seen = new Set<object>();
    pop.maintain(ctx(x, z, { seed: true }));
    for (const c of pop.crowd) seen.add(c.agent);
    for (const v of vehicles) seen.add(v.sim);
    for (let i = 0; i < 120; i++) {
      x += 10; // 40 m/s across the map, maintained 4x a second
      const view = viewAround(x + 20, z, 52, 24); // camera at ~58 m, leading ahead
      const before = new Set(vehicles.filter((v) => v.ai).map((v) => v.ai));
      pop.maintain(ctx(x, z, { vx: 40, vz: 0, view }));
      for (const c of pop.crowd) {
        if (seen.has(c.agent)) continue;
        seen.add(c.agent);
        expect(inRect(c.agent.s.x, c.agent.s.z, view, VIEW_MARGIN - 1)).toBe(false);
      }
      for (const v of vehicles) {
        if (!v.ai || before.has(v.ai)) continue;
        expect(inRect(v.sim.x, v.sim.z, view, VIEW_MARGIN)).toBe(false);
      }
    }
  });

  it("a wide view with a smaller spawn shield (Observe's high camera) still fills the streets, never inside the shield", () => {
    const { pop, vehicles } = setup(13);
    // A camera ~110 m up on a phone: nearly all the crowd ring is inside the view.
    const view = viewAround(9.5, 9.5, 100, 48);
    pop.maintain(ctx(9.5, 9.5, { view, seed: true }));
    expect(pop.crowd.length).toBeLessThan(CROWD_COUNT / 3);
    const shield = viewAround(9.5, 9.5, 58, 28);
    pop.maintain(ctx(9.5, 9.5, { view, spawnView: shield, seed: true }));
    expect(pop.crowd.length).toBe(CROWD_COUNT);
    for (const c of pop.crowd) expect(inRect(c.agent.s.x, c.agent.s.z, shield, VIEW_MARGIN - 1)).toBe(false);
    for (const v of vehicles) expect(inRect(v.sim.x, v.sim.z, shield, VIEW_MARGIN)).toBe(false);
    // Nobody inside the real view is taken away for being out of the shield.
    const inView = pop.crowd.filter((c) => inRect(c.agent.s.x, c.agent.s.z, view, 0)).length;
    pop.maintain(ctx(9.5, 9.5, { view, spawnView: shield }));
    expect(pop.crowd.filter((c) => inRect(c.agent.s.x, c.agent.s.z, view, 0)).length).toBeGreaterThanOrEqual(inView);
  });

  it('only despawns peds that are far away and off-screen', () => {
    const { pop } = setup(13);
    pop.maintain(ctx(0, 0, { seed: true }));
    const ped = pop.crowd[0];
    ped.agent.s.x = CROWD_DESPAWN + 20;
    ped.agent.s.z = 0;
    const huge: Rect = { minX: -200, maxX: 200, minZ: -200, maxZ: 200 };
    pop.maintain(ctx(0, 0, { view: huge }));
    expect(pop.crowd).toContain(ped);
    pop.maintain(ctx(0, 0));
    expect(pop.crowd).not.toContain(ped);
  });

  it('puts most new traffic ahead of a moving player', () => {
    let ahead = 0;
    let total = 0;
    for (let seed = 20; seed < 30; seed++) {
      const { pop, vehicles } = setup(seed);
      pop.maintain(ctx(-200, 0, { vx: 30, vz: 0 , seed: true }));
      for (const v of vehicles) {
        total++;
        if (v.sim.x > -200) ahead++;
      }
    }
    expect(ahead / total).toBeGreaterThan(0.7);
  });

  it('spawns peds in small groups at corners', () => {
    const { pop } = setup(14);
    pop.maintain(ctx(0, 0, { seed: true }));
    // Most peds have a neighbour within a few metres.
    const withCompany = pop.crowd.filter((c) =>
      pop.crowd.some((o) => o !== c && Math.hypot(o.agent.s.x - c.agent.s.x, o.agent.s.z - c.agent.s.z) < 6),
    );
    expect(withCompany.length / pop.crowd.length).toBeGreaterThan(0.7);
  });

  it('scales the counts with the quality tier', () => {
    const { pop, vehicles } = setup(15);
    pop.maintain(ctx(0, 0, { seed: true, crowdScale: 0.5, trafficScale: 0.5 }));
    expect(pop.crowd.length).toBe(Math.round(CROWD_COUNT * 0.5));
    expect(vehicles.filter((v) => v.ai).length).toBe(Math.round(TRAFFIC_COUNT * 0.5));
  });

  it('despawn distances leave room beyond the spawn rings', () => {
    expect(TRAFFIC_DESPAWN).toBeGreaterThan(160);
    expect(CROWD_DESPAWN).toBeGreaterThan(60);
    expect(spawnAiAt(4, -30, Math.PI, random(1))).not.toBeNull();
  });
});

describe('population: kerbside parking and city scenes', () => {
  it('parks cars apart from the idle cap, never two on one spot, within the ceiling', () => {
    const { pop, vehicles } = setup(11);
    pop.maintain(ctx(0, 0, { seed: true }));
    const spot = { archetype: 'sedan' as const, paint: '#fff', x: 70, z: 6.9, heading: Math.PI / 2 };
    const v = pop.parkCar(spot);
    expect(v?.parked).toBe(true);
    expect(v?.ai).toBe(null);
    expect(pop.parkCar(spot)).toBe(null);
    for (let i = 0; i < PARKED_COUNT + 5; i++) pop.parkCar({ ...spot, x: 100 + i * 7 });
    expect(pop.parkedCount).toBeLessThanOrEqual(PARKED_COUNT + 1);
    // Parked cars don't push abandoned cars out under the idle cap, nor traffic out of its budget.
    pop.maintain(ctx(0, 0));
    expect(vehicles.filter((o) => o.ai).length).toBeGreaterThan(TRAFFIC_COUNT * 0.8);
    expect(vehicles.length).toBeLessThanOrEqual(Population.maxVehicles(TRAFFIC_COUNT, PARKED_COUNT));
  });

  it("parks a station's cars in its bays outside the kerbside count, and recycles them when far", () => {
    const { pop } = setup(14);
    for (let i = 0; i < PARKED_COUNT; i++) pop.parkCar({ archetype: 'sedan', paint: '#fff', x: 100 + i * 7, z: 6.9, heading: 0 });
    const bay = { archetype: 'police' as const, paint: '#f2f2f2', x: 70, z: 6.9, heading: Math.PI / 2 };
    const v = pop.parkAtBay(bay)!;
    expect(v.parked && v.bay).toBe(true);
    expect(pop.parkedCount).toBe(PARKED_COUNT);
    expect(pop.parkAtBay(bay)).toBe(null);
    pop.maintain(ctx(-400, -400));
    expect(v.bay).toBe(false);
  });

  it('far-off parked cars are recycled like any other, and come back unflagged', () => {
    const { pop, vehicles } = setup(12);
    const v = pop.parkCar({ archetype: 'van', paint: '#fff', x: 70, z: 6.9, heading: 0 })!;
    pop.maintain(ctx(-400, -400));
    // Retired (and perhaps straight back as traffic out there, from the pool).
    expect(v.parked).toBe(false);
    if (vehicles.includes(v)) expect(v.ai).not.toBe(null);
  });

  it('leaves scene cars and scene people to their scene', () => {
    const { pop, vehicles } = setup(13);
    pop.maintain(ctx(0, 0, { seed: true }));
    const v = pop.takeVehicle('ambulance', '#fff');
    v.police = false;
    v.ambient = true;
    v.sim.x = 300;
    v.sim.z = 300;
    const agent = pedOnBlock(0, 0, 0, 0.5, random(1));
    agent.scene = true;
    agent.s.x = 300;
    agent.s.z = 300;
    const c = pop.addPed(agent);
    pop.maintain(ctx(0, 0));
    expect(vehicles.includes(v)).toBe(true);
    expect(pop.crowd.includes(c)).toBe(true);
    // Retired, a car forgets its scene.
    pop.retireVehicle(v);
    expect(v.ambient).toBe(false);
    expect(v.scene).toBe(null);
  });

  it('marks the people it puts on the street as ordinary passers-by', () => {
    const { pop } = setup(14);
    pop.maintain(ctx(0, 0, { seed: true }));
    expect(pop.crowd.length).toBeGreaterThan(0);
    for (const c of pop.crowd) expect(c.agent.street).toBe(true);
  });
});

describe('traffic mixes', () => {
  it('each sum to 1; the valley drives pickups first and hardly takes a taxi', () => {
    for (const mix of [TRAFFIC_MIX, COUNTRY_TRAFFIC_MIX]) expect(mix.reduce((t, [, w]) => t + w, 0)).toBeCloseTo(1, 6);
    const w = new Map(COUNTRY_TRAFFIC_MIX);
    expect(Math.max(...w.values())).toBe(w.get('pickup'));
    expect(w.get('taxi')!).toBeLessThan(0.05);
    // The country's own: estates, logging trucks, motorhomes and the odd quad, and never the plough (that's the snow's).
    for (const a of ['wagon', 'logging_truck', 'rv', 'atv'] as const) expect(w.get(a), a).toBeGreaterThan(0);
    expect(w.has('snowplough')).toBe(false);
    for (const [a] of TRAFFIC_MIX) expect(COUNTRY_ARCHETYPES.has(a), a).toBe(false);
  });
});

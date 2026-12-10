import { theCity } from './cityWorld';
import { describe, expect, it } from 'vitest';
import { HELI_FROM, SPOT_RADIUS, stepHelicopter, type Helicopter } from '../src/systems/helicopter';
import { createVehicleState } from '../src/entities/vehicle';
import type { CrowdPed, Vehicle } from '../src/game/population';
import { PoliceForce, SPAWN_RANGE, policeSpawnPoint, roadblockSpot, stationSpawnPoint, type PoliceContext } from '../src/systems/police';
import { placeStation } from '../src/world/landmarks';
import { createDamage } from '../src/systems/damage';
import { lineOfSight, sees } from '../src/systems/sight';
import { BLOCK_SIZE, HALF_EXTENT, ROAD_WIDTH, type Rect } from '../src/world/city';
import { StaticGrid } from '../src/world/collision';
import { random } from './helpers';

const city = theCity();
const grid = new StaticGrid(city.obstacles);
const DT = 1 / 60;

function viewAround(x: number, z: number, hw = 30, hh = 14): Rect {
  return { minX: x - hw, maxX: x + hw, minZ: z - hh, maxZ: z + hh };
}

describe('line of sight', () => {
  const b = city.buildings.find((r) => r.maxX - r.minX > 12 && r.maxZ - r.minZ > 12)!;
  const midZ = (b.minZ + b.maxZ) / 2;

  it('a building blocks the view through it', () => {
    expect(lineOfSight(grid, b.minX - 5, midZ, b.maxX + 5, midZ)).toBe(false);
  });

  it('down an open road there is nothing in the way', () => {
    // The x = 0 road runs the length of the city.
    expect(lineOfSight(grid, 0, -200, 0, 200)).toBe(true);
  });

  it('sees always up close, never beyond range, and needs a clear line in between', () => {
    expect(sees(grid, b.minX - 5, midZ, b.maxX + 5, midZ, 1000, 2000)).toBe(true);
    expect(sees(grid, 0, -100, 0, 100, 10, 300)).toBe(true);
    expect(sees(grid, 0, -100, 0, 100, 10, 100)).toBe(false);
    expect(sees(grid, b.minX - 5, midZ, b.maxX + 5, midZ, 5, 1000)).toBe(false);
  });
});

describe('police spawns', () => {
  it('places units on a lane, out of view, in the spawn ring, heading the player’s way', () => {
    const rand = random(4);
    const view = viewAround(20, 30);
    let placed = 0;
    for (let i = 0; i < 60; i++) {
      const s = policeSpawnPoint(20, 30, 15, 0, view, rand, () => false);
      if (!s) continue;
      placed++;
      const d = Math.hypot(s.x - 20, s.z - 30);
      expect(d).toBeGreaterThan(SPAWN_RANGE[0] * 0.85);
      expect(d).toBeLessThan(SPAWN_RANGE[1] * 1.15);
      expect(s.x > view.minX - 8 && s.x < view.maxX + 8 && s.z > view.minZ - 8 && s.z < view.maxZ + 8).toBe(false);
      // On a road band.
      const offX = Math.abs(s.x - Math.round(s.x / BLOCK_SIZE) * BLOCK_SIZE);
      const offZ = Math.abs(s.z - Math.round(s.z / BLOCK_SIZE) * BLOCK_SIZE);
      expect(Math.min(offX, offZ)).toBeLessThan(ROAD_WIDTH / 2);
      // Facing (roughly) toward the player: moving along the heading closes the gap.
      const closing = (Math.sin(s.heading) * (20 - s.x) + Math.cos(s.heading) * (30 - s.z)) / d;
      expect(closing).toBeGreaterThan(-0.3);
    }
    expect(placed).toBeGreaterThan(50);
  });

  it('respects a crowded check', () => {
    expect(policeSpawnPoint(0, 0, 0, 0, viewAround(0, 0), random(1), () => true)).toBeNull();
  });

  it('from the station: on the road at its door, driving along it', () => {
    const st = placeStation(city);
    const rand = random(6);
    for (let i = 0; i < 20; i++) {
      const s = stationSpawnPoint(st, rand, () => false)!;
      expect(s).not.toBeNull();
      expect(Math.hypot(s.x - st.x, s.z - st.z)).toBeLessThan(16);
      // On a road band, pointing along it.
      const offX = Math.abs(s.x - Math.round(s.x / BLOCK_SIZE) * BLOCK_SIZE);
      const offZ = Math.abs(s.z - Math.round(s.z / BLOCK_SIZE) * BLOCK_SIZE);
      expect(Math.min(offX, offZ)).toBeLessThan(ROAD_WIDTH / 2);
      expect(Math.abs(Math.sin(2 * s.heading))).toBeLessThan(1e-6);
    }
    expect(stationSpawnPoint(st, rand, () => true)).toBeNull();
  });

  it('sends reinforcements to where the player was last seen, not where they really are', () => {
    const depot = {
      takeVehicle: (archetype: Vehicle['archetype'], paint: string): Vehicle => {
        const sim = createVehicleState();
        return { archetype, paint, sim, prev: { ...sim }, mesh: { siren: false }, ai: null, damage: createDamage(), wreckAge: 0, charred: false } as unknown as Vehicle;
      },
      retireVehicle: () => {},
      addPed: (agent: CrowdPed['agent']) => ({ agent, prev: { ...agent.s } }) as unknown as CrowdPed,
      removePed: () => {},
    };
    const police = new PoliceForce(depot, () => {});
    const suspect = { x: 260, z: 260, vx: 0, vz: 0, heading: 0, inCar: true, armed: false, down: false, car: null, active: true };
    // Last seen at the origin; they've since got away to (260, 260).
    police.report({ ...suspect, x: 0, z: 0 });
    const ctx: PoliceContext = { stars: 2, tracked: false, suspect, view: viewAround(260, 260), grid, rand: random(6) };
    for (let i = 0; i < 60 * 8; i++) police.step(DT, ctx);
    expect(police.units.length).toBeGreaterThan(0);
    for (const u of police.units) {
      const v = u.vehicle!.sim;
      expect(Math.hypot(v.x, v.z)).toBeLessThan(SPAWN_RANGE[1] * 1.15 + 8 * 16);
      expect(Math.hypot(v.x - 260, v.z - 260)).toBeGreaterThan(150);
    }
  });
});

describe('a car that can\'t get any nearer', () => {
  const depot = () => ({
    takeVehicle: (archetype: Vehicle['archetype'], paint: string): Vehicle => {
      const sim = createVehicleState();
      return { archetype, paint, sim, prev: { ...sim }, mesh: { siren: false }, ai: null, damage: createDamage(), wreckAge: 0, charred: false } as unknown as Vehicle;
    },
    retireVehicle: () => {},
    addPed: (agent: CrowdPed['agent']) => ({ agent, prev: { ...agent.s } }) as unknown as CrowdPed,
    removePed: () => {},
  });
  // The cars here never move (nothing drives them): stuck wherever they turned up, as on a beach's road end.
  const run = (inCar: boolean, seconds: number) => {
    const police = new PoliceForce(depot(), () => {});
    const suspect = { x: 20, z: 30, vx: 0, vz: 0, heading: 0, inCar, armed: false, down: false, car: null, active: true };
    const ctx: PoliceContext = { stars: 1, tracked: true, suspect, view: viewAround(20, 30), grid, rand: random(3) };
    police.report(suspect);
    for (let i = 0; i < 60 * seconds; i++) {
      // Spawned at speed: brought to a stop at once, nowhere to go.
      for (const u of police.units) if (u.vehicle) u.vehicle.sim.vx = u.vehicle.sim.vz = 0;
      police.step(DT, ctx);
    }
    return police;
  };

  it('lets its crew out to go after someone on foot (a beach, the sea), however far off', () => {
    const police = run(false, 8);
    const out = police.units.filter((u) => u.officers.length > 0);
    expect(out.length).toBeGreaterThan(0);
    for (const u of out) expect(Math.hypot(u.vehicle!.sim.x - 20, u.vehicle!.sim.z - 30)).toBeGreaterThan(18);
    // Out after them, not standing by the car.
    for (const u of out) for (const o of u.officers) expect(o.agent.mode).toBe('arrest');
  });

  it('but keeps them in after a car', () => {
    const police = run(true, 8);
    expect(police.units.length).toBeGreaterThan(0);
    expect(police.units.every((u) => u.officers.length === 0)).toBe(true);
  });
});

describe('roadblocks', () => {
  it('blocks the road ahead of a car speeding along it, out of view, mid-block', () => {
    const spot = roadblockSpot(0, 100, 0, -30, viewAround(0, 100))!;
    expect(spot).not.toBeNull();
    expect(spot.dirZ).toBe(-1);
    for (const c of spot.cars) {
      expect(Math.abs(c.x)).toBeLessThan(ROAD_WIDTH / 2);
      expect(c.z).toBeLessThan(100 - 90);
      // Across the road: the car points along x (± a slight angle).
      expect(Math.abs(Math.sin(c.heading))).toBeGreaterThan(0.9);
    }
    // Mid-block, not in a junction.
    const z = spot.cars[0].z;
    const fromJunction = Math.abs(z - Math.round(z / BLOCK_SIZE) * BLOCK_SIZE);
    expect(fromJunction).toBeGreaterThan(20);
  });

  it('not when slow, driving diagonally, off the road or about to leave the city', () => {
    expect(roadblockSpot(0, 100, 0, -6, viewAround(0, 100))).toBeNull();
    expect(roadblockSpot(0, 100, 20, -20, viewAround(0, 100))).toBeNull();
    expect(roadblockSpot(30, 100, 0, -30, viewAround(30, 100))).toBeNull();
    expect(roadblockSpot(0, -HALF_EXTENT + 60, 0, -30, viewAround(0, -HALF_EXTENT + 60))).toBeNull();
  });
});

describe('helicopter', () => {
  function heli(x: number, z: number): Helicopter {
    return { active: true, leaving: false, x, z, vx: 0, vz: 0, heading: 0, spotX: x, spotZ: z, sweep: 0, sees: false, shift: 0, refuelling: false };
  }

  it('flies to a still target and puts the light on them', () => {
    const h = heli(150, 0);
    let seenAt = -1;
    for (let t = 0; t < 20; t += DT) {
      stepHelicopter(h, 0, 0, 0, 0, 0, 0, DT);
      if (h.sees && seenAt < 0) seenAt = t;
    }
    expect(seenAt).toBeGreaterThan(0);
    expect(seenAt).toBeLessThan(10);
    expect(Math.hypot(h.spotX, h.spotZ)).toBeLessThan(SPOT_RADIUS);
  });

  it('can be outrun by a fast car', () => {
    const h = heli(0, 0);
    let px = 0;
    for (let t = 0; t < 30; t += DT) {
      px += 34 * DT;
      stepHelicopter(h, px, 0, 34, 0, px, 0, DT);
    }
    expect(px - h.x).toBeGreaterThan(60);
    expect(h.sees).toBe(false);
  });

  it('turns up at five stars', () => {
    expect(HELI_FROM).toBe(5);
  });
});

describe('the helicopter door gunner', () => {
  const depot = () => ({
    takeVehicle: (archetype: Vehicle['archetype'], paint: string): Vehicle => {
      const sim = createVehicleState();
      return { archetype, paint, sim, prev: { ...sim }, mesh: { siren: false }, ai: null, damage: createDamage(), wreckAge: 0, charred: false } as unknown as Vehicle;
    },
    retireVehicle: () => {},
    addPed: (agent: CrowdPed['agent']) => ({ agent, prev: { ...agent.s } }) as unknown as CrowdPed,
    removePed: () => {},
  });
  /** 30 s of a suspect on foot on an open road (x = 0) at `stars`: the gunner's cues. */
  const run = (stars: number, armed: boolean, vz = 0) => {
    const cues = { aim: 0, round: 0 };
    const police = new PoliceForce(depot(), () => {}, (cue) => cues[cue]++);
    const suspect = { x: 0, z: 0, vx: 0, vz, heading: 0, inCar: false, armed, down: false, car: null, active: true };
    police.report(suspect);
    const ctx: PoliceContext = { stars, tracked: true, suspect, view: viewAround(0, 0), grid, rand: random(9) };
    for (let i = 0; i < 60 * 30; i++) {
      suspect.z += vz * DT;
      ctx.view = viewAround(0, suspect.z);
      police.step(DT, ctx);
    }
    return cues;
  };

  it('fires bursts at 5 stars, after an aim, on someone armed', () => {
    const cues = run(5, true);
    expect(cues.aim).toBeGreaterThan(0);
    expect(cues.round).toBeGreaterThan(20);
  });

  it('holds fire below 5 stars, and on someone giving up', () => {
    expect(run(4, true).round).toBe(0);
    expect(run(5, false).round).toBe(0);
    // Walking away with empty hands isn't giving up.
    expect(run(5, false, 2).round).toBeGreaterThan(0);
  });
});

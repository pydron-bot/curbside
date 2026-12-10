import { describe, expect, it } from 'vitest';
import { buildIslandWorld } from '../src/world/islandWorld';
import { lowKeyMap, shippedMap } from '../src/world/shippedMaps';
import { MUD, SURFACE, crunchOf, gripOf, isLoose, rideGrip, surfaceSampler } from '../src/world/looseGround';
import { RURAL, ruralAt } from '../src/world/islandField';
import { SEDAN, createVehicleState, lateralSpeed, speed, stepVehicle } from '../src/entities/vehicle';

describe('loose ground', () => {
  const world = buildIslandWorld(shippedMap('northridge')!);
  const at = surfaceSampler(world.island.graph, world.field)!;
  const mid = (kind: string) => {
    const E = world.island.graph.edges.find((e) => e.kind === kind && e.xs.length > 20)!;
    const i = E.xs.length >> 1;
    return [E.xs[i], E.zs[i]] as const;
  };

  it("reads the road's style, else the ground under it", () => {
    expect(at(...mid('gravel'))).toBe(SURFACE.gravel);
    expect(at(...mid('dirt'))).toBe(SURFACE.dirt);
    expect(at(...mid('highway'))).toBe(SURFACE.paved);
    // Somewhere deep in the forest, off every road.
    let found = false;
    for (let x = -900; x < 900 && !found; x += 37) {
      for (let z = -700; z < 800 && !found; z += 41) {
        if (ruralAt(world.field, x, z) !== RURAL.forest || world.island.graph.nearest(x, z, 20, { edge: -1, s: 0, lateral: 0, dist: 0, node: -1 })) continue;
        expect(at(x, z)).toBe(SURFACE.forest);
        found = true;
      }
    }
    expect(found).toBe(true);
  });

  it('has no sampler on a map without country ground', () => {
    const lk = buildIslandWorld(lowKeyMap());
    expect(surfaceSampler(lk.island.graph, lk.field)).toBeNull();
  });

  it('grips less under snow, less again packed, the same object every call (no allocation)', () => {
    const bare = gripOf(SURFACE.paved, 0);
    const dust = gripOf(SURFACE.paved, 0, 0.4);
    const deep = gripOf(SURFACE.paved, 0, 0.9);
    expect(dust.grip).toBeLessThan(bare.grip);
    expect(deep.grip).toBeLessThan(dust.grip);
    expect(deep.top).toBeLessThan(bare.top);
    expect(gripOf(SURFACE.paved, 0, 0.9)).toBe(deep);
    expect(gripOf(SURFACE.gravel, 0, 0.9).grip).toBeLessThan(deep.grip);
    // A trace of snow changes nothing.
    expect(gripOf(SURFACE.paved, 0, 0.1)).toBe(bare);
  });

  it('turns dirt and forest floor to mud in the wet, and only gravel and dirt are loose', () => {
    expect(gripOf(SURFACE.dirt, 0.8)).toBe(MUD);
    expect(gripOf(SURFACE.forest, 0.8)).toBe(MUD);
    expect(gripOf(SURFACE.gravel, 0.8).grip).toBeGreaterThan(MUD.grip);
    expect(gripOf(SURFACE.paved, 1)).toEqual({ grip: 1, top: 1 });
    expect(isLoose(SURFACE.gravel) && isLoose(SURFACE.dirt) && !isLoose(SURFACE.forest)).toBe(true);
    expect(crunchOf(SURFACE.gravel)).toBeGreaterThan(crunchOf(SURFACE.dirt));
    expect(crunchOf(SURFACE.paved)).toBe(0);
  });
});

describe('driving on it', () => {
  const run = (ground?: { grip: number; top: number }) => {
    const s = createVehicleState(0, 0, 0);
    const c = { throttle: 1, steer: 0, handbrake: false, boost: false };
    for (let i = 0; i < 60 * 25; i++) stepVehicle(s, c, SEDAN, 1 / 60, undefined, ground);
    return s;
  };

  it('is unchanged on tarmac (no ground given is the paved grip)', () => {
    expect(run()).toEqual(run({ grip: 1, top: 1 }));
  });

  it('tops out lower and slides wider off the tarmac', () => {
    const paved = speed(run());
    const forest = speed(run(gripOf(SURFACE.forest, 0)));
    expect(forest).toBeLessThan(paved * 0.65);
    // A handbrake flick at speed: the slide lasts longer on gravel.
    const slide = (g?: { grip: number; top: number }) => {
      const s = createVehicleState(0, 0, 0);
      s.vz = 22;
      const c = { throttle: 0.5, steer: 1, handbrake: true, boost: false };
      for (let i = 0; i < 30; i++) stepVehicle(s, c, SEDAN, 1 / 60, undefined, g);
      c.steer = 0;
      c.handbrake = false;
      let t = 0;
      while (Math.abs(lateralSpeed(s)) > 1 && t < 10) {
        stepVehicle(s, c, SEDAN, 1 / 60, undefined, g);
        t += 1 / 60;
      }
      return t;
    };
    expect(slide(gripOf(SURFACE.gravel, 0))).toBeGreaterThan(slide() * 1.1);
  });
});

describe('rides off the tarmac', () => {
  it('a quad keeps its pace off-road, a snowmobile flies on snow and crawls on bare tarmac', () => {
    expect(rideGrip('tyres', SURFACE.forest, 0, 0)).toBe(gripOf(SURFACE.forest, 0, 0));
    expect(rideGrip('quad', SURFACE.dirt, 0).top).toBe(1);
    expect(rideGrip('quad', SURFACE.forest, 0).top).toBeGreaterThan(gripOf(SURFACE.forest, 0).top);
    expect(rideGrip('quad', SURFACE.dirt, 1).grip).toBeLessThan(rideGrip('quad', SURFACE.dirt, 0).grip);
    expect(rideGrip('sled', SURFACE.forest, 0, 0.8)).toEqual({ grip: 1, top: 1 });
    expect(rideGrip('sled', SURFACE.paved, 0, 0).top).toBeLessThan(0.6);
    expect(rideGrip('sled', SURFACE.paved, 0, 0.8).top).toBeGreaterThan(gripOf(SURFACE.paved, 0, 0.8).top);
  });
});

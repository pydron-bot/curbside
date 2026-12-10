import { describe, expect, it } from 'vitest';
import {
  HABITAT,
  KINDS,
  WILD_DROP,
  Wildlife,
  carTouches,
  crossingGoal,
  inHeadlights,
  kindWeight,
  suits,
  type Animal,
  type Habitat,
  type RoadNear,
  type WildThreat,
  type WildWorld,
} from '../src/systems/wildlife';
import { crowSpots, habitatSampler, wildSpots } from '../src/world/wildHabitat';
import { buildIslandWorld } from '../src/world/islandWorld';
import { shippedMap } from '../src/world/shippedMaps';
import { random } from './helpers';

const DT = 1 / 60;

/** A road along x at z = 0, 8 m wide (half 4). */
function roadAlongX(x: number, z: number, reach: number, out: RoadNear): boolean {
  if (Math.abs(z) > reach) return false;
  out.x = x;
  out.z = 0;
  out.nx = 0;
  out.nz = z >= 0 ? 1 : -1;
  out.half = 4;
  out.dist = Math.abs(z);
  out.quiet = true;
  return true;
}

function world(over: Partial<WildWorld> = {}): WildWorld {
  return {
    // Far away, so nothing in these tests is "in view".
    view: { minX: 5000, minZ: 5000, maxX: 5010, maxZ: 5010 },
    x: 0,
    z: 0,
    hour: 12,
    night: 0,
    threats: [],
    blocked: () => false,
    habitat: (_x, z) => (Math.abs(z) <= 4 ? HABITAT.road : HABITAT.meadow) as Habitat,
    road: roadAlongX,
    ...over,
  };
}

function car(x: number, z: number, vx: number, vz: number, player = false): WildThreat {
  return { x, z, vx, vz, car: true, player, reach: 2.3, half: 1, ref: null };
}

function setup(seed = 3) {
  const hits: Array<{ a: Animal; impact: number; byPlayer: boolean }> = [];
  const flees: Animal[] = [];
  const wild = new Wildlife(random(seed), { hit: (a, impact, _by, byPlayer) => hits.push({ a, impact, byPlayer }), flee: (a) => flees.push(a) });
  wild.spawning = false;
  return { wild, hits, flees };
}

function run(wild: Wildlife, w: WildWorld, seconds: number, each?: () => void): void {
  for (let i = 0; i < seconds / DT; i++) {
    wild.step(DT, w);
    each?.();
  }
}

describe('wildlife: the pure rules', () => {
  it('picks a crossing on the far side of the road, straight across', () => {
    const r: RoadNear = { x: 10, z: 0, nx: 0, nz: 1, half: 4, dist: 12, quiet: false };
    const g = crossingGoal(r, 7, { x: 0, z: 0 });
    expect(g.x).toBe(10);
    expect(g.z).toBe(-11);
  });

  it('sees a car coming in its lights only ahead and near', () => {
    expect(inHeadlights(0, 0, 0, 10, 0.5, 20)).toBe(true);
    expect(inHeadlights(0, 0, 0, 10, 0, -20)).toBe(false);
    expect(inHeadlights(0, 0, 0, 10, 12, 10)).toBe(false);
    expect(inHeadlights(0, 0, 0, 10, 0, 60)).toBe(false);
  });

  it('sweeps a fast car back along its path, so a long frame cannot jump a deer', () => {
    // 30 m/s, a quarter-second frame: the car went from z = -7.5 to 0 through the deer at z = -4.
    expect(carTouches(0, 0, 0, 30, 2.3, 1, 0.25, 0.2, -4, 0.45)).toBe(true);
    expect(carTouches(0, 0, 0, 30, 2.3, 1, 1 / 60, 0.2, -4, 0.45)).toBe(false);
    // Beside the car's line: missed.
    expect(carTouches(0, 0, 0, 30, 2.3, 1, 0.25, 2, -4, 0.45)).toBe(false);
  });

  it('keeps each kind to its ground and its hours', () => {
    expect(suits('elk', HABITAT.meadow, false, false, false)).toBe(true);
    expect(suits('elk', HABITAT.forest, false, false, false)).toBe(false);
    expect(suits('deer', HABITAT.town, false, false, false)).toBe(false);
    expect(suits('deer', HABITAT.road, false, false, false)).toBe(false);
    expect(suits('moose', HABITAT.woods, false, false, false)).toBe(false);
    expect(suits('moose', HABITAT.woods, false, true, false)).toBe(true);
    expect(suits('raccoon', HABITAT.lawn, false, false, true)).toBe(false);
    expect(suits('raccoon', HABITAT.lawn, true, false, true)).toBe(true);
    expect(suits('bear', HABITAT.forest, false, false, true)).toBe(false);
    expect(kindWeight('owl', 13)).toBe(0);
    expect(kindWeight('owl', 23)).toBeGreaterThan(0);
    expect(kindWeight('raccoon', 10)).toBe(0);
    // Deer most at dawn and dusk.
    expect(kindWeight('deer', 6.5)).toBeGreaterThan(kindWeight('deer', 13));
    expect(kindWeight('deer', 19.5)).toBeGreaterThan(kindWeight('deer', 13));
  });
});

describe('wildlife: herds', () => {
  it('graze, look up and wander their ground', () => {
    const { wild } = setup();
    const h = wild.put('deer', 0, 40, 4);
    const modes = new Set<string>();
    run(wild, world({ road: () => false }), 60, () => h.animals.forEach((a) => modes.add(a.mode)));
    expect(modes.has('graze')).toBe(true);
    expect(modes.has('look')).toBe(true);
    expect(modes.has('walk')).toBe(true);
    for (const a of h.animals) expect(Math.hypot(a.x, a.z - 40)).toBeLessThan(KINDS.deer.roam + 3);
  });

  it('cross a road now and then, in single file, to the far side', () => {
    const { wild } = setup(11);
    const h = wild.put('deer', 0, 14, 3);
    let crossed = false;
    run(wild, world({ hour: 19.5 }), 120, () => {
      if (h.animals.every((a) => a.z < -4 && a.mode !== 'cross')) crossed = true;
    });
    expect(crossed).toBe(true);
  });

  it('flee from a car coming, the player walking up, and a gunshot', () => {
    for (const make of [
      (w: WildWorld) => (w.threats = [car(0, 25, 0, 12)]),
      (w: WildWorld) => (w.threats = [{ x: 0, z: 30, vx: 0, vz: 1.4, car: false, player: true, reach: 0, half: 0, ref: null }]),
      () => {},
    ]) {
      const { wild, flees } = setup();
      const h = wild.put('deer', 0, 40, 3);
      const w = world({ road: () => false });
      make(w);
      wild.step(DT, w);
      if (!w.threats.length) wild.startle(0, 20, 60);
      run(wild, w, 1);
      expect(flees.length).toBe(1);
      expect(h.animals.every((a) => a.mode === 'flee')).toBe(true);
      // Away from it: further from the scare.
      run(wild, world({ road: () => false }), 2);
      for (const a of h.animals) expect(a.z).toBeGreaterThan(40);
    }
  });

  it('steer round a trunk in the way rather than through it', () => {
    const { wild } = setup();
    const h = wild.put('deer', 0, 40, 1, 0);
    const a = h.animals[0];
    a.heading = 0;
    // A trunk 3 m ahead, on its line.
    const blocked = (x: number, z: number, r: number) => Math.hypot(x, z - 43) < r + 0.5;
    wild.startle(0, 30, 30);
    let through = false;
    run(wild, world({ road: () => false, blocked }), 3, () => {
      if (Math.hypot(a.x, a.z - 43) < KINDS.deer.radius) through = true;
    });
    expect(through).toBe(false);
    expect(a.z).toBeGreaterThan(43);
  });
});

describe('wildlife: in the headlights', () => {
  it('freezes a beat at night with its eyes shining, then bolts off the road', () => {
    const { wild } = setup();
    const h = wild.put('deer', 0, 0, 1);
    const a = h.animals[0];
    const w = world({ hour: 23, night: 1, threats: [car(0, -20, 0, 9)] });
    wild.step(DT, w);
    expect(a.mode).toBe('freeze');
    expect(a.shine).toBe(1);
    run(wild, world({ hour: 23, night: 1 }), 2);
    expect(a.mode).toBe('flee');
    run(wild, world({ hour: 23, night: 1 }), 2);
    expect(Math.abs(a.x)).toBeGreaterThan(3);
  });

  it("does not freeze by day: it just runs, off the car's line rather than on ahead of it", () => {
    const { wild } = setup();
    const a = wild.put('deer', 0.5, 0, 1).animals[0];
    wild.step(DT, world({ threats: [car(0, -15, 0, 9)] }));
    expect(a.mode).toBe('flee');
    run(wild, world(), 2);
    // Off to its side of the road (+x), not 16 m on down it.
    expect(a.x).toBeGreaterThan(6);
    expect(a.x).toBeGreaterThan(Math.abs(a.z));
  });
});

describe('wildlife: knocked over', () => {
  it('tumbles, lies stunned, gets up and bolts: never killed, never removed while down', () => {
    const { wild, hits } = setup();
    const h = wild.put('deer', 0, 0, 1, 0);
    const a = h.animals[0];
    // Sneaking past isn't possible at 15 m/s: the car is on top of it.
    wild.step(DT, world({ threats: [car(0, -1, 0, 15, true)] }));
    expect(hits.length).toBe(1);
    expect(hits[0].byPlayer).toBe(true);
    expect(a.mode).toBe('down');
    const seen = new Set<string>();
    let maxTumble = 0;
    run(wild, world(), 6, () => {
      seen.add(a.mode);
      maxTumble = Math.max(maxTumble, a.tumble);
      expect(wild.count).toBe(1);
    });
    expect(maxTumble).toBe(1);
    expect(seen.has('rise')).toBe(true);
    expect(seen.has('flee')).toBe(true);
    expect(a.tumble).toBe(0);
    // It slid on with the hit and ran on the same way.
    expect(a.z).toBeGreaterThan(3);
  });

  it('a slow car only nudges past: no hit below the knock speed', () => {
    const { wild, hits } = setup();
    wild.put('deer', 0, 0, 1);
    wild.step(DT, world({ threats: [car(0, -1, 0, 2)] }));
    expect(hits.length).toBe(0);
  });

  it('a punch or a blast knocks them over too', () => {
    const { wild, hits } = setup();
    wild.put('rabbit', 0, 0, 1);
    expect(wild.knock(0.5, 0, 1.4, true)).toBe(1);
    expect(hits[0].byPlayer).toBe(true);
  });

  it('a moose on the road stands its ground for traffic (it still goes over if hit)', () => {
    const { wild, hits } = setup();
    const a = wild.put('moose', 0, 0, 1).animals[0];
    run(wild, world(), 0.5);
    expect(a.onRoad).toBe(true);
    const obstacles: number[] = [];
    wild.obstacles((x, z, hw) => obstacles.push(x, z, hw));
    expect(obstacles.length).toBe(3);
    wild.step(DT, world({ threats: [car(0, -12, 0, 5)] }));
    expect(a.mode).not.toBe('flee');
    wild.step(DT, world({ threats: [car(0, -1.5, 0, 10)] }));
    expect(hits.length).toBe(1);
  });
});

describe('wildlife: coming and going', () => {
  it('puts herds down out of view in their habitat, and drops them far behind', () => {
    const wild = new Wildlife(random(9), { hit: () => {}, flee: () => {} });
    const view = { minX: -20, minZ: -12, maxX: 20, maxZ: 12 };
    const w = world({ view, hour: 7, road: () => false, habitat: () => HABITAT.meadow });
    run(wild, w, 20);
    expect(wild.herds.length).toBeGreaterThan(1);
    for (const h of wild.herds) {
      for (const a of h.animals) {
        expect(Math.hypot(a.x, a.z)).toBeGreaterThan(40);
        expect(a.x > view.minX && a.x < view.maxX && a.z > view.minZ && a.z < view.maxZ).toBe(false);
      }
    }
    // Driven away: gone once unseen and far.
    const far = world({ x: 2000, z: 0, view: { minX: 1980, minZ: -12, maxX: 2020, maxZ: 12 }, hour: 7, road: () => false, habitat: () => HABITAT.forest });
    wild.spawning = false;
    wild.step(DT, far);
    expect(wild.herds.length).toBe(0);
    expect(WILD_DROP).toBeLessThan(2000);
  });

  it('the owl perches by night on a post, and flies off silently when you come', () => {
    const { wild } = setup();
    const a = wild.put('owl', 0, 30, 1).animals[0];
    expect(a.mode).toBe('perch');
    expect(a.y).toBeGreaterThan(1);
    const w = world({ hour: 23, night: 1, threats: [{ x: 0, z: 22, vx: 0, vz: 1.3, car: false, player: true, reach: 0, half: 0, ref: null }] });
    wild.step(DT, w);
    expect(a.mode).toBe('fly');
    run(wild, world({ hour: 23, night: 1 }), 6);
    expect(a.scale).toBe(0);
  });
});

describe('wildlife on Northridge', () => {
  const nr = buildIslandWorld(shippedMap('northridge')!);
  const s = habitatSampler(nr.island.graph, nr.field, null);

  it('reads the map: roads, meadows and forest', () => {
    const hab = new Set<number>();
    for (let x = -900; x <= 900; x += 37) for (let z = -900; z <= 900; z += 41) hab.add(s.habitat(x, z));
    expect(hab.has(HABITAT.road)).toBe(true);
    expect(hab.has(HABITAT.meadow)).toBe(true);
    expect(hab.has(HABITAT.forest)).toBe(true);
    // The town's spawn is on a road or by one.
    const r: RoadNear = { x: 0, z: 0, nx: 0, nz: 0, half: 0, dist: 0, quiet: false };
    expect(s.road(nr.island.spawn.x, nr.island.spawn.z, 30, r)).toBe(true);
    expect(Math.hypot(r.nx, r.nz)).toBeCloseTo(1, 3);
  });

  it('finds bins and perches among the props, and crow spots off the forest floor', () => {
    const spots = wildSpots(nr.dressing.street.props);
    expect(spots.perches.length).toBeGreaterThan(10);
    expect(spots.bins.length).toBeGreaterThan(2);
    const find = crowSpots(s, null);
    let found = 0;
    for (let i = 0; i < 60; i++) {
      const p = find(-800 + i * 27, 300 - i * 11);
      if (!p) continue;
      found++;
      expect(s.habitat(p.x, p.z)).not.toBe(HABITAT.forest);
    }
    expect(found).toBeGreaterThan(10);
  });
});

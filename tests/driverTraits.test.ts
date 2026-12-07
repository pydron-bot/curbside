import { describe, expect, it } from 'vitest';
import { SEDAN, createVehicleState, forwardSpeed, stepVehicle, type VehicleState } from '../src/entities/vehicle';
import { TRAITS, TRAIT_SHARES, reactDelay, rollTrait, type DriverTrait } from '../src/systems/driverTraits';
import { CRUISE_SPEED, createDriver, driveAi, holdAi, reactToHit, type AiDriver, type Obstacle } from '../src/systems/traffic';
import type { Signal, SignalView } from '../src/world/signals';
import { dirHeading, entryPoint, lanePoint, type Dir } from '../src/world/roads';
import { random } from './helpers';

const DT = 1 / 60;

/** A driver of `trait` in the lane heading north (dir 0) toward node (0, -2), `along` m before its middle. */
function make(trait: DriverTrait, along = -60, speed = 0, seed = 5) {
  const rand = random(seed);
  const dir: Dir = 0;
  const ai = createDriver(0, -2, dir, rand);
  ai.next = dir;
  ai.trait = trait;
  ai.cruise = CRUISE_SPEED;
  const p = lanePoint(0, -2, dir, along);
  const s: VehicleState = createVehicleState(p.x, p.z, dirHeading(dir));
  s.vx = Math.sin(s.heading) * speed;
  s.vz = Math.cos(s.heading) * speed;
  return { ai, s, rand };
}

/** A light that says whatever `state.now` is. */
function light(state: { now: Signal }): SignalView {
  return { at: () => state.now };
}

function drive(ai: AiDriver, s: VehicleState, rand: () => number, steps: number, obstacles: Obstacle[] = [], signals: SignalView | null = null, each?: () => void) {
  for (let i = 0; i < steps; i++) {
    stepVehicle(s, driveAi(ai, s, obstacles, rand, DT, signals, true), SEDAN, DT);
    each?.();
  }
}

/** How far the car is from its lane line (heading north the lane runs along x = const). */
const laneX = lanePoint(0, -2, 0, -60).x;

describe('driver traits: the roll', () => {
  it('rolls each trait in its share', () => {
    const counts: Record<string, number> = {};
    const n = 20000;
    const rand = random(11);
    for (let i = 0; i < n; i++) {
      const t = rollTrait(rand());
      counts[t] = (counts[t] ?? 0) + 1;
    }
    for (const [t, share] of TRAIT_SHARES) expect(counts[t] / n, t).toBeCloseTo(share, 1);
    expect(TRAIT_SHARES.reduce((a, [, s]) => a + s, 0)).toBeCloseTo(1, 6);
  });

  it('a fresh driver is ordinary; the beat is in range', () => {
    expect(createDriver(0, 0, 0, random(1)).trait).toBe('normal');
    expect(reactDelay('normal', 0.9)).toBe(0);
    expect(reactDelay('cautious', 0)).toBe(1.5);
    expect(reactDelay('distracted', 0.999)).toBeLessThan(3);
  });
});

describe('driver traits: driving', () => {
  function topSpeed(trait: DriverTrait, traits = true) {
    const { ai, s, rand } = make(trait);
    let top = 0;
    for (let i = 0; i < 60 * 5; i++) {
      stepVehicle(s, driveAi(ai, s, [], rand, DT, null, traits), SEDAN, DT);
      top = Math.max(top, forwardSpeed(s));
    }
    return top;
  }

  it('a speeder cruises faster, a Sunday driver slower', () => {
    const normal = topSpeed('normal');
    expect(topSpeed('speeder')).toBeGreaterThan(normal * 1.15);
    expect(topSpeed('cautious')).toBeLessThan(normal * 0.8);
  });

  it('without traits (a scene, a chase, the police) the trait is ignored', () => {
    expect(topSpeed('cautious', false)).toBeCloseTo(topSpeed('normal', false), 1);
  });

  function offTheLine(trait: DriverTrait, held = false) {
    const state = { now: 'red' as Signal };
    const { ai, s, rand } = make(trait, -30);
    const signals = light(state);
    // Roll up to the line and stop.
    drive(ai, s, rand, 60 * 6, [], signals);
    expect(forwardSpeed(s)).toBeLessThan(0.3);
    state.now = 'green';
    for (let i = 0; i < 60 * 6; i++) {
      // Off screen: thinking every 4th step (15 Hz), carrying on with the last decision between.
      const c = held && i % 4 !== 0 ? (holdAi(ai, s) ?? driveAi(ai, s, [], rand, DT, signals, true)) : driveAi(ai, s, [], rand, held ? DT * 4 : DT, signals, true);
      stepVehicle(s, c, SEDAN, DT);
      if (forwardSpeed(s) > 1) return i * DT;
    }
    return Infinity;
  }

  it('a Sunday driver and someone on their phone are late off the line at green', () => {
    expect(offTheLine('normal')).toBeLessThan(0.7);
    expect(offTheLine('cautious')).toBeGreaterThan(1.5);
    expect(offTheLine('distracted')).toBeGreaterThan(1);
  });

  it('off screen (holdAi between 15 Hz ticks) the Sunday driver still waits its beat', () => {
    const t = offTheLine('cautious', true);
    expect(t).toBeGreaterThan(1.4);
    expect(t).toBeLessThan(4);
  });

  function amber(trait: DriverTrait) {
    // 14 m/s, the line ~18 m off as the light turns amber; red 2 s later.
    const e = entryPoint(0, -2, 0);
    const { ai, s, rand } = make(trait, -33, 14);
    expect(Math.abs(e.z - s.z)).toBeCloseTo(23, 0);
    const state = { now: 'amber' as Signal };
    let t = 0;
    drive(ai, s, rand, 60 * 5, [], light(state), () => {
      t += DT;
      if (t > 2) state.now = 'red';
    });
    return ai.phase === 'turning' || ai.iz !== -2;
  }

  it('a speeder runs an amber an ordinary driver stops for (and carries on over if it turns red)', () => {
    expect(amber('normal')).toBe(false);
    expect(amber('speeder')).toBe(true);
    expect(amber('cautious')).toBe(false);
  });

  it('someone on their phone wanders in the lane; an ordinary driver keeps to the line', () => {
    const spread = (trait: DriverTrait) => {
      const { ai, s, rand } = make(trait, -60, 0, 3);
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < 60 * 4; i++) {
        stepVehicle(s, driveAi(ai, s, [], rand, DT, null, true), SEDAN, DT);
        if (i > 60) {
          lo = Math.min(lo, s.x - laneX);
          hi = Math.max(hi, s.x - laneX);
        }
        // Keep it on the same straight: put it back a block whenever it nears the junction.
        if (s.z < -2 * 64 + 20) s.z += 64;
      }
      return hi - lo;
    };
    expect(spread('distracted')).toBeGreaterThan(0.3);
    expect(spread('normal')).toBeLessThan(0.15);
  });

  /** A car ahead in the lane at `gap` m (nose to tail), going `speed` m/s; it moves on as the test steps. */
  function carAhead(along: number, speed: number) {
    const p = lanePoint(0, -2, 0, along);
    const o = createVehicleState(p.x, p.z, dirHeading(0));
    o.vz = Math.cos(o.heading) * speed;
    const obstacle: Obstacle = { x: o.x, z: o.z, halfWidth: 1, owner: o };
    const step = () => {
      o.z += o.vz * DT;
      obstacle.z = o.z;
    };
    return { o, obstacle, step };
  }

  it('a speeder passes a slow car mid-block when the oncoming lane is clear, and not when it is not', () => {
    const pass = (oncoming: boolean) => {
      const { ai, s, rand } = make('speeder', -60, 14);
      const slow = carAhead(-52, 4);
      const obstacles: Obstacle[] = [slow.obstacle];
      if (oncoming) {
        // A car parked in the oncoming lane 45 m up the road.
        const q = lanePoint(0, -1, 2, -49);
        obstacles.push({ x: q.x, z: q.z, halfWidth: 1, owner: createVehicleState(q.x, q.z, dirHeading(2)) });
      }
      let overtook = false;
      let closest = Infinity;
      drive(ai, s, rand, 60 * 3, obstacles, null, () => {
        slow.step();
        if (ai.overtaking > 0) overtook = true;
        closest = Math.min(closest, Math.hypot(s.x - slow.o.x, s.z - slow.o.z));
      });
      return { overtook, closest, ahead: s.z < slow.o.z };
    };
    const clear = pass(false);
    expect(clear.overtook).toBe(true);
    expect(clear.ahead).toBe(true);
    expect(clear.closest).toBeGreaterThan(2.5);
    expect(pass(true).overtook).toBe(false);
  });

  it('an ordinary driver never passes; a speeder never pulls out near the junction', () => {
    const { ai, s, rand } = make('normal', -60, 12);
    const slow = carAhead(-52, 4);
    drive(ai, s, rand, 60 * 3, [slow.obstacle], null, () => {
      slow.step();
      expect(ai.overtaking).toBe(0);
    });
    const late = make('speeder', -30, 14);
    const slow2 = carAhead(-22, 4);
    drive(late.ai, late.s, late.rand, 60, [slow2.obstacle], null, () => {
      slow2.step();
      expect(late.ai.overtaking).toBe(0);
    });
  });

  function honkedAfter(trait: DriverTrait, setup: () => { obstacles: Obstacle[]; step?: () => void; signals?: SignalView | null; along?: number; speed?: number }) {
    const st = setup();
    const { ai, s, rand } = make(trait, st.along ?? -60, st.speed ?? 0);
    for (let i = 0; i < 60 * 8; i++) {
      stepVehicle(s, driveAi(ai, s, st.obstacles, rand, DT, st.signals ?? null, true), SEDAN, DT);
      st.step?.();
      if (ai.honk > 0) return i * DT;
    }
    return Infinity;
  }

  it('a hothead leans on the horn at a slow car ahead; an ordinary driver and a Sunday driver put up with it', () => {
    const slow = () => {
      const c = carAhead(-48, 5);
      return { obstacles: [c.obstacle], step: c.step, speed: 8 };
    };
    expect(honkedAfter('hothead', slow)).toBeLessThan(4);
    expect(honkedAfter('normal', slow)).toBe(Infinity);
    expect(honkedAfter('cautious', slow)).toBe(Infinity);
  });

  it('a hothead honks at the player in the way sooner than anyone', () => {
    const player = () => ({ obstacles: [{ ...lanePoint(0, -2, 0, -50), halfWidth: 0.4, player: true }] as Obstacle[] });
    const hot = honkedAfter('hothead', player);
    const normal = honkedAfter('normal', player);
    expect(hot).toBeLessThan(normal);
    expect(normal).toBeLessThan(Infinity);
    expect(honkedAfter('cautious', player)).toBeGreaterThan(normal);
  });

  it('stuck at a green behind someone who has not moved off: a honk (not at a red)', () => {
    const dawdler = (now: Signal) => () => {
      const c = carAhead(-8 - 4.6 - 2, 0);
      return { obstacles: [c.obstacle], signals: light({ now }), along: -30 };
    };
    expect(honkedAfter('normal', dawdler('green'))).toBeLessThan(6);
    expect(honkedAfter('hothead', dawdler('green'))).toBeLessThan(honkedAfter('normal', dawdler('green')));
    expect(honkedAfter('normal', dawdler('red'))).toBe(Infinity);
    expect(honkedAfter('cautious', dawdler('green'))).toBe(Infinity);
  });

  it('a hothead tailgates: it follows a car closer than an ordinary driver', () => {
    const follow = (trait: DriverTrait) => {
      const { ai, s, rand } = make(trait, -60, 9);
      const c = carAhead(-45, 9);
      drive(ai, s, rand, 60 * 3, [c.obstacle], null, c.step);
      return Math.abs(c.o.z - s.z);
    };
    expect(follow('hothead')).toBeLessThan(follow('normal') - 1);
    expect(follow('cautious')).toBeGreaterThan(follow('normal'));
  });
});

describe('driver traits: hit by the player', () => {
  it('a hothead mostly rages; a Sunday driver or someone on their phone hardly ever', () => {
    const share = (trait: DriverTrait) => {
      const rand = random(21);
      let rage = 0;
      const n = 4000;
      for (let i = 0; i < n; i++) {
        const ai = createDriver(0, 0, 0, rand);
        ai.trait = trait;
        if (reactToHit(ai, rand) === 'rage') rage++;
      }
      return rage / n;
    };
    expect(share('hothead')).toBeGreaterThan(0.6);
    expect(share('normal')).toBeCloseTo(TRAITS.normal.hit[1], 1);
    expect(share('cautious')).toBeLessThan(0.1);
    expect(share('distracted')).toBeLessThan(0.15);
  });

  it('the ordinary odds are unchanged (55% panic, 25% rage, 20% bail)', () => {
    expect(TRAITS.normal.hit).toEqual([0.55, 0.25]);
  });
});

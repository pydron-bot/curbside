import { describe, expect, it } from 'vitest';
import { VEHICLE_SPECS, createVehicleState, forwardSpeed, stepVehicle, type VehicleState } from '../src/entities/vehicle';
import { TRAITS, TRAIT_SHARES, reactDelay, rollTrait, type DriverTrait } from '../src/systems/driverTraits';
import { driveLanes, newRoute } from '../src/systems/laneDriver';
import { CRUISE_SPEED, createDriver, reactToHit, type AiDriver, type Obstacle } from '../src/systems/traffic';
import { stopLineBack } from '../src/world/crosswalks';
import type { GraphSignals, Light } from '../src/world/graphSignals';
import { laneEdge, type Pose } from '../src/world/roadGraph';
import { citySignals, cityWorld } from './cityWorld';
import { random } from './helpers';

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
    expect(createDriver(random(1)).trait).toBe('normal');
    expect(reactDelay('normal', 0.9)).toBe(0);
    expect(reactDelay('cautious', 0)).toBe(1.5);
    expect(reactDelay('distracted', 0.999)).toBeLessThan(3);
  });
});

/**
 * On the City's lanes (44 m between junction discs, a lane each way, lights
 * at every crossing): a driver placed on a straight run of them, making for
 * its far end so it goes straight on at every junction.
 */
const DT = 1 / 60;
const g = cityWorld().island.graph;
const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };

/** The lane straight on from `lane`'s junction, or −1. */
function straightOn(lane: number): number {
  for (const l of g.lanesFrom(g.laneTo(lane))) if (g.turnKind(lane, l) === 'straight') return l;
  return -1;
}

/** A lane with lights at its end and at least `n` lanes straight on after it. */
function straightRun(n: number): { lane: number; end: number } {
  for (let lane = 0; lane < g.edges.length * 2; lane++) {
    if (!g.drivable(lane) || !citySignals().signalled(lane)) continue;
    let at = lane;
    let k = 0;
    while (k < n && (at = straightOn(at)) >= 0) k++;
    if (k === n) return { lane, end: g.laneTo(at) };
  }
  throw new Error('no straight run');
}

const RUN = straightRun(6);
const LANE = RUN.lane;
/** Where a car's middle stops for the light at the end of LANE. */
const STOP_S = g.laneEnd(LANE) - stopLineBack(g, LANE) - 2.6;
/** The way the run goes. */
const T: Pose = g.lanePose(LANE, g.laneStart(LANE), 0, { x: 0, z: 0, tx: 0, tz: 1 });

interface Car {
  ai: AiDriver;
  car: VehicleState;
  rand: () => number;
  obstacle: Obstacle;
}

/** A driver of `trait` on LANE `s` m along it, going `speed`; `cruise` its own pace. */
function place(trait: DriverTrait, s: number, speed = 0, seed = 5, cruise = CRUISE_SPEED, lane = LANE): Car {
  const rand = random(seed);
  const ai = createDriver(rand);
  ai.trait = trait;
  ai.cruise = cruise;
  ai.bestProgress = 0;
  const r = (ai.lanes = newRoute());
  r.lane = lane;
  r.s = s;
  r.goal = RUN.end;
  r.next = g.stepToward(lane, RUN.end);
  g.lanePose(lane, s, g.laneOffset(laneEdge(lane), 0), P);
  const car = createVehicleState(P.x, P.z, Math.atan2(P.tx, P.tz));
  car.vx = P.tx * speed;
  car.vz = P.tz * speed;
  return { ai, car, rand, obstacle: { x: car.x, z: car.z, halfWidth: 1, owner: car } };
}

/** A light that says whatever `state.now` is. */
function light(state: { now: Light }): GraphSignals {
  return { light: () => state.now, kerbWorks: () => false } as unknown as GraphSignals;
}

/** One step of `c` (as ordinary traffic unless `traits` is false) among `obstacles`. */
function step(c: Car, obstacles: Obstacle[] = [], signals: GraphSignals | null = null, traits = true): void {
  stepVehicle(c.car, driveLanes(g, signals, c.ai, c.car, obstacles, c.rand, DT, traits), VEHICLE_SPECS.sedan, DT);
  c.obstacle.x = c.car.x;
  c.obstacle.z = c.car.z;
}

/** Through the junction at the end of LANE (or past it). */
const past = (c: Car) => c.ai.lanes!.turning || c.ai.lanes!.lane !== LANE;

describe('driver traits: on the lanes', () => {
  function topSpeed(trait: DriverTrait, traits = true) {
    const c = place(trait, g.laneStart(LANE) + 2);
    let top = 0;
    for (let i = 0; i < 60 * 6; i++) {
      step(c, [], null, traits);
      top = Math.max(top, forwardSpeed(c.car));
    }
    return top;
  }

  it('a speeder cruises faster, a Sunday driver slower', () => {
    const normal = topSpeed('normal');
    expect(topSpeed('speeder')).toBeGreaterThan(normal * 1.15);
    expect(topSpeed('cautious')).toBeLessThan(normal * 0.8);
    expect(topSpeed('hothead')).toBeGreaterThan(normal * 1.05);
  });

  it('without traits (a scene, a chase, the police) the trait is ignored', () => {
    expect(topSpeed('cautious', false)).toBeCloseTo(topSpeed('normal', false), 1);
    expect(topSpeed('speeder', false)).toBeCloseTo(topSpeed('normal', false), 1);
  });

  /** Seconds from the green until it's rolling, after a stop at the red. */
  function offTheLine(trait: DriverTrait, traits = true) {
    const state = { now: 'red' as Light };
    const c = place(trait, STOP_S - 25);
    const signals = light(state);
    for (let i = 0; i < 60 * 8; i++) step(c, [], signals, traits);
    expect(forwardSpeed(c.car)).toBeLessThan(0.3);
    expect(past(c)).toBe(false);
    state.now = 'green';
    for (let i = 0; i < 60 * 6; i++) {
      step(c, [], signals, traits);
      if (forwardSpeed(c.car) > 1) return i * DT;
    }
    return Infinity;
  }

  it('a Sunday driver and someone on their phone are late off the line at green', () => {
    expect(offTheLine('normal')).toBeLessThan(0.7);
    expect(offTheLine('speeder')).toBeLessThan(0.7);
    expect(offTheLine('cautious')).toBeGreaterThan(1.5);
    expect(offTheLine('distracted')).toBeGreaterThan(1);
    // Driven by a scene: a normal driver's beat.
    expect(offTheLine('cautious', false)).toBeLessThan(0.7);
  });

  it('a queue at a City light pulls away in a ripple; a Sunday driver in it holds up those behind', () => {
    const signals = citySignals();
    const run = (traits: DriverTrait[]) => {
      signals.time = 0;
      while (signals.light(LANE) !== 'red') signals.step(0.1);
      const cars = traits.map((t, i) => place(t, STOP_S - 2 - i * 7.5, 0, 30 + i, CRUISE_SPEED * (0.9 + i * 0.05)));
      const obstacles = cars.map((c) => c.obstacle);
      const off = cars.map(() => Infinity);
      let t = 0;
      let green = -1;
      for (let i = 0; i < 60 * 40 && off.some((o) => o === Infinity); i++) {
        signals.step(DT);
        t += DT;
        if (green < 0 && signals.light(LANE) === 'green') {
          green = t;
          // All queued up, stood still.
          for (const c of cars) expect(forwardSpeed(c.car), 'held at the red').toBeLessThan(0.3);
        }
        for (let k = 0; k < cars.length; k++) {
          step(cars[k], obstacles, signals);
          if (green >= 0 && off[k] === Infinity && forwardSpeed(cars[k].car) > 1) off[k] = t - green;
        }
      }
      return off;
    };
    const plain = run(['normal', 'normal', 'normal', 'normal']);
    // Each a beat after the one in front.
    for (let k = 1; k < plain.length; k++) expect(plain[k], `car ${k}`).toBeGreaterThan(plain[k - 1] + 0.2);
    expect(plain[0]).toBeGreaterThan(0.2);
    expect(plain[3]).toBeLessThan(6);
    const sunday = run(['normal', 'cautious', 'normal', 'normal']);
    expect(sunday[1] - sunday[0]).toBeGreaterThan(1.5);
    expect(sunday[3]).toBeGreaterThan(plain[3] + 1);
  });

  /** Going `speed` m/s, the stop line 18 m off as the light turns amber, red `redAfter` s later: is it through? */
  function amber(trait: DriverTrait, redAfter = 2) {
    const c = place(trait, STOP_S - 18, 14);
    const state = { now: 'amber' as Light };
    let t = 0;
    for (let i = 0; i < 60 * 5; i++) {
      t += DT;
      if (t > redAfter) state.now = 'red';
      step(c, [], light(state));
    }
    return past(c);
  }

  it('a speeder runs an amber an ordinary driver stops for, and carries on over if it turns red first', () => {
    expect(amber('normal')).toBe(false);
    expect(amber('cautious')).toBe(false);
    expect(amber('speeder')).toBe(true);
    expect(amber('speeder', 0.4)).toBe(true);
    expect(amber('normal', 0.4)).toBe(false);
  });

  it('someone on their phone wanders in the lane; an ordinary driver keeps to the line', () => {
    const spread = (trait: DriverTrait) => {
      const c = place(trait, g.laneStart(LANE) + 2, 8, 3);
      const hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < 60 * 6; i++) {
        step(c);
        const h = g.nearest(c.car.x, c.car.z, 20, hit);
        // Mid-block only: through a junction it's on a curve.
        if (i > 60 && h && h.node < 0 && !c.ai.lanes!.turning) {
          lo = Math.min(lo, Math.abs(h.lateral));
          hi = Math.max(hi, Math.abs(h.lateral));
        }
      }
      return hi - lo;
    };
    expect(spread('distracted')).toBeGreaterThan(0.3);
    expect(spread('normal')).toBeLessThan(0.15);
  });

  it('a hothead tailgates: it follows a car closer than an ordinary driver', () => {
    const follow = (trait: DriverTrait) => {
      const lead = place('normal', g.laneStart(LANE) + 20, 9, 9, 9);
      const c = place(trait, g.laneStart(LANE) + 2, 9);
      const obstacles = [lead.obstacle, c.obstacle];
      for (let i = 0; i < 60 * 3; i++) {
        step(lead, obstacles, null, false);
        step(c, obstacles);
      }
      return Math.hypot(lead.car.x - c.car.x, lead.car.z - c.car.z);
    };
    expect(follow('hothead')).toBeLessThan(follow('normal') - 1);
    expect(follow('cautious')).toBeGreaterThan(follow('normal'));
  });

  it('a speeder passes a slow car mid-block when the oncoming lane is clear, and not when it is not', () => {
    const pass = (trait: DriverTrait, oncoming: boolean) => {
      const slow = place('normal', g.laneStart(LANE) + 13, 4, 9, 4);
      const c = place(trait, g.laneStart(LANE) + 1, 14);
      const obstacles = [slow.obstacle, c.obstacle];
      if (oncoming) {
        // A car parked in the oncoming lane 45 m up the road.
        g.lanePose(LANE, g.laneStart(LANE) + 46, -g.laneOffset(laneEdge(LANE), 0), P);
        const parked = createVehicleState(P.x, P.z, Math.atan2(-P.tx, -P.tz));
        obstacles.push({ x: parked.x, z: parked.z, halfWidth: 1, owner: parked });
      }
      let overtook = false;
      let closest = Infinity;
      for (let i = 0; i < 60 * 4; i++) {
        step(slow, obstacles, null, false);
        step(c, obstacles);
        if (c.ai.lanes!.passWant > 0) overtook = true;
        closest = Math.min(closest, Math.hypot(c.car.x - slow.car.x, c.car.z - slow.car.z));
      }
      // Ahead of it: further along the run.
      const ahead = (c.car.x - slow.car.x) * T.tx + (c.car.z - slow.car.z) * T.tz > 0;
      return { overtook, closest, ahead };
    };
    const clear = pass('speeder', false);
    expect(clear.overtook).toBe(true);
    expect(clear.ahead).toBe(true);
    expect(clear.closest).toBeGreaterThan(2.5);
    expect(pass('speeder', true).overtook).toBe(false);
    const normal = pass('normal', false);
    expect(normal.overtook).toBe(false);
    expect(normal.ahead).toBe(false);
  });
});

describe('driver traits: the horn', () => {
  /** Seconds until `c` honks (Infinity: not in 8 s), stepping `each` alongside. */
  function honkedAfter(c: Car, obstacles: Obstacle[], signals: GraphSignals | null = null, each?: () => void) {
    for (let i = 0; i < 60 * 8; i++) {
      each?.();
      step(c, obstacles, signals);
      if (c.ai.honk > 0) return i * DT;
    }
    return Infinity;
  }

  it('a hothead leans on the horn at a slow car ahead; an ordinary driver and a Sunday driver put up with it', () => {
    const slow = (trait: DriverTrait) => {
      const lead = place('normal', g.laneStart(LANE) + 14, 5, 9, 5);
      const c = place(trait, g.laneStart(LANE) + 2, 8);
      const obstacles = [lead.obstacle, c.obstacle];
      return honkedAfter(c, obstacles, null, () => step(lead, obstacles, null, false));
    };
    expect(slow('hothead')).toBeLessThan(4);
    expect(slow('normal')).toBe(Infinity);
    expect(slow('cautious')).toBe(Infinity);
  });

  it('a hothead honks at the player in the way sooner than anyone; a Sunday driver last', () => {
    const player = (trait: DriverTrait) => {
      g.lanePose(LANE, g.laneStart(LANE) + 20, g.laneOffset(laneEdge(LANE), 0), P);
      const you: Obstacle = { x: P.x, z: P.z, halfWidth: 0.4, player: true };
      return honkedAfter(place(trait, g.laneStart(LANE) + 2), [you]);
    };
    const hot = player('hothead');
    const normal = player('normal');
    expect(hot).toBeLessThan(normal);
    expect(normal).toBeLessThan(Infinity);
    expect(player('cautious')).toBeGreaterThan(normal);
    expect(player('cautious')).toBeLessThan(Infinity);
  });

  it('stuck at a green behind someone who has not moved off: a honk (not at a red)', () => {
    const dawdler = (trait: DriverTrait, now: Light) => {
      g.lanePose(LANE, STOP_S, g.laneOffset(laneEdge(LANE), 0), P);
      const still = createVehicleState(P.x, P.z, Math.atan2(P.tx, P.tz));
      const c = place(trait, STOP_S - 25);
      return honkedAfter(c, [{ x: still.x, z: still.z, halfWidth: 1, owner: still }, c.obstacle], light({ now }));
    };
    const normal = dawdler('normal', 'green');
    expect(normal).toBeLessThan(6);
    expect(dawdler('hothead', 'green')).toBeLessThan(normal);
    expect(dawdler('normal', 'red')).toBe(Infinity);
    expect(dawdler('cautious', 'green')).toBe(Infinity);
    expect(dawdler('distracted', 'green')).toBe(Infinity);
  });

  it('a scene driving the car (no traits) honks only at the player, as a normal driver', () => {
    const lead = place('normal', g.laneStart(LANE) + 14, 5, 9, 5);
    const c = place('hothead', g.laneStart(LANE) + 2, 8);
    const obstacles = [lead.obstacle, c.obstacle];
    let honked = false;
    for (let i = 0; i < 60 * 8; i++) {
      step(lead, obstacles, null, false);
      step(c, obstacles, null, false);
      if (c.ai.honk > 0) honked = true;
    }
    expect(honked).toBe(false);
  });

  it('a panicking driver honks as it goes', () => {
    const c = place('cautious', g.laneStart(LANE) + 2, 8);
    c.ai.mood = 'panic';
    c.ai.moodTimer = 5;
    let honks = 0;
    for (let i = 0; i < 60 * 4; i++) {
      step(c);
      if (c.ai.honk > 0) {
        honks++;
        c.ai.honk = 0;
      }
    }
    expect(honks).toBeGreaterThan(1);
  });
});

describe('driver traits: hit by the player', () => {
  it('a hothead mostly rages; a Sunday driver or someone on their phone hardly ever', () => {
    const share = (trait: DriverTrait) => {
      const rand = random(21);
      let rage = 0;
      const n = 4000;
      for (let i = 0; i < n; i++) {
        const ai = createDriver(rand);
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

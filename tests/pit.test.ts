import { describe, expect, it } from 'vitest';
import { SEDAN, VEHICLE_SPECS, createVehicleState, forwardSpeed, speed, stepVehicle, wrapAngle, type VehicleControls, type VehicleState } from '../src/entities/vehicle';
import { collideVehicles, type CarContact } from '../src/systems/physics';
import { createPursuit, drivePursuit, type PursuitTarget } from '../src/systems/pursuit';
import { createDriver } from '../src/systems/traffic';
import { PIT_REPEAT, PIT_TURN, PitCredit } from '../src/systems/pit';
import { BASE_POINTS, LABELS } from '../src/systems/score';
import { categoryOf } from '../src/game/modes/chaosRun';
import { STREET_TOPICS, TOPICS } from '../src/systems/scanner';

const DT = 1 / 60;
const contact = (): CarContact => ({ x: 0, z: 0, nx: 0, nz: 0, closingA: 0, closingB: 0 });
const cruise = (throttle = 0.6): VehicleControls => ({ throttle, steer: 0, handbrake: false });

/** Both cars heading +Z (heading 0) at `v`; the pitter alongside on the victim's +X side, its nose by the victim's rear wheel. */
function sideBySide(v: number, along = -2.6, gap = 2.3): { pitter: VehicleState; victim: VehicleState } {
  const victim = createVehicleState(0, 0, 0);
  const pitter = createVehicleState(gap, along, 0);
  victim.vz = pitter.vz = v;
  return { pitter, victim };
}

/**
 * The pitter steers into the victim's rear quarter for `steerFor` s, then
 * straightens; the victim drives straight on, as a player not reacting would.
 * Returns how far the victim turned and the most spin it got.
 */
function pit(v: number, steerFor = 0.35, seconds = 3, massP = 1, massV = 1) {
  const { pitter, victim } = sideBySide(v);
  const start = victim.heading;
  let maxSpin = 0;
  let maxTurn = 0;
  let hits = 0;
  const c = contact();
  for (let t = 0; t < seconds; t += DT) {
    // The pitter is on the victim's +X side; steer +0.7 turns it toward −X, into the victim.
    stepVehicle(pitter, { throttle: 0.8, steer: t < steerFor ? 0.7 : 0, handbrake: false }, SEDAN, DT);
    stepVehicle(victim, cruise(), SEDAN, DT);
    if (collideVehicles(pitter, victim, c, massP, massV) > 0) hits++;
    maxSpin = Math.max(maxSpin, victim.spin);
    maxTurn = Math.max(maxTurn, Math.abs(wrapAngle(victim.heading - start)));
  }
  return { pitter, victim, maxSpin, maxTurn, hits };
}

describe('PIT manoeuvre', () => {
  it('a nudge on the rear quarter at speed spins the car round', () => {
    const r = pit(22);
    expect(r.hits).toBeGreaterThan(0);
    expect(r.maxSpin).toBeGreaterThan(0.6);
    // It ends up well sideways or facing back, not a wobble it drives out of.
    expect(r.maxTurn).toBeGreaterThan(Math.PI / 2);
    // And it scrubbed off most of its pace doing it.
    expect(speed(r.victim)).toBeLessThan(14);
  });

  it('works at town speeds too', () => {
    for (const v of [11, 14]) expect(pit(v).maxTurn).toBeGreaterThan(Math.PI / 2);
  });

  it('the car doing it keeps going', () => {
    const r = pit(22);
    expect(r.pitter.spin).toBe(0);
    expect(Math.abs(wrapAngle(r.pitter.heading))).toBeLessThan(0.8);
    expect(forwardSpeed(r.pitter)).toBeGreaterThan(15);
  });

  it('the tyres bite again after a second or two', () => {
    const r = pit(22, 0.35, 5);
    expect(r.victim.spin).toBe(0);
  });

  it('a shove on the middle of the car pushes it over without a spin', () => {
    const { pitter, victim } = sideBySide(22, 0);
    const c = contact();
    for (let t = 0; t < 0.4; t += DT) {
      stepVehicle(pitter, { throttle: 0.8, steer: 0.7, handbrake: false }, SEDAN, DT);
      stepVehicle(victim, cruise(), SEDAN, DT);
      collideVehicles(pitter, victim, c);
    }
    expect(victim.spin).toBe(0);
    expect(Math.abs(wrapAngle(victim.heading))).toBeLessThan(0.5);
  });

  it('a bumper tap in a queue does nothing of the sort', () => {
    const a = createVehicleState(0, 0, 0);
    const b = createVehicleState(0, 4.6, 0);
    a.vz = 3;
    const c = contact();
    for (let t = 0; t < 1; t += DT) {
      stepVehicle(a, cruise(0.3), SEDAN, DT);
      stepVehicle(b, cruise(0), SEDAN, DT);
      collideVehicles(a, b, c);
    }
    expect(b.spin).toBe(0);
    expect(Math.abs(b.heading)).toBeLessThan(0.05);
  });

  /** Car `a` (heading `ah`, speed `va`, steering `sa` for `st` s) runs into `b` (heading 0, speed `vb`); how far `b` turned. */
  function bump(ax: number, az: number, ah: number, va: number, vb: number, sa = 0, st = 0): number {
    const b = createVehicleState(0, 0, 0);
    b.vz = vb;
    const a = createVehicleState(ax, az, ah);
    a.vx = Math.sin(ah) * va;
    a.vz = Math.cos(ah) * va;
    const c = contact();
    let turn = 0;
    for (let t = 0; t < 3; t += DT) {
      stepVehicle(a, { throttle: 0.6, steer: t < st ? sa : 0, handbrake: false }, SEDAN, DT);
      stepVehicle(b, cruise(vb > 0 ? 0.6 : 0), SEDAN, DT);
      collideVehicles(a, b, c);
      turn = Math.max(turn, Math.abs(wrapAngle(b.heading)));
    }
    return turn;
  }

  it('an off-centre rear-end is a shunt, not a PIT', () => {
    for (const offset of [0.6, 1.2, 1.6]) for (const faster of [5, 10]) expect(bump(offset, -5.5, 0, 10 + faster, 10)).toBeLessThan(0.3);
  });

  it('a car stood still is shoved, not spun round', () => {
    for (const v of [4, 7, 12]) expect(bump(4, -1.8, -Math.PI / 2, v, 0)).toBeLessThan(0.5);
    expect(bump(1.4, -5.5, 0, 8, 0)).toBeLessThan(0.3);
  });

  it('a light lean on the rear quarter does not spin it', () => {
    for (const v of [11, 16, 22]) expect(bump(2.3, -2.6, 0, v, v, 0.3, 0.25)).toBeLessThan(0.5);
  });

  it("a sedan can't PIT a bus", () => {
    const r = pit(18, 0.35, 3, 1, VEHICLE_SPECS.bus.mass);
    expect(r.maxTurn).toBeLessThan(0.6);
  });

  it('reports the spin on the contact, for scoring', () => {
    const { pitter, victim } = sideBySide(22);
    const c = contact();
    let reported = 0;
    for (let t = 0; t < 0.6; t += DT) {
      stepVehicle(pitter, { throttle: 0.8, steer: 0.7, handbrake: false }, SEDAN, DT);
      stepVehicle(victim, cruise(), SEDAN, DT);
      if (collideVehicles(pitter, victim, c) > 0) reported = Math.max(reported, c.spinB ?? 0);
      expect(c.spinA ?? 0).toBe(0);
    }
    expect(reported).toBeGreaterThan(0.6);
  });

  it('a spun car still steers once it recovers', () => {
    const s = createVehicleState(0, 0, 0);
    s.vz = 15;
    s.spin = 1;
    for (let t = 0; t < 3; t += DT) stepVehicle(s, { throttle: 0.5, steer: 1, handbrake: false }, SEDAN, DT);
    expect(s.spin).toBe(0);
    expect(Math.abs(s.yawRate)).toBeGreaterThan(0.5);
  });
});

describe('police PIT the player', () => {
  it("a cop in PIT mode alongside a car driving straight spins it", () => {
    const player = createVehicleState(0, 0, 0);
    player.vz = 20;
    const cop = createVehicleState(2.8, -3, 0);
    cop.vz = 21;
    const d = createPursuit(createDriver(0, 0, 2, () => 0.5), 1, 20, 34);
    const t: PursuitTarget = { x: 0, z: 0, vx: 0, vz: 0, heading: 0, inCar: true, seen: true, known: true };
    const c = contact();
    let maxTurn = 0;
    let pitted = false;
    for (let time = 0; time < 4; time += DT) {
      t.x = player.x;
      t.z = player.z;
      t.vx = player.vx;
      t.vz = player.vz;
      t.heading = player.heading;
      const ctl = drivePursuit(d, cop, t, [], () => 0.5, DT);
      if (d.mode === 'pit') pitted = true;
      stepVehicle(cop, ctl, VEHICLE_SPECS.police, DT);
      stepVehicle(player, cruise(0.7), SEDAN, DT);
      collideVehicles(cop, player, c, VEHICLE_SPECS.police.mass, SEDAN.mass);
      maxTurn = Math.max(maxTurn, Math.abs(wrapAngle(player.heading)));
    }
    expect(pitted).toBe(true);
    expect(maxTurn).toBeGreaterThan(Math.PI / 2);
  });
});

describe('PIT credit', () => {
  /** Hit `car` at t=0, then turn it `rate` rad/s with its tyres loose for `loose` s; when was it paid? */
  function watch(credit: PitCredit<{ heading: number; spin: number }>, car: { heading: number; spin: number }, rate: number, loose: number, t0 = 0) {
    const out: { heading: number; spin: number }[] = [];
    const paid: number[] = [];
    car.spin = 1;
    credit.hit(car, car, 1, 20, 22, t0);
    for (let t = t0; t < t0 + 3; t += DT) {
      car.heading = wrapAngle(car.heading + rate * DT);
      car.spin = t - t0 < loose ? 1 : 0;
      if (credit.step((c) => c, t, out).length) paid.push(t);
    }
    return paid;
  }

  it('pays once the car has spun round, once per car until it repeats', () => {
    const credit = new PitCredit<{ heading: number; spin: number }>();
    const car = { heading: 3, spin: 0 };
    const paid = watch(credit, car, 2, 2);
    expect(paid).toHaveLength(1);
    expect(paid[0]).toBeCloseTo(PIT_TURN / 2, 1);
    // Straight back into it: too soon to pay again.
    expect(watch(credit, car, 2, 2, 1)).toHaveLength(0);
    expect(watch(credit, car, 2, 2, 1 + PIT_REPEAT)).toHaveLength(1);
  });

  it("doesn't pay for a wobble the tyres catch", () => {
    const credit = new PitCredit<{ heading: number; spin: number }>();
    expect(watch(credit, { heading: 0, spin: 0 }, 1, 0.5)).toHaveLength(0);
  });

  it("doesn't watch a nudge, a parked car or a crawl", () => {
    const credit = new PitCredit<{ heading: number; spin: number }>();
    const out: { heading: number; spin: number }[] = [];
    for (const [spin, v, own] of [
      [0.3, 20, 22],
      [1, 2, 22],
      [1, 20, 3],
    ]) {
      const car = { heading: 0, spin: 1 };
      credit.hit(car, car, spin, v, own, 0);
      car.heading = 2;
      expect(credit.step((c) => c, 0.1, out)).toHaveLength(0);
    }
  });

  it('scores, labels and goes out on the scanner', () => {
    expect(BASE_POINTS.pit).toBeGreaterThan(0);
    expect(LABELS.pit).toBe('PIT MANOEUVRE');
    expect(categoryOf('pit')).toBe('smash');
    expect(TOPICS[STREET_TOPICS.pit!].lines.length).toBeGreaterThan(0);
    expect(TOPICS[STREET_TOPICS.pitted!].lines.length).toBeGreaterThan(0);
  });
});

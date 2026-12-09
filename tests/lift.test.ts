import { describe, expect, it } from 'vitest';
import {
  ASK_PATIENCE,
  LIFT_DROP,
  LIFT_FIRST,
  LiftDuty,
  asksForLift,
  liftTime,
  liftTip,
  type LiftInput,
} from '../src/game/modes/lift';

const DT = 0.1;

function input(over: Partial<LiftInput> = {}): LiftInput {
  return { able: true, x: 0, z: 0, speed: 0, health: 1, stars: 0, asker: null, ...over };
}

/** Steps until something comes back (or `seconds` pass). */
function until(d: LiftDuty, i: LiftInput, seconds: number): string | null {
  for (let t = 0; t < seconds; t += DT) {
    const r = d.step(DT, i);
    if (r) return r;
  }
  return null;
}

describe('lift: the rules', () => {
  it('fans ask most, the fond sometimes, nobody else', () => {
    expect(asksForLift('fan')).toBeGreaterThan(asksForLift('warm'));
    expect(asksForLift('warm')).toBeGreaterThan(0);
    expect(asksForLift('neutral') + asksForLift('cold') + asksForLift(null)).toBe(0);
  });

  it('tips $20–60 in fives, more for further; more time for further', () => {
    for (const d of [0, 150, 400, 900, 5000]) {
      const tip = liftTip(d);
      expect(tip % 5 === 0 && tip >= 20 && tip <= 60).toBe(true);
    }
    expect(liftTip(900)).toBeGreaterThan(liftTip(150));
    expect(liftTime(900)).toBeGreaterThan(liftTime(150));
    // Generous: a slow drive across town still makes it.
    expect(liftTime(900)).toBeGreaterThan(900 / 8);
  });
});

describe('lift: the duty', () => {
  it('asks a while after getting in a car, never while wanted or on foot', () => {
    const d = new LiftDuty(() => 0.5);
    expect(until(d, input({ stars: 1 }), LIFT_FIRST + 5)).toBeNull();
    expect(until(d, input({ able: false }), LIFT_FIRST + 5)).toBeNull();
    expect(until(d, input(), LIFT_FIRST + 1)).toBe('wantAsk');
  });

  it('stop beside them and they get in; to their door for a lift', () => {
    const d = new LiftDuty(() => 0.5);
    d.asked();
    const asker = { x: 3, z: 0 };
    // Rolling past doesn't count.
    expect(until(d, input({ asker, speed: 8 }), 3)).toBeNull();
    expect(until(d, input({ asker }), 2)).toBe('board');
    d.startTrip(0, 400, 400, 1);
    expect(d.phase).toBe('trip');
    expect(until(d, input({ z: 300 }), 5)).toBeNull();
    // At the door but still going: not yet.
    expect(until(d, input({ z: 400 - LIFT_DROP / 2, speed: 10 }), 1)).toBeNull();
    expect(until(d, input({ z: 400 - LIFT_DROP / 2 }), 1)).toBe('arrived');
    expect(d.phase).toBe('idle');
  });

  it('nobody stops and they give up waving', () => {
    const d = new LiftDuty(() => 0.5);
    d.asked();
    expect(until(d, input({ asker: { x: 40, z: 0 } }), ASK_PATIENCE + 1)).toBe('lapsed');
    d.asked();
    expect(until(d, input({ asker: null }), 1)).toBe('lapsed');
  });

  it('the police, a beating, too slow or out of the car: they get out', () => {
    const trip = () => {
      const d = new LiftDuty(() => 0.5);
      d.startTrip(0, 400, 400, 1);
      return d;
    };
    expect(until(trip(), input({ stars: 2 }), 1)).toBe('bailed');
    expect(until(trip(), input({ health: 0.5 }), 1)).toBe('bailed');
    expect(until(trip(), input({ able: false }), 1)).toBe('left');
    expect(until(trip(), input(), liftTime(400) + 1)).toBe('late');
    // One star they'll sit through.
    expect(until(trip(), input({ stars: 1 }), 5)).toBeNull();
  });
});

import { theCity } from './cityWorld';
import { describe, expect, it } from 'vitest';
import type { Award, ScoreKind } from '../src/systems/score';
import type { GameEvent } from '../src/core/events';
import { GUARD_CYCLE, GUARD_SPRINT, HERO_GAP, guardSprints, heroDue, shopliftChance } from '../src/systems/shoplifting';
import {
  BOLT_LEG,
  CATCH,
  CATCH_AFTER,
  DOGS_TOTAL,
  HANDOVER,
  HEEL_CATCH_UP,
  RUNAWAY_MAX,
  WALK_MAX,
  boltLeg,
  heelSpeed,
  heelSpot,
  stepRunaway,
  straysWanted,
  walkHour,
  walkersWanted,
  type RunawaySense,
  type RunawayState,
} from '../src/systems/dogWalks';
import {
  ABANDON,
  DROP_RANGE,
  LATE_GRACE,
  MOPED_LOST,
  RUINED,
  bump,
  deliveryTime,
  deliveryTip,
  mealRush,
  stepDelivery,
  type DeliveryJob,
  type DeliverySense,
} from '../src/systems/deliveries';
import { DogPack, type DogWorld } from '../src/systems/dogs';
import { STAMPS, StampDetector } from '../src/systems/stamps';
import { random, cityCorner } from './helpers';

describe('shoplifters', () => {
  it('are a daytime thing: the shops hours in full, half either side, next to none at night', () => {
    expect(shopliftChance(12)).toBe(1);
    expect(shopliftChance(8)).toBe(0.5);
    expect(shopliftChance(20)).toBe(0.5);
    expect(shopliftChance(3)).toBeLessThan(0.1);
    expect(shopliftChance(27)).toBe(shopliftChance(3));
  });

  it("the guard runs in bursts, and the hero award isn't spammed", () => {
    expect(guardSprints(0)).toBe(true);
    expect(guardSprints(GUARD_SPRINT + 0.1)).toBe(false);
    expect(guardSprints(GUARD_CYCLE + 0.1)).toBe(true);
    expect(heroDue(100, -Infinity)).toBe(true);
    expect(heroDue(100, 100 - HERO_GAP / 2)).toBe(false);
    expect(heroDue(100, 100 - HERO_GAP)).toBe(true);
  });
});

describe('dog walkers', () => {
  it('walk mornings and evenings, most in the suburbs and by the parks', () => {
    expect(walkHour(8)).toBe(1);
    expect(walkHour(18)).toBe(1);
    expect(walkHour(13)).toBeLessThan(1);
    expect(walkHour(2)).toBeLessThan(0.1);
    expect(walkersWanted('residential', 8, false)).toBe(WALK_MAX);
    expect(walkersWanted('industrial', 8, false)).toBeLessThan(WALK_MAX);
    expect(walkersWanted('industrial', 8, true)).toBe(WALK_MAX);
    expect(walkersWanted('residential', 3, false)).toBe(0);
  });

  it('share the dog cap with the strays', () => {
    expect(straysWanted(2, 0)).toBe(2);
    expect(straysWanted(4, DOGS_TOTAL - 1)).toBe(1);
    expect(straysWanted(4, DOGS_TOTAL)).toBe(0);
  });

  it('keep the dog at heel, beside them and a touch ahead, catching up when it falls back', () => {
    const out = { x: 0, z: 0 };
    // Heading +Z: right is -X.
    heelSpot(0, 0, 0, 1, out);
    expect(out.x).toBeLessThan(0);
    expect(out.z).toBeGreaterThan(0);
    heelSpot(0, 0, 0, -1, out);
    expect(out.x).toBeGreaterThan(0);
    expect(heelSpeed(0.1, 1.4)).toBe(0);
    expect(heelSpeed(3, 1.4)).toBe(HEEL_CATCH_UP);
    expect(heelSpeed(0.5, 1.4)).toBe(1.4);
  });

  it('a bolting dog runs legs of BOLT_LEG m, turned at most 60 degrees', () => {
    const out = { x: 0, z: 0, ux: 0, uz: 0 };
    for (const [r1, r2] of [
      [0, 0],
      [1, 1],
      [0.5, 0.5],
    ]) {
      boltLeg(10, 10, 0, 1, r1, r2, out);
      const len = Math.hypot(out.x - 10, out.z - 10);
      expect(len).toBeGreaterThanOrEqual(BOLT_LEG[0] - 1e-9);
      expect(len).toBeLessThanOrEqual(BOLT_LEG[1] + 1e-9);
      expect(Math.hypot(out.ux, out.uz)).toBeCloseTo(1);
      expect(out.uz).toBeGreaterThanOrEqual(0.5 - 1e-9);
    }
  });

  const sense = (playerToDog = 50, ownerToDog = 20, ownerToPlayer = 50): RunawaySense => ({ playerToDog, ownerToDog, ownerToPlayer });
  const fresh = (): RunawayState => ({ phase: 'bolt', age: 0, bolt: 20, byPlayer: false });

  it('the runaway bolts, then goes loose; caught, it follows; brought to its owner, home by the player', () => {
    const r = fresh();
    expect(stepRunaway(r, 10, sense())).toBe('bolt');
    expect(stepRunaway(r, 11, sense())).toBe('loose');
    expect(stepRunaway(r, 1, sense(CATCH - 0.1))).toBe('follow');
    // Following, the owner far: it keeps following (even past RUNAWAY_MAX).
    expect(stepRunaway(r, RUNAWAY_MAX, sense(1, 30, 30))).toBe('follow');
    expect(stepRunaway(r, 1, sense(1, 2, HANDOVER - 0.1))).toBe('home');
    expect(r.byPlayer).toBe(true);
    expect(stepRunaway(r, 1, sense())).toBe('home');
  });

  it('the owner reaching it first is home, not the player; in a car it goes loose; too long and it is lost', () => {
    const a = fresh();
    // Not while it bolts (it slips at their feet), once it's loose.
    expect(stepRunaway(a, 1, sense(30, 1))).toBe('bolt');
    a.phase = 'loose';
    expect(stepRunaway(a, 1, sense(30, 1))).toBe('home');
    expect(a.byPlayer).toBe(false);
    const b = fresh();
    // Not the moment it slips.
    expect(stepRunaway(b, CATCH_AFTER / 2, sense(1))).toBe('bolt');
    stepRunaway(b, CATCH_AFTER, sense(1));
    expect(b.phase).toBe('follow');
    expect(stepRunaway(b, 1, sense(Infinity))).toBe('loose');
    const c = fresh();
    expect(stepRunaway(c, RUNAWAY_MAX + 1, sense())).toBe('lost');
  });

  it("a led dog walks to its goal at the goal's pace and spots no runners", () => {
    theCity();
    const pack = new DogPack(random(3), { bark: () => {}, yelp: () => {} });
    const a = cityCorner(8, 8, 0);
    const d = pack.add(a.x, a.z, 0);
    d.walked = true;
    d.mode = 'led';
    d.goalX = a.x + 5;
    d.goalZ = a.z;
    d.goalSpeed = 1.5;
    const w: DogWorld = { runners: [{ x: a.x + 3, z: a.z, vx: 6, vz: 0, ref: {} }], cars: [], blocked: () => false };
    for (let i = 0; i < 60; i++) pack.step(1 / 60, w);
    expect(d.mode).toBe('led');
    expect(d.x - a.x).toBeCloseTo(1.5, 1);
    for (let i = 0; i < 60 * 5; i++) pack.step(1 / 60, w);
    expect(Math.abs(d.x - (a.x + 5))).toBeLessThan(0.1);
    expect(d.speed).toBeLessThan(0.1);
  });
});

describe('the delivery rush', () => {
  it('rides at lunch and dinner, easing in and out', () => {
    expect(mealRush(13)).toBe(1);
    expect(mealRush(19.5)).toBe(1);
    expect(mealRush(11.75)).toBeCloseTo(0.5);
    expect(mealRush(16)).toBe(0);
    expect(mealRush(3)).toBe(0);
  });

  it('gives a moped’s time plus a little, and knocks the food about in a crash', () => {
    expect(deliveryTime(0)).toBe(12);
    expect(deliveryTime(270)).toBe(42);
    expect(bump(1, 2)).toBe(1);
    expect(bump(1, 5)).toBeLessThan(1);
    expect(bump(1, 100)).toBeCloseTo(0.55);
    expect(bump(0.1, 100)).toBe(0);
  });

  it('tips taxi-style: further and quicker pays more, times the food; late a token; ruined nothing', () => {
    const quick = deliveryTip(300, 30, 45, 1);
    const slow = deliveryTip(300, 1, 45, 1);
    expect(quick).toBeGreaterThan(slow);
    expect(deliveryTip(400, 30, 56, 1)).toBeGreaterThan(deliveryTip(200, 15, 34, 1));
    expect(deliveryTip(300, 30, 45, 0.5)).toBeLessThan(quick);
    expect(deliveryTip(300, -5, 45, 1)).toBeGreaterThan(0);
    expect(deliveryTip(300, -5, 45, 1)).toBeLessThan(slow);
    expect(deliveryTip(300, 30, 45, RUINED - 0.01)).toBe(0);
  });

  const job = (): DeliveryJob => ({ x: 0, z: 0, dist: 300, total: 45, left: 45, condition: 1, away: 0 });
  const at = (over: Partial<DeliverySense> = {}): DeliverySense => ({ riding: true, toDoor: 100, speed: 10, toMoped: 0, wrecked: false, ...over });

  it("is delivered stopped at the door, or on foot with the moped near; the clock runs", () => {
    const j = job();
    expect(stepDelivery(j, 1, at())).toBe(null);
    expect(j.left).toBe(44);
    expect(stepDelivery(j, 1, at({ toDoor: DROP_RANGE - 1 }))).toBe(null);
    expect(stepDelivery(j, 1, at({ toDoor: DROP_RANGE - 1, speed: 1 }))).toBe('delivered');
    expect(stepDelivery(job(), 1, at({ riding: false, toDoor: 2, toMoped: 10 }))).toBe('delivered');
  });

  it('is cancelled long late, lost when the moped is wrecked, left or too far', () => {
    const late = job();
    expect(stepDelivery(late, 45 + LATE_GRACE - 1, at())).toBe(null);
    expect(stepDelivery(late, 2, at())).toBe('cancelled');
    expect(stepDelivery(job(), 1, at({ wrecked: true }))).toBe('lost');
    const left = job();
    expect(stepDelivery(left, ABANDON - 1, at({ riding: false, toMoped: 10 }))).toBe(null);
    expect(stepDelivery(left, 2, at({ riding: false, toMoped: 10 }))).toBe('lost');
    expect(stepDelivery(job(), 1, at({ riding: false, toMoped: MOPED_LOST + 1 }))).toBe('lost');
  });

  it("knocking a rider off is DINNER'S RUINED", () => {
    expect(STAMPS.dinnersRuined.label).toBe("DINNER'S RUINED");
    const d = new StampDetector();
    const award = (kind: ScoreKind): GameEvent => ({ type: 'award', award: { kind, label: kind, points: 200, multiplier: 1 } as Award });
    expect(d.handle(award('dinnersRuined'), 1)).toBe('dinnersRuined');
  });
});

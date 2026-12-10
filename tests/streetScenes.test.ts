import { describe, expect, it } from 'vitest';
import { RoadGraph, laneEdge, laneOf, type EdgeSpec, type Pose } from '../src/world/roadGraph';
import {
  BIN_GAP,
  BIN_PAIR,
  ConeField,
  KNOCK_SPEED,
  MARCH_COLS,
  MARCH_ROW,
  PARCEL_LIFE,
  PARCEL_VALUE,
  RUBBISH,
  RoadPath,
  SLICKS,
  SLICK_LIFE,
  SLICK_RADIUS,
  ShuttleLights,
  Slicks,
  Parcels,
  WORKS_CLEAR_MAX,
  WORKS_CLEAR_MIN,
  WORKS_GREEN,
  binSpots,
  binTime,
  inCarsWay,
  laneRun,
  lorryStops,
  marchSlot,
  marchTime,
  parcelRush,
  parcelValue,
  plainStreet,
  straightOn,
} from '../src/systems/streetScenes';

/** Four blocks of 16 m two-way street along +x, crossed by side streets at each inner node (the grid City's). */
function avenue(): RoadGraph {
  const nodes = [
    { x: 0, z: 0 },
    { x: 64, z: 0 },
    { x: 128, z: 0 },
    { x: 192, z: 0 },
    { x: 256, z: 0 },
    { x: 64, z: 64 },
    { x: 64, z: -64 },
    { x: 128, z: 64 },
    { x: 128, z: -64 },
    { x: 192, z: 64 },
    { x: 192, z: -64 },
  ];
  const edges: EdgeSpec[] = [
    { a: 0, b: 1, kind: 'street', width: 16 },
    { a: 1, b: 2, kind: 'street', width: 16 },
    { a: 2, b: 3, kind: 'street', width: 16 },
    { a: 3, b: 4, kind: 'street', width: 16 },
    { a: 1, b: 5, kind: 'street', width: 16 },
    { a: 1, b: 6, kind: 'street', width: 16 },
    { a: 2, b: 7, kind: 'street', width: 16 },
    { a: 2, b: 8, kind: 'street', width: 16 },
    { a: 3, b: 9, kind: 'street', width: 16 },
    { a: 3, b: 10, kind: 'street', width: 16 },
  ];
  const g = new RoadGraph(nodes, edges);
  g.cityStreets = true;
  return g;
}

const pose = (): Pose => ({ x: 0, z: 0, tx: 0, tz: 1 });

describe('street scenes: a path down the road', () => {
  it('samples a line, offsets to the right of travel, runs on past its end, and projects back', () => {
    const p = new RoadPath();
    for (let x = 0; x <= 20; x++) p.push(x, 5);
    expect(p.length).toBeCloseTo(20);
    const q = p.at(7.5, 0, pose());
    expect(q.x).toBeCloseTo(7.5);
    expect(q.z).toBeCloseTo(5);
    expect(q.tx).toBeCloseTo(1);
    // Going +x, right is +z (right of travel is (−tz, tx), as right of a heading h is (−cos h, sin h)).
    expect(p.at(7.5, 2, pose()).z).toBeCloseTo(7);
    expect(p.at(25, 0, pose()).x).toBeCloseTo(25);
    expect(p.at(-3, 0, pose()).x).toBeCloseTo(0);
    expect(p.project(12.3, 9, 10)).toBeCloseTo(12.3);
    // A point on top of the last is skipped.
    p.push(20.01, 5);
    expect(p.n).toBe(21);
  });

  it('lays three blocks straight on through the junctions, and knows where they are', () => {
    const g = avenue();
    const lane = laneOf(0, 0);
    expect(plainStreet(g, lane)).toBe(true);
    expect(laneEdge(straightOn(g, lane))).toBe(1);
    const path = new RoadPath();
    expect(laneRun(g, lane, g.laneStart(lane), 3, 0, path)).toBe(3);
    expect(path.lanes.map(laneEdge)).toEqual([0, 1, 2]);
    // Down the right-hand lane of a road along +x: z stays on one side, x climbs.
    const a = path.at(5, 0, pose());
    const b = path.at(path.length - 5, 0, pose());
    expect(b.x).toBeGreaterThan(a.x + 100);
    expect(Math.abs(a.z - b.z)).toBeLessThan(0.01);
    expect(Math.abs(a.z)).toBeCloseTo(g.laneOffset(0), 1);
    // In a junction between blocks, not in a block's middle.
    const mid0 = (path.laneFrom[0] + path.laneTo[0]) / 2;
    expect(path.inJunction(mid0)).toBe(false);
    expect(path.inJunction((path.laneTo[0] + path.laneFrom[1]) / 2)).toBe(true);
    expect(path.laneAt(mid0)).toBe(lane);
    expect(path.laneAt(path.laneFrom[2] + 1)).toBe(path.lanes[2]);
    // At the avenue's end there's nothing straight on: as many blocks as there are.
    expect(laneRun(g, laneOf(2, 0), g.laneStart(laneOf(2, 0)), 5, 0, path)).toBe(2);
  });
});

describe('street scenes: the QUIET PLEASE march', () => {
  it('is a daytime thing in Glass Heights and Cobble Row', () => {
    expect(marchTime(12, 'downtown')).toBe(true);
    expect(marchTime(12, 'oldtown')).toBe(true);
    expect(marchTime(12, 'industrial')).toBe(false);
    expect(marchTime(22, 'downtown')).toBe(false);
  });

  it('walks in rows of three across the lane', () => {
    const s = { back: 0, side: 0 };
    const sides = new Set<number>();
    for (let i = 0; i < MARCH_COLS; i++) {
      marchSlot(i, s);
      expect(s.back).toBe(0);
      sides.add(Math.round(s.side * 100));
    }
    expect(sides.size).toBe(MARCH_COLS);
    marchSlot(MARCH_COLS * 2 + 1, s);
    expect(s.back).toBeCloseTo(2 * MARCH_ROW);
  });

  it('scatters from a car bearing down on them, not one going away, crawling or wide of them', () => {
    expect(inCarsWay(0, 0, 10, 0, 6, 0.5)).toBe(true);
    expect(inCarsWay(0, 0, -10, 0, 6, 0.5)).toBe(false);
    expect(inCarsWay(0, 0, 2, 0, 6, 0.5)).toBe(false);
    expect(inCarsWay(0, 0, 10, 0, 6, 5)).toBe(false);
    expect(inCarsWay(0, 0, 10, 0, 30, 0)).toBe(false);
  });
});

describe('street scenes: roadworks', () => {
  it('takes turns with an all-red between, never both green, and waits for the stretch to clear', () => {
    const l = new ShuttleLights();
    expect(l.go(false)).toBe(true);
    expect(l.go(true)).toBe(false);
    const seen: string[] = [l.phase];
    let blocked = 0;
    for (let t = 0; t < 120; t += 0.1) {
      // The stretch is busy for the first 5 s of each all-red.
      const clear = l.t > 5;
      if (l.step(0.1, clear)) seen.push(l.phase);
      expect(l.go(true) && l.go(false)).toBe(false);
      if (l.phase === 'clearA' || l.phase === 'clearB') blocked += 0.1;
    }
    expect(seen.slice(0, 5)).toEqual(['openGo', 'clearB', 'closedGo', 'clearA', 'openGo']);
    expect(blocked).toBeGreaterThan(0);
    // An all-red never outlasts its cap; a clear stretch lets it go after the minimum.
    const m = new ShuttleLights();
    for (let t = 0; t < WORKS_GREEN[1] + 0.05; t += 0.1) m.step(0.1, false);
    expect(m.phase).toBe('clearB');
    let held = 0;
    while (m.phase === 'clearB') {
      m.step(0.1, false);
      held += 0.1;
    }
    expect(held).toBeCloseTo(WORKS_CLEAR_MAX, 0);
    for (let t = 0; t < WORKS_GREEN[0] + 0.05; t += 0.1) m.step(0.1, true);
    held = 0;
    while (m.phase === 'clearA') {
      m.step(0.1, true);
      held += 0.1;
    }
    expect(held).toBeCloseTo(WORKS_CLEAR_MIN, 0);
  });

  it('sends cones flying from a car going through, and they come to rest on their sides', () => {
    const f = new ConeField(8);
    for (let i = 0; i < 6; i++) f.add(i * 2.5, 0, 0, i % 2 === 1);
    let r = 0.37;
    const rand = () => (r = (r * 9301 + 49297) % 233280 / 233280);
    expect(f.hit(0, 0, 1, KNOCK_SPEED * 0.5, 0, rand)).toBe(0);
    expect(f.hit(2.5, 0.2, 1, 14, 0, rand)).toBe(1);
    expect(f.hit(2.5, 0.2, 1, 14, 0, rand)).toBe(0);
    expect(f.knockedCount()).toBe(1);
    const c = f.cones[1];
    for (let t = 0; t < 6; t += 1 / 60) f.step(1 / 60);
    expect(c.y).toBe(0);
    expect(c.tip).toBe(1);
    expect(c.x).toBeGreaterThan(c.x0 + 2);
    expect(Math.hypot(c.vx, c.vz)).toBeLessThan(0.2);
    // The others never moved.
    expect(f.cones[0].x).toBe(0);
  });
});

describe('street scenes: bin day', () => {
  it('is an early morning thing among the houses', () => {
    expect(binTime(7, 'residential')).toBe(true);
    expect(binTime(7, 'downtown')).toBe(false);
    expect(binTime(15, 'residential')).toBe(false);
  });

  it('puts the bins out along the kerb clear of the junctions, and the lorry stops for each pair', () => {
    const g = avenue();
    const path = new RoadPath();
    laneRun(g, laneOf(0, 0), g.laneStart(laneOf(0, 0)) + 2, 2, 0, path);
    let k = 0;
    const rand = () => ((k = (k + 0.618) % 1));
    const bins: number[] = [];
    expect(binSpots(path, 9, 3, rand, bins)).toBeGreaterThan(4);
    for (let i = 0; i < bins.length; i++) {
      expect(path.inJunction(bins[i], -3)).toBe(false);
      if (i > 0) expect(bins[i] - bins[i - 1]).toBeGreaterThanOrEqual(BIN_GAP[0] - 1e-6);
    }
    const stops: number[] = [];
    const of: number[] = [];
    lorryStops(bins, stops, of);
    expect(of).toHaveLength(bins.length);
    for (let i = 0; i < bins.length; i++) {
      // Every bin's stop is close to it, and in order.
      expect(Math.abs(stops[of[i]] - bins[i])).toBeLessThanOrEqual(BIN_PAIR / 2 + 1e-6);
      if (i > 0) expect(of[i]).toBeGreaterThanOrEqual(of[i - 1]);
    }
    // Never more than two to a stop; two far apart get a stop each.
    for (let s = 0; s < stops.length; s++) expect(of.filter((x) => x === s).length).toBeLessThanOrEqual(2);
    lorryStops([10, 18, 40, 47, 70], stops, of);
    expect(stops).toEqual([14, 43.5, 70]);
    expect(of).toEqual([0, 0, 1, 1, 2]);
    lorryStops([10, 30], stops, of);
    expect(of).toEqual([0, 1]);
  });
});

describe('street scenes: the tipper', () => {
  it('leaves piles that lose a car its grip, the oldest going when there are too many, each lying a while', () => {
    const s = new Slicks();
    s.drop(0, 0, 0);
    expect(s.at(SLICK_RADIUS * 0.8, 0)).not.toBeNull();
    expect(s.at(SLICK_RADIUS * 1.2, 0)).toBeNull();
    expect(s.gripAt(0, 0)).toBe(RUBBISH);
    expect(s.gripAt(50, 0)).toBeNull();
    expect(RUBBISH.grip).toBeLessThan(0.5);
    for (let i = 1; i <= SLICKS; i++) {
      s.step(1);
      s.drop(i * 20, 0, 0);
    }
    // The first pile (the oldest) made way.
    expect(s.at(0, 0)).toBeNull();
    expect(s.at(20, 0)).not.toBeNull();
    s.step(SLICK_LIFE);
    expect(s.list.every((q) => !q.live)).toBe(true);
    expect(s.count).toBe(SLICKS + 1);
  });
});

describe('street scenes: the parcel vans', () => {
  it('come out by day, busiest late morning and late afternoon', () => {
    expect(parcelRush(3)).toBe(0);
    expect(parcelRush(22)).toBe(0);
    expect(parcelRush(11.5)).toBe(1);
    expect(parcelRush(17)).toBe(1);
    expect(parcelRush(14.2)).toBeLessThan(parcelRush(11.5));
    expect(parcelRush(14.2)).toBeGreaterThan(0);
  });

  it('leave parcels that can be picked up, lie a while and are worth a little', () => {
    const p = new Parcels(3);
    const a = p.drop(1, 1, 0, true);
    expect(a.stacked).toBe(true);
    expect(p.near(1.5, 1.2)).toBe(a);
    expect(p.near(4, 4)).toBeNull();
    p.drop(10, 0, 0);
    p.drop(20, 0, 0);
    p.step(1);
    // Full: the oldest goes.
    p.drop(30, 0, 0);
    expect(p.list.filter((q) => q.live)).toHaveLength(3);
    p.step(PARCEL_LIFE);
    expect(p.near(30, 0)).toBeNull();
    expect(parcelValue(0)).toBe(PARCEL_VALUE[0]);
    expect(parcelValue(0.9999)).toBe(PARCEL_VALUE[1]);
  });
});

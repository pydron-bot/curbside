import { describe, expect, it } from 'vitest';
import { RoadGraph, laneOf, sampleCurve, type Pose, type RoadHit } from '../src/world/roadGraph';

const pose = (): Pose => ({ x: 0, z: 0, tx: 0, tz: 1 });
const hit = (): RoadHit => ({ edge: 0, s: 0, lateral: 0, dist: 0, node: -1 });

/** A plus-shaped junction at the origin with arms 100 m long, plus one curved arm. */
function cross(): RoadGraph {
  return new RoadGraph(
    [
      { x: 0, z: 0, signal: true },
      { x: 0, z: -100 }, // N
      { x: 100, z: 0 }, // E
      { x: 0, z: 100 }, // S
      { x: -100, z: 0 }, // W
    ],
    [
      { a: 0, b: 1, kind: 'street', width: 12 },
      { a: 0, b: 2, kind: 'street', width: 12 },
      { a: 0, b: 3, kind: 'street', width: 12 },
      { a: 0, b: 4, kind: 'boulevard', width: 20, median: 4, via: [{ x: -50, z: 15 }] },
    ],
  );
}

describe('sampleCurve', () => {
  it('passes through every control point and keeps the spacing', () => {
    const pts = [
      { x: 0, z: 0 },
      { x: 30, z: 10 },
      { x: 60, z: -5 },
    ];
    const s = sampleCurve(pts, 2);
    expect(s[0]).toBe(0);
    expect(s[s.length - 2]).toBeCloseTo(60);
    expect(s[s.length - 1]).toBeCloseTo(-5);
    let foundMid = false;
    for (let i = 0; i < s.length; i += 2) if (Math.abs(s[i] - 30) < 1e-6 && Math.abs(s[i + 1] - 10) < 1e-6) foundMid = true;
    expect(foundMid).toBe(true);
    for (let i = 2; i < s.length; i += 2) {
      const d = Math.hypot(s[i] - s[i - 2], s[i + 1] - s[i - 1]);
      expect(d).toBeLessThan(3);
      expect(d).toBeGreaterThan(0.5);
    }
  });
});

describe('RoadGraph', () => {
  it('measures edges and sizes junctions from their widest road', () => {
    const g = cross();
    expect(g.edges[0].length).toBeCloseTo(100, 3);
    expect(g.edges[3].length).toBeGreaterThan(100);
    expect(g.nodes[0].radius).toBe(12);
    expect(g.nodes[1].radius).toBe(0);
  });

  it('puts lanes on the right of travel', () => {
    const g = cross();
    const p = pose();
    // Edge 0 runs from the origin north; travelling north, the right is east (+x).
    g.lanePose(laneOf(0, 0), 50, g.laneOffset(0), p);
    expect(p.x).toBeCloseTo(3);
    expect(p.z).toBeCloseTo(-50);
    expect(p.tz).toBeCloseTo(-1);
    // Back the other way (south), the right is west.
    g.lanePose(laneOf(0, 1), 50, g.laneOffset(0), p);
    expect(p.x).toBeCloseTo(-3);
    expect(p.z).toBeCloseTo(-50);
    expect(p.tz).toBeCloseTo(1);
  });

  it('keeps lanes clear of the median', () => {
    const g = cross();
    expect(g.laneOffset(3)).toBeCloseTo(2 + 4);
  });

  it('names turns by angle', () => {
    const g = cross();
    const fromSouth = laneOf(2, 1); // S → origin, heading north
    expect(g.turnKind(fromSouth, laneOf(0, 0))).toBe('straight');
    expect(g.turnKind(fromSouth, laneOf(1, 0))).toBe('right');
    expect(g.turnKind(fromSouth, laneOf(3, 0))).toBe('left');
    expect(g.turnKind(fromSouth, laneOf(2, 0))).toBe('uturn');
  });

  it('turn paths start and end on the lanes and bend smoothly', () => {
    const g = cross();
    const from = laneOf(2, 1);
    const to = laneOf(1, 0);
    const a = g.turnPose(from, to, 0, pose());
    const b = g.turnPose(from, to, 1, pose());
    const lane0 = g.lanePose(from, g.laneEnd(from), g.laneOffset(2), pose());
    const lane1 = g.lanePose(to, g.laneStart(to), g.laneOffset(1), pose());
    expect(a.x).toBeCloseTo(lane0.x);
    expect(a.z).toBeCloseTo(lane0.z);
    expect(b.x).toBeCloseTo(lane1.x);
    expect(b.z).toBeCloseTo(lane1.z);
    expect(a.tz).toBeCloseTo(-1, 1);
    expect(b.tx).toBeCloseTo(1, 1);
  });

  it('finds the nearest road and which side of it a point is', () => {
    const g = cross();
    const h = g.nearest(5, -60, 20, hit())!;
    expect(h.edge).toBe(0);
    expect(h.s).toBeCloseTo(60, 0);
    expect(h.lateral).toBeCloseTo(5, 1);
    expect(h.node).toBe(-1);
    expect(g.nearest(3, 3, 20, hit())!.node).toBe(0);
    expect(g.nearest(60, 60, 20, hit())).toBeNull();
    expect(g.onRoad(5, -60)).toBe(true);
    expect(g.onRoad(7, -60)).toBe(false);
  });

  it('routes toward a goal and wanders mostly straight on', () => {
    const g = cross();
    const fromSouth = laneOf(2, 1);
    expect(g.stepToward(fromSouth, 2)).toBe(laneOf(1, 0));
    expect(g.stepToward(fromSouth, 4)).toBe(laneOf(3, 0));
    // A dead end turns round.
    expect(g.stepToward(laneOf(0, 0), 3)).toBe(laneOf(0, 1));
    let straight = 0;
    let r = 0.123;
    const rand = () => (r = (r * 9301 + 49297) % 233280) / 233280;
    for (let i = 0; i < 1000; i++) if (g.chooseNext(fromSouth, rand) === laneOf(0, 0)) straight++;
    expect(straight).toBeGreaterThan(500);
    expect(straight).toBeLessThan(700);
  });

  it('a lost driver takes any turn but the right one, and turns round only at a dead end', () => {
    const g = cross();
    const fromSouth = laneOf(2, 1);
    const seen = new Set<number>();
    let r = 0.321;
    const rand = () => (r = (r * 9301 + 49297) % 233280) / 233280;
    for (let i = 0; i < 200; i++) seen.add(g.stepAway(fromSouth, 2, rand));
    expect([...seen].sort()).toEqual([laneOf(0, 0), laneOf(3, 0)].sort());
    expect(g.stepAway(laneOf(0, 0), 3, rand)).toBe(laneOf(0, 1));
  });
});

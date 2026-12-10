import { theCity } from './cityWorld';
import { describe, expect, it } from 'vitest';
import {
  CHECKPOINT_RADIUS,
  GIVE_UP_FACTOR,
  MEDAL_FACTORS,
  RACES,
  RACE_COUNTDOWN,
  RaceRun,
  courseCorners,
  courseLength,
  devTime,
  formatRaceTime,
  raceMedal,
} from '../src/game/modes/races';
import { BLOCK_SIZE, HALF_EXTENT } from '../src/world/city';

const city = theCity();
const MAX_NODE = HALF_EXTENT / BLOCK_SIZE;
/** A point's crossing on the grid (the City's checkpoints are on them), or null between. */
const crossing = ([x, z]: readonly [number, number]): [number, number] | null => {
  const ix = x / BLOCK_SIZE;
  const iz = z / BLOCK_SIZE;
  return Number.isInteger(ix) && Number.isInteger(iz) && Math.abs(ix) <= MAX_NODE && Math.abs(iz) <= MAX_NODE ? [ix, iz] : null;
};

describe('races: courses', () => {
  it('six City courses of 8–12 crossings, every leg along one road, measured by it', () => {
    expect(RACES).toHaveLength(6);
    expect(new Set(RACES.map((r) => r.id)).size).toBe(6);
    for (const r of RACES) {
      expect(r.points.length, r.id).toBeGreaterThanOrEqual(8);
      expect(r.points.length, r.id).toBeLessThanOrEqual(12);
      const nodes = r.points.map(crossing);
      expect(nodes.every((n) => n !== null), r.id).toBe(true);
      for (let i = 1; i < nodes.length; i++) {
        const [a, b] = [nodes[i - 1]!, nodes[i]!];
        // One axis changes, the other doesn't: along one road, never standing still.
        expect((a[0] === b[0]) !== (a[1] === b[1]), `${r.id} leg ${i}`).toBe(true);
        expect(r.legs[i - 1]).toBeCloseTo(Math.hypot(r.points[i][0] - r.points[i - 1][0], r.points[i][1] - r.points[i - 1][1]), 6);
      }
      expect(r.headings).toHaveLength(r.points.length);
    }
  });

  it('length, corners and a developer time to race against', () => {
    const r = RACES.find((c) => c.id === 'race-ring')!;
    expect(courseLength(r)).toBe(32 * 64);
    expect(courseCorners(r)).toBe(2);
    for (const c of RACES) {
      expect(devTime(c)).toBeGreaterThan(20);
      expect(devTime(c)).toBeLessThan(120);
    }
  });

  it('the start grid is on the road, facing the first checkpoint', () => {
    for (const r of RACES) {
      const g = r.start;
      const blocked = city.obstacles.some((o) => g.x > o.minX - 2 && g.x < o.maxX + 2 && g.z > o.minZ - 2 && g.z < o.maxZ + 2);
      expect(blocked, r.id).toBe(false);
      const [a, b] = r.points;
      const toward = Math.atan2(b[0] - a[0], b[1] - a[1]);
      expect(Math.cos(g.heading - toward), r.id).toBeCloseTo(1, 5);
      expect(r.headings[0]).toBeCloseTo(g.heading, 6);
    }
  });
});

describe('races: a run', () => {
  const def = RACES[0];

  it('a faster car taken mid-race tightens the dev time; a slower one never loosens it', () => {
    const run = new RaceRun(def, 1.81);
    expect(run.dev).toBe(devTime(def, 1.81));
    run.takeCar(1);
    expect(run.dev).toBe(devTime(def));
    run.takeCar(1.5);
    expect(run.dev).toBe(devTime(def));
  });

  it('waits for the 3-2-1, then takes the checkpoints in order and finishes', () => {
    const run = new RaceRun(def);
    expect(run.step(0.5, def.points[1][0], def.points[1][1])).toBeNull();
    run.step(RACE_COUNTDOWN, 0, 0);
    expect(run.phase).toBe('live');
    // The wrong checkpoint doesn't count.
    expect(run.step(0.1, def.points[2][0], def.points[2][1])).toBeNull();
    for (let i = 1; i < def.points.length - 1; i++) {
      expect(run.step(1, def.points[i][0] + CHECKPOINT_RADIUS - 1, def.points[i][1])).toBe('checkpoint');
      expect(run.passed).toBe(i);
    }
    const last = def.points[def.points.length - 1];
    expect(run.step(1, last[0], last[1])).toBe('finish');
    expect(run.phase).toBe('finished');
    expect(run.time).toBeCloseTo(0.1 + (def.points.length - 1), 5);
  });

  it('gives up when hopelessly slow', () => {
    const run = new RaceRun(def);
    run.step(RACE_COUNTDOWN + 0.01, 0, 0);
    expect(run.step(run.dev * GIVE_UP_FACTOR + 1, 9999, 9999)).toBe('timeout');
    expect(run.phase).toBe('failed');
  });

  it('medals against the developer time', () => {
    const dev = 60;
    expect(raceMedal(dev * MEDAL_FACTORS.gold, dev)).toBe('gold');
    expect(raceMedal(dev * MEDAL_FACTORS.silver, dev)).toBe('silver');
    expect(raceMedal(dev * MEDAL_FACTORS.bronze, dev)).toBe('bronze');
    expect(raceMedal(dev * MEDAL_FACTORS.bronze + 0.1, dev)).toBeNull();
  });

  it('formats times as m:ss.t', () => {
    expect(formatRaceTime(0)).toBe('0:00.0');
    expect(formatRaceTime(62.37)).toBe('1:02.3');
    expect(formatRaceTime(9.99)).toBe('0:09.9');
  });
});

import { describe, expect, it } from 'vitest';
import { generateLowKey } from '../src/world/lowKey';
import { placePowerLines } from '../src/world/islandPower';

describe("Low Key's power lines", () => {
  const island = generateLowKey(1337);
  const p = placePowerLines(island, () => true);

  it('stand poles down the streets, off the road, wired to their neighbours', () => {
    expect(p.poles.length).toBeGreaterThan(30);
    expect(p.spans.length).toBeGreaterThan(p.poles.length / 2);
    for (const q of p.poles) expect(island.graph.onRoad(q.x, q.z)).toBe(false);
    for (const [i, j] of p.spans) expect(Math.hypot(p.poles[i].x - p.poles[j].x, p.poles[i].z - p.poles[j].z)).toBeLessThan(52);
    expect(p.solids.length).toBe(p.poles.length);
  });

  it('leave a gap where a pole would stand in the way, and don\'t wire across it', () => {
    let n = 0;
    const q = placePowerLines(island, () => n++ % 5 !== 2);
    expect(q.poles.length).toBeLessThan(p.poles.length);
    expect(q.spans.length).toBeLessThan(p.spans.length);
  });
});

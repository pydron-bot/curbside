import { lowKeyIsland } from '../src/world/shippedMaps';
import { describe, expect, it } from 'vitest';
import { advanceWalk, buildWalks, faceAlong, fleeWalk, nearestWalk, walkOnward, walkSpot, walkTarget } from '../src/systems/sidewalks';
import { bakeIslandField } from '../src/world/islandField';
import { islandWater } from '../src/world/islandWater';
import { SIDEWALK_W } from '../src/world/lowKey';
import { mulberry32 } from '../src/world/random';

describe("Low Key's sidewalks", () => {
  const island = lowKeyIsland();
  const g = island.graph;
  const water = islandWater(island, bakeIslandField(island.coast, island.beach, island.bounds));
  const w = buildWalks(g, SIDEWALK_W / 2, (x, z) => water.wet(x, z));
  const b0 = island.bounds;

  it('run down both sides of the roads, off the carriageway, on dry land', () => {
    expect(w.walks.length).toBeGreaterThan(g.edges.length);
    for (const k of w.walks) {
      for (let i = 0; i < k.xs.length; i++) {
        expect(water.wet(k.xs[i], k.zs[i])).toBe(false);
        const h = g.nearest(k.xs[i], k.zs[i], 30, { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 })!;
        // Beside the road it was built along (or a junction's), not in it.
        if (h.node < 0) expect(h.dist).toBeGreaterThan(g.edges[h.edge].width / 2 - 0.5);
      }
    }
  });

  it('take a walker on round the town for ten minutes without getting stuck', () => {
    const rand = mulberry32(5);
    const p = nearestWalk(w, island.spawn.x, island.spawn.z, 60, rand, { walk: 0, i: 0, dir: 1 })!;
    expect(p).not.toBeNull();
    const at = { x: 0, z: 0 };
    let x = w.walks[p.walk].xs[p.i], z = w.walks[p.walk].zs[p.i];
    let crossings = 0;
    let longest = 0;
    const seen = new Set<number>();
    // 1.4 m/s for 10 minutes.
    for (let t = 0; t < 600; t += 0.1) {
      walkTarget(w, p, at);
      const dx = at.x - x, dz = at.z - z, d = Math.hypot(dx, dz);
      if (d < 0.8) {
        if (advanceWalk(w, p, rand)) {
          crossings++;
          walkTarget(w, p, at);
          longest = Math.max(longest, Math.hypot(at.x - x, at.z - z));
        }
        seen.add(p.walk);
        continue;
      }
      const step = Math.min(d, 0.14);
      x += (dx / d) * step;
      z += (dz / d) * step;
    }
    expect(crossings).toBeGreaterThan(3);
    expect(seen.size).toBeGreaterThan(6);
    // A crossing is a step over a road at a junction, not a trek across town.
    expect(longest).toBeLessThan(50);
  });

  it('face a walker along the way they look', () => {
    const p = { walk: 0, i: 3, dir: 1 as 1 | -1 };
    const k = w.walks[0];
    const h = Math.atan2(k.xs[4] - k.xs[2], k.zs[4] - k.zs[2]);
    faceAlong(w, p, h);
    expect(p.dir).toBe(1);
    faceAlong(w, p, h + Math.PI);
    expect(p.dir).toBe(-1);
  });

  it('give pigeons a spot on a sidewalk, never out at sea', () => {
    const rand = mulberry32(9);
    const b = island.bounds;
    let found = 0;
    for (let n = 0; n < 400; n++) {
      const x = b.minX + rand() * (b.maxX - b.minX);
      const z = b.minZ + rand() * (b.maxZ - b.minZ);
      const spot = walkSpot(w, x, z, 40);
      if (!spot) continue;
      found++;
      expect(Math.hypot(spot.x - x, spot.z - z)).toBeLessThanOrEqual(40);
      expect(water.wet(spot.x, spot.z)).toBe(false);
    }
    expect(found).toBeGreaterThan(20);
    // Far out to sea: no sidewalk in reach.
    expect(walkSpot(w, b.minX - 200, b.minZ - 200, 40)).toBeNull();
  });

  it('send a runner along the sidewalk away from whoever they run from, over the roads, never doubling back to them', () => {
    const rand = mulberry32(3);
    const k = w.walks[4];
    const mid = k.xs.length >> 1;
    const x0 = k.xs[mid], z0 = k.zs[mid];
    // The player stands a little way along the sidewalk one way...
    const fx = k.xs[mid - 1], fz = k.zs[mid - 1];
    const p = fleeWalk(w, x0, z0, fx, fz, 30, { walk: 0, i: 0, dir: 1 })!;
    expect(p).not.toBeNull();
    const at = { x: 0, z: 0 };
    walkTarget(w, p, at);
    // ...so the first point is ahead, the other way.
    expect(Math.hypot(at.x - fx, at.z - fz)).toBeGreaterThan(Math.hypot(x0 - fx, z0 - fz));
    // Running (5 m/s) for 20 s gets well away, and every step is on toward the next point.
    let x = x0, z = z0, changes = 0;
    for (let t = 0; t < 20; t += 0.1) {
      const was = p.walk;
      walkOnward(w, p, x, z, 1.2, rand, at);
      if (p.walk !== was) changes++;
      const d = Math.hypot(at.x - x, at.z - z) || 1;
      const step = Math.min(d, 0.5);
      x += ((at.x - x) / d) * step;
      z += ((at.z - z) / d) * step;
    }
    expect(Math.hypot(x - fx, z - fz)).toBeGreaterThan(40);
    expect(changes).toBeGreaterThan(0);
    expect(fleeWalk(w, b0.minX - 300, b0.minZ - 300, 0, 0, 30, { walk: 0, i: 0, dir: 1 })).toBeNull();
  });
});

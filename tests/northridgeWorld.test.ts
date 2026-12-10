import { describe, expect, it } from 'vitest';
import { buildIslandWorld } from '../src/world/islandWorld';
import { shippedMap } from '../src/world/shippedMaps';
import { reliefHeight, reliefInside } from '../src/world/relief';
import { RURAL, ruralAt } from '../src/world/islandField';
import { FOREST_KINDS, TrunkGrid, forestCounts, scatterForest } from '../src/world/forest';
import { StaticGrid, type Contact } from '../src/world/collision';
import type { RoadHit } from '../src/world/roadGraph';

// Northridge's world (docs/systems/northridge.md): the mountain ring, the country grounds and the forest.
const world = buildIslandWorld(shippedMap('northridge')!);

describe('Northridge relief', () => {
  const r = world.relief!;
  it('rings the valley, low in the town and high past the foot', () => {
    expect(r).not.toBeNull();
    expect(reliefInside(r, 0, 60)).toBeLessThan(0);
    expect(reliefHeight(r, 0, 60)).toBe(0);
    // Well into the west ring.
    expect(reliefInside(r, -1000, 0)).toBeGreaterThan(20);
    expect(reliefHeight(r, -1000, 0)).toBeGreaterThan(5);
    expect(reliefHeight(r, -1040, 0)).toBeGreaterThan(reliefHeight(r, -1000, 0));
    let top = 0;
    for (let i = 0; i < r.height.length; i++) top = Math.max(top, r.height[i]);
    expect(top).toBeLessThanOrEqual(96);
  });

  it('walls its foot (solid) and cuts the gorge below the ground', () => {
    expect(r.walls.length).toBeGreaterThan(500);
    for (const w of r.walls.slice(0, 50)) expect(world.island.obstacles).toContain(w);
    // The gorge, east of the bridge.
    expect(reliefHeight(r, 300, -762)).toBeLessThan(-5);
  });
});

describe('Northridge country ground', () => {
  it('gives every lot over the forest a lawn, and the roads a verge', () => {
    let lawns = 0;
    for (const l of world.island.lots) if (ruralAt(world.field, l.x, l.z) === RURAL.lawn) lawns++;
    expect(lawns / world.island.lots.length).toBeGreaterThan(0.6);
    const E = world.island.graph.edges.find((e) => e.kind === 'gravel')!;
    const i = E.xs.length >> 1;
    const code = ruralAt(world.field, E.xs[i] + E.width / 2 + 2, E.zs[i]);
    expect(code === RURAL.forest || code === RURAL.woods).toBe(false);
  });
});

describe('Northridge forest', () => {
  const f = world.forest!;
  it('scatters tens of thousands, under the scatter capacity', () => {
    const c = forestCounts(f);
    expect(f.trees.count).toBeGreaterThan(12000);
    expect(f.trees.count).toBeLessThan(f.trees.x.length);
    expect(f.under.count).toBeLessThan(f.under.x.length);
    expect(c.fir_stand).toBeGreaterThan(3000);
    expect(c.aspen).toBeGreaterThan(100);
    expect(f.trunks.count).toBeGreaterThan(f.trees.count);
  });

  it('keeps clear of the roads and the lots', () => {
    const hit: RoadHit = { edge: -1, s: 0, lateral: 0, dist: 0, node: -1 };
    const g = world.island.graph;
    const stand = FOREST_KINDS.indexOf('fir_stand');
    for (let i = 0; i < f.trees.count; i += 7) {
      const x = f.trees.x[i], z = f.trees.z[i];
      if (reliefInside(world.relief!, x, z) > -3) continue; // the slopes' trees stand above the walls
      const h = g.nearest(x, z, 30, hit);
      if (h && h.node < 0) {
        const clear = h.dist - g.edges[h.edge].width / 2;
        expect(clear, `tree ${i} at ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeGreaterThan(f.trees.kind[i] === stand ? 6 : 4.5);
      }
    }
    for (const l of world.island.lots) {
      const c = Math.cos(l.rot), s = Math.sin(l.rot);
      for (let i = 0; i < f.trees.count; i++) {
        const dx = f.trees.x[i] - l.x, dz = f.trees.z[i] - l.z;
        if (dx * dx + dz * dz > 900) continue;
        const inside = Math.abs(dx * c - dz * s) < l.w / 2 && Math.abs(dx * s + dz * c) < l.d / 2;
        expect(inside).toBe(false);
      }
    }
  });

  it('is the same from the same seed, and an edit in one corner leaves the rest', () => {
    const again = scatterForest(world.island, world.field, world.relief, world.island.seed);
    expect(again).not.toBeNull();
    const far = world.island.lots.filter((l) => l.x > 400 && l.z > 400);
    expect(far.length).toBeGreaterThan(0);
    const edited = { ...world.island, lots: world.island.lots.filter((l) => !far.includes(l)) };
    const b = scatterForest(edited, world.field, world.relief, world.island.seed)!;
    const westOf = (s: typeof f.trees) => {
      const out: string[] = [];
      for (let i = 0; i < s.count; i++) if (s.x[i] < 0) out.push(`${s.x[i]},${s.z[i]},${s.kind[i]}`);
      return out.join(';');
    };
    expect(b.trees.count).toBeGreaterThan(again!.trees.count);
    expect(westOf(b.trees)).toBe(westOf(again!.trees));
  });
});

describe('TrunkGrid', () => {
  const b = { minX: -50, minZ: -50, maxX: 50, maxZ: 50 };
  const g = new TrunkGrid(Float32Array.of(0, 20, 15.9), Float32Array.of(0, 0, 16.1), Float32Array.of(0.4, 2, 0.4), b);
  it('finds the circles a circle touches, across cell edges', () => {
    expect(g.touches(1, 0, 0.7)).toBe(true);
    expect(g.touches(1.2, 0, 0.7)).toBe(false);
    expect(g.touches(16.3, 16.3, 0.3)).toBe(true);
    expect(g.touches(-49, -49, 1)).toBe(false);
  });

  it('pushes a circle out and reports the deepest contact', () => {
    const pos = { x: 18.5, z: 0.2 };
    const out: Contact = { nx: 0, nz: 0, depth: 0 };
    expect(g.resolveCircle(pos, 1, out)).toBe(true);
    expect(Math.hypot(pos.x - 20, pos.z)).toBeCloseTo(3, 4);
    expect(out.nx).toBeLessThan(-0.9);
    expect(out.depth).toBeCloseTo(3 - Math.hypot(1.5, 0.2), 4);
  });

  it('stops a body in the collision grid alongside its boxes', () => {
    const grid = new StaticGrid([{ minX: 30, maxX: 32, minZ: -1, maxZ: 1 }]);
    grid.circles = g;
    expect(grid.touches(0.8, 0, 0.5)).toBe(true);
    const pos = { x: 0.5, z: 0 };
    const c = grid.resolveCircle(pos, 0.5);
    expect(c?.nx).toBeCloseTo(1, 4);
    expect(pos.x).toBeCloseTo(0.9, 4);
    expect(grid.resolveCircle({ x: 29.6, z: 0 }, 0.5)?.nx).toBeCloseTo(-1, 4);
  });
});

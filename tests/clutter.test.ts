import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STREET_FAMILY, TREE_FAMILY } from '../src/render/worldProps';
import { CLUTTER_KINDS } from '../src/world/islandClutter';
import { COUNTRY_LANDMARK_KINDS } from '../src/world/countryProps';
import { buildIslandWorld } from '../src/world/islandWorld';
import { cityWorld } from './cityWorld';
import { lowKeyMap } from '../src/world/shippedMaps';
import { STREET_PROP_KINDS, type StreetProp } from '../src/world/streetProps';

/** Root names in a GLB (its JSON chunk). */
function glbRoots(file: string): Set<string> {
  const buf = readFileSync(file);
  const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
  return new Set(json.scenes[0].nodes.map((i: number) => json.nodes[i].name));
}

const count = (props: readonly StreetProp[]) => {
  const n: Record<string, number> = {};
  for (const p of props) n[p.kind] = (n[p.kind] ?? 0) + 1;
  return n;
};

describe('the lived-in clutter', () => {
  it('has a model and a family to draw in for every kind (a kind left out of the families never shows)', () => {
    const roots = glbRoots('public/assets/props.glb');
    for (const kind of CLUTTER_KINDS) expect(roots.has(kind), kind).toBe(true);
    // Northridge's big pieces draw with the landmarks (world/countryProps.ts), and so do a map's own ramps (islandExtras.ts).
    const drawn = new Set<string>([...STREET_FAMILY, ...TREE_FAMILY, 'streetlamp', ...COUNTRY_LANDMARK_KINDS, 'ramp', 'kicker']);
    for (const kind of STREET_PROP_KINDS) expect(drawn.has(kind), kind).toBe(true);
  });

  describe('on the City (its map file)', () => {
    const world = cityWorld();
    const clutter = world.dressing.street.props.filter((p) => CLUTTER_KINDS.has(p.kind));

    it('signs the junctions and litters the streets, out of the buildings and off the roads', () => {
      const n = count(clutter);
      expect(n.stop_sign ?? 0).toBeGreaterThan(50);
      for (const kind of ['trash_bags', 'loose_litter']) expect(n[kind] ?? 0, kind).toBeGreaterThan(0);
      const bad: string[] = [];
      for (const p of clutter) {
        if (world.city.obstacles.some((o) => p.x > o.minX && p.x < o.maxX && p.z > o.minZ && p.z < o.maxZ)) bad.push(`${p.kind} at ${p.x}, ${p.z} in a building`);
        const h = world.island.graph.nearest(p.x, p.z, 20, { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 });
        if (h && h.node < 0 && Math.abs(h.lateral) < world.island.graph.edges[h.edge].width / 2) bad.push(`${p.kind} at ${p.x}, ${p.z} on a road`);
      }
      expect(bad).toEqual([]);
    });
  });

  describe('on Low Key', () => {
    const world = buildIslandWorld(lowKeyMap());
    const clutter = world.island.props.filter((p) => CLUTTER_KINDS.has(p.kind));

    it('dresses the yards, shops, marina, beach and verges, the same every game', () => {
      const n = count(clutter);
      for (const kind of ['palmetto', 'agave', 'shrub', 'potted_plant', 'lawn_flamingo', 'lawn_chairs', 'bicycle', 'trash_bags', 'pallets', 'lobster_traps', 'cooler', 'kayak', 'surfboards']) {
        expect(n[kind] ?? 0, kind).toBeGreaterThan(0);
      }
      expect(buildIslandWorld(lowKeyMap()).island.props.filter((p) => CLUTTER_KINDS.has(p.kind))).toEqual(clutter);
    });

    it('keeps it dry, out of the buildings and off the roads', () => {
      const { water, city } = world;
      const bad: string[] = [];
      for (const p of clutter) {
        if (water.wet(p.x, p.z)) bad.push(`${p.kind} at ${p.x}, ${p.z} in the water`);
        for (const o of city.obstacles) {
          const b = o.obb;
          if (!b || p.x < o.minX || p.x > o.maxX || p.z < o.minZ || p.z > o.maxZ) continue;
          const s = Math.sin(b.rot);
          const c = Math.cos(b.rot);
          const dx = p.x - b.cx;
          const dz = p.z - b.cz;
          if (Math.abs(dx * c - dz * s) < b.hx && Math.abs(dx * s + dz * c) < b.hz) bad.push(`${p.kind} at ${p.x}, ${p.z} in a building`);
        }
      }
      // Off every carriageway, along each road's own line (they curve).
      for (const e of world.island.graph.edges) {
        for (let i = 0; i + 1 < e.xs.length; i++) {
          const ax = e.xs[i];
          const az = e.zs[i];
          const lx = e.xs[i + 1] - ax;
          const lz = e.zs[i + 1] - az;
          const len2 = lx * lx + lz * lz || 1;
          for (const p of clutter) {
            if (Math.abs(p.x - ax) > Math.abs(lx) + e.width && Math.abs(p.x - ax - lx) > Math.abs(lx) + e.width) continue;
            const t = Math.max(0, Math.min(1, ((p.x - ax) * lx + (p.z - az) * lz) / len2));
            if (Math.hypot(p.x - ax - lx * t, p.z - az - lz * t) < e.width / 2) bad.push(`${p.kind} at ${p.x}, ${p.z} on a road`);
          }
        }
      }
      expect(bad).toEqual([]);
    });

    it('signs the junctions, and gives most homes a mailbox by the driveway', () => {
      const n = count(clutter);
      expect(n.stop_sign ?? 0).toBeGreaterThan(10);
      const homes = world.island.lots.filter((l) => l.kind === 'house' || l.kind === 'trailer');
      expect(n.mailbox_post ?? 0).toBeGreaterThan(homes.length * 0.6);
      for (const p of clutter.filter((q) => q.kind === 'mailbox_post')) {
        expect(homes.some((l) => Math.hypot(l.x - p.x, l.z - p.z) < Math.hypot(l.w, l.d) / 2 + 10), `mailbox at ${p.x}, ${p.z}`).toBe(true);
      }
      for (const kind of ['garden_gnome', 'bird_bath', 'yard_sign']) expect(n[kind] ?? 0, kind).toBeGreaterThan(0);
    });

    it('leaves junk in the trailer yards, crates and litter behind the shops', () => {
      const n = count(clutter);
      for (const kind of ['tyres', 'milk_crates', 'old_sofa', 'loose_litter']) expect(n[kind] ?? 0, kind).toBeGreaterThan(3);
      // A mattress or fridge put out at the kerb is a rare roll (a couple an island): over a few seeds, both turn up.
      const rare: Record<string, number> = {};
      for (const seed of [1337, 1, 2]) {
        for (const p of buildIslandWorld({ ...lowKeyMap(), seed }).dressing.street.props) if (p.kind === 'old_fridge' || p.kind === 'mattress') rare[p.kind] = (rare[p.kind] ?? 0) + 1;
      }
      for (const kind of ['old_fridge', 'mattress']) expect(rare[kind] ?? 0, kind).toBeGreaterThan(0);
      // The tyres mostly by the trailers.
      const trailers = world.island.lots.filter((l) => l.kind === 'trailer');
      const byTrailer = clutter.filter((p) => p.kind === 'tyres' && trailers.some((l) => Math.hypot(l.x - p.x, l.z - p.z) < Math.hypot(l.w, l.d) / 2 + 5)).length;
      expect(byTrailer).toBeGreaterThan((n.tyres ?? 0) / 2);
    });

    it('lays the kayaks and boards by the water', () => {
      for (const p of clutter.filter((q) => q.kind === 'kayak' || q.kind === 'surfboards')) expect(world.water.shore(p.x, p.z)).toBeLessThan(45);
    });
  });
});

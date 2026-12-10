import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STREET_FAMILY, TREE_FAMILY } from '../src/render/worldProps';
import { BLOCK_SIZE, generateCity, lotBytes, ROAD_WIDTH, SIDEWALK, type Rect } from '../src/world/city';
import { CLUTTER_KINDS, onParkGrass } from '../src/world/clutter';
import { dressCity } from '../src/world/dressing';
import { buildIslandWorld } from '../src/world/islandWorld';
import { cityWorld } from './cityWorld';
import { lowKeyMap } from '../src/world/shippedMaps';
import { generatePickups } from '../src/world/pickups';
import { placeKickers, placeRamps } from '../src/world/ramps';
import { hasSignals } from '../src/world/signals';
import { STREET_PROP_KINDS, type StreetProp } from '../src/world/streetProps';

/** Root names in a GLB (its JSON chunk). */
function glbRoots(file: string): Set<string> {
  const buf = readFileSync(file);
  const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
  return new Set(json.scenes[0].nodes.map((i: number) => json.nodes[i].name));
}

const fromCentreline = (x: number, z: number) => Math.min(Math.abs(x - Math.round(x / BLOCK_SIZE) * BLOCK_SIZE), Math.abs(z - Math.round(z / BLOCK_SIZE) * BLOCK_SIZE));
const within = (r: Rect, x: number, z: number) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ;
const count = (props: readonly StreetProp[]) => {
  const n: Record<string, number> = {};
  for (const p of props) n[p.kind] = (n[p.kind] ?? 0) + 1;
  return n;
};

describe('the lived-in clutter', () => {
  it('has a model and a family to draw in for every kind (a kind left out of the families never shows)', () => {
    const roots = glbRoots('public/assets/props.glb');
    for (const kind of CLUTTER_KINDS) expect(roots.has(kind), kind).toBe(true);
    const drawn = new Set<string>([...STREET_FAMILY, ...TREE_FAMILY, 'streetlamp']);
    for (const kind of STREET_PROP_KINDS) expect(drawn.has(kind), kind).toBe(true);
  });

  describe('in the City', () => {
    const city = generateCity(1337);
    const big = placeRamps(1337);
    const street = dressCity(city, generatePickups(1337), [...big, ...placeKickers(1337, big)]).street;
    const clutter = street.props.filter((p) => CLUTTER_KINDS.has(p.kind));
    const bytes = lotBytes(city);
    const blockAt = (x: number, z: number) => city.blocks.findIndex((b) => within(b.interior, x, z));

    it('dresses the parks, plazas, shopfronts and alleys', () => {
      const n = count(clutter);
      for (const kind of ['shrub', 'shrub_flower', 'hedge', 'potted_plant', 'trash_bags', 'cardboard_boxes']) expect(n[kind] ?? 0, kind).toBeGreaterThan(20);
      // Enough to notice, not a carpet: the furniture was some 8,000 props before (the junctions' signs aside).
      expect(clutter.filter((p) => p.kind !== 'stop_sign' && p.kind !== 'street_sign').length).toBeLessThan(1600);
    });

    it("plants shrubs and hedges on a park's grass, off its paths, bed and court", () => {
      for (const p of clutter.filter((q) => q.kind === 'shrub' || q.kind === 'shrub_flower' || q.kind === 'hedge')) {
        const k = blockAt(p.x, p.z);
        expect(city.blocks[k]?.kind, `${p.kind} at ${p.x}, ${p.z}`).toBe('park');
        if (p.kind === 'hedge') continue; // on the strip outside the gravel ring
        const r = city.blocks[k].interior;
        expect(onParkGrass(p.x - (r.minX + r.maxX) / 2, p.z - (r.minZ + r.maxZ) / 2, (r.maxX - r.minX) / 2, (r.maxZ - r.minZ) / 2, bytes[k] / 255, 0)).toBe(true);
      }
    });

    it('keeps pots off the walking line, and bags and boxes by a dumpster or on a waste lot', () => {
      const walk = ROAD_WIDTH / 2 + SIDEWALK / 2;
      const dumpsters = street.props.filter((p) => p.kind === 'dumpster');
      for (const p of clutter) {
        const k = blockAt(p.x, p.z);
        // On a plaza's corner, or by a shopfront clear of the walking line.
        if (p.kind === 'potted_plant' && city.blocks[k]?.kind !== 'plaza') expect(fromCentreline(p.x, p.z) - 0.35, 'a shopfront pot').toBeGreaterThan(walk + 0.35);
        if (p.kind === 'trash_bags' || p.kind === 'cardboard_boxes' || p.kind === 'pallets') {
          const byDumpster = dumpsters.some((d) => Math.hypot(d.x - p.x, d.z - p.z) < 2.2);
          expect(byDumpster || city.blocks[k]?.kind === 'lot', `${p.kind} at ${p.x}, ${p.z}`).toBe(true);
        }
      }
    });

    it('litters: junk on the waste lots and past the dumpsters, rubbish by bins and shelters', () => {
      const n = count(clutter);
      for (const kind of ['tyres', 'mattress', 'milk_crates', 'old_sofa', 'old_fridge', 'loose_litter']) expect(n[kind] ?? 0, kind).toBeGreaterThan(0);
      const near = (kinds: string[], p: StreetProp, r: number) => street.props.some((q) => kinds.includes(q.kind) && Math.hypot(q.x - p.x, q.z - p.z) < r);
      for (const p of clutter) {
        const lot = city.blocks[blockAt(p.x, p.z)]?.kind === 'lot';
        // Junk on the waste lots or by a dumpster; litter by bins and shelters too.
        if (['tyres', 'mattress', 'milk_crates', 'old_sofa', 'old_fridge'].includes(p.kind)) expect(lot || near(['dumpster'], p, 4), `${p.kind} at ${p.x}, ${p.z}`).toBe(true);
        if (p.kind === 'loose_litter') expect(lot || near(['dumpster'], p, 4) || near(['trash_bin', 'bus_shelter'], p, 2.6), `litter at ${p.x}, ${p.z}`).toBe(true);
        // Crates and sofas come painted.
        if (p.kind === 'milk_crates' || p.kind === 'old_sofa') expect(p.tint).toBeTruthy();
      }
    });

    it('stands a stop sign facing each approach to a junction without lights, and a name post at one with', () => {
      const n = count(clutter);
      expect(n.stop_sign ?? 0).toBeGreaterThan(50);
      expect(n.street_sign ?? 0).toBeGreaterThan(10);
      for (const p of clutter.filter((q) => q.kind === 'stop_sign' || q.kind === 'street_sign')) {
        const ix = Math.round(p.x / BLOCK_SIZE);
        const iz = Math.round(p.z / BLOCK_SIZE);
        expect(hasSignals(ix, iz), `${p.kind} at ${p.x}, ${p.z}`).toBe(p.kind === 'street_sign');
        // On the pavement, not the road.
        expect(fromCentreline(p.x, p.z)).toBeGreaterThan(ROAD_WIDTH / 2);
        expect(fromCentreline(p.x, p.z)).toBeLessThan(ROAD_WIDTH / 2 + SIDEWALK);
        // The plate looks back up the road, away from the junction, at the cars coming.
        if (p.kind === 'stop_sign') expect(Math.sin(p.heading) * (p.x - ix * BLOCK_SIZE) + Math.cos(p.heading) * (p.z - iz * BLOCK_SIZE)).toBeGreaterThan(5);
      }
    });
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
    const world = buildIslandWorld();
    const clutter = world.island.props.filter((p) => CLUTTER_KINDS.has(p.kind));

    it('dresses the yards, shops, marina, beach and verges, the same every game', () => {
      const n = count(clutter);
      for (const kind of ['palmetto', 'agave', 'shrub', 'potted_plant', 'lawn_flamingo', 'lawn_chairs', 'bicycle', 'trash_bags', 'pallets', 'lobster_traps', 'cooler', 'kayak', 'surfboards']) {
        expect(n[kind] ?? 0, kind).toBeGreaterThan(0);
      }
      expect(buildIslandWorld().island.props.filter((p) => CLUTTER_KINDS.has(p.kind))).toEqual(clutter);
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

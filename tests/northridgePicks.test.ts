import { describe, expect, it } from 'vitest';
import { buildIslandWorld } from '../src/world/islandWorld';
import { shippedMap } from '../src/world/shippedMaps';
import { reliefHeight, reliefInside } from '../src/world/relief';
import { parseMapFile, serializeMapFile } from '../src/world/mapFile';

// The owner's picks on Northridge (docs/systems/northridge.md *The picks*): placed by tools/maps/northridge.py.
const map = shippedMap('northridge')!;
const world = buildIslandWorld(map);
const r = world.relief!;
const g = world.island.graph;
const one = (kind: string) => {
  const all = world.island.props.filter((p) => p.kind === kind);
  expect(all.length, kind).toBeGreaterThan(0);
  return all[0];
};

describe('Northridge picks', () => {
  it('places every pick once (the lift has its towers)', () => {
    for (const k of ['lookout_tower', 'tunnel_portal', 'mine_entrance', 'drive_in_screen', 'ski_lodge', 'covered_bridge', 'quarry_crusher', 'carving_shop_sign']) {
      expect(world.island.props.filter((p) => p.kind === k).length, k).toBe(1);
    }
    expect(world.island.props.filter((p) => p.kind === 'chairlift_tower').length).toBeGreaterThanOrEqual(3);
  });

  it('sets the tunnel and the mine in the mountains\' foot, a road to each, no cliff over them', () => {
    for (const k of ['tunnel_portal', 'mine_entrance']) {
      const p = one(k);
      expect(Math.abs(reliefInside(r, p.x, p.z)), k).toBeLessThan(4);
      const end = g.nodes.reduce((best, n) => Math.min(best, Math.hypot(n.x - p.x, n.z - p.z)), Infinity);
      expect(end, k).toBeLessThan(18);
      const cliffs = world.dressing.landmarks.props.filter((c) => c.kind.startsWith('cliff_face') && Math.hypot(c.x - p.x, c.z - p.z) < 10);
      expect(cliffs, k).toHaveLength(0);
    }
    // The tunnel's road ends at a barrier (it goes nowhere yet).
    const t = one('tunnel_portal');
    expect(g.nodes.some((n) => n.barrier && Math.hypot(n.x - t.x, n.z - t.z) < 10)).toBe(true);
  });

  it('hides a package just inside the mine', () => {
    const m = one('mine_entrance');
    expect(map.content.packages.some((p) => Math.hypot(p.x - m.x, p.z - m.z) < 2)).toBe(true);
  });

  it('stands the lift up the slope and the bridge over its dry creek on a deck', () => {
    const towers = world.island.props.filter((p) => p.kind === 'chairlift_tower');
    for (const t of towers) expect(t.y).toBeCloseTo(reliefHeight(r, t.x, t.z), 3);
    expect(Math.max(...towers.map((t) => t.y ?? 0))).toBeGreaterThan(8);
    const b = one('covered_bridge');
    expect(reliefHeight(r, b.x, b.z)).toBeLessThan(-2);
    expect(reliefHeight(r, b.x, b.z)).toBeGreaterThanOrEqual(-3);
    expect(g.floorAt(b.x, b.z, 1.2)).toBeGreaterThan(1);
    // No rim wall across the road where it crosses.
    expect(r.walls.some((w) => Math.hypot((w.minX + w.maxX) / 2 - b.x, (w.minZ + w.maxZ) / 2 - b.z) < 3)).toBe(false);
  });

  it('turns the quarry\'s ramps into ramps and parks the lodge\'s snowmobiles', () => {
    const q = one('quarry_crusher');
    expect(world.extras.ramps.filter((p) => Math.hypot(p.x - q.x, p.z - q.z) < 120).length).toBeGreaterThanOrEqual(3);
    const lodge = one('ski_lodge');
    expect(world.parked.filter((p) => p.archetype === 'snowmobile' && Math.hypot(p.x - lodge.x, p.z - lodge.z) < 30).length).toBe(2);
  });

  it('reads and writes a gorge\'s depth, and only a gorge\'s', () => {
    const creek = map.surfaces.find((s) => s.id === 'creek')!;
    expect(creek.kind).toBe('gorge');
    expect(creek.depth).toBe(3);
    const raw = JSON.parse(serializeMapFile(map));
    raw.surfaces.push({ id: 'x1', kind: 'meadow', depth: 3, poly: [[0, 0], [10, 0], [0, 10]] }, { id: 'x2', kind: 'gorge', depth: 40, poly: [[0, 0], [10, 0], [0, 10]] });
    const { map: m, problems } = parseMapFile(raw);
    expect(m!.surfaces.filter((s) => s.depth !== undefined).map((s) => s.id)).toEqual(['creek']);
    expect(parseMapFile(serializeMapFile(map)).map!.surfaces.find((s) => s.id === 'creek')!.depth).toBe(3);
    expect(problems.filter((p) => p.includes('depth'))).toHaveLength(2);
  });
});

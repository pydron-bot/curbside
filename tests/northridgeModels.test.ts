import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildIslandWorld } from '../src/world/islandWorld';
import { shippedMap } from '../src/world/shippedMaps';
import { reliefInside } from '../src/world/relief';
import { COUNTRY_PROP_KINDS, COUNTRY_SOLIDS } from '../src/world/countryProps';
import { FOREST_KINDS, UNDER_KINDS } from '../src/world/forest';

// Northridge's §17 models (docs/systems/northridge.md *Models*): forest.glb has every root the map places, the
// mountains' foot is dressed facing the valley, and the junkyard's and farms' big pieces are solid.
function glbRoots(file: string): Set<string> {
  const buf = readFileSync(file);
  const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
  return new Set((json.scenes[0].nodes as number[]).map((i) => json.nodes[i].name as string));
}
const world = buildIslandWorld(shippedMap('northridge')!);

describe("Northridge's models", () => {
  it('forest.glb has every piece the map places and every tree but the aspen (§17 priority 9)', () => {
    const roots = glbRoots('public/assets/forest.glb');
    for (const k of COUNTRY_PROP_KINDS) expect(roots.has(k), k).toBe(true);
    for (const k of [...FOREST_KINDS, ...UNDER_KINDS, 'fir_far', 'pine_far', 'stand_far']) if (k !== 'aspen') expect(roots.has(k), k).toBe(true);
  });

  it('lines the mountains’ foot with cliffs facing the valley, talus and crags', () => {
    const foot = world.dressing.landmarks.props.filter((p) => p.kind.startsWith('cliff_face'));
    expect(foot.length).toBeGreaterThan(300);
    expect(world.dressing.landmarks.props.some((p) => p.kind === 'talus')).toBe(true);
    expect(world.dressing.landmarks.props.some((p) => p.kind === 'crag')).toBe(true);
    const r = world.relief!;
    let out = 0;
    for (const p of foot) {
      // The origin a little way in (the field is bilinear over 8 m), the face (its +Z) toward the valley (bar a tight corner).
      expect(reliefInside(r, p.x, p.z)).toBeGreaterThan(-2);
      if (reliefInside(r, p.x + Math.sin(p.heading) * 9, p.z + Math.cos(p.heading) * 9) < reliefInside(r, p.x, p.z)) out++;
    }
    expect(out / foot.length).toBeGreaterThan(0.95);
  });

  it('dresses the junkyard, the mill and the farms, their big pieces solid', () => {
    const props = world.island.props;
    const n = (k: string) => props.filter((p) => p.kind === k).length;
    expect(n('car_stack')).toBeGreaterThan(30);
    expect(n('chainlink_fence')).toBeGreaterThan(60);
    for (const k of ['car_crusher', 'yard_gate', 'sawmill', 'wigwam_burner', 'barn', 'silo', 'gas_canopy', 'church_steeple', 'water_tower', 'welcome_sign']) expect(n(k), k).toBeGreaterThan(0);
    const barn = props.find((p) => p.kind === 'barn')!;
    expect(world.dressing.solids.some((s) => barn.x > s.minX && barn.x < s.maxX && barn.z > s.minZ && barn.z < s.maxZ)).toBe(true);
    expect(COUNTRY_SOLIDS.barn).toBeDefined();
  });
});

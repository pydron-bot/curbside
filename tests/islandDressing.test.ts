import { lowKeyIsland, lowKeyMap } from '../src/world/shippedMaps';
import { islandFromMap } from '../src/world/mapIsland';
import { describe, expect, it } from 'vitest';
import { GraphSignals } from '../src/world/graphSignals';
import { bakeIslandField } from '../src/world/islandField';
import { dressIsland, signalHead } from '../src/world/islandDressing';
import { islandWater } from '../src/world/islandWater';
import { insidePoly } from '../src/world/lowKey';
import type { Pose } from '../src/world/roadGraph';

describe("Low Key's set dressing (the §16 models)", () => {
  const island = lowKeyIsland();
  const field = bakeIslandField(island.shapes, island.bounds);
  const water = islandWater(island, field);
  const d = dressIsland(island, water);
  const of = (kind: string) => d.props.filter((p) => p.kind === kind);

  it('lights the lit piers and buoys the channels, the buoys afloat', () => {
    expect(of('pier_lamp')).toHaveLength(island.piers.filter((p) => p.lamp).length);
    expect(of('buoy').length).toBeGreaterThan(6);
    for (const b of of('buoy')) expect(water.wet(b.x, b.z)).toBe(true);
  });

  it('puts umbrellas, loungers and a lifeguard tower or two on the beach, on dry sand, facing the sea', () => {
    const umbrellas = of('beach_umbrella');
    expect(umbrellas.length).toBeGreaterThan(5);
    for (const p of [...umbrellas, ...of('beach_lounger')]) {
      expect(insidePoly(island.beach, p.x, p.z) || water.shore(p.x, p.z) > 5).toBe(true);
      expect(water.wet(p.x, p.z)).toBe(false);
    }
    const towers = d.landmarks.filter((p) => p.kind === 'lifeguard_tower');
    expect(towers.length).toBeGreaterThanOrEqual(1);
    expect(d.solids.length).toBeGreaterThanOrEqual(towers.length);
    for (const t of towers) {
      // A step out the front (+Z) is nearer the sea.
      expect(water.shore(t.x + Math.sin(t.heading) * 4, t.z + Math.cos(t.heading) * 4)).toBeLessThan(water.shore(t.x, t.z));
    }
  });

  it('turns some yard trees and median palms into flame trees, and the boats and lighthouse into models', () => {
    expect(island.props.filter((p) => p.kind === 'flame_tree').length).toBeGreaterThan(10);
    const boats = d.landmarks.filter((p) => p.kind === 'boat_skiff' || p.kind === 'boat_cruiser');
    // Most berths take a boat; none crowds another (the models are wider than some berths).
    expect(boats.length).toBeGreaterThan(island.boats.length * 0.6);
    for (let i = 0; i < boats.length; i++) for (let j = i + 1; j < boats.length; j++) expect(Math.hypot(boats[i].x - boats[j].x, boats[i].z - boats[j].z)).toBeGreaterThan(3);
    expect(d.landmarks.filter((p) => p.kind === 'lighthouse')).toHaveLength(1);
    // Each boat is solid: a box round its hull.
    for (const b of boats) expect(d.solids.some((o) => o.obb && Math.hypot(o.obb.cx - b.x, o.obb.cz - b.z) < 0.01)).toBe(true);
  });

  it('hangs a signal head over every signalled lane, facing its traffic', () => {
    const signals = new GraphSignals(island.graph);
    let lanes = 0;
    for (let lane = 0; lane < island.graph.edges.length * 2; lane++) if (signals.signalled(lane)) lanes++;
    expect(lanes).toBeGreaterThan(0);
    expect(of('traffic_signal_island')).toHaveLength(lanes);
    const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
    for (let lane = 0; lane < island.graph.edges.length * 2; lane++) {
      if (!signals.signalled(lane)) continue;
      const h = signalHead(island.graph, lane, P);
      // Its front (+Z) looks back down the lane at the drivers coming.
      expect(Math.sin(h) * P.tx + Math.cos(h) * P.tz).toBeCloseTo(-1, 5);
    }
  });

  it('strings pennants over the used-car lot', () => {
    expect(of('flag_string').length).toBeGreaterThan(0);
  });

  it('runs both causeways on (to the City and to Northridge): no barrier at either end', () => {
    expect(island.roadEnds).toHaveLength(0);
  });

  it("closes a causeway whose link goes nowhere with a row of barriers right across the road, solid", () => {
    // Low Key with the east causeway's link dropped: a barrier dead end, as before Northridge.
    const map = lowKeyMap();
    const closed = islandFromMap({ ...map, roads: { ...map.roads, nodes: map.roads.nodes.map((n) => (n.id === 'n11' ? { ...n, link: undefined } : n)) } });
    const w = islandWater(closed, bakeIslandField(closed.shapes, closed.bounds));
    const dc = dressIsland(closed, w);
    expect(closed.roadEnds).toHaveLength(1);
    for (const end of closed.roadEnds) {
      const row = dc.landmarks.filter((p) => p.kind === 'road_barrier_long' && Math.hypot(p.x - end.x, p.z - end.z) < end.width);
      // Spanning the road and a little past either edge.
      expect(row.length * 4).toBeGreaterThanOrEqual(end.width + 2);
      // A car on the road's middle, at the line, hits the barrier's solid.
      expect(closed.obstacles.some((o) => o.obb && Math.hypot(o.obb.cx - end.x, o.obb.cz - end.z) < 0.01 && o.obb.hx >= end.width / 2)).toBe(true);
      // Flashing barrels in front, on the road (not in the water).
      const barrels = dc.props.filter((p) => p.kind === 'traffic_barrel' && Math.hypot(p.x - end.x, p.z - end.z) < end.width);
      expect(barrels.length).toBe(5);
      for (const b of barrels) expect(w.wet(b.x, b.z)).toBe(false);
    }
  });

  it("sends the gulls round the piers' ends, spread along the shore", () => {
    expect(d.gulls.length).toBeGreaterThanOrEqual(4);
    for (const f of d.gulls) {
      expect(water.wet(f.x, f.z)).toBe(true);
      expect(water.offshore(f.x, f.z)).toBeLessThan(15);
      for (const o of d.gulls) if (o !== f) expect(Math.hypot(o.x - f.x, o.z - f.z)).toBeGreaterThan(60);
    }
  });
});

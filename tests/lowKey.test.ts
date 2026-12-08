import { describe, expect, it } from 'vitest';
import { generateLowKey, insidePoly, lowKeyAreaOf, obbCorners, obbOverlap, polyDistance } from '../src/world/lowKey';
import { laneOf } from '../src/world/roadGraph';

const island = generateLowKey(1337);

describe('Low Key', () => {
  it('is about the planned size', () => {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < island.coast.length; i += 2) {
      minX = Math.min(minX, island.coast[i]);
      maxX = Math.max(maxX, island.coast[i]);
      minZ = Math.min(minZ, island.coast[i + 1]);
      maxZ = Math.max(maxZ, island.coast[i + 1]);
    }
    expect(maxX - minX).toBeGreaterThan(850);
    expect(maxX - minX).toBeLessThan(1150);
    expect(maxZ - minZ).toBeGreaterThan(220);
    expect(maxZ - minZ).toBeLessThan(420);
  });

  it('is the same island from the same seed', () => {
    const again = generateLowKey(1337);
    expect(again.lots).toEqual(island.lots);
    expect(again.props.length).toBe(island.props.length);
  });

  it('has a connected road network, every road reachable from the spawn', () => {
    const g = island.graph;
    const start = g.nearestNode(island.spawn.x, island.spawn.z);
    const dist = g.distancesTo(start);
    for (let i = 0; i < g.nodes.length; i++) expect(dist[i]).toBeLessThan(Infinity);
    expect(g.edges.length).toBeGreaterThan(25);
    expect(g.onRoad(island.spawn.x, island.spawn.z)).toBe(true);
  });

  it('keeps every junction a real junction and every road long enough to drive', () => {
    const g = island.graph;
    for (let e = 0; e < g.edges.length; e++) {
      const lane = laneOf(e, 0);
      expect(g.laneEnd(lane) - g.laneStart(lane), `edge ${e}`).toBeGreaterThan(8);
    }
  });

  it('puts buildings on land, off the roads, not overlapping', () => {
    const g = island.graph;
    const boxes = island.lots.map((l) => ({ cx: l.x, cz: l.z, hx: l.w / 2, hz: l.d / 2, rot: l.rot }));
    expect(island.lots.filter((l) => l.kind === 'house').length).toBeGreaterThan(60);
    expect(island.lots.filter((l) => l.kind === 'shop').length).toBeGreaterThan(10);
    for (let i = 0; i < boxes.length; i++) {
      const c = obbCorners(boxes[i]);
      for (let k = 0; k < 8; k += 2) {
        expect(insidePoly(island.coast, c[k], c[k + 1])).toBe(true);
        expect(g.onRoad(c[k], c[k + 1])).toBe(false);
      }
      for (let j = i + 1; j < boxes.length; j++) expect(obbOverlap(boxes[i], boxes[j])).toBe(false);
    }
  });

  it('runs piers from the shore out over the water', () => {
    expect(island.piers.length).toBeGreaterThan(8);
    for (const p of island.piers) {
      const endX = p.x + Math.sin(p.rot) * p.length;
      const endZ = p.z + Math.cos(p.rot) * p.length;
      expect(insidePoly(island.coast, endX, endZ)).toBe(false);
      expect(polyDistance(island.coast, p.x, p.z)).toBeLessThan(6);
    }
  });

  it('dresses the streets', () => {
    const count = (k: string) => island.props.filter((p) => p.kind === k).length;
    expect(count('streetlamp')).toBeGreaterThan(40);
    expect(count('palm')).toBeGreaterThan(80);
    expect(count('tree_round')).toBeGreaterThan(150);
    expect(island.lamps.length / 2).toBeGreaterThan(40);
    expect(island.parked.length).toBeGreaterThan(20);
  });

  it('names its areas: the strip at the spawn, the marina, the point, the beach, the west end', () => {
    const at = lowKeyAreaOf(island);
    const lot = (k: string) => island.lots.find((l) => l.kind === k)!;
    expect(at(island.spawn.x, island.spawn.z)).toBe('downtown');
    expect(at(lot('boathouse').x, lot('boathouse').z)).toBe('industrial');
    expect(at(lot('lighthouse').x, lot('lighthouse').z)).toBe('oldtown');
    expect(at(island.beach[0], island.beach[1])).toBe('arts');
    expect(at(-380, 20)).toBe('residential');
  });
});

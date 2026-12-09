import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VEHICLE_SPECS, createVehicleState, stepVehicle } from '../src/entities/vehicle';
import { driveLanes, newRoute, routeFrom } from '../src/systems/laneDriver';
import { bodiesMayTouch, collideVehicles } from '../src/systems/physics';
import { createDriver, offLevel, type Obstacle } from '../src/systems/traffic';
import { Decks, sameLevel, upOnDeck } from '../src/world/decks';
import { bakeIslandField } from '../src/world/islandField';
import { islandWater } from '../src/world/islandWater';
import { parseMapFile, serializeMapFile } from '../src/world/mapFile';
import { islandFromMap } from '../src/world/mapIsland';
import { TEST_LAKE_MAP } from '../src/world/shippedMaps';
import { mulberry32 } from '../src/world/random';
import type { RoadHit } from '../src/world/roadGraph';

const TEXT = readFileSync(new URL('../src/world/maps/testlake.json', import.meta.url), 'utf8');
const hit = (): RoadHit => ({ edge: 0, s: 0, lateral: 0, dist: 0, node: -1 });

/** The test lake's file with its overpass's deck replaced. */
function withDeck(deck: unknown): string {
  const raw = JSON.parse(TEXT);
  raw.roads.edges.find((e: { id: string }) => e.id === 'high').deck = deck;
  return JSON.stringify(raw);
}

describe('deck format', () => {
  it('reads and writes the test lake canonically (a bridge and an overpass)', () => {
    const read = parseMapFile(TEXT);
    expect(read.problems).toEqual([]);
    expect(serializeMapFile(read.map!)).toBe(TEXT);
    const high = read.map!.roads.edges.find((e) => e.id === 'high')!;
    expect(high.deck).toEqual({ height: 6.5, ramp: [45, 45] });
    expect(read.map!.roads.edges.find((e) => e.id === 'lake-br')!.deck).toEqual({ height: 4.5, ramp: [28, 26] });
  });

  it('defaults the ramps and leaves defaults out when writing', () => {
    const read = parseMapFile(withDeck({ height: 5 }));
    expect(read.problems).toEqual([]);
    expect(read.map!.roads.edges.find((e) => e.id === 'high')!.deck).toEqual({ height: 5, ramp: [35, 35] });
    expect(serializeMapFile(read.map!)).toContain('"deck":{"height":5}}');
  });

  it('leaves a bad deck on the ground, with a problem', () => {
    for (const [deck, says] of [
      [{ height: 30 }, 'height must be'],
      [{ height: 0.5 }, 'height must be'],
      [{}, 'needs a height'],
      [{ height: 6, ramp: 10 }, 'or longer'],
      [{ height: 6, ramp: 'long' }, 'number or [a, b]'],
      [{ height: 6, ramp: [150, 150] }, "don't fit"],
    ] as const) {
      const read = parseMapFile(withDeck(deck));
      expect(read.problems.join('\n'), JSON.stringify(deck)).toContain(says);
      expect(read.map!.roads.edges.find((e) => e.id === 'high')!.deck, JSON.stringify(deck)).toBeUndefined();
    }
  });
});

describe('decks on the test lake', () => {
  const island = islandFromMap(TEST_LAKE_MAP);
  const g = island.graph;
  const over = g.edges.findIndex((E) => E.deck?.height === 6.5);
  const bridge = g.edges.findIndex((E) => E.deck?.height === 4.5);
  // Where the overpass crosses the street under it.
  const X = 0, Z = -75;

  it('raises the overpass and the bridge, easing up their ramps', () => {
    expect(g.raised.sort()).toEqual([over, bridge].sort());
    const E = g.edges[over];
    const ra = g.nodes[E.a].radius;
    expect(g.heightAt(over, 0)).toBe(0);
    expect(g.heightAt(over, ra)).toBe(0);
    expect(g.heightAt(over, E.length / 2)).toBe(6.5);
    expect(g.heightAt(over, E.length)).toBe(0);
    let last = 0;
    for (let s = ra; s <= ra + 45; s += 1) {
      const h = g.heightAt(over, s);
      expect(h).toBeGreaterThanOrEqual(last);
      last = h;
    }
    expect(last).toBeCloseTo(6.5, 5);
    // Roads on the ground are flat.
    expect(g.heightAt(g.edges.findIndex((F) => !F.deck), 10)).toBe(0);
  });

  it('finds the road on the asker\'s level at the crossing', () => {
    const ground = g.nearest(X, Z, 20, hit())!;
    expect(g.edges[ground.edge].deck).toBeNull();
    expect(ground.height).toBe(0);
    const up = g.nearest(X, Z, 20, hit(), 6.5)!;
    expect(up.edge).toBe(over);
    expect(up.height).toBeCloseTo(6.5, 5);
    expect(g.floorAt(X, Z)).toBe(0);
    expect(g.floorAt(X, Z, 6.5)).toBeCloseTo(6.5, 5);
    // Off the deck's side, up there, there's no floor but the ground's.
    expect(g.floorAt(X + 30, Z + 12, 6.5)).toBe(0);
    expect(g.underDeck(X, Z)).toBe(true);
    expect(g.underDeck(X, Z, 0, 8.5)).toBe(false);
  });

  it('keeps bodies on different levels apart', () => {
    const a = createVehicleState(X, Z, 0);
    const b = createVehicleState(X + 0.5, Z, Math.PI / 2);
    b.floor = 6.5;
    expect(bodiesMayTouch(a, b)).toBe(false);
    expect(collideVehicles(a, b)).toBe(0);
    expect(a.x).toBe(X);
    b.floor = 0;
    expect(bodiesMayTouch(a, b)).toBe(true);
    const o: Obstacle = { x: X, z: Z + 5, halfWidth: 1, floor: 6.5 };
    expect(offLevel(o, a)).toBe(true);
    a.floor = 6.5;
    expect(offLevel(o, a)).toBe(false);
    expect(sameLevel(0, 6.5)).toBe(false);
    expect(sameLevel(6.5, 5.5)).toBe(true);
    expect(upOnDeck(0.5)).toBe(false);
    expect(upOnDeck(4.5)).toBe(true);
  });

  it('drives a lane car up the overpass, over the street at deck height, and down', () => {
    const decks = new Decks(g, island.decks);
    const E = g.edges[over];
    const P = { x: 0, z: 0, tx: 0, tz: 1 };
    g.lanePose(over * 2, g.nodes[E.a].radius + 2, g.laneOffset(over), P);
    const rand = mulberry32(3);
    const ai = createDriver(0, 0, 0, rand);
    ai.lanes = newRoute();
    const heading = Math.atan2(P.tx, P.tz);
    expect(routeFrom(g, P.x, P.z, heading, rand, ai.lanes)).toBe(true);
    const sim = createVehicleState(P.x, P.z, heading);
    const h = hit();
    let mid = -1;
    let highest = 0;
    for (let t = 0; t < 40; t += 1 / 60) {
      const c = driveLanes(g, null, ai, sim, [], rand, 1 / 60);
      stepVehicle(sim, c, VEHICLE_SPECS.sedan, 1 / 60);
      decks.ride(sim);
      highest = Math.max(highest, sim.floor!);
      expect(sim.airborne, `at ${t.toFixed(1)} s`).toBe(false);
      if (Math.abs(sim.x - X) < 2 && mid < 0) {
        mid = sim.floor!;
        // Its road, seen from its level, is the overpass.
        expect(g.nearest(sim.x, sim.z, 20, h, sim.floor)!.edge).toBe(over);
      }
    }
    expect(mid).toBeCloseTo(6.5, 3);
    expect(highest).toBeCloseTo(6.5, 3);
    // Down the far ramp and on along the roads.
    expect(sim.floor).toBe(0);
    expect(sim.x).toBeGreaterThan(g.nodes[E.b].x - 50);
  });

  it('a car under the overpass stays on the ground', () => {
    const decks = new Decks(g, island.decks);
    const sim = createVehicleState(X + 2, Z - 12, 0);
    sim.vz = 10;
    for (let t = 0; t < 3; t += 1 / 60) {
      stepVehicle(sim, { throttle: 0.5, steer: 0, handbrake: false }, VEHICLE_SPECS.sedan, 1 / 60);
      decks.ride(sim);
      expect(sim.floor).toBe(0);
    }
    expect(sim.z).toBeGreaterThan(Z + 5);
  });

  it('is water under the bridge and dry on it', () => {
    const water = islandWater(island, bakeIslandField(island.shapes, island.bounds));
    const E = g.edges[bridge];
    const P = { x: 0, z: 0, tx: 0, tz: 1 };
    g.centre(bridge, E.length / 2, P);
    expect(g.floorAt(P.x, P.z, 4.5)).toBeCloseTo(4.5, 5);
    expect(water.wet(P.x, P.z)).toBe(true);
    expect(water.deep(P.x, P.z)).toBe(true);
    expect(water.wet(P.x, P.z, 4.5)).toBe(false);
    expect(water.deep(P.x, P.z, 4.5)).toBe(false);
    // Beside the bridge, swimming.
    expect(water.wet(P.x + 15, P.z)).toBe(true);
  });
});

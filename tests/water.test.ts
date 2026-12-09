import { describe, expect, it } from 'vitest';
import { BAIL_AFTER, SINK_DEPTH, SINK_SECONDS, SWIM_DEPTH, Sinking, WADE_OUT, standHeight, swimsAt, type SinkSim } from '../src/systems/water';
import { CAR_DEPTH, islandWater } from '../src/world/islandWater';
import { generateLowKey } from '../src/world/lowKey';
import { bakeIslandField, coastDistance } from '../src/world/islandField';

const car = (x: number, vx = 10): { sim: SinkSim } => ({ sim: { x, z: 0, y: 0, vx, vz: 0, yawRate: 0, airborne: false } });
// The sea is x > 50.
const sea = { wet: (x: number) => x > 50 };

describe('sinking cars', () => {
  it('a car on land is left alone', () => {
    const s = new Sinking(sea);
    const v = car(0);
    const log: string[] = [];
    s.step([v], 1 / 60, { splash: () => log.push('splash'), bail: () => log.push('bail'), gone: () => log.push('gone') });
    expect(log).toEqual([]);
    expect(v.sim.vx).toBe(10);
    expect(s.depth(v)).toBe(0);
  });

  it('splashes, slows, bails the driver once, sinks and is gone', () => {
    const s = new Sinking(sea);
    const v = car(60);
    const log: string[] = [];
    const hooks = { splash: () => log.push('splash'), bail: () => log.push('bail'), gone: () => log.push('gone') };
    const dt = 1 / 60;
    let t = 0;
    let bailedAt = -1;
    while (t < SINK_SECONDS + 1 && !log.includes('gone')) {
      s.step([v], dt, hooks);
      t += dt;
      if (bailedAt < 0 && log.includes('bail')) bailedAt = t;
      if (!log.includes('gone')) expect(s.depth(v)).toBeLessThanOrEqual(SINK_DEPTH);
    }
    expect(log).toEqual(['splash', 'bail', 'gone']);
    expect(bailedAt).toBeCloseTo(BAIL_AFTER, 1);
    expect(v.sim.vx).toBeLessThan(0.01);
    expect(s.sinking(v)).toBe(false);
  });

  it('a sinking car put back on land (the pool reusing it) is afloat again', () => {
    const s = new Sinking(sea);
    const v = car(60);
    const hooks = { splash: () => {}, bail: () => {}, gone: () => {} };
    s.step([v], 1, hooks);
    expect(s.depth(v)).toBeGreaterThan(0);
    v.sim.x = 0;
    s.step([v], 1 / 60, hooks);
    expect(s.sinking(v)).toBe(false);
    expect(s.depth(v)).toBe(0);
  });

  it('a car flying over the water keeps flying', () => {
    const s = new Sinking(sea);
    const v = car(60);
    v.sim.airborne = true;
    v.sim.y = 2;
    let splashed = false;
    s.step([v], 1 / 60, { splash: () => (splashed = true), bail: () => {}, gone: () => {} });
    expect(splashed).toBe(false);
  });
});

describe('Low Key water', () => {
  const island = generateLowKey(1337);
  const field = bakeIslandField(island.coast, island.beach, island.bounds);
  const water = islandWater(island, field);

  it('the spawn and every road off the causeways are dry; the open sea is wet', () => {
    expect(water.wet(island.spawn.x, island.spawn.z)).toBe(false);
    const g = island.graph;
    const p = { x: 0, z: 0, tx: 0, tz: 1 };
    for (let e = 0; e < g.edges.length; e++) {
      for (let s = 0; s < g.edges[e].length; s += 5) {
        g.centre(e, s, p);
        expect(water.wet(p.x, p.z), `edge ${e} at ${s}`).toBe(false);
      }
    }
    expect(water.wet(island.bounds.minX + 5, island.bounds.minZ + 5)).toBe(true);
  });

  it('a car drives through the shallows: only deep water past them sinks it', () => {
    // Out from the shore across the beach: wet (swim) first, deep (sink) a few metres further.
    const b = island.beach;
    let cx = 0, cz = 0;
    for (let i = 0; i < b.length; i += 2) {
      cx += b[i];
      cz += b[i + 1];
    }
    cx /= b.length / 2;
    cz /= b.length / 2;
    let z = cz;
    while (!water.wet(cx, z)) z += 0.25;
    expect(water.deep(cx, z)).toBe(false);
    let z2 = z;
    while (!water.deep(cx, z2)) z2 += 0.25;
    expect(z2 - z).toBeGreaterThan(3);
    expect(-coastDistance(field, cx, z2)).toBeGreaterThanOrEqual(CAR_DEPTH - 0.01);
    expect(water.deep(island.bounds.minX + 5, island.bounds.minZ + 5)).toBe(true);
  });

  it('pier decks hold you up, the water beside them does not', () => {
    const p = island.piers.find((q) => coastDistance(field, q.x + Math.sin(q.rot) * (q.length - 2), q.z + Math.cos(q.rot) * (q.length - 2)) < -3)!;
    expect(p).toBeDefined();
    const fx = Math.sin(p.rot), fz = Math.cos(p.rot);
    const ex = p.x + fx * (p.length - 2), ez = p.z + fz * (p.length - 2);
    expect(water.wet(ex, ez)).toBe(false);
    expect(water.deck(ex, ez)).toBe(true);
    // Off to the side of the deck's end.
    expect(water.wet(ex + fz * (p.width + 4), ez - fx * (p.width + 4))).toBe(true);
    expect(water.deck(ex + fz * (p.width + 4), ez - fx * (p.width + 4))).toBe(false);
    expect(water.deck(island.spawn.x, island.spawn.z)).toBe(false);
  });

  it('measures how far out a swimmer is to the nearest place to climb out', () => {
    expect(water.offshore(island.spawn.x, island.spawn.z)).toBeLessThan(0);
    // Off the side of a causeway, far from the coast: the causeway is near.
    const g = island.graph;
    const e = g.edges.findIndex((q) => q.kind === 'causeway');
    const p = { x: 0, z: 0, tx: 0, tz: 1 };
    let found = false;
    for (let s = 0; s < g.edges[e].length && !found; s += 4) {
      g.centre(e, s, p);
      const x = p.x + p.tz * (g.edges[e].width / 2 + 6), z = p.z - p.tx * (g.edges[e].width / 2 + 6);
      if (-coastDistance(field, x, z) > 60 && water.wet(x, z)) {
        found = true;
        expect(water.offshore(x, z)).toBeGreaterThan(4);
        expect(water.offshore(x, z)).toBeLessThan(8);
      }
    }
    expect(found).toBe(true);
    // The open sea's corner is a long way from anywhere.
    expect(water.offshore(island.bounds.minX + 5, island.bounds.minZ + 5)).toBeGreaterThan(60);
  });
});

describe('wading and swimming', () => {
  // The coast at x = 0, the sea beyond; wet past the surf.
  const w = { wet: (x: number) => x > 0.8, deck: () => false, shore: (x: number) => -x };
  it('stands in the shallows, armed, and swims out of their depth', () => {
    expect(swimsAt(w, 0.5, 0)).toBe(false);
    expect(swimsAt(w, 1.5, 0)).toBe(false);
    expect(swimsAt(w, WADE_OUT + 0.1, 0)).toBe(true);
    // Deeper by the step while wading, never deeper than a swimmer.
    expect(standHeight(w, 0.75, 1.5, 0)).toBeLessThan(0);
    expect(standHeight(w, 0.75, 1.5, 0)).toBeGreaterThan(-SWIM_DEPTH);
    expect(standHeight(w, 0.75, 30, 0)).toBe(-SWIM_DEPTH);
  });
});

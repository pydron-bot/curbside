import { describe, expect, it } from 'vitest';
import {
  ARRIVE_AT,
  CROSS_AT,
  HANDOFF_KEY,
  HANDOFF_MAX_AGE,
  HANDOFF_VERSION,
  LINK_RUN_ON,
  MIST_FROM,
  crossingRoads,
  mistAt,
  onRoad,
  pointIn,
  readHandoff,
  runOnFor,
  starsAfterCrossing,
  storeHandoff,
  takeHandoff,
  turnFromRoad,
  type Handoff,
  type RoadSpot,
} from '../src/game/crossing';
import { graphFromMap, islandFromMap } from '../src/world/mapIsland';
import { parseMapFile, serializeMapFile } from '../src/world/mapFile';
import { cityMap, lowKeyMap, shippedMap } from '../src/world/shippedMaps';

/**
 * The farthest the camera sees along a bridge, m: the angled view at 852×340
 * at top speed (measured: overhead 103, 1280×720 at most 102).
 */
const WIDEST_VIEW = 132;

const roadsOf = (map: ReturnType<typeof cityMap>) => crossingRoads(map, graphFromMap(map));
const spot = (): RoadSpot => ({ d: 0, lateral: 0, ox: 0, oz: 0 });

describe('the crossing roads', () => {
  const lk = roadsOf(lowKeyMap());
  const city = roadsOf(cityMap());

  it('link Low Key\'s west causeway and the City\'s east bridge, both ways', () => {
    expect(lk.map((r) => r.to)).toEqual(['city', 'northridge']);
    expect(city.map((r) => r.to)).toEqual(['lowkey']);
    // The far ends are the dead ends, the same width (one road with a cut), each running on past its cut.
    expect(lk[0].width).toBe(city[0].width);
    for (const r of [lk[0], city[0]]) {
      expect(r.runOn).toBe(LINK_RUN_ON);
      expect(r.ds[0]).toBeCloseTo(-LINK_RUN_ON, 3);
      expect(r.ds[r.ds.length - 1]).toBeGreaterThan(MIST_FROM);
    }
  });

  it('run on well past anything in view when the crossing comes (and behind on arriving)', () => {
    expect(LINK_RUN_ON - (WIDEST_VIEW - CROSS_AT)).toBeGreaterThan(100);
    expect(LINK_RUN_ON + ARRIVE_AT).toBeGreaterThan(WIDEST_VIEW + 100);
    // The cut is where the causeways ended before (0.68.0), so the mist's where it was.
    const cutAt = (r: (typeof lk)[0]) => pointIn(r, 0, 0);
    expect(Math.hypot(cutAt(lk[0]).x + 764.93, cutAt(lk[0]).z - 163.19)).toBeLessThan(1);
    expect(Math.hypot(cutAt(city[0]).x - 825.4, cutAt(city[0]).z + 24.6)).toBeLessThan(1);
    // A short road runs on less, keeping room for the mist.
    expect(runOnFor(1000)).toBe(LINK_RUN_ON);
    expect(runOnFor(MIST_FROM + 20)).toBe(0);
    expect(runOnFor(MIST_FROM + 120)).toBe(100);
  });

  it('out on the run-on is through the mist', () => {
    const r = city[0];
    const p = pointIn(r, -120, 2);
    const s = onRoad(r, p.x, p.z, spot())!;
    expect(s.d).toBeCloseTo(-120, 0);
    expect(mistAt(s.d)).toBe(1);
    const end = onRoad(r, r.xs[0], r.zs[0], spot())!;
    expect(end.d).toBeCloseTo(-LINK_RUN_ON, 0);
  });

  it('draw no barrier at a linked end, and the bounds stop at the cut', () => {
    const map = lowKeyMap();
    const island = islandFromMap(map);
    const node = (id: string) => map.roads.nodes.find((n) => n.id === id)!;
    const near = (n: { x: number; z: number }) => island.roadEnds.some((e) => Math.hypot(e.x - n.x, e.z - n.z) < 5);
    expect(near(node('n10'))).toBe(false);
    expect(near(node('n11'))).toBe(false);
    const cut = pointIn(lk[0], 0, 0);
    expect(island.bounds.minX).toBeCloseTo(cut.x - 60, 0);
    const cm = cityMap();
    const c = islandFromMap(cm);
    const end = cm.roads.nodes.find((n) => n.link)!;
    expect(c.roadEnds.some((e) => Math.hypot(e.x - end.x, e.z - end.z) < 5)).toBe(false);
    expect(c.bounds.maxX).toBeCloseTo(pointIn(city[0], 0, 0).x + 60, 0);
  });

  it('meet heading the same way: leaving one is arriving on the other', () => {
    const at = pointIn(lk[0], CROSS_AT, 0);
    const out = onRoad(lk[0], at.x, at.z, spot())!;
    const into = pointIn(city[0], ARRIVE_AT, 0);
    const outHeading = Math.atan2(out.ox, out.oz);
    const diff = Math.atan2(Math.sin(into.heading - outHeading), Math.cos(into.heading - outHeading));
    expect(Math.abs(diff)).toBeLessThan(0.1);
  });

  it('places someone along the road and back', () => {
    const r = city[0];
    for (const [d, lat] of [
      [ARRIVE_AT, 3],
      [CROSS_AT, -4],
      [100, 0],
    ]) {
      const p = pointIn(r, d, lat);
      const s = onRoad(r, p.x, p.z, spot())!;
      expect(s.d).toBeCloseTo(d, 0);
      // pointIn's lateral is to the right going in; onRoad's to the right going out.
      expect(s.lateral).toBeCloseTo(-lat, 1);
    }
  });

  it('is nowhere off the road or further in', () => {
    const r = lk[0];
    const p = pointIn(r, 60, 0);
    expect(onRoad(r, p.x + 40, p.z + 40, spot())).toBeNull();
    const far = pointIn(r, MIST_FROM + 60, 0);
    expect(onRoad(r, far.x, far.z, spot())).toBeNull();
  });

  it('keeps the heading against the road, capped', () => {
    expect(turnFromRoad(Math.atan2(1, 0) + 0.2, 1, 0)).toBeCloseTo(0.2);
    expect(turnFromRoad(Math.atan2(1, 0) + 2, 1, 0)).toBeCloseTo(0.6);
    expect(turnFromRoad(Math.atan2(1, 0) - 0.1 + Math.PI * 2, 1, 0)).toBeCloseTo(-0.1);
  });

  it('thickens the mist toward the crossing', () => {
    expect(mistAt(MIST_FROM + 1)).toBe(0);
    expect(mistAt(CROSS_AT)).toBe(1);
    expect(mistAt(ARRIVE_AT)).toBeGreaterThan(0.4);
    expect(mistAt(ARRIVE_AT)).toBeLessThan(0.8);
    expect(mistAt(100)).toBeLessThan(mistAt(60));
  });

  it("are a map file's links: kept in the file, only on a barrier dead end", () => {
    const map = lowKeyMap();
    expect(parseMapFile(serializeMapFile(map)).map!.roads.nodes.find((n) => n.link)?.link).toBe('city');
    const raw = JSON.parse(serializeMapFile(map));
    raw.roads.nodes[0].link = 'city';
    const r = parseMapFile(raw);
    expect(r.map!.roads.nodes[0].link).toBeUndefined();
    expect(r.problems.join()).toMatch(/link/);
  });
});

describe('the stars across', () => {
  it('drop one, but one star stays one', () => {
    expect([0, 1, 2, 3, 4, 5].map(starsAfterCrossing)).toEqual([0, 1, 1, 2, 3, 4]);
    expect(starsAfterCrossing(3.7)).toBe(2);
  });
});

describe('the hand-off', () => {
  const known = { archetype: (a: string) => ['sports', 'sedan'].includes(a), weapon: (w: string) => ['pistol', 'charge'].includes(w) };
  const h: Handoff = {
    v: HANDOFF_VERSION,
    at: 1_000_000,
    from: 'lowkey',
    to: 'city',
    toName: 'THE CITY',
    fromName: 'LOW KEY',
    lateral: 3,
    turn: 0.1,
    car: { archetype: 'sports', paint: 0x33cc99, health: 40, maxHealth: 100, burning: false, speed: 22, flat: 1 },
    footSpeed: 0,
    health: 70,
    armour: 20,
    ammo: [
      ['pistol', 24],
      ['charge', 2],
    ],
    weapon: 'charge',
    stars: 3,
    score: 1234,
    nitro: 0.5,
    hour: 21.5,
    night: 0.8,
    weather: { raining: true, rain: 0.7, wetness: 0.6, target: 0.8, timer: 40, snowing: false, snow: 0, cover: 0 },
  };

  it('reads back what was written, for its world only, while fresh', () => {
    const text = JSON.stringify(h);
    expect(readHandoff(text, 'city', h.at + 5000, known)).toEqual(h);
    expect(readHandoff(text, 'lowkey', h.at + 5000, known)).toBeNull();
    expect(readHandoff(text, 'city', h.at + HANDOFF_MAX_AGE + 1, known)).toBeNull();
    expect(readHandoff('{', 'city', h.at, known)).toBeNull();
    expect(readHandoff(null, 'city', h.at, known)).toBeNull();
  });

  it('checks every field: an unknown car comes across on foot, unknown weapons stay behind', () => {
    const odd = { ...h, car: { ...h.car, archetype: 'hovercraft' }, ammo: [['raygun', 5], ['pistol', -3], ['charge', 2]], weapon: 'raygun', stars: 9, health: 'lots', hour: 30 };
    const r = readHandoff(JSON.stringify(odd), 'city', h.at, known)!;
    expect(r.car).toBeNull();
    expect(r.ammo).toEqual([['charge', 2]]);
    expect(r.weapon).toBeNull();
    expect(r.stars).toBe(5);
    expect(r.health).toBe(100);
    expect(r.hour).toBe(0);
  });

  it('is taken once, from sessionStorage or (blocked) localStorage', () => {
    const mem = () => {
      const d: Record<string, string> = {};
      return { d, getItem: (k: string) => d[k] ?? null, setItem: (k: string, v: string) => void (d[k] = v), removeItem: (k: string) => void delete d[k] };
    };
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    const local = mem();
    expect(storeHandoff(h, { session: blocked, local })).toBe(true);
    expect(local.d[HANDOFF_KEY]).toBeTruthy();
    expect(takeHandoff({ session: blocked, local })).toBe(JSON.stringify(h));
    expect(takeHandoff({ session: blocked, local })).toBeNull();
    expect(storeHandoff(h, { session: blocked, local: null })).toBe(false);
  });
});

describe('the road from Low Key to Northridge', () => {
  const lk = roadsOf(lowKeyMap()).find((r) => r.to === 'northridge')!;
  const nr = roadsOf(shippedMap('northridge')!);

  it('links the east causeway and the south pass both ways, each running on its full run-on', () => {
    expect(lk).toBeDefined();
    expect(nr.map((r) => r.to)).toEqual(['lowkey']);
    for (const r of [lk, nr[0]]) {
      expect(r.runOn).toBe(LINK_RUN_ON);
      expect(r.ds[r.ds.length - 1]).toBeGreaterThan(MIST_FROM);
    }
    // A causeway over the sea on the island's side, a road through a pass on the mountains'.
    expect(lk.bridge).toBe(true);
    expect(nr[0].bridge).toBe(false);
    // The east causeway's cut is where its bridge was out before (0.69.0), so the mist starts where the barrier stood.
    const cut = pointIn(lk, 0, 0);
    expect(Math.hypot(cut.x - 791.24, cut.z + 379.29)).toBeLessThan(1);
  });

  it('draws no barrier at either end; the north road stays closed (a link to a map this build lacks)', () => {
    const map = shippedMap('northridge')!;
    const island = islandFromMap(map);
    const end = map.roads.nodes.find((n) => n.id === 'pass-end')!;
    expect(island.roadEnds.some((e) => Math.hypot(e.x - end.x, e.z - end.z) < 5)).toBe(false);
    expect(nr.some((r) => r.to === 'northpass')).toBe(false);
  });
});

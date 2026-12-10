import { describe, expect, it } from 'vitest';
import { mapContent, placeJobs } from '../src/game/content';
import { SHOP_ITEMS } from '../src/game/modes/shop';
import { SCENE_KINDS } from '../src/game/sceneStarter';
import { MISSION_SCENES, type MissionDef } from '../src/systems/missions';
import { graphSnap } from '../src/world/contentSnap';
import { SIDEWALK_W } from '../src/world/lowKey';
import { CONTENT_LIMITS, contentEmpty, emptyContent, parseContent, serializeContent, type MapContent } from '../src/world/mapContent';
import { parseMapFile, serializeMapFile } from '../src/world/mapFile';
import { graphFromMap } from '../src/world/mapIsland';
import { cityMap, lowKeyMap, shippedMap, testLakeMap } from '../src/world/shippedMaps';

/** The City's content as its map file carries it (mapFiles.test checks the file reads cleanly and canonically). */
const CITY_CONTENT = cityMap().content;

/** Every `at` a job's steps and actions name. */
function placesNamed(j: MissionDef): string[] {
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (typeof v !== 'object' || v === null) return;
    const o = v as Record<string, unknown>;
    if (typeof o.at === 'string') out.push(o.at);
    for (const [k, c] of Object.entries(o)) if (k !== 'intro' && k !== 'outro') walk(c);
  };
  walk(j.steps);
  return out;
}

/** The tags a job spawns (its cars and people). */
function spawned(j: MissionDef): Set<string> {
  const tags = new Set<string>();
  for (const s of j.steps) for (const a of [...(s.start ?? []), ...(s.done ?? [])]) if (a.do === 'spawnCar' || a.do === 'spawnPed') tags.add(a.tag);
  return tags;
}

/** What every map's content must hold together: phones, places and tags a job names exist. */
function expectWired(c: MapContent): void {
  const phones = new Set(c.payphones.map((p) => p.id));
  const places = new Set(c.places.map((p) => p.id));
  for (const j of c.jobs) {
    if (!j.direct) expect(phones.has(j.phone), `${j.id} rings ${j.phone}`).toBe(true);
    for (const at of placesNamed(j)) expect(places.has(at), `${j.id} at ${at}`).toBe(true);
    const tags = spawned(j);
    for (const s of j.steps) {
      const want = [...('tag' in s && s.tag ? [s.tag] : []), ...('tags' in s ? s.tags : [])];
      // The opening's getaway is lent, not spawned.
      for (const t of want) expect(tags.has(t) || (j.direct === true && t === 'getaway'), `${j.id}: ${t}`).toBe(true);
    }
    for (const item of j.shelf ?? []) expect(SHOP_ITEMS.some((i) => i.id === item), `${j.id} shelves ${item}`).toBe(true);
  }
  for (const a of c.arcs) if (a.phone) expect(phones.has(a.phone)).toBe(true);
}

describe('map content: the City', () => {
  it('keeps the story jobs, ids and order', () => {
    expect(CITY_CONTENT.jobs.map((j) => j.id)).toEqual([
      's1-wrongstop', 's2-noise', 's3-quiet', 's4-problems', 's5-ribbon', 's6-quietest', 's7-nokerb', 's8-doner', 's9-openmic', 's10-permission', 's11-alarmcall', 's12-loudest',
      'm1-audition', 'm2-tuna', 'm3-saints', 'm4-parcels', 'm5-vans', 'm6-midnight', 'm7-collector', 'm8-lastcall', 'm9-fineprint', 'm10-fallen', 'm11-towaway', 'm12-papertrail', 'm13-noparking',
    ]);
    expect(CITY_CONTENT.jobs.filter((j) => j.opening).map((j) => j.id)).toEqual(['s1-wrongstop']);
    expect(CITY_CONTENT.jobs.filter((j) => j.opensSideModes).map((j) => j.id)).toEqual(['s2-noise']);
    expect(CITY_CONTENT.jobs.filter((j) => j.shelf).map((j) => [j.id, j.shelf])).toEqual([['s5-ribbon', ['ammo-charge']]]);
    expect(CITY_CONTENT.arcs.map((a) => a.id)).toEqual(['main', 'night']);
    expect(CITY_CONTENT.contracts?.calls).toHaveLength(2);
  });

  it('every job rings a payphone there is, stands at places there are and spawns what it names', () => {
    expectWired(CITY_CONTENT);
    // Pike's stop is a shelter the dressing puts up; the safehouse, export bay and yard are places with their roles.
    const roles = CITY_CONTENT.places.flatMap((p) => (p.role ? [p.role] : []));
    expect(roles.sort()).toEqual(['exports', 'safehouse', 'yard']);
    expect(CITY_CONTENT.places.find((p) => p.id === 'pike-stop')?.shelter).toBe(true);
  });

  it('every scene a job can start is one the scene starter knows', () => {
    expect([...MISSION_SCENES].sort()).toEqual(Object.keys(SCENE_KINDS).sort());
  });

  it("resolves on its roads, with each job's places filled in", () => {
    const c = mapContent(cityMap());
    expect(c.safehouse).toMatchObject({ x: 26, z: 9.5 });
    expect(c.docks).toMatchObject({ id: 'docks', halfWidth: 3.6, halfLength: 4.6 });
    // The yard follows the export bay.
    expect(c.yard).toEqual({ x: c.docks!.x, z: c.docks!.z });
    for (const j of placeJobs(c)) expect(placesNamed(j), j.id).toEqual([]);
  });
});

describe('map content: reading', () => {
  const read = (raw: unknown) => {
    const problems: string[] = [];
    return { c: parseContent(raw, problems), problems };
  };
  const job = (over: Record<string, unknown> = {}) => ({ id: 'j1', title: 'A JOB', phone: 'p1', reward: 100, intro: [], outro: [], steps: [{ kind: 'enter', text: 'GET IN' }], ...over });

  it('none is empty; not an object is a problem, not a throw', () => {
    expect(contentEmpty(read(undefined).c)).toBe(true);
    expect(read(undefined).problems).toEqual([]);
    expect(read(7).problems).toEqual(['content: not an object']);
    expect(read({ payphones: 'x' }).problems).toEqual(['content.payphones: not a list']);
  });

  it('drops a bad entry with its reason and keeps the rest', () => {
    const { c, problems } = read({
      payphones: [{ id: 'p1', x: 1, z: 2 }, { id: 'p2', x: 'one', z: 2 }, { id: 'p1', x: 3, z: 4 }],
      frenzies: [{ id: 'f1', x: 0, z: 0, goal: 'juggling', target: 3, seconds: 30 }],
      races: [{ id: 'r1', name: 'ONE', points: [[0, 0]] }],
    });
    expect(c.payphones.map((p) => p.id)).toEqual(['p1']);
    expect(c.frenzies).toEqual([]);
    expect(c.races).toEqual([]);
    expect(problems).toHaveLength(4);
    expect(problems.every((p) => /^content\.(payphones|frenzies|races)\[\d\]: /.test(p))).toBe(true);
  });

  it('drops a job whole for a bad step, a phone or place that is not there, or a tag nothing spawns', () => {
    const { c, problems } = read({
      payphones: [{ id: 'p1', x: 0, z: 0 }],
      places: [{ id: 'home', x: 5, z: 5 }],
      arcs: [{ id: 'main', name: 'Story' }],
      jobs: [
        job(),
        job({ id: 'j2', steps: [{ kind: 'juggle', text: 'X' }] }),
        job({ id: 'j3', phone: 'p9' }),
        job({ id: 'j4', steps: [{ kind: 'goto', at: 'nowhere', text: 'GO' }] }),
        job({ id: 'j5', steps: [{ kind: 'knockOut', tag: 'ghost', text: 'HIT IT' }] }),
        job({ id: 'j6', steps: [{ kind: 'goto', at: 'home', off: [1, 2], text: 'HOME' }] }),
      ],
    });
    expect(c.jobs.map((j) => j.id)).toEqual(['j1', 'j6']);
    expect(problems.map((p) => p.slice(0, 16))).toEqual(['content.jobs[1]:', 'content.jobs[2]:', 'content.jobs[3]:', 'content.jobs[4]:']);
  });

  it('wants arcs before their jobs, a yard for tow contracts, one opening and caps on every list', () => {
    const { c, problems } = read({
      payphones: Array.from({ length: CONTENT_LIMITS.payphones + 1 }, (_, i) => ({ id: `p${i}`, x: i, z: 0 })),
      contracts: { calls: [[{ who: 'VEX', text: 'Hi.' }]] },
      jobs: [job({ arc: 'night' })],
    });
    expect(c.payphones).toHaveLength(CONTENT_LIMITS.payphones);
    expect(c.contracts).toBeNull();
    expect(c.jobs).toEqual([]);
    expect(problems.some((p) => p.startsWith('content.payphones:'))).toBe(true);
    expect(problems.some((p) => p.startsWith('content.contracts'))).toBe(true);
    expect(problems.some((p) => p.startsWith('content.jobs[0]'))).toBe(true);
  });

  it('writes canonically: what it reads back is what it wrote', () => {
    const raw = { places: [{ id: 'home', x: 1.23456, z: -2, snap: 'pavement', role: 'safehouse' }], payphones: [{ id: 'p1', x: 3, z: 4, snap: 'pavement' }], arcs: [{ id: 'main', name: 'Story' }], jobs: [job()] };
    const { c } = read(raw);
    const text = serializeContent(c);
    // To the centimetre.
    expect(JSON.parse(text).places[0].x).toBe(1.23);
    expect(serializeContent(read(JSON.parse(text)).c)).toBe(text);
    expect(serializeContent(emptyContent())).toBe('{\n\n}');
  });
});

describe('map content: Low Key', () => {
  const g = graphFromMap(lowKeyMap());
  const snap = graphSnap(g);
  const c = mapContent(lowKeyMap());
  const hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1, y: 0 };
  /** Distance from the nearest road's centreline and that road's half-width. */
  const offRoad = (x: number, z: number) => {
    const h = g.nearest(x, z, 60, hit)!;
    return { d: h.dist, half: g.edges[h.edge].width / 2, node: h.node };
  };

  it('ships a starter set: a safehouse, a tow yard, payphones, races, frenzies, packages and a few jobs, all of it read', () => {
    const problems: string[] = [];
    const read = parseMapFile(serializeMapFile(lowKeyMap()));
    problems.push(...read.problems);
    expect(problems).toEqual([]);
    const lk = lowKeyMap().content;
    expect(c.safehouse).not.toBeNull();
    expect(c.yard).not.toBeNull();
    expect(c.docks).toBeNull();
    expect(lk.payphones.length).toBeGreaterThanOrEqual(3);
    expect(lk.races.length).toBeGreaterThanOrEqual(2);
    expect(lk.frenzies.length).toBeGreaterThanOrEqual(3);
    expect(lk.packages.length).toBeGreaterThanOrEqual(8);
    expect(lk.jobs.length).toBeGreaterThanOrEqual(2);
    expect(lk.contracts).toBeNull();
    expectWired(lk);
  });

  it('puts the payphones, frenzies and safehouse on pavements and the yard at a kerb, facing the right way', () => {
    for (const p of [...c.payphones, ...c.frenzies, c.safehouse!]) {
      const o = offRoad(p.x, p.z);
      expect(o.node, p.id).toBe(-1);
      expect(Math.abs(o.d - (o.half + SIDEWALK_W / 2)), p.id).toBeLessThan(0.05);
    }
    // The safehouse faces off the street: its way in leads away from the road.
    const h = c.safehouse!;
    const before = offRoad(h.x - Math.sin(h.heading), h.z - Math.cos(h.heading)).d;
    expect(before).toBeLessThan(offRoad(h.x, h.z).d);
    // The yard is a car's kerb, facing the traffic on that side (its right toward the kerb).
    const y = c.places.find((p) => p.role === 'yard')!;
    const oy = offRoad(y.x, y.z);
    expect(Math.abs(oy.d - (oy.half - 1.3))).toBeLessThan(0.05);
    const toKerb = offRoad(y.x - Math.cos(y.heading), y.z + Math.sin(y.heading)).d;
    expect(toKerb).toBeGreaterThan(oy.d);
  });

  it('puts the race checkpoints on the roads, the start in a lane facing the first, legs measured by road', () => {
    for (const r of c.races) {
      for (const [x, z] of r.points) expect(g.onRoad(x, z), r.id).toBe(true);
      expect(g.onRoad(r.start.x, r.start.z), r.id).toBe(true);
      const [a, b] = r.points;
      expect(Math.cos(r.start.heading - Math.atan2(b[0] - a[0], b[1] - a[1])), r.id).toBeGreaterThan(0.5);
      r.legs.forEach((l, i) => expect(l, `${r.id} leg ${i}`).toBeGreaterThanOrEqual(Math.hypot(r.points[i + 1][0] - r.points[i][0], r.points[i + 1][1] - r.points[i][1]) - 1e-6));
    }
  });

  it('snapping a snapped point leaves it where it is', () => {
    for (const p of c.payphones) {
      const q = snap.point('pavement', p.x, p.z);
      expect(Math.hypot(q.x - p.x, q.z - p.z), p.id).toBeLessThan(0.01);
    }
    for (const r of c.races) for (const [x, z] of r.points) expect(Math.hypot(snap.road(x, z).x - x, snap.road(x, z).z - z)).toBeLessThan(0.01);
  });

  it("resolves every job's places (nothing `at` left)", () => {
    for (const j of placeJobs(c)) expect(placesNamed(j), j.id).toEqual([]);
  });
});

describe('map content: Northridge', () => {
  const map = shippedMap('northridge')!;
  const g = graphFromMap(map);
  const c = mapContent(map);
  const hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1, y: 0 };

  it('ships a starter set like Low Key’s, all of it read, payphones on pavements, races on the roads', () => {
    expect(parseMapFile(serializeMapFile(map)).problems).toEqual([]);
    const nr = map.content;
    expect(c.safehouse).not.toBeNull();
    expect(c.yard).not.toBeNull();
    expect(nr.payphones.length).toBeGreaterThanOrEqual(3);
    expect(nr.races.length).toBeGreaterThanOrEqual(2);
    expect(nr.frenzies.length).toBeGreaterThanOrEqual(3);
    expect(nr.packages.length).toBeGreaterThanOrEqual(8);
    expect(nr.jobs.length).toBeGreaterThanOrEqual(3);
    expectWired(nr);
    for (const p of [...c.payphones, ...c.frenzies, c.safehouse!]) {
      const h = g.nearest(p.x, p.z, 60, hit)!;
      expect(Math.abs(h.dist - (g.edges[h.edge].width / 2 + SIDEWALK_W / 2)), p.id).toBeLessThan(0.05);
    }
    for (const r of c.races) for (const [x, z] of r.points) expect(g.onRoad(x, z), r.id).toBe(true);
    // The gravel rally runs on gravel.
    const rally = c.races.find((r) => r.id === 'race-gravel')!;
    for (const [x, z] of rally.points) expect(g.edges[g.nearest(x, z, 20, hit)!.edge].kind).toBe('gravel');
    for (const j of placeJobs(c)) expect(placesNamed(j), j.id).toEqual([]);
  });
});

describe('map content: a map without any', () => {
  it('testlake has none, and resolves to nothing to play', () => {
    expect(contentEmpty(testLakeMap().content)).toBe(true);
    const c = mapContent(testLakeMap());
    expect([c.safehouse, c.docks, c.yard, c.contracts]).toEqual([null, null, null, null]);
    expect([c.payphones, c.frenzies, c.packages, c.races, c.gangs, c.jobs].every((l) => l.length === 0)).toBe(true);
  });
});

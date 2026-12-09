/**
 * One-shot: writes the City's content (src/world/maps/cityContent.json) from
 * the code tables it replaced (stage 3 of docs/MAP_FORMAT.md): the story
 * jobs, payphones, safehouse, docks, frenzies, packages, races, gangs and
 * Vex's tow contracts. Points a job takes from the docks or the safehouse
 * become `at` those places (found by moving them and seeing what follows);
 * the rest are written where they are, with the snap hint their distance
 * from the road says. Runs the game's modules through Vite.
 *
 *   node tools/content/cityContent.mjs
 */
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const load = (p) => server.ssrLoadModule(p);
try {
  const { buildMissions } = await load('/src/systems/missionsData.ts');
  const places = await load('/src/game/modes/places.ts');
  const { buildCity } = await load('/src/world/civic.ts');
  const { NO_EDITS } = await load('/src/world/mapEdits.ts');
  const { FRENZIES } = await load('/src/game/modes/frenzies.ts');
  const { PACKAGE_SPOTS } = await load('/src/game/modes/packages.ts');
  const { RACES } = await load('/src/game/modes/races.ts');
  const { GANGS, placeHangouts } = await load('/src/game/gangs.ts');
  const { VEX_CALLS } = await load('/src/game/modes/serviceMode.ts');
  const { OPENING_JOB, SIDE_MODES_AFTER } = await load('/src/game/opening.ts');
  const { CHARGE_JOB } = await load('/src/game/modes/shop.ts');
  const { NIGHT_PHONE } = await load('/src/systems/missions.ts');
  const { parseContent, serializeContent } = await load('/src/world/mapContent.ts');

  const city = buildCity(1337, NO_EDITS);
  const docks = places.placeDocks(city);
  const safehouse = places.placeSafehouse(NO_EDITS);
  const pike = places.corePavement(3, 11, 1, 0.5);
  const B = 64;
  const near = (a, b) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.z - b.z) < 1e-6;
  // Distance from the nearest road's centreline: 5.5 a kerb (a parked car), 9.5 the walking line.
  const snapOf = (x, z) => {
    const d = Math.min(Math.abs(x - Math.round(x / B) * B), Math.abs(z - Math.round(z / B) * B));
    if (Math.abs(d - 5.5) < 0.01) return 'kerb';
    if (Math.abs(d - 9.5) < 0.01) return 'pavement';
    return undefined;
  };
  // [right, ahead] of p in the frame of a place facing h (right of travel is (-cos h, sin h)).
  const offIn = (o, h, p) => {
    const dx = p.x - o.x;
    const dz = p.z - o.z;
    return [-Math.cos(h) * dx + Math.sin(h) * dz, Math.sin(h) * dx + Math.cos(h) * dz];
  };

  // The jobs three times: as placed, with the docks moved, with the safehouse moved.
  const shift = (p, by) => ({ ...p, x: p.x + by, z: p.z + by });
  const base = buildMissions(docks, safehouse, NO_EDITS);
  const byDocks = buildMissions(shift(docks, 1000), safehouse, NO_EDITS);
  const bySafe = buildMissions(docks, shift(safehouse, 1000), NO_EDITS);
  const crossings = (list) => list.map(([ix, iz]) => [ix * B, iz * B]);
  const fix = (o, d, s) => {
    if (Array.isArray(o)) return o.map((c, i) => fix(c, d[i], s[i]));
    if (typeof o !== 'object' || o === null) return o;
    const r = {};
    for (const [k, v] of Object.entries(o)) {
      if (k === 'route') r.route = crossings(v);
      else if (k === 'nodes' && o.kind === 'race') r.points = crossings(v);
      else r[k] = fix(v, d[k], s[k]);
    }
    if (typeof o.x === 'number' && typeof o.z === 'number') {
      if (d.x !== o.x) {
        r.at = 'docks';
        if (!near(o, docks)) r.off = offIn(docks, docks.heading, o);
      } else if (s.x !== o.x) {
        r.at = 'safehouse';
        if (!near(o, safehouse)) r.off = offIn(safehouse, 0, o);
      } else if (near(o, pike)) r.at = 'pike-stop';
      else {
        const snap = snapOf(o.x, o.z);
        if (snap) r.snap = snap;
      }
      if (r.at) {
        delete r.x;
        delete r.z;
      }
    }
    return r;
  };
  const jobs = base.map((m, i) => {
    const j = fix(m, byDocks[i], bySafe[i]);
    if (m.id === OPENING_JOB) j.opening = true;
    if (m.id === SIDE_MODES_AFTER) j.opensSideModes = true;
    if (m.id === CHARGE_JOB) j.shelf = ['ammo-charge'];
    return j;
  });

  const tokens = new Map(places.placeFrenzyTokens(NO_EDITS).map((t) => [t.id, t]));
  const hangouts = placeHangouts(GANGS, NO_EDITS);
  const content = {
    places: [
      { id: 'safehouse', x: safehouse.x, z: safehouse.z, snap: 'pavement', role: 'safehouse' },
      { id: 'docks', x: docks.x, z: docks.z, heading: docks.heading, role: 'exports', bay: [docks.halfWidth, docks.halfLength] },
      { id: 'yard', at: 'docks', role: 'yard' },
      { id: 'pike-stop', x: pike.x, z: pike.z, snap: 'pavement', shelter: true },
    ],
    payphones: places.placePayphones(NO_EDITS).map((p) => ({ id: p.id, x: p.x, z: p.z, snap: 'pavement' })),
    frenzies: FRENZIES.map((f) => ({ id: f.id, x: tokens.get(f.id).x, z: tokens.get(f.id).z, snap: 'pavement', goal: f.goal, target: f.target, seconds: f.seconds, ...(f.gift ? { gift: f.gift } : {}) })),
    packages: PACKAGE_SPOTS.map(([x, z, where]) => ({ x, z, where })),
    races: RACES.map((r) => ({ id: r.id, name: r.name, points: crossings(r.nodes) })),
    gangs: GANGS.map((g) => ({
      id: g.id,
      name: g.name,
      turf: g.turf,
      shirt: g.shirt,
      pants: g.pants,
      bodies: [...g.bodies],
      hangouts: hangouts.filter((h) => h.gang === g).map((h) => ({ x: h.x, z: h.z, snap: 'pavement', crew: h.members.map((m) => [m.x, m.z]) })),
    })),
    arcs: [
      { id: 'main', name: 'Main story: Keep It Loud' },
      { id: 'night', name: 'Night Shift', phone: NIGHT_PHONE },
    ],
    contracts: { calls: VEX_CALLS.map((c) => c.map((l) => ({ ...l }))) },
    jobs,
  };
  const problems = [];
  const parsed = parseContent(JSON.parse(JSON.stringify(content)), problems);
  if (problems.length) throw new Error(problems.join('\n'));
  writeFileSync(new URL('../../src/world/maps/cityContent.json', import.meta.url), `${serializeContent(parsed)}\n`);
  console.log(`wrote ${parsed.jobs.length} jobs, ${parsed.payphones.length} payphones, ${parsed.frenzies.length} frenzies, ${parsed.packages.length} packages, ${parsed.races.length} races`);
} finally {
  await server.close();
}

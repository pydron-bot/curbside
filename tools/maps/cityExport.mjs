/**
 * Writes The City as a map file (src/world/maps/city-graph.json; stage 5 of
 * docs/MAP_FORMAT.md) from the grid generator: its roads as a graph (every
 * junction a node, every block side an edge, lights where the grid had them,
 * stop signs at the rest, the ring road a main road), the blocks' grounds
 * (the yards between buildings, parks, plazas, car parks), the districts as
 * named areas, every building as a city lot in its district's style, the
 * police station and hospital buildings, the fire station, the respray
 * booths, the street lamps, furniture, trees and clutter, the park water
 * (fountains, sprinklers), the parked cars by the spawn, and the content (maps/cityContent.json) folded in. What the
 * graph engine places by itself (traffic lights, stop and street signs, bus
 * stops, carts, road works, crates, ramps) is left out. Runs the game's
 * modules through Vite.
 *
 *   node tools/maps/cityExport.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const OUT = 'src/world/maps/city-graph.json';
/** Kinds the file keeps (the rest the engine places at load). */
const KEEP = new Set([
  'streetlamp', 'hydrant', 'bench', 'trash_bin', 'bollard', 'newspaper_box', 'mailbox', 'dumpster', 'tree_round', 'tree_tall', 'palm',
  'parking_meter', 'planter', 'bike_rack', 'recycling_bin', 'shopping_cart', 'cafe_table', 'vending_machine', 'atm',
  'food_cart_hotdog', 'food_cart_coffee', 'fruit_stand',
  'shrub', 'shrub_flower', 'hedge', 'potted_plant', 'trash_bags', 'cardboard_boxes', 'tyres', 'mattress', 'milk_crates', 'old_sofa', 'loose_litter', 'old_fridge',
]);
/** The land runs this far past the ring road's centreline (its far sidewalk and a quay), m. */
const QUAY = 18;

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const load = (p) => server.ssrLoadModule(p);
try {
  const { buildCity } = await load('/src/world/civic.ts');
  const { NO_EDITS } = await load('/src/world/mapEdits.ts');
  const { BLOCK_SIZE, HALF_EXTENT, BLOCKS_PER_SIDE, ROAD_WIDTH, lotBytes, isCarPark, mergedAway } = await load('/src/world/city.ts');
  const { DISTRICT_NAMES } = await load('/src/world/districts.ts');
  const { hasSignals } = await load('/src/world/signals.ts');
  const { canLeave } = await load('/src/world/roads.ts');
  const { placePickups } = await load('/src/world/pickups.ts');
  const { placeCityRamps } = await load('/src/world/ramps.ts');
  const { dressCity } = await load('/src/world/dressing.ts');
  const { placeSprayShops, placeFireStation, FIREHOUSE_W, FIREHOUSE_D } = await load('/src/world/landmarks.ts');
  const { placeStation } = await load('/src/world/landmarks.ts');
  const { placeHospital } = await load('/src/world/streetSpots.ts');
  const { planParkWater, sprinklerHeading } = await load('/src/world/parkWater.ts');
  const { parseMapFile, serializeMapFile } = await load('/src/world/mapFile.ts');

  const city = buildCity(1337, NO_EDITS);
  const N = BLOCKS_PER_SIDE / 2;
  const B = BLOCK_SIZE;
  const r2 = (v) => Math.round(v * 100) / 100;

  // --- Roads: a node at every junction, an edge along every block side.
  const nid = (ix, iz) => `j${ix + N}_${iz + N}`;
  const ring = (ix, iz) => Math.abs(ix) === N || Math.abs(iz) === N;
  const nodes = [];
  for (let iz = -N; iz <= N; iz++) {
    for (let ix = -N; ix <= N; ix++) {
      const n = { id: nid(ix, iz), x: ix * B, z: iz * B };
      const corner = Math.abs(ix) === N && Math.abs(iz) === N;
      if (hasSignals(ix, iz)) n.control = 'signal';
      else if (!corner) n.control = 'stop';
      nodes.push(n);
    }
  }
  const edges = [];
  const edge = (ax, az, bx, bz, dirAB, dirBA) => {
    const ab = canLeave(ax, az, dirAB);
    const ba = canLeave(bx, bz, dirBA);
    const e = { id: `r${edges.length}`, a: nid(ax, az), b: nid(bx, bz), style: 'street', width: ROAD_WIDTH, lanes: [ab || !ba ? 1 : 0, ba || !ab ? 1 : 0] };
    if (!ab && !ba) e.access = 'closed';
    // The ring road is the main road: the streets off it give way.
    if (ring(ax, az) && ring(bx, bz) && (ax === bx ? Math.abs(ax) === N : Math.abs(az) === N)) e.major = true;
    edges.push(e);
  };
  for (let iz = -N; iz <= N; iz++) for (let ix = -N; ix < N; ix++) edge(ix, iz, ix + 1, iz, 1, 3);
  for (let ix = -N; ix <= N; ix++) for (let iz = -N; iz < N; iz++) edge(ix, iz, ix, iz + 1, 2, 0);

  // --- Ground: the city's land paved, then each open block's ground on it.
  const L = HALF_EXTENT + QUAY;
  const rect = (r) => [[r2(r.minX), r2(r.minZ)], [r2(r.maxX), r2(r.minZ)], [r2(r.maxX), r2(r.maxZ)], [r2(r.minX), r2(r.maxZ)]];
  const surfaces = [{ id: 'city', kind: 'paved', poly: rect({ minX: -L, minZ: -L, maxX: L, maxZ: L }) }];
  const bytes = lotBytes(city);
  city.blocks.forEach((b, i) => {
    if (b.kind === 'buildings' || mergedAway(b)) return;
    const kind = b.kind === 'park' ? 'park' : b.kind === 'lot' ? 'waste' : isCarPark(city, bytes, i) ? 'carpark' : 'plaza';
    // Its seed as the grid's ground had it (a park's court where the trees and clutter kept clear of it).
    surfaces.push({ id: `${kind}-${b.bx}-${b.bz}`, kind, seed: bytes[i] / 255, poly: rect(b.interior) });
  });

  // --- Areas: each district's blocks traced into outlines (to the road centrelines; the outer ones out to the quay).
  const areas = [];
  const label = (bx, bz) => (bx < 0 || bz < 0 || bx >= BLOCKS_PER_SIDE || bz >= BLOCKS_PER_SIDE ? null : city.blocks.find((b) => b.bx === bx && b.bz === bz).district);
  const seen = new Set();
  const pieces = [];
  for (let bz = 0; bz < BLOCKS_PER_SIDE; bz++) {
    for (let bx = 0; bx < BLOCKS_PER_SIDE; bx++) {
      if (seen.has(`${bx},${bz}`)) continue;
      const d = label(bx, bz);
      const cells = [];
      const stack = [[bx, bz]];
      seen.add(`${bx},${bz}`);
      while (stack.length) {
        const [x, z] = stack.pop();
        cells.push([x, z]);
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const k = `${x + dx},${z + dz}`;
          if (seen.has(k) || label(x + dx, z + dz) !== d) continue;
          seen.add(k);
          stack.push([x + dx, z + dz]);
        }
      }
      pieces.push({ d, cells });
    }
  }
  // Grid corners (block lines) → world, the outermost pushed out to the quay.
  const line = (k) => (k === 0 ? -L : k === BLOCKS_PER_SIDE ? L : -HALF_EXTENT + k * B);
  // Inner pieces first (the first outline holding a point wins, and a piece's outline skips its holes).
  pieces.sort((a, b) => a.cells.length - b.cells.length);
  for (const p of pieces) {
    const inside = new Set(p.cells.map(([x, z]) => `${x},${z}`));
    const has = (x, z) => inside.has(`${x},${z}`);
    // Boundary edges, walked clockwise with the piece on the right; keep the outer loop (the longest).
    const next = new Map();
    for (const [x, z] of p.cells) {
      if (!has(x, z - 1)) next.set(`${x},${z}`, [x + 1, z]);
      if (!has(x + 1, z)) next.set(`${x + 1},${z}`, [x + 1, z + 1]);
      if (!has(x, z + 1)) next.set(`${x + 1},${z + 1}`, [x, z + 1]);
      if (!has(x - 1, z)) next.set(`${x},${z + 1}`, [x, z]);
    }
    const loops = [];
    const used = new Set();
    for (const start of next.keys()) {
      if (used.has(start)) continue;
      const loop = [];
      let k = start;
      while (!used.has(k)) {
        used.add(k);
        const [x, z] = k.split(',').map(Number);
        loop.push([x, z]);
        const n = next.get(k);
        k = `${n[0]},${n[1]}`;
      }
      loops.push(loop);
    }
    loops.sort((a, b) => b.length - a.length);
    // Drop the points mid-way along a straight run.
    const pts = loops[0].filter((q, i, a) => {
      const p0 = a[(i + a.length - 1) % a.length];
      const p1 = a[(i + 1) % a.length];
      return (q[0] - p0[0]) * (p1[1] - q[1]) - (q[1] - p0[1]) * (p1[0] - q[0]) !== 0;
    });
    areas.push({ id: `${p.d}-${areas.length}`, name: DISTRICT_NAMES[p.d], style: p.d, poly: pts.map(([x, z]) => [r2(line(x)), r2(line(z))]) });
  }

  // --- Lots: the buildings in their districts' style (the station and the hospital among them), the firehouse.
  const SIDE_ROT = [Math.PI, Math.PI / 2, 0, -Math.PI / 2];
  const lots = city.buildings.map((b, i) => {
    const w = b.maxX - b.minX;
    const d = b.maxZ - b.minZ;
    const rot = b.civic ? SIDE_ROT[b.front ?? 2] : 0;
    // Frontage across the facing: a quarter turn swaps the sides.
    const odd = Math.abs(Math.sin(rot)) > 0.5;
    // Unrounded (the file keeps a city lot's numbers whole): the buildings' plans are keyed on their exact corners.
    const lot = { id: b.civic ? b.civic : `b${i}`, kind: b.civic ?? 'building', x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2, rot, w: odd ? d : w, d: odd ? w : d, h: b.height, style: b.district, seed: b.tint };
    const r = b.roofBox;
    if (!b.civic) lot.box = r ? [r.minX - b.minX, r.minZ - b.minZ, r.maxX - r.minX, r.maxZ - r.minZ, r.height] : [];
    return lot;
  });
  const fire = placeFireStation(city);
  if (fire) {
    lots.push({ id: 'firehouse', kind: 'fire', x: r2(fire.frontX), z: r2(fire.frontZ - FIREHOUSE_D / 2), rot: 0, w: FIREHOUSE_W, d: FIREHOUSE_D, h: 7, wall: 0, roof: 0, seed: 0.5 });
  }

  // --- Places.
  const spot = (s) => ({ x: r2(s.x), z: r2(s.z), heading: s.heading });
  const police = placeStation(city);
  const hospital = placeHospital(city);
  const places = {
    spawn: { x: 9.5, z: 9.5, heading: 0 },
    police: { ...spot(police), bays: (police.bays ?? []).map(spot) },
    hospital: { ...spot(city.hospital ?? hospital), bays: (city.hospital?.bays ?? []).map(spot), bayX: r2(hospital.bayX), bayZ: r2(hospital.bayZ) },
    sprays: placeSprayShops(city).map(spot),
  };
  if (fire) places.fire = { ...spot(fire), bays: fire.bays.map(spot), frontX: r2(fire.frontX), frontZ: r2(fire.frontZ) };

  // --- Street props the file keeps.
  const dressing = dressCity(city, placePickups(1337, NO_EDITS), placeCityRamps(1337, NO_EDITS));
  const props = dressing.street.props
    .filter((p) => KEEP.has(p.kind))
    .map((p) => ({ kind: p.kind, x: r2(p.x), z: r2(p.z), heading: p.heading, ...(p.scale === 1 ? {} : { scale: p.scale }), ...(p.tint ? { tint: p.tint } : {}) }));

  // Park water: a fountain in each open plaza, the sprinklers on the lawns (their cycles are seeded at load).
  const water = planParkWater(city, dressing.solids);
  const fountains = water.fountains.map((f) => ({ x: r2(f.x), z: r2(f.z) }));
  const sprinklers = water.sprinklers.map((q) => ({ x: r2(q.x), z: r2(q.z), heading: sprinklerHeading(q.facing) }));

  // The cars parked round the spawn (main.ts's), less who drives them.
  const parking = [
    [5.5, -14, Math.PI], [-5.5, 16, 0], [20, 5.5, Math.PI / 2], [-11, 0, Math.PI / 2], [5.5, 34, Math.PI], [-20, -5.8, Math.PI / 2],
  ].map(([x, z, heading]) => ({ x, z, heading }));

  const content = JSON.parse(readFileSync('src/world/maps/cityContent.json', 'utf8'));
  const raw = { format: 'curbside-map', version: 1, id: 'city', name: 'The City', author: '', seed: 1337, places, surfaces, areas, roads: { nodes, edges }, lots, pads: [], piers: [], boats: [], slips: [], parking, props, fountains, sprinklers, content };
  const { map, problems } = parseMapFile(raw);
  if (!map) throw new Error(`the city doesn't read: ${problems.join('; ')}`);
  if (problems.length) console.warn(problems.join('\n'));
  writeFileSync(OUT, serializeMapFile(map));
  console.log(`${OUT}: ${nodes.length} nodes, ${edges.length} roads, ${surfaces.length} grounds, ${areas.length} areas, ${lots.length} lots, ${props.length} props, ${fountains.length} fountains, ${sprinklers.length} sprinklers`);
} finally {
  await server.close();
}

/**
 * The graph map editor's CHECKS and CHANGES (docs/systems/map-editor.md).
 * Checks: what the file's reader would drop or complain about
 * (`parseMapFile`'s problems, each pointed at its entry where it names
 * one), plus what reads fine but plays badly: no roads, junctions cut off
 * from the rest, one-way streets traffic can't get out of, roads that cross
 * with no junction, roads or the spawn in the water, content far from any
 * road, buildings on the road. Changes: the map against the one it was
 * opened from, entry by entry where entries have ids, section by section
 * where they don't, each with how to revert it. Pure.
 */
import { parseMapFile, serializeMapFile, mapExtent, MAP_MAX_EXTENT, type MapEdge, type MapFile, type MapNode } from '../world/mapFile';
import { edgeById, nodeById, type GraphSel, type ItemList, type PlaceKey } from './graphEditor';
import { CurveCache, RoadIndex, groundAt, isWet, rectCorners } from './graphEditorPick';
import type { Point } from './mapView';
import { mapParkWater } from '../world/parkWater';

export interface MapCheck {
  /** `error`: the reader drops or refuses something; `warn`: it reads, but plays badly. */
  level: 'error' | 'warn';
  text: string;
  /** What it's about, to select and jump to. */
  sel?: GraphSel;
  at?: Point;
}

/** Content this far from a drivable road snaps a long way (or nowhere sensible), m. */
export const CONTENT_ROAD_REACH = 40;
/** A race checkpoint this far off the road, m. */
export const CHECKPOINT_REACH = 30;
/** The spawn this far from any road, m. */
export const SPAWN_REACH = 30;

const drivable = (e: MapEdge) => !e.access;

/** Every check on a map, errors first. */
export function checkMap(map: MapFile, curves = new CurveCache()): MapCheck[] {
  const out: MapCheck[] = [];
  // What the reader says, reading the file this map writes.
  const read = parseMapFile(serializeMapFile(map));
  if (!read.map) {
    const ext = mapExtent(map);
    out.push({ level: 'error', text: read.problems[read.problems.length - 1] ?? "the map doesn't read", at: { x: (ext.minX + ext.maxX) / 2, z: (ext.minZ + ext.maxZ) / 2 } });
  }
  for (const pr of read.map ? read.problems : read.problems.slice(0, -1)) out.push({ level: 'error', text: pr, ...problemTarget(map, pr) });
  const ext = mapExtent(map);
  if (read.map && (ext.maxX - ext.minX > MAP_MAX_EXTENT * 0.98 || ext.maxZ - ext.minZ > MAP_MAX_EXTENT * 0.98)) {
    out.push({ level: 'warn', text: `the map is ${Math.round(ext.maxX - ext.minX)} × ${Math.round(ext.maxZ - ext.minZ)} m, close to the ${MAP_MAX_EXTENT} m cap` });
  }
  const { edges } = map.roads;
  if (!edges.some(drivable)) out.push({ level: 'error', text: 'no roads to drive: draw some with the ROAD tool', at: { x: map.places.spawn.x, z: map.places.spawn.z } });
  out.push(...roadChecks(map, curves));
  const index = new RoadIndex(map, curves, drivable);
  const anyRoad = new RoadIndex(map, curves);
  // The spawn.
  const sp = map.places.spawn;
  if (isWet(groundAt(map, sp.x, sp.z)) && !anyRoad.onRoad(sp.x, sp.z)) out.push({ level: 'warn', text: 'the spawn is in the water', sel: { kind: 'place', which: 'spawn' } });
  else if (edges.length && !index.nearest(sp.x, sp.z, SPAWN_REACH)) out.push({ level: 'warn', text: `the spawn is over ${SPAWN_REACH} m from a road`, sel: { kind: 'place', which: 'spawn' } });
  for (const which of ['police', 'fire', 'hospital'] as PlaceKey[]) {
    const s = map.places[which];
    if (s && edges.length && !index.nearest(s.x, s.z, CONTENT_ROAD_REACH)) out.push({ level: 'warn', text: `the ${which} station is over ${CONTENT_ROAD_REACH} m from a road`, sel: { kind: 'place', which } });
  }
  // Content: snapped onto the roads at load, so it wants one near.
  const c = map.content;
  const far = (list: ItemList, i: number, x: number, z: number, what: string) => {
    if (edges.length && !index.nearest(x, z, CONTENT_ROAD_REACH)) out.push({ level: 'warn', text: `${what} is over ${CONTENT_ROAD_REACH} m from a road`, sel: { kind: 'item', list, i } });
  };
  c.payphones.forEach((p, i) => far('payphones', i, p.x, p.z, `payphone ${p.id}`));
  c.frenzies.forEach((p, i) => far('frenzies', i, p.x, p.z, `frenzy ${p.id}`));
  c.places.forEach((p, i) => p.at === undefined && p.snap && far('places', i, p.x, p.z, `place ${p.id}`));
  c.packages.forEach((p, i) => {
    if (isWet(groundAt(map, p.x, p.z)) && !anyRoad.onRoad(p.x, p.z)) out.push({ level: 'warn', text: `package ${i + 1} is in the water`, sel: { kind: 'item', list: 'packages', i } });
  });
  c.races.forEach((r, ri) =>
    r.points.forEach(([x, z], i) => {
      if (edges.length && !index.nearest(x, z, CHECKPOINT_REACH)) out.push({ level: 'warn', text: `${r.name}: ${i === 0 ? 'the start' : `checkpoint ${i}`} is off the road`, sel: { kind: 'racePoint', race: ri, i } });
    }),
  );
  // Buildings on a road, or in the water.
  map.lots.forEach((l, i) => {
    const pts = [...rectCorners(l.x, l.z, l.rot, l.w * 0.8, l.d * 0.8), [l.x, l.z] as const];
    if (pts.some(([x, z]) => anyRoad.onRoad(x, z))) out.push({ level: 'warn', text: `lot ${l.id} (${l.kind}) stands on a road`, sel: { kind: 'item', list: 'lots', i } });
    else if (isWet(groundAt(map, l.x, l.z)) && l.kind !== 'boathouse') out.push({ level: 'warn', text: `lot ${l.id} (${l.kind}) is in the water`, sel: { kind: 'item', list: 'lots', i } });
  });
  // A fountain stands in a plaza, one to a plaza (world/parkWater.ts); the rest are left out.
  const kept = mapParkWater(map).fountains;
  map.fountains.forEach((f, i) => {
    if (!kept.some((q) => q.x === f.x && q.z === f.z)) out.push({ level: 'warn', text: `fountain ${i + 1} isn't in a plaza of its own: it's left out`, sel: { kind: 'item', list: 'fountains', i } });
  });
  out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1));
  return out;
}

/** The roads: cut off, stuck, crossing with no junction, in the water. */
function roadChecks(map: MapFile, curves: CurveCache): MapCheck[] {
  const out: MapCheck[] = [];
  const { nodes, edges } = map.roads;
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const degree = new Array(nodes.length).fill(0);
  for (const e of edges) {
    const a = index.get(e.a);
    const b = index.get(e.b);
    if (a === undefined || b === undefined) continue;
    degree[a]++;
    if (b !== a) degree[b]++;
  }
  nodes.forEach((n, i) => degree[i] === 0 && out.push({ level: 'warn', text: `junction ${n.id} has no roads`, sel: { kind: 'node', id: n.id } }));
  // Drivable pieces: everything but the biggest is cut off.
  const parent = nodes.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (const e of edges) {
    if (!drivable(e)) continue;
    const a = index.get(e.a);
    const b = index.get(e.b);
    if (a !== undefined && b !== undefined) parent[find(a)] = find(b);
  }
  const drive = new Set<number>();
  for (const e of edges) {
    if (!drivable(e)) continue;
    drive.add(index.get(e.a)!);
    drive.add(index.get(e.b)!);
  }
  const groups = new Map<number, number[]>();
  for (const i of drive) {
    const r = find(i);
    const g = groups.get(r) ?? [];
    g.push(i);
    groups.set(r, g);
  }
  const sorted = [...groups.values()].sort((a, b) => b.length - a.length);
  for (const g of sorted.slice(1)) {
    const n = nodes[g[0]];
    out.push({ level: 'warn', text: `${g.length} junction${g.length === 1 ? '' : 's'} (${n.id}…) cut off from the rest of the roads`, sel: { kind: 'node', id: n.id } });
  }
  // One-way streets: traffic that drives in must be able to drive out (strongly connected, within each piece).
  const stuck = trapped(nodes, edges, index, find, degree);
  for (const g of stuck) {
    const n = nodes[g[0]];
    out.push({ level: 'warn', text: `traffic can't get back out past junction ${n.id}${g.length > 1 ? ` (and ${g.length - 1} more)` : ''}: check the one-way streets`, sel: { kind: 'node', id: n.id } });
  }
  out.push(...crossings(map, curves));
  // Roads over the water: a causeway or a bridge, or something's wrong.
  for (const e of edges) {
    if (e.style === 'causeway' || e.deck) continue;
    const p = curves.get(map, e);
    for (let i = 0; i + 1 < p.length; i += 8) {
      if (isWet(groundAt(map, p[i], p[i + 1]))) {
        out.push({ level: 'warn', text: `road ${e.id} runs into the water (make it a causeway, or raise it as a bridge)`, sel: { kind: 'edge', id: e.id }, at: { x: p[i], z: p[i + 1] } });
        break;
      }
    }
  }
  return out;
}

/** The groups of junctions traffic can drive into but not back out of (not the main group, which every other must reach). */
function trapped(nodes: readonly MapNode[], edges: readonly MapEdge[], index: Map<string, number>, piece: (i: number) => number, degree: readonly number[]): number[][] {
  const n = nodes.length;
  const out: number[][] = Array.from({ length: n }, () => []);
  const has = new Array(n).fill(false);
  for (const e of edges) {
    if (!drivable(e)) continue;
    const a = index.get(e.a)!;
    const b = index.get(e.b)!;
    if (e.lanes[0] > 0) out[a].push(b);
    if (e.lanes[1] > 0) out[b].push(a);
    has[a] = has[b] = true;
  }
  // Tarjan's strongly connected components.
  const idx = new Array(n).fill(-1);
  const low = new Array(n).fill(0);
  const on = new Array(n).fill(false);
  const stack: number[] = [];
  const comp = new Array(n).fill(-1);
  const comps: number[][] = [];
  let counter = 0;
  const strong = (v0: number) => {
    // Iterative, so a long chain of junctions can't overflow the stack.
    const work: Array<[number, number]> = [[v0, 0]];
    idx[v0] = low[v0] = counter++;
    stack.push(v0);
    on[v0] = true;
    while (work.length) {
      const top = work[work.length - 1];
      const [v, k] = top;
      if (k < out[v].length) {
        top[1]++;
        const w = out[v][k];
        if (idx[w] < 0) {
          idx[w] = low[w] = counter++;
          stack.push(w);
          on[w] = true;
          work.push([w, 0]);
        } else if (on[w]) low[v] = Math.min(low[v], idx[w]);
      } else {
        work.pop();
        if (work.length) {
          const u = work[work.length - 1][0];
          low[u] = Math.min(low[u], low[v]);
        }
        if (low[v] === idx[v]) {
          const c: number[] = [];
          let w: number;
          do {
            w = stack.pop()!;
            on[w] = false;
            comp[w] = comps.length;
            c.push(w);
          } while (w !== v);
          comps.push(c);
        }
      }
    }
  };
  for (let v = 0; v < n; v++) if (has[v] && idx[v] < 0) strong(v);
  if (comps.length <= 1) return [];
  // The biggest component is the town; a component with no way out of it (a sink) other than that traps traffic.
  const sizes = comps.map((c) => c.length);
  const main = sizes.indexOf(Math.max(...sizes));
  const exits = new Array(comps.length).fill(false);
  for (let v = 0; v < n; v++) for (const w of out[v]) if (comp[v] !== comp[w]) exits[comp[v]] = true;
  // Only within the main group's piece (a piece cut off is said already); a lone dead end the reader names itself.
  return comps.filter((c, i) => i !== main && !exits[i] && piece(c[0]) === piece(comps[main][0]) && (c.length > 1 || degree[c[0]] > 1));
}

/** Roads on one level whose centrelines cross away from any junction they share. */
function crossings(map: MapFile, curves: CurveCache): MapCheck[] {
  const out: MapCheck[] = [];
  const { edges } = map.roads;
  const C = 40;
  const cells = new Map<string, Array<[number, number]>>();
  const pts = edges.map((e) => curves.get(map, e));
  edges.forEach((e, ei) => {
    if (e.deck) return;
    const p = pts[ei];
    for (let i = 0; i + 3 < p.length; i += 2) {
      const k = `${Math.floor((p[i] + p[i + 2]) / 2 / C)},${Math.floor((p[i + 1] + p[i + 3]) / 2 / C)}`;
      const l = cells.get(k) ?? [];
      l.push([ei, i]);
      cells.set(k, l);
    }
  });
  const seen = new Set<string>();
  for (const [k, list] of cells) {
    const [cx, cz] = k.split(',').map(Number);
    const near: Array<[number, number]> = [];
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) near.push(...(cells.get(`${cx + dx},${cz + dz}`) ?? []));
    for (const [ea, ia] of list) {
      for (const [eb, ib] of near) {
        if (eb <= ea) continue;
        const pair = `${ea}|${eb}`;
        if (seen.has(pair)) continue;
        const A = pts[ea];
        const B = pts[eb];
        const hit = segHit(A[ia], A[ia + 1], A[ia + 2], A[ia + 3], B[ib], B[ib + 1], B[ib + 2], B[ib + 3]);
        if (!hit) continue;
        // Near a junction the two share, crossing is just the junction.
        const ea0 = edges[ea];
        const eb0 = edges[eb];
        const shared = [ea0.a, ea0.b].filter((n) => n === eb0.a || n === eb0.b);
        const room = Math.max(ea0.width, eb0.width) + 4;
        if (shared.some((id) => {
          const n = nodeById(map, id)!;
          return Math.hypot(n.x - hit.x, n.z - hit.z) < room;
        })) continue;
        seen.add(pair);
        out.push({ level: 'warn', text: `roads ${ea0.id} and ${eb0.id} cross with no junction (add one, or raise one as an overpass)`, sel: { kind: 'edge', id: ea0.id }, at: hit });
      }
    }
  }
  return out;
}

function segHit(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): Point | null {
  const rx = bx - ax;
  const rz = bz - az;
  const sx = dx - cx;
  const sz = dz - cz;
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((cx - ax) * sz - (cz - az) * sx) / den;
  const u = ((cx - ax) * rz - (cz - az) * rx) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: ax + rx * t, z: az + rz * t };
}

/** The entry a reader's problem names (`roads.edges[3]: …`, `roads.edges e5: …`, `content.payphones[0]: …`). */
export function problemTarget(map: MapFile, text: string): { sel?: GraphSel; at?: Point } {
  const byId = /^roads\.edges (\S+):/.exec(text);
  if (byId && edgeById(map, byId[1])) return { sel: { kind: 'edge', id: byId[1] } };
  const m = /^([a-z.]+)\[(\d+)\]/.exec(text);
  if (!m) return {};
  const i = Number(m[2]);
  const section = m[1];
  if (section === 'roads.nodes') {
    const n = map.roads.nodes[i];
    return n ? { sel: { kind: 'node', id: n.id } } : {};
  }
  if (section === 'roads.edges') {
    const e = map.roads.edges[i];
    return e ? { sel: { kind: 'edge', id: e.id } } : {};
  }
  if (section === 'surfaces' || section === 'areas') {
    const s = (section === 'surfaces' ? map.surfaces : map.areas)[i];
    return s ? { sel: { kind: 'shape', of: section === 'surfaces' ? 'surface' : 'area', id: s.id } } : {};
  }
  if (section === 'content.races') return map.content.races[i] ? { sel: { kind: 'race', i } } : {};
  const list = section.replace(/^content\./, '') as ItemList;
  if (['lots', 'pads', 'piers', 'boats', 'slips', 'parking', 'props', 'fountains', 'sprinklers', 'places', 'payphones', 'frenzies', 'packages'].includes(list)) return { sel: { kind: 'item', list, i } };
  return {};
}

// --- CHANGES ---

export interface MapChange {
  /** Stable across rebuilds (a revert names it). */
  key: string;
  text: string;
  sel?: GraphSel;
}

type Keyed = { id: string };
const KEYED = [
  ['roads.nodes', 'JUNCTION'],
  ['roads.edges', 'ROAD'],
  ['surfaces', 'SHAPE'],
  ['areas', 'AREA'],
  ['lots', 'LOT'],
  ['piers', 'PIER'],
  ['content.places', 'PLACE'],
  ['content.payphones', 'PAYPHONE'],
  ['content.frenzies', 'FRENZY'],
  ['content.races', 'RACE'],
] as const;
const UNKEYED = [
  ['pads', 'PADS'],
  ['boats', 'BOATS'],
  ['slips', 'SLIPS'],
  ['parking', 'PARKING'],
  ['props', 'PROPS'],
  ['fountains', 'FOUNTAINS'],
  ['sprinklers', 'SPRINKLERS'],
  ['content.packages', 'PACKAGES'],
  ['content.gangs', 'GANGS'],
  ['content.arcs', 'ARCS'],
  ['content.jobs', 'JOBS'],
] as const;
type Section = (typeof KEYED)[number][0] | (typeof UNKEYED)[number][0];

function sectionOf(map: MapFile, s: Section): readonly unknown[] {
  if (s === 'roads.nodes') return map.roads.nodes;
  if (s === 'roads.edges') return map.roads.edges;
  if (s.startsWith('content.')) return map.content[s.slice(8) as 'places'];
  return map[s as 'lots'];
}

function withSection(map: MapFile, s: Section, list: unknown[]): MapFile {
  if (s === 'roads.nodes') return { ...map, roads: { ...map.roads, nodes: list as MapFile['roads']['nodes'] } };
  if (s === 'roads.edges') return { ...map, roads: { ...map.roads, edges: list as MapFile['roads']['edges'] } };
  if (s.startsWith('content.')) return { ...map, content: { ...map.content, [s.slice(8)]: list } };
  return { ...map, [s]: list };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function selFor(map: MapFile, s: Section, id: string): GraphSel | undefined {
  if (s === 'roads.nodes') return { kind: 'node', id };
  if (s === 'roads.edges') return { kind: 'edge', id };
  if (s === 'surfaces') return { kind: 'shape', of: 'surface', id };
  if (s === 'areas') return { kind: 'shape', of: 'area', id };
  const list = sectionOf(map, s) as Keyed[];
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) return undefined;
  if (s === 'content.races') return { kind: 'race', i };
  return { kind: 'item', list: s.replace(/^content\./, '') as ItemList, i };
}

/** How an entry changed, in a few words (a road "bent", a junction "moved"). */
function howChanged(s: Section, before: Record<string, unknown>, after: Record<string, unknown>): string {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => !same(before[k], after[k]));
  const words = keys.map((k) => {
    if (k === 'x' || k === 'z' || k === 'poly') return 'moved';
    if (k === 'via') return 'bent';
    if (k === 'rot' || k === 'heading') return 'turned';
    if (k === 'points') return 'course';
    if (k === 'a' || k === 'b') return 'rejoined';
    return k;
  });
  if (s === 'surfaces' && keys.includes('poly')) return 'reshaped';
  return [...new Set(words)].join(', ');
}

/** The changes from `base` (the map as opened) to `now`. */
export function mapChanges(base: MapFile, now: MapFile): MapChange[] {
  const out: MapChange[] = [];
  for (const k of ['name', 'id', 'author', 'seed'] as const) {
    if (base[k] !== now[k]) out.push({ key: `meta:${k}`, text: `${k.toUpperCase()}: ${String(base[k])} → ${String(now[k])}` });
  }
  for (const w of ['spawn', 'police', 'fire', 'hospital'] as PlaceKey[]) {
    const a = base.places[w];
    const b = now.places[w];
    if (same(a, b)) continue;
    out.push({ key: `place:${w}`, text: `${w.toUpperCase()}${w === 'spawn' ? '' : ' STATION'} ${!a ? 'ADDED' : !b ? 'REMOVED' : howChanged('roads.nodes', a as never, b as never).toUpperCase() || 'CHANGED'}`, ...(b ? { sel: { kind: 'place', which: w } } : {}) });
  }
  for (const [s, label] of KEYED) {
    const before = sectionOf(base, s) as Keyed[];
    const after = sectionOf(now, s) as Keyed[];
    const was = new Map(before.map((x) => [x.id, x]));
    const is = new Map(after.map((x) => [x.id, x]));
    for (const x of after) {
      const old = was.get(x.id);
      const name = 'name' in x && typeof x.name === 'string' ? ` ${x.name}` : '';
      if (!old) out.push({ key: `${s}:${x.id}`, text: `${label} ${x.id}${name} ADDED`, sel: selFor(now, s, x.id) });
      else if (!same(old, x)) out.push({ key: `${s}:${x.id}`, text: `${label} ${x.id}${name} ${howChanged(s, old as never, x as never).toUpperCase()}`, sel: selFor(now, s, x.id) });
    }
    for (const x of before) if (!is.has(x.id)) out.push({ key: `${s}:${x.id}`, text: `${label} ${x.id} REMOVED` });
  }
  for (const [s, label] of UNKEYED) {
    const before = (sectionOf(base, s) as unknown[]).map((x) => JSON.stringify(x));
    const after = (sectionOf(now, s) as unknown[]).map((x) => JSON.stringify(x));
    if (same(before, after)) continue;
    const left = new Map<string, number>();
    for (const x of before) left.set(x, (left.get(x) ?? 0) + 1);
    let added = 0;
    for (const x of after) {
      const n = left.get(x) ?? 0;
      if (n > 0) left.set(x, n - 1);
      else added++;
    }
    let removed = 0;
    for (const n of left.values()) removed += n;
    const moved = Math.min(added, removed);
    const parts = [added - moved ? `${added - moved} ADDED` : '', removed - moved ? `${removed - moved} REMOVED` : '', moved ? `${moved} CHANGED` : ''].filter(Boolean);
    out.push({ key: `${s}:*`, text: `${label}: ${parts.join(', ') || 'REORDERED'}` });
  }
  return out;
}

/** Put one change back as `base` had it. */
export function revertChange(base: MapFile, now: MapFile, key: string): MapFile {
  const [s, id] = splitKey(key);
  if (s === 'meta') return { ...now, [id]: base[id as 'name'] };
  if (s === 'place') {
    const places = { ...now.places };
    const was = base.places[id as PlaceKey];
    if (was) (places as Record<string, unknown>)[id] = was;
    else delete places[id as 'police'];
    return { ...now, places };
  }
  const sec = s as Section;
  if (id === '*') return withSection(now, sec, [...sectionOf(base, sec)]);
  const before = sectionOf(base, sec) as Keyed[];
  const after = sectionOf(now, sec) as Keyed[];
  const old = before.find((x) => x.id === id);
  const i = after.findIndex((x) => x.id === id);
  let next: MapFile;
  if (!old) {
    // Added: it goes (a junction with its roads).
    if (sec === 'roads.nodes') return { ...now, roads: { nodes: now.roads.nodes.filter((n) => n.id !== id), edges: now.roads.edges.filter((e) => e.a !== id && e.b !== id) } };
    next = withSection(
      now,
      sec,
      after.filter((x) => x.id !== id),
    );
  } else if (i >= 0) {
    next = withSection(
      now,
      sec,
      after.map((x) => (x.id === id ? old : x)),
    );
  } else {
    // Removed: back where it was in the list.
    const list = [...after];
    list.splice(Math.min(before.indexOf(old), list.length), 0, old);
    next = withSection(now, sec, list);
  }
  // A road put back needs its junctions.
  if (sec === 'roads.edges' && old) {
    const e = old as MapEdge;
    const nodes = [...next.roads.nodes];
    for (const nid of [e.a, e.b]) {
      if (nodes.some((n) => n.id === nid)) continue;
      const n = base.roads.nodes.find((q) => q.id === nid);
      if (n) nodes.push(n);
    }
    next = { ...next, roads: { ...next.roads, nodes } };
  }
  return next;
}

function splitKey(key: string): [string, string] {
  const i = key.lastIndexOf(':');
  return [key.slice(0, i), key.slice(i + 1)];
}

/** Does an import read the same as its text written again (the round trip: export → import → the same bytes)? */
export function roundTrips(text: string): boolean {
  const r = parseMapFile(text);
  return !!r.map && serializeMapFile(r.map) === text;
}

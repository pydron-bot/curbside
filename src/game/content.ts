/**
 * The content this page plays (world/mapContent.ts, as data), resolved:
 * snapped to the map's roads (world/contentSnap.ts; the grid City's is
 * written in place), named places worked out, and in the shapes the
 * activities read (payphones, frenzies with their rules, packages, races
 * with their start and legs, gangs and hangouts, the story jobs).
 *
 * The City's content is maps/cityContent.json; a map file carries its own.
 * `content()` is the active world's, resolved on first use (any module may
 * ask at load: it only reads the bundled files). A feature runs on a map
 * when its content is there: no payphones, no jobs; no export bay, no
 * exports (game/progressDirector.ts).
 *
 * Imports only leaves (never a module that reads content() at its own
 * load), so it can't be caught half-built in an import cycle.
 */
import cityRaw from '../world/maps/cityContent.json';
import type { DialogueLine, MissionDef, Snap } from '../systems/missions';
import { parseContent, type ContentArc, type MapContent, type PackageWhere, type PlaceRole, type Pt } from '../world/mapContent';
import type { ContentSnap } from '../world/contentSnap';
import { graphSnap } from '../world/contentSnap';
import { LANE_OFFSET } from '../world/roads';
import { WORLD, WORLD_ENTRY } from '../world/mapChoice';
import { shippedMap } from '../world/shippedMaps';
import { graphFromMap } from '../world/mapIsland';
import type { MapFile } from '../world/mapFile';
import type { SprayShop } from '../world/landmarks';
import { NEEDS_CAR_GOALS, frenzyTitle } from './modes/frenzyLimits';
import type { FrenzyDef } from './modes/frenzies';
import type { RaceDef } from './modes/races';
import type { GangDef } from './gangs';
import { len2 } from '../core/len';

/** A place as played: where, which way it faces, and what it's for. */
export interface PlayPlace {
  id: string;
  x: number;
  z: number;
  heading: number;
  role?: PlaceRole;
  bay?: Pt;
  shelter?: true;
  /** The place it stands by (and `off` from it), so it follows if that one is moved (the map edits). */
  at?: string;
  off?: Pt;
}

export interface Spot {
  id: string;
  x: number;
  z: number;
}

export interface PlayPackage {
  x: number;
  z: number;
  where: PackageWhere;
}

export interface PlayContent {
  /** Named places, in the file's order. */
  places: readonly PlayPlace[];
  safehouse: PlayPlace | null;
  /** The export garage's bay. */
  docks: SprayShop | null;
  /** Where the tow side job delivers. */
  yard: { x: number; z: number } | null;
  /** Places with a bus shelter. */
  shelters: readonly PlayPlace[];
  payphones: readonly Spot[];
  frenzies: ReadonlyArray<FrenzyDef & { x: number; z: number }>;
  packages: readonly PlayPackage[];
  races: readonly RaceDef[];
  gangs: readonly GangDef[];
  arcs: readonly ContentArc[];
  /** Tow contracts' calls, in turn (null: nobody rings). */
  contracts: ReadonlyArray<readonly DialogueLine[]> | null;
  /** The jobs with their points snapped; `at` a place still to resolve (placeJobs). */
  jobs: readonly MissionDef[];
}

/** A race lines up this far back from its start, m. */
export const RACE_GRID_BACK = 9;
/** A gang's crew stand this far apart along the pavement, m. */
const CREW_SPACING = 2.25;
const CREW_SIZE = 3;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** (x, z) `off` [right, ahead] of a place facing `heading` (right of travel is (−cos h, sin h)). */
export function offFrom(p: { x: number; z: number; heading: number }, off: readonly [number, number] | undefined): { x: number; z: number } {
  if (!off) return { x: p.x, z: p.z };
  const s = Math.sin(p.heading);
  const c = Math.cos(p.heading);
  return { x: p.x - c * off[0] + s * off[1], z: p.z + s * off[0] + c * off[1] };
}

/** The content resolved for play: snapped by `snap` (a graph map's roads), or as written (null: the grid). */
export function resolveContent(c: MapContent, snap: ContentSnap | null): PlayContent {
  const point = (hint: Snap | undefined, x: number, z: number, heading = 0) => (snap && hint ? snap.point(hint, x, z) : { x, z, heading });
  const places: PlayPlace[] = [];
  for (const p of c.places) {
    const base = p.at ? places.find((q) => q.id === p.at) : undefined;
    const at = base ? { ...offFrom(base, p.off), heading: base.heading + (p.heading ?? 0) } : point(p.snap, p.x, p.z, p.heading);
    places.push({
      id: p.id,
      x: at.x,
      z: at.z,
      heading: at.heading,
      ...(p.role ? { role: p.role } : {}),
      ...(p.bay ? { bay: p.bay } : {}),
      ...(p.shelter ? { shelter: true as const } : {}),
      ...(p.at ? { at: p.at, ...(p.off ? { off: p.off } : {}) } : {}),
    });
  }
  const role = (r: PlaceRole) => places.find((p) => p.role === r) ?? null;
  const ex = role('exports');
  const yard = role('yard');
  const spot = (s: { id: string; x: number; z: number; snap?: Snap }): Spot => {
    const q = point(s.snap, s.x, s.z);
    return { id: s.id, x: q.x, z: q.z };
  };
  return {
    places,
    safehouse: role('safehouse'),
    docks: ex?.bay ? { id: 'docks', x: ex.x, z: ex.z, heading: ex.heading, halfWidth: ex.bay[0], halfLength: ex.bay[1] } : null,
    yard: yard ? { x: yard.x, z: yard.z } : null,
    shelters: places.filter((p) => p.shelter),
    payphones: c.payphones.map(spot),
    frenzies: c.frenzies.map((f) => ({
      ...spot(f),
      title: frenzyTitle(f.goal, f.target),
      goal: f.goal,
      target: f.target,
      seconds: f.seconds,
      ...(NEEDS_CAR_GOALS.has(f.goal) ? { needsCar: true } : {}),
      ...(f.gift ? { gift: f.gift } : {}),
    })),
    packages: c.packages.map((p) => ({ x: p.x, z: p.z, where: p.where ?? 'plaza' })),
    races: c.races.map((r) => {
      const on = r.points.map(([x, z]) => (snap ? snap.road(x, z) : { x, z, tx: 0, tz: 0 }));
      const pts = on.map((q): [number, number] => [q.x, q.z]);
      const start = snap ? snap.start(pts[0], pts[1], RACE_GRID_BACK) : gridStart(pts[0], pts[1]);
      return {
        id: r.id,
        name: r.name,
        points: pts,
        start,
        // Which way each line faces: the road's way there (the grid's: the leg's), turned to the way the race goes.
        headings: on.map((q, i) => {
          if (i === 0) return start.heading;
          const chord = Math.atan2(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
          if (q.tx === 0 && q.tz === 0) return chord;
          const road = Math.atan2(q.tx, q.tz);
          return Math.cos(road - chord) >= 0 ? road : road + Math.PI;
        }),
        legs: pts.slice(1).map((p, i) => (snap ? snap.distance(pts[i], p) : len2(p[0] - pts[i][0], p[1] - pts[i][1]))),
        ...(r.par !== undefined ? { par: r.par } : {}),
      };
    }),
    gangs: c.gangs.map((g) => ({
      id: g.id,
      name: g.name,
      turf: g.turf,
      shirt: g.shirt,
      pants: g.pants,
      bodies: g.bodies,
      hangouts: g.hangouts.map((h) => {
        const q = point(h.snap, h.x, h.z);
        const crew = h.crew?.map(([x, z]) => ({ x, z })) ?? Array.from({ length: CREW_SIZE }, (_, k) => {
          const d = (k - (CREW_SIZE - 1) / 2) * CREW_SPACING;
          return { x: q.x + Math.sin(q.heading) * d, z: q.z + Math.cos(q.heading) * d };
        });
        return { x: q.x, z: q.z, crew };
      }),
    })),
    arcs: c.arcs,
    contracts: c.contracts ? c.contracts.calls : null,
    jobs: snap ? c.jobs.map((j) => snapJob(j, snap)) : c.jobs,
  };
}

/** The grid's start: the right-hand lane RACE_GRID_BACK short of the first crossing, facing the first leg. */
function gridStart(p: readonly [number, number], q: readonly [number, number]): { x: number; z: number; heading: number } {
  const l = len2(q[0] - p[0], q[1] - p[1]) || 1;
  const fx = (q[0] - p[0]) / l;
  const fz = (q[1] - p[1]) / l;
  return { x: p[0] - fx * RACE_GRID_BACK - fz * LANE_OFFSET, z: p[1] - fz * RACE_GRID_BACK + fx * LANE_OFFSET, heading: Math.atan2(fx, fz) };
}

/** A job with its snapped points put on the roads (a parked car facing the traffic), its races' checkpoints and routes on the roads' centrelines. */
function snapJob(j: MissionDef, snap: ContentSnap): MissionDef {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!isObj(v)) return v;
    const o: Obj = {};
    for (const [k, c] of Object.entries(v)) o[k] = k === 'intro' || k === 'outro' ? c : walk(c);
    if (typeof o.x === 'number' && typeof o.z === 'number' && typeof o.snap === 'string' && o.at === undefined) {
      const q = snap.point(o.snap as Snap, o.x, o.z);
      o.x = q.x;
      o.z = q.z;
      if (typeof o.heading === 'number' && o.snap !== 'pavement') o.heading = q.heading;
    }
    const roads = (list: unknown) =>
      (list as Pt[]).map(([x, z]): Pt => {
        const q = snap.road(x, z);
        return [q.x, q.z];
      });
    if (o.kind === 'race' && Array.isArray(o.points)) o.points = roads(o.points);
    if (Array.isArray(o.route)) o.route = roads(o.route);
    return o;
  };
  return walk(j) as MissionDef;
}

/**
 * The jobs with every point `at` a place put there (and nothing of where
 * they came from left on them): the places by id, with the safehouse and
 * export bay where `moved` says (the map edits can move those, and what
 * stands by them follows).
 */
export function placeJobs(c: PlayContent, moved: { docks?: { x: number; z: number; heading?: number }; safehouse?: { x: number; z: number } } = {}): MissionDef[] {
  const table = new Map<string, { x: number; z: number; heading: number }>();
  for (const p of c.places) {
    const m = p.role === 'exports' ? moved.docks : p.role === 'safehouse' ? moved.safehouse : undefined;
    const base = p.at ? table.get(p.at) : undefined;
    const at = m ? { x: m.x, z: m.z, heading: (m as { heading?: number }).heading ?? p.heading } : base ? { ...offFrom(base, p.off), heading: base.heading } : p;
    table.set(p.id, { x: at.x, z: at.z, heading: at.heading });
  }
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!isObj(v)) return v;
    const o: Obj = {};
    for (const [k, c] of Object.entries(v)) if (k !== 'at' && k !== 'off' && k !== 'snap') o[k] = k === 'intro' || k === 'outro' ? c : walk(c);
    const place = typeof v.at === 'string' ? table.get(v.at) : undefined;
    if (place) {
      const q = offFrom(place, v.off as Pt | undefined);
      o.x = q.x;
      o.z = q.z;
      if (typeof o.heading === 'number') o.heading = place.heading + o.heading;
    }
    return o;
  };
  return c.jobs.map((j) => walk(j) as MissionDef);
}

const cityProblems: string[] = [];
/** The City's content as read (maps/cityContent.json). */
export const CITY_CONTENT: MapContent = parseContent(cityRaw, cityProblems);
/** What reading it dropped (tests require none). */
export const CITY_CONTENT_PROBLEMS: readonly string[] = cityProblems;

/** A map file's content as played on its own roads. */
export function mapContent(map: MapFile): PlayContent {
  return resolveContent(map.content, graphSnap(graphFromMap(map)));
}

let active: PlayContent | null = null;

/** The content of the world this page plays. */
export function content(): PlayContent {
  if (!active) {
    const map = WORLD_ENTRY.kind === 'graph' ? shippedMap(WORLD) : null;
    active = map ? mapContent(map) : resolveContent(CITY_CONTENT, null);
  }
  return active;
}

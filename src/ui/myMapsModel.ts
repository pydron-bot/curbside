/**
 * MY MAPS (the title's list of the player's maps kept on this device,
 * ui/myMaps.ts), the pure parts: each kept map's line, where an imported
 * map goes when its id is taken, the reader's reasons summed up, renaming.
 * No DOM, no storage: the sheet hands the texts in. Tested in
 * tests/myMaps.test.ts.
 */
import { mapExtent, parseMapFile, serializeMapFile, type MapFile } from '../world/mapFile';

/** A kept map as MY MAPS lists it. */
export interface KeptMap {
  id: string;
  /** The file's name, or its id when it doesn't read. */
  name: string;
  author: string;
  /** Across x and z, m (0 when it doesn't read). */
  width: number;
  depth: number;
  roads: number;
  /** The reader takes it. */
  readable: boolean;
  /** It has a road traffic drives (the editor's PLAY ON asks the same). */
  playable: boolean;
  /** Why it won't play, when it won't. */
  why: string;
  /** The shipped map this is the player's copy of (same id), e.g. 'LOW KEY'; null for their own. */
  copyOf: string | null;
  /** Bytes kept. */
  bytes: number;
}

/** A kept map's line from its text (read once per change of text: the sheet caches it). */
export function keptMap(id: string, text: string, copyOf: string | null = null): KeptMap {
  const r = parseMapFile(text);
  const base = { id, copyOf, bytes: text.length };
  if (!r.map) return { ...base, name: id, author: '', width: 0, depth: 0, roads: 0, readable: false, playable: false, why: r.problems[r.problems.length - 1] ?? "it isn't a map" };
  const m = r.map;
  const ext = mapExtent(m);
  const playable = hasOpenRoad(m);
  return {
    ...base,
    name: m.name || id,
    author: m.author,
    width: Math.round(ext.maxX - ext.minX),
    depth: Math.round(ext.maxZ - ext.minZ),
    roads: m.roads.edges.length,
    readable: true,
    playable,
    why: playable ? '' : 'no open road to drive',
  };
}

/** A road anyone drives (not closed or pedestrian). */
export function hasOpenRoad(map: Pick<MapFile, 'roads'>): boolean {
  return map.roads.edges.some((e) => !e.access);
}

/** "800 × 600 m · 14 roads · by Ann": the line under a kept map's name. */
export function keptMeta(m: KeptMap): string {
  if (!m.readable) return `DOESN'T READ · ${m.why}`;
  const parts = [`${m.width} × ${m.depth} m`, `${m.roads} road${m.roads === 1 ? '' : 's'}`];
  if (m.author.trim()) parts.push(`by ${m.author.trim()}`);
  return parts.join(' · ');
}

/** "12 KB" / "1.2 MB". */
export function sizeText(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Kept maps in the list's order: the one being played first, then by name. */
export function sortKept(maps: readonly KeptMap[], current: string | null): KeptMap[] {
  return [...maps].sort((a, b) => Number(b.id === current) - Number(a.id === current) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.id.localeCompare(b.id));
}

const ID_MAX = 40;

/** `base` if free, else `base-2`, `base-3`…, kept to a map id's 40 characters. */
export function freeMapId(base: string, taken: Iterable<string>): string {
  const all = new Set(taken);
  if (!all.has(base)) return base;
  for (let i = 2; ; i++) {
    const tail = `-${i}`;
    const id = `${base.slice(0, ID_MAX - tail.length)}${tail}`;
    if (!all.has(id)) return id;
  }
}

/** What IMPORT does with a map whose file read. */
export type ImportPlan =
  /** Its id is free: kept under it. */
  | { kind: 'new'; id: string }
  /** The very same map is kept already: nothing to do. */
  | { kind: 'same'; id: string }
  /**
   * Its id is taken: by a kept map (REPLACE it, keeping that map's
   * progress) or by a shipped one (keep it as the player's copy of that map,
   * which the editor opens for it); or KEEP BOTH under `keepBothId`.
   */
  | { kind: 'clash'; id: string; by: 'kept' | 'shipped'; name: string; keepBothId: string };

export interface ImportContext {
  /** A kept map's text by id, or null. */
  keptText(id: string): string | null;
  /** The kept maps' ids. */
  kept: readonly string[];
  /** The shipped maps: id → name ('lowkey' → 'LOW KEY'). */
  shipped: Readonly<Record<string, string>>;
  /** Map ids with a save of their own here (a deleted map's kept progress): KEEP BOTH doesn't take one. */
  saved: readonly string[];
  /** A kept map's name, for the question. */
  keptName(id: string): string;
}

/** Where an imported map (its canonical text) goes. */
export function planImport(map: MapFile, text: string, c: ImportContext): ImportPlan {
  const id = map.id;
  const keptText = c.kept.includes(id) ? c.keptText(id) : null;
  if (keptText !== null && keptText === text) return { kind: 'same', id };
  const shippedName = c.shipped[id];
  if (keptText === null && shippedName === undefined) return { kind: 'new', id };
  const keepBothId = freeMapId(id, [...c.kept, ...Object.keys(c.shipped), ...c.saved]);
  return keptText !== null ? { kind: 'clash', id, by: 'kept', name: c.keptName(id), keepBothId } : { kind: 'clash', id, by: 'shipped', name: shippedName, keepBothId };
}

/** The canonical text of `map` under another id (KEEP BOTH). */
export function withId(map: MapFile, id: string): string {
  return serializeMapFile({ ...map, id });
}

/**
 * The reader's reasons, summed up for a small screen: the same reason on
 * many entries of a list once with a count ("props: unknown kind fountain
 * ×12"), at most `max` lines, then "…and N more".
 */
export function problemLines(problems: readonly string[], max = 6): string[] {
  const groups = new Map<string, number>();
  for (const p of problems) {
    // "props[12]: unknown kind x" and "content.jobs[3]: …" group by list and reason.
    const key = p.replace(/^([\w.]+)\[\d+\]:/, '$1:');
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  const all = [...groups];
  const line = ([k, n]: [string, number]) => (n > 1 ? `${k} ×${n}` : k);
  if (all.length <= max) return all.map(line);
  const rest = all.slice(max - 1).reduce((s, [, n]) => s + n, 0);
  return [...all.slice(0, max - 1).map(line), `…and ${rest} more`];
}

/** Longest name a map file keeps. */
export const NAME_MAX = 40;

/** A kept map's text with a new name (its id, and so its save, stay), or why not. */
export function renamed(text: string, name: string): { text: string } | { error: string } {
  const n = name.trim();
  if (!n) return { error: 'NAME IT FIRST' };
  if (n.length > NAME_MAX) return { error: `${NAME_MAX} CHARACTERS AT MOST` };
  const r = parseMapFile(text);
  if (!r.map) return { error: "THE MAP DOESN'T READ" };
  return { text: serializeMapFile({ ...r.map, name: n }) };
}

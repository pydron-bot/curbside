/**
 * The pause menu's full map (ui/fullMap.ts), its pure parts: the view's
 * limits, opening on the player, zooming about a point, where the area names
 * go and what the key lists. No DOM, no three.js.
 */
import { toWorld, type MapView } from '../game/mapView';
import type { BlipKind } from './radar';
import { RADAR_LEGEND } from './radarLegend';
import { insidePoly, polyDistance } from '../world/lowKey';
import type { Bounds } from '../world/worldBounds';

/** Closest zoom, CSS px per m (the radar's picture is 1.5 px per m at most, so past this it's only blur). */
export const FULL_MAP_SCALE_MAX = 6;
/** On opening, the shorter side of the view shows this much round the player, m... */
export const OPEN_SPAN = 380;
/** ...but no further out than this, CSS px per m (a phone's short side would show too much to read). */
export const OPEN_SCALE_MIN = 1;
/** The whole map fits with this much of the view to spare. */
const FIT_PAD = 0.92;

export interface ScaleLimits {
  min: number;
  max: number;
}

/** From the whole map (`bounds`) in a width × height view to FULL_MAP_SCALE_MAX. */
export function scaleLimits(width: number, height: number, bounds: Bounds): ScaleLimits {
  const w = Math.max(1, bounds.maxX - bounds.minX);
  const h = Math.max(1, bounds.maxZ - bounds.minZ);
  const fit = Math.min(width / w, height / h) * FIT_PAD;
  return { min: Math.min(fit, FULL_MAP_SCALE_MAX), max: FULL_MAP_SCALE_MAX };
}

/** The view on opening: centred on the player (x, z), OPEN_SPAN m across its shorter side (or closer). */
export function openView(width: number, height: number, bounds: Bounds, x: number, z: number): MapView {
  const lim = scaleLimits(width, height, bounds);
  const v: MapView = { cx: x, cz: z, scale: clamp(Math.max(OPEN_SCALE_MIN, Math.min(width, height) / OPEN_SPAN), lim.min, lim.max), width, height };
  return clampView(v, bounds);
}

/** Keep the view's centre over the map; along a side the whole map fits, it's centred. */
export function clampView(v: MapView, bounds: Bounds): MapView {
  v.cx = (bounds.maxX - bounds.minX) * v.scale <= v.width ? (bounds.minX + bounds.maxX) / 2 : clamp(v.cx, bounds.minX, bounds.maxX);
  v.cz = (bounds.maxZ - bounds.minZ) * v.scale <= v.height ? (bounds.minZ + bounds.maxZ) / 2 : clamp(v.cz, bounds.minZ, bounds.maxZ);
  return v;
}

/** Zoom by `factor` within the limits, keeping the world point under (sx, sy) CSS px where it is. */
export function zoomView(v: MapView, sx: number, sy: number, factor: number, bounds: Bounds): MapView {
  const lim = scaleLimits(v.width, v.height, bounds);
  const before = toWorld(v, sx, sy);
  v.scale = clamp(v.scale * factor, lim.min, lim.max);
  const after = toWorld(v, sx, sy);
  v.cx += before.x - after.x;
  v.cz += before.z - after.z;
  return clampView(v, bounds);
}

/** Drag the map by (dx, dy) CSS px. */
export function panView(v: MapView, dx: number, dy: number, bounds: Bounds): MapView {
  v.cx -= dx / v.scale;
  v.cz -= dy / v.scale;
  return clampView(v, bounds);
}

/** Enter / A: a step closer round the middle, and from closest back out to the whole map (centred). */
export function zoomStep(v: MapView, bounds: Bounds): MapView {
  const lim = scaleLimits(v.width, v.height, bounds);
  if (v.scale >= lim.max * 0.99) {
    v.scale = lim.min;
    v.cx = (bounds.minX + bounds.maxX) / 2;
    v.cz = (bounds.minZ + bounds.maxZ) / 2;
    return v;
  }
  return zoomView(v, v.width / 2, v.height / 2, 2, bounds);
}

export interface MapLabel {
  name: string;
  x: number;
  z: number;
}

/** Where an outline's name goes: the inside point furthest from its edge (on a coarse grid), else its corners' mean. */
export function polyLabelSpot(poly: ArrayLike<number>, steps = 16): { x: number; z: number } {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity, sx = 0, sz = 0;
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const x = poly[i * 2], z = poly[i * 2 + 1];
    sx += x;
    sz += z;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  let best: { x: number; z: number } | null = null;
  let bestD = -1;
  for (let i = 0; i <= steps; i++) {
    for (let j = 0; j <= steps; j++) {
      const x = minX + ((maxX - minX) * (i + 0.5)) / (steps + 1);
      const z = minZ + ((maxZ - minZ) * (j + 0.5)) / (steps + 1);
      if (!insidePoly(poly, x, z)) continue;
      const d = polyDistance(poly, x, z);
      if (d > bestD) {
        bestD = d;
        best = { x, z };
      }
    }
  }
  return best ?? { x: sx / Math.max(1, n), z: sz / Math.max(1, n) };
}

/** A map file's named areas: one label each. */
export function areaLabels(areas: ReadonlyArray<{ name: string; poly: ArrayLike<number> }>): MapLabel[] {
  return areas.map((a) => ({ name: a.name, ...polyLabelSpot(a.poly) }));
}

/**
 * Names by sampling (the City's districts): every `step` m over `bounds`,
 * each name goes at its own sample nearest the mean of its samples (so a
 * wedge or a ring still gets its label on itself).
 */
export function sampledLabels(nameAt: (x: number, z: number) => string, bounds: Bounds, step: number): MapLabel[] {
  const cells = new Map<string, number[]>();
  for (let z = bounds.minZ + step / 2; z < bounds.maxZ; z += step) {
    for (let x = bounds.minX + step / 2; x < bounds.maxX; x += step) {
      const name = nameAt(x, z);
      let list = cells.get(name);
      if (!list) cells.set(name, (list = []));
      list.push(x, z);
    }
  }
  const out: MapLabel[] = [];
  for (const [name, list] of cells) {
    let mx = 0, mz = 0;
    for (let i = 0; i < list.length; i += 2) {
      mx += list[i];
      mz += list[i + 1];
    }
    mx /= list.length / 2;
    mz /= list.length / 2;
    let bx = list[0], bz = list[1], bd = Infinity;
    for (let i = 0; i < list.length; i += 2) {
      const d = (list[i] - mx) ** 2 + (list[i + 1] - mz) ** 2;
      if (d < bd) {
        bd = d;
        bx = list[i];
        bz = list[i + 1];
      }
    }
    out.push({ name, x: bx, z: bz });
  }
  return out;
}

/**
 * What the map's key says for a marker the radar has, beyond RADAR_LEGEND's
 * letters: by kind and letter, or colour and letter where one letter means
 * two things ('!' is a frenzy, a tip-off or a scanner call).
 */
const MAP_ONLY: Readonly<Record<string, string>> = {
  'police:!': 'Tip-off: the police are coming',
  '#ff8a3c:!': 'Police scanner: an incident',
  'objective:★': 'Race Crasher: the prize',
  D: 'Delivery drop',
  L: 'Lift: where they want to go',
  Y: 'Tow yard',
  F: 'Race finish',
};
/** Plain dots (no letter) by kind. */
const BY_KIND: Partial<Record<BlipKind, string>> = {
  police: 'Police',
  objective: 'Objective',
  enemy: 'Target',
  race: 'Race checkpoint',
};

export interface KeyEntry {
  /** The letter in the dot ('' for a plain dot). */
  icon: string;
  colour: string;
  text: string;
}

/** One marker's line in the key: an id that dedupes it, and what it means ('' for unknown). */
function keyLine(b: { kind: BlipKind; icon: string; colour: string }): { id: string; text: string } {
  for (const id of [`${b.kind}:${b.icon}`, `${b.colour.toLowerCase()}:${b.icon}`]) if (MAP_ONLY[id]) return { id, text: MAP_ONLY[id] };
  if (!b.icon) return { id: `${b.kind}:`, text: BY_KIND[b.kind] ?? '' };
  // A number is a race's next checkpoint.
  if (/^\d+$/.test(b.icon)) return { id: 'race:', text: BY_KIND.race! };
  return { id: b.icon, text: MAP_ONLY[b.icon] ?? RADAR_LEGEND.find(([icon]) => icon === b.icon)?.[1] ?? '' };
}

/**
 * The key for what's on the map now: the player, the waypoint if there is
 * one, then each kind of marker the radar has, once, in RADAR_LEGEND's
 * order and plain dots last; a marker with no known meaning is left out.
 */
export function mapKey(blips: ReadonlyArray<{ kind: BlipKind; icon: string; colour: string }>, waypoint: boolean, waypointColour: string, playerColour: string): KeyEntry[] {
  const seen = new Map<string, KeyEntry>();
  for (const b of blips) {
    const { id, text } = keyLine(b);
    if (!text || seen.has(id)) continue;
    seen.set(id, { icon: id === 'race:' ? '' : b.icon, colour: b.colour, text });
  }
  const order = (e: KeyEntry) => {
    const i = RADAR_LEGEND.findIndex(([icon]) => icon === e.icon);
    return i >= 0 ? i : e.icon ? RADAR_LEGEND.length : RADAR_LEGEND.length + 1;
  };
  const list = [...seen.values()].sort((a, b) => order(a) - order(b));
  const head: KeyEntry[] = [{ icon: '', colour: playerColour, text: 'You' }];
  if (waypoint) head.push({ icon: '', colour: waypointColour, text: 'Where you are headed' });
  return [...head, ...list];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

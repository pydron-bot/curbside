import type { ViewMode } from '../core/settings';

/** Settings → View's angled camera: 45° from vertical (the owner's pick from the try-out) through a 30° lens. */
export const ANGLED_VIEW = { pitch: (45 * Math.PI) / 180, fov: 30 };

/** The camera angle for the view setting, unless the URL asks for its own (`?view=tilt`, for tuning). */
export function viewAngle(mode: ViewMode, search: string): { pitch: number; fov: number } | null {
  return viewAngleFromUrl(search) ?? (mode === 'angled' ? { ...ANGLED_VIEW } : null);
}

/**
 * Steep camera from the URL, for tuning: `?view=tilt` looks down at 50°
 * from vertical through a 30° lens; `&pitch=` and `&fov=` (degrees) tune it.
 * Anything else keeps the shipped near-overhead view (null).
 */
export function viewAngleFromUrl(search: string): { pitch: number; fov: number } | null {
  const q = new URLSearchParams(search);
  if (q.get('view') !== 'tilt') return null;
  const num = (key: string, fallback: number, min: number, max: number): number => {
    const v = Number(q.get(key));
    return q.has(key) && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
  };
  return { pitch: (num('pitch', 50, 0, 75) * Math.PI) / 180, fov: num('fov', 30, 10, 60) };
}

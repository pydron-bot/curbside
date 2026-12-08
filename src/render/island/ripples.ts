/**
 * Rings spreading on the water round a swimmer and a sinking car (Low Key):
 * faint by day, catching the light at night. Glows, so no extra draw call.
 */
import { GLOW, type GlowSprites } from '../glowSprites';
import type { Rect } from '../../world/city';
import { worldUniforms } from '../shaderLib';

export interface Ripple {
  x: number;
  z: number;
  /** Ring size, m (a person ~1, a car ~3). */
  size: number;
}

/** A glow source drawing two rings, out of step, round each of `list()`'s ripples. */
export function rippleGlows(list: () => readonly Ripple[]): (g: GlowSprites, view: Rect) => void {
  return (g, view) => {
    const t = worldUniforms.uTime.value;
    const lit = 0.12 + 0.25 * worldUniforms.uNight.value;
    for (const r of list()) {
      if (r.x < view.minX - 8 || r.x > view.maxX + 8 || r.z < view.minZ - 8 || r.z > view.maxZ + 8) continue;
      for (let k = 0; k < 2; k++) {
        const u = (t * 0.6 + k * 0.5) % 1;
        const d = r.size * (1.2 + 2.6 * u);
        const a = lit * (1 - u);
        g.addFlat(r.x, 0.06, r.z, 0, d, d, a * 0.8, a, a, GLOW.ring);
      }
    }
  };
}

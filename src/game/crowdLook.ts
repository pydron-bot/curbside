/**
 * The crowd's variety past colours: which hair, hat and bag each person
 * wears (the crowd bodies' variant parts, blender characters.py) and the
 * pattern on their shirt, with an accent colour for all three. Pure data;
 * render/characterModel.ts draws it.
 */
import type { BodyKind } from './bodies';
import type { CrowdLook } from '../render/characterModel';

/** Hats, bags, stripes and tees. */
export const ACCENTS = ['#c84632', '#2d5fa8', '#e0b52c', '#2f8a4a', '#e8e4da', '#1e1e22', '#d0608c', '#e07a28', '#5cc0c8'];

/** Street clothes and people's colours (sRGB). */
export const SHIRTS = ['#c94f4f', '#4f7cc9', '#5aa36a', '#d8d2c0', '#2f2f35', '#a0662f', '#7d4fc9', '#e08a3c'];
export const PANTS = ['#2e3a5c', '#3b3b3b', '#6b5a45', '#1f2a24', '#59606b'];
export const SKIN = ['#e0ac84', '#c68e63', '#8d5a3b', '#f1c9a5', '#5e3b26'];
export const HAIR = ['#281c16', '#5a3a22', '#bfa06a', '#1a1a1a', '#8c8c8c', '#7a3a1a'];

const pick = <T>(list: readonly T[], rand: () => number): T => list[Math.floor(rand() * list.length)];

/** Weighted choice among options 0.. (weights need not sum to 1). */
function weighted(weights: readonly number[], rand: () => number): number {
  let r = rand() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) if ((r -= weights[i]) <= 0) return i;
  return weights.length - 1;
}

/** Hair options (own, crop, afro, bun, bald, long) by body: own the most, a bun or long hair on the narrower frames. */
const HAIR_WEIGHTS: Partial<Record<BodyKind, readonly number[]>> = {
  player: [4, 3, 1.2, 0.6, 1.2, 0.6],
  player_f: [4, 1, 1.2, 2, 0.2, 2],
  ped_slim: [3, 2, 1.2, 1.2, 0.8, 1.2],
  ped_stocky: [4, 2.5, 1, 0.3, 2, 0.3],
  ped_coat: [4, 1, 1, 2, 0.3, 1],
};

/** A street look for someone wearing `body`, and their accent colour. */
export function randomCrowdLook(body: BodyKind, rand: () => number): { look: CrowdLook; accent: string } {
  const hair = weighted(HAIR_WEIGHTS[body] ?? [1], rand);
  // Most go bareheaded; the stocky body's own hair is already a ball cap.
  const capped = body === 'ped_stocky' && hair === 0;
  const hat = capped ? 0 : weighted([6.5, 1.2, 1.6, 0.7], rand);
  const back = weighted([5, 2, 1.5, body === 'ped_slim' ? 1.5 : 0], rand);
  const pattern = weighted([6, 1.4, 1.4, 1, 0.35], rand);
  return { look: { hair, hat, back, pattern }, accent: pick(ACCENTS, rand) };
}

/**
 * See-through (the tilted view): buildings, roofs and trees between the
 * camera and the player are cut away round the player (shaderLib
 * UB_SEE_THROUGH), so a tall block never hides you or the street you're on.
 * Pure: Look feeds the result to worldUniforms.uSeeThrough.
 */

/** Walls are kept up to this height (m) inside the cut, so a building still shows its outline. */
export const SEE_THROUGH_STUB = 0.9;

/** The cut's radius as a share of the eye's distance from the player: about 9° of view round them. */
const RADIUS_PER_METRE = 0.16;
const MIN_RADIUS = 5;
const MAX_RADIUS = 14;

/** Aim at the middle of a body on foot, the roof line of a car. */
export const SEE_THROUGH_AIM_FOOT = 1;
export const SEE_THROUGH_AIM_CAR = 0.9;

/** The cylinder's radius (m) for an eye `eyeDistance` m from the player; it widens with a car's extra reach. */
export function seeThroughRadius(eyeDistance: number, reach = 0): number {
  return Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, eyeDistance * RADIUS_PER_METRE) + Math.max(0, reach - 2) * 0.5);
}

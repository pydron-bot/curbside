/**
 * Street lamps: the posts' shape and the reach of their light, which the
 * shaders work out analytically (no real lights: render/shaderLib.ts
 * `ubStreetLight`, from the map's lamp table, world/lampField.ts). Pure
 * data, no three.js.
 */
import { fieldLampsNear, lampField } from './lampField';

/** Height of the lamp head's underside, m (props.glb `streetlamp`: the `lamp` face at 5.87 m). */
export const LAMP_HEIGHT = 5.87;
/** How far the arm reaches out over the road, m (the model's head is 1.85 m out from the pole). */
export const LAMP_ARM = 1.85;

/**
 * The lamps' light reaches this far (squared, m², from the head): the shaders'
 * falloff (render/shaderLib.ts `ubLampTerm`) is zero beyond it.
 */
export const LAMP_REACH2 = 132;

/**
 * The lamp heads whose light can reach anything within `radius` of (x, z)
 * (horizontally: the reach is in 3D, so this errs wide), from the map's
 * lamp table (world/lampField.ts). Writes the first `max` as x, z pairs
 * into `out` from `o` and returns how many there are in all (more than
 * `max`: the caller can't use the short list); 0 before a map's lamps are
 * in. Allocates nothing.
 */
export function lampsNear(x: number, z: number, radius: number, out: Float32Array, o: number, max: number): number {
  const field = lampField();
  return field ? fieldLampsNear(field, x, z, radius, out, o, max) : 0;
}

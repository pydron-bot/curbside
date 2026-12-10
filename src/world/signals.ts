/**
 * The traffic-light lenses' cycle as drawn: the lit lens of a traffic_light
 * prop (render/worldProps.ts glows, and SIGNAL_GLSL in the prop shader, from
 * the clock's time sent as a uniform) at its `phase` s into the cycle, for
 * its road (`eastWest`). Each road gets green, amber, then all-red before
 * the other's turn. Pure maths, no three.js.
 */
export type Signal = 'red' | 'amber' | 'green';

/** One full cycle, s: each road gets GREEN, then AMBER, then ALL_RED before the other's turn. */
export const SIGNAL_CYCLE = 24;
const GREEN = 9;
const AMBER = 2;

/** The light for one road (east-west or north-south) at `t` s into its junction's cycle. */
export function signalAt(eastWest: boolean, t: number): Signal {
  let u = t % SIGNAL_CYCLE;
  if (u < 0) u += SIGNAL_CYCLE;
  if (eastWest) u -= SIGNAL_CYCLE / 2;
  if (u < 0 || u >= SIGNAL_CYCLE / 2) return 'red';
  return u < GREEN ? 'green' : u < GREEN + AMBER ? 'amber' : 'red';
}

/**
 * The same cycle in GLSL: 0 red, 1 amber, 2 green for road `ew` (1 east-west)
 * at `t` s into the junction's cycle.
 */
export const SIGNAL_GLSL = /* glsl */ `
int ubSignal(float ew, float t) {
  float u = mod(t, ${SIGNAL_CYCLE.toFixed(1)}) - ew * ${(SIGNAL_CYCLE / 2).toFixed(1)};
  if (u < 0.0 || u >= ${(SIGNAL_CYCLE / 2).toFixed(1)}) return 0;
  return u < ${GREEN.toFixed(1)} ? 2 : (u < ${(GREEN + AMBER).toFixed(1)} ? 1 : 0);
}
`;

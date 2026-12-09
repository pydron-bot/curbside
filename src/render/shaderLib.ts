/**
 * GLSL shared by the world's materials, injected with onBeforeCompile so
 * three.js lighting, shadows and fog keep working:
 *
 * - `worldUniforms`: one set of uniform objects (time, night, wetness, lamp
 *   colour) shared by reference across every material, so SceneLighting
 *   updates them once per frame with no recompiles.
 * - Integer hashing and value noise (exact on mobile GPUs at any world
 *   coordinate, unlike the classic fract(sin()) hash).
 * - `ubStreetLight(worldPos, normal)`: the street lamps' light, computed
 *   analytically from the lamp layout in world/streetLamps.ts. Ground, walls,
 *   cars and people all pick it up at night with no real lights at all.
 */
import { Color, DataTexture, FloatType, NearestFilter, RGBAFormat, Vector3, Vector4, type IUniform } from 'three';
import { BLOCKS_PER_SIDE, BLOCK_SIZE, HALF_EXTENT, type City } from '../world/city';
import { SHADER_LOOK_FLOATS, shaderLookGlsl } from './lookTuning';
import { SEE_THROUGH_STUB } from './seeThrough';
import { DARK_LAMP_SLOTS, LAMP_ARM, LAMP_HEIGHT, LAMP_OFFSET, LAMP_REACH2, LAMP_SPACING, lampsNear } from '../world/streetLamps';
import { GRAPH_WORLD } from '../world/mapChoice';
import { LAMP_FAR, LAMP_FIELD_CELL, LAMP_FIELD_SLOTS, setLampField, type LampField } from '../world/lampField';

/** Knocked-down lamps whose light the shaders put out (render/poleFx.ts); past this many, the oldest come back on. */
export const OUT_LAMP_SLOTS = 8;

export const worldUniforms = {
  /** Seconds since start (animated water, blinking lights, neon flicker). */
  uTime: { value: 0 },
  /** 0 by day, 1 at night. */
  uNight: { value: 0 },
  /** How far into the night it is: 0 until 20:00, rising to 1 by 04:00, back to 0 at dawn (windows go out). */
  uLate: { value: 0 },
  /** 0 dry .. 1 soaked: darker surfaces and puddles (rain hook). */
  uWetness: { value: 0 },
  /** How hard it's raining now, 0..1 (ripples in the puddles; wetness lags it). */
  uRain: { value: 0 },
  /** Street lamp colour (linear). */
  uLampColor: { value: new Color('#ffb866') },
  /** Sky colour (linear), for faked reflections in glass and puddles. */
  uSkyTint: { value: new Color('#bcd2ff') },
  /** Up to four police light bars near the view (x, z, strength 0..1, unused), washing walls and road (CarBatch sets them). */
  uSirens: { value: [new Vector4(), new Vector4(), new Vector4(), new Vector4()] },
  /** A plane or blimp overhead (x, z, heading, kind: 0 none, 1 plane, 2 blimp): its shadow (render/flyovers.ts). */
  uFlyer: { value: new Vector4() },
  /** Toward the sun (sceneLighting sets it; the moon's at night, when glints are off). */
  uSunDir: { value: new Vector3(0, 1, 0) },
  /** Morning mist, 0..1 (timeOfDay morningMist): low haze in the streets at dawn, most in the old town and residential districts. */
  uMist: { value: 0 },
  /** The last two explosions' flashes (x, z, strength fading from 1, unused), lighting walls and road (Effects sets them). */
  uBlasts: { value: [new Vector4(), new Vector4()] },
  /** Merged blocks' interiors (round 3: minX, minZ, maxX, maxZ): the lamps that stood along a removed road inside one are gone, so the lattice skips them. */
  uDarkLamps: { value: Array.from({ length: DARK_LAMP_SLOTS }, () => new Vector4()) },
  /** How many of uDarkLamps are in use (0: the lattice as ever). */
  uDarkCount: { value: 0 },
  /** Lamp heads whose posts a car knocked down (x, z, x, z; setLampsOut): their light is out. */
  uOutLamps: { value: Array.from({ length: OUT_LAMP_SLOTS / 2 }, () => new Vector4(LAMP_FAR, LAMP_FAR, LAMP_FAR, LAMP_FAR)) },
  /** How many of uOutLamps' heads are in use (0: every lamp lit, and the check is skipped). */
  uOutCount: { value: 0 },
  /**
   * See-through (seeThrough.ts): where the player is (x, y, z) and the radius
   * (m) of the cylinder toward the eye in which buildings, roofs and trees
   * are cut away so they never hide them; radius 0 cuts nothing.
   */
  uSeeThrough: { value: new Vector4() },
  /** Low Key's lamp table (world/lampField.ts): per cell, LAMP_FIELD_SLOTS heads as RGBA (x, z, x, z) texels. */
  uLampGrid: { value: new DataTexture(new Float32Array(4).fill(1e5), 1, 1, RGBAFormat, FloatType) },
  /** The table's origin (x, z) and size in cells (cols, rows). */
  uLampGridInfo: { value: new Vector4(0, 0, 1, 1) },
  /** The LOOK panel's shader sliders (lookTuning SHADER_LOOK): each the distance from the code's value, read through LK_* macros. */
  uLook: { value: new Float32Array(SHADER_LOOK_FLOATS) },
} satisfies Record<string, IUniform>;

/** Add the shared world uniforms to a shader being compiled. */
export function useWorldUniforms(shader: { uniforms: Record<string, IUniform> }): void {
  Object.assign(shader.uniforms, worldUniforms);
}

const f = (n: number) => n.toFixed(4);


/** Round 3: put out the lamps inside the city's merged blocks (the dressing places no posts there). */
export function setDarkLamps(city: City): void {
  const rects = worldUniforms.uDarkLamps.value;
  let n = 0;
  for (const b of city.blocks) {
    if (!b.merge || b.merge.bx !== b.bx || b.merge.bz !== b.bz || n >= DARK_LAMP_SLOTS) continue;
    const r = b.interior;
    rects[n++].set(r.minX, r.minZ, r.maxX, r.maxZ);
  }
  worldUniforms.uDarkCount.value = n;
}

/**
 * Put out the lamps with these heads (x, z pairs, the first `n` of them,
 * at most OUT_LAMP_SLOTS): their posts were knocked down. A uniform, so
 * nothing compiles.
 */
export function setLampsOut(heads: ArrayLike<number>, n: number): void {
  const slots = worldUniforms.uOutLamps.value;
  const count = Math.min(n, OUT_LAMP_SLOTS);
  for (let i = 0; i < OUT_LAMP_SLOTS; i++) {
    const v = slots[i >> 1];
    const x = i < count ? heads[i * 2] : LAMP_FAR;
    const z = i < count ? heads[i * 2 + 1] : LAMP_FAR;
    if (i & 1) {
      v.z = x;
      v.w = z;
    } else {
      v.x = x;
      v.y = z;
    }
  }
  worldUniforms.uOutCount.value = count;
}

/**
 * The see-through cut, for fragment shaders of things that can stand between
 * the camera and the player (buildings, roof boxes, props, trees): call
 * seeThroughCut('worldPos') first thing in main(). Inside a cylinder from the player
 * toward the eye (and above a low stub, so a building keeps its outline on
 * the ground) the surface is discarded, its edge dithered (4×4 Bayer) so it
 * stays opaque: no sorting, no blending, the shadow pass untouched.
 */
let seeThroughOn = false;

/**
 * Build the cut into the shaders (the tilted view, before the first frame
 * compiles them). Off, they have no discard at all: on Apple's GPUs a
 * shader that can discard costs hidden-surface removal even when it doesn't.
 */
export function enableSeeThrough(): void {
  seeThroughOn = true;
}

/**
 * Switch the cut on or off (Settings → View). Materials built with it carry
 * seeThroughKey() in their program cache key, so after this they compile
 * afresh: switch behind a menu, then warm the shaders (Look.recompile).
 * Returns whether anything changed.
 */
export function setSeeThrough(on: boolean): boolean {
  if (seeThroughOn === on) return false;
  seeThroughOn = on;
  return true;
}

/** Part of the program cache key of every material that cuts (so turning the cut on or off compiles new programs). */
export function seeThroughKey(): string {
  return seeThroughOn ? '-cut' : '';
}

/** The call that cuts at world position `pos` (a GLSL expression), or nothing with the cut off. */
export function seeThroughCut(pos: string): string {
  return seeThroughOn ? `ubSeeThroughCut(${pos});` : '';
}

export const UB_SEE_THROUGH = /* glsl */ `
uniform vec4 uSeeThrough;
float ubSeeThroughK(vec3 p) {
  float r = uSeeThrough.w;
  if (r <= 0.0) return 0.0;
  vec3 dir = normalize(cameraPosition - uSeeThrough.xyz);
  vec3 d = p - uSeeThrough.xyz;
  float t = dot(d, dir);
  float perp = length(d - dir * t);
  return (1.0 - smoothstep(r * 0.65, r, perp)) * smoothstep(0.3, 1.5, t) * smoothstep(${f(SEE_THROUGH_STUB)}, ${f(SEE_THROUGH_STUB + 0.6)}, p.y);
}
void ubSeeThroughCut(vec3 p) {
  float k = ubSeeThroughK(p);
  if (k <= 0.0) return;
  ivec2 q = ivec2(gl_FragCoord.xy) & 3;
  // 4×4 Bayer threshold.
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  if (k * 16.0 > float(m[q.y * 4 + q.x]) + 0.5) discard;
}
`;

/** Declarations + helpers; include once per shader stage that needs them. */
export const UB_COMMON = /* glsl */ `
uniform float uTime;
uniform float uNight;
uniform float uLate;
uniform float uWetness;
uniform float uRain;
uniform vec3 uLampColor;
uniform vec3 uSkyTint;
uniform vec4 uSirens[4];
uniform vec4 uBlasts[2];
uniform vec3 uSunDir;
uniform vec4 uFlyer;
uniform float uMist;
uniform vec4 uDarkLamps[${DARK_LAMP_SLOTS}];
uniform int uDarkCount;
${shaderLookGlsl()}
const float UB_HALF = ${f(HALF_EXTENT)};
const float UB_BLOCK = ${f(BLOCK_SIZE)};
const float UB_BLOCKS = ${f(BLOCKS_PER_SIDE)};

uint ubPcg(uint v) {
  uint state = v * 747796405u + 2891336453u;
  uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}
/**
 * Hash of an integer lattice point (pass floor()ed coordinates), 0..1. The
 * coordinates are mixed by odd multipliers and go through one PCG round: half
 * the cost of nesting a round per axis, and noise calls a lot of these.
 */
float ubHash(vec2 p) {
  uvec2 q = uvec2(ivec2(p) + 1048576);
  return float(ubPcg(q.x * 1597334677u ^ q.y * 3812015801u)) * (1.0 / 4294967296.0);
}
float ubHash3(vec3 p) {
  uvec3 q = uvec3(ivec3(p) + 1048576);
  return float(ubPcg(q.x * 1597334677u ^ q.y * 3812015801u ^ q.z * 2798796415u)) * (1.0 / 4294967296.0);
}
/** Smooth value noise, 0..1. */
float ubNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 u = fract(p);
  u = u * u * (3.0 - 2.0 * u);
  float a = ubHash(i);
  float b = ubHash(i + vec2(1.0, 0.0));
  float c = ubHash(i + vec2(0.0, 1.0));
  float d = ubHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float ubFbm(vec2 p) {
  return ubNoise(p) * 0.6 + ubNoise(p * 2.13 + 17.0) * 0.28 + ubNoise(p * 4.37 + 41.0) * 0.12;
}
/**
 * Cloud shadows drifting over the city by day (0.25.0): patches ~30-50 m
 * across moving with the wind (smaller than the view, so their edges pass through it), the cover thickening and thinning slowly. A
 * multiplier for a surface's base colour (lit windows and neon are emissive,
 * so they stay bright); 1 at night and in the rain (overcast already).
 */
/**
 * Morning mist at a point y m up, where the district weight is dw
 * (1 in the old town and the residential streets): drifting patches of low
 * haze, thickest on the ground and gone by 5 m. 0 outside the dawn hours.
 */
float ubMist(vec2 xz, float y, float dw) {
  if (uMist < 0.01) return 0.0;
  vec2 q = xz * 0.03 + uTime * vec2(0.021, 0.008);
  float n = smoothstep(0.35, 0.7, ubFbm(q));
  return min(uMist * dw * (0.15 + 0.85 * n), 1.0) * (1.0 - smoothstep(0.0, 5.0, y));
}

/** The mist's colour: pale, warmed by the dawn sky. */
vec3 ubMistColour() {
  return mix(vec3(0.6, 0.62, 0.66), uSkyTint, 0.22);
}

float ubCloudShade(vec2 xz) {
  float day = 1.0 - uNight;
  if (day < 0.02) return 1.0;
  vec2 p = (xz + uTime * vec2(3.6, 1.3)) * 0.026;
  float cover = 0.6 + 0.2 * (1.0 - LK_COVER) + 0.05 * sin(uTime * 0.013);
  float c = smoothstep(cover, cover + 0.08, ubFbm(p));
  float shade = 1.0 - min(0.28 * LK_CLOUD, 0.9) * c * day * (1.0 - 0.8 * uWetness);
  if (uFlyer.w > 0.5) {
    // A plane's or blimp's shadow sliding over (render/flyovers.ts): along = its heading, across = to its side.
    vec2 d = xz - uFlyer.xy;
    float sh = sin(uFlyer.z);
    float ch = cos(uFlyer.z);
    float along = d.x * sh + d.y * ch;
    float across = d.x * ch - d.y * sh;
    float ax = abs(across);
    float m;
    if (uFlyer.w < 1.5) {
      float fuselage = (1.0 - smoothstep(0.9, 1.4, ax)) * (1.0 - smoothstep(11.0, 12.0, abs(along)));
      float wing = (1.0 - smoothstep(12.5, 13.5, ax)) * (1.0 - smoothstep(1.2, 1.8, abs(along - 1.0 + ax * 0.22)));
      float tail = (1.0 - smoothstep(4.0, 4.6, ax)) * (1.0 - smoothstep(0.6, 1.1, abs(along + 10.0 - ax * 0.15)));
      // The contrail's faint shadow, widening and fading behind it.
      float trail = (1.0 - smoothstep(0.4 - along * 0.012, 0.9 - along * 0.012, ax)) * step(along, -12.0) * (1.0 - smoothstep(40.0, 260.0, -along)) * 0.3;
      m = max(max(fuselage, wing), max(tail, trail));
    } else {
      float body = length(vec2(across / 4.6, along / 17.0));
      m = max(1.0 - smoothstep(0.92, 1.05, body), (1.0 - smoothstep(0.9, 1.2, ax)) * (1.0 - smoothstep(2.5, 3.0, abs(along))));
    }
    shade *= 1.0 - min(0.46 * LK_FLYER, 0.95) * m * day;
  }
  return shade;
}
/**
 * A glint of the sun off a shiny surface at wp with normal n, as the camera
 * sees it: a tight highlight where the reflection points at the eye (cars'
 * windscreens as they turn, glass towers), by day only. sharp ~40..300.
 */
float ubGlint(vec3 wp, vec3 n, float sharp) {
  if (uNight > 0.98) return 0.0;
  vec3 v = normalize(cameraPosition - wp);
  float s = max(dot(reflect(-uSunDir, n), v), 0.0);
  return pow(s, sharp) * (1.0 - uNight) * LK_GLINT;
}
/** 1 inside [a, b], anti-aliased over width w. */
float ubBand(float x, float a, float b, float w) {
  return smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x);
}
/** 1 where |x| < r, anti-aliased. */
float ubLine(float x, float r, float w) {
  return 1.0 - smoothstep(r - w, r + w, abs(x));
}
`;

/** The city's lamps: a lattice along the grid's roads, walked analytically. */
const CITY_STREET_LIGHT = /* glsl */ `
/** Irradiance from nearby street lamps at world position wp with unit normal n (0 by day). */
vec3 ubStreetLight(vec3 wp, vec3 n) {
  if (uNight < 0.01) return vec3(0.0);
  vec2 g = wp.xz + UB_HALF;
  vec2 cell = floor(g / UB_BLOCK);
  vec2 local = g - cell * UB_BLOCK;
  vec2 line = floor(g / UB_BLOCK + 0.5);
  vec2 origin = cell * UB_BLOCK - UB_HALF;
  float sum = 0.0;
  // Lamps beside the north-south roads, spaced along z within this block row.
  if (cell.y >= 0.0 && cell.y < UB_BLOCKS) {
    float za = origin.y + UB_LAMP_SPACING * clamp(floor(local.y / UB_LAMP_SPACING), 1.0, 2.0);
    for (int s = 0; s < 2; s++) {
      float side = s == 0 ? -1.0 : 1.0;
      float col = line.x - (s == 0 ? 1.0 : 0.0);
      if (col < 0.0 || col >= UB_BLOCKS) continue;
      float lx = line.x * UB_BLOCK - UB_HALF + side * UB_LAMP_OFF;
      if (uDarkCount > 0 && ubLampGone(vec2(lx, za + UB_LAMP_SPACING * 0.5))) continue;
      sum += ubLampTerm(wp, n, vec2(lx, za)) + ubLampTerm(wp, n, vec2(lx, za + UB_LAMP_SPACING));
    }
  }
  // Lamps beside the east-west roads, spaced along x within this block column.
  if (cell.x >= 0.0 && cell.x < UB_BLOCKS) {
    float xa = origin.x + UB_LAMP_SPACING * clamp(floor(local.x / UB_LAMP_SPACING), 1.0, 2.0);
    for (int s = 0; s < 2; s++) {
      float side = s == 0 ? -1.0 : 1.0;
      float row = line.y - (s == 0 ? 1.0 : 0.0);
      if (row < 0.0 || row >= UB_BLOCKS) continue;
      float lz = line.y * UB_BLOCK - UB_HALF + side * UB_LAMP_OFF;
      if (uDarkCount > 0 && ubLampGone(vec2(xa + UB_LAMP_SPACING * 0.5, lz))) continue;
      sum += ubLampTerm(wp, n, vec2(xa, lz)) + ubLampTerm(wp, n, vec2(xa + UB_LAMP_SPACING, lz));
    }
  }
  return uLampColor * (sum * uNight);
}
`;

/** Low Key's lamps: the heads listed for the fragment's cell in uLampGrid (world/lampField.ts). */
const ISLAND_STREET_LIGHT = /* glsl */ `
uniform sampler2D uLampGrid;
uniform vec4 uLampGridInfo;
/** Irradiance from nearby street lamps at world position wp with unit normal n (0 by day). */
vec3 ubStreetLight(vec3 wp, vec3 n) {
  if (uNight < 0.01) return vec3(0.0);
  ivec2 c = ivec2(floor((wp.xz - uLampGridInfo.xy) * ${f(1 / LAMP_FIELD_CELL)}));
  if (c.x < 0 || c.y < 0 || float(c.x) >= uLampGridInfo.z || float(c.y) >= uLampGridInfo.w) return vec3(0.0);
  float sum = 0.0;
  for (int k = 0; k < ${LAMP_FIELD_SLOTS / 2}; k++) {
    vec4 h = texelFetch(uLampGrid, ivec2(c.x * ${LAMP_FIELD_SLOTS / 2} + k, c.y), 0);
    if (h.x > 9.0e4) break;
    sum += ubLampTerm(wp, n, h.xy);
    if (h.z < 9.0e4) sum += ubLampTerm(wp, n, h.zw);
  }
  return uLampColor * (sum * uNight);
}
`;

/** Light the world from Low Key's lamp table: the shaders' texture and lampsNear's lookups. Call before the first frame. */
export function useLampField(field: LampField): void {
  setLampField(field);
  const tex = new DataTexture(field.slots, field.cols * (LAMP_FIELD_SLOTS / 2), field.rows, RGBAFormat, FloatType);
  tex.minFilter = tex.magFilter = NearestFilter;
  tex.needsUpdate = true;
  worldUniforms.uLampGrid.value = tex;
  worldUniforms.uLampGridInfo.value.set(field.minX, field.minZ, field.cols, field.rows);
}

/**
 * Street lighting. Lamp heads hang LAMP_OFFSET - LAMP_ARM from every road
 * centreline (both sides), LAMP_SPACING apart along each block side, at
 * LAMP_HEIGHT. A fragment only looks at the two nearest lamps on each of the
 * four nearest lamp lines (8 in all), skipped entirely by day.
 * Needs UB_COMMON.
 */
export const UB_STREET_LIGHT = /* glsl */ `
const float UB_LAMP_OFF = ${f(LAMP_OFFSET - LAMP_ARM)};
const float UB_LAMP_SPACING = ${f(LAMP_SPACING)};
const float UB_LAMP_H = ${f(LAMP_HEIGHT - 0.25)};
const float UB_LAMP_REACH2 = ${f(LAMP_REACH2)};
uniform vec4 uOutLamps[${OUT_LAMP_SLOTS / 2}];
uniform int uOutCount;

/** Is the lamp at head position lamp one a removed road took (inside a merged block: uDarkLamps)? */
bool ubLampGone(vec2 lamp) {
  for (int i = 0; i < ${DARK_LAMP_SLOTS}; i++) {
    if (i >= uDarkCount) break;
    vec4 r = uDarkLamps[i];
    if (lamp.x > r.x && lamp.x < r.z && lamp.y > r.y && lamp.y < r.w) return true;
  }
  return false;
}

/** Is the lamp with head position lamp one whose post a car knocked down (uOutLamps)? */
bool ubLampOut(vec2 lamp) {
  for (int i = 0; i < ${OUT_LAMP_SLOTS / 2}; i++) {
    if (i * 2 >= uOutCount) break;
    vec4 o = uOutLamps[i];
    vec2 a = lamp - o.xy;
    vec2 b = lamp - o.zw;
    if (dot(a, a) < 0.25 || dot(b, b) < 0.25) return true;
  }
  return false;
}

float ubLampTerm(vec3 wp, vec3 n, vec2 lamp) {
  vec3 L = vec3(lamp.x, UB_LAMP_H, lamp.y) - wp;
  float d2 = dot(L, L);
  float reach = max(1.0 - d2 / UB_LAMP_REACH2, 0.0);
  // Only lamps in reach are looked up (most terms aren't), and only while any is out.
  if (uOutCount > 0 && reach > 0.0 && ubLampOut(lamp)) return 0.0;
  float ndl = max(dot(n, L) * inversesqrt(d2), 0.0);
  return ndl * reach * reach * (34.0 / (d2 + 7.0));
}

/**
 * Police light bars washing what's round them red and blue (uSirens), on the
 * cars' own strobe (CarBatch: blue the first half of each 0.4 s, red the
 * second), fading out over about 20 m; brighter at night.
 */
vec3 ubSirenWash(vec3 wp, vec3 n) {
  vec3 sum = vec3(0.0);
  float phase = fract(uTime * 2.5);
  float half_ = fract(phase * 2.0);
  float strobe = smoothstep(0.0, 0.06, half_) * (1.0 - smoothstep(0.55, 0.85, half_));
  vec3 col = phase < 0.5 ? vec3(0.12, 0.28, 1.0) : vec3(1.0, 0.07, 0.05);
  for (int i = 0; i < 4; i++) {
    vec4 s = uSirens[i];
    if (s.z <= 0.0) continue;
    vec3 L = vec3(s.x, 1.8, s.y) - wp;
    float d2 = dot(L, L);
    float ndl = max(dot(n, L) * inversesqrt(d2 + 1e-4), 0.0);
    float reach = max(1.0 - d2 / 420.0, 0.0);
    sum += ndl * reach * reach * s.z * (14.0 / (d2 + 10.0));
  }
  return col * sum * strobe * (0.3 + 0.7 * uNight);
}

/** An explosion's flash on what's round it (uBlasts): hot orange-white, out to about 30 m, gone in a fifth of a second. */
vec3 ubBlastFlash(vec3 wp, vec3 n) {
  float sum = 0.0;
  for (int i = 0; i < 2; i++) {
    vec4 b = uBlasts[i];
    if (b.z <= 0.0) continue;
    vec3 L = vec3(b.x, 2.2, b.y) - wp;
    float d2 = dot(L, L);
    float ndl = max(dot(n, L) * inversesqrt(d2 + 1e-4), 0.0);
    float reach = max(1.0 - d2 / 900.0, 0.0);
    sum += ndl * reach * b.z * (40.0 / (d2 + 12.0));
  }
  return vec3(1.0, 0.62, 0.3) * sum;
}

${GRAPH_WORLD ? ISLAND_STREET_LIGHT : CITY_STREET_LIGHT}
`;

/** aLamps.x for a thing no lamp reaches (an empty slot is the same: far away, it adds nothing). */
export const LAMPS_NONE = 1e5;
/** aLamps.x for a thing more lamps reach than the list holds: the shader walks the lattice (ubStreetLight). */
export const LAMPS_ALL = -1e6;

/**
 * A thing's street-lamp short list for UB_LAMP_LIST, into `out` at `o`
 * (x, z, x, z): the two heads that can reach anything within `radius` of
 * (x, z), else LAMPS_NONE or LAMPS_ALL. Allocates nothing.
 */
export function lampList(x: number, z: number, radius: number, out: Float32Array, o: number): void {
  const n = lampsNear(x, z, radius, out, o, 2);
  if (n > 2) out[o] = LAMPS_ALL;
  else if (n === 0) out[o] = LAMPS_NONE;
  if (n < 2) {
    out[o + 2] = LAMPS_NONE;
    out[o + 3] = LAMPS_NONE;
  }
}

/**
 * The street lamps' light from a short list worked out per instance on the
 * CPU (lampList: the two heads in reach of the whole thing), in place of
 * ubStreetLight's lattice walk of eight per fragment: the same light (every
 * lamp left out is out of reach), at a quarter of the terms. Things more
 * lamps reach (at a junction, the big ones) walk the lattice as before.
 * Needs UB_STREET_LIGHT and `vPropLamps` (the instance's aLamps, flat).
 */
export const UB_LAMP_LIST = /* glsl */ `
vec3 ubListedLight(vec3 wp, vec3 n) {
  if (uNight < 0.01 || vPropLamps.x > ${f(LAMPS_NONE / 2)}) return vec3(0.0);
  if (vPropLamps.x < ${f(LAMPS_ALL / 2)}) return ubStreetLight(wp, n);
  return uLampColor * ((ubLampTerm(wp, n, vPropLamps.xy) + ubLampTerm(wp, n, vPropLamps.zw)) * uNight);
}
`;

/** Glue for onBeforeCompile: insert `code` after the first occurrence of `anchor`. */
export function after(source: string, anchor: string, code: string): string {
  if (!source.includes(anchor)) throw new Error(`shader anchor not found: ${anchor}`);
  return source.replace(anchor, `${anchor}\n${code}`);
}

/** Replace the first occurrence of `anchor` (which must exist). */
export function replace(source: string, anchor: string, code: string): string {
  if (!source.includes(anchor)) throw new Error(`shader anchor not found: ${anchor}`);
  return source.replace(anchor, code);
}

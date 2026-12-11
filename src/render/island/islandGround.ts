/**
 * Low Key's ground: one big plane drawn in the fragment shader from the
 * island's baked distance fields (world/islandField.ts): lush, patchy grass
 * with a pale rim at the shore, the beach's sand going dark and wet at the
 * waterline, foam, and the sea going from turquoise shallows to deep blue,
 * waves and the sun's glitter on it. Roads and paving are drawn before it
 * (islandPaving.ts), and it fills what they left. A MeshLambertMaterial
 * underneath, so sun, shadows, fog and the street lamps work as on the
 * city's ground.
 */
import { ClampToEdgeWrapping, DataTexture, DataUtils, FloatType, HalfFloatType, LinearFilter, Mesh, MeshLambertMaterial, NearestFilter, NotEqualStencilFunc, PlaneGeometry, RGBAFormat, RGFormat, RedFormat, UnsignedByteType } from 'three';
import { UB_COMMON, UB_STREET_LIGHT, after, replace, useWorldUniforms } from '../shaderLib';
import type { IslandField } from '../../world/islandField';
import type { UrbanZone } from '../../world/cityLots';
import type { Rect } from '../../world/city';
import { ISLAND_GRASS_GLSL } from './grassGlsl';
import { CITY_LOT_GLSL } from './cityLotGlsl';
import { PAVED, PAVING_ORDER } from './islandPaving';
import { RURAL_GROUND_GLSL, VALLEY_FOG } from './ruralGlsl';

/** A map's city (world/islandWorld.ts `urban`): its grounds' zones and per-cell facts, and the buildings whose footprints darken the ground round them. */
export interface UrbanGroundInput {
  zones: readonly UrbanZone[];
  cells: Uint8Array;
  buildings: readonly Rect[];
}

/** Contact shadows' texel, about the grid city's (~1.1 m), m. */
const AO_CELL = 1.1;

/** The plane's side, m: well past the fog in every view, so the sea meets the sky. */
const SEA_SIZE = 6000;

export function createIslandGround(field: IslandField, urban: UrbanGroundInput | null = null): Mesh {
  const tex = fieldTexture(field);
  const city = urban ? urbanTextures(field, urban) : null;
  const rural = field.rural ? ruralTexture(field) : null;
  // No depth written: on the iPhone the depth across this one huge quad is
  // centimetres out, enough for the grass to poke through the paving (8 mm
  // up) and hide the marker ring. Drawn after everything opaque that stands
  // on it and after the paving (renderOrder), still depth-tested, so it
  // hides what's under the water (swimmers, sinking cars) and nothing above
  // it, and only where the paving left no mark in the stencil: the GPU skips
  // those pixels before shading them.
  const mat = new MeshLambertMaterial({ color: '#ffffff', depthWrite: false });
  mat.stencilWrite = true;
  mat.stencilWriteMask = 0;
  mat.stencilRef = PAVED;
  mat.stencilFunc = NotEqualStencilFunc;
  const origin = { value: [field.minX, field.minZ] };
  const size = { value: [field.cols * field.cell, field.rows * field.cell] };
  mat.onBeforeCompile = (shader) => {
    useWorldUniforms(shader);
    shader.uniforms.uField = { value: tex };
    shader.uniforms.uFieldOrigin = origin;
    shader.uniforms.uFieldSize = size;
    if (city) {
      shader.uniforms.uZones = { value: city.zones };
      shader.uniforms.uZoneInfo = { value: city.info };
      shader.uniforms.uAo = { value: city.ao };
      shader.uniforms.uAoInfo = city.aoInfo;
      shader.defines = { ...shader.defines, URBAN: '', FIELD_CELL: field.cell.toFixed(3) };
    }
    if (rural) {
      shader.uniforms.uRural = { value: rural };
      shader.defines = { ...shader.defines, RURAL: '', FIELD_CELL: field.cell.toFixed(3), VALLEY_FOG: VALLEY_FOG.toFixed(2) };
    }
    shader.vertexShader = after(shader.vertexShader, '#include <common>', 'varying vec2 vGroundXZ;');
    shader.vertexShader = after(shader.vertexShader, '#include <project_vertex>', 'vGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <common>',
      `varying vec2 vGroundXZ;
      uniform sampler2D uField;
      uniform vec2 uFieldOrigin;
      uniform vec2 uFieldSize;
      ${UB_COMMON}
      ${UB_STREET_LIGHT}
      ${ISLAND_GRASS_GLSL}
      ${city ? URBAN_GROUND_GLSL : 'vec3 srgb(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }'}
      ${rural ? RURAL_GROUND_GLSL : ''}
      ${ISLAND_GROUND_GLSL}`,
    );
    shader.fragmentShader = replace(
      shader.fragmentShader,
      '#include <color_fragment>',
      `vec3 groundGlow = vec3(0.0);
      float groundWater = 0.0;
      diffuseColor.rgb = islandColour(vGroundXZ, groundGlow, groundWater);
      diffuseColor.rgb *= mix(ubCloudShade(vGroundXZ), 1.0, groundWater * 0.5);`,
    );
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <emissivemap_fragment>',
      `vec3 gp = vec3(vGroundXZ.x, 0.0, vGroundXZ.y);
      vec3 gLamp = ubStreetLight(gp, vec3(0.0, 1.0, 0.0));
      totalEmissiveRadiance += groundGlow + diffuseColor.rgb * (gLamp + ubSirenWash(gp, vec3(0.0, 1.0, 0.0)) + ubBlastFlash(gp, vec3(0.0, 1.0, 0.0)));
      // Lamps on the water: a bright smear where they're reflected.
      totalEmissiveRadiance += gLamp * groundWater * 0.6;`,
    );
  };
  mat.customProgramCacheKey = () => (city ? 'curbside-island-ground-urban' : rural ? 'curbside-island-ground-rural' : 'curbside-island-ground');
  const ground = new Mesh(new PlaneGeometry(SEA_SIZE, SEA_SIZE), mat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.renderOrder = PAVING_ORDER + 1;
  ground.name = 'island-ground';
  // The sidewalks (islandPaving.ts) read the same zones for their district paving.
  if (city) Object.assign(ground.userData, { urbanZones: city.zones, urbanAo: city.ao, urbanAoInfo: city.aoInfo.value });
  return ground;
}

/** The two distance fields (coast, sand) as a filtered half-float RG texture. */
function fieldTexture(f: IslandField): DataTexture {
  const data = new Uint16Array(f.cols * f.rows * 2);
  for (let i = 0; i < f.cols * f.rows; i++) {
    data[i * 2] = DataUtils.toHalfFloat(Math.max(-200, Math.min(200, f.coast[i])));
    data[i * 2 + 1] = DataUtils.toHalfFloat(Math.max(-200, Math.min(200, f.sand.length === 1 ? f.sand[0] : f.sand[i])));
  }
  const tex = new DataTexture(data, f.cols, f.rows, RGFormat, HalfFloatType);
  tex.minFilter = tex.magFilter = LinearFilter;
  tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** The country's ground kind per field cell (world/islandField.ts RURAL), read unfiltered. */
function ruralTexture(f: IslandField): DataTexture {
  const tex = new DataTexture(f.rural!, f.cols, f.rows, RedFormat, UnsignedByteType);
  // Rows of bytes, not of four.
  tex.unpackAlignment = 1;
  tex.minFilter = tex.magFilter = NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/** The city grounds' textures: zone per field cell, the zones' frames, and the buildings' contact shadows. */
function urbanTextures(f: IslandField, u: UrbanGroundInput) {
  const zones = new DataTexture(u.cells, f.cols, f.rows, RGBAFormat, UnsignedByteType);
  zones.minFilter = zones.magFilter = NearestFilter;
  zones.needsUpdate = true;
  const n = Math.max(1, u.zones.length);
  // Rows: kind, seed, middle; half sizes, rectangle; a plaza's fountain from the middle, and whether it has one.
  const data = new Float32Array(n * 3 * 4);
  u.zones.forEach((z, i) => {
    data.set([z.kind, z.seed, z.cx, z.cz], i * 4);
    data.set([z.hx, z.hz, z.rect ? 1 : 0, 0], (n + i) * 4);
    data.set(z.fountain ? [z.fountain[0], z.fountain[1], 1, 0] : [0, 0, 0, 0], (2 * n + i) * 4);
  });
  const info = new DataTexture(data, n, 3, RGBAFormat, FloatType);
  info.minFilter = info.magFilter = NearestFilter;
  info.needsUpdate = true;
  const size = Math.max(f.cols, f.rows) * f.cell;
  const texels = Math.min(2048, Math.ceil(size / AO_CELL));
  const ao = contactShadows(u.buildings, f.minX, f.minZ, size, texels);
  return { zones, info, ao, aoInfo: { value: [f.minX, f.minZ, size] } };
}

/** A map's city grounds (world/cityLots.ts): the zone under a point, drawn as the City's lots (cityLotGlsl.ts). */
const URBAN_GROUND_GLSL = /* glsl */ `
vec3 srgb(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }
uniform sampler2D uZones;
uniform sampler2D uZoneInfo;
uniform sampler2D uAo;
uniform vec3 uAoInfo;
${CITY_LOT_GLSL}

/** The city ground at w (zone: the cell's RGBA bytes), its contact shadows on it. */
vec3 urbanGround(vec2 w, vec4 zone, float px, inout vec3 glow) {
  vec4 a = texelFetch(uZoneInfo, ivec2(int(zone.r) - 1, 0), 0);
  vec4 b = texelFetch(uZoneInfo, ivec2(int(zone.r) - 1, 1), 0);
  vec4 f = texelFetch(uZoneInfo, ivec2(int(zone.r) - 1, 2), 0);
  vec2 lp = w - a.zw;
  float kind = a.x;
  // A rectangle's edge is exact: past it, the cell's neighbour is the city's yards.
  if (b.z > 0.5 && (abs(lp.x) > b.x || abs(lp.y) > b.y)) kind = 0.0;
  vec3 c = cityLot(w, lp, b.xy, kind, a.y, f.xyz, px, glow);
  float ao = texture(uAo, (w - uAoInfo.xy) / uAoInfo.z).r;
  return c * mix(0.5, 1.0, ao);
}
`;

const ISLAND_GROUND_GLSL = /* glsl */ `

// A wave reaches the shore every this many seconds (staggered along it).
const float WAVE_PERIOD = 7.0;
// Breaking waves' spacing out in the shallows, m.
const float WAVE_SPACING = 13.0;

/** Foam's lace: bubbly, broken up, drifting. 0..1. */
float foamLace(vec2 w) {
  float a = ubNoise(w * 1.9 + vec2(uTime * 0.31, -uTime * 0.17));
  float b = ubNoise(w * 4.3 - vec2(uTime * 0.23, uTime * 0.29) + 11.0);
  return smoothstep(0.32, 0.72, a * 0.65 + b * 0.35);
}

/**
 * Ground colour at world xz; glow gets the sea's sky sheen, water how much of
 * it is sea. Land and sea are worked out apart (a branch each), so a pixel
 * pays for its own side and only the shoreline pays for both.
 */
vec3 islandColour(vec2 w, inout vec3 glow, inout float water) {
  vec2 uv = (w - uFieldOrigin) / uFieldSize;
  bool inField = uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0;
  vec2 fd = inField ? texture(uField, uv).rg : vec2(-200.0, -200.0);
  // Skip sand wobble well inland or on sandless maps (City, Northridge: fd.g == -200).
  float sand = fd.g > -20.0 ? fd.g + (ubNoise(w * 0.12) - 0.5) * 6.0 : -100.0;
  vec2 dw = fwidth(w);
  float wpx = max(dw.x, dw.y);
#ifdef URBAN
  vec4 zone = inField ? texelFetch(uZones, ivec2(floor((w - uFieldOrigin) / FIELD_CELL)), 0) * 255.0 : vec4(0.0);
#endif
  // Well inland (past the waves' reach, the shore's rim and the sand, whatever
  // their wobble): the land alone.
  if (fd.r > 12.0 && fd.g < -12.0) {
#ifdef RURAL
    return valleyFog(ruralGround(w, wpx), w, glow);
#endif
#ifdef URBAN
    return zone.r > 0.5 ? urbanGround(w, zone, wpx, glow) : islandGrass(w, sand);
#else
    return islandGrass(w, sand);
#endif
  }
  // The shore wanders a little off the field's 2 m grid.
  float coast = fd.r + (ubFbm(w * 0.09) - 0.5) * 3.0 + (ubNoise(w * 0.6) - 0.5) * 0.8;
  // (Capped: in a quad straddling the inland cut-off above, the neighbour's coast is anyone's guess.)
  float px = clamp(fwidth(coast), 0.02, 1.0);
  // 1 along the beach's stretch of shore (the sand meets the sea), 0 on the grassy and rocky ones.
  float beachK = 1.0 - smoothstep(3.0, 20.0, coast - sand);
  float day = 1.0 - uNight;

  // The swash: each wave runs up the shore fast, then slides back down,
  // the sets staggered along the shore. edge: the water's reach, m up the shore.
  float wave = fract(uTime / WAVE_PERIOD + ubNoise(w * 0.017) * 0.9 + ubNoise(w * 0.07) * 0.08);
  float run = wave < 0.2 ? sin(wave / 0.2 * 1.5708) : 1.0 - smoothstep(0.2, 0.95, wave);
  float reach = mix(0.5, 4.0, beachK);
  float edge = reach * run - 0.6 + (ubNoise(w * 0.9 + vec2(0.0, uTime * 0.15)) - 0.5) * 0.7 * beachK;
  float seaK = smoothstep(-px, px, edge - coast);
  water = seaK;

  vec3 c = vec3(0.0);
  vec3 wetSand = srgb(0.76, 0.66, 0.47);
  float sheen = 0.0;
  if (seaK < 1.0) {
#ifdef URBAN
    c = zone.r > 0.5 ? urbanGround(w, zone, wpx, glow) : islandGrass(w, sand);
#else
    c = islandGrass(w, sand);
#endif

    // Sand: the beach, and a thin pale rim along every other shore; ripples blown into the dry sand.
    float ripple = 0.5 + 0.5 * sin(dot(w, vec2(0.83, 0.55)) * 4.0 + ubNoise(w * 0.35) * 6.0);
    vec3 dry = srgb(0.93, 0.84, 0.6) * (0.93 + 0.07 * ubNoise(w * 1.7 + vec2(0.0, ubNoise(w * 0.4) * 3.0)) + 0.03 * ripple);
    float rim = 1.0 - smoothstep(1.5, 4.5, coast);
    float beach = max(smoothstep(-px, px, sand), rim);
    c = mix(c, dry, beach);
    // Wet below the waves' highest reach, darkest and shiny just behind the water as it slides back;
    // a scatter of shell and weed along the tide line.
    float tideLine = reach + 0.4;
    float wet = 1.0 - smoothstep(tideLine - 1.2, tideLine + 0.4, coast);
    float fresh = wave > 0.2 ? exp(-max(coast - edge, 0.0) * 0.8) * (1.0 - smoothstep(0.55, 1.0, wave)) : 0.0;
    c = mix(c, wetSand, clamp(wet * 0.75 + fresh * 0.4, 0.0, 1.0) * beach);
    c *= 1.0 - fresh * 0.18 * beach;
    float wrack = ubBand(coast, tideLine - 0.1, tideLine + 0.4, 0.3) * smoothstep(0.72, 0.85, ubNoise(w * 2.3)) * beachK;
    c = mix(c, srgb(0.55, 0.47, 0.32), wrack * 0.3);
    sheen = (wet * 0.3 + fresh) * beach;
  }

  vec3 sea = vec3(0.0);
  if (seaK > 0.0) {
    // How far out, m (negative up the sand in the swash), and a rough depth: the
    // shelf slopes off gently, then drops away past the reef line.
    float off = -coast;
    float d = max(off, 0.0) * 0.18 + smoothstep(30.0, 65.0, off) * 14.0;
    // The bottom: sand rippled by the surge, seagrass in patches past the shallows, caustics dancing on it.
    // (Skipped where they can't show: the full-screen sea is the iPhone's dearest pixel.)
    float c1 = ubNoise(w * 1.3 + vec2(uTime * 0.27, uTime * 0.11));
    float caustic = 0.0;
    if (d < 6.0 && uSunDir.y > 0.25) {
      float c2 = ubNoise(w * 2.1 + vec2(-uTime * 0.2, uTime * 0.24) + 5.3);
      caustic = pow(1.0 - abs(c1 - c2), 14.0) * smoothstep(0.1, 0.6, d) * (1.0 - smoothstep(1.5, 6.0, d)) * smoothstep(0.25, 0.6, uSunDir.y) * (0.6 + 0.8 * ubNoise(w * 0.04));
    }
    vec3 bottom = srgb(0.86, 0.78, 0.58) * (0.9 + 0.1 * sin(dot(w, vec2(0.4, 0.92)) * 2.2 + c1 * 4.0));
    float grassBed = d > 1.2 && d < 16.0 ? smoothstep(0.55, 0.7, ubFbm(w * 0.05 + 3.0)) * smoothstep(1.2, 3.0, d) * (1.0 - smoothstep(12.0, 16.0, d)) : 0.0;
    bottom = mix(bottom, srgb(0.2, 0.3, 0.16), grassBed * 0.8);
    bottom *= 1.0 + caustic * 0.35;
    // Light through the water: reds go first, so the shallows turn turquoise, then deep blue.
    vec3 through = exp(-d * vec3(1.1, 0.3, 0.22));
    vec3 deepWater = mix(srgb(0.1, 0.6, 0.66), srgb(0.03, 0.22, 0.45), smoothstep(30.0, 70.0, off));
    sea = bottom * through + deepWater * (1.0 - through);
    // In the thin sheet of the swash the sand shows almost untouched, a little greener.
    sea = mix(sea, mix(wetSand, srgb(0.45, 0.78, 0.7), 0.3), (1.0 - smoothstep(0.0, 1.5, off)) * beachK * 0.6);

    // The swell, which shades the surface and bends its reflections.
    float waves = ubNoise(w * 0.3 + vec2(uTime * 0.22, uTime * 0.08)) * 0.6 + ubNoise(w * 0.9 - vec2(uTime * 0.35, -uTime * 0.12)) * 0.4;
    sea *= 0.93 + 0.12 * waves;

    // Breaking waves rolling in over the shallows, each a white face with foam
    // trailing seaward, in step with the swash it becomes.
    float lace = foamLace(w);
    float u = fract(off / WAVE_SPACING + wave);
    float breakK = smoothstep(-26.0, -8.0, coast) * (1.0 - smoothstep(-1.0, 0.5, coast)) * mix(0.25, 1.0, beachK);
    float face = smoothstep(0.93, 0.995, u) * (1.0 - smoothstep(0.995, 1.0, u));
    float trail = 1.0 - smoothstep(0.0, 0.2, u);
    float breakers = (face + trail * 0.7 * lace) * breakK * smoothstep(0.25, 0.6, ubNoise(w * 0.11 + vec2(uTime * 0.05, 0.0)));
    // The swash's leading edge, a lace of foam that's left behind as it slides back.
    float lip = (1.0 - smoothstep(0.0, 0.5 + 0.6 * beachK, edge - coast)) * mix(0.6, 1.0, lace);
    float left = wave > 0.2 ? (1.0 - smoothstep(0.0, 2.5, edge - coast)) * lace * (1.0 - smoothstep(0.4, 0.9, wave)) * beachK : 0.0;
    // A wash of foam over the rocks and grass shores where the swell meets them.
    float surf = (1.0 - smoothstep(0.0, 2.0, off)) * lace * (1.0 - beachK) * 0.6;
    float foam = clamp(max(max(breakers, lip), max(left, surf)), 0.0, 1.0);
    sea = mix(sea, srgb(0.93, 0.97, 0.96), foam * 0.85);

    // The sky in the water (more at a glancing look, the angled view) and the sun glittering on the swell.
    vec3 n = normalize(vec3((waves - 0.5) * 0.3, 1.0, (ubNoise(w * 0.5 + uTime * 0.3) - 0.5) * 0.3));
    vec3 v = normalize(cameraPosition - vec3(w.x, 0.0, w.y));
    float fres = 0.03 + 0.5 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
    float calm = 1.0 - foam;
    // The glitter takes the small ripples on the swell: sharp sparkles, not a blur.
    glow += seaK * calm * uSkyTint * (0.03 + 0.03 * waves + fres) * (1.0 - uNight * 0.85);
    if (uNight < 0.98) {
      vec2 rip = vec2(ubNoise(w * 3.1 + vec2(uTime * 0.9, 0.0)), ubNoise(w * 3.7 - vec2(0.0, uTime * 0.8) + 7.0)) - 0.5;
      vec3 ns = normalize(n + vec3(rip.x, 0.0, rip.y) * 0.35);
      glow += seaK * calm * vec3(1.0, 0.95, 0.85) * ubGlint(vec3(w.x, 0.0, w.y), ns, 600.0) * 2.5;
    }
  }
  // Wet sand catches the sky and the sun too.
  glow += (1.0 - seaK) * sheen * (uSkyTint * 0.05 * day + vec3(1.0, 0.95, 0.85) * ubGlint(vec3(w.x, 0.0, w.y), vec3(0.0, 1.0, 0.0), 60.0) * 0.5);
  return mix(c, sea, seaK);
}
`;

/**
 * Soft darkening around building footprints (contact shadow / alley gloom),
 * baked once over the square from (minX, minZ), `size` m across, at n × n
 * texels: footprints rasterised and box-blurred three times (≈ a Gaussian
 * of ~1.5 m). Independent of the sun, so it works at night and on the
 * 'low' tier with no shadow map.
 */
export function contactShadows(rects: readonly Rect[], minX: number, minZ: number, size: number, n: number): DataTexture {
  const scale = n / size;
  // Single Uint16Array (8 MB at 2048² vs 32 MB for two Float32Arrays) + 1D scratch line.
  const MAX = 65280; // 255 * 256: exact 8-bit fixed-point with 8 fractional bits.
  const a = new Uint16Array(n * n).fill(MAX);
  for (const b of rects) {
    const x0 = Math.max(0, Math.round((b.minX - minX) * scale));
    const x1 = Math.min(n, Math.round((b.maxX - minX) * scale));
    const z0 = Math.max(0, Math.round((b.minZ - minZ) * scale));
    const z1 = Math.min(n, Math.round((b.maxZ - minZ) * scale));
    for (let z = z0; z < z1; z++) a.fill(0, z * n + x0, z * n + x1);
  }
  const line = new Uint16Array(n);
  for (let pass = 0; pass < 3; pass++) {
    boxBlurInPlace(a, line, n, 1, n); // rows
    boxBlurInPlace(a, line, n, n, 1); // columns
  }
  const data = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) data[i] = (a[i] + 128) >> 8;
  const tex = new DataTexture(data, n, n, RedFormat, UnsignedByteType);
  tex.minFilter = tex.magFilter = LinearFilter;
  tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Radius-1 box blur along one axis in-place using a 1D scratch line (`step` between neighbours, `lineStep` between lines). */
function boxBlurInPlace(buf: Uint16Array, line: Uint16Array, n: number, step: number, lineStep: number): void {
  const last = n - 1;
  for (let k = 0; k < n; k++) {
    const base = k * lineStep;
    for (let i = 0; i < n; i++) line[i] = buf[base + i * step];
    for (let i = 0; i < n; i++) {
      const l = i > 0 ? line[i - 1] : line[0];
      const r = i < last ? line[i + 1] : line[last];
      buf[base + i * step] = ((l + line[i] + r + 1) / 3) | 0;
    }
  }
}

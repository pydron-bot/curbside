/**
 * Low Key's ground: one big plane drawn in the fragment shader from the
 * island's baked distance fields (world/islandField.ts): lush, patchy grass
 * with a pale rim at the shore, the beach's sand going dark and wet at the
 * waterline, foam, and the sea going from turquoise shallows to deep blue,
 * waves and the sun's glitter on it. Roads and paving are drawn over it
 * (islandPaving.ts). A MeshLambertMaterial underneath, so sun, shadows, fog
 * and the street lamps work as on the city's ground.
 */
import { ClampToEdgeWrapping, DataTexture, DataUtils, HalfFloatType, LinearFilter, Mesh, MeshLambertMaterial, PlaneGeometry, RGFormat } from 'three';
import { UB_COMMON, UB_STREET_LIGHT, after, replace, useWorldUniforms } from '../shaderLib';
import type { IslandField } from '../../world/islandField';

/** The plane's side, m: well past the fog in every view, so the sea meets the sky. */
const SEA_SIZE = 6000;

export function createIslandGround(field: IslandField): Mesh {
  const tex = fieldTexture(field);
  const mat = new MeshLambertMaterial({ color: '#ffffff' });
  const origin = { value: [field.minX, field.minZ] };
  const size = { value: [field.cols * field.cell, field.rows * field.cell] };
  mat.onBeforeCompile = (shader) => {
    useWorldUniforms(shader);
    shader.uniforms.uField = { value: tex };
    shader.uniforms.uFieldOrigin = origin;
    shader.uniforms.uFieldSize = size;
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
  mat.customProgramCacheKey = () => 'curbside-island-ground';
  const ground = new Mesh(new PlaneGeometry(SEA_SIZE, SEA_SIZE), mat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.renderOrder = 1;
  ground.name = 'island-ground';
  return ground;
}

/** The two distance fields (coast, sand) as a filtered half-float RG texture. */
function fieldTexture(f: IslandField): DataTexture {
  const data = new Uint16Array(f.cols * f.rows * 2);
  for (let i = 0; i < f.cols * f.rows; i++) {
    data[i * 2] = DataUtils.toHalfFloat(Math.max(-200, Math.min(200, f.coast[i])));
    data[i * 2 + 1] = DataUtils.toHalfFloat(Math.max(-200, Math.min(200, f.sand[i])));
  }
  const tex = new DataTexture(data, f.cols, f.rows, RGFormat, HalfFloatType);
  tex.minFilter = tex.magFilter = LinearFilter;
  tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

const ISLAND_GROUND_GLSL = /* glsl */ `
vec3 srgb(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }

/** Ground colour at world xz; glow gets the sea's sky sheen, water how much of it is sea. */
vec3 islandColour(vec2 w, inout vec3 glow, inout float water) {
  vec2 uv = (w - uFieldOrigin) / uFieldSize;
  bool inField = uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0;
  vec2 fd = inField ? texture(uField, uv).rg : vec2(-200.0, -200.0);
  // The shore wanders a little off the field's 2 m grid.
  float coast = fd.r + (ubFbm(w * 0.09) - 0.5) * 3.0 + (ubNoise(w * 0.6) - 0.5) * 0.8;
  float sand = fd.g + (ubNoise(w * 0.12) - 0.5) * 6.0;
  float px = max(fwidth(coast), 0.02);

  // Grass: lush, in patches, with darker clumps of scrub and paler worn bits.
  float patchy = ubFbm(w * 0.045);
  vec3 grass = mix(srgb(0.36, 0.62, 0.22), srgb(0.46, 0.7, 0.26), smoothstep(0.35, 0.7, patchy));
  float clump = smoothstep(0.55, 0.75, ubFbm(w * 0.32 + 7.0));
  grass = mix(grass, srgb(0.22, 0.45, 0.16), clump * 0.75);
  float worn = smoothstep(0.7, 0.85, ubFbm(w * 0.11 + 31.0));
  grass = mix(grass, srgb(0.62, 0.62, 0.38), worn * 0.4);
  grass *= 0.92 + 0.12 * ubNoise(w * 2.3);

  // Sand: the beach, and a thin pale rim along every other shore.
  vec3 dry = srgb(0.93, 0.84, 0.6) * (0.94 + 0.08 * ubNoise(w * 1.7 + vec2(0.0, ubNoise(w * 0.4) * 3.0)));
  vec3 wet = srgb(0.72, 0.62, 0.43);
  float rim = 1.0 - smoothstep(1.5, 4.5, coast);
  float beach = max(smoothstep(-px, px, sand), rim);
  vec3 c = mix(grass, dry, beach);
  c = mix(c, wet, (1.0 - smoothstep(0.0, 2.5 + 1.5 * ubNoise(w * 0.5 + uTime * 0.05), coast)) * beach);

  // The sea: shallow turquoise over the sand shelf, deep blue further out.
  float depth = clamp(-coast / 70.0, 0.0, 1.0);
  float waves = ubNoise(w * 0.3 + vec2(uTime * 0.22, uTime * 0.08)) * 0.6 + ubNoise(w * 0.9 - vec2(uTime * 0.35, -uTime * 0.12)) * 0.4;
  vec3 shallow = srgb(0.3, 0.8, 0.78);
  vec3 deep = srgb(0.05, 0.36, 0.55);
  vec3 sea = mix(shallow, deep, smoothstep(0.0, 1.0, sqrt(depth)));
  sea *= 0.9 + 0.2 * waves;
  // Foam where it breaks on the shore, washing in and out.
  float surge = 0.6 + 0.6 * sin(uTime * 0.7 + ubNoise(w * 0.05) * 6.28);
  float foam = (1.0 - smoothstep(0.0, 1.2 + surge, -coast)) * smoothstep(0.35, 0.65, waves + 0.25);
  sea = mix(sea, srgb(0.92, 0.96, 0.95), foam * 0.75);
  float seaK = smoothstep(-px, px, -coast);
  water = seaK;
  // The sky in the water, and the sun glittering on the swell.
  vec3 n = normalize(vec3((waves - 0.5) * 0.25, 1.0, (ubNoise(w * 0.5 + uTime * 0.3) - 0.5) * 0.25));
  glow += seaK * (uSkyTint * (0.04 + 0.06 * waves) * (1.0 - uNight * 0.7) + vec3(1.0, 0.95, 0.85) * ubGlint(vec3(w.x, 0.0, w.y), n, 90.0) * 1.6);
  return mix(c, sea, seaK);
}
`;

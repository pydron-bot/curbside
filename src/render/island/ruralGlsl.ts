/**
 * The country's grounds (Northridge), for the ground shader's RURAL variant
 * (islandGround.ts): the kind per field cell (world/islandField.ts RURAL)
 * read with a jitter, so the edges between them wander instead of following
 * the 4 m grid. Forest floor (dark: needle litter, moss, ferns and roots, so
 * the gaps between the trunks read as forest), open woods, meadow (long
 * grass, lupine and paintbrush), gravel, packed dirt (mud and puddles in the
 * rain) and the lawns round the homes (Low Key's grass); snow over it all
 * in a snow shower (uSnow). Needs UB_COMMON
 * and ISLAND_GRASS_GLSL.
 */
/** The valley fog's thickness at dawn (ubMist's weight; the City's old town is 1). */
export const VALLEY_FOG = 0.9;

export const RURAL_GROUND_GLSL = /* glsl */ `
uniform sampler2D uRural;

vec3 rRgb(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }

/** The forest floor: litter and moss in patches, ferns in the moss, roots and the odd fallen branch. */
vec3 forestFloor(vec2 w, float px) {
  float big = ubFbm(w * 0.07);
  vec3 litter = mix(rRgb(0.2, 0.15, 0.09), rRgb(0.27, 0.2, 0.12), ubNoise(w * 0.9));
  vec3 moss = mix(rRgb(0.12, 0.2, 0.09), rRgb(0.17, 0.27, 0.11), ubNoise(w * 1.3 + 4.0));
  vec3 c = mix(litter, moss, smoothstep(0.35, 0.72, big));
  // Fern fronds: a bright speckle in the mossy patches, gone by a pixel's size.
  float fine = 1.0 - smoothstep(0.06, 0.25, px);
  if (fine > 0.001) {
    float fern = smoothstep(0.62, 0.8, ubNoise(w * 3.1 + 17.0)) * smoothstep(0.5, 0.7, big);
    c = mix(c, rRgb(0.2, 0.36, 0.12), fern * 0.7 * fine);
    // Needles: fine streaks.
    c *= 0.85 + 0.3 * mix(0.5, ubNoise(w * vec2(7.0, 2.3) + 3.0), fine);
    // Roots and fallen twigs: thin dark wiggles, here and there.
    float root = abs(ubNoise(w * 0.7 + 9.0) - 0.5);
    c = mix(c, rRgb(0.12, 0.09, 0.06), (1.0 - smoothstep(0.0, 0.02, root)) * smoothstep(0.6, 0.8, ubNoise(w * 0.23 + 2.0)) * 0.45 * fine);
  }
  return c;
}

/** Meadow: Low Key's grass let grow long and gone gold in places, flowers through it. */
vec3 meadow(vec2 w, float px, vec3 g) {
  float gold = smoothstep(0.35, 0.75, ubFbm(w * 0.03 + 7.0));
  g = mix(g * vec3(0.85, 0.95, 0.75), g * vec3(1.15, 1.0, 0.55), gold);
  // A cooler, deeper green than the island's lawns; the flowers small and in drifts.
  g *= vec3(0.86, 0.92, 0.84);
  float fine = 1.0 - smoothstep(0.03, 0.12, px);
  if (fine > 0.001) {
    float lupine = smoothstep(0.86, 0.9, ubNoise(w * 9.1 + 2.0)) * smoothstep(0.6, 0.78, ubNoise(w * 0.2 + 1.0));
    float brush = smoothstep(0.87, 0.91, ubNoise(w * 8.3 + 31.0)) * smoothstep(0.62, 0.8, ubNoise(w * 0.17 + 8.0));
    g = mix(g, rRgb(0.44, 0.36, 0.66), lupine * fine * 0.75);
    g = mix(g, rRgb(0.72, 0.3, 0.2), brush * fine * 0.75);
  }
  return g;
}

/** Gravel: grey-brown stones, a speckle of light and dark, puddles in the hollows in the rain. */
vec3 gravel(vec2 w, float px) {
  float fine = 1.0 - smoothstep(0.04, 0.18, px);
  vec3 c = mix(rRgb(0.47, 0.44, 0.39), rRgb(0.55, 0.51, 0.44), ubNoise(w * 0.5));
  if (fine > 0.001) {
    float stones = ubNoise(w * 9.0) * 0.6 + ubNoise(w * 21.0) * 0.4;
    c *= mix(1.0, 0.75 + 0.5 * stones, fine);
  }
  c = mix(c, rRgb(0.3, 0.33, 0.24), smoothstep(0.62, 0.8, ubFbm(w * 0.12 + 5.0)) * 0.5);
  return c;
}

/** Packed dirt: mottled brown; mud and puddles in the rain. */
vec3 dirt(vec2 w, float px) {
  vec3 c = mix(rRgb(0.4, 0.3, 0.2), rRgb(0.5, 0.38, 0.25), ubNoise(w * 0.35));
  c *= 0.88 + 0.24 * ubNoise(w * 3.3 + 7.0);
  float mud = uWetness * smoothstep(0.45, 0.7, ubFbm(w * 0.15 + 3.0));
  c = mix(c, rRgb(0.22, 0.16, 0.1), uWetness * 0.5);
  c = mix(c, rRgb(0.16, 0.14, 0.12), mud * 0.7);
  return c;
}

/** The country's ground at w: its kind from the field (jittered), drawn. */
vec3 ruralGround(vec2 w, float px) {
  vec2 j = vec2(ubNoise(w * 0.19), ubNoise(w * 0.19 + 7.7)) - 0.5;
  vec2 cell = floor((w + j * FIELD_CELL * 1.6 - uFieldOrigin) / FIELD_CELL);
  float kind = floor(texelFetch(uRural, ivec2(cell), 0).r * 255.0 + 0.5);
  // Each look called from one place: Direct3D (ANGLE on Windows) inlines every call in full.
  vec3 c;
  if (kind > 2.5 && kind < 4.5) {
    if (kind < 3.5) c = gravel(w, px);
    else c = dirt(w, px);
  } else {
    bool forest = kind < 0.5 || kind > 5.5;
    bool lawn = kind > 4.5 && kind < 5.5;
    // The grass's share: none on the forest floor, patches in open woods, all of a meadow or lawn.
    float m = forest ? 0.0 : kind < 1.5 ? smoothstep(0.35, 0.7, ubFbm(w * 0.05 + 2.0)) * 0.8 : 1.0;
    vec3 f = vec3(0.0);
    if (m < 1.0) f = forestFloor(w, px);
    vec3 g = vec3(0.0);
    if (m > 0.0) {
      g = islandGrass(w, -100.0);
      if (!lawn) g = meadow(w, px, g) * (kind < 1.5 ? 0.8 : 1.0);
    }
    c = mix(f, g, m);
  }
  // Everything darker in the wet.
  c *= 1.0 - uWetness * 0.2;
  if (uSnow <= 0.0) return c;
  // Snow (Northridge's showers): drifts first, then all over; the crowns keep some off the forest floor.
  float under = kind < 0.5 || kind > 5.5 ? 0.8 : kind < 1.5 ? 0.9 : 1.0;
  // Tufts and stones poke through in places.
  float s = clamp(uSnow * 1.4 * (0.55 + 0.9 * ubFbm(w * 0.09 + 9.0)) - 0.25, 0.0, 0.95) * under * (0.8 + 0.2 * ubNoise(w * 2.9));
  return mix(c, rRgb(0.8, 0.82, 0.86) * (0.94 + 0.08 * ubNoise(w * 1.7)), s);
}

/**
 * Valley fog: the dawn mist (uMist, render/timeOfDay.ts morningMist) lying
 * in drifting patches over the valley floor, the trees' crowns standing out
 * of it. Only the ground and the country roads take it (no pass of its own).
 */
vec3 valleyFog(vec3 c, vec2 w, inout vec3 glow) {
  if (uMist < 0.01) return c;
  float m = ubMist(w, 0.0, VALLEY_FOG);
  glow += ubMistColour() * m * 0.08;
  return mix(c, ubMistColour(), m * 0.55);
}
`;

/**
 * Low Key's grass, shared by the ground (islandGround.ts) and the
 * boulevard's median (islandPaving.ts), and the City's lawns (world/ground.ts
 * cityLawn: parks, verges, the shore). Needs UB_COMMON (noise, uTime, uNight).
 */
export const ISLAND_GRASS_GLSL = /* glsl */ `
vec3 grassRgb(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }

/**
 * The grass at world xz (sand: the signed distance to the beach's sand,
 * negative inland). Coarse to fine: sun-bleached and lush stretches, dry
 * patches, the turf thinning to sandy soil toward the beach; tufts and
 * clover; then blades combed in drifts (one of three directions favoured
 * in each patch) with a gust's sheen running over them, and the
 * odd flower in the weedy bits. The fine layers fade out by the pixel's
 * size (fwidth), so the phone's lower resolution sees no shimmer.
 */
vec3 islandGrass(vec2 w, float sand) {
  float px = length(fwidth(w));
  // Stretches: deep lush green, a bluer St Augustine green, a sun-bleached olive.
  float patchy = ubFbm(w * 0.045);
  float hue = ubNoise(w * 0.021 + 3.0);
  vec3 lush = mix(grassRgb(0.27, 0.53, 0.19), grassRgb(0.24, 0.5, 0.26), hue);
  vec3 grass = mix(lush, grassRgb(0.47, 0.6, 0.25), smoothstep(0.4, 0.78, patchy));
  // Dry patches, browning, and more of them toward the sand (salt and thin soil).
  float nearSand = 1.0 - smoothstep(2.0, 16.0, -sand);
  float dry = smoothstep(0.62, 0.8, ubFbm(w * 0.11 + 31.0) + nearSand * 0.25);
  grass = mix(grass, grassRgb(0.64, 0.6, 0.36), dry * 0.55);
  // Tufts: lumps half a metre across, the gaps between them in shadow.
  float tuft = ubNoise(w * 2.1 + 5.0) * 0.6 + ubNoise(w * 4.7 + 9.0) * 0.4;
  grass *= 0.8 + 0.3 * tuft;
  // Clover and weeds: rounder, darker, bluer leaves in patches.
  float weedy = smoothstep(0.58, 0.72, ubFbm(w * 0.18 + 13.0));
  float clover = smoothstep(0.45, 0.6, ubNoise(w * 6.5 + 2.0)) * weedy;
  grass = mix(grass, grassRgb(0.17, 0.4, 0.2), clover * 0.6);
  // Sandy soil showing through between the tufts as the turf thins.
  float bare = smoothstep(0.55, 0.3, tuft + 0.45 - nearSand * 0.5 - dry * 0.2);
  if (bare > 0.001) grass = mix(grass, grassRgb(0.7, 0.62, 0.45) * (0.85 + 0.15 * ubNoise(w * 9.0)), bare * 0.8);

  // Blades in two sizes, each faded out by the pixel's size: coarse streaks
  // (gone at ~30 cm a pixel), fine ones over them (gone at ~12 cm).
  float coarse = 1.0 - smoothstep(0.1, 0.3, px);
  float fine = 1.0 - smoothstep(0.035, 0.12, px);
  float blades = 0.5;
  float weight = 0.0;
  if (coarse > 0.0) {
    // Three fixed directions, each a layer of streaks long along it and thin
    // across; patches a few metres across favour one (a rotation that varied
    // with position would warp the streaks into wood grain).
    vec3 wt = vec3(ubNoise(w * 0.16 + 21.0), ubNoise(w * 0.16 + 43.0), ubNoise(w * 0.16 + 65.0));
    wt = wt * wt * wt * wt;
    wt /= wt.x + wt.y + wt.z;
    vec2 d1 = mat2(0.82, 0.57, -0.57, 0.82) * w;
    vec2 d2 = mat2(0.28, 0.96, -0.96, 0.28) * w;
    vec2 d3 = mat2(-0.6, 0.8, -0.8, -0.6) * w;
    float big = dot(wt, vec3(ubNoise(d1 * vec2(1.6, 11.0)), ubNoise(d2 * vec2(1.6, 11.0) + 3.0), ubNoise(d3 * vec2(1.6, 11.0) + 5.0)));
    blades = mix(0.5, big, coarse);
    if (fine > 0.0) {
      float small = dot(wt, vec3(ubNoise(d1 * vec2(4.0, 30.0)), ubNoise(d2 * vec2(4.0, 30.0) + 7.0), ubNoise(d3 * vec2(4.0, 30.0) + 13.0)));
      blades = mix(blades, small * 0.65 + big * 0.35, fine);
    }
    weight = max(coarse * 0.6, fine);
  }
  // A gust's sheen rolling across: the blades bend and their pale undersides catch the light.
  float gust = uNight < 0.99 ? smoothstep(0.55, 0.85, ubNoise(w * 0.07 - uTime * vec2(0.55, 0.22))) * (1.0 - uNight) : 0.0;
  vec3 tips = mix(grass * 1.25, grassRgb(0.7, 0.78, 0.45), 0.25 + gust * 0.35);
  grass = mix(grass * 0.72, tips, mix(0.42, smoothstep(0.25, 0.8, blades), weight * (1.0 - bare * 0.7)));
  // Flowers in the weedy bits: a dot per 0.8 m cell now and then, white, yellow or lilac.
  if (px < 0.3) {
    vec2 cell = floor(w / 0.8);
    float h = ubHash(cell + 71.0);
    if (h < 0.12 * weedy + 0.012) {
      vec2 at = (cell + 0.2 + 0.6 * vec2(ubHash(cell + 3.0), ubHash(cell + 5.0))) * 0.8;
      float r = max(0.035, px * 0.45);
      float spot = 1.0 - smoothstep(r, r + px * 1.5, length(w - at));
      float k = fract(h * 97.0);
      vec3 petal = k < 0.5 ? grassRgb(0.95, 0.93, 0.85) : k < 0.8 ? grassRgb(0.95, 0.8, 0.25) : grassRgb(0.75, 0.6, 0.9);
      grass = mix(grass, petal, spot * (1.0 - smoothstep(0.15, 0.3, px)));
    }
  }
  return grass;
}

/**
 * The City's park lawns (mown: stripes along u, the lot's x, 5 m wide) and its
 * verges (not mown: mown = 0). A greener, kept turf than the island's: tufts,
 * clover patches, worn and browning bits, blades laid one way in each mown
 * stripe (the light and dark bands are the blades leaning to and from the
 * sun) or combed loosely on a verge, daisies and buttercups. The fine layers
 * fade by the pixel's size as on the island.
 */
vec3 cityLawn(vec2 w, float u, float mown) {
  float px = length(fwidth(w));
  vec3 grass = mix(grassRgb(0.25, 0.49, 0.16), grassRgb(0.22, 0.47, 0.22), ubNoise(w * 0.03 + 7.0));
  // Drier, yellower stretches and worn patches (where people cut across).
  grass = mix(grass, grassRgb(0.44, 0.56, 0.22), smoothstep(0.55, 0.85, ubFbm(w * 0.05 + 2.0)) * 0.55);
  float worn = smoothstep(0.68, 0.84, ubFbm(w * 0.09 + 17.0));
  grass = mix(grass, grassRgb(0.52, 0.47, 0.32), worn * 0.45);
  // Tufts, the gaps between in shadow; clover in patches.
  float tuft = ubNoise(w * 2.3 + 5.0) * 0.6 + ubNoise(w * 5.1 + 9.0) * 0.4;
  grass *= 0.84 + 0.26 * tuft;
  float weedy = smoothstep(0.55, 0.72, ubFbm(w * 0.2 + 13.0));
  float clover = smoothstep(0.45, 0.6, ubNoise(w * 7.0 + 2.0)) * weedy;
  grass = mix(grass, grassRgb(0.16, 0.4, 0.2), clover * 0.55);
  // Mown bands: each stripe's blades lean the other way (lighter, darker).
  float band = step(0.5, fract(u / 5.0));
  grass *= mix(1.0, mix(0.9, 1.1, band), mown);

  float coarse = 1.0 - smoothstep(0.1, 0.3, px);
  float fine = 1.0 - smoothstep(0.035, 0.12, px);
  float blades = 0.5;
  if (coarse > 0.0) {
    // Mown: streaks along the stripe (across u); a verge: two loose directions.
    vec2 a = mix(mat2(0.82, 0.57, -0.57, 0.82) * w, vec2(w.y, w.x) * (band * 2.0 - 1.0), mown);
    float big = ubNoise(a * vec2(1.6, 11.0) + 3.0);
    blades = mix(0.5, big, coarse);
    if (fine > 0.0) blades = mix(blades, ubNoise(a * vec2(4.5, 32.0) + 7.0) * 0.65 + big * 0.35, fine);
  }
  float gust = uNight < 0.99 ? smoothstep(0.6, 0.88, ubNoise(w * 0.07 - uTime * vec2(0.5, 0.2))) * (1.0 - uNight) : 0.0;
  vec3 tips = mix(grass * 1.22, grassRgb(0.66, 0.78, 0.42), 0.18 + gust * 0.3);
  grass = mix(grass * 0.76, tips, mix(0.42, smoothstep(0.25, 0.8, blades), max(coarse * 0.55, fine) * (1.0 - worn * 0.5)));
  // Daisies and buttercups, more in the weedy bits and on verges.
  if (px < 0.3) {
    vec2 cell = floor(w / 0.7);
    float h = ubHash(cell + 41.0);
    if (h < 0.1 * weedy + 0.008 + 0.02 * (1.0 - mown)) {
      vec2 at = (cell + 0.2 + 0.6 * vec2(ubHash(cell + 3.0), ubHash(cell + 5.0))) * 0.7;
      float r = max(0.03, px * 0.45);
      float spot = 1.0 - smoothstep(r, r + px * 1.5, length(w - at));
      vec3 petal = fract(h * 97.0) < 0.7 ? grassRgb(0.96, 0.95, 0.9) : grassRgb(0.96, 0.84, 0.2);
      grass = mix(grass, petal, spot * (1.0 - smoothstep(0.15, 0.3, px)));
    }
  }
  return grass;
}

`;

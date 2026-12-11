/**
 * The City's ground between its roads, shared by the grid's ground
 * (world/ground.ts) and a map's city grounds (islandGround.ts): the
 * sidewalks' paving by district (granite, brick, tiles, concrete, a grass
 * verge) and a lot's interior by kind (0 the yards between buildings,
 * 1 a park, 2 a plaza with its fountain, 3 a car park, 4 waste ground).
 * Needs UB_COMMON, ISLAND_GRASS_GLSL (cityLawn) and an srgb(r, g, b).
 */
export const CITY_LOT_GLSL = /* glsl */ `
/** Sidewalk paving by district style; d = signed distance to the kerb (negative on the sidewalk). */
vec3 cityPaving(vec2 w, vec2 p, float style, float d, float px) {
  float jointFade = 1.0 - smoothstep(0.025, 0.08, px);
  vec3 c;
  if (style < 0.5) {
    // Granite slabs.
    vec2 cell = floor(p / vec2(1.8, 0.9));
    vec2 fr = fract(p / vec2(1.8, 0.9));
    float slab = ubLine(fr.x - 0.5, 0.49, px / 1.8) * ubLine(fr.y - 0.5, 0.48, px / 0.9);
    c = srgb(0.62, 0.61, 0.58) * (0.93 + 0.1 * ubHash(cell));
    c *= 1.0 - (1.0 - slab) * 0.32 * jointFade;
  } else if (style < 1.5) {
    // Brick pavers in running bond.
    vec2 bp = p / vec2(0.42, 0.21);
    bp.x += 0.5 * mod(floor(bp.y), 2.0);
    vec2 fr = fract(bp);
    float brick = ubLine(fr.x - 0.5, 0.45, px / 0.42) * ubLine(fr.y - 0.5, 0.42, px / 0.21);
    c = srgb(0.55, 0.32, 0.25) * (0.86 + 0.24 * ubHash(floor(bp)));
    c = mix(srgb(0.5, 0.37, 0.31), c, brick * jointFade + (1.0 - jointFade) * 0.85);
  } else if (style < 2.5) {
    // Square tiles in two tones with the odd coloured accent.
    vec2 cell = floor(p);
    vec2 fr = fract(p);
    float tile = ubLine(fr.x - 0.5, 0.47, px) * ubLine(fr.y - 0.5, 0.47, px);
    float h = ubHash(cell + 7.0);
    c = mod(cell.x + cell.y, 2.0) < 0.5 ? srgb(0.68, 0.66, 0.62) : srgb(0.56, 0.54, 0.52);
    if (h > 0.965) c = h > 0.988 ? srgb(0.66, 0.3, 0.36) : (h > 0.976 ? srgb(0.24, 0.5, 0.52) : srgb(0.74, 0.6, 0.28));
    c *= 1.0 - (1.0 - tile) * 0.3 * jointFade;
  } else if (style < 3.5) {
    // Poured concrete with expansion joints.
    vec2 fr = fract(p / 3.0);
    float slab = ubLine(fr.x - 0.5, 0.495, px / 3.0) * ubLine(fr.y - 0.5, 0.495, px / 3.0);
    c = srgb(0.55, 0.54, 0.51) * (0.92 + 0.12 * ubNoise(w * 0.6));
    c *= 1.0 - (1.0 - slab) * 0.35 * jointFade;
  } else {
    // Suburban: a grass verge by the kerb, a concrete path behind it.
    vec2 fr = fract(p / 1.5);
    float slab = ubLine(fr.x - 0.5, 0.49, px / 1.5) * ubLine(fr.y - 0.5, 0.49, px / 1.5);
    c = srgb(0.62, 0.61, 0.57) * (0.95 + 0.06 * ubHash(floor(p / 1.5)));
    c *= 1.0 - (1.0 - slab) * 0.25 * jointFade;
    float verge = ubBand(-d, 0.32, 1.3, px);
    if (verge > 0.001) c = mix(c, cityLawn(w, 0.0, 0.0), verge);
  }
  // Grime and wear.
  return c * (0.92 + 0.12 * ubNoise(w * 0.35 + 9.0));
}

/**
 * Block interior by lot kind; lp = position from the lot's centre, hl = its
 * half-size (G_LOT both ways, more for a merged block); fount = a plaza's
 * fountain from its centre (xy) and whether it has one (z).
 */
vec3 cityLot(vec2 w, vec2 lp, vec2 hl, float kind, float seed, vec3 fount, float px, inout vec3 glow) {
  vec2 q = abs(lp);
  // How far inside the lot's edge (negative inside): max(q.x, q.y) - G_LOT for one block.
  float edge = max(q.x - hl.x, q.y - hl.y);
  if (kind < 0.5) {
    // Between buildings: grubby concrete yard with joints.
    vec2 fr = fract(w / 4.0);
    float slab = ubLine(fr.x - 0.5, 0.496, px / 4.0) * ubLine(fr.y - 0.5, 0.496, px / 4.0);
    vec3 c = srgb(0.46, 0.45, 0.43) * (0.85 + 0.2 * ubFbm(w * 0.3));
    return c * (1.0 - (1.0 - slab) * 0.3);
  }
  if (kind < 1.5) {
    // Park: two-tone mown grass, gravel paths (a ring and the diagonals), a flower bed.
    vec3 c = cityLawn(w, lp.x, 1.0);
    float ring = ubBand(edge, -3.4, -1.8, px);
    float diag = ubLine(abs(lp.x) - abs(lp.y), 1.1, px) * step(edge, -2.0);
    float bed = length(lp);
    float path = max(ring, diag) * step(5.6, bed);
    float bedEdge = ubBand(bed, 5.0, 5.6, px);
    float gravelMix = max(path, bedEdge);
    if (gravelMix > 0.001) {
      vec3 gravel = srgb(0.66, 0.6, 0.48) * (0.9 + 0.15 * ubNoise(w * 3.0));
      c = mix(c, gravel, gravelMix);
    }
    float bedFill = ubBand(bed, 2.2, 5.0, px);
    if (bedFill > 0.001) {
      vec3 bloom = mix(srgb(0.85, 0.2, 0.3), srgb(0.95, 0.75, 0.2), step(0.5, ubHash(floor(w * 2.0))));
      bloom = mix(srgb(0.25, 0.36, 0.14), bloom, step(0.55, ubHash(floor(w * 2.6) + 3.0)));
      c = mix(c, bloom, bedFill);
    }
    if (fract(seed * 7.13) < 0.22) {
      // A basketball court across one half of the park: blue apron, terracotta court, white lines.
      vec2 cp = vec2(lp.x, lp.y - (fract(seed * 3.31) < 0.5 ? 15.0 : -15.0));
      vec2 cq = abs(cp);
      float apron = ubLine(cq.x, 13.0, px) * ubLine(cq.y, 8.0, px);
      float court = ubLine(cq.x, 11.4, px) * ubLine(cq.y, 6.6, px);
      vec3 surf = mix(srgb(0.24, 0.34, 0.5), srgb(0.62, 0.38, 0.28), court);
      float lw = 0.06;
      float lines = ubLine(abs(cq.x - 11.4), lw, px) * step(cq.y, 6.66) + ubLine(abs(cq.y - 6.6), lw, px) * step(cq.x, 11.46)
        + ubLine(cp.x, lw, px) * step(cq.y, 6.6) + ubLine(abs(length(cp) - 1.8), lw, px)
        + ubLine(abs(cq.y - 2.45), lw, px) * step(11.4 - 5.8, cq.x) * step(cq.x, 11.4)
        + ubLine(abs(cq.x - (11.4 - 5.8)), lw, px) * step(cq.y, 2.45)
        + ubLine(abs(length(vec2(cq.x - 10.2, cp.y)) - 6.75), lw, px) * step(cq.x, 10.2) * step(cq.y, 6.6);
      surf = mix(surf, srgb(0.86, 0.86, 0.82), min(1.0, lines) * court);
      c = mix(c, surf, apron * min(LK_ART, 1.0));
    }
    return c;
  }
  if (kind < 2.5) {
    // Plaza: big two-tone paving, a darker border, its fountain (the middle on the grid; a map's where it stands).
    vec2 cell = floor(lp / 2.0);
    vec2 fr = fract(lp / 2.0);
    float slab = ubLine(fr.x - 0.5, 0.485, px / 2.0) * ubLine(fr.y - 0.5, 0.485, px / 2.0);
    vec3 c = mod(cell.x + cell.y, 2.0) < 0.5 ? srgb(0.72, 0.68, 0.6) : srgb(0.6, 0.56, 0.5);
    c *= (0.95 + 0.08 * ubHash(cell)) * (1.0 - (1.0 - slab) * 0.25);
    c = mix(c, srgb(0.42, 0.4, 0.38), ubBand(edge, -1.2, 1.0, px));
    if (fount.z < 0.5) return c;
    lp -= fount.xy;
    float rr = length(lp);
    float spokes = 0.6 + 0.4 * step(0.5, fract(atan(lp.y, lp.x) * 3.8197));
    c = mix(c, srgb(0.5, 0.5, 0.52), ubBand(rr, 6.0, 8.0, px) * spokes);
    float water = 1.0 - smoothstep(4.4 - px, 4.4 + px, rr);
    float ripple = 0.5 + 0.5 * sin(rr * 5.0 - uTime * 2.2);
    c = mix(c, srgb(0.78, 0.76, 0.72), ubBand(rr, 4.4, 5.0, px));
    c = mix(c, srgb(0.12, 0.3, 0.38) * (0.85 + 0.25 * ripple), water);
    glow += water * (uSkyTint * 0.05 * (1.0 - uNight) + vec3(0.1, 0.35, 0.45) * 0.25 * uNight) * (0.7 + 0.3 * ripple);
    // A faint rainbow in the spray by day (render/waterLook.ts), on the side
    // away from the sun, red outside; gone under a cloud or in the rain.
    float day = 1.0 - uNight;
    if (day > 0.05 && rr < 4.6) {
      float side = smoothstep(0.15, 0.8, dot(lp / max(rr, 0.001), -normalize(uSunDir.xz + vec2(0.0001))));
      float bt = (rr - 1.6) / 2.8;
      float band = smoothstep(0.0, 0.15, bt) * (1.0 - smoothstep(0.9, 1.0, bt));
      vec3 bow = clamp(abs(fract(max(0.78 * (1.0 - bt * 1.15), 0.0) + vec3(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
      float shimmer = 0.75 + 0.25 * sin(uTime * 1.7 + rr * 3.0);
      glow += bow * band * side * shimmer * day * (1.0 - uWetness) * 0.26 * LK_RAINBOW * smoothstep(0.8, 0.97, ubCloudShade(w));
    }
    return c;
  }
  if (kind > 3.5) {
    // Waste ground (an empty lot): packed dirt and gravel, scrubby weeds, a
    // rutted track in from the street, old slab edges and the odd puddle.
    float n1 = ubFbm(w * 0.18);
    float n2 = ubNoise(w * 1.3 + seed * 17.0);
    vec3 dirt = mix(srgb(0.36, 0.3, 0.23), srgb(0.47, 0.41, 0.33), n1);
    vec3 gravel = srgb(0.52, 0.5, 0.46) * (0.85 + 0.25 * ubHash(floor(w * 4.0)));
    vec3 c = mix(dirt, gravel, smoothstep(0.55, 0.75, ubFbm(w * 0.09 + 3.0)));
    float weeds = smoothstep(0.5, 0.72, ubFbm(w * 0.33 + seed * 5.0)) * (0.55 + 0.45 * n2);
    c = mix(c, srgb(0.27, 0.34, 0.15) * (0.8 + 0.3 * n2), weeds * 0.85);
    // A slab or two of the building that stood here.
    vec2 sp = lp - vec2(fract(seed * 5.7) - 0.5, fract(seed * 9.1) - 0.5) * 18.0;
    float slab = ubLine(abs(sp.x), 9.0, px) * ubLine(abs(sp.y), 6.0, px) * step(0.35, fract(seed * 2.3));
    c = mix(c, srgb(0.5, 0.49, 0.46) * (0.85 + 0.2 * ubNoise(w * 0.7)), slab * (0.75 - 0.4 * weeds));
    // Tyre ruts from the gap in the bollards (the south side's middle) to the middle.
    float track = (ubLine(abs(lp.x) - 1.1, 0.35, px) * step(0.0, lp.y)) * (0.6 + 0.4 * ubNoise(w * 0.9));
    c = mix(c, srgb(0.3, 0.26, 0.2), track * 0.6);
    float puddle = smoothstep(0.78, 0.82, ubNoise(w * 0.12 + seed * 3.0)) * (1.0 - weeds);
    c = mix(c, srgb(0.16, 0.17, 0.18), puddle * 0.7);
    glow += puddle * uSkyTint * 0.04 * (1.0 - uNight);
    return c;
  }
  // Car park: asphalt with white bays in double rows either side of aisles.
  vec3 c = srgb(0.32, 0.33, 0.35) * (0.9 + 0.15 * ubFbm(w * 0.2));
  vec2 span = hl - 1.5;
  float inside = step(edge, -1.5);
  float rowCoord = mod(lp.y + span.y, 16.0); // [bays 5][aisle 6][bays 5]
  float inBays = ubBand(rowCoord, 0.0, 5.0, px) + ubBand(rowCoord, 11.0, 16.0, px);
  float sep = ubLine(fract((lp.x + span.x) / 2.6) - 0.5, 0.48, px / 2.6);
  float ends = ubLine(rowCoord - 5.0, 0.06, px) + ubLine(rowCoord - 11.0, 0.06, px);
  float paint = clamp((1.0 - sep) * inBays + ends, 0.0, 1.0) * inside * (0.75 + 0.25 * ubNoise(w * 3.0));
  // Cars park nose-in: the engine (and its drip) sits 1.3 m in from the aisle end of the bay.
  float bayU = (fract((lp.x + span.x) / 2.6) - 0.5) * 2.6;
  float bayV = rowCoord < 8.0 ? rowCoord - 3.7 : rowCoord - 12.3;
  vec2 bay = vec2(floor((lp.x + span.x) / 2.6), floor((lp.y + span.y) / 8.0));
  float stain = 1.0 - smoothstep(0.3, 1.0, length(vec2(bayU / 0.55, bayV / 0.8)) + 0.2 * ubNoise(w * 3.0));
  stain *= step(ubHash(bay + seed * 61.0), 0.55) * inBays * inside;
  c *= 1.0 - 0.2 * stain;
  return mix(c, srgb(0.86, 0.85, 0.8), paint);
}
`;

/**
 * The City's road surface and paint, shared by the grid ground
 * (world/ground.ts) and a map's city streets (render/island/islandPaving.ts):
 * asphalt with its patches, oil, manholes, trenches and tar snakes, lane
 * arrows and painted words, and the crossings painted in their part of
 * town's colours. Needs UB_COMMON and an `srgb(r, g, b)`.
 */
import { DISTRICTS } from '../world/districts';
import { pixelInkGlsl, pixelWordsGlsl } from './pixelFont';

/** Words a lane can carry (each ≤ 4 letters to fit across one lane): gWord's index. */
export const ROAD_WORDS = ['STOP', 'SLOW', 'BUS', 'ONLY', 'XING'] as const;
/** gArrow's kinds. */
export const ARROW = { straight: 0, left: 1, right: 2, straightLeft: 3, straightRight: 4 } as const;

export const ROAD_MARKS_GLSL = /* glsl */ `
${pixelWordsGlsl('G', ROAD_WORDS, 4)}
${pixelInkGlsl('G')}

/**
 * Road surface: asphalt with grain, wear, patches, cracks and oil. a = along
 * the road from the nearest junction's middle (its box's edge 8 m out, the
 * stop line at 11.9), signed; b = across it; laneB: a lane's middle from the
 * centreline. incoming: 1 on the lane arriving at that junction.
 */
vec3 asphalt(vec2 w, float a, float b, float roadAxis, float incoming, float laneB, float px, float segId) {
  float big = ubNoise(w * 0.09);
  float mid = ubNoise(w * 0.7 + 13.0);
  float fine = ubHash(floor(w * 9.0)) - 0.5;
  float fineFade = 1.0 - smoothstep(0.03, 0.09, px);
  vec3 c = srgb(0.30, 0.31, 0.33) * (0.9 + 0.16 * big + 0.08 * mid + 0.09 * fine * fineFade);
  if (roadAxis > 0.5) {
    // Repaved patch: one per segment at a hashed spot (some segments have none).
    float h = ubHash(vec2(segId, 3.0));
    float lane = sign(ubHash(vec2(segId, 5.0)) - 0.5) * laneB;
    float pa = abs(a) - (14.0 + h * 12.0);
    vec2 pd = abs(vec2(pa, b - lane)) - vec2(1.8 + h * 2.0, 1.4);
    float edge = max(pd.x, pd.y);
    float has = step(h, 0.7);
    float repair = (1.0 - smoothstep(-px, px, edge)) * has;
    float seam = (1.0 - smoothstep(0.0, 0.03 + px, abs(edge))) * has;
    c = mix(c, c * (h > 0.35 ? 0.88 : 1.09), repair);
    c *= 1.0 - seam * 0.16;
    // Tyre wear: polished darker bands along the wheel paths.
    float wheel = ubLine(abs(abs(b) - laneB) - 0.82, 0.32, 0.25);
    c *= 1.0 - 0.07 * wheel;
    // Oil drips where cars wait at the stop line.
    float wait = smoothstep(24.0, 13.0, abs(a)) * ubLine(abs(b) - laneB, 0.55, 0.4) * incoming;
    float drip = smoothstep(0.66, 0.9, ubNoise(vec2(a * 0.9, b * 2.2) + 7.0)) * wait;
    c *= 1.0 - 0.3 * drip;
    // Manhole on one lane per segment.
    vec2 mh = vec2(abs(a) - (18.0 + ubHash(vec2(segId, 11.0)) * 10.0), b + (h > 0.5 ? laneB : -laneB));
    float md = length(mh);
    float cover = 1.0 - smoothstep(0.36 - px, 0.36 + px, md);
    float rim = ubLine(md - 0.36, 0.04, px);
    float grooves = ubLine(fract(md * 9.0) - 0.5, 0.18, 0.2) * fineFade;
    c = mix(c, srgb(0.27, 0.27, 0.28) * (1.0 - 0.2 * grooves), cover);
    c *= 1.0 - rim * 0.35;
    // Oil streak down the middle of each lane (between the wheel paths), patchy.
    float streak = ubLine(abs(b) - laneB, 0.35, 0.3) * smoothstep(0.45, 0.75, ubNoise(vec2(a * 0.18, b) + segId));
    c *= 1.0 - 0.1 * streak;
    // Utility trench: a narrow strip cut straight across the road and refilled, on some segments.
    float th = ubHash(vec2(segId, 23.0));
    float across = laneB * 2.0 - 0.4;
    if (th < 0.4) {
      float ta = abs(a) - (13.5 + th * 40.0);
      float trench = ubBand(ta, -0.45, 0.45, px) * step(abs(b), across);
      c = mix(c, srgb(0.2, 0.21, 0.22) * (0.95 + 0.1 * mid), trench);
      c *= 1.0 - 0.2 * ubLine(abs(ta) - 0.45, 0.025, px) * step(abs(b), across);
    }
    // Tar snakes: sealed cracks, wide glossy black squiggles, on about a third of segments.
    if (ubHash(vec2(segId, 29.0)) < 0.33) {
      float sn = ubNoise(w * 0.3 + segId) - 0.5;
      float snake = (1.0 - smoothstep(0.012, 0.024 + px * 0.4, abs(sn))) * smoothstep(0.55, 0.75, ubNoise(w * 0.12 + 50.0));
      c = mix(c, srgb(0.1, 0.1, 0.11), snake * 0.8);
    }
  }
  // Cracks: hairlines along a noise contour, in a few clustered patches,
  // gone by the time a line would be thinner than a pixel (no scribble when zoomed out).
  float crackMask = smoothstep(0.7, 0.9, ubNoise(w * 0.05 + 3.0)) * (1.0 - smoothstep(0.025, 0.055, px));
  float n = ubNoise(w * 0.42 + 31.0) - 0.5;
  float crack = 1.0 - smoothstep(0.0, 0.008 + px * 0.5, abs(n));
  c *= 1.0 - crack * crackMask * 0.25;
  return c;
}

/**
 * A painted word in lane space: u across the lane (driver's right +, 0 at the
 * lane's centre), v along it from the word's near edge toward the junction.
 * 5×7 glyphs stretched along the lane (as real road lettering is) so they read
 * from a low angle; hard pixels up close, an even wash once they're sub-pixel.
 */
float gWord(float u, float v, int word, float px) {
  const float CW = 0.17, CH = 0.36;
  int len = G_WORD_LEN[word];
  float width = float(len * 6 - 1) * CW;
  float x = (u + width * 0.5) / CW;
  if (x < 0.0 || v < 0.0 || x >= float(len * 6 - 1) || v >= 7.0 * CH) return 0.0;
  float ink = gInk(word, int(x), 6 - int(v / CH));
  return mix(ink, 0.45, smoothstep(0.05, 0.14, px));
}

/** A lane arrow in lane space (as gWord, v from its tail): 0 straight, 1 left, 2 right, 3 straight+left, 4 straight+right. */
float gArrow(float u, float v, int kind, float px) {
  bool straight = kind == 0 || kind >= 3;
  float s = (kind == 1 || kind == 3) ? -1.0 : 1.0;
  float cover = 0.0;
  // Shaft, then the straight-on head.
  float shaftTop = straight ? 3.0 : 1.95;
  cover = max(cover, ubBand(u, -0.15, 0.15, px) * ubBand(v, 0.0, shaftTop, px));
  if (straight) cover = max(cover, ubBand(v, 3.0, 4.5, px) * ubBand(abs(u) - (4.5 - v) * 0.45, -9.0, 0.0, px));
  if (kind != 0) {
    // The turn: a bar out to the side, then a head pointing across the lane.
    float su = u * s;
    cover = max(cover, ubBand(su, -0.15, 0.75, px) * ubBand(v, 1.65, 1.95, px));
    cover = max(cover, ubBand(su, 0.75, 1.75, px) * ubBand(abs(v - 1.8) - (1.75 - su) * 0.62, -9.0, 0.0, px));
  }
  return cover;
}

/**
 * A crossing painted in its part of town's style (district: DISTRICTS
 * index): colour and coverage. k counts its stripes, zebra is the white
 * stripes' coverage, inBox the crossing's whole band.
 */
vec4 gStyledCrossing(float district, float k, float zebra, float inBox, vec3 white, float wear) {
  float fade = min(0.62 * wear * LK_ART, 1.0);
  vec3 col;
  float cover = zebra;
  if (abs(district - ${DISTRICTS.indexOf('arts')}.0) < 0.5) {
    // Arts quarter: rainbow stripes.
    float m = mod(k, 6.0);
    col = m < 0.5 ? srgb(0.95, 0.22, 0.45) : m < 1.5 ? srgb(1.0, 0.55, 0.15) : m < 2.5 ? srgb(1.0, 0.85, 0.2)
      : m < 3.5 ? srgb(0.3, 0.8, 0.4) : m < 4.5 ? srgb(0.2, 0.7, 0.95) : srgb(0.6, 0.35, 0.9);
  } else if (abs(district - ${DISTRICTS.indexOf('industrial')}.0) < 0.5) {
    // The docks: yellow and white bars.
    col = mod(k, 2.0) < 0.5 ? srgb(0.95, 0.75, 0.1) : white;
  } else if (abs(district - ${DISTRICTS.indexOf('oldtown')}.0) < 0.5) {
    // Old town: cream bars on a brick-red band.
    col = mix(srgb(0.6, 0.22, 0.16), srgb(0.9, 0.84, 0.7), zebra);
    cover = inBox;
  } else if (abs(district - ${DISTRICTS.indexOf('downtown')}.0) < 0.5) {
    // Downtown: white and cyan bars in turn.
    col = mod(k, 2.0) < 0.5 ? white : srgb(0.2, 0.85, 0.95);
  } else {
    // Residential: pastel blue and white bars.
    col = mod(k, 2.0) < 0.5 ? white : srgb(0.55, 0.75, 0.95);
  }
  // Weathered toward the white the rest of the city's crossings are.
  return vec4(mix(col, white, 0.3), cover * fade);
}
`;

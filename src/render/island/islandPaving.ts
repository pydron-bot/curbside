/**
 * Low Key's paving in one mesh, one draw call: the roads as ribbons along
 * their curved centrelines (asphalt, edge lines, the double yellow, lane
 * dashes, the boulevard's planted median, one-way roads' lanes kerb to
 * kerb, pedestrian streets' paving slabs, stop lines and people's
 * crossings at the junctions (world/crosswalks.ts),
 * junction discs, sidewalks along both kerbs with rounded corners round the
 * junctions, and the car parks and driveways. Each vertex carries what it
 * is and its road coordinates; the fragment shader paints from those.
 */
import { BufferAttribute, BufferGeometry, Mesh, MeshLambertMaterial, Vector4, type DataTexture } from 'three';
import { CITY_LOT_GLSL } from './cityLotGlsl';
import { UB_COMMON, UB_STREET_LIGHT, after, replace, useWorldUniforms } from '../shaderLib';
import { ISLAND_GRASS_GLSL } from './grassGlsl';
import type { LowKeyIsland } from '../../world/lowKey';
import { SIDEWALK_W } from '../../world/lowKey';
import type { Pose } from '../../world/roadGraph';
import { CROSSWALK_HALF, crosswalkS, stopLineBack } from '../../world/crosswalks';

/** Road flags (aRoad.w, a bit field). */
const ROAD_CAUSEWAY = 1;
const ROAD_ONE_WAY = 2;
const ROAD_PEDESTRIAN = 4;

/** Surface kinds (aKind). */
export const K_ROAD = 0;
const K_JUNCTION = 1;
const K_WALK = 2;
const K_PARK = 3;
const K_DRIVE = 4;
/** Bare concrete: the decks' parapets, sides and columns (islandDecks.ts); u, v in metres, aSurf.w a shade. */
export const K_CONCRETE = 5;

/**
 * Height over the ground, m. The layers are stacked by draw order, not
 * height (the mesh writes no depth): kept under the tyre marks (1.8 cm),
 * contact shadows and ground glows (the player's ring), which draw over it.
 */
const Y_PAVE = 0.008;
const Y_WALK = Y_PAVE;
const Y_PAD = Y_PAVE;
const Y_ROAD = Y_PAVE;
const Y_JUNCTION = Y_PAVE;

/** Draw order, bottom up: sidewalks, car parks and driveways, roads, junctions. */
const L_WALK = 0;
const L_PAD = 1;
const L_ROAD = 2;
const L_JUNCTION = 3;

export class Builder {
  pos: number[] = [];
  /** Normals, if any vertex was given one (else all straight up). */
  nrm: number[] = [];
  /** kind, u (across, m), v (along, m), shade (concrete; 0 is 1) */
  a0: number[] = [];
  /** half width, median, lanes, flags (ROAD_* bits) */
  a1: number[] = [];
  /** where the stop lines are at the start and the end, and the crossings' middle lines (v, m; negative: none) */
  a2: number[] = [];
  /** Triangles per layer (L_*), joined bottom up. */
  layers: number[][] = [[], [], [], []];
  idx: number[] = this.layers[L_WALK];

  /** Add triangles to `layer` from now on. */
  on(layer: number): void {
    this.idx = this.layers[layer];
  }

  vert(x: number, y: number, z: number, kind: number, u: number, v: number, p1: number[], p2: number[], nx = 0, ny = 1, nz = 0, shade = 0): number {
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.a0.push(kind, u, v, shade);
    this.a1.push(...p1);
    this.a2.push(...p2);
    return this.pos.length / 3 - 1;
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, c, a, c, d);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nrm), 3));
    g.setAttribute('aSurf', new BufferAttribute(new Float32Array(this.a0), 4));
    g.setAttribute('aRoad', new BufferAttribute(new Float32Array(this.a1), 4));
    g.setAttribute('aStops', new BufferAttribute(new Float32Array(this.a2), 4));
    g.setIndex(this.layers.flat());
    g.computeBoundingSphere();
    return g;
  }
}

/** A map's city (islandGround.ts's zone texture): its sidewalks take the district's paving there. */
export interface UrbanPaving {
  zones: DataTexture;
  origin: [number, number];
  cell: number;
  size: [number, number];
}

export function createIslandPaving(island: LowKeyIsland, urban: UrbanPaving | null = null): Mesh {
  const g = island.graph;
  const b = new Builder();
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  const none = [0, 0, 0, 0];

  for (let e = 0; e < g.edges.length; e++) {
    const E = g.edges[e];
    // A bridge or an overpass is drawn up on its deck (islandDecks.ts), not here.
    if (E.deck) continue;
    const ra = g.nodes[E.a].radius;
    const rb = g.nodes[E.b].radius;
    const s0 = Math.max(0, ra - 1);
    const s1 = E.length - Math.max(0, rb - 1);
    const hw = E.width / 2;
    const flags = (E.kind === 'causeway' ? ROAD_CAUSEWAY : 0) | (E.oneway !== 0 ? ROAD_ONE_WAY : 0) | (E.access === 'pedestrian' ? ROAD_PEDESTRIAN : 0);
    const p1 = [hw, E.median, E.lanes, flags];
    // Stop lines short of each junction, on the side arriving there (if traffic does), behind its crossing if it has one.
    const stopA = ra > 0 && g.drivable(e * 2 + 1) ? ra + stopLineBack(g, e * 2 + 1) : -1;
    const stopB = rb > 0 && g.drivable(e * 2) ? E.length - rb - stopLineBack(g, e * 2) : -1;
    const p2 = [stopA, stopB, crosswalkS(g, e, E.a), crosswalkS(g, e, E.b)];
    const n = Math.max(2, Math.ceil((s1 - s0) / 2) + 1);
    let prevL = -1, prevR = -1;
    let prevWL: number[] = [], prevWR: number[] = [];
    for (let i = 0; i < n; i++) {
      const s = s0 + ((s1 - s0) * i) / (n - 1);
      g.centre(e, s, P);
      // Right of a→b is (−tz, tx).
      const rx = -P.tz, rz = P.tx;
      const L = b.vert(P.x - rx * hw, Y_ROAD, P.z - rz * hw, K_ROAD, -hw, s, p1, p2);
      const R = b.vert(P.x + rx * hw, Y_ROAD, P.z + rz * hw, K_ROAD, hw, s, p1, p2);
      b.on(L_ROAD);
      if (i > 0) b.quad(prevL, prevR, R, L);
      prevL = L;
      prevR = R;
      if (E.kind === 'causeway') continue;
      // Sidewalks either side, u running 0 at the kerb out to SIDEWALK_W.
      const wl = [
        b.vert(P.x - rx * hw, Y_WALK, P.z - rz * hw, K_WALK, 0, s, none, none),
        b.vert(P.x - rx * (hw + SIDEWALK_W), Y_WALK, P.z - rz * (hw + SIDEWALK_W), K_WALK, SIDEWALK_W, s, none, none),
      ];
      const wr = [
        b.vert(P.x + rx * hw, Y_WALK, P.z + rz * hw, K_WALK, 0, s, none, none),
        b.vert(P.x + rx * (hw + SIDEWALK_W), Y_WALK, P.z + rz * (hw + SIDEWALK_W), K_WALK, SIDEWALK_W, s, none, none),
      ];
      b.on(L_WALK);
      if (i > 0) {
        b.quad(prevWL[0], wl[0], wl[1], prevWL[1]);
        b.quad(prevWR[0], prevWR[1], wr[1], wr[0]);
      }
      prevWL = wl;
      prevWR = wr;
    }
  }

  // Junctions: the convex hull of where the roads arriving there end
  // (corners cut across like a kerb's radius), over a hull of their sidewalks.
  for (let n = 0; n < g.nodes.length; n++) {
    const N = g.nodes[n];
    if (N.radius <= 0) continue;
    const causeway = N.edges.some((e) => g.edges[e].kind === 'causeway');
    const road: number[] = [];
    const walk: number[] = [];
    for (const e of N.edges) {
      const E = g.edges[e];
      const d = Math.min(N.radius, E.length / 2);
      g.centre(e, E.a === n ? d : E.length - d, P);
      const hw = E.width / 2;
      // No sidewalk up a deck's ramp.
      const ww = E.deck ? hw : hw + SIDEWALK_W;
      for (const side of [-1, 1]) {
        road.push(P.x - P.tz * hw * side, P.z + P.tx * hw * side);
        walk.push(P.x - P.tz * ww * side, P.z + P.tx * ww * side);
      }
    }
    const fan = (pts: number[], kind: number, y: number, u: number) => {
      const hull = convexHull(pts);
      const c = b.vert(N.x, y, N.z, kind, u, 0, none, none);
      const ring = [];
      for (let k = 0; k < hull.length; k += 2) ring.push(b.vert(hull[k], y, hull[k + 1], kind, u, k, none, none));
      // The hull runs anticlockwise in (x, z); from above (+y) that's clockwise: wind c, k+1, k.
      for (let k = 0; k < ring.length; k++) b.idx.push(c, ring[(k + 1) % ring.length], ring[k]);
    };
    b.on(L_WALK);
    if (!causeway) fan(walk, K_WALK, Y_WALK, SIDEWALK_W);
    b.on(L_JUNCTION);
    fan(road, K_JUNCTION, Y_JUNCTION, 0);
  }

  // Car parks and driveways.
  b.on(L_PAD);
  for (const p of island.pads) {
    const s = Math.sin(p.rot), c = Math.cos(p.rot);
    const kind = p.bays ? K_PARK : K_DRIVE;
    const pr = [p.w / 2, p.d / 2, 0, 0];
    const corner = (u: number, v: number) => b.vert(p.x + c * u + s * v, Y_PAD, p.z - s * u + c * v, kind, u, v, pr, none);
    const v0 = corner(-p.w / 2, -p.d / 2);
    const v1 = corner(p.w / 2, -p.d / 2);
    const v2 = corner(p.w / 2, p.d / 2);
    const v3 = corner(-p.w / 2, p.d / 2);
    b.idx.push(v0, v2, v1, v0, v3, v2);
  }

  const geo = b.build();
  // Drawn after the ground (renderOrder), its layers in index order; no depth
  // written (nor by the ground, islandGround.ts), so marks on the road a
  // centimetre up still draw over it.
  const mesh = new Mesh(geo, pavingMaterial(false, urban));
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;
  mesh.name = 'island-paving';
  return mesh;
}

/**
 * A hole through the decks over the player when they're under one (x, y, z
 * of their feet, radius; radius 0: none), so a bridge never hides who you
 * are (Look.render sets it each frame).
 */
export const DECK_HOLE = { value: new Vector4() };

/**
 * The paving's material: painted from each vertex's kind and road
 * coordinates. The decks' (islandDecks.ts) is the same program writing
 * depth, so what's under a deck stays under it.
 */
export function pavingMaterial(depthWrite: boolean, urban: UrbanPaving | null = null): MeshLambertMaterial {
  const mat = new MeshLambertMaterial({ color: '#ffffff', depthWrite });
  mat.onBeforeCompile = (shader) => {
    useWorldUniforms(shader);
    shader.uniforms.uDeckHole = DECK_HOLE;
    if (urban) {
      shader.uniforms.uZones = { value: urban.zones };
      shader.uniforms.uZoneOrigin = { value: urban.origin };
      shader.uniforms.uZoneSize = { value: urban.size };
      shader.defines = { ...shader.defines, URBAN: '', FIELD_CELL: urban.cell.toFixed(3) };
    }
    shader.vertexShader = after(
      shader.vertexShader,
      '#include <common>',
      `attribute vec4 aSurf;
      attribute vec4 aRoad;
      attribute vec4 aStops;
      varying vec4 vSurf;
      varying vec4 vRoad;
      varying vec4 vStops;
      varying vec3 vPaveW;`,
    );
    shader.vertexShader = after(
      shader.vertexShader,
      '#include <project_vertex>',
      `vSurf = aSurf; vRoad = aRoad; vStops = aStops;
      vPaveW = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
    );
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <common>',
      `varying vec4 vSurf;
      varying vec4 vRoad;
      varying vec4 vStops;
      varying vec3 vPaveW;
      ${UB_COMMON}
      ${UB_STREET_LIGHT}
      ${ISLAND_GRASS_GLSL}
      ${urban ? URBAN_PAVING_GLSL : ''}
      ${PAVING_GLSL}
      uniform vec4 uDeckHole;`,
    );
    // Over the player (2 m or more above their feet), a round hole with a dithered rim.
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <clipping_planes_fragment>',
      `if (uDeckHole.w > 0.0 && vPaveW.y > uDeckHole.y + 2.0) {
        float d = length(vPaveW.xz - uDeckHole.xz) / uDeckHole.w;
        if (d < 1.0 && (d < 0.75 || ubHash(floor(gl_FragCoord.xy)) > (d - 0.75) * 4.0)) discard;
      }`,
    );
    shader.fragmentShader = replace(shader.fragmentShader, '#include <color_fragment>', `diffuseColor.rgb = paving() * ubCloudShade(vPaveW.xz);`);
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <emissivemap_fragment>',
      `vec3 up = vec3(0.0, 1.0, 0.0);
      totalEmissiveRadiance += diffuseColor.rgb * (ubStreetLight(vPaveW, up) + ubSirenWash(vPaveW, up) + ubBlastFlash(vPaveW, up));`,
    );
  };
  mat.customProgramCacheKey = () => (urban ? 'curbside-island-paving-urban' : 'curbside-island-paving');
  return mat;
}

/** The city's sidewalks: the paving of the district they're in (cityLotGlsl.ts), from the ground's zone texture. */
const URBAN_PAVING_GLSL = /* glsl */ `
vec3 srgb(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }
uniform sampler2D uZones;
uniform vec2 uZoneOrigin;
uniform vec2 uZoneSize;
${CITY_LOT_GLSL}
/** The district's paving style at w (districts.ts PAVINGS), or -1 off the city. */
float urbanPaving(vec2 w) {
  vec2 c = floor((w - uZoneOrigin) / FIELD_CELL);
  if (c.x < 0.0 || c.y < 0.0 || c.x >= uZoneSize.x || c.y >= uZoneSize.y) return -1.0;
  vec4 z = texelFetch(uZones, ivec2(c), 0) * 255.0;
  return z.r > 0.5 ? z.g : -1.0;
}
`;

const PAVING_GLSL = /* glsl */ `
#define CW_HALF ${CROSSWALK_HALF.toFixed(2)}
vec3 srgbP(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }

vec3 asphaltAt(vec2 w) {
  float big = ubNoise(w * 0.05);
  float mid = ubNoise(w * 0.4);
  float fine = ubHash(floor(w * 9.0));
  vec3 c = srgbP(0.31, 0.32, 0.35) * (0.88 + 0.16 * big + 0.08 * mid + 0.07 * fine);
  // Darker patches of newer tar.
  float patch_ = smoothstep(0.72, 0.76, ubNoise(w * 0.07 + 13.0));
  return mix(c, srgbP(0.27, 0.27, 0.29), patch_ * 0.4);
}

vec3 paving() {
  float kind = vSurf.x;
  float u = vSurf.y;
  float v = vSurf.z;
  vec2 w = vPaveW.xz;
  vec3 white = srgbP(0.9, 0.9, 0.86);
  vec3 yellow = srgbP(0.93, 0.72, 0.2);
  if (kind < 0.5) {
    // Road: u across (+ right of a→b), v along.
    float hw = vRoad.x;
    float med = vRoad.y;
    float lanes = vRoad.z;
    float flags = floor(vRoad.w + 0.5);
    float causeway = mod(flags, 2.0);
    float oneWay = mod(floor(flags * 0.5), 2.0);
    float au = abs(u);
    float aa = max(fwidth(u), 0.01);
    float av = max(fwidth(v), 0.01);
    if (flags > 3.5) {
      // A pedestrian street: paving slabs kerb to kerb, no markings.
      vec3 c = srgbP(0.76, 0.75, 0.71) * (0.92 + 0.1 * ubNoise(w * 0.9) + 0.04 * ubHash(floor(w * 5.0)));
      float jv = ubLine(fract(v / 1.5) - 0.5, 0.47, max(fwidth(v / 1.5), 0.01));
      float ju = ubLine(fract(u / 1.5) - 0.5, 0.47, max(fwidth(u / 1.5), 0.01));
      return c * (1.0 - 0.12 * (1.0 - jv * ju));
    }
    // One way: its lanes spread over the whole width (no median, no middle line).
    if (oneWay > 0.5) med = 0.0;
    // Inside a people's crossing (the band either side of its middle line)?
    float zebra = 0.0;
    if (vStops.z > 0.0) zebra = max(zebra, 1.0 - smoothstep(CW_HALF - av, CW_HALF + av, abs(v - vStops.z)));
    if (vStops.w > 0.0) zebra = max(zebra, 1.0 - smoothstep(CW_HALF - av, CW_HALF + av, abs(v - vStops.w)));
    vec3 c = asphaltAt(w);
    // Worn darker strips where the wheels run.
    float laneW = (hw - med * 0.5) / lanes * (1.0 + oneWay);
    // Lanes counted from the median (both ways), or from the left kerb (one way).
    float acrossL = oneWay > 0.5 ? (u + hw) / laneW : (au - med * 0.5) / laneW;
    float inLane = fract(acrossL);
    c *= 1.0 - 0.06 * (1.0 - smoothstep(0.08, 0.16, abs(inLane - 0.27))) - 0.06 * (1.0 - smoothstep(0.08, 0.16, abs(inLane - 0.73)));
    float paint = 0.0;
    vec3 ink = white;
    // Edge lines.
    paint = max(paint, ubLine(au - (hw - 0.45), 0.08, aa));
    if (med > 0.1) {
      // The median: a kerbed strip of grass, a yellow line along each side of it.
      if (au < med * 0.5) {
        float kerb = smoothstep(med * 0.5 - 0.35, med * 0.5 - 0.25, au);
        // Paved through where people cross, to wait on halfway.
        if (zebra > 0.0) return mix(srgbP(0.74, 0.73, 0.69) * (0.92 + 0.1 * ubNoise(w * 0.9)), srgbP(0.86, 0.85, 0.8), kerb);
        vec3 grass = islandGrass(w, -100.0);
        return mix(grass, srgbP(0.78, 0.77, 0.72), kerb);
      }
      float y = ubLine(au - (med * 0.5 + 0.35), 0.07, aa);
      ink = mix(ink, yellow, y);
      paint = max(paint, y);
    } else if (oneWay > 0.5) {
      // No middle line: white dashes between every lane, kerb to kerb.
      float k = (fract(acrossL + 0.5) - 0.5) * laneW;
      float dash = ubLine(k, 0.07, aa) * step(0.5, acrossL) * step(acrossL, lanes - 0.5) * step(0.55, fract(v / 7.0));
      paint = max(paint, dash);
    } else if (causeway < 0.5) {
      // Double yellow down the middle.
      float y = max(ubLine(u - 0.17, 0.065, aa), ubLine(u + 0.17, 0.065, aa));
      ink = mix(ink, yellow, y);
      paint = max(paint, y);
    } else {
      float y = ubLine(u, 0.08, aa) * step(0.5, fract(v / 6.0));
      ink = mix(ink, yellow, y);
      paint = max(paint, y);
    }
    // Lane dashes between lanes going the same way.
    if (lanes > 1.5 && oneWay < 0.5) {
      float dash = ubLine(au - (med * 0.5 + laneW), 0.07, aa) * step(0.55, fract(v / 7.0));
      paint = max(paint, dash);
    }
    // Stop lines across the arriving side just short of a junction.
    float stopA = vStops.x;
    float stopB = vStops.y;
    // (All the way across on a one-way road.)
    if (stopA > 0.0 && (u < -med * 0.5 || oneWay > 0.5)) paint = max(paint, ubLine(v - stopA, 0.22, av));
    if (stopB > 0.0 && (u > med * 0.5 || oneWay > 0.5)) paint = max(paint, ubLine(v - stopB, 0.22, av));
    // A zebra over it: bars along the road, 0.6 m on, 0.6 m off, kerb to median (no lane lines through it).
    if (zebra > 0.0) {
      float bar = ubLine(fract(u / 1.2) - 0.5, 0.25, max(fwidth(u / 1.2), 0.01)) * step(med * 0.5 + 0.3, au) * step(au, hw - 0.3);
      paint = mix(paint, bar, zebra);
    }
    // Paint wears through in places.
    paint *= 0.75 + 0.25 * ubNoise(w * 1.3);
    return mix(c, ink, paint * 0.9);
  }
  if (kind < 1.5) return asphaltAt(w);
  if (kind < 2.5) {
    // Sidewalk: pale concrete slabs, joints every 1.5 m, a kerb along the road.
    vec3 c = srgbP(0.74, 0.73, 0.69) * (0.92 + 0.1 * ubNoise(w * 0.9) + 0.04 * ubHash(floor(w * 5.0)));
    float joint = ubLine(fract(v / 1.5) - 0.5, 0.47, max(fwidth(v / 1.5), 0.01));
    c *= 1.0 - 0.12 * (1.0 - joint);
#ifdef URBAN
    // In a city, the district's paving (granite, brick, tiles, concrete, a verge), laid along the road.
    float style = urbanPaving(w);
    if (style >= 0.0) c = cityPaving(w, vec2(v, u), style, -u, max(fwidth(v), 0.01));
#endif
    float kerb = 1.0 - smoothstep(0.18, 0.28, u);
    return mix(c, srgbP(0.86, 0.85, 0.8), kerb);
  }
  if (kind > 4.5) {
    // Bare concrete (a deck's sides, parapets, columns): weathered panels, joints every 6 m along.
    vec3 c = srgbP(0.67, 0.66, 0.62) * (0.9 + 0.08 * ubNoise(vec2(v * 0.6, u * 1.7) + w * 0.05) + 0.03 * ubHash(floor(vec2(v, u) * 6.0)));
    float joint = ubLine(fract(v / 6.0) - 0.5, 0.49, max(fwidth(v / 6.0), 0.004));
    float shade = vSurf.w > 0.0 ? vSurf.w : 1.0;
    return c * shade * (1.0 - 0.2 * (1.0 - joint));
  }
  // Car parks (bays) and driveways (plain concrete).
  float hu = vRoad.x;
  float hv = vRoad.y;
  if (kind < 3.5) {
    vec3 c = asphaltAt(w) * 1.04;
    float aa = max(fwidth(u), 0.01);
    float bay = ubLine(fract((u + hu) / 2.7) * 2.7 - 1.35, 0.06, aa) * step(-hv + 1.0, v) * step(v, hv - 3.5);
    float back = ubLine(v - (hv - 3.5), 0.06, aa) * step(abs(u), hu - 0.3);
    return mix(c, white, max(bay, back) * 0.85);
  }
  vec3 c = srgbP(0.7, 0.69, 0.65) * (0.9 + 0.12 * ubNoise(w * 1.1));
  float crack = ubLine(fract(v / 3.0) - 0.5, 0.48, 0.02);
  return c * (0.9 + 0.1 * crack);
}
`;

/** Convex hull of points (x0, z0, x1, z1, ...), anticlockwise in (x, z) (Andrew's monotone chain). */
export function convexHull(pts: readonly number[]): number[] {
  const idx: number[] = [];
  for (let i = 0; i < pts.length / 2; i++) idx.push(i);
  idx.sort((a, b) => pts[a * 2] - pts[b * 2] || pts[a * 2 + 1] - pts[b * 2 + 1]);
  const cross = (o: number, a: number, b: number) =>
    (pts[a * 2] - pts[o * 2]) * (pts[b * 2 + 1] - pts[o * 2 + 1]) - (pts[a * 2 + 1] - pts[o * 2 + 1]) * (pts[b * 2] - pts[o * 2]);
  const lower: number[] = [];
  for (const i of idx) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], i) <= 0) lower.pop();
    lower.push(i);
  }
  const upper: number[] = [];
  for (let k = idx.length - 1; k >= 0; k--) {
    const i = idx[k];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], i) <= 0) upper.pop();
    upper.push(i);
  }
  const out: number[] = [];
  for (const i of [...lower.slice(0, -1), ...upper.slice(0, -1)]) out.push(pts[i * 2], pts[i * 2 + 1]);
  return out;
}

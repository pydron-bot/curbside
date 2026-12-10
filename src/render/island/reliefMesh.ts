/**
 * The mountains round a valley and the gorges, drawn from the relief's
 * height samples (world/relief.ts): a mesh per 256 m tile, so only the
 * tiles in view draw (1–3 by the ring). Cut along the same iso-line as the
 * walls, so the slope starts where you stop. Seen from straight above a
 * height field reads flat, so the rise is drawn in: a hill-shade baked into
 * the vertex colours (the slopes' horizontal part exaggerated), and in the
 * fragment painted crowns up to a wandering treeline 22–46 m in, then scree
 * and rock with ledges every 3 m of height (contours you can read as a
 * climb), snow on the peaks. The gorge is coloured per vertex: dark walls,
 * moss and a creek. It marks the stencil as the paving does (islandPaving.ts),
 * so the flat ground skips what it covers (the gorge's floor lies below
 * the ground). Lit like everything else; casts no shadow.
 */
import { AlwaysStencilFunc, BufferAttribute, BufferGeometry, Color, Mesh, MeshLambertMaterial, Object3D, ReplaceStencilOp } from 'three';
import type { Rect } from '../../world/city';
import { isoPolygon, reliefInside, type Relief } from '../../world/relief';
import { UB_COMMON, after, useWorldUniforms } from '../shaderLib';
import { PAVED } from './islandPaving';

/** Samples per tile side (256 m at 8 m). */
const TILE = 32;

const C = {
  gorgeWall: new Color('#3f3730'),
  rock: new Color('#69655d'),
  moss: new Color('#2f4232'),
  creek: new Color('#28444c'),
};

/** The hill-shade's light: from the south-east and high (noon's shadows fall up the screen), unit. */
const SHADE_L = [0.36, 0.78, 0.51];
/** Vertex colours are stored over this (bytes stop at 1; the hill-shade goes to 1.3). */
const COLOUR_SCALE = 1.3;
/** How much the slopes' horizontal part is exaggerated for the shade. */
const SHADE_EXAGGERATE = 2.6;

/** The mountains' surface by where it is (vRelD m in from the foot, vRelUp the slope's normal y, vRelW world). */
const RELIEF_GLSL = /* glsl */ `
vec3 relRgb(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }
vec3 reliefSurface(vec3 w, float d, float up) {
  vec2 p = w.xz;
  float n = ubFbm(p * 0.05);
  // The treeline wanders 22-46 m in; past it the crowns thin out, none on the steep.
  float line = 22.0 + 24.0 * ubFbm(p * 0.011 + 3.0);
  float steep = 1.0 - smoothstep(0.7, 0.88, up);
  float keep = 1.0 - smoothstep(line - 10.0, line + 12.0, d);
  // The canopy: a crown in each jittered 3.2 m cell (the nearest of the 3x3 round), star-edged like a
  // conifer from above, lit on its south-east side; the forest floor dark between them.
  vec2 g = p / 3.2;
  vec2 ci = floor(g);
  float best = 9.0;
  vec2 off = vec2(0.0);
  float rad = 0.0;
  float tone = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 c = ci + vec2(float(i), float(j));
      float hsh = ubHash(c + 3.0);
      if (hsh > keep) continue;
      vec2 o = g - c - 0.5 - (vec2(ubHash(c), ubHash(c + 7.0)) - 0.5) * 0.6;
      float rr = 0.36 + 0.2 * ubHash(c + 11.0);
      float k = length(o) / rr;
      if (k < best) { best = k; off = o; rad = rr; tone = hsh; }
    }
  }
  float star = 0.9 + 0.1 * sin(atan(off.y, off.x) * 11.0 + tone * 20.0);
  float crown = 1.0 - smoothstep(0.75 * star, 0.95 * star, best);
  float lit = clamp(0.5 + dot(off / max(rad, 0.01), vec2(0.55, 0.7)) * 0.9, 0.0, 1.0);
  vec3 crownC = mix(relRgb(0.06, 0.13, 0.08), relRgb(0.17, 0.28, 0.15), lit) * (0.8 + 0.25 * tone) * (0.75 + 0.4 * (1.0 - best));
  vec3 trees = mix(relRgb(0.07, 0.08, 0.05), crownC, crown);
  // Inside the treeline the floor between the crowns is the forest's; past it, rock.
  float wood = max(1.0 - smoothstep(line - 4.0, line + 4.0, d), crown) * (1.0 - steep) * smoothstep(0.8, 2.2, d);
  // Scree and rock: grey-brown, broken up, with a ledge every 3 m of height (contours you read as the climb).
  vec3 rock = mix(relRgb(0.3, 0.29, 0.27), relRgb(0.45, 0.43, 0.39), ubFbm(p * 0.21 + 9.0));
  rock = mix(rock, relRgb(0.38, 0.35, 0.29), smoothstep(0.55, 0.8, n) * (1.0 - steep));
  float band = fract(w.y / 3.0 + ubNoise(p * 0.045) * 1.4);
  rock *= 0.5 + 0.5 * smoothstep(0.0, 0.1, band);
  rock *= 0.7 + 0.5 * ubNoise(p * 1.9 + 13.0) * ubNoise(p * 0.6);
  // A bank of scree along the foot.
  rock = mix(rock, relRgb(0.27, 0.24, 0.2) * (0.75 + 0.5 * ubNoise(p * 3.3)), 1.0 - smoothstep(0.8, 2.2, d));
  // A snow shower (uSnow) whitens the crowns' lit sides and brings the snow line down the slopes.
  trees = mix(trees, relRgb(0.8, 0.84, 0.88), uSnow * crown * (0.25 + 0.5 * lit));
  vec3 c = mix(rock, trees, wood);
  float snow = smoothstep(0.0, 8.0, w.y - 64.0 + uSnow * 58.0 - n * 12.0) * (up > 0.7 ? 1.0 : 0.4);
  // And the valley's dusting (ruralGround's) on the foot, so the two meet.
  snow = max(snow, clamp(uSnow * 1.4 * (0.55 + 0.9 * ubFbm(p * 0.09 + 9.0)) - 0.25, 0.0, 0.95) * (1.0 - 0.4 * wood) * (1.0 - 0.6 * steep));
  return mix(c, mix(relRgb(0.86, 0.89, 0.92), relRgb(0.8, 0.82, 0.86), uSnow), snow);
}
`;

/** How far past the map's bounds any camera sees, m (Observe's widest zoom on the narrow phone). */
const SEEN_PAST = 200;

/** The relief's tiles; `bounds` the map's (what lies further out than SEEN_PAST past them is never built). */
export function createReliefMesh(relief: Relief, bounds: Rect): Object3D {
  const reach = { minX: bounds.minX - SEEN_PAST, maxX: bounds.maxX + SEEN_PAST, minZ: bounds.minZ - SEEN_PAST, maxZ: bounds.maxZ + SEEN_PAST };
  const root = new Object3D();
  root.name = 'relief';
  const { cols, rows, cell, height: H } = relief;
  // Per-sample normals from the heights (central differences).
  const nrm = new Float32Array(cols * rows * 3);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const hl = H[r * cols + Math.max(0, c - 1)], hr = H[r * cols + Math.min(cols - 1, c + 1)];
      const hu = H[Math.max(0, r - 1) * cols + c], hd = H[Math.min(rows - 1, r + 1) * cols + c];
      const nx = (hl - hr) / (2 * cell), nz = (hu - hd) / (2 * cell);
      const l = Math.hypot(nx, 1, nz);
      nrm[i * 3] = nx / l;
      nrm[i * 3 + 1] = 1 / l;
      nrm[i * 3 + 2] = nz / l;
    }
  }
  // Made apart from here: a closure made here would keep the build's arrays (nrm, H) alive with the material.
  const mat = reliefMaterial();
  const poly: number[] = [];
  const col = new Color();
  const tileVert = new Int32Array((TILE + 1) * (TILE + 1));
  for (let tr = 0; tr < rows - 1; tr += TILE) {
    for (let tc = 0; tc < cols - 1; tc += TILE) {
      const pos: number[] = [];
      const nor: number[] = [];
      const clr: number[] = [];
      const rel: number[] = [];
      const idx: number[] = [];
      tileVert.fill(-1);
      // A vertex at (x, y, z) taking sample s's normal and colour.
      const vertex = (x: number, y: number, z: number, s: number): number => {
        pos.push(x, y, z);
        nor.push(nrm[s * 3] * 127, nrm[s * 3 + 1] * 127, nrm[s * 3 + 2] * 127);
        const shade = hillShade(nrm, s) / COLOUR_SCALE;
        if (relief.gorge[s]) {
          gorgeColour(relief, s, x, z, nrm[s * 3 + 1], col);
          clr.push(col.r * shade * 255, col.g * shade * 255, col.b * shade * 255);
          rel.push(-1);
        } else {
          clr.push(shade * 255, shade * 255, shade * 255);
          rel.push(Math.max(0, reliefInside(relief, x, z)));
        }
        return pos.length / 3 - 1;
      };
      // A square's corner, shared by the squares round it in the tile.
      const corner = (c: number, r: number): number => {
        const t = (r - tr) * (TILE + 1) + (c - tc);
        if (tileVert[t] < 0) {
          const s = r * cols + c;
          tileVert[t] = vertex(relief.minX + c * cell, H[s], relief.minZ + r * cell, s);
        }
        return tileVert[t];
      };
      for (let r = tr; r < Math.min(rows - 1, tr + TILE); r++) {
        for (let c = tc; c < Math.min(cols - 1, tc + TILE); c++) {
          // Never in view: further out than any camera reaches past the map.
          const mx = relief.minX + (c + 0.5) * cell, mz = relief.minZ + (r + 0.5) * cell;
          if (mx < reach.minX || mx > reach.maxX || mz < reach.minZ || mz > reach.maxZ) continue;
          const f = relief.inside;
          if (f[r * cols + c] > 0 && f[r * cols + c + 1] > 0 && f[(r + 1) * cols + c] > 0 && f[(r + 1) * cols + c + 1] > 0) {
            // Inside: two triangles on the shared corners, wound to face up.
            const v0 = corner(c, r), v1 = corner(c + 1, r), v2 = corner(c + 1, r + 1), v3 = corner(c, r + 1);
            idx.push(v0, v2, v1, v0, v3, v2);
            continue;
          }
          const n = isoPolygon(relief, c, r, poly);
          if (n < 3) continue;
          // On the edge: its own points; the square's nearest inside sample lends them its normal and colour.
          const first = pos.length / 3;
          for (let v = 0; v < n; v++) {
            const x = poly[v * 3], z = poly[v * 3 + 1], y = poly[v * 3 + 2];
            const sc = Math.min(cols - 1, Math.max(0, Math.round((x - relief.minX) / cell)));
            const sr = Math.min(rows - 1, Math.max(0, Math.round((z - relief.minZ) / cell)));
            let s = sr * cols + sc;
            if (relief.inside[s] <= 0) s = insideCorner(relief, c, r);
            vertex(x, y, z, s);
          }
          // A fan, wound to face up (the walk round the square is clockwise from above).
          for (let k = 1; k + 1 < n; k++) idx.push(first, first + k + 1, first + k);
        }
      }
      if (!idx.length) continue;
      const geo = new BufferGeometry();
      // Compact: normals in bytes, colours in bytes (over COLOUR_SCALE, so the hill-shade can brighten), 16-bit indices.
      geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
      geo.setAttribute('normal', new BufferAttribute(Int8Array.from(nor, Math.round), 3, true));
      geo.setAttribute('color', new BufferAttribute(Uint8Array.from(clr, (v) => Math.min(255, Math.round(v))), 3, true));
      geo.setAttribute('aRelD', new BufferAttribute(new Float32Array(rel), 1));
      geo.setIndex(new BufferAttribute(pos.length / 3 > 65535 ? Uint32Array.from(idx) : Uint16Array.from(idx), 1));
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      const mesh = new Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.name = 'relief-tile';
      mesh.matrixAutoUpdate = false;
      root.add(mesh);
    }
  }
  return root;
}

/** The relief's material: Lambert with the vertex colours, the surface drawn in (RELIEF_GLSL), marking the stencil. */
function reliefMaterial(): MeshLambertMaterial {
  const mat = new MeshLambertMaterial({ vertexColors: true });
  // vRelD is the gorge's -1 or ≥ 0; at the foot (0 at every corner) it interpolates a hair below 0, so the test is -0.5.
  mat.onBeforeCompile = (shader) => {
    useWorldUniforms(shader);
    shader.vertexShader = after(shader.vertexShader, '#include <common>', 'attribute float aRelD;\nvarying vec3 vRelW;\nvarying float vRelD;\nvarying float vRelUp;');
    shader.vertexShader = after(shader.vertexShader, '#include <project_vertex>', 'vRelW = (modelMatrix * vec4(transformed, 1.0)).xyz; vRelD = aRelD; vRelUp = normal.y;');
    shader.fragmentShader = after(shader.fragmentShader, '#include <common>', `varying vec3 vRelW;\nvarying float vRelD;\nvarying float vRelUp;\n${UB_COMMON}\n${RELIEF_GLSL}`);
    shader.fragmentShader = after(shader.fragmentShader, '#include <color_fragment>', `diffuseColor.rgb *= ${COLOUR_SCALE.toFixed(2)}; if (vRelD > -0.5) diffuseColor.rgb *= reliefSurface(vRelW, max(vRelD, 0.0), vRelUp);`);
  };
  mat.customProgramCacheKey = () => 'curbside-relief';
  // Drawn with the opaque things (before the paving), marking its pixels so the paving and ground skip them.
  mat.stencilWrite = true;
  mat.stencilRef = PAVED;
  mat.stencilFunc = AlwaysStencilFunc;
  mat.stencilZPass = ReplaceStencilOp;
  return mat;
}

function insideCorner(rl: Relief, c: number, r: number): number {
  let best = r * rl.cols + c;
  for (const [dc, dr] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    const i = (r + dr) * rl.cols + c + dc;
    if (rl.inside[i] > rl.inside[best]) best = i;
  }
  return best;
}

/** The hill-shade at sample s: 1 on the flat, brighter facing the light, darker away. */
function hillShade(nrm: Float32Array, s: number): number {
  const nx = nrm[s * 3] * SHADE_EXAGGERATE, ny = nrm[s * 3 + 1], nz = nrm[s * 3 + 2] * SHADE_EXAGGERATE;
  const dot = (nx * SHADE_L[0] + ny * SHADE_L[1] + nz * SHADE_L[2]) / Math.hypot(nx, ny, nz);
  return Math.min(1.3, Math.max(0.4, 1 + (dot - SHADE_L[1]) * 1.3));
}

/** A gorge vertex's colour: walls dark, the floor moss, the creek down its middle. */
function gorgeColour(rl: Relief, s: number, x: number, z: number, up: number, out: Color): void {
  const n = Math.sin(x * 0.071 + z * 0.023) * Math.sin(z * 0.067 - x * 0.019) * 0.5 + 0.5;
  if (up < 0.8) out.copy(C.gorgeWall).lerp(C.rock, n * 0.4);
  else out.copy(rl.inside[s] > 13 ? C.creek : C.moss).lerp(C.gorgeWall, n * 0.3);
}

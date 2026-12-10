/**
 * Low Key's buildings and waterfront, instanced: every box (walls, piers)
 * is one draw, the gable roofs one, the shop signs one (the boats and the
 * lighthouse are models: world/islandDressing.ts). Facades are painted in the shader from each box's local
 * coordinates: doors and windows on the houses, glass shopfronts, the
 * motel's two floors of doors, the police station's blue band, plank decks; windows light up at night and
 * the signs turn to neon. Same lighting as the city's (lamps, sirens,
 * blasts, the see-through cut in the tilted view). A country map (Northridge)
 * wears a mountain town's look under UB_COUNTRY: log and plank siding, stone
 * foundations and chimneys, porches under the eaves, false fronts on the shops.
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  Matrix4,
  MeshLambertMaterial,
  Object3D,
  Quaternion,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { UB_COMMON, UB_SEE_THROUGH, UB_STREET_LIGHT, after, replace, seeThroughCut, seeThroughKey, useWorldUniforms, worldUniforms } from '../shaderLib';
import { GLOW, type GlowSprites } from '../glowSprites';
import type { Rect } from '../../world/city';
import { ROOFS, SIGNS, WALLS, type LotKind, type LowKeyIsland } from '../../world/lowKey';
import { DECK_TOP } from '../../world/islandWater';

/** Facade kinds (aBox.x). */
const KIND: Record<Exclude<LotKind, 'building'> | 'wood' | 'unit' | 'skylight' | 'front' | 'stone', number> = { house: 0, shop: 1, motel: 2, trailer: 3, boathouse: 4, lighthouse: 5, wood: 6, police: 7, fire: 8, hospital: 9, unit: 10, skylight: 11, front: 12, stone: 13 };
/** A mountain town's paints, by the lot's wall index (white stays white: the police, the hospital). */
const COUNTRY_WALLS: readonly string[] = ['#ece6d8', '#8e3b2e', '#5d6b4a', '#4e5d6e', '#c9a24a', '#efe9dc', '#7a5a40', '#a8584a', '#9aa38a', '#ffffff', '#b89a74', '#6f7f86'];
/** How deep a country house's porch is, under the front eaves. */
const PORCH = 1.8;
/** Flat-roofed lots, which get rooftop units. */
const FLAT: ReadonlySet<LotKind> = new Set(['shop', 'motel', 'police', 'hospital']);
const ROW_PX = 112;
/** The lighthouse model's lantern room, m up. */
const LANTERN_Y = 19.8;
const ATLAS_W = 512;

export interface IslandBuildings {
  root: Object3D;
  /** Night glows: lamps on the piers' ends pooling on the water, the lighthouse's beam. */
  drawGlows(g: GlowSprites, view: Rect): void;
}

/** `country`: a mountain town's look (Northridge). */
export function createIslandBuildings(island: LowKeyIsland, country = false): IslandBuildings {
  const root = new Object3D();
  root.name = 'island-buildings';
  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const side = new Vector3(1, 0, 0);
  const qt = new Quaternion();
  const pos = new Vector3();
  const scl = new Vector3();
  const col = new Color();

  // --- Boxes: walls, pier decks and posts ---
  // aBox: kind, seed, and for the roofs the hip's inset (a fraction of the width) and solar panels (1).
  type Box = { x: number; y: number; z: number; rot: number; w: number; h: number; d: number; kind: number; seed: number; wall: string; roof: string; tilt?: number; hip?: number; solar?: number };
  const boxes: Box[] = [];
  const gables: Box[] = [];
  const signs: Array<Box & { row: number; neon: string }> = [];
  for (const l of island.lots) {
    // Models (world/islandDressing.ts): the lighthouse, the firehouse. City buildings: world/cityMesh.ts.
    if (l.kind === 'lighthouse' || l.kind === 'fire' || l.kind === 'building' || l.style) continue;
    const wall = (country ? COUNTRY_WALLS : WALLS)[l.wall];
    const roof = ROOFS[l.roof];
    const c = Math.cos(l.rot), sn = Math.sin(l.rot);
    /** A box at (u across, v forward) in the lot's frame. */
    const part = (u: number, v: number, y: number, w: number, h: number, d: number, kind: number, paint = wall) =>
      boxes.push({ x: l.x + c * u + sn * v, y, z: l.z - sn * u + c * v, rot: l.rot, w, h, d, kind, seed: l.seed, wall: paint, roof });
    const porch = country && l.kind === 'house' && l.d >= 7 && frac(l.seed * 5.3) < 0.65;
    if (porch) {
      // The walls step back; the porch sits under the front eaves: a plank deck, posts at the corners.
      part(0, -PORCH / 2, 0, l.w, l.h, l.d - PORCH, KIND.house);
      part(0, l.d / 2 - PORCH / 2, 0, l.w - 0.6, 0.35, PORCH, KIND.wood, '#8a6a4c');
      for (const u of [-(l.w / 2 - 0.5), l.w / 2 - 0.5, -0.9, 0.9]) part(u, l.d / 2 - 0.2, 0.35, 0.18, l.h - 0.35, 0.18, KIND.wood, '#efe6d6');
    } else boxes.push({ x: l.x, y: 0, z: l.z, rot: l.rot, w: l.w, h: l.h, d: l.d, kind: KIND[l.kind], seed: l.seed, wall, roof });
    if (country && l.kind === 'house' && frac(l.seed * 3.7) < 0.7) {
      // A stone chimney up one side wall, over the ridge's height.
      const end = frac(l.seed * 9.1) < 0.5 ? -1 : 1;
      part(end * (l.w / 2 + 0.25), -l.d * 0.12, 0, 1.0, l.h + 2.9 + l.seed, 0.9, KIND.stone, '#8d8a84');
    }
    if (country && l.kind === 'shop' && l.sign >= 0) {
      // A false front: the facade carried up past the flat roof, the name painted across it on the roof's board.
      part(0, l.d / 2 - 0.12, l.h - 0.3, l.w + 0.3, 1.7, 0.24, KIND.front);
    }
    if (l.kind === 'house') {
      // Some hipped (the ends slope at the sides' pitch, up to a pyramid), some with solar panels on the front.
      const hip = frac(l.seed * 7.13 + 0.3) < 0.45 ? Math.min(0.5, (l.d + 0.7) / 2 / (l.w + 0.7)) : 0;
      const solar = !country && frac(l.seed * 13.7) < 0.22 ? 1 : 0;
      gables.push({ x: l.x, y: l.h, z: l.z, rot: l.rot, w: l.w + 0.7, h: 1.6 + l.seed * 1.0, d: l.d + 0.7, kind: 0, seed: l.seed, wall, roof, hip, solar });
    }
    if (FLAT.has(l.kind)) rooftop(l.x, l.z, l.rot, l.w, l.d, l.h, l.seed, l.kind === 'hospital');
    if (l.kind === 'boathouse') gables.push({ x: l.x, y: l.h, z: l.z, rot: l.rot, w: l.w + 0.6, h: 2.4, d: l.d + 0.6, kind: 0, seed: l.seed, wall, roof });
    if (l.sign >= 0) {
      // A big board lying on the roof's front half, leant back toward the
      // camera (which looks from screen-down): the name reads from overhead
      // and from the angled view. Turned half round where that reads upright.
      const fx = Math.sin(l.rot), fz = Math.cos(l.rot);
      const sw = Math.min(l.w * 0.86, 4 + SIGNS[l.sign].name.length * 0.8);
      const sd = Math.min(l.d * 0.4, 3.2);
      const flip = Math.cos(l.rot) < 0 ? Math.PI : 0;
      const top = l.kind === 'boathouse' ? l.h + 2.6 : l.h;
      signs.push({
        x: l.x + fx * (l.d / 2 - sd * 0.75),
        y: top + 0.4,
        z: l.z + fz * (l.d / 2 - sd * 0.75),
        rot: l.rot + flip,
        tilt: 0.45,
        w: sw,
        h: 0.22,
        d: sd,
        kind: 0,
        seed: l.seed,
        wall: '#1d1f26',
        roof: '#1d1f26',
        row: l.sign,
        neon: SIGNS[l.sign].colour,
      });
    }
  }
  for (const p of island.piers) {
    const fx = Math.sin(p.rot), fz = Math.cos(p.rot);
    // Deck: from 1 m inland out to its length, its top DECK_TOP over the water.
    const mid = (p.length - 1) / 2;
    boxes.push({ x: p.x + fx * mid, y: DECK_TOP - 0.3, z: p.z + fz * mid, rot: p.rot, w: p.width, h: 0.3, d: p.length + 1, kind: KIND.wood, seed: 0.3, wall: '#9a7656', roof: '#9a7656' });
    for (let a = 3; a < p.length; a += 4) {
      for (const side of [-1, 1]) {
        const ox = Math.cos(p.rot) * side * (p.width / 2 - 0.1);
        const oz = -Math.sin(p.rot) * side * (p.width / 2 - 0.1);
        boxes.push({ x: p.x + fx * a + ox, y: -0.6, z: p.z + fz * a + oz, rot: p.rot, w: 0.28, h: 1.7, d: 0.28, kind: KIND.wood, seed: 0.7, wall: '#6e5440', roof: '#6e5440' });
      }
    }
  }
  // The boats and the lighthouse are props.glb / island.glb models (world/islandDressing.ts).

  /** Air-conditioning units, vent pipes and a skylight on a flat roof's back half (the sign lies on the front). */
  function rooftop(x: number, z: number, rot: number, w: number, d: number, h: number, seed: number, helipad: boolean): void {
    let s = Math.floor(seed * 2 ** 31) | 1;
    const rand = () => ((s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5), ((s >>> 8) & 0xffff) / 0x10000);
    const c = Math.cos(rot);
    const sn = Math.sin(rot);
    const put: Array<{ u: number; v: number; r: number }> = [];
    const add = (u: number, v: number, bw: number, bh: number, bd: number, kind: number) => {
      boxes.push({ x: x + c * u + sn * v, y: h, z: z - sn * u + c * v, rot, w: bw, h: bh, d: bd, kind, seed: rand(), wall: '#b8bcc0', roof: '#b8bcc0' });
    };
    const units = Math.min(5, 1 + Math.floor(w / 9) + (rand() < 0.5 ? 1 : 0));
    for (let i = 0, tries = 0; i < units && tries < 30; tries++) {
      const u = (rand() - 0.5) * (w - 3);
      const v = -d / 2 + 1.3 + rand() * (d * 0.42 - 1.3);
      // The hospital's helipad takes the middle of the back half.
      if (helipad && Math.hypot(u, v + d * 0.18) < 4.4) continue;
      if (put.some((p) => Math.hypot(p.u - u, p.v - v) < p.r + 1.1)) continue;
      put.push({ u, v, r: 1.1 });
      add(u, v, 1.3, 0.85, 1.1, KIND.unit);
      // A vent pipe beside some.
      if (rand() < 0.5) add(u + 1.1, v + 0.4, 0.22, 0.7, 0.22, KIND.unit);
      i++;
    }
    if (!helipad && rand() < 0.6) {
      const u = (rand() - 0.5) * (w - 4);
      const v = -d / 2 + 1.6 + rand() * (d * 0.3);
      if (!put.some((p) => Math.hypot(p.u - u, p.v - v) < p.r + 1.2)) add(u, v, 1.6, 0.2, 1.1, KIND.skylight);
    }
  }

  const box = new BoxGeometry(1, 1, 1);
  box.translate(0, 0.5, 0);
  const walls = instanced(box, boxes, wallMaterial(country));
  walls.castShadow = walls.receiveShadow = true;
  walls.name = 'island-walls';
  root.add(walls);

  const roofs = instanced(gableGeometry(), gables, roofMaterial(country));
  roofs.castShadow = roofs.receiveShadow = true;
  roofs.name = 'island-roofs';
  root.add(roofs);

  if (signs.length > 0) {
    // Rows up to the last sign used (Northridge's names come after the island's).
    const rows = Math.max(...signs.map((g) => g.row)) + 1;
    const signMesh = instanced(box, signs, signMaterial(signAtlas(rows), rows));
    const rowOf = new Float32Array(signs.length);
    const neon = new Float32Array(signs.length * 3);
    signs.forEach((s, i) => {
      rowOf[i] = s.row;
      col.set(s.neon);
      neon.set([col.r, col.g, col.b], i * 3);
    });
    signMesh.geometry.setAttribute('aSignRow', new InstancedBufferAttribute(rowOf, 1));
    signMesh.geometry.setAttribute('aNeon', new InstancedBufferAttribute(neon, 3));
    signMesh.castShadow = true;
    signMesh.name = 'island-signs';
    root.add(signMesh);
  }

  // The lighthouse's beam sweeps from its lantern room (the model's, 18.8–20.8 m up).
  const lighthouse = island.lots.find((l) => l.kind === 'lighthouse');
  const beam = lighthouse ? { x: lighthouse.x, z: lighthouse.z, y: LANTERN_Y } : null;

  const pierLamps = island.piers.filter((p) => p.lamp).map((p) => ({ x: p.x + Math.sin(p.rot) * (p.length + 2), z: p.z + Math.cos(p.rot) * (p.length + 2) }));

  return {
    root,
    drawGlows(g, view) {
      const night = worldUniforms.uNight.value;
      if (night < 0.05) return;
      for (const l of pierLamps) {
        if (l.x < view.minX - 12 || l.x > view.maxX + 12 || l.z < view.minZ - 12 || l.z > view.maxZ + 12) continue;
        // A green-teal pool on the water under the pier's lamp.
        g.addFlat(l.x, 0.08, l.z, 0, 13, 13, 0.18 * night, 0.75 * night, 0.62 * night, GLOW.disc);
        g.addFlat(l.x, 0.09, l.z, 0, 5, 5, 0.5 * night, 0.95 * night, 0.8 * night, GLOW.disc);
      }
      if (beam) {
        const t = worldUniforms.uTime.value;
        const h = t * 0.9;
        const reach = 90;
        g.addFlat(beam.x + Math.sin(h) * reach * 0.5, beam.y, beam.z + Math.cos(h) * reach * 0.5, h, 22, reach, 0.6 * night, 0.58 * night, 0.42 * night, GLOW.search);
        g.addFlat(beam.x, beam.y + 0.4, beam.z, 0, 4, 4, 1.4 * night, 1.3 * night, 1.0 * night, GLOW.disc);
      }
    },
  };

  function instanced(geo: BufferGeometry, list: Box[], mat: MeshLambertMaterial): InstancedMesh {
    const g = geo.clone();
    const mesh = new InstancedMesh(g, mat, Math.max(1, list.length));
    mesh.count = list.length;
    // None of this kind on the map (the City has no Low Key houses): no draw call in either pass.
    mesh.visible = list.length > 0;
    const meta = new Float32Array(list.length * 4);
    const roof = new Float32Array(list.length * 3);
    list.forEach((b, i) => {
      q.setFromAxisAngle(up, b.rot);
      if (b.tilt) q.multiply(qt.setFromAxisAngle(side, b.tilt));
      pos.set(b.x, b.y, b.z);
      scl.set(b.w, b.h, b.d);
      m.compose(pos, q, scl);
      mesh.setMatrixAt(i, m);
      col.set(b.wall);
      mesh.setColorAt(i, col);
      col.set(b.roof);
      roof.set([col.r, col.g, col.b], i * 3);
      meta.set([b.kind, b.seed, b.hip ?? 0, b.solar ?? 0], i * 4);
    });
    g.setAttribute('aBox', new InstancedBufferAttribute(meta, 4));
    g.setAttribute('aRoof', new InstancedBufferAttribute(roof, 3));
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    return mesh;
  }
}

const frac = (v: number) => v - Math.floor(v);

/** Round logs 0.3 m a course, pale chinking between, each log its own brown; the ends darker at the corners. */
const LOGS_GLSL = /* glsl */ `
vec3 logs(float y, float seed) {
  float f = fract(y / 0.3);
  float row = floor(y / 0.3);
  vec3 wood = vec3(0.5, 0.33, 0.2) * (0.82 + 0.3 * ubHash(vec2(row, seed * 53.0)));
  vec3 c = wood * (0.62 + 0.45 * sin(f * 3.1416));
  return mix(c, vec3(0.78, 0.74, 0.64), step(f, 0.07));
}
`;

/**
 * A gable roof's prism: ridge along local x at y = 1, eaves at z = ±0.5, y = 0. The vertex shader pulls the
 * ridge's ends in by aBox.z of the width for a hip roof (the gable ends become slopes).
 */
function gableGeometry(): BufferGeometry {
  const p: number[] = [];
  const n: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[], nx: number, ny: number, nz: number) => {
    p.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i < 6; i++) n.push(nx, ny, nz);
  };
  const s = 1 / Math.SQRT2;
  // Front slope (+z) and back slope (−z).
  quad([-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 1, 0], [-0.5, 1, 0], 0, s, s);
  quad([0.5, 0, -0.5], [-0.5, 0, -0.5], [-0.5, 1, 0], [0.5, 1, 0], 0, s, -s);
  // Gable ends.
  p.push(-0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 1, 0);
  for (let i = 0; i < 3; i++) n.push(-1, 0, 0);
  p.push(0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 1, 0);
  for (let i = 0; i < 3; i++) n.push(1, 0, 0);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(n), 3));
  return g;
}

/** Shop names on a canvas, one row each, white on transparent (tinted per sign in the shader). */
function signAtlas(rows: number): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ROW_PX * rows;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  SIGNS.slice(0, rows).forEach((s, i) => {
    // As big as the row allows: the name fills its board.
    let size = 86;
    ctx.font = `900 ${size}px system-ui, -apple-system, 'Arial Black', sans-serif`;
    while (ctx.measureText(s.name).width > ATLAS_W - 36 && size > 16) {
      size -= 2;
      ctx.font = `900 ${size}px system-ui, -apple-system, 'Arial Black', sans-serif`;
    }
    ctx.fillText(s.name, ATLAS_W / 2, i * ROW_PX + ROW_PX / 2 + 4);
  });
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

/** Shared vertex glue: local box coordinates, its size, its world position and normal. */
function boxVertex(shader: { vertexShader: string }, extra = ''): void {
  shader.vertexShader = after(
    shader.vertexShader,
    '#include <common>',
    `attribute vec4 aBox;
    attribute vec3 aRoof;
    varying vec4 vBox;
    varying vec3 vRoofC;
    varying vec3 vLocal;
    varying vec3 vSize;
    varying vec3 vWorldI;
    varying vec3 vNormI;
    varying vec3 vLocalN;
    ${extra}`,
  );
  shader.vertexShader = after(
    shader.vertexShader,
    '#include <project_vertex>',
    `vBox = aBox;
    vRoofC = aRoof;
    vLocal = transformed;
    vLocalN = normal;
    vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    vWorldI = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
    vNormI = normalize(mat3(modelMatrix * instanceMatrix) * objectNormal);`,
  );
}

const BOX_FRAG_HEAD = `
varying vec4 vBox;
varying vec3 vRoofC;
varying vec3 vLocal;
varying vec3 vSize;
varying vec3 vWorldI;
varying vec3 vNormI;
varying vec3 vLocalN;
${UB_COMMON}
${UB_STREET_LIGHT}
${UB_SEE_THROUGH}
`;

/**
 * A mountain town's roofs (and flat tops) under a snow shower's snow (uSnow), by how far they face up:
 * the face's own normal from the position's derivatives (vNormI is skewed by the boxes' unequal scale).
 */
const SNOWED = `#ifdef UB_COUNTRY
      if (uSnow > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6, 0.62, 0.66) * (0.92 + 0.1 * ubNoise(vWorldI.xz * 0.7)), smoothstep(0.3, 0.7, abs(normalize(cross(dFdx(vWorldI), dFdy(vWorldI))).y)) * clamp(uSnow * 1.5 - 0.1, 0.0, 1.0));
      #endif`;

const LIT = `totalEmissiveRadiance += diffuseColor.rgb * (ubStreetLight(vWorldI, vNormI) + ubSirenWash(vWorldI, vNormI) + ubBlastFlash(vWorldI, vNormI));`;

function wallMaterial(country: boolean): MeshLambertMaterial {
  const mat = new MeshLambertMaterial({ color: '#ffffff' });
  if (country) mat.defines = { UB_COUNTRY: '' };
  mat.onBeforeCompile = (shader) => {
    useWorldUniforms(shader);
    boxVertex(shader);
    shader.fragmentShader = after(shader.fragmentShader, '#include <common>', BOX_FRAG_HEAD + FACADE_GLSL);
    shader.fragmentShader = replace(shader.fragmentShader, 'void main() {', `void main() {\n  ${seeThroughCut('vWorldI')}`);
    shader.fragmentShader = replace(
      shader.fragmentShader,
      '#include <color_fragment>',
      `#include <color_fragment>
      vec3 facadeGlow = vec3(0.0);
      diffuseColor.rgb = facade(diffuseColor.rgb, facadeGlow) * ubCloudShade(vWorldI.xz);
      ${SNOWED}`,
    );
    shader.fragmentShader = after(shader.fragmentShader, '#include <emissivemap_fragment>', `totalEmissiveRadiance += facadeGlow;\n${LIT}`);
  };
  mat.customProgramCacheKey = () => 'curbside-island-walls' + (country ? '-country' : '') + seeThroughKey();
  return mat;
}

function roofMaterial(country: boolean): MeshLambertMaterial {
  const mat = new MeshLambertMaterial({ color: '#ffffff' });
  if (country) mat.defines = { UB_COUNTRY: '' };
  mat.onBeforeCompile = (shader) => {
    useWorldUniforms(shader);
    boxVertex(shader);
    // A hip: the ridge's ends come in, and the ends lean back at the same pitch (normal (±1, inset, 0) unscaled).
    shader.vertexShader = after(shader.vertexShader, '#include <beginnormal_vertex>', 'if (abs(objectNormal.x) > 0.5) objectNormal = normalize(vec3(objectNormal.x, 2.0 * aBox.z, 0.0));');
    shader.vertexShader = after(shader.vertexShader, '#include <begin_vertex>', 'if (transformed.y > 0.5) transformed.x *= 1.0 - 2.0 * aBox.z;');
    shader.fragmentShader = after(shader.fragmentShader, '#include <common>', BOX_FRAG_HEAD + ROOF_GLSL);
    shader.fragmentShader = replace(shader.fragmentShader, 'void main() {', `void main() {\n  ${seeThroughCut('vWorldI')}`);
    shader.fragmentShader = replace(
      shader.fragmentShader,
      '#include <color_fragment>',
      `#include <color_fragment>
      diffuseColor.rgb = roof(diffuseColor.rgb) * ubCloudShade(vWorldI.xz);
      ${SNOWED}`,
    );
    shader.fragmentShader = after(shader.fragmentShader, '#include <emissivemap_fragment>', LIT);
  };
  mat.customProgramCacheKey = () => 'curbside-island-roofs' + (country ? '-country' : '') + seeThroughKey();
  return mat;
}

/**
 * Pitched roofs from the prism's local coordinates (x along the ridge, y 0 at the eaves to 1 at the ridge,
 * vLocalN the unbent normal): tin ribs or shingle courses, a ridge cap along the ridge and hips, a light
 * drip edge at the eaves, solar panels on some fronts; a gable end in the walls' siding with a vent.
 */
const ROOF_GLSL = /* glsl */ `
${LOGS_GLSL}
vec3 roof(vec3 wall) {
  float hip = vBox.z;
  bool end_ = abs(vLocalN.x) > 0.5;
  float hm = vLocal.y * vSize.y;
  if (end_ && hip < 0.001) {
    // Gable end: lap siding, an attic vent under the apex, the eave's shade along the top.
    float zm = vLocal.z * vSize.z;
    vec3 c = wall * 0.95 * (1.0 - 0.1 * smoothstep(0.82, 1.0, fract(vWorldI.y / 0.2)));
    #ifdef UB_COUNTRY
    if (fract(vBox.y * 37.0) < 0.45) c = logs(vWorldI.y, vBox.y);
    #endif
    float vent = step(abs(zm), 0.32) * step(abs(hm - vSize.y * 0.5), 0.2);
    c = mix(c, wall * 0.45 * (0.7 + 0.3 * step(0.5, fract(hm / 0.08))), vent);
    float slopeEdge = (0.5 - abs(vLocal.z)) * vSize.z - (vLocal.y * 0.5) * vSize.z;
    return c * (1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.35, slopeEdge)));
  }
  float tin = step(vBox.y, 0.5);
  // Along the eaves on a slope, across on a hip's end; the face's half-width at this height, for the hips' caps.
  float along = end_ ? vLocal.z * vSize.z : vLocal.x * vSize.x;
  float half_ = end_ ? 0.5 * (1.0 - vLocal.y) * vSize.z : (0.5 - hip * vLocal.y) * vSize.x;
  float toEdge = half_ - abs(along);
  vec3 rc = vRoofC * (0.92 + 0.12 * ubNoise(vWorldI.xz * 0.35));
  vec3 c;
  if (tin > 0.5) {
    // Standing seams: a bright rib each 0.45 m, its shadow beside.
    float f = fract(along / 0.45);
    c = rc * (0.9 + 0.16 * step(f, 0.07) - 0.06 * step(0.07, f) * step(f, 0.14));
    c *= 1.0 - 0.06 * ubNoise(vec2(along * 3.0, hm * 0.4));
  } else {
    // Shingle courses 0.3 m up, tabs staggered each course, each tab its own shade.
    float row = floor(hm / 0.3);
    float t = along / 0.9 + row * 0.5;
    float tab = ubHash(vec2(floor(t), row) + vBox.y * 31.0);
    c = rc * (0.86 + 0.16 * tab);
    c *= 1.0 - 0.22 * step(0.84, fract(hm / 0.3)) - 0.15 * step(fract(t), 0.035);
  }
  // Ridge and hip caps, the drip edge.
  float cap = max(step((1.0 - vLocal.y) * vSize.y, 0.1), hip > 0.001 ? step(toEdge, 0.14) : 0.0);
  c = mix(c, vRoofC * 0.72, cap);
  // The drip edge along the eaves, and up a gable's rakes.
  c = mix(c, vec3(0.9, 0.89, 0.85), max(step(hm, 0.07), hip > 0.001 ? 0.0 : step(toEdge, 0.08)));
  // Solar panels on some fronts: a dark grid in a bright frame.
  if (vBox.w > 0.5 && !end_ && vLocalN.z > 0.0) {
    // A rectangle as wide as fits under its top edge (a hip's face narrows toward the ridge).
    float pw = (0.5 - hip * 0.78) * vSize.x * 0.82 - 0.2;
    float inPanel = step(abs(along), pw) * step(0.22, vLocal.y) * step(vLocal.y, 0.78);
    float frameP = inPanel * (1.0 - step(abs(along), pw - 0.06) * step(0.235, vLocal.y) * step(vLocal.y, 0.765));
    float cells = max(step(fract(along / 1.0), 0.03), step(fract(vLocal.y * vSize.y / 0.55), 0.06));
    vec3 panel = mix(vec3(0.06, 0.09, 0.2), uSkyTint * 0.35, 0.25) * (1.0 - 0.4 * cells);
    c = mix(c, mix(panel, vec3(0.75), frameP), inPanel);
  }
  return c;
}
`;

function signMaterial(atlas: CanvasTexture, rows: number): MeshLambertMaterial {
  const mat = new MeshLambertMaterial({ color: '#ffffff' });
  mat.onBeforeCompile = (shader) => {
    useWorldUniforms(shader);
    shader.uniforms.uAtlas = { value: atlas };
    boxVertex(shader, 'attribute float aSignRow;\nattribute vec3 aNeon;\nvarying float vSignRow;\nvarying vec3 vNeon;');
    shader.vertexShader = after(shader.vertexShader, '#include <project_vertex>', 'vSignRow = aSignRow; vNeon = aNeon;');
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <common>',
      `${BOX_FRAG_HEAD}
      uniform sampler2D uAtlas;
      varying float vSignRow;
      varying vec3 vNeon;
      const float SIGN_ROWS = ${rows}.0;`,
    );
    shader.fragmentShader = replace(shader.fragmentShader, 'void main() {', `void main() {\n  ${seeThroughCut('vWorldI')}`);
    shader.fragmentShader = replace(
      shader.fragmentShader,
      '#include <color_fragment>',
      `#include <color_fragment>
      float signText = 0.0;
      if (vLocalN.y > 0.5) {
        // The top face: text runs along +x, its top toward local −z.
        float u = vLocal.x + 0.5;
        float v = 0.5 - vLocal.z;
        // Fit the name's row (${ATLAS_W} × ${ROW_PX} px) into the board, keeping its shape.
        float aspect = vSize.x / vSize.z;
        float rowAspect = ${ATLAS_W}.0 / ${ROW_PX}.0;
        vec2 uv = vec2(u, v);
        if (aspect < rowAspect) uv.y = (v - 0.5) * rowAspect / aspect + 0.5;
        else uv.x = (u - 0.5) * aspect / rowAspect + 0.5;
        if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
          signText = texture(uAtlas, vec2(uv.x, 1.0 - (vSignRow + 1.0 - uv.y) / SIGN_ROWS)).a;
        }
        float border = 1.0 - step(0.12, min(min(u, 1.0 - u) * vSize.x, min(v, 1.0 - v) * vSize.z));
        signText = max(signText, border * 0.85);
      }
      // By day a painted board (cream, the name in its colour); by night a dark one, the name in neon.
      vec3 neon = vNeon;
      vec3 board = mix(vec3(0.86, 0.82, 0.72), vec3(0.05, 0.05, 0.07), uNight);
      vec3 ink = mix(neon * 0.8, mix(neon, vec3(1.0), 0.35), uNight);
      diffuseColor.rgb = mix(board, ink, signText);`,
    );
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <emissivemap_fragment>',
      `float flick = 1.0 - step(0.985, fract(sin(floor(uTime * 9.0) + vSignRow * 7.1) * 43758.5)) * 0.7;
      totalEmissiveRadiance += vNeon * signText * (0.25 + 2.6 * uNight) * flick;
      ${LIT}`,
    );
  };
  mat.customProgramCacheKey = () => 'curbside-island-signs' + seeThroughKey();
  return mat;
}

/**
 * Facades by kind, from the box's local coordinates (vLocal: x and z in
 * ±0.5, y 0..1; vSize: metres). The front is local +z.
 */
const FACADE_GLSL = /* glsl */ `
${LOGS_GLSL}
float winHash(vec2 p) { return ubHash(p + floor(vBox.y * 997.0)); }

/** A window pane at facade coords (u across, v up, m): 1 inside, frame darkens the edge. */
float pane(float u, float v, float cu, float cv, float hw, float hh) {
  return step(abs(u - cu), hw) * step(abs(v - cv), hh);
}

// A facade's windows, gathered by addWindow: the glass, its frame, sill and glazing bars, the shutters,
// and where in its pane the fragment is (−1..1 across and up).
float gGlass;
float gFrame;
float gShut;
vec2 gLocal;

void addWindow(float u, float v, float cu, float cv, float hw, float hh, float bars, float shutters) {
  float du = u - cu;
  float dv = v - cv;
  float inner = step(abs(du), hw) * step(abs(dv), hh);
  float outer = step(abs(du), hw + 0.08) * step(abs(dv), hh + 0.08);
  float sill = step(abs(du), hw + 0.16) * step(abs(dv + hh + 0.13), 0.05);
  float bar = inner * bars * max(step(abs(du), 0.03), step(abs(dv), 0.03));
  gGlass = max(gGlass, inner - bar);
  gFrame = max(gFrame, max(max(outer - inner, sill), bar));
  gShut = max(gShut, shutters * step(abs(abs(du) - hw - 0.3), 0.2) * step(abs(dv), hh + 0.08));
  if (inner > 0.5) gLocal = vec2(du / hw, dv / hh);
}

/** One of five Keys colours (teal, navy, green, coral, yellow), or the roof's, by hash. */
vec3 accent(float hsh) {
  #ifdef UB_COUNTRY
  // A mountain town's: barn red, forest green, navy, mustard, or the roof's.
  if (hsh < 0.22) return vec3(0.5, 0.14, 0.1);
  if (hsh < 0.42) return vec3(0.14, 0.26, 0.17);
  if (hsh < 0.58) return vec3(0.13, 0.17, 0.28);
  if (hsh < 0.7) return vec3(0.7, 0.52, 0.18);
  return vRoofC * 0.85;
  #endif
  if (hsh < 0.18) return vec3(0.1, 0.42, 0.45);
  if (hsh < 0.34) return vec3(0.14, 0.2, 0.36);
  if (hsh < 0.5) return vec3(0.17, 0.33, 0.22);
  if (hsh < 0.64) return vec3(0.85, 0.42, 0.35);
  if (hsh < 0.74) return vec3(0.95, 0.78, 0.3);
  return vRoofC * 0.85;
}

/** Rooftop units (louvred sides, a fan from above), vent pipes and skylights. */
vec3 rooftopUnit(vec3 n, float v) {
  vec3 metal = vec3(0.7, 0.72, 0.74) * (0.94 + 0.06 * ubNoise(vWorldI.xz * 2.0));
  if (vSize.x < 0.5) return metal * (n.y > 0.5 ? 0.25 : 0.62);
  if (n.y < -0.5) return metal * 0.5;
  vec2 p = vLocal.xz * vSize.xz;
  if (vBox.x > 10.5) {
    // Skylight: glass in an aluminium frame.
    if (n.y < 0.5) return metal * 0.85;
    float inner = step(abs(p.x), vSize.x * 0.5 - 0.1) * step(abs(p.y), vSize.z * 0.5 - 0.1);
    vec3 glass = mix(vec3(0.12, 0.17, 0.22), uSkyTint * 0.7, 0.45 - 0.2 * vLocal.x);
    return mix(metal, glass, inner);
  }
  if (n.y > 0.5) {
    // The fan in its grille, turning.
    vec2 f = p - vec2(vSize.x * 0.15, 0.0);
    float r = length(f);
    float blade = step(0.5, fract(atan(f.y, f.x) / 6.2832 * 3.0 + uTime * (1.5 + vBox.y)));
    vec3 c = mix(metal, vec3(0.1) + 0.1 * blade, step(r, 0.38));
    c = mix(c, metal * 0.6, step(abs(r - 0.4), 0.03));
    return c * (1.0 - 0.15 * step(fract(p.y / 0.12), 0.3) * step(0.45, r) * step(p.x, -0.15));
  }
  return metal * (0.78 + 0.22 * step(0.4, fract(v / 0.07))) * (0.85 + 0.15 * step(0.1, v));
}

vec3 facade(vec3 wall, inout vec3 glow) {
  float kind = vBox.x;
  vec3 n = vLocalN;
  float h = vLocal.y * vSize.y;
  if (kind > 12.5) {
    // Stone (a chimney): rough courses, a dark flue on top.
    vec2 q = vec2((abs(n.x) > 0.5 ? vLocal.z * vSize.z : vLocal.x * vSize.x), h);
    float row = floor(q.y / 0.32);
    float st = ubHash(vec2(floor(q.x / 0.42 + row * 0.5), row));
    vec3 c = wall * (0.78 + 0.3 * st);
    c *= 1.0 - 0.35 * max(step(0.86, fract(q.y / 0.32)), step(fract(q.x / 0.42 + row * 0.5), 0.07));
    if (n.y > 0.5) c = mix(c, vec3(0.05), step(length(vLocal.xz * vSize.xz), 0.25));
    return c;
  }
  if (kind > 11.5) {
    // A false front: planks up the face, a cornice along the top, trim at the ends; plain boards behind.
    if (abs(n.y) > 0.5) return wall * 0.8;
    float width = abs(n.z) > 0.5 ? vSize.x : vSize.z;
    float u = vLocal.x * width;
    vec3 c = wall * (0.9 + 0.1 * ubHash(vec2(floor(u / 0.3), 2.0))) * (1.0 - 0.18 * step(fract(u / 0.3), 0.06));
    if (n.z < 0.5) return c * 0.8;
    c = mix(c, vec3(0.93, 0.9, 0.84), max(step(vSize.y - 0.28, h), step(width * 0.5 - 0.16, abs(u))));
    return c * (1.0 - 0.3 * step(abs(h - vSize.y + 0.33), 0.04));
  }
  if (kind > 9.5) return rooftopUnit(n, h);
  // Roof tops (flat roofs).
  if (n.y > 0.5) {
    if (kind > 5.5 && kind < 6.5) return wall * (0.85 + 0.15 * step(0.5, fract(vLocal.x * vSize.x / 0.3 + 0.5)));
    float edge = min(0.5 - abs(vLocal.x), 0.5 - abs(vLocal.z)) * min(vSize.x, vSize.z);
    if (kind > 2.5 && kind < 3.5) {
      // A trailer's tin top: light, ribbed across, the edges rolled.
      vec3 t = mix(vRoofC, vec3(0.86, 0.87, 0.88), 0.6) * (0.9 + 0.1 * step(0.5, fract(vLocal.z * vSize.z / 0.6)));
      return t * mix(0.8, 1.0, smoothstep(0.0, 0.3, edge));
    }
    // A pale membrane with seams and patches, the parapet's coping in the walls' paint, its shadow inside.
    vec3 r = mix(vRoofC, vec3(0.8, 0.8, 0.78), 0.4) * (0.9 + 0.1 * ubNoise(vWorldI.xz * 0.7));
    r *= 1.0 - 0.07 * step(fract(vLocal.z * vSize.z / 1.5), 0.04);
    r *= 1.0 - 0.08 * step(0.86, ubHash(floor(vWorldI.xz / 2.3) + 7.0));
    r *= mix(0.72, 1.0, smoothstep(0.3, 0.75, edge));
    if (kind > 8.5) {
      // The hospital's helipad: a dark pad, a white ring and H.
      vec2 p = vec2(vLocal.x * vSize.x, vLocal.z * vSize.z + vSize.z * 0.18);
      float rr = length(p);
      float hx = abs(p.x);
      float hz = abs(p.y);
      float mark = max(step(abs(rr - 3.0), 0.16), max(step(abs(hx - 0.75), 0.17) * step(hz, 1.2), step(hx, 0.75) * step(hz, 0.15)));
      r = mix(r, mix(vec3(0.24, 0.26, 0.28), vec3(0.95), mark), step(rr, 3.4));
    }
    return mix(r, wall * 1.05, step(edge, 0.3));
  }
  if (n.y < -0.5) return wall * 0.5;
  // Facade coordinates: u across the face (m from its middle), v up (m).
  bool front = n.z > 0.5;
  bool back = n.z < -0.5;
  float width = abs(n.z) > 0.5 ? vSize.x : vSize.z;
  float u = (abs(n.z) > 0.5 ? vLocal.x * sign(n.z) : -vLocal.z * sign(n.x)) * width;
  float v = h;
  vec3 c = wall * (0.94 + 0.06 * ubNoise(vWorldI.xz * 1.3 + vWorldI.y));
  float night = uNight;

  if (kind > 5.5 && kind < 6.5) {
    // Wood: planks across a deck (along local z), weathered.
    float plank = fract(vLocal.z * vSize.z / 0.32);
    return wall * (0.82 + 0.18 * ubHash(vec2(floor(vLocal.z * vSize.z / 0.32), 3.0))) * (0.85 + 0.15 * step(0.1, plank));
  }

  gGlass = 0.0;
  gFrame = 0.0;
  gShut = 0.0;
  gLocal = vec2(0.0);
  float glass = 0.0;
  float door = 0.0;
  float idx = 0.0;
  float seed = vBox.y;
  // Trim: off-white, or the roof's colour on a white house.
  vec3 trim = dot(wall, vec3(0.333)) > 0.92 ? min(vRoofC * 1.15, vec3(1.0)) : vec3(0.95, 0.94, 0.9);
  vec3 doorC = accent(fract(seed * 23.7));
  float shutters = 0.0;
  float half_ = width * 0.5;

  if (kind < 0.5) {
    // House: siding (lap boards, board and batten, or shingles), corner boards, a frieze under the eaves,
    // lattice over the crawl space; a door in the middle of the front, shuttered windows either side, windows round the sides.
    float sid = fract(seed * 37.0);
    #ifdef UB_COUNTRY
    // Half the houses are log cabins; the rest board and batten or shingles below.
    if (sid < 0.45) c = logs(vWorldI.y, seed);
    else if (sid < 0.6) sid = 0.7;
    if (sid < 0.45) {} else
    #endif
    if (sid < 0.6) {
      float f = fract(v / 0.2);
      c *= (0.96 + 0.04 * f) * (1.0 - 0.13 * smoothstep(0.8, 1.0, f));
    } else if (sid < 0.85) {
      float b = abs(fract(u / 0.6) - 0.5) * 0.6;
      c *= 1.0 + 0.07 * step(b, 0.035) - 0.08 * step(0.035, b) * step(b, 0.06);
    } else {
      float row = floor(v / 0.24);
      float t = u / 0.22 + row * 0.5;
      c *= (0.92 + 0.08 * ubHash(vec2(floor(t), row))) * (1.0 - 0.12 * step(0.85, fract(v / 0.24)) - 0.08 * step(fract(t), 0.06));
    }
    shutters = step(fract(seed * 11.3), 0.55);
    c *= 1.0 - 0.18 * smoothstep(vSize.y - 0.7, vSize.y - 0.2, v);
    c = mix(c, trim, max(step(half_ - 0.14, abs(u)), step(vSize.y - 0.2, v)));
    if (v < 0.45) {
      #ifdef UB_COUNTRY
      // A fieldstone footing.
      float st = ubHash(floor(vec2(u / 0.5 + step(0.22, v) * 0.5, v / 0.22)));
      c = vec3(0.5, 0.49, 0.46) * (0.75 + 0.35 * st) * (1.0 - 0.3 * step(fract(v / 0.22), 0.12));
      #else
      float lat = max(step(fract((u + v) / 0.2), 0.25), step(fract((u - v) / 0.2), 0.25));
      c = mix(vec3(0.07, 0.07, 0.07), trim * 0.8, max(lat, step(0.38, v)));
      #endif
    }
    if (front) {
      door = pane(u, v, 0.0, 1.1, 0.48, 1.05);
      gFrame = pane(u, v, 0.0, 1.15, 0.58, 1.15) - door;
      addWindow(u, v, -width * 0.28, 1.6, 0.55, 0.55, 1.0, shutters);
      addWindow(u, v, width * 0.28, 1.6, 0.55, 0.55, 1.0, shutters);
      idx = step(0.0, u);
    } else {
      float cell = floor(u / 3.0 + 0.5);
      if (abs(u) < half_ - 1.0) addWindow(fract(u / 3.0 + 0.5) * 3.0 - 1.5, v, 0.0, 1.6, 0.42, 0.5, 1.0, 0.0);
      idx = cell + (back ? 10.0 : 20.0) + n.x * 5.0;
    }
  } else if (kind < 1.5 || (kind > 3.5 && kind < 4.5)) {
    // Shop / boathouse: stucco, a cornice; a glass front between pillars, a door, a band for the awning.
    #ifdef UB_COUNTRY
    // Board and batten, not stucco.
    float bb = abs(fract(u / 0.5) - 0.5) * 0.5;
    c *= (0.92 + 0.08 * ubHash(vec2(floor(u / 0.5), 4.0))) * (1.0 + 0.06 * step(bb, 0.03) - 0.08 * step(0.03, bb) * step(bb, 0.05));
    #else
    c *= 0.95 + 0.08 * ubNoise(vec2(u, v) * 5.0);
    #endif
    c = mix(c, trim, step(vSize.y - 0.4, v));
    c *= 1.0 - 0.2 * step(abs(v - vSize.y + 0.44), 0.04);
    if (front) {
      float bay = fract(u / 3.2 + 0.5);
      glass = step(0.07, bay) * step(bay, 0.93) * step(0.35, v) * step(v, 2.8) * step(abs(u), half_ - 0.5);
      // Glazing bars across the shopfront.
      glass *= 1.0 - step(abs(v - 2.2), 0.03);
      door = pane(u, v, 0.0, 1.15, 0.75, 1.15);
      float awning = step(2.9, v) * step(v, 3.3) * step(abs(u), half_ - 0.3);
      c = mix(c, mix(vRoofC, vec3(0.95), step(0.5, fract(u / 0.9))) * (1.0 - 0.25 * step(3.22, v)), awning);
      if (kind > 3.5) {
        // The boathouse's big door for the boats, ribbed.
        door = pane(u, v, 0.0, 1.8, 2.2, 1.8);
        glass = 0.0;
        doorC = wall * (0.75 + 0.1 * step(0.5, fract(v / 0.3)));
      }
    } else if (back) {
      // A steel back door.
      door = pane(u, v, half_ * 0.45, 1.05, 0.5, 1.05);
      doorC = vec3(0.45, 0.47, 0.5);
    } else {
      if (abs(u) < half_ - 1.5) addWindow(fract(u / 4.0 + 0.5) * 4.0 - 2.0, v, 0.0, 1.9, 0.45, 0.5, 1.0, 0.0);
      idx = floor(u / 4.0) + 30.0;
    }
  } else if (kind < 2.5) {
    // Motel: stucco, two floors of doors and windows along the front, a walkway with a railing between.
    c *= 0.95 + 0.08 * ubNoise(vec2(u, v) * 5.0);
    float floor_ = step(3.3, v);
    float lv = v - floor_ * 3.3;
    float bay = fract(u / 3.6 + 0.5) * 3.6 - 1.8;
    doorC = accent(fract(seed * 23.7 + 0.3));
    if (front) {
      if (abs(u) < half_ - 0.8) {
        door = pane(bay, lv, -0.9, 1.0, 0.45, 1.0);
        addWindow(bay, lv, 0.6, 1.5, 0.55, 0.45, 0.0, 0.0);
      }
      idx = floor(u / 3.6 + 0.5) + floor_ * 40.0;
      c = mix(c, vec3(0.85), step(abs(v - 3.25), 0.12));
      // The upper walkway's railing: a top rail and balusters.
      float rail = max(step(abs(v - 4.2), 0.04), step(fract(u / 0.16), 0.22) * step(3.37, v) * step(v, 4.2));
      c = mix(c, trim, rail);
      door *= 1.0 - rail;
      gGlass *= 1.0 - rail;
      gFrame *= 1.0 - rail;
    } else {
      if (back) addWindow(bay, lv, 0.0, 1.65, 0.55, 0.42, 1.0, 0.0);
      idx = floor(u / 3.6 + 0.5) + floor_ * 40.0 + 80.0;
    }
  } else if ((kind > 6.5 && kind < 7.5) || kind > 8.5) {
    // Police station / hospital: white panels, a band round it (blue / red), glass double doors in the middle of the front, a row of windows.
    c *= 1.0 - 0.06 * step(fract(v / 1.4), 0.03) - 0.05 * step(fract(u / 2.4), 0.02);
    float band = step(abs(v - 3.35), 0.22);
    c = mix(c, kind > 8.5 ? vec3(0.72, 0.08, 0.1) : vec3(0.1, 0.22, 0.55), band);
    trim = vec3(0.32, 0.34, 0.37);
    if (front) {
      glass = pane(u, v, 0.0, 1.2, 1.1, 1.2) * (1.0 - step(abs(u), 0.03));
      if (abs(u) > 1.9 && abs(u) < half_ - 0.9) addWindow(fract(u / 3.0 + 0.5) * 3.0 - 1.5, v, 0.0, 1.6, 1.2, 0.55, 0.0, 0.0);
      idx = floor(u / 3.0 + 0.5) + 50.0;
    } else {
      if (!back && abs(u) < half_ - 1.0) addWindow(fract(u / 3.0 + 0.5) * 3.0 - 1.5, v, 0.0, 1.7, 1.0, 0.45, 0.0, 0.0);
      idx = floor(u / 3.0 + 0.5) + 60.0 + n.x * 5.0;
    }
  } else if (kind < 3.5) {
    // Trailer: corrugated sides, a stripe, small windows in aluminium frames, a door.
    c *= 0.94 + 0.06 * step(0.5, fract(u / 0.12));
    c = mix(c, vRoofC, step(abs(v - 1.6), 0.18) * 0.9);
    trim = vec3(0.78, 0.8, 0.82);
    doorC = c * 0.8;
    if (abs(n.x) > 0.5) {
      addWindow(fract(u / 3.5 + 0.5) * 3.5 - 1.75, v, 0.0, 1.55, 0.6, 0.35, 0.0, 0.0);
      door = pane(u, v, 0.0, 1.0, 0.4, 1.0) * step(0.0, n.x);
      idx = floor(u / 3.5 + 0.5) + n.x * 7.0;
    } else if (front) {
      addWindow(u, v, 0.0, 1.55, 0.6, 0.4, 0.0, 0.0);
    }
  }
  // Skirting at the foot (the houses have their lattice).
  if (kind > 0.5) c *= 1.0 - 0.18 * (1.0 - smoothstep(0.25, 0.35, v));

  // Window frames and shutters (louvred), then the doors: a coloured panel in a frame, with a knob.
  c = mix(c, trim, gFrame);
  c = mix(c, accent(fract(seed * 5.1 + 0.6)) * (0.85 + 0.15 * step(0.5, fract(v / 0.09))), gShut * (1.0 - gFrame));
  float doorIn = door * (1.0 - glass);
  c = mix(c, doorC * (0.92 + 0.08 * step(0.5, fract(v / 0.7))), doorIn);
  // Windows: glass reflecting the sky by day (brighter up the pane, a glint across), blinds in some;
  // at night lit warm or TV blue, curtains drawn to the sides, or dark.
  float wid = winHash(vec2(idx, kind));
  float lit = step(wid, 0.25 + 0.5 * (1.0 - uLate));
  float up = gLocal.y * 0.5 + 0.5;
  vec3 pane_ = mix(vec3(0.1, 0.14, 0.19), uSkyTint * 0.75, (0.2 + 0.35 * up) * (1.0 - night));
  pane_ += step(fract((u * 0.6 + v * 0.9) / 2.3), 0.09) * 0.16 * (1.0 - night);
  float blind = step(winHash(vec2(idx, kind + 3.0)), 0.35) * step(1.0 - 0.7 * winHash(vec2(idx, 5.0)), up) * gGlass;
  vec3 slats = vec3(0.84, 0.8, 0.72) * (0.85 + 0.15 * step(0.5, fract(v / 0.06)));
  c = mix(c, pane_, max(gGlass, glass));
  c = mix(c, slats * mix(1.0, 0.25, night), blind);
  vec3 lamp = winHash(vec2(idx, kind + 7.0)) > 0.82 ? vec3(0.45, 0.62, 1.0) : mix(vec3(1.0, 0.68, 0.34), vec3(1.0, 0.85, 0.6), winHash(vec2(idx, 11.0)));
  float curtain = step(winHash(vec2(idx, 13.0)), 0.6) * step(0.55, abs(gLocal.x));
  glow += gGlass * lit * lamp * night * 0.9 * (1.0 - 0.6 * curtain) * mix(1.0, 0.55 + 0.45 * step(0.5, fract(v / 0.06)), blind);
  // Shopfronts glow bright at night, cooler.
  glow += glass * vec3(0.9, 0.95, 1.0) * (0.15 + 0.85 * night) * 0.5 * (0.6 + 0.4 * winHash(vec2(floor(u / 3.2), 9.0)));
  return c;
}
`;

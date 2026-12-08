/**
 * Low Key's buildings and waterfront, instanced: every box (walls, piers,
 * boats) is one draw, the gable roofs one, the shop signs one, the
 * lighthouse one. Facades are painted in the shader from each box's local
 * coordinates: doors and windows on the houses, glass shopfronts, the
 * motel's two floors of doors, plank decks; windows light up at night and
 * the signs turn to neon. Same lighting as the city's (lamps, sirens,
 * blasts, the see-through cut in the tilted view).
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  Matrix4,
  Mesh,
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

/** Facade kinds (aBox.x). */
const KIND: Record<LotKind | 'wood' | 'hull' | 'cabin', number> = { house: 0, shop: 1, motel: 2, trailer: 3, boathouse: 4, lighthouse: 5, wood: 6, hull: 7, cabin: 8 };
const ROW_PX = 112;
const ATLAS_W = 512;

export interface IslandBuildings {
  root: Object3D;
  /** Night glows: lamps on the piers' ends pooling on the water, the lighthouse's beam. */
  drawGlows(g: GlowSprites, view: Rect): void;
}

export function createIslandBuildings(island: LowKeyIsland): IslandBuildings {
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

  // --- Boxes: walls, pier decks and posts, hulls and cabins ---
  type Box = { x: number; y: number; z: number; rot: number; w: number; h: number; d: number; kind: number; seed: number; wall: string; roof: string; tilt?: number };
  const boxes: Box[] = [];
  const gables: Box[] = [];
  const signs: Array<Box & { row: number; neon: string }> = [];
  for (const l of island.lots) {
    if (l.kind === 'lighthouse') continue;
    const wall = WALLS[l.wall];
    const roof = ROOFS[l.roof];
    boxes.push({ x: l.x, y: 0, z: l.z, rot: l.rot, w: l.w, h: l.h, d: l.d, kind: KIND[l.kind], seed: l.seed, wall, roof });
    if (l.kind === 'house') gables.push({ x: l.x, y: l.h, z: l.z, rot: l.rot, w: l.w + 0.7, h: 1.6 + l.seed * 1.0, d: l.d + 0.7, kind: 0, seed: l.seed, wall, roof });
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
    // Deck: from 1 m inland out to its length, 0.7 m over the water.
    const mid = (p.length - 1) / 2;
    boxes.push({ x: p.x + fx * mid, y: 0.45, z: p.z + fz * mid, rot: p.rot, w: p.width, h: 0.3, d: p.length + 1, kind: KIND.wood, seed: 0.3, wall: '#9a7656', roof: '#9a7656' });
    for (let a = 3; a < p.length; a += 4) {
      for (const side of [-1, 1]) {
        const ox = Math.cos(p.rot) * side * (p.width / 2 - 0.1);
        const oz = -Math.sin(p.rot) * side * (p.width / 2 - 0.1);
        boxes.push({ x: p.x + fx * a + ox, y: -0.6, z: p.z + fz * a + oz, rot: p.rot, w: 0.28, h: 1.7, d: 0.28, kind: KIND.wood, seed: 0.7, wall: '#6e5440', roof: '#6e5440' });
      }
    }
  }
  for (const b of island.boats) {
    const paint = WALLS[b.paint];
    boxes.push({ x: b.x, y: -0.3, z: b.z, rot: b.rot, w: 2.5, h: 1.2, d: b.length, kind: KIND.hull, seed: (b.paint * 0.137) % 1, wall: '#f4f4f0', roof: paint });
    const fx = Math.sin(b.rot), fz = Math.cos(b.rot);
    boxes.push({ x: b.x - fx * b.length * 0.1, y: 0.9, z: b.z - fz * b.length * 0.1, rot: b.rot, w: 1.9, h: 1.0, d: b.length * 0.38, kind: KIND.cabin, seed: 0.5, wall: '#eef0f2', roof: '#d8dde2' });
  }

  const box = new BoxGeometry(1, 1, 1);
  box.translate(0, 0.5, 0);
  const walls = instanced(box, boxes, wallMaterial());
  walls.castShadow = walls.receiveShadow = true;
  walls.name = 'island-walls';
  root.add(walls);

  const roofs = instanced(gableGeometry(), gables, roofMaterial());
  roofs.castShadow = roofs.receiveShadow = true;
  roofs.name = 'island-roofs';
  root.add(roofs);

  if (signs.length > 0) {
    const signMesh = instanced(box, signs, signMaterial(signAtlas()));
    const rows = new Float32Array(signs.length);
    const neon = new Float32Array(signs.length * 3);
    signs.forEach((s, i) => {
      rows[i] = s.row;
      col.set(s.neon);
      neon.set([col.r, col.g, col.b], i * 3);
    });
    signMesh.geometry.setAttribute('aSignRow', new InstancedBufferAttribute(rows, 1));
    signMesh.geometry.setAttribute('aNeon', new InstancedBufferAttribute(neon, 3));
    signMesh.castShadow = true;
    signMesh.name = 'island-signs';
    root.add(signMesh);
  }

  // The lighthouse: a striped tower, a lantern room.
  const lighthouse = island.lots.find((l) => l.kind === 'lighthouse');
  let beam: { x: number; z: number; y: number } | null = null;
  if (lighthouse) {
    const tower = new Mesh(new CylinderGeometry(1.9, 2.8, lighthouse.h, 16, 1), lighthouseMaterial(lighthouse.h));
    tower.position.set(lighthouse.x, lighthouse.h / 2, lighthouse.z);
    tower.castShadow = tower.receiveShadow = true;
    tower.name = 'island-lighthouse';
    root.add(tower);
    beam = { x: lighthouse.x, z: lighthouse.z, y: lighthouse.h + 0.6 };
  }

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
      meta.set([b.kind, b.seed, 0, 0], i * 4);
    });
    g.setAttribute('aBox', new InstancedBufferAttribute(meta, 4));
    g.setAttribute('aRoof', new InstancedBufferAttribute(roof, 3));
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    return mesh;
  }
}

/** A gable roof's prism: ridge along local x at y = 1, eaves at z = ±0.5, y = 0. */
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
function signAtlas(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ROW_PX * SIGNS.length;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  SIGNS.forEach((s, i) => {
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
    vLocal = position;
    vLocalN = normal;
    vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    vWorldI = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
    vNormI = normalize(mat3(modelMatrix * instanceMatrix) * normal);`,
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

const LIT = `totalEmissiveRadiance += diffuseColor.rgb * (ubStreetLight(vWorldI, vNormI) + ubSirenWash(vWorldI, vNormI) + ubBlastFlash(vWorldI, vNormI));`;

function wallMaterial(): MeshLambertMaterial {
  const mat = new MeshLambertMaterial({ color: '#ffffff' });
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
      diffuseColor.rgb = facade(diffuseColor.rgb, facadeGlow) * ubCloudShade(vWorldI.xz);`,
    );
    shader.fragmentShader = after(shader.fragmentShader, '#include <emissivemap_fragment>', `totalEmissiveRadiance += facadeGlow;\n${LIT}`);
  };
  mat.customProgramCacheKey = () => 'curbside-island-walls' + seeThroughKey();
  return mat;
}

function roofMaterial(): MeshLambertMaterial {
  const mat = new MeshLambertMaterial({ color: '#ffffff' });
  mat.onBeforeCompile = (shader) => {
    useWorldUniforms(shader);
    boxVertex(shader);
    shader.fragmentShader = after(shader.fragmentShader, '#include <common>', BOX_FRAG_HEAD);
    shader.fragmentShader = replace(shader.fragmentShader, 'void main() {', `void main() {\n  ${seeThroughCut('vWorldI')}`);
    shader.fragmentShader = replace(
      shader.fragmentShader,
      '#include <color_fragment>',
      `#include <color_fragment>
      // Gable ends take the walls' paint; the slopes the roof's, in tin ribs or shingle courses.
      bool end_ = abs(vLocalN.x) > 0.5;
      vec3 rc = vRoofC;
      float ribs = vBox.y < 0.5
        ? 0.9 + 0.1 * step(0.5, fract(vLocal.x * vSize.x / 0.45))
        : 0.9 + 0.12 * step(0.82, fract(vLocal.y * vSize.y / 0.32)) + 0.05 * ubHash(floor(vWorldI.xz * 3.0));
      diffuseColor.rgb = end_ ? diffuseColor.rgb * 0.92 : rc * ribs;
      diffuseColor.rgb *= ubCloudShade(vWorldI.xz);`,
    );
    shader.fragmentShader = after(shader.fragmentShader, '#include <emissivemap_fragment>', LIT);
  };
  mat.customProgramCacheKey = () => 'curbside-island-roofs' + seeThroughKey();
  return mat;
}

function signMaterial(atlas: CanvasTexture): MeshLambertMaterial {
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
      const float SIGN_ROWS = ${SIGNS.length}.0;`,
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

function lighthouseMaterial(towerH: number): MeshLambertMaterial {
  const mat = new MeshLambertMaterial({ color: '#ffffff' });
  mat.onBeforeCompile = (shader) => {
    useWorldUniforms(shader);
    shader.vertexShader = after(shader.vertexShader, '#include <common>', 'varying vec3 vLH;\nvarying vec3 vLHW;\nvarying vec3 vLHN;');
    shader.vertexShader = after(shader.vertexShader, '#include <project_vertex>', 'vLH = position;\nvLHW = (modelMatrix * vec4(position, 1.0)).xyz;\nvLHN = normalize(mat3(modelMatrix) * normal);');
    shader.uniforms.uTowerH = { value: towerH };
    shader.fragmentShader = after(shader.fragmentShader, '#include <common>', `uniform float uTowerH;\nvarying vec3 vLH;\nvarying vec3 vLHW;\nvarying vec3 vLHN;\n${UB_COMMON}\n${UB_STREET_LIGHT}\n${UB_SEE_THROUGH}`);
    shader.fragmentShader = replace(shader.fragmentShader, 'void main() {', `void main() {\n  ${seeThroughCut('vLHW')}`);
    shader.fragmentShader = replace(
      shader.fragmentShader,
      '#include <color_fragment>',
      `float hgt = vLHW.y;
      float stripe = step(0.5, fract(hgt / 4.4));
      diffuseColor.rgb = mix(vec3(0.92, 0.92, 0.9), vec3(0.75, 0.12, 0.1), stripe);
      // The lantern room: a band of glass at the top.
      float lantern = smoothstep(-0.4, 0.0, vLH.y - (uTowerH * 0.5 - 2.2));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.14, 0.16), lantern);`,
    );
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <emissivemap_fragment>',
      `totalEmissiveRadiance += vec3(1.0, 0.92, 0.7) * lantern * (0.15 + 2.5 * uNight) + diffuseColor.rgb * ubStreetLight(vLHW, vLHN);`,
    );
  };
  mat.customProgramCacheKey = () => 'curbside-island-lighthouse' + seeThroughKey();
  return mat;
}

/**
 * Facades by kind, from the box's local coordinates (vLocal: x and z in
 * ±0.5, y 0..1; vSize: metres). The front is local +z.
 */
const FACADE_GLSL = /* glsl */ `
float winHash(vec2 p) { return ubHash(p + floor(vBox.y * 997.0)); }

/** A window pane at facade coords (u across, v up, m): 1 inside, frame darkens the edge. */
float pane(float u, float v, float cu, float cv, float hw, float hh) {
  return step(abs(u - cu), hw) * step(abs(v - cv), hh);
}

vec3 facade(vec3 wall, inout vec3 glow) {
  float kind = vBox.x;
  vec3 n = vLocalN;
  float h = vLocal.y * vSize.y;
  // Roof tops (flat roofs): the roof's colour, with a parapet line.
  if (n.y > 0.5) {
    if (kind > 5.5) return wall * (0.85 + 0.15 * step(0.5, fract(vLocal.x * vSize.x / 0.3 + 0.5)));
    float edge = min(0.5 - abs(vLocal.x), 0.5 - abs(vLocal.z)) * min(vSize.x, vSize.z);
    vec3 r = vRoofC * (0.85 + 0.1 * ubNoise(vWorldI.xz * 0.7));
    // Rooftop units on the bigger roofs.
    return mix(r * 0.8, r, smoothstep(0.25, 0.4, edge));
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
  if (kind > 6.5 && kind < 7.5) {
    // Hull: white with a painted stripe, darker below the waterline.
    float stripe = step(abs(v - 0.95), 0.12);
    vec3 hull = mix(wall, vRoofC, stripe);
    return mix(hull * 0.45, hull, step(0.32, v));
  }
  if (kind > 7.5) {
    // Cabin: windows all round.
    float win = step(abs(v - 0.6), 0.22) * step(0.2, fract(u / 1.1));
    return mix(wall, vec3(0.1, 0.16, 0.22), win);
  }

  // Skirting at the foot.
  c *= 1.0 - 0.18 * (1.0 - smoothstep(0.25, 0.35, v));
  float winMask = 0.0;
  float glass = 0.0;
  float door = 0.0;
  float idx = 0.0;

  if (kind < 0.5) {
    // House: a door in the middle of the front, windows either side; windows round the sides.
    if (front) {
      door = pane(u, v, 0.0, 1.05, 0.5, 1.05);
      winMask = max(pane(u, v, -width * 0.28, 1.55, 0.6, 0.55), pane(u, v, width * 0.28, 1.55, 0.6, 0.55));
      idx = step(0.0, u);
    } else {
      float cell = floor(u / 3.0 + 0.5);
      winMask = pane(fract(u / 3.0 + 0.5) - 0.5, v, 0.0, 1.55, 0.18, 0.5) * step(abs(u), width * 0.5 - 1.0);
      idx = cell + (back ? 10.0 : 20.0) + n.x * 5.0;
    }
  } else if (kind < 1.5 || (kind > 3.5 && kind < 4.5)) {
    // Shop / boathouse: a glass front between pillars, a door, a band for the awning.
    if (front) {
      float bay = fract(u / 3.2 + 0.5);
      glass = step(0.07, bay) * step(bay, 0.93) * step(0.35, v) * step(v, 2.8) * step(abs(u), width * 0.5 - 0.5);
      door = pane(u, v, 0.0, 1.15, 0.75, 1.15);
      float awning = step(2.9, v) * step(v, 3.3) * step(abs(u), width * 0.5 - 0.3);
      c = mix(c, mix(vRoofC, vec3(0.95), step(0.5, fract(u / 0.9))), awning);
      if (kind > 3.5) {
        // The boathouse's big door for the boats.
        door = pane(u, v, 0.0, 1.8, 2.2, 1.8);
        glass = 0.0;
      }
    } else {
      winMask = pane(fract(u / 4.0 + 0.5) - 0.5, v, 0.0, 1.9, 0.12, 0.5) * step(abs(u), width * 0.5 - 1.5) * (back ? 0.0 : 1.0);
      idx = floor(u / 4.0) + 30.0;
    }
  } else if (kind < 2.5) {
    // Motel: two floors of doors and windows along the front, a walkway between.
    float floor_ = step(3.3, v);
    float lv = v - floor_ * 3.3;
    float bay = fract(u / 3.6 + 0.5) - 0.5;
    if (front) {
      door = pane(bay, lv, -0.9, 1.0, 0.45, 1.0) * step(abs(u), width * 0.5 - 0.8);
      winMask = pane(bay, lv, 0.6, 1.5, 0.55, 0.45) * step(abs(u), width * 0.5 - 0.8);
      idx = floor(u / 3.6 + 0.5) + floor_ * 40.0;
      float walk = step(abs(v - 3.25), 0.12);
      c = mix(c, vec3(0.85), walk);
    } else {
      winMask = pane(bay, lv, 0.0, 1.6, 0.3, 0.4) * (back ? 1.0 : 0.0);
      idx = floor(u / 3.6 + 0.5) + floor_ * 40.0 + 80.0;
    }
  } else if (kind < 3.5) {
    // Trailer: a stripe down the side, small windows, a door.
    float stripe = step(abs(v - 1.6), 0.18);
    c = mix(c, vRoofC, stripe * 0.9);
    if (abs(n.x) > 0.5) {
      winMask = pane(fract(u / 3.5 + 0.5) - 0.5, v, 0.0, 1.55, 0.35, 0.35);
      door = pane(u, v, 0.0, 1.0, 0.4, 1.0) * step(0.0, n.x);
      idx = floor(u / 3.5 + 0.5) + n.x * 7.0;
    } else if (front) {
      winMask = pane(u, v, 0.0, 1.55, 0.6, 0.4);
    }
  }

  // Doors: a darker panel.
  c = mix(c, c * 0.45 + vec3(0.04), door * (1.0 - glass));
  // Windows: glass reflecting the sky by day, lit warm (or dark) at night.
  float lit = step(winHash(vec2(idx, kind)), 0.25 + 0.5 * (1.0 - uLate));
  vec3 pane_ = mix(vec3(0.12, 0.17, 0.22), uSkyTint * 0.6, 0.35 * (1.0 - night));
  c = mix(c, pane_, max(winMask, glass));
  glow += winMask * lit * vec3(1.0, 0.72, 0.38) * night * 0.9;
  // Shopfronts glow bright at night, cooler.
  glow += glass * vec3(0.9, 0.95, 1.0) * (0.15 + 0.85 * night) * 0.5 * (0.6 + 0.4 * winHash(vec2(floor(u / 3.2), 9.0)));
  return c;
}
`;

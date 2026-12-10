/**
 * The mountains round a valley and the gorges, drawn from the relief's
 * height samples (world/relief.ts): a mesh per 256 m tile, so only the
 * tiles in view draw (1–3 by the ring). Cut along the same iso-line as the
 * walls, so the slope starts where you stop. Coloured per vertex by height
 * and slope: scree at the foot, painted conifers on the gentle slopes, rock
 * on the steep, snow on the peaks; the gorge's walls dark, its floor moss
 * and a creek. It marks the stencil as the paving does (islandPaving.ts),
 * so the flat ground skips what it covers (the gorge's floor lies below
 * the ground). Lit like everything else; casts no shadow.
 */
import { AlwaysStencilFunc, BufferAttribute, BufferGeometry, Color, Mesh, MeshLambertMaterial, Object3D, ReplaceStencilOp } from 'three';
import { isoPolygon, type Relief } from '../../world/relief';
import { PAVED } from './islandPaving';

/** Samples per tile side (256 m at 8 m). */
const TILE = 32;

const C = {
  scree: new Color('#776f63'),
  forest: new Color('#1d3526'),
  forestLight: new Color('#2c4a30'),
  rock: new Color('#69655d'),
  rockLight: new Color('#8d887d'),
  snow: new Color('#e4e9ee'),
  gorgeWall: new Color('#3f3730'),
  moss: new Color('#2f4232'),
  creek: new Color('#28444c'),
};

export function createReliefMesh(relief: Relief): Object3D {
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
  const mat = new MeshLambertMaterial({ vertexColors: true });
  // Drawn with the opaque things (before the paving), marking its pixels so the paving and ground skip them.
  mat.stencilWrite = true;
  mat.stencilRef = PAVED;
  mat.stencilFunc = AlwaysStencilFunc;
  mat.stencilZPass = ReplaceStencilOp;
  const poly: number[] = [];
  const col = new Color();
  for (let tr = 0; tr < rows - 1; tr += TILE) {
    for (let tc = 0; tc < cols - 1; tc += TILE) {
      const pos: number[] = [];
      const nor: number[] = [];
      const clr: number[] = [];
      for (let r = tr; r < Math.min(rows - 1, tr + TILE); r++) {
        for (let c = tc; c < Math.min(cols - 1, tc + TILE); c++) {
          const n = isoPolygon(relief, c, r, poly);
          if (n < 3) continue;
          // The square's nearest inside sample lends its normal and colour to the edge's points.
          for (let k = 1; k + 1 < n; k++) {
            // Wound to face up (the walk round the square is clockwise from above).
            for (const v of [0, k + 1, k]) {
              const x = poly[v * 3], z = poly[v * 3 + 1], y = poly[v * 3 + 2];
              const sc = Math.min(cols - 1, Math.max(0, Math.round((x - relief.minX) / cell)));
              const sr = Math.min(rows - 1, Math.max(0, Math.round((z - relief.minZ) / cell)));
              let s = sr * cols + sc;
              if (relief.inside[s] <= 0) s = insideCorner(relief, c, r);
              pos.push(x, y, z);
              nor.push(nrm[s * 3], nrm[s * 3 + 1], nrm[s * 3 + 2]);
              colourAt(relief, s, x, z, y, nrm[s * 3 + 1], col);
              clr.push(col.r, col.g, col.b);
            }
          }
        }
      }
      if (!pos.length) continue;
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
      geo.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
      geo.setAttribute('color', new BufferAttribute(new Float32Array(clr), 3));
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

function insideCorner(rl: Relief, c: number, r: number): number {
  let best = r * rl.cols + c;
  for (const [dc, dr] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    const i = (r + dr) * rl.cols + c + dc;
    if (rl.inside[i] > rl.inside[best]) best = i;
  }
  return best;
}

/** A vertex's colour: by what it is (mountain or gorge), how high and how steep, with a little noise. */
function colourAt(rl: Relief, s: number, x: number, z: number, y: number, up: number, out: Color): void {
  const n = Math.sin(x * 0.071 + z * 0.023) * Math.sin(z * 0.067 - x * 0.019) * 0.5 + 0.5;
  const d = rl.inside[s];
  if (rl.gorge[s]) {
    if (up < 0.8) out.copy(C.gorgeWall).lerp(C.rock, n * 0.4);
    else out.copy(d > 13 ? C.creek : C.moss).lerp(C.gorgeWall, n * 0.3);
    return;
  }
  const steep = Math.min(1, Math.max(0, (0.86 - up) / 0.18));
  out.copy(C.forest).lerp(C.forestLight, n);
  // Scree and rock at the foot, rock on the steep and the high, snow on top.
  if (d < 6) out.lerp(C.scree, 1 - d / 6);
  out.lerp(n > 0.5 ? C.rockLight : C.rock, Math.max(steep, Math.min(1, Math.max(0, (y - 48) / 14))));
  const snow = Math.min(1, Math.max(0, (y - 64 - n * 12) / 8)) * (up > 0.7 ? 1 : 0.4);
  out.lerp(C.snow, snow);
}

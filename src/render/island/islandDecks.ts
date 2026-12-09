/**
 * Bridges and overpasses (world/decks.ts) drawn: each raised road's
 * surface up on its deck, painted by the paving's own program
 * (islandPaving.ts: the same lanes, lines and stop lines) but writing
 * depth, so whatever passes under a deck is under it; concrete parapets
 * along both kerbs, the slab's fascia (down to the ground where the ramp
 * is low), and the columns with a crosshead under the slab. All in one
 * mesh: one draw for every deck on the map.
 *
 * And a soft shadow on whatever's below (the ground, the roads, the
 * water), thrown along the sun (`uSunDir`) by each point's height, faded
 * at night: one more draw.
 */
import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial } from 'three';
import { worldUniforms } from '../shaderLib';
import { Builder, K_CONCRETE, K_ROAD, pavingMaterial } from './islandPaving';
import type { LowKeyIsland } from '../../world/lowKey';
import type { Pose } from '../../world/roadGraph';
import { DECK_THICK, PARAPET_H, PARAPET_W } from '../../world/decks';
import { crosswalkS, stopLineBack } from '../../world/crosswalks';

/** The road surface's lift over the deck's height, m (over the ground paving at a ramp's foot). */
const Y_DECK = 0.02;
/** Samples along a deck, m. */
const STEP = 2;
/** Concrete shades: the parapets' tops and inner faces catch the light, the fascia less. */
const SHADE_TOP = 1.08;
const SHADE_INNER = 0.95;
const SHADE_FASCIA = 0.62;
const SHADE_COLUMN = 0.78;
/** The shadow: its darkness under a full-height deck, and its soft edge, m. */
const SHADOW_ALPHA = 0.42;
const SHADOW_SOFT = 1.6;
/** And the shade close round its sides, not thrown (the sky's light it blocks): its darkness and reach, m. */
const SKIRT_ALPHA = 0.3;
const SKIRT_OUT = 4;

export interface IslandDecks {
  deck: Mesh;
  shadow: Mesh;
}

/** The decks' mesh and shadow, or null when the map has no raised roads. */
export function createIslandDecks(island: LowKeyIsland): IslandDecks | null {
  const g = island.graph;
  if (g.raised.length === 0) return null;
  const b = new Builder();
  b.on(0);
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  const none = [0, 0, 0, 0];
  // The shadow's ribbon: position, rgba (black, alpha), the height it's thrown from.
  const sPos: number[] = [];
  const sCol: number[] = [];
  const sLift: number[] = [];
  const sIdx: number[] = [];

  for (const e of g.raised) {
    const E = g.edges[e];
    const ra = g.nodes[E.a].radius;
    const rb = g.nodes[E.b].radius;
    // As the paving's roads: a metre into the junctions' discs.
    const s0 = Math.max(0, ra - 1);
    const s1 = E.length - Math.max(0, rb - 1);
    const hw = E.width / 2;
    const p1 = [hw, E.median, E.lanes, E.oneway !== 0 ? 2 : 0];
    const stopA = ra > 0 && g.drivable(e * 2 + 1) ? ra + stopLineBack(g, e * 2 + 1) : -1;
    const stopB = rb > 0 && g.drivable(e * 2) ? E.length - rb - stopLineBack(g, e * 2) : -1;
    const p2 = [stopA, stopB, crosswalkS(g, e, E.a), crosswalkS(g, e, E.b)];
    const n = Math.max(2, Math.ceil((s1 - s0) / STEP) + 1);
    // Per sample: the road's two edges, and per side the parapet's four corners (inner foot, inner top, outer top, outer foot).
    let prev: number[] | null = null;
    let prevShadow = -1;
    for (let i = 0; i < n; i++) {
      const s = s0 + ((s1 - s0) * i) / (n - 1);
      g.centre(e, s, P);
      const h = g.heightAt(e, s);
      const y = h + Y_DECK;
      // The parapets rise out of the road where the junction's disc ends (the rails' solids start there too).
      const top = y + PARAPET_H * Math.min(1, Math.max(0, Math.min(s - ra, E.length - rb - s) / 1.5));
      const foot = Math.max(0, h - DECK_THICK);
      // Right of a→b is (−tz, tx).
      const rx = -P.tz, rz = P.tx;
      const at = (off: number) => [P.x + rx * off, P.z + rz * off] as const;
      const [lx, lz] = at(-hw);
      const [qx, qz] = at(hw);
      const cur: number[] = [b.vert(lx, y, lz, K_ROAD, -hw, s, p1, p2), b.vert(qx, y, qz, K_ROAD, hw, s, p1, p2)];
      for (const side of [-1, 1]) {
        const [ix, iz] = at(side * hw);
        const [ox, oz] = at(side * (hw + PARAPET_W));
        // Normals: in toward the road, up, out.
        const inX = -rx * side, inZ = -rz * side;
        cur.push(
          b.vert(ix, y, iz, K_CONCRETE, 0, s, none, none, inX, 0, inZ, SHADE_INNER),
          b.vert(ix, top, iz, K_CONCRETE, PARAPET_H, s, none, none, inX, 0, inZ, SHADE_INNER),
          b.vert(ix, top, iz, K_CONCRETE, 0, s, none, none, 0, 1, 0, SHADE_TOP),
          b.vert(ox, top, oz, K_CONCRETE, PARAPET_W, s, none, none, 0, 1, 0, SHADE_TOP),
          b.vert(ox, top, oz, K_CONCRETE, top, s, none, none, -inX, 0, -inZ, SHADE_FASCIA),
          b.vert(ox, foot, oz, K_CONCRETE, foot, s, none, none, -inX, 0, -inZ, SHADE_FASCIA),
        );
      }
      if (prev) {
        const p = prev;
        // The road, then each side's inner face, top and fascia.
        facing(b, p[0], p[1], cur[1], cur[0]);
        for (let o = 2; o < cur.length; o += 2) facing(b, p[o], p[o + 1], cur[o + 1], cur[o]);
      }
      prev = cur;

      // The shadow's cross-section: soft edge, full, full, soft edge; as dark as the deck is high (none at a ramp's foot).
      const k = Math.min(1, Math.max(0, (h - 0.5) / 2.5));
      const reach = hw + PARAPET_W;
      const base = sPos.length / 3;
      for (const [off, a] of [
        [-reach - SHADOW_SOFT, 0],
        [-reach + SHADOW_SOFT * 0.5, 1],
        [reach - SHADOW_SOFT * 0.5, 1],
        [reach + SHADOW_SOFT, 0],
      ] as const) {
        sPos.push(P.x + rx * off, 0.03, P.z + rz * off);
        sCol.push(0, 0, 0, a * k * SHADOW_ALPHA);
        sLift.push(h);
      }
      // The skirt each side: dark at the parapet's foot, out to nothing (not thrown: lift 0).
      for (const side of [-1, 1]) {
        for (const [off, a] of [
          [reach, 1],
          [reach + SKIRT_OUT, 0],
        ] as const) {
          sPos.push(P.x + rx * off * side, 0.03, P.z + rz * off * side);
          sCol.push(0, 0, 0, a * k * SKIRT_ALPHA);
          sLift.push(0);
        }
      }
      if (prevShadow >= 0) {
        // The skirts' strips: vertices 4–5 and 6–7 of each cross-section.
        for (const c of [4, 6]) {
          const a0 = prevShadow + c, a1 = prevShadow + c + 1, c0 = base + c, c1 = base + c + 1;
          sIdx.push(a0, a1, c1, a0, c1, c0);
        }
        for (let c = 0; c < 3; c++) {
          const a0 = prevShadow + c, a1 = prevShadow + c + 1, c0 = base + c, c1 = base + c + 1;
          // Facing up (+y): from above, clockwise in (x, z) as the paving's.
          sIdx.push(a0, a1, c1, a0, c1, c0);
        }
      }
      prevShadow = base;
    }
  }

  // Columns and their crossheads: boxes from the ground (or the water) up to the slab's underside.
  for (const c of island.decks.columns) {
    const fx = Math.sin(c.rot), fz = Math.cos(c.rot);
    // Local +x across the road is (cos, −sin).
    const ax = Math.cos(c.rot), az = -Math.sin(c.rot);
    box(b, c.x, c.z, ax, az, fx, fz, c.hx, c.hz, 0, c.top - 0.8, SHADE_COLUMN);
    // The cap it carries the slab on, wider across.
    box(b, c.x, c.z, ax, az, fx, fz, c.hx + 1.4, c.hz + 0.2, c.top - 0.8, c.top, SHADE_COLUMN);
  }

  const deck = new Mesh(b.build(), pavingMaterial(true));
  deck.name = 'island-decks';
  deck.receiveShadow = true;
  // After the paving (which writes no depth): over it at a ramp's foot.
  deck.renderOrder = 3;

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(sPos), 3));
  geo.setAttribute('color', new BufferAttribute(new Float32Array(sCol), 4));
  geo.setAttribute('aLift', new BufferAttribute(new Float32Array(sLift), 1));
  geo.setIndex(sIdx);
  geo.computeBoundingSphere();
  if (geo.boundingSphere) geo.boundingSphere.radius += 30;
  const mat = new MeshBasicMaterial({ color: '#000000', vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = worldUniforms.uSunDir;
    shader.uniforms.uNight = worldUniforms.uNight;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aLift;\nuniform vec3 uSunDir;\nuniform float uNight;')
      // Thrown away from the sun by the deck's height (a low sun throws it further, capped), faded at night.
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.xz -= uSunDir.xz / max(uSunDir.y, 0.35) * aLift;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.a *= 1.0 - 0.75 * uNight;');
  };
  mat.customProgramCacheKey = () => 'curbside-deck-shadow';
  const shadow = new Mesh(geo, mat);
  shadow.name = 'island-deck-shadow';
  shadow.renderOrder = 2;
  return { deck, shadow };
}

/** An upright box (no top or bottom: from above they're under the slab), centred on (x, z), half sizes along `a` (across) and `f` (along). */
function box(b: Builder, x: number, z: number, ax: number, az: number, fx: number, fz: number, ha: number, hf: number, y0: number, y1: number, shade: number): void {
  const none = [0, 0, 0, 0];
  const faces: Array<[number, number, number, number, number]> = [
    // centre offset along a, along f; normal; half width of the face along the other axis
    [ha, 0, 1, 0, hf],
    [-ha, 0, -1, 0, hf],
    [0, hf, 0, 1, ha],
    [0, -hf, 0, -1, ha],
  ];
  for (const [oa, of, na, nf, half] of faces) {
    const cx = x + ax * oa + fx * of;
    const cz = z + az * oa + fz * of;
    const nx = ax * na + fx * nf;
    const nz = az * na + fz * nf;
    // Along the face: perpendicular to its normal, (−nz, nx).
    const tx = -nz, tz = nx;
    const v0 = b.vert(cx - tx * half, y0, cz - tz * half, K_CONCRETE, y0, -half, none, none, nx, 0, nz, shade);
    const v1 = b.vert(cx + tx * half, y0, cz + tz * half, K_CONCRETE, y0, half, none, none, nx, 0, nz, shade);
    const v2 = b.vert(cx + tx * half, y1, cz + tz * half, K_CONCRETE, y1, half, none, none, nx, 0, nz, shade);
    const v3 = b.vert(cx - tx * half, y1, cz - tz * half, K_CONCRETE, y1, -half, none, none, nx, 0, nz, shade);
    facing(b, v0, v1, v2, v3);
  }
}

/** A quad a, b, c, d wound to face the way its first vertex's normal points (three.js: counter-clockwise is the front). */
function facing(B: Builder, a: number, b: number, c: number, d: number): void {
  const p = B.pos;
  const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
  const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const dot = nx * B.nrm[a * 3] + ny * B.nrm[a * 3 + 1] + nz * B.nrm[a * 3 + 2];
  if (dot >= 0) B.quad(a, b, c, d);
  else B.quad(a, d, c, b);
}

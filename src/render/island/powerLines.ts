/**
 * Low Key's wires, pole to pole (world/islandPower.ts): every span's three
 * wires sagging between the insulators, as a flat ribbon (what the overhead
 * view sees) crossed with an upright one (the angled view). One static mesh,
 * one draw for the whole island.
 */
import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshBasicMaterial } from 'three';
import { WIRES, type PowerLines } from '../../world/islandPower';

/** How far a span sags at its middle, m. */
const SAG = 0.75;
const SEGMENTS = 8;
/** The ribbon's width: thicker than a wire, so it doesn't break up at a distance, m. */
const WIDTH = 0.09;

export function createPowerLines(power: PowerLines): Mesh {
  const pos: number[] = [];
  const quad = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, ox: number, oy: number, oz: number) => {
    pos.push(ax - ox, ay - oy, az - oz, bx - ox, by - oy, bz - oz, bx + ox, by + oy, bz + oz);
    pos.push(ax - ox, ay - oy, az - oz, bx + ox, by + oy, bz + oz, ax + ox, ay + oy, az + oz);
  };
  for (const [i, j] of power.spans) {
    const a = power.poles[i];
    const b = power.poles[j];
    for (const [lx, ly] of WIRES) {
      // The insulator's tip: the pole's local x is (cos h, −sin h).
      const ax = a.x + Math.cos(a.heading) * lx;
      const az = a.z - Math.sin(a.heading) * lx;
      const bx = b.x + Math.cos(b.heading) * lx;
      const bz = b.z - Math.sin(b.heading) * lx;
      const len = Math.hypot(bx - ax, bz - az) || 1;
      // Across the span, flat, and straight up: half widths.
      const cx = (-(bz - az) / len) * (WIDTH / 2);
      const cz = ((bx - ax) / len) * (WIDTH / 2);
      for (let k = 0; k < SEGMENTS; k++) {
        const t0 = k / SEGMENTS;
        const t1 = (k + 1) / SEGMENTS;
        const y0 = ly - SAG * 4 * t0 * (1 - t0);
        const y1 = ly - SAG * 4 * t1 * (1 - t1);
        const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0;
        const x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
        quad(x0, y0, z0, x1, y1, z1, cx, 0, cz);
        quad(x0, y0, z0, x1, y1, z1, 0, WIDTH / 2, 0);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.computeBoundingSphere();
  const mesh = new Mesh(g, new MeshBasicMaterial({ color: '#1c1e22', side: DoubleSide }));
  mesh.name = 'power lines';
  // A map without any: no draw call.
  mesh.visible = pos.length > 0;
  return mesh;
}

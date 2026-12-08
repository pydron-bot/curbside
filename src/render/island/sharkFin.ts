/**
 * The shark (systems/shark.ts): a dark shape under the surface (a contact
 * shadow, all the overhead view sees) and its fin cutting the water, one small mesh made
 * at boot and parked under the sea when there's no shark, so the shader is
 * compiled with the rest behind the menu. A stand-in until shark.glb
 * (docs/BLENDER_TODO.md §16).
 */
import { BufferGeometry, Float32BufferAttribute, Mesh, MeshLambertMaterial } from 'three';
import type { Shark } from '../../systems/shark';
import type { ContactShadows } from '../contactShadows';

/** Fin height over the water when fully up, m. */
const FIN_HEIGHT = 0.95;
/** Where it waits out of sight, m (well under the surface). */
const PARKED_Y = -3;

/** A swept-back fin: two triangles back to back, thin at the base (+z is the way it swims). */
function finGeometry(): BufferGeometry {
  const t = 0.07;
  // Leading edge root, trailing edge root, tip (raked back).
  const a = [0, 0, 0.55];
  const b = [0, 0, -0.5];
  const c = [0, FIN_HEIGHT, -0.45];
  const v = (p: number[], side: number) => [p[0] + side * (p[1] < 0.01 ? t : 0.01), p[1], p[2]];
  const pos = [...v(a, 1), ...v(b, 1), ...v(c, 1), ...v(a, -1), ...v(c, -1), ...v(b, -1)];
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

export class SharkFin {
  readonly mesh: Mesh;

  constructor(private readonly shark: Shark) {
    const material = new MeshLambertMaterial({ color: '#4a5866' });
    this.mesh = new Mesh(finGeometry(), material);
    this.mesh.name = 'shark fin';
    this.mesh.position.y = PARKED_Y;
    // Its bounds move with it; small enough never to matter.
    this.mesh.frustumCulled = false;
  }

  update(): void {
    const s = this.shark;
    const p = this.mesh.position;
    if (s.show <= 0) {
      p.y = PARKED_Y;
      return;
    }
    // A bob as it cuts through the swell.
    p.set(s.x, FIN_HEIGHT * (s.show - 1) - 0.05 + Math.sin(s.x * 0.7 + s.z * 0.5) * 0.04, s.z);
    this.mesh.rotation.y = s.heading;
  }

  /** Its body under the water, darkening the sea: the overhead camera sees this, not the fin's edge. */
  drawShadow(shadows: ContactShadows): void {
    const s = this.shark;
    if (s.show <= 0) return;
    shadows.add(s.x - Math.sin(s.heading) * 1.2, s.z - Math.cos(s.heading) * 1.2, s.heading, 0.75, 2.4, 0.6, 0.55 * s.show);
  }
}

/**
 * The shark (systems/shark.ts): island.glb's `shark`, swimming just under
 * the surface so only its dorsal fin and the tip of its tail cut the water
 * (the opaque sea hides the rest), the tail wagging on its `tail` bone; and
 * its dark shape under the surface (a contact shadow, what the overhead
 * view mostly sees). Until the model is in, a code-built fin. One mesh (two
 * once the tail's in), made at boot and parked under the sea when there's
 * no shark, so its shader is compiled with the rest behind the menu.
 */
import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshLambertMaterial, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Shark } from '../../systems/shark';
import type { ContactShadows } from '../contactShadows';
import { PropModels } from '../propModels';

/** Fin height over the water when fully up, m (the model's dorsal is the same). */
const FIN_HEIGHT = 0.95;
/** Where it waits out of sight, m (well under the surface). */
const PARKED_Y = -3;
/** The tail's wag: either way, rad, and how fast cruising and charging, rad/s. */
const WAG = 0.26;
const WAG_RATE = 4;
const WAG_CHARGE = 10;
/**
 * The lunge: over the last LUNGE_FROM m of a charge it rears up out of the
 * water (LUNGE_RISE m, the nose up LUNGE_PITCH rad), jaws opening to
 * JAW_OPEN rad; at the bite they snap shut as it sinks back (Shark.chomp).
 */
const LUNGE_FROM = 6;
const LUNGE_RISE = 0.7;
const LUNGE_PITCH = 0.42;
const JAW_OPEN = 0.75;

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
  const col = new Color('#4a5866');
  g.setAttribute('color', new Float32BufferAttribute(Array.from({ length: 6 }, () => [col.r, col.g, col.b]).flat(), 3));
  return g;
}

export class SharkFin {
  readonly mesh: Mesh;
  private tail: Mesh | null = null;
  private jaw: Mesh | null = null;
  private wag = 0;

  constructor(
    private readonly shark: Shark,
    url = '',
  ) {
    const material = new MeshLambertMaterial({ vertexColors: true });
    this.mesh = new Mesh(finGeometry(), material);
    this.mesh.name = 'shark';
    this.mesh.position.y = PARKED_Y;
    // Heading, then the lunge's pitch about its own side.
    this.mesh.rotation.order = 'YXZ';
    // Its bounds move with it; small enough never to matter.
    this.mesh.frustumCulled = false;
    if (url)
      new GLTFLoader().loadAsync(url).then(
        (gltf) => {
          const root = gltf.scene.getObjectByName('shark');
          if (root) this.useModel(root, material);
        },
        (err) => console.error('SharkFin: no shark model', err),
      );
  }

  /** The model in: the body (everything on `spine`) replaces the fin, the tail's parts swing from the `tail` bone. */
  private useModel(root: Object3D, material: MeshLambertMaterial): void {
    const tailBone = root.getObjectByName('tail');
    const jawBone = root.getObjectByName('jaw');
    const under = (bone: Object3D | undefined) => (o: Object3D) => {
      for (let p: Object3D | null = o; p; p = p.parent) if (p === bone) return true;
      return false;
    };
    const onTail = under(tailBone);
    const onJaw = under(jawBone);
    const models = new PropModels();
    const body = models.add(root, 'body', (o) => onTail(o) || onJaw(o));
    const tail = tailBone ? models.add(root, 'tail', (o) => !onTail(o)) : null;
    const pivot = models.node('tail');
    const jaw = jawBone ? models.add(root, 'jaw', (o) => !onJaw(o)) : null;
    const hinge = models.node('jaw');
    if (jaw && hinge) {
      jaw.setAttribute('color', jaw.getAttribute('aColor'));
      jaw.translate(-hinge.x, -hinge.y, -hinge.z);
      this.jaw = new Mesh(jaw, material);
      this.jaw.position.copy(hinge);
      this.jaw.frustumCulled = false;
      this.mesh.add(this.jaw);
    }
    if (!body) return;
    body.setAttribute('color', body.getAttribute('aColor'));
    this.mesh.geometry.dispose();
    this.mesh.geometry = body;
    if (tail && pivot) {
      tail.setAttribute('color', tail.getAttribute('aColor'));
      tail.translate(-pivot.x, -pivot.y, -pivot.z);
      this.tail = new Mesh(tail, material);
      this.tail.position.copy(pivot);
      this.tail.frustumCulled = false;
      this.mesh.add(this.tail);
    }
  }

  update(dt: number): void {
    const s = this.shark;
    const p = this.mesh.position;
    // Out of sight (most of the time, and always on a map without sharks): no draw calls.
    this.mesh.visible = s.show > 0;
    if (s.show <= 0) {
      p.y = PARKED_Y;
      return;
    }
    // A bob as it cuts through the swell; rearing up for the bite.
    const near = s.gap < LUNGE_FROM ? 1 - s.gap / LUNGE_FROM : 0;
    const lunge = Math.max(near * near * (3 - 2 * near), s.chomp);
    p.set(s.x, FIN_HEIGHT * (s.show - 1) - 0.05 + Math.sin(s.x * 0.7 + s.z * 0.5) * 0.04 + LUNGE_RISE * lunge, s.z);
    this.mesh.rotation.y = s.heading;
    this.mesh.rotation.x = -LUNGE_PITCH * lunge;
    // Wide open coming in, slammed shut at the bite.
    if (this.jaw) this.jaw.rotation.x = JAW_OPEN * (s.chomp > 0 ? Math.max(0, s.chomp - 0.6) / 0.4 : near);
    this.wag += dt * (s.state === 'charging' ? WAG_CHARGE : WAG_RATE);
    if (this.tail) this.tail.rotation.y = Math.sin(this.wag) * WAG;
  }

  /** Its body under the water, darkening the sea: the overhead camera sees this, not the fin's edge. */
  drawShadow(shadows: ContactShadows): void {
    const s = this.shark;
    if (s.show <= 0) return;
    shadows.add(s.x - Math.sin(s.heading) * 1.2, s.z - Math.cos(s.heading) * 1.2, s.heading, 0.75, 2.4, 0.6, 0.55 * s.show);
  }
}

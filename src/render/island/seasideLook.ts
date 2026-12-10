/**
 * Low Key's seaside as drawn: the boats under way (systems/boats.ts) as
 * island.glb's skiff, instanced (one draw), bobbing and leaning into their
 * turns, a foam wake spreading behind and, after dark, their navigation
 * lights; the anglers' rods and lines (game/scenes/seaside.ts) as line
 * segments (one draw) with a float on the water and its rings, dragged
 * under while they reel in. The wakes, lights and floats are glows.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  MeshLambertMaterial,
  Quaternion,
  Euler,
  Vector3,
  type Scene,
} from 'three';
import type { Boats } from '../../systems/boats';
import type { Angler } from '../../game/scenes/seaside';
import { REEL_SECONDS } from '../../game/scenes/seaside';
import { GLOW, type GlowSprites } from '../glowSprites';
import { worldUniforms } from '../shaderLib';
import type { WorldProps } from '../worldProps';
import type { Rect } from '../../world/city';

/** The rod: from the hands (this high over the feet, this far in front) up and out this far, m. */
const HANDS_UP = 1.05;
const HANDS_OUT = 0.35;
const ROD_OUT = 2.1;
const ROD_UP = 1.4;
/** The float lands this far beyond the rod's tip, m. */
const CAST = 2.5;
/** Lean per rad/s of turn, rad; bob, m. */
const LEAN = 0.18;
const BOB = 0.06;

export class SeasideLook {
  private boatsMesh: InstancedMesh | null = null;
  private readonly rods: LineSegments;
  private readonly rodPos: Float32Array;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Euler(0, 0, 0, 'YXZ');
  private readonly p = new Vector3();
  private readonly s = new Vector3(1, 1, 1);
  private time = 0;

  constructor(
    private readonly scene: Scene,
    private readonly boats: Boats,
    private readonly anglers: readonly Angler[],
    props: WorldProps,
  ) {
    // Two segments an angler (rod, line), at most as many anglers as spots.
    this.rodPos = new Float32Array(anglers.length * 4 * 3);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.rodPos, 3).setUsage(DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.rods = new LineSegments(g, new LineBasicMaterial({ color: '#2a2622' }));
    this.rods.frustumCulled = false;
    this.rods.name = 'angler-rods';
    scene.add(this.rods);
    props.onLoaded(() => this.useModel(props));
  }

  private useModel(props: WorldProps): void {
    const geo = props.models?.geometry('boat_skiff');
    if (!geo || this.boats.list.length === 0) return;
    const g = geo.clone();
    g.setAttribute('color', g.getAttribute('aColor'));
    const mesh = new InstancedMesh(g, new MeshLambertMaterial({ vertexColors: true }), this.boats.list.length);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.name = 'boats-under-way';
    this.boatsMesh = mesh;
    this.scene.add(mesh);
  }

  /** Place the boats and rods for the frame (`dt` the sim's time). */
  update(dt: number): void {
    this.time += dt;
    const mesh = this.boatsMesh;
    if (mesh) {
      this.boats.list.forEach((b, i) => {
        const t = this.time + i * 1.7;
        this.p.set(b.x, Math.sin(t * 1.6) * BOB, b.z);
        // Lean out of the turn a touch, pitch with the swell, nose up a little under power.
        this.e.set(Math.sin(t * 1.1) * 0.03 - b.speed * 0.006, b.heading, -b.turn * LEAN);
        this.q.setFromEuler(this.e);
        mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    let n = 0;
    const r = this.rodPos;
    for (const a of this.anglers) {
      if (!a.ped) continue;
      const root = a.ped.model.root;
      if (!root.visible) continue;
      const h = root.rotation.y;
      const fx = Math.sin(h), fz = Math.cos(h);
      const x0 = root.position.x + fx * HANDS_OUT, y0 = root.position.y + HANDS_UP, z0 = root.position.z + fz * HANDS_OUT;
      // Reeling in: the rod comes up and back.
      const reel = a.reel > 0 ? Math.sin((a.reel / REEL_SECONDS) * Math.PI) : 0;
      const out = ROD_OUT * (1 - 0.45 * reel), up = ROD_UP * (1 + 0.5 * reel);
      const x1 = x0 + fx * out, y1 = y0 + up, z1 = z0 + fz * out;
      const k = n * 12;
      r[k] = x0, r[k + 1] = y0, r[k + 2] = z0, r[k + 3] = x1, r[k + 4] = y1, r[k + 5] = z1;
      const fx2 = floatX(a), fz2 = floatZ(a);
      r[k + 6] = x1, r[k + 7] = y1, r[k + 8] = z1, r[k + 9] = fx2, r[k + 10] = 0.02, r[k + 11] = fz2;
      n++;
    }
    const g = this.rods.geometry;
    g.setDrawRange(0, n * 4);
    // Nobody fishing in view: no draw call.
    this.rods.visible = n > 0;
    (g.getAttribute('position') as BufferAttribute).needsUpdate = true;
  }

  /** Wakes, navigation lights, floats and their rings. */
  glows(g: GlowSprites, view: Rect): void {
    const night = worldUniforms.uNight.value;
    const t = worldUniforms.uTime.value;
    const foam = 0.07 + 0.08 * night;
    for (const b of this.boats.list) {
      if (b.x < view.minX - 30 || b.x > view.maxX + 30 || b.z < view.minZ - 30 || b.z > view.maxZ + 30) continue;
      const fx = Math.sin(b.heading), fz = Math.cos(b.heading);
      const k = Math.min(1, b.speed / 4);
      if (k > 0.05) {
        // The V spreading behind (the chevron's point at the bow, opening aft), and churn at the stern.
        const len = 7 + b.speed * 2;
        g.addFlat(b.x - fx * (len / 2 - 2), 0.05, b.z - fz * (len / 2 - 2), b.heading, len * 0.7, len, foam * k, foam * k, foam * k, GLOW.chevron);
        g.addFlat(b.x - fx * 3.2, 0.06, b.z - fz * 3.2, b.heading, 1.6, 3.5, foam * 2 * k, foam * 2 * k, foam * 2 * k, GLOW.bar);
      }
      if (night > 0.05) {
        // Port red, starboard green, a white stern light.
        const rx = Math.cos(b.heading), rz = -Math.sin(b.heading);
        const L = 1.4 * night;
        g.addFlat(b.x + fx * 1.6 - rx * 0.8, 1.2, b.z + fz * 1.6 - rz * 0.8, 0, 0.9, 0.9, L * 1.6, L * 0.1, L * 0.1, GLOW.disc);
        g.addFlat(b.x + fx * 1.6 + rx * 0.8, 1.2, b.z + fz * 1.6 + rz * 0.8, 0, 0.9, 0.9, L * 0.1, L * 1.4, L * 0.3, GLOW.disc);
        g.addFlat(b.x - fx * 2.3, 1.6, b.z - fz * 2.3, 0, 1.1, 1.1, L, L, L * 0.9, GLOW.disc);
      }
    }
    const lit = 0.25 + 0.6 * night;
    for (const a of this.anglers) {
      if (!a.ped || !a.ped.model.root.visible) continue;
      const x = floatX(a), z = floatZ(a);
      if (x < view.minX - 4 || x > view.maxX + 4 || z < view.minZ - 4 || z > view.maxZ + 4) continue;
      // The float (red), gone under while reeling in; rings round it, quick and bright on a bite.
      const under = a.reel > 0;
      if (!under) g.addFlat(x, 0.07, z, 0, 0.35, 0.35, 0.9 * lit + 0.3, 0.12, 0.08, GLOW.disc);
      const u = (t * (under ? 1.6 : 0.45)) % 1;
      const d = (under ? 0.8 : 0.4) + u * (under ? 2.6 : 1.4);
      const aRing = (under ? 0.5 : 0.18) * lit * (1 - u);
      g.addFlat(x, 0.06, z, 0, d, d, aRing * 0.8, aRing, aRing, GLOW.ring);
    }
  }
}

/** Where an angler's float sits on the water: out from the rail along their facing (their spot's, steady). */
function floatX(a: Angler): number {
  return a.spot.x + Math.sin(a.spot.heading) * (HANDS_OUT + ROD_OUT + CAST);
}

function floatZ(a: Angler): number {
  return a.spot.z + Math.cos(a.spot.heading) * (HANDS_OUT + ROD_OUT + CAST);
}

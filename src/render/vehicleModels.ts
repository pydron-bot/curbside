import {
  Box3,
  BufferAttribute,
  Matrix4,
  Mesh,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  type BufferGeometry,
  type MeshStandardMaterial,
  type Object3D,
  type Texture,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { VehicleArchetype } from '../entities/vehicle';
import { PART, partKind, tagCarGeometry } from './carMesh';

/** A car model's footprint, for lights and shadows. */
export interface CarDims {
  halfWidth: number;
  /** Nose and tail, along local +Z / −Z. */
  front: number;
  rear: number;
  /** Roof height. */
  height: number;
  /** The hood line: the top of the front fifth (all of the height for a van or a bus). */
  hood: number;
  /** Along local +Z, where the body rises well over the hood line (the cabin); equal when nothing does. */
  cabinFrom: number;
  cabinTo: number;
  /** How far the headlights sit from the centre line (their vertices' mean |x|), m: the beams start there. */
  lampX: number;
}

/**
 * Loads vehicles.glb (blender/generators/vehicles.py) once. Each archetype is
 * a root node; on load all of its parts — body, glass, lights, wheels — are
 * merged into ONE geometry whose vertices carry their base colour, part kind
 * (paint, glass, headlight, ...) and, for the front wheels, the steering
 * pivot. CarBatch draws every car of an archetype from it in a single
 * instanced draw call, tinting paint and steering wheels in the shader.
 *
 * A root with the `decals` extra (every car and truck) keeps its paint UVs: they
 * sample `decals`, the shared marking atlas (seams, grille, plates) the shader
 * lays over the paint.
 */
export class VehicleModels {
  private constructor(
    private readonly geometries: Map<string, BufferGeometry>,
    private readonly sizes: Map<string, CarDims>,
    private readonly seats: Map<string, readonly [number, number, number]>,
    /** vehicle_decals.png, or null if it failed to load (cars then go without markings). */
    readonly decals: Texture | null,
    /** Roots left out (`keep` said no), and the file to fetch them from if one is ever wanted (a test spawn, a car brought over a crossing). */
    private readonly later: Set<string>,
    private readonly url: string,
  ) {}

  /** `keep`: which roots to build now (a map leaves the models it never drives for later, e.g. the country's on the City). */
  static async load(url: string, decalsUrl: string, keep: (root: string) => boolean = () => true): Promise<VehicleModels> {
    const [gltf, decals] = await Promise.all([new GLTFLoader().loadAsync(url), loadDecals(decalsUrl)]);
    const models = new VehicleModels(new Map(), new Map(), new Map(), decals, new Set(), url);
    for (const child of [...gltf.scene.children]) {
      if (keep(child.name)) models.build(child);
      // Not kept: nothing of it held (its arrays would keep the whole file's buffer alive).
      else models.later.add(child.name);
    }
    return models;
  }

  private build(root: Object3D): void {
    root.position.set(0, 0, 0); // laid out side by side in Blender
    // A bike's `<arch>_seat` empty: where its rider's hips go.
    const seat = root.getObjectByName(`${root.name}_seat`);
    if (seat) {
      root.updateMatrixWorld(true);
      const p = new Vector3().setFromMatrixPosition(seat.matrixWorld);
      this.seats.set(root.name, [p.x, p.y, p.z]);
    }
    const geo = mergeCar(root);
    if (!geo) return;
    this.geometries.set(root.name, geo);
    this.sizes.set(root.name, dimsOf(geo));
  }

  /** Is this archetype's model left out (another map's)? */
  deferred(archetype: VehicleArchetype): boolean {
    return this.later.has(archetype);
  }

  private fetching: Promise<void> | null = null;

  /** Fetch the file again (from the cache) and build every model left out; `done` once they're in. */
  fetchLater(done: () => void): void {
    this.fetching ??= new GLTFLoader().loadAsync(this.url).then((gltf) => {
      for (const child of [...gltf.scene.children]) if (this.later.has(child.name)) this.build(child);
      this.later.clear();
    });
    this.fetching.then(done, (err) => console.error('Failed to load vehicles.glb again', err));
  }

  /** A bike's seat (the rider's hips), in its own frame; undefined for cars. */
  seat(archetype: VehicleArchetype): readonly [number, number, number] | undefined {
    return this.seats.get(archetype);
  }

  geometry(archetype: VehicleArchetype): BufferGeometry | undefined {
    return this.geometries.get(archetype);
  }

  dims(archetype: VehicleArchetype): CarDims | undefined {
    return this.sizes.get(archetype);
  }
}

export function dimsOf(geo: BufferGeometry): CarDims {
  geo.computeBoundingBox();
  const b = geo.boundingBox ?? new Box3(new Vector3(-0.95, 0, -2.2), new Vector3(0.95, 1.6, 2.2));
  // The top silhouette, for the destruction test's rubble (render/destruction.ts): chunks rest on the hood, not over it.
  const pos = geo.getAttribute('position');
  const noseFrom = b.max.z - 0.2 * (b.max.z - b.min.z);
  let hood = 0;
  for (let i = 0; i < pos.count; i++) if (pos.getZ(i) >= noseFrom && pos.getY(i) > hood) hood = pos.getY(i);
  let cabinFrom = Infinity;
  let cabinTo = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) <= hood + 0.12) continue;
    cabinFrom = Math.min(cabinFrom, pos.getZ(i));
    cabinTo = Math.max(cabinTo, pos.getZ(i));
  }
  if (cabinFrom > cabinTo) cabinFrom = cabinTo = 0;
  const halfWidth = Math.max(-b.min.x, b.max.x);
  // Headlight vertices (part kind, carMesh.ts), when the geometry is tagged.
  const kind = geo.getAttribute('aKind');
  let lampSum = 0;
  let lamps = 0;
  if (kind) {
    for (let i = 0; i < pos.count; i++) {
      if (kind.getX(i) !== PART.headlight) continue;
      lampSum += Math.abs(pos.getX(i));
      lamps++;
    }
  }
  const lampX = lamps ? lampSum / lamps : halfWidth * 0.62;
  return { halfWidth, front: b.max.z, rear: -b.min.z, height: b.max.y, hood, cabinFrom, cabinTo, lampX };
}

async function loadDecals(url: string): Promise<Texture | null> {
  try {
    const tex = await new TextureLoader().loadAsync(url);
    tex.colorSpace = SRGBColorSpace;
    tex.flipY = false; // the GLB's UVs are glTF's (top-left origin)
    tex.anisotropy = 4;
    return tex;
  } catch (err) {
    console.error('Failed to load vehicle decals', err);
    return null;
  }
}

/** A front wheel: the node itself, or (a multi-material wheel) the group three made for it. */
function isFrontWheel(o: Object3D): boolean {
  return /_wheel_F[LR]$/.test(o.name) || (!!o.parent && /_wheel_F[LR]$/.test(o.parent.name));
}

function mergeCar(root: Object3D): BufferGeometry | null {
  const decals = root.userData.decals === 1;
  root.updateMatrixWorld(true);
  const inverseRoot = new Matrix4().copy(root.matrixWorld).invert();
  const parts: BufferGeometry[] = [];
  const toRoot = new Matrix4();
  const pivot = new Vector3();
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    toRoot.multiplyMatrices(inverseRoot, o.matrixWorld);
    let geo = (o.geometry as BufferGeometry).clone();
    const mat = o.material as MeshStandardMaterial;
    const kind = partKind(mat.name);
    const keepUv = decals && kind === PART.paint && geo.getAttribute('uv') !== undefined;
    for (const name of Object.keys(geo.attributes)) {
      if (name !== 'position' && name !== 'normal' && !(keepUv && name === 'uv')) geo.deleteAttribute(name);
    }
    if (geo.index) geo = geo.toNonIndexed();
    geo.applyMatrix4(toRoot);
    const uv = keepUv ? (geo.getAttribute('uv') as BufferAttribute) : null;
    if (uv) geo.deleteAttribute('uv'); // carried as aDecalUv instead
    // Front wheels steer about their own origin.
    const front = isFrontWheel(o) ? pivot.setFromMatrixPosition(toRoot) : null;
    parts.push(tagCarGeometry(geo, mat.color, kind, front && { x: front.x, z: front.z }, uv));
  });
  return parts.length ? mergeGeometries(parts) : null;
}

import {
  BackSide,
  Color,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  FrontSide,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  WebGLRenderTarget,
  type BufferGeometry,
  type Camera,
  type ColorRepresentation,
  type Material,
  type Object3D,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { VEHICLE_SPECS, type VehicleArchetype } from '../entities/vehicle';
import type { Rect } from '../world/city';
import { createCarMesh, placeholderCarGeometry, type CarMesh } from './carMesh';
import { pickUnderglow, trailLength } from './carNeon';
import { look } from './lookLive';
import type { ContactShadows } from './contactShadows';
import { BEAM_LAMP, GLOW, uploadRange, type GlowSprites } from './glowSprites';
import { UB_COMMON, UB_STREET_LIGHT, after, replace, useWorldUniforms, worldUniforms } from './shaderLib';
import { dimsOf, type CarDims, type VehicleModels } from './vehicleModels';

/** Most cars of one model drawn at once (cars off-screen aren't drawn at all). */
const PER_ARCHETYPE = 48;
/**
 * One shadow-depth material for every car batch. Otherwise cars share
 * three's default one with the city chunks (which have instanceColor), and
 * each flip between the two rebuilds its program parameters, twice a frame.
 */
const CAR_DEPTH = new MeshDepthMaterial();
/** The face three's shadow pass draws for each material side (WebGLShadowMap). */
const SHADOW_SIDE = { [FrontSide]: BackSide, [BackSide]: FrontSide, [DoubleSide]: DoubleSide };
/** Cars this far outside the visible ground still draw (their shadows and lights reach in), m. */
const VIEW_MARGIN = 10;
/** Headlights stay on this long after a car last moved (parked cars stay dark), s. */
const LIGHTS_LINGER = 20;
/**
 * The decal atlas the car shader samples (vehicle_decals.png once loaded). A
 * blank texel until then, so the program never changes when it arrives.
 */
const decals = { value: blankDecals() as Texture };

function blankDecals(): Texture {
  const t = new DataTexture(new Uint8Array(4), 1, 1);
  t.needsUpdate = true;
  return t;
}

/** Cars kept clean: the services' fleets and the limo. */
const KEPT_CLEAN: ReadonlySet<VehicleArchetype> = new Set<VehicleArchetype>(['police', 'police_suv', 'swat', 'ambulance', 'firetruck', 'cop_bike', 'limo']);

/**
 * How worn a car looks (CarMesh.wear) from a roll in [0, 1): most a little
 * grimy, one in five properly dirty, one in ten a rusting beater; fleets and
 * the limo kept clean.
 */
export function carWear(archetype: VehicleArchetype, r: number): number {
  if (KEPT_CLEAN.has(archetype)) return r * 0.15;
  if (r < 0.7) return 0.05 + (r / 0.7) * 0.3;
  if (r < 0.9) return 0.4 + ((r - 0.7) / 0.2) * 0.3;
  return 0.75 + ((r - 0.9) / 0.1) * 0.25;
}

interface ArchetypeMesh {
  mesh: InstancedMesh;
  paint: InstancedBufferAttribute;
  /** Wear, damage, a per-car seed (CarMesh.wear, .damage). */
  wear: InstancedBufferAttribute;
  state: InstancedBufferAttribute;
  siren: InstancedBufferAttribute;
  dims: CarDims;
  count: number;
}

/** Per-car render bookkeeping: motion (to light brake lights) and when it last moved. */
/** Light bars that wash the walls at once (shaderLib uSirens). */
const SIREN_SLOTS = 4;

interface CarRecord {
  car: CarMesh;
  x: number;
  z: number;
  speed: number;
  brake: number;
  idle: number;
  tracked: boolean;
}

/**
 * Draws every car: one instanced mesh per model (sedan, van, ...), so the
 * whole traffic jam costs ~7 draw calls whatever its size, plus the same in
 * the shadow pass. Paint, steering, brake lights, charring and sirens are
 * per-instance attributes read by a MeshStandardMaterial patched with
 * onBeforeCompile; paint and glass reflect a PMREM studio environment (set on
 * this material only, not the scene) so cars gleam.
 *
 * Also lays down each car's contact shadow and its faked lights (headlight
 * beams at night, tail and brake lights, siren wash) into GlowSprites.
 */
export class CarBatch {
  readonly root = new Group();
  readonly material: MeshStandardMaterial;
  private readonly meshes = new Map<VehicleArchetype, ArchetypeMesh>();
  /** The same meshes as a list, for allocation-free iteration every frame. */
  private readonly meshList: ArchetypeMesh[] = [];
  private readonly records: CarRecord[] = [];
  /** The held light bars' squared distances from the view's middle (flush). */
  private readonly sirenD2 = new Float64Array(SIREN_SLOTS);
  /** Rolls taken so far (roll()). */
  private rolls = 0;
  /** Cars shown, and drawn, at the last flush (diagnostics). */
  live = 0;
  drawn = 0;
  private readonly placeholder = placeholderCarGeometry();
  private models: VehicleModels | null = null;
  private envMap: Texture | null = null;
  private envDay: Texture | null = null;
  private envSunset: Texture | null = null;
  private envNight: Texture | null = null;
  private envSlot: 'day' | 'sunset' | 'night' = 'day';
  /**
   * Draw every model's mesh next frame even with no cars (zero instances: no
   * GL draw call, but its geometry is uploaded), so a model's first
   * appearance mid-drive never stalls on an upload.
   */
  private uploadAll = true;

  constructor(private readonly renderer: WebGLRenderer) {
    this.root.name = 'cars';
    this.material = carMaterial();
    this.buildEnvironment();
    // Every model's mesh up front (see uploadAll).
    for (const archetype of Object.keys(VEHICLE_SPECS) as VehicleArchetype[]) this.meshFor(archetype);
  }

  /**
   * Compile the cars' shadow-depth program now (renderer.compile skips depth
   * materials), in the state the shadow pass draws it: into a target, with
   * the face and map it copies from the car material, `scene`'s lights and
   * no fog (the pass draws outside any scene).
   */
  precompileDepth(scene: Scene, camera: Camera): void {
    const am = this.meshList[0];
    if (!am) return;
    const m = this.material;
    CAR_DEPTH.side = m.shadowSide ?? SHADOW_SIDE[m.side];
    CAR_DEPTH.map = m.map;
    const probe = new InstancedMesh(am.mesh.geometry, CAR_DEPTH, 1);
    const target = new WebGLRenderTarget(1, 1);
    const previous = this.renderer.getRenderTarget();
    const fog = scene.fog;
    scene.fog = null;
    this.renderer.setRenderTarget(target);
    try {
      this.renderer.compile(probe, camera, scene);
    } finally {
      this.renderer.setRenderTarget(previous);
      scene.fog = fog;
      target.dispose();
    }
  }

  /** (Re)build time-of-day sky+city PMREM reflection maps (Day, Sunset, Synthwave Night — replaces white studio RoomEnvironment). */
  buildEnvironment(): void {
    const pmrem = new PMREMGenerator(this.renderer);
    const bake = (zenithHex: number, horHex: number, groundHex: number, keyHex: number, keyDir: [number, number, number], strips: [number, [number, number, number], number][]): Texture => {
      const sc = new Scene();
      const domeGeo = new SphereGeometry(18, 24, 14);
      const domeMat = new ShaderMaterial({
        side: BackSide,
        uniforms: {
          uZ: { value: new Color(zenithHex) },
          uH: { value: new Color(horHex) },
          uG: { value: new Color(groundHex) },
          uK: { value: new Color(keyHex) },
          uKD: { value: new Vector3(...keyDir).normalize() },
        },
        vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 uZ,uH,uG,uK,uKD; varying vec3 vD; void main(){ vec3 d=normalize(vD); vec3 c = d.y>=0.0 ? mix(uH,uZ,pow(clamp(d.y,0.0,1.0),0.55)) : mix(uH*0.5,uG,clamp(-d.y*2.2,0.0,1.0)); float kd=max(dot(d,uKD),0.0); c += uK*(pow(kd,48.0)*4.2 + pow(kd,6.0)*0.4); gl_FragColor=vec4(c,1.0); }',
      });
      sc.add(new Mesh(domeGeo, domeMat));
      const cleanups: { g: BufferGeometry; m: Material }[] = [{ g: domeGeo, m: domeMat }];
      for (const [hex, dir, mult] of strips) {
        const g = new PlaneGeometry(6.5, 2.0);
        const m = new MeshBasicMaterial({ color: new Color(hex).multiplyScalar(mult), side: DoubleSide });
        const p = new Mesh(g, m);
        p.position.set(...dir).normalize().multiplyScalar(12);
        p.lookAt(0, 0, 0);
        sc.add(p);
        cleanups.push({ g, m });
      }
      const tex = pmrem.fromScene(sc, 0.035).texture;
      for (const c of cleanups) { c.g.dispose(); c.m.dispose(); }
      return tex;
    };

    this.envDay?.dispose();
    this.envSunset?.dispose();
    this.envNight?.dispose();
    this.envDay = bake(0x4a82d4, 0xdcecff, 0x2a2e33, 0xfff3dc, [0.5, 0.72, 0.48], [[0xffffff, [-0.5, 0.55, -0.5], 1.3]]);
    this.envSunset = bake(0x2d245c, 0xff7852, 0x1e1828, 0xffb366, [-0.7, 0.25, 0.65], [[0xff4ea8, [0.6, 0.35, -0.6], 2.2], [0xffaa44, [-0.6, 0.3, 0.6], 2.4]]);
    this.envNight = bake(0x0b1029, 0x261d46, 0x0c0e14, 0x9ec0ff, [0.4, 0.65, -0.6], [
      [0xff3d9a, [0.7, 0.22, 0.5], 3.4],
      [0x28d6ff, [-0.7, 0.25, -0.5], 3.2],
      [0xffb85c, [0.1, 0.45, -0.8], 2.8],
      [0xffb85c, [-0.2, 0.42, 0.8], 2.6],
    ]);
    pmrem.dispose();
    this.envSlot = 'day';
    this.envMap = this.envDay;
    this.material.envMap = this.envMap;
    this.material.needsUpdate = true;
  }

  /** Switch car PMREM environment cleanly across Day, Golden Sunset & Synthwave Night. */
  setTimeOfDay(hour: number, night: number, intensity: number): void {
    this.material.envMapIntensity = intensity;
    const isSunset = night > 0.12 && night < 0.78 && (hour > 16.5 || hour < 8.0);
    const nextSlot: 'day' | 'sunset' | 'night' = night >= 0.72 ? 'night' : isSunset ? 'sunset' : 'day';
    if (nextSlot !== this.envSlot) {
      this.envSlot = nextSlot;
      const nextTex = nextSlot === 'night' ? this.envNight : nextSlot === 'sunset' ? this.envSunset : this.envDay;
      if (nextTex && this.material.envMap !== nextTex) {
        this.envMap = nextTex;
        this.material.envMap = nextTex;
      }
    }
  }

  /** How strongly paint and glass reflect (follows the time of day). */
  set envIntensity(v: number) {
    this.material.envMapIntensity = v;
  }

  /** A new car (its root goes in the scene; place it like any object). */
  create(archetype: VehicleArchetype, paint: ColorRepresentation): CarMesh {
    this.readyModel(archetype);
    const car = createCarMesh(archetype, new Color(paint));
    car.underglow = pickUnderglow(archetype, this.roll(), this.roll());
    car.wear = carWear(archetype, this.wearRoll());
    this.records.push({ car, x: 0, z: 0, speed: 0, brake: 0, idle: LIGHTS_LINGER, tracked: false });
    return car;
  }

  /** Change a car's model or paint (recycling). */
  restyle(car: CarMesh, archetype: VehicleArchetype, paint: ColorRepresentation): void {
    this.readyModel(archetype);
    car.archetype = archetype;
    car.paint.set(paint);
    car.underglow = pickUnderglow(archetype, this.roll(), this.roll());
    car.wear = carWear(archetype, this.wearRoll());
  }

  /** A roll for a car's wear, on its own counter so the neon rolls are as they were. */
  private wearRoll(): number {
    let h = (this.wearRolls++ * 0x85ebca6b + 0x2545f491) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
  }

  private wearRolls = 0;

  /** A uniform roll in [0, 1) for the cars' looks: a hashed counter, so a session's cars repeat run to run. */
  private roll(): number {
    let h = (this.rolls++ * 0x9e3779b1) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  /**
   * Flash a car's red/blue light bar and the coloured wash on the road
   * round it (police chases), or stop it. Stays until turned off or the car
   * is recycled.
   */
  setSiren(vehicle: { mesh: CarMesh }, on: boolean): void {
    setSiren(vehicle, on);
  }

  /** A bike's seat from vehicles.glb (the rider's hips, in its own frame), once loaded. */
  seat(archetype: VehicleArchetype): readonly [number, number, number] | undefined {
    return this.models?.seat(archetype);
  }

  /** An archetype's model size and top silhouette (undefined until vehicles.glb has loaded). */
  dims(archetype: VehicleArchetype): CarDims | undefined {
    return this.models?.dims(archetype);
  }

  /** vehicles.glb arrived: every car switches from the placeholder boxes to its model. */
  setModels(models: VehicleModels): void {
    this.models = models;
    if (models.decals) decals.value = models.decals;
    // A model left for later (another map's) keeps its placeholder until a car of it is made.
    for (const [archetype, am] of this.meshes) if (!models.deferred(archetype)) this.useGeometry(am, archetype);
    this.uploadAll = true;
  }

  /** A car of a model left out is being made: fetch the models left out, and give their meshes them once in (a placeholder till then). */
  private readyModel(archetype: VehicleArchetype): void {
    const models = this.models;
    if (!models?.deferred(archetype)) return;
    const waiting = [...this.meshes.keys()].filter((a) => models.deferred(a));
    models.fetchLater(() => {
      if (this.models !== models) return;
      for (const a of waiting) this.useGeometry(this.meshFor(a), a);
    });
  }

  /**
   * Write every visible car into the instance buffers, its contact shadow,
   * and its lights. Call once per frame before rendering.
   */
  flush(view: Rect, dt: number, shadows: ContactShadows, glows: GlowSprites): void {
    const list = this.meshList;
    for (let k = 0; k < list.length; k++) list[k].count = 0;
    const night = worldUniforms.uNight.value;
    const time = worldUniforms.uTime.value;
    let live = 0;
    let drawn = 0;
    // The light bars nearest the view's middle, for the wash on walls and road (shaderLib uSirens).
    const vx = (view.minX + view.maxX) / 2;
    const vz = (view.minZ + view.maxZ) / 2;
    const reach2 = ((view.maxX - view.minX) / 2 + 20) ** 2 + ((view.maxZ - view.minZ) / 2 + 20) ** 2;
    const sirens = worldUniforms.uSirens.value;
    for (let k = 0; k < SIREN_SLOTS; k++) this.sirenD2[k] = Infinity;
    for (const rec of this.records) {
      const car = rec.car;
      if (!isShown(car.root)) {
        rec.tracked = false;
        continue;
      }
      live++;
      car.root.updateWorldMatrix(true, false);
      const e = car.root.matrixWorld.elements;
      const x = e[12];
      const z = e[14];
      const sin = e[8];
      const cos = e[10];
      this.track(rec, x, z, sin, cos, dt);
      if (car.siren && !car.charred) {
        const d2 = (x - vx) ** 2 + (z - vz) ** 2;
        if (d2 < reach2) {
          // Keep the nearest SIREN_SLOTS: replace the farthest held.
          let worst = 0;
          for (let k = 1; k < SIREN_SLOTS; k++) if (this.sirenD2[k] > this.sirenD2[worst]) worst = k;
          if (d2 < this.sirenD2[worst]) {
            this.sirenD2[worst] = d2;
            sirens[worst].set(x, z, look.sirenWash, 0);
          }
        }
      }
      if (x < view.minX - VIEW_MARGIN || x > view.maxX + VIEW_MARGIN || z < view.minZ - VIEW_MARGIN || z > view.maxZ + VIEW_MARGIN) continue;

      const am = this.meshFor(car.archetype);
      if (am.count >= PER_ARCHETYPE) continue;
      const i = am.count++;
      drawn++;
      const lights = !car.charred && rec.idle < LIGHTS_LINGER ? 1 : 0;
      am.mesh.setMatrixAt(i, car.root.matrixWorld);
      am.paint.setXYZ(i, car.paint.r, car.paint.g, car.paint.b);
      am.state.setXYZW(i, car.frontWheels[0]?.rotation.y ?? 0, car.charred ? 0 : rec.brake, car.charred ? 1 : 0, lights);
      am.siren.setX(i, car.siren && !car.charred ? 1 : 0);
      am.wear.setXYZ(i, car.wear, car.damage, car.paint.r * 7.13 + car.paint.b * 3.71 + car.wear * 11.3);

      const d = am.dims;
      const heading = Math.atan2(sin, cos);
      const mid = (d.front - d.rear) / 2;
      // Off the ground (a ramp, a jump) the shadow stays on the road, softer and fainter with height (on a bridge's deck, the deck's the road).
      const fy = car.floor ?? 0;
      const lift = Math.max(0, e[13] - fy);
      shadows.add(x + sin * mid, z + cos * mid, heading, d.halfWidth * 0.98, (d.front + d.rear) / 2, 0.45 + lift * 0.25, 0.62 / (1 + lift * 0.35), fy);
      this.addLights(glows, car, rec, d, x, z, sin, cos, heading, night * lights, time);
      if (car.underglow >= 0 && !car.charred) this.addUnderglow(glows, car.underglow, d, x, z, sin, cos, heading, mid, night, time, fy);
    }
    for (let k = 0; k < SIREN_SLOTS; k++) if (this.sirenD2[k] === Infinity) sirens[k].z = 0;
    for (let k = 0; k < list.length; k++) {
      const am = list[k];
      const n = am.count;
      am.mesh.count = n;
      am.mesh.visible = n > 0 || this.uploadAll;
      // An empty archetype's mesh is hidden, so there is nothing to upload.
      if (n === 0 && !this.uploadAll) continue;
      uploadRange(am.mesh.instanceMatrix, n);
      uploadRange(am.paint, n);
      uploadRange(am.state, n);
      uploadRange(am.siren, n);
      uploadRange(am.wear, n);
    }
    this.uploadAll = false;
    this.live = live;
    this.drawn = drawn;
  }

  /** Follow a car's motion: forward speed, braking (hard deceleration) and how long it's been still. */
  private track(rec: CarRecord, x: number, z: number, sin: number, cos: number, dt: number): void {
    if (rec.tracked && dt > 0) {
      const forward = ((x - rec.x) * sin + (z - rec.z) * cos) / dt;
      const accel = (forward - rec.speed) / dt;
      rec.speed += (forward - rec.speed) * Math.min(1, dt * 12);
      const braking = Math.abs(rec.speed) > 0.6 && accel * Math.sign(rec.speed) < -4 ? 1 : 0;
      rec.brake += (braking - rec.brake) * Math.min(1, dt * (braking ? 14 : 3));
      rec.idle = Math.abs(rec.speed) > 0.4 ? 0 : rec.idle + dt;
    } else {
      rec.speed = 0;
      rec.brake = 0;
    }
    rec.x = x;
    rec.z = z;
    rec.tracked = true;
  }

  /** Neon under the body: faint by day, bright at night, a slow breath. */
  private addUnderglow(glows: GlowSprites, hex: number, d: CarDims, x: number, z: number, sin: number, cos: number, heading: number, mid: number, night: number, time: number, fy: number): void {
    const k = (0.3 + 0.7 * night) * 0.9 * (1 + 0.08 * Math.sin(time * 2.6 + x * 0.1)) * look.underglow;
    const r = (((hex >> 16) & 255) / 255) ** 2.2 * k;
    const g = (((hex >> 8) & 255) / 255) ** 2.2 * k;
    const b = ((hex & 255) / 255) ** 2.2 * k;
    // An oval pool well past the body's outline: the body hides the middle, the rim shows round it.
    glows.addFlat(x + sin * mid, fy + 0.05, z + cos * mid, heading, d.halfWidth * 2 + 3, d.front + d.rear + 3, r, g, b, GLOW.disc);
  }

  private addLights(
    glows: GlowSprites,
    car: CarMesh,
    rec: CarRecord,
    d: CarDims,
    x: number,
    z: number,
    sin: number,
    cos: number,
    heading: number,
    beams: number,
    time: number,
  ): void {
    // Up on a bridge's deck, the pools and flares go up with the car.
    const fy = car.floor ?? 0;
    // The LOOK panel's HEADLIGHTS: beams, flares and tail lights (not the light they cast).
    const hl = look.headlights;
    if (beams > 0.01) {
      // Beam on the road ahead, and flares at the lamps themselves. The cone's
      // lamps sit at ±BEAM_LAMP of its half-width, so its width puts them on this model's.
      const reach = 13;
      const width = Math.min(10, Math.max(4.5, (2 * d.lampX) / BEAM_LAMP));
      glows.addFlat(x + sin * (d.front + reach / 2 - 0.3), fy + 0.07, z + cos * (d.front + reach / 2 - 0.3), heading, width, reach, 0.34 * beams * hl, 0.29 * beams * hl, 0.2 * beams * hl, GLOW.cone);
      for (let side = -1; side <= 1; side += 2) {
        const lx = x + sin * (d.front - 0.1) + cos * side * d.lampX;
        const lz = z + cos * (d.front - 0.1) - sin * side * d.lampX;
        glows.addFlat(lx, fy + 0.8, lz, heading, 1.1, 1.1, 0.9 * beams * hl, 0.8 * beams * hl, 0.6 * beams * hl, GLOW.disc);
      }
    }
    const tail = (0.55 * beams + 1.5 * rec.brake) * hl;
    if (tail > 0.02) {
      glows.addFlat(x - sin * (d.rear + 0.2), fy + 0.75, z - cos * (d.rear + 0.2), heading, d.halfWidth * 2.3, 0.9, tail, 0.06 * tail, 0.04 * tail, GLOW.bar);
      // At speed, a light trail streaming off them (carNeon.ts).
      const trail = beams > 0.05 ? trailLength(rec.speed) : 0;
      if (trail > 0) {
        const k = 0.22 * beams * tail * look.underglow;
        glows.addFlat(x - sin * (d.rear + trail / 2), fy + 0.72, z - cos * (d.rear + trail / 2), heading + Math.PI, d.halfWidth * 1.7, trail, k, 0.02 * k, 0.06 * k, GLOW.beam);
      }
      // At night, their red smeared on the damp road behind (ground.ts's sheen).
      const wet = tail * beams;
      if (wet > 0.02) {
        const len = 2.6 + 1.6 * rec.brake;
        glows.addFlat(x - sin * (d.rear + len / 2), fy + 0.06, z - cos * (d.rear + len / 2), heading + Math.PI, d.halfWidth * 1.9, len, 0.22 * wet, 0.015 * wet, 0.04 * wet, GLOW.beam);
      }
    }
    if (car.siren && !car.charred) {
      const phase = (time * 2.5) % 1;
      const blue = phase < 0.5;
      const side = blue ? 1 : -1;
      const top = d.height + 0.15;
      // A police bike's lights are smaller and closer together than a car's light bar.
      const size = Math.min(1, d.halfWidth / 0.9);
      const bx = x + cos * side * 0.45 * size;
      const bz = z - sin * side * 0.45 * size;
      const r = blue ? 0.15 : 2.2;
      const g = blue ? 0.45 : 0.1;
      const b = blue ? 2.6 : 0.08;
      const flare = 2.2 * (0.5 + 0.5 * size);
      glows.addFlat(bx, fy + top, bz, heading, flare, flare, r, g, b, GLOW.disc);
      // Wash on the road around the car.
      const wash = 0.18 + 0.22 * worldUniforms.uNight.value;
      const pool = 11 * (0.55 + 0.45 * size);
      glows.addFlat(x, fy + 0.08, z, heading, pool, pool, r * wash, g * wash, b * wash, GLOW.disc);
    }
  }

  private meshFor(archetype: VehicleArchetype): ArchetypeMesh {
    let am = this.meshes.get(archetype);
    if (am) return am;
    const mesh = new InstancedMesh(this.placeholder, this.material, PER_ARCHETYPE);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false; // culled per car in flush()
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = CAR_DEPTH;
    mesh.count = 0;
    mesh.name = `cars_${archetype}`;
    const attr = (size: number) => new InstancedBufferAttribute(new Float32Array(PER_ARCHETYPE * size), size).setUsage(DynamicDrawUsage);
    am = { mesh, paint: attr(3), wear: attr(3), state: attr(4), siren: attr(1), dims: dimsOf(this.placeholder), count: 0 };
    this.meshes.set(archetype, am);
    this.meshList.push(am);
    this.useGeometry(am, archetype);
    this.root.add(mesh);
    return am;
  }

  /** Point an archetype's mesh at its model (or the placeholder), carrying the instance attributes over. */
  private useGeometry(am: ArchetypeMesh, archetype: VehicleArchetype): void {
    const source: BufferGeometry = this.models?.geometry(archetype) ?? this.placeholder;
    const geo = source.clone();
    geo.setAttribute('aPaint', am.paint);
    geo.setAttribute('aState', am.state);
    geo.setAttribute('aSiren', am.siren);
    geo.setAttribute('aWear', am.wear);
    const old = am.mesh.geometry;
    am.mesh.geometry = geo;
    if (old !== this.placeholder) old.dispose();
    am.dims = this.models?.dims(archetype) ?? dimsOf(this.placeholder);
  }
}

/** Turn a car's light bar (and the blue/red wash around it) on or off. */
export function setSiren(vehicle: { mesh: CarMesh }, on: boolean): void {
  vehicle.mesh.siren = on;
}

/**
 * A car's age and knocks (fragment; p = model space, y up, z along the car;
 * wear = (wear, damage, seed, how much: 1 paint, 0.5 trim)): road grime
 * rising from the sills, dust on the roof, rust round the arches on the
 * beaters, and with damage, scuffs and scratches down to primer plus dents
 * (out: carDent, the normal's crumple) toward the bumpers where cars hit.
 */
const CAR_WEAR_GLSL = /* glsl */ `
float carNoise(vec3 p, float k, float seed) {
  return (ubNoise(p.xy * k + seed) + ubNoise(p.zy * k + seed * 1.7 + 5.0) + ubNoise(p.xz * k + seed * 2.3 + 11.0)) / 3.0;
}
vec3 carWear(vec3 col, vec3 p, vec4 w, out float dent) {
  float wear = w.x * w.w;
  float dmg = w.y * w.w;
  float seed = fract(w.z) * 40.0;
  // Grime: a brown-grey film thickest low down, in blotches.
  float low = 1.0 - smoothstep(0.25, 0.95, p.y);
  float blotch = carNoise(p, 1.6, seed);
  float grime = clamp(wear * (0.35 + 0.9 * low) * (0.55 + 0.9 * blotch), 0.0, 0.85);
  vec3 dirt = vec3(0.16, 0.13, 0.1);
  col = mix(col, dirt * (0.8 + 0.4 * blotch), grime * 0.75);
  // Dust settles on the roof and bonnet: lighter, flatter.
  col = mix(col, vec3(0.42, 0.39, 0.34), wear * 0.25 * smoothstep(1.0, 1.4, p.y) * blotch);
  // Rust: orange-brown eating out from the sills and arches on the oldest cars.
  float rustAt = carNoise(p, 7.0, seed + 3.0) + low * 0.3 - (0.72 + (1.0 - wear) * 0.4);
  float rust = smoothstep(0.0, 0.03, rustAt) * step(0.55, wear);
  col = mix(col, vec3(0.2, 0.06, 0.02) * (0.7 + 0.6 * carNoise(p, 11.0, seed)), rust);
  // Damage shows all over (the camera sees the bonnet and roof), worst toward the ends (|z|) where cars hit.
  float ends = smoothstep(0.2, 1.0, abs(p.z) / 2.4);
  float hit = dmg * (0.6 + 0.4 * ends) * (0.6 + 0.8 * carNoise(p, 0.9, seed + 7.0));
  // Scratches: bold scrapes along noise contours, down to bright primer.
  float line = 1.0 - smoothstep(0.02, 0.05, abs(carNoise(p * vec3(0.35, 3.0, 0.35), 3.0, seed + 13.0) - 0.5));
  float scratch = line * smoothstep(0.2, 0.55, hit);
  col = mix(col, vec3(0.62, 0.62, 0.6), scratch * 0.85);
  // Dents: dark creased patches, and scuffed, dulled paint where it's been hit hardest.
  float crease = smoothstep(0.54, 0.6, carNoise(p, 2.2, seed + 17.0)) * smoothstep(0.25, 0.7, hit);
  col *= (1.0 - 0.5 * crease) * (1.0 - 0.3 * smoothstep(0.45, 1.0, hit));
  dent = 0.9 * smoothstep(0.3, 0.9, hit);
  return col;
}`;

function carMaterial(): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ roughness: 0.5, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    useWorldUniforms(shader);
    shader.uniforms.uDecals = decals;
    shader.vertexShader = after(
      shader.vertexShader,
      '#include <common>',
      `attribute vec3 aColor;
      attribute vec2 aDecalUv;
      attribute float aKind;
      attribute vec3 aWheel;
      attribute vec3 aPaint;
      attribute vec4 aState;
      attribute float aSiren;
      attribute vec3 aWear;
      uniform float uTime;
      uniform float uNight;
      uniform float uWetness;
      varying vec3 vCarColor;
      varying vec3 vCarEmissive;
      varying vec3 vCarSurf;
      varying vec3 vCarWorld;
      varying vec3 vCarNormal;
      varying vec3 vCarDecal;
      varying vec3 vCarLocal;
      varying vec4 vCarWear;`,
    );
    shader.vertexShader = replace(
      shader.vertexShader,
      '#include <beginnormal_vertex>',
      `float carC = cos(aState.x);
      float carS = sin(aState.x);
      #include <beginnormal_vertex>
      if (aWheel.z > 0.5) objectNormal = vec3(carC * objectNormal.x + carS * objectNormal.z, objectNormal.y, -carS * objectNormal.x + carC * objectNormal.z);`,
    );
    shader.vertexShader = after(
      shader.vertexShader,
      '#include <begin_vertex>',
      `if (aWheel.z > 0.5) {
        vec2 wd = transformed.xz - aWheel.xy;
        transformed.xz = aWheel.xy + vec2(carC * wd.x + carS * wd.y, -carS * wd.x + carC * wd.y);
      }`,
    );
    shader.vertexShader = after(
      shader.vertexShader,
      '#include <project_vertex>',
      `int kind = int(aKind + 0.5);
      float charred = aState.z;
      float lights = aState.w * uNight;
      float blink = step(0.5, fract(uTime * 2.5));
      vec3 col = kind == 0 ? aPaint : aColor;
      vec3 surf = vec3(0.55, 0.0, 0.25); // roughness, metalness, reflection
      vec3 emis = vec3(0.0);
      if (kind == 0) surf = vec3(0.3, 0.0, 1.0);
      else if (kind == 1) {
        // Sloped glass faces the sky's bright studio panels: reflect less the more it looks up, or rear windows read as white slabs.
        float up = normalize(mat3(modelMatrix * instanceMatrix) * objectNormal).y;
        surf = vec3(0.06, 0.0, mix(1.5, 0.12, smoothstep(0.3, 0.75, up)));
      }
      else if (kind == 2) { surf = vec3(0.2, 0.0, 0.6); emis = vec3(1.0, 0.86, 0.62) * (0.06 + 2.6 * lights); }
      else if (kind == 3) { surf = vec3(0.25, 0.0, 0.6); emis = vec3(1.0, 0.06, 0.03) * (0.05 + 0.9 * lights + 2.4 * aState.y); }
      else if (kind == 4) surf = vec3(0.92, 0.0, 0.06);
      else if (kind == 5) surf = vec3(0.5, 0.3, 0.35);
      else if (kind == 6) { surf = vec3(0.25, 0.0, 0.6); emis = vec3(0.1, 0.3, 1.0) * aSiren * blink * 4.0; }
      else if (kind == 7) { surf = vec3(0.25, 0.0, 0.6); emis = vec3(1.0, 0.08, 0.05) * aSiren * (1.0 - blink) * 4.0; }
      // Wet: glossier and a touch darker, paint and glass reflecting more (not the tyres).
      if (kind != 4) {
        surf.x *= 1.0 - 0.55 * uWetness;
        surf.z *= 1.0 + 0.6 * uWetness;
        col *= 1.0 - 0.12 * uWetness;
      }
      // Markings (paint only): atlas UV and how much they show (gone on a burnt shell).
      vCarDecal = vec3(aDecalUv, kind == 0 && aDecalUv.x >= 0.0 ? 1.0 - charred : 0.0);
      vCarColor = mix(col, vec3(0.012, 0.011, 0.01), charred);
      vCarEmissive = emis * (1.0 - charred);
      vCarSurf = mix(surf, vec3(0.95, 0.0, 0.03), charred);
      vCarWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
      vCarNormal = normalize(mat3(modelMatrix * instanceMatrix) * objectNormal);
      // Wear and damage (CarMesh.wear, .damage) on the bodywork only (w: 1 paint, 0.5 trim), none on a burnt shell.
      vCarLocal = transformed;
      vCarWear = vec4(aWear, (kind == 0 ? 1.0 : kind == 5 ? 0.5 : 0.0) * (1.0 - charred));`,
    );
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <common>',
      `varying vec3 vCarColor;
      varying vec3 vCarEmissive;
      varying vec3 vCarSurf;
      varying vec3 vCarWorld;
      varying vec3 vCarNormal;
      varying vec3 vCarDecal;
      varying vec3 vCarLocal;
      varying vec4 vCarWear;
      uniform sampler2D uDecals;
      ${UB_COMMON}
      ${UB_STREET_LIGHT}
      ${CAR_WEAR_GLSL}`,
    );
    shader.fragmentShader = replace(
      shader.fragmentShader,
      '#include <color_fragment>',
      `vec3 carCol = vCarColor;
      if (vCarDecal.z > 0.0) {
        vec4 mark = texture2D(uDecals, vCarDecal.xy);
        carCol = mix(carCol, mark.rgb, mark.a * vCarDecal.z);
      }
      float carDent = 0.0;
      if (vCarWear.w > 0.0) carCol = carWear(carCol, vCarLocal, vCarWear, carDent);
      diffuseColor.rgb = carCol * ubCloudShade(vCarWorld.xz);`,
    );
    // Dents: the normal crumpled where the damage is (glints and shading break up).
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <normal_fragment_begin>',
      'if (carDent > 0.0) normal = normalize(normal + carDent * (vec3(ubNoise(vCarLocal.xy * 2.6 + 9.0), ubNoise(vCarLocal.zy * 2.6 + 3.0), ubNoise(vCarLocal.xz * 2.6)) - 0.5));',
    );
    shader.fragmentShader = after(shader.fragmentShader, '#include <roughnessmap_fragment>', 'roughnessFactor = vCarSurf.x;');
    shader.fragmentShader = after(shader.fragmentShader, '#include <metalnessmap_fragment>', 'metalnessFactor = vCarSurf.y;');
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <emissivemap_fragment>',
      // Sun glints + Render Lab dual-lobe clearcoat / metallic micro-flake sheen & optical retroreflection on decals/taillights!
      `vec3 cN = normalize(vCarNormal);
      vec3 cV = normalize(cameraPosition - vCarWorld);
      float cNdv = clamp(dot(cN, cV), 0.0, 1.0);
      float cFres = pow(1.0 - cNdv, 3.0);
      // Clean paint (vCarWear.w > 0.8 & low wear) gets subtle dual-lobe clearcoat, grazing photonic flop & 3D metallic micro-flakes
      float cleanCoat = smoothstep(0.6, 0.95, vCarWear.w) * (1.0 - clamp(vCarWear.x * 1.1 + vCarWear.y * 0.9, 0.0, 0.92));
      vec3 cH = normalize(cV + normalize(uSunDir));
      vec3 fCell = floor(vCarLocal * 62.0);
      float fHash = fract(sin(dot(fCell, vec3(127.1, 311.7, 74.7))) * 43758.5453);
      float flake = smoothstep(0.68, 0.98, fHash) * pow(max(dot(cN, cH), 0.0), 36.0) * (1.0 - uNight * 0.55);
      vec3 coatFlop = mix(uSkyTint, vec3(0.95, 0.45, 0.88), uNight * 0.55) * cFres * 0.22 * cleanCoat;
      // Optical corner-cube retroreflection on emergency livery decals & rear reflectors (pops sharply at dusk/night)
      float retroMask = vCarDecal.z > 0.5 ? smoothstep(0.45, 0.85, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b))) : 0.0;
      float vdl = max(dot(cV, normalize(uSunDir)), 0.0);
      float retro = retroMask * (pow(vdl, 42.0) * (1.0 - uNight) * 1.8 + smoothstep(0.22, 0.72, cNdv) * (0.14 + 0.55 * uNight));
      totalEmissiveRadiance = vCarEmissive + diffuseColor.rgb * (ubStreetLight(vCarWorld, cN) + retro) + coatFlop + vec3(1.0, 0.97, 0.9) * (ubGlint(vCarWorld, cN, 60.0) * 3.5 + flake * 1.35 * cleanCoat) * vCarSurf.z * (1.0 - vCarSurf.x);`,
    );
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <lights_fragment_maps>',
      'radiance *= vCarSurf.z;\niblIrradiance *= 0.2;',
    );
  };
  mat.customProgramCacheKey = () => 'curbside-cars';
  return mat;
}

/** Visible and in the scene (an ancestor hidden hides it too). */
function isShown(o: Object3D): boolean {
  let p: Object3D | null = o;
  while (p) {
    if (!p.visible) return false;
    if (!p.parent) return (p as { isScene?: boolean }).isScene === true;
    p = p.parent;
  }
  return false;
}

import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  Euler,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
  Vector4,
  type BufferGeometry,
  type Material,
} from 'three';
import { BREACH_FRAGMENT_GLSL, BREACH_VERTEX_GLSL, breachUniforms } from '../render/breachScars';
import { shaderLookGlsl } from '../render/lookTuning';
import { UB_COMMON, UB_LAMP_LIST, UB_SEE_THROUGH, UB_STREET_LIGHT, after, seeThroughCut, seeThroughKey, replace, useWorldUniforms, worldUniforms } from '../render/shaderLib';
import { BLOCKS_PER_SIDE, BLOCK_SIZE, HALF_EXTENT, type Building, type City, type Rect } from './city';
import { SHOP_WORDS, SHOP_WORD_MAX, awningSign } from './shopSigns';
import { pixelInkGlsl, pixelWordsGlsl } from '../render/pixelFont';
import { AWNING_DEPTH, AWNING_HEIGHT, planBuildings, NEON_ANIM, type BuildingPlan, type NeonAnim, type RoofNeon, type RoofProp, type Side } from './buildingPlans';
import { DISTRICTS, DISTRICT_STYLES, ROOF_TYPES, type District, type RoofType } from './districts';
import { LAMP_ARM, LAMP_HEIGHT, generateStreetLamps } from './streetLamps';
import { planSearchlights } from './searchlights';
import { planSteamVents } from './steamVents';
import { STRING_PALETTES, planStringLights, spanHeight, type StringSpan } from './stringLights';

/** Blocks per render chunk along each axis (4 → 256 m chunks, 16 chunks). */
const CHUNK_BLOCKS = 4;
const CHUNK_SIZE = CHUNK_BLOCKS * BLOCK_SIZE;
/** Chunks per side on a map file's city (any size up to the 2 km cap). */
const MAX_CHUNKS = 8;

/**
 * Where a city's chunks lie and what's drawn besides its buildings: the
 * grid's street lamps, string lights and steam vents and its boundary walls
 * (a map file's lamps are street props and it has no walls).
 */
export interface CityMeshLayout {
  minX: number;
  minZ: number;
  chunks: number;
  grid: boolean;
}

/** The grid city's layout: its 256 m chunks from the corner. */
const GRID_LAYOUT: CityMeshLayout = { minX: -HALF_EXTENT, minZ: -HALF_EXTENT, chunks: BLOCKS_PER_SIDE / CHUNK_BLOCKS, grid: true };

/** A map file's city: chunks over its buildings' extent. */
export function graphLayout(buildings: readonly Rect[]): CityMeshLayout {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const b of buildings) {
    minX = Math.min(minX, b.minX);
    minZ = Math.min(minZ, b.minZ);
    maxX = Math.max(maxX, b.maxX);
    maxZ = Math.max(maxZ, b.maxZ);
  }
  if (!buildings.length) minX = minZ = maxX = maxZ = 0;
  const chunks = Math.min(MAX_CHUNKS, Math.max(1, Math.ceil(Math.max(maxX - minX, maxZ - minZ) / CHUNK_SIZE)));
  return { minX, minZ, chunks, grid: false };
}

/** Roof colours (sRGB) by roof type; one is picked per building. */
const ROOF_COLOURS: Readonly<Record<RoofType, readonly string[]>> = {
  tar: ['#4a4744', '#43424a', '#544d46', '#474240'],
  gravel: ['#a69e90', '#9c978e', '#b4ab99', '#8f8a80'],
  metal: ['#8f9aa1', '#a4aaad', '#7e8a86', '#8a6a50'],
  garden: ['#5b7f3c', '#4e7535', '#668a42'],
  membrane: ['#cfd1cd', '#c7ccd0', '#d8d3c8'],
  terracotta: ['#b4552f', '#a6472b', '#bf6a3a', '#9c4a30'],
  helipad: ['#8c8f92', '#979a9b'],
};

const PROP_COLOURS: Readonly<Record<RoofProp['kind'], readonly string[]>> = {
  ac: ['#b9bcbd', '#a9adb0', '#c4c2bb'],
  vent: ['#8d9396', '#9da1a3', '#7f8486'],
  tank: ['#9a7148', '#8c6a46', '#a9aeb0'],
  chimney: ['#8a4a3a', '#7c4436', '#6f6a66'],
  solar: ['#22355a', '#1d2f4f'],
  dish: ['#d8d8d4'],
  antenna: ['#7f8486'],
  housing: [],
};
const LAMP_POST = '#535b5f';
const HOUSING_GREY = new Color('#8e8c88');
const LAMP_HEAD = '#ffe2b0';
const LAMP_GLOW = '#ff9a3c';
/** A lamp's halo: its size across and its height (setLampHalo finds it by where it hangs). */
const LAMP_HALO_SIZE = 2.8;
const LAMP_HALO_Y = LAMP_HEIGHT - 0.12;

/**
 * What a chunk is made of: one instanced mesh each. `standins`, `cylinders`
 * and `canopies` hold box-and-cylinder stand-ins for things props.glb models
 * (street lamps, rooftop kit, trees): shown until the models arrive.
 */
type PartName = 'buildings' | 'boxes' | 'standins' | 'cylinders' | 'canopies' | 'glows';
const STANDIN_PARTS: readonly PartName[] = ['standins', 'cylinders', 'canopies'];

/** Rooftop props drawn as props.glb models (the rest, chimneys and solar panels, stay boxes). */
export const MODELLED_ROOF_PROPS: ReadonlySet<RoofProp['kind']> = new Set(['ac', 'vent', 'tank', 'dish', 'antenna', 'housing']);

export interface CityMesh {
  root: Group;
  /** Per frame: hide the night-only glow meshes by day (saves their draw calls). */
  update(night: number): void;
  /** props.glb arrived and its models are drawn (render/worldProps.ts): drop the stand-ins for good. */
  hideStandIns(): void;
  /**
   * The destruction test's craters in the building shader (render/breachScars.ts):
   * a define, so with the test off the city draws with the program it always
   * had. Switching on compiles a variant once (precompile it while paused);
   * switching back reuses the original.
   */
  setBreaches(on: boolean): void;
  /** Switch a street lamp's night halo (its head at x, z) off or back on: a car knocked its post down (render/poleFx.ts). */
  setLampHalo(x: number, z: number, on: boolean): void;
  /**
   * The map editor's live rebuild: build `city` again and swap in only the
   * 256 m chunks whose contents changed (same geometries and materials, so
   * no new shader programs). Returns how many chunks were rebuilt.
   */
  rebuild(city: City, plans: readonly BuildingPlan[]): number;
}

/**
 * Turns a City into a handful of instanced meshes per 256 m chunk (each with
 * its own bounding sphere, so three.js culls whole chunks):
 * - buildings: one box per building, dressed entirely in the building shader
 *   (windows aligned to the corners, floor ledges, shopfronts, roofs);
 * - boxes: chimneys, solar panels, awnings and neon tubes;
 * - glows (night only): lamp halos and neon light spilling on the sidewalk;
 * - stand-ins until props.glb is in: street-lamp posts and rooftop AC units,
 *   stair housings, dishes and antennas (boxes), vents, water tanks and tree
 *   trunks (cylinders), tree canopies.
 * A typical view touches 1–2 chunks: 3 draw calls each once the models are
 * in (the models themselves are a handful of instanced families city-wide).
 */
export function createCityMesh(city: City, plans: readonly BuildingPlan[] = planBuildings(city), layout: CityMeshLayout = GRID_LAYOUT): CityMesh {
  const root = new Group();
  root.name = 'city';

  const unitBox = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const cylinder = new CylinderGeometry(0.5, 0.5, 1, 10).translate(0, 0.5, 0);
  const canopyGeo = new IcosahedronGeometry(1, 0);
  const glowGeo = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

  const buildingMat = buildingMaterial();
  const propMat = propMaterial();
  const canopyMat = new MeshLambertMaterial({ flatShading: true });
  const glowMat = glowMaterial();

  const parts: Record<PartName, [BufferGeometry, Material, string[]]> = {
    buildings: [unitBox, buildingMat, ['aRoofColor:3', 'aInfo:4']],
    boxes: [unitBox, propMat, ['aGlow:1']],
    standins: [unitBox, propMat, ['aGlow:1']],
    cylinders: [cylinder, propMat, ['aGlow:1']],
    canopies: [canopyGeo, canopyMat, []],
    glows: [glowGeo, glowMat, []],
  };
  const glowMeshes = new Set<InstancedMesh>();
  const standIns = new Set<InstancedMesh>();
  let standInsGone = false;
  /** Each chunk's group and a hash of what went into it (a rebuild swaps the ones that differ). */
  const mounted = new Map<number, { group: Group; hash: string }>();

  const mount = (key: number, c: ChunkBuilder) => {
    const group = c.build(parts);
    for (const mesh of [...group.children] as InstancedMesh[]) {
      if (STANDIN_PARTS.includes(mesh.userData.part)) {
        // The models are already in (a live rebuild): no stand-ins.
        if (standInsGone) {
          mesh.removeFromParent();
          disposeChunkMesh(mesh, parts);
          continue;
        }
        standIns.add(mesh);
      }
      if (mesh.userData.part === 'glows') glowMeshes.add(mesh);
      else {
        mesh.castShadow = true;
        mesh.receiveShadow = mesh.userData.part !== 'canopies';
      }
    }
    root.add(group);
    mounted.set(key, { group, hash: c.hash() });
  };
  const unmount = (key: number) => {
    const old = mounted.get(key);
    if (!old) return;
    for (const mesh of old.group.children as InstancedMesh[]) {
      standIns.delete(mesh);
      glowMeshes.delete(mesh);
      disposeChunkMesh(mesh, parts);
    }
    old.group.removeFromParent();
    mounted.delete(key);
  };

  for (const [key, c] of fillChunks(city, plans, layout)) mount(key, c);
  if (layout.grid) root.add(boundaryWallMesh(city, unitBox, propMat));

  return {
    root,
    update(night: number) {
      const show = night > 0.02;
      for (const g of glowMeshes) g.visible = show;
    },
    hideStandIns() {
      // Out of the scene altogether (not just hidden), so nothing ever draws or re-uploads them.
      for (const m of standIns) {
        m.removeFromParent();
        m.dispose();
      }
      standIns.clear();
      standInsGone = true;
    },
    rebuild(next: City, nextPlans: readonly BuildingPlan[]) {
      const built = fillChunks(next, nextPlans, layout);
      let n = 0;
      for (const key of new Set([...mounted.keys(), ...built.keys()])) {
        const c = built.get(key);
        if (c && mounted.get(key)?.hash === c.hash()) continue;
        unmount(key);
        if (c) mount(key, c);
        n++;
      }
      return n;
    },
    setLampHalo(x: number, z: number, on: boolean) {
      // Rare (a knock, a restore): find the halo by where it hangs and squash it flat to nothing, or back.
      for (const mesh of glowMeshes) {
        const sphere = mesh.boundingSphere;
        if (sphere && (sphere.center.x - x) ** 2 + (sphere.center.z - z) ** 2 > (sphere.radius + 2) ** 2) continue;
        const e = mesh.instanceMatrix.array;
        for (let i = 0; i < mesh.count; i++) {
          const o = i * 16;
          if (Math.abs(e[o + 12] - x) > 0.05 || Math.abs(e[o + 14] - z) > 0.05 || Math.abs(e[o + 13] - LAMP_HALO_Y) > 0.05) continue;
          e[o] = on ? LAMP_HALO_SIZE : 0;
          e[o + 5] = on ? 1 : 0;
          e[o + 10] = on ? LAMP_HALO_SIZE : 0;
          mesh.instanceMatrix.addUpdateRange(o, 16);
          mesh.instanceMatrix.needsUpdate = true;
          return;
        }
      }
    },
    setBreaches(on: boolean) {
      if (on === (buildingMat.defines?.CURBSIDE_BREACH !== undefined)) return;
      buildingMat.defines = on ? { CURBSIDE_BREACH: '' } : {};
      buildingMat.needsUpdate = true;
    },
  };
}

/** Everything the city draws, sorted into 256 m chunks by key (cx · chunks + cz). */
function fillChunks(city: City, plans: readonly BuildingPlan[], layout: CityMeshLayout): Map<number, ChunkBuilder> {
  const chunks = new Map<number, ChunkBuilder>();
  const clampChunk = (c: number) => Math.max(0, Math.min(layout.chunks - 1, c));
  const chunkFor = (x: number, z: number) => {
    const cx = clampChunk(Math.floor((x - layout.minX) / CHUNK_SIZE));
    const cz = clampChunk(Math.floor((z - layout.minZ) / CHUNK_SIZE));
    const key = cx * layout.chunks + cz;
    let c = chunks.get(key);
    if (!c) chunks.set(key, (c = new ChunkBuilder(`chunk_${cx}_${cz}`)));
    return c;
  };

  const color = new Color();
  const roof = new Color();
  const m = new Matrix4();
  city.buildings.forEach((b, i) => {
    const plan = plans[i];
    const c = chunkFor((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2);
    // The station and the hospital (world/civic.ts) are white, their band and doors drawn by the shader (aInfo.z's bits 4-7).
    if (b.civic) color.set(CIVIC_WALL);
    else wallColour(b.district, b.tint, color);
    roofColour(plan, roof);
    const civic = b.civic ? (CIVIC_CODE[b.civic] << 4) | ((b.front ?? 0) << 6) : 0;
    c.add('buildings', boxMatrix(b, 0, b.height, m), color, [
      roof.r,
      roof.g,
      roof.b,
      ROOF_TYPES.indexOf(plan.roof),
      plan.seed,
      plan.shopSides | civic,
      // Civic walls are plain, not downtown's curtain glass (the white shows, as on Low Key).
      DISTRICTS.indexOf(b.civic ? 'residential' : b.district),
    ]);
    addRoofProps(c, plan, color, m);
    for (const k of plan.roofKit) c.add(k.shape === 'cyl' ? 'cylinders' : 'boxes', boxMatrix(k, k.y0, k.height, m), color.set(k.colour), [k.glow]);
    addShopfronts(c, b, plan, m, city.seed);
    if (b.civic) addCivicSign(c, b, m);
    if (plan.roofNeon) addRoofNeon(c, b, plan.roofNeon, m);
    if (plan.roofPool) addRoofPool(c, b, plan.roofPool, m);
  });

  // Lines between the station's and the hospital's forecourt bays.
  for (const bay of [...(city.station?.bays ?? []), ...(city.hospital?.bays ?? [])]) addBayLines(chunkFor(bay.x, bay.z), bay, m);
  if (layout.grid) {
    for (const lamp of generateStreetLamps()) addLamp(chunkFor(lamp.x, lamp.z), lamp, m);
    for (const s of planStringLights(city.seed)) addStringLights(chunkFor((s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2), s, m);
    // Steam vent grates in the roads (the steam is particles at night, render/steamLook.ts).
    for (const v of planSteamVents(city.seed)) chunkFor(v.x, v.z).add('boxes', m.makeScale(1.0, 0.04, 0.7).setPosition(v.x, 0.0, v.z), color.set('#1d1d22'), [0]);
  }
  // Searchlight housings on downtown's tallest roofs (the beams are glows, render/look.ts).
  for (const s of planSearchlights(city.buildings, plans)) {
    const c = chunkFor(s.x, s.z);
    c.add('boxes', m.makeScale(1.1, 0.6, 1.1).setPosition(s.x, s.y - 1.2, s.z), color.set('#2a2c33'), [0]);
    c.add('boxes', m.makeScale(0.8, 0.8, 0.8).setPosition(s.x, s.y - 0.6, s.z), color.set('#dfe8ff'), [1.6]);
  }

  for (const t of city.trees) {
    const c = chunkFor(t.x, t.z);
    const h = 2.4 + t.radius * 0.6;
    c.add('cylinders', m.makeScale(0.42, h, 0.42).setPosition(t.x, 0, t.z), color.set('#5a4030'), [0]);
    m.makeScale(t.radius, t.radius * 0.8, t.radius).setPosition(t.x, h + t.radius * 0.4, t.z);
    c.add('canopies', m, color.setHSL(0.24 + ((t.x * 7.1 + t.z) % 1) * 0.07, 0.5, 0.27));
  }
  return chunks;
}

/** A chunk mesh's own geometry (a clone, when it has per-instance attributes) and instance buffers; the shared ones stay. */
function disposeChunkMesh(mesh: InstancedMesh, parts: Record<PartName, [BufferGeometry, Material, string[]]>): void {
  const shared = parts[mesh.userData.part as PartName]?.[0];
  if (mesh.geometry !== shared) mesh.geometry.dispose();
  mesh.dispose();
}

// --- Content ---------------------------------------------------------------

/** A building's wall colour (sRGB set, so linear in `out`); rubble chunks match the facade with it. */
export function wallColour(district: District, tint: number, out: Color): Color {
  const walls = DISTRICT_STYLES[district].walls;
  out.set(walls[Math.floor(tint * walls.length) % walls.length]);
  return out.offsetHSL(0, 0, ((tint * 13.7) % 0.06) - 0.03);
}

function roofColour(plan: BuildingPlan, out: Color): Color {
  const options = ROOF_COLOURS[plan.roof];
  return out.set(options[Math.floor(plan.seed * 997) % options.length]);
}

function addRoofProps(c: ChunkBuilder, plan: BuildingPlan, wall: Color, m: Matrix4): void {
  const color = new Color();
  for (const p of plan.props) {
    const options = PROP_COLOURS[p.kind];
    // Modelled kinds are stand-ins until props.glb is in.
    const boxes: PartName = MODELLED_ROOF_PROPS.has(p.kind) ? 'standins' : 'boxes';
    // Stair bulkheads: the wall colour, toned down toward roof grey so loud facades don't shout from the roof.
    if (p.kind === 'housing') color.copy(wall).lerp(HOUSING_GREY, 0.55);
    else color.set(options[Math.floor((p.minX * 3.1 + p.minZ * 1.7) * 10) % options.length]);
    if (p.kind === 'vent' || p.kind === 'tank') {
      const legs = p.kind === 'tank' ? 0.9 : 0;
      if (legs) {
        for (const [lx, lz] of [
          [p.minX + 0.2, p.minZ + 0.2],
          [p.maxX - 0.2, p.minZ + 0.2],
          [p.minX + 0.2, p.maxZ - 0.2],
          [p.maxX - 0.2, p.maxZ - 0.2],
        ]) {
          c.add(boxes, m.makeScale(0.14, legs, 0.14).setPosition(lx, p.y0, lz), color.set('#4a4038'), [0]);
        }
        color.set(options[Math.floor(p.minX * 13) % options.length]);
      }
      c.add('cylinders', boxMatrix(p, p.y0 + legs, p.height, m), color, [0]);
      if (legs) {
        // A narrower, darker lid on top: the classic water-tank cap seen from above.
        const inset = (p.maxX - p.minX) * 0.14;
        const lid = { minX: p.minX + inset, minZ: p.minZ + inset, maxX: p.maxX - inset, maxZ: p.maxZ - inset };
        c.add('cylinders', boxMatrix(lid, p.y0 + legs + p.height, 0.3, m), color.multiplyScalar(0.62), [0]);
      }
    } else if (p.kind === 'solar') {
      // Panels tilted up toward the midday sun (south, +Z).
      tiltedBox(p, p.y0 + 0.2, 0.06, 0.26, m);
      c.add('boxes', m, color, [0]);
    } else {
      c.add(boxes, boxMatrix(p, p.y0, p.height, m), color, [0]);
    }
  }
}

const OUTWARD = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
] as const;

/** The station's and the hospital's walls, their code in the building shader, and their signs' canvas. */
const CIVIC_WALL = '#e8e8e3';
const CIVIC_CODE: Record<NonNullable<Building['civic']>, number> = { police: 1, hospital: 2 };
const CIVIC_SIGN: Record<NonNullable<Building['civic']>, { word: string; colour: string }> = {
  police: { word: 'POLICE', colour: '#1f3f8c' },
  hospital: { word: 'HOSPITAL', colour: '#b5161c' },
};
/** The sign over the doors, m across. */
const CIVIC_SIGN_W = 6.5;

/** A lettered canopy over the station's or the hospital's doors (an awning's slab and lettering: propMaterial). */
function addCivicSign(c: ChunkBuilder, b: Building, m: Matrix4): void {
  const side = (b.front ?? 0) as Side;
  const [ox, oz] = OUTWARD[side];
  const alongX = side === 0 || side === 2;
  const face = side === 0 ? b.minZ : side === 1 ? b.maxX : side === 2 ? b.maxZ : b.minX;
  const mid = alongX ? (b.minX + b.maxX) / 2 : (b.minZ + b.maxZ) / 2;
  const cx = alongX ? mid : face + (ox * AWNING_DEPTH) / 2;
  const cz = alongX ? face + (oz * AWNING_DEPTH) / 2 : mid;
  const yaw = new Quaternion().setFromAxisAngle(UP, Math.atan2(ox, oz));
  const pitch = new Quaternion().setFromAxisAngle(X_AXIS, 0.28);
  m.compose(new Vector3(cx, AWNING_HEIGHT - 0.1, cz), yaw.multiply(pitch), new Vector3(CIVIC_SIGN_W, 0.1, AWNING_DEPTH));
  const sign = CIVIC_SIGN[b.civic!];
  c.add('boxes', m, new Color(sign.colour), [SHOP_SIGN + SHOP_WORDS.indexOf(sign.word as (typeof SHOP_WORDS)[number]) + 1]);
}

/** A parking bay's two side lines, painted on the forecourt. */
function addBayLines(c: ChunkBuilder, bay: { x: number; z: number; heading: number }, m: Matrix4): void {
  const fx = Math.sin(bay.heading);
  const fz = Math.cos(bay.heading);
  const colour = new Color('#d9d9d2');
  for (const s of [-1, 1]) {
    // Across the bay (right of its heading is (fz, -fx)), 1.6 m to each side, 4.8 m long.
    const x = bay.x + fz * 1.6 * s;
    const z = bay.z - fx * 1.6 * s;
    m.makeRotationY(bay.heading).scale(new Vector3(0.12, 0.02, 4.8)).setPosition(x, 0.03, z);
    c.add('boxes', m, colour, [0]);
  }
}

/** Awnings over the sidewalk (lettered and striped: shopSigns.ts), a neon tube along their edge, and the neon's glow on the pavement. */
function addShopfronts(c: ChunkBuilder, b: Building, plan: BuildingPlan, m: Matrix4, citySeed: number): void {
  const color = new Color();
  const yaw = new Quaternion();
  const pitch = new Quaternion();
  for (const s of plan.shopfronts) {
    if (!s.awning) continue;
    const [ox, oz] = OUTWARD[s.side];
    const alongX = s.side === 0 || s.side === 2;
    const face = s.side === 0 ? b.minZ : s.side === 1 ? b.maxX : s.side === 2 ? b.maxZ : b.minX;
    const mid = (s.from + s.to) / 2;
    const width = s.to - s.from;
    // Awning: a thin slab sloping down and out from the wall. Its local +z
    // points out to the street and +x to the right of someone facing the
    // shop, so the lettering (propMaterial) reads from the street.
    const cx = alongX ? mid : face + (ox * AWNING_DEPTH) / 2;
    const cz = alongX ? face + (oz * AWNING_DEPTH) / 2 : mid;
    const slope = 0.28;
    yaw.setFromAxisAngle(UP, Math.atan2(ox, oz));
    pitch.setFromAxisAngle(X_AXIS, slope);
    m.compose(new Vector3(cx, AWNING_HEIGHT - 0.1, cz), yaw.multiply(pitch), new Vector3(width, 0.1, AWNING_DEPTH));
    const sign = awningSign(s, b, citySeed);
    c.add('boxes', m, color.set(s.awning), [SHOP_SIGN + (sign.stripes ? 100 : 0) + sign.word + 1]);
    if (!s.neon) continue;
    const ex = alongX ? mid : face + ox * (AWNING_DEPTH + 0.05);
    const ez = alongX ? face + oz * (AWNING_DEPTH + 0.05) : mid;
    const drop = AWNING_HEIGHT - 0.1 - Math.sin(slope) * (AWNING_DEPTH / 2) - 0.12;
    m.makeScale(alongX ? width : 0.08, 0.08, alongX ? 0.08 : width).setPosition(ex, drop, ez);
    c.add('boxes', m, color.set(s.neon), [2.2]);
    // Coloured light spilling onto the sidewalk.
    const gx = alongX ? mid : face + ox * 2.4;
    const gz = alongX ? face + oz * 2.4 : mid;
    m.makeScale(alongX ? width + 2 : 4.2, 1, alongX ? 4.2 : width + 2).setPosition(gx, 0.04, gz);
    c.add('glows', m, color.set(s.neon).multiplyScalar(0.55));
  }
}

/**
 * aGlow for neon (propMaterial reads it back): the brightness, plus 100 ×
 * the animation (NEON_ANIM), plus 1000 for a painted sign (an advert by
 * day), negative to flicker.
 */
function neonGlow(glow: number, anim: NeonAnim, flicker: boolean, painted = false): number {
  const g = (painted ? PAINTED : 0) + anim * 100 + glow;
  return flicker ? -g : g;
}
const PAINTED = 1000;
/** aGlow of an awning: SHOP_SIGN + 100 if striped + its SHOP_WORDS index + 1 (0 for none). No glow. */
const SHOP_SIGN = 3000;
const UP = new Vector3(0, 1, 0);
const X_AXIS = new Vector3(1, 0, 0);

/** Neon glow (aGlow) of a rooftop tube and sign; see neonGlow. */
const ROOF_TUBE_GLOW = 0.8;
const ROOF_SIGN_GLOW = 0.7;
/** Tube thickness, m: thick enough to read as a line from the camera above. */
const TUBE = 0.2;
/** Halos along a lit edge come in pieces about this long (the glow sprite is round). */
const HALO_PIECE = 7;
/** A roof sign: how tall it is and how far it leans back from upright (its top reaches SIGN_REACH in). */
const SIGN_HEIGHT = 1.5;
const SIGN_LEAN = 0.95;
/** A painted advert is a proper billboard: taller, so it reads from above (its top still within SIGN_REACH). */
const BILLBOARD_HEIGHT = 2.4;

/** Rooftop neon (BuildingPlan.roofNeon): tubes on the street edges and corners, a leaning sign, halos on the roof. */
function addRoofNeon(c: ChunkBuilder, b: Rect & { height: number }, n: RoofNeon, m: Matrix4): void {
  const color = new Color();
  const glow = neonGlow(ROOF_TUBE_GLOW, n.chase ? NEON_ANIM.chase : NEON_ANIM.steady, n.flicker);
  const top = b.height + 0.08;
  for (let side = 0 as Side; side < 4; side = (side + 1) as Side) {
    if (!(n.edges & (1 << side))) continue;
    const [ox, oz] = OUTWARD[side];
    const alongX = side === 0 || side === 2;
    const face = side === 0 ? b.minZ : side === 1 ? b.maxX : side === 2 ? b.maxZ : b.minX;
    const lo = alongX ? b.minX : b.minZ;
    const hi = alongX ? b.maxX : b.maxZ;
    const len = hi - lo + TUBE;
    const ex = alongX ? (lo + hi) / 2 : face + (ox * TUBE) / 2;
    const ez = alongX ? face + (oz * TUBE) / 2 : (lo + hi) / 2;
    m.makeScale(alongX ? len : TUBE, TUBE, alongX ? TUBE : len).setPosition(ex, top, ez);
    c.add('boxes', m, color.set(n.colour), [glow]);
    // The halo on the roof and over the street, in round pieces along the edge.
    const pieces = Math.max(1, Math.round((hi - lo) / HALO_PIECE));
    const step = (hi - lo) / pieces;
    for (let k = 0; k < pieces; k++) {
      const at = lo + step * (k + 0.5);
      m.makeScale(alongX ? step * 1.4 : 3, 1, alongX ? 3 : step * 1.4).setPosition(alongX ? at : face, top + 0.1, alongX ? face : at);
      c.add('glows', m, color.set(n.colour).multiplyScalar(0.2));
    }
  }
  if (n.corners) {
    // Down each corner where two lit edges meet, from the roof to over the awnings.
    const corners: Array<[number, number, number, number]> = [
      [0, 1, b.maxX, b.minZ],
      [1, 2, b.maxX, b.maxZ],
      [2, 3, b.minX, b.maxZ],
      [3, 0, b.minX, b.minZ],
    ];
    const from = AWNING_HEIGHT + 0.6;
    for (const [s1, s2, x, z] of corners) {
      if (!(n.edges & (1 << s1)) || !(n.edges & (1 << s2)) || b.height - from < 2) continue;
      const dx = x === b.maxX ? TUBE / 2 : -TUBE / 2;
      const dz = z === b.maxZ ? TUBE / 2 : -TUBE / 2;
      m.makeScale(TUBE, b.height - from, TUBE).setPosition(x + dx, from, z + dz);
      c.add('boxes', m, color.set(n.colour), [glow]);
      m.makeScale(3.2, 1, 3.2).setPosition(x + dx * 8, 0.05, z + dz * 8);
      c.add('glows', m, color.set(n.colour).multiplyScalar(0.25));
    }
  }
  if (n.sign) {
    // A lit panel leaning back over the roof from its street edge: a glowing rectangle from above.
    const s = n.sign;
    const alongX = s.side === 0 || s.side === 2;
    const mid = (s.from + s.to) / 2;
    const width = s.to - s.from;
    const inset = 0.35;
    const bx = alongX ? mid : s.side === 1 ? b.maxX - inset : b.minX + inset;
    const bz = alongX ? (s.side === 0 ? b.minZ + inset : b.maxZ - inset) : mid;
    // Tip the top inward: about X for the north and south edges, about Z for east and west.
    const angle = s.side === 0 || s.side === 1 ? SIGN_LEAN : -SIGN_LEAN;
    const q = new Quaternion().setFromAxisAngle(new Vector3(alongX ? 1 : 0, 0, alongX ? 0 : 1), angle);
    const tall = s.painted ? BILLBOARD_HEIGHT : SIGN_HEIGHT;
    m.compose(new Vector3(bx, b.height, bz), q, new Vector3(alongX ? width : 0.12, tall, alongX ? 0.12 : width));
    c.add('boxes', m, color.set(s.colour), [neonGlow(ROOF_SIGN_GLOW, s.anim, n.flicker, s.painted)]);
    const reach = Math.sin(SIGN_LEAN) * tall;
    const gx = alongX ? mid : s.side === 1 ? b.maxX - inset - reach / 2 : b.minX + inset + reach / 2;
    const gz = alongX ? (s.side === 0 ? b.minZ + inset + reach / 2 : b.maxZ - inset - reach / 2) : mid;
    m.makeScale(alongX ? width + 3 : 4.5, 1, alongX ? 4.5 : width + 3).setPosition(gx, b.height + 0.1, gz);
    c.add('glows', m, color.set(s.colour).multiplyScalar(0.28));
  }
}

/** A rooftop pool (BuildingPlan.roofPool): a white deck, the water (NEON_ANIM.water: caustics by day, lit at night), two loungers. */
function addRoofPool(c: ChunkBuilder, b: Rect & { height: number }, p: Rect, m: Matrix4): void {
  const color = new Color();
  const w = p.maxX - p.minX;
  const d = p.maxZ - p.minZ;
  const cx = (p.minX + p.maxX) / 2;
  const cz = (p.minZ + p.maxZ) / 2;
  const top = b.height;
  c.add('boxes', m.makeScale(w + 1.2, 0.1, d + 1.2).setPosition(cx, top, cz), color.set('#f1ece2'), [0]);
  c.add('boxes', m.makeScale(w, 0.06, d).setPosition(cx, top + 0.1, cz), color.set('#2bc8de'), [neonGlow(0.55, NEON_ANIM.water, false)]);
  // Loungers along the long side, on the deck.
  const alongX = w >= d;
  for (let k = 0; k < 2; k++) {
    const t = (k + 0.5) / 2;
    const lx = alongX ? p.minX + w * t : p.maxX + 0.45;
    const lz = alongX ? p.maxZ + 0.45 : p.minZ + d * t;
    c.add('boxes', m.makeScale(alongX ? 0.6 : 1.7, 0.18, alongX ? 1.7 : 0.6).setPosition(lx, top + 0.1, lz), color.set(k ? '#ff8fb8' : '#ffffff'), [0]);
  }
  // A turquoise glow over the water at night.
  m.makeScale(w + 3, 1, d + 3).setPosition(cx, top + 0.25, cz);
  c.add('glows', m, color.set('#2bc8de').multiplyScalar(0.3));
}

/** String-light bulbs: this far apart along a string, this big, and this bright at night (aGlow). */
const BULB_GAP = 1.6;
const BULB = 0.17;
const BULB_GLOW = 1.3;
const WIRE = '#1c1a22';

/** A string of bulbs across a road (world/stringLights.ts): the sagging wire, the bulbs, a halo round every other one. */
function addStringLights(c: ChunkBuilder, s: StringSpan, m: Matrix4): void {
  const color = new Color();
  const dx = s.x1 - s.x0;
  const dz = s.z1 - s.z0;
  const len = Math.hypot(dx, dz);
  const yaw = Math.atan2(dx, dz);
  const q = new Quaternion();
  const e = new Euler();
  const p0 = new Vector3();
  const p1 = new Vector3();
  // The wire: four straight pieces following the sag.
  const pieces = 4;
  for (let k = 0; k < pieces; k++) {
    const t0 = k / pieces;
    const t1 = (k + 1) / pieces;
    p0.set(s.x0 + dx * t0, spanHeight(s, t0), s.z0 + dz * t0);
    p1.set(s.x0 + dx * t1, spanHeight(s, t1), s.z0 + dz * t1);
    const run = p0.distanceTo(p1);
    const pitch = Math.asin((p1.y - p0.y) / run);
    // A box along local +Z, centred between the ends: yawed along the string, pitched to the sag.
    q.setFromEuler(e.set(-pitch, yaw, 0, 'YXZ'));
    m.compose(p0.clone().add(p1).multiplyScalar(0.5).setY((p0.y + p1.y) / 2 - 0.02), q, new Vector3(0.04, 0.04, run));
    c.add('boxes', m, color.set(WIRE), [0]);
  }
  const palette = STRING_PALETTES[s.palette];
  const n = Math.max(2, Math.round(len / BULB_GAP));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const x = s.x0 + dx * t;
    const z = s.z0 + dz * t;
    const y = spanHeight(s, t) - 0.12;
    const hex = palette[i % palette.length];
    m.makeScale(BULB, BULB, BULB).setPosition(x, y, z);
    c.add('boxes', m, color.set(hex), [BULB_GLOW]);
    if (i % 2 === 0) {
      m.makeScale(2.2, 1, 2.2).setPosition(x, y - 0.1, z);
      c.add('glows', m, color.set(hex).multiplyScalar(0.3));
    }
  }
}

/** A street lamp's stand-in (post, arm, head) and its night halo (kept with the model too). */
function addLamp(c: ChunkBuilder, lamp: { x: number; z: number; dx: number; dz: number }, m: Matrix4): void {
  const color = new Color(LAMP_POST);
  const along = lamp.dx !== 0;
  c.add('standins', m.makeScale(0.32, 0.45, 0.32).setPosition(lamp.x, 0, lamp.z), color, [0]);
  c.add('standins', m.makeScale(0.15, LAMP_HEIGHT + 0.1, 0.15).setPosition(lamp.x, 0, lamp.z), color, [0]);
  const armX = lamp.x + (lamp.dx * LAMP_ARM) / 2;
  const armZ = lamp.z + (lamp.dz * LAMP_ARM) / 2;
  m.makeScale(along ? LAMP_ARM : 0.1, 0.1, along ? 0.1 : LAMP_ARM).setPosition(armX, LAMP_HEIGHT + 0.05, armZ);
  c.add('standins', m, color, [0]);
  const hx = lamp.x + lamp.dx * LAMP_ARM;
  const hz = lamp.z + lamp.dz * LAMP_ARM;
  m.makeScale(along ? 0.62 : 0.34, 0.16, along ? 0.34 : 0.62).setPosition(hx, LAMP_HEIGHT - 0.06, hz);
  c.add('standins', m, color.set(LAMP_HEAD), [1.6]);
  m.makeScale(LAMP_HALO_SIZE, 1, LAMP_HALO_SIZE).setPosition(hx, LAMP_HALO_Y, hz);
  c.add('glows', m, color.set(LAMP_GLOW).multiplyScalar(0.4));
}

// --- Mesh building ----------------------------------------------------------

class ChunkBuilder {
  private parts = new Map<PartName, { matrices: number[]; colors: number[]; extra: number[] }>();
  constructor(private readonly name: string) {}

  add(part: PartName, m: Matrix4, c: Color, extra: readonly number[] = []) {
    let p = this.parts.get(part);
    if (!p) this.parts.set(part, (p = { matrices: [], colors: [], extra: [] }));
    p.matrices.push(...m.elements);
    p.colors.push(c.r, c.g, c.b);
    p.extra.push(...extra);
  }

  /** What went into the chunk, as text: equal hashes draw the same. */
  hash(): string {
    let h = '';
    for (const [part, { matrices, colors, extra }] of this.parts) h += `${part}:${hashNumbers(matrices)}/${hashNumbers(colors)}/${hashNumbers(extra)};`;
    return h;
  }

  build(defs: Record<PartName, [BufferGeometry, Material, string[]]>): Group {
    const g = new Group();
    g.name = this.name;
    for (const [part, { matrices, colors, extra }] of this.parts) {
      const [geo, mat, attrs] = defs[part];
      const count = matrices.length / 16;
      const mesh = new InstancedMesh(geo, mat, count);
      mesh.instanceMatrix.array.set(matrices);
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(colors), 3);
      // Extra per-instance attributes are interleaved in `extra` in the order listed.
      const stride = attrs.reduce((s, a) => s + Number(a.split(':')[1]), 0);
      let offset = 0;
      for (const a of attrs) {
        const [name, sizeText] = a.split(':');
        const size = Number(sizeText);
        const data = new Float32Array(count * size);
        for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) data[i * size + k] = extra[i * stride + offset + k];
        mesh.geometry = mesh.geometry === geo ? geo.clone() : mesh.geometry;
        mesh.geometry.setAttribute(name, new InstancedBufferAttribute(data, size));
        offset += size;
      }
      mesh.computeBoundingSphere(); // covers all instances → per-chunk culling
      mesh.name = `${this.name}_${part}`;
      mesh.userData.part = part;
      g.add(mesh);
    }
    return g;
  }
}

/** A quick 32-bit hash of a list of numbers (with its length), for telling chunks apart. */
function hashNumbers(v: readonly number[]): string {
  let h = 0x811c9dc5;
  const f = new Float32Array(1);
  const u = new Uint32Array(f.buffer);
  for (let i = 0; i < v.length; i++) {
    f[0] = v[i];
    h = Math.imul(h ^ u[0], 0x01000193);
  }
  return `${v.length}.${(h >>> 0).toString(36)}`;
}

/** Matrix placing a unit box (base at y=0) over `r`, from y0 up `height`. */
function boxMatrix(r: Rect, y0: number, height: number, out: Matrix4): Matrix4 {
  return out
    .makeScale(r.maxX - r.minX, height, r.maxZ - r.minZ)
    .setPosition((r.minX + r.maxX) / 2, y0, (r.minZ + r.maxZ) / 2);
}

/** A thin box over `r` tilted `angle` (radians) about X, raised `y0`. */
function tiltedBox(r: Rect, y0: number, thickness: number, angle: number, out: Matrix4): Matrix4 {
  const q = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), angle);
  return out.compose(
    new Vector3((r.minX + r.maxX) / 2, y0, (r.minZ + r.maxZ) / 2),
    q,
    new Vector3(r.maxX - r.minX, thickness, (r.maxZ - r.minZ) / Math.cos(angle)),
  );
}

function boundaryWallMesh(city: City, geo: BufferGeometry, mat: Material): InstancedMesh {
  const walls = city.obstacles.slice(-4);
  const g = geo.clone();
  g.setAttribute('aGlow', new InstancedBufferAttribute(new Float32Array(walls.length), 1));
  const mesh = new InstancedMesh(g, mat, walls.length);
  const c = new Color('#8f8c86');
  const m = new Matrix4();
  walls.forEach((w, i) => {
    mesh.setMatrixAt(i, boxMatrix(w, 0, 1.4, m));
    mesh.setColorAt(i, c);
  });
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = 'boundary';
  return mesh;
}

// --- Materials ---------------------------------------------------------------

/**
 * A painted roof sign's advert by day (propMaterial; the sign's box from
 * its unit-cube position and instance scale): one of four designs picked by
 * the sign's seed, in its neon colour and a second one turned from it,
 * with a frame and "copy" (rows of word-blocks) beside the picture. Seen
 * from above it reads as a billboard; at night the neon takes over.
 */
const BILLBOARD_GLSL = /* glsl */ `
float bbHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }

/** Rows of word-blocks filling the rect lo..hi (m on the face), the last row shorter. */
float bbCopy(vec2 p, vec2 lo, vec2 hi, float rows, float seed) {
  if (p.x < lo.x || p.x > hi.x || p.y < lo.y || p.y > hi.y) return 0.0;
  float rh = (hi.y - lo.y) / rows;
  float ri = floor((p.y - lo.y) / rh);
  float fy = fract((p.y - lo.y) / rh);
  if (fy < 0.22 || fy > 0.78) return 0.0;
  float ci = floor((p.x - lo.x) / 0.3);
  float gap = step(0.74, bbHash(vec2(ci, ri * 7.0 + seed * 31.0)));
  float lim = (hi.x - lo.x) * (ri < 0.5 ? 0.55 + 0.3 * bbHash(vec2(seed, 3.0)) : 1.0);
  return (1.0 - gap) * step(p.x - lo.x, lim);
}

vec3 billboard(vec3 l, vec3 sc, vec3 accent, float seed) {
  bool alongX = sc.x > sc.z;
  float w = alongX ? sc.x : sc.z;
  float h = sc.y;
  vec2 hs = vec2(w, h) * 0.5;
  vec2 p = vec2((alongX ? l.x : l.z) * w, l.y * h);
  vec3 paper = vec3(0.82, 0.8, 0.74);
  vec3 ink = vec3(0.03, 0.03, 0.05);
  vec3 acc = accent;
  vec3 acc2 = max(accent.gbr, vec3(0.08));
  float design = floor(seed * 4.0);
  vec3 c = paper;
  // The picture fills a square at one end; the copy runs beside it.
  float side = bbHash(vec2(seed, 9.0)) < 0.5 ? -1.0 : 1.0;
  vec2 pc = vec2(side * (hs.x - hs.y), 0.0);
  vec2 pp = p - pc;
  float r = hs.y * 0.82;
  vec2 copyLo = vec2(side < 0.0 ? pc.x + hs.y + 0.15 : -hs.x + 0.2, -hs.y * 0.62);
  vec2 copyHi = vec2(side < 0.0 ? hs.x - 0.2 : pc.x - hs.y - 0.15, hs.y * 0.62);
  if (design < 0.5) {
    // Bold stripes behind a white roundel.
    c = mix(acc, acc2, step(0.5, fract((p.x + p.y) * 0.75)));
    c = mix(c, paper, step(length(pp), r));
    c = mix(c, acc, step(length(pp), r * 0.55));
    if (p.x > copyLo.x - 0.1 && p.x < copyHi.x + 0.1 && abs(p.y) < hs.y * 0.75) c = mix(paper, ink, bbCopy(p, copyLo, copyHi, 2.0, seed));
  } else if (design < 1.5) {
    // A face: a round head on a coloured ground, eyes and a smile.
    c = acc;
    if (length(pp) < r) {
      c = vec3(0.86, 0.58, 0.42);
      if (length(pp - vec2(-r * 0.36, r * 0.22)) < r * 0.13 || length(pp - vec2(r * 0.36, r * 0.22)) < r * 0.13) c = ink;
      if (abs(length(pp - vec2(0.0, r * 0.15)) - r * 0.56) < r * 0.09 && pp.y < -r * 0.08) c = ink;
    }
    c = mix(c, paper, bbCopy(p, copyLo, copyHi, 2.0, seed));
  } else if (design < 2.5) {
    // A product: the brand's ring and dot on paper, copy in its colour.
    c = paper;
    c = mix(c, acc, step(length(pp), r));
    c = mix(c, paper, step(length(pp), r * 0.62));
    c = mix(c, acc2, step(length(pp), r * 0.3));
    c = mix(c, acc * 0.5, bbCopy(p, copyLo, copyHi, 2.0, seed));
  } else {
    // A sunset: warm bands under the sign's colour, a low sun, a headline.
    float t = (p.y / hs.y + 1.0) * 0.5;
    c = mix(vec3(0.95, 0.42, 0.1), acc, smoothstep(0.1, 0.9, t));
    c *= 0.9 + 0.1 * step(0.5, fract(t * 6.0));
    c = mix(c, vec3(1.0, 0.85, 0.3), step(length(pp + vec2(0.0, r * 0.45)), r * 0.6));
    c = mix(c, paper, bbCopy(p, copyLo, copyHi, 2.0, seed));
  }
  // A dark frame round the edge.
  float frame = step(hs.x - 0.08, abs(p.x)) + step(hs.y - 0.08, abs(p.y));
  return mix(c, ink, min(frame, 1.0));
}

${pixelWordsGlsl('SH', SHOP_WORDS, SHOP_WORD_MAX)}
${pixelInkGlsl('SH')}

/**
 * An awning's canvas (cityMesh addShopfronts: local +z out to the street, +x
 * to the right seen from it): stripes, and the shop's trade in cream capitals
 * across the top, the letters' feet toward the street (n: the world normal).
 */
vec3 awning(vec3 l, vec3 sc, vec3 base, float stripes, int word, vec3 n) {
  if (l.y < 0.45) return base;
  vec2 p = vec2(l.x * sc.x, l.z * sc.z);
  vec3 cream = vec3(0.8, 0.76, 0.66);
  vec3 c = base;
  if (stripes > 0.5) c = mix(base, cream, step(0.5, fract(p.x / 0.7)));
  // A hem along the street edge.
  c = mix(c, base * 0.7, step(sc.z * 0.5 - 0.09, p.y));
  if (word >= 0) {
    // The camera is always north-up: a north-facing awning's name is turned
    // round to read upright on screen (the rest read from their street).
    if (n.z < -0.1) p = -p;
    int len = SH_WORD_LEN[word];
    float cols = float(len * 6 - 1);
    float cw = min(0.1, (sc.x - 0.4) / cols);
    float ch = min(0.11, cw * 1.3);
    float x = p.x / cw + cols * 0.5;
    float y = (p.y + 3.5 * ch) / ch;
    bool inWord = x >= 0.0 && x < cols && y >= 0.0 && y < 7.0;
    if (inWord && stripes > 0.5) c = base;
    // A plain awning in a pale colour gets dark letters.
    vec3 ink = dot(base, vec3(0.3, 0.55, 0.15)) > 0.4 ? vec3(0.05, 0.05, 0.06) : cream;
    if (inWord) c = mix(c, ink, shInk(word, int(x), int(y)));
  }
  return c;
}`;

/**
 * Rooftop props, awnings, lamps, trunks: instance colour, plus `aGlow`
 * emission at night (neon, lamp heads). Every instance shares one program
 * (the cache key), so other batches (rubble) can use it for free; they need
 * `instanceColor` and an `aGlow` attribute from the start.
 *
 * `lampList`: small things that move (rubble) light from a per-instance
 * short list of street lamps (an `aLamps` attribute, shaderLib.ts lampList)
 * instead of walking eight per fragment: the same light, one more program,
 * compiled with the rest at start-up.
 */
export function propMaterial(opts: { lampList?: boolean } = {}): MeshLambertMaterial {
  const listed = opts.lampList === true;
  const mat = new MeshLambertMaterial();
  mat.onBeforeCompile = (shader) => {
    useWorldUniforms(shader);
    shader.vertexShader = after(
      shader.vertexShader,
      '#include <common>',
      'attribute float aGlow;\nvarying float vGlow;\nvarying vec3 vPropWorld;\nvarying vec3 vPropNormal;\nvarying vec3 vPropLocal;\nvarying vec3 vPropScale;\nvarying float vPropSeed;' +
        (listed ? '\nattribute vec4 aLamps;\nflat varying vec4 vPropLamps;' : ''),
    );
    shader.vertexShader = after(
      shader.vertexShader,
      '#include <project_vertex>',
      `vGlow = aGlow;
      vPropLocal = transformed;
      vPropScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      vPropSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
      mat4 propModel = modelMatrix * instanceMatrix;
      vPropWorld = (propModel * vec4(transformed, 1.0)).xyz;
      vPropNormal = normalize(mat3(propModel) * objectNormal);${listed ? '\nvPropLamps = aLamps;' : ''}`,
    );
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <common>',
      `varying float vGlow;\nvarying vec3 vPropWorld;\nvarying vec3 vPropNormal;\nvarying vec3 vPropLocal;\nvarying vec3 vPropScale;\nvarying float vPropSeed;\n${UB_COMMON}\n${UB_STREET_LIGHT}\n${BILLBOARD_GLSL}\n${UB_SEE_THROUGH}` +
        (listed ? `\nflat varying vec4 vPropLamps;\n${UB_LAMP_LIST}` : ''),
    );
    shader.fragmentShader = replace(shader.fragmentShader, 'void main() {', `void main() {\n  ${seeThroughCut('vPropWorld')}`);
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <emissivemap_fragment>',
      `// Neon (cityMesh neonGlow): |aGlow| = 100 × animation + brightness; negative stutters now and then. Seeded per 32 m cell.
      float glowAbs = abs(vGlow);
      // An awning (SHOP_SIGN): its stripes and lettering, no glow.
      if (glowAbs > ${SHOP_SIGN - 0.5}) {
        float code = glowAbs - ${SHOP_SIGN}.0;
        float striped = step(99.5, code);
        diffuseColor.rgb = awning(vPropLocal, vPropScale, diffuseColor.rgb, striped, int(code - striped * 100.0 + 0.5) - 1, normalize(vPropNormal));
        glowAbs = 0.0;
      }
      // A painted sign: its advert by day (diffuse), its neon fading in with the night.
      float painted = step(${PAINTED - 0.5}, glowAbs);
      glowAbs -= painted * ${PAINTED}.0;
      float anim = floor(glowAbs / 100.0);
      float glowK = glowAbs - anim * 100.0;
      vec3 neon = vColor.rgb;
      float seed = fract(sin(dot(floor(vPropWorld.xz / 32.0), vec2(12.9898, 78.233))) * 43758.5453);
      if (vGlow < 0.0) {
        float burst = step(0.88, fract(uTime * 0.23 + seed * 7.0));
        glowK *= 1.0 - burst * 0.8 * step(0.45, fract(uTime * 11.0 + seed * 3.0));
      }
      float along = vPropWorld.x + vPropWorld.z;
      if (anim > 3.5) {
        // Pool water: rippling caustics by day; the base glow is its underwater lights at night.
        vec2 cw = vPropWorld.xz * 1.7;
        float c1 = sin(cw.x * 2.1 + uTime * 1.7 + sin(cw.y * 1.3 + uTime));
        float c2 = sin(cw.y * 2.4 - uTime * 1.3 + sin(cw.x * 1.7 - uTime * 0.8));
        float caustic = pow(1.0 - abs(c1 * c2), 6.0);
        totalEmissiveRadiance += vec3(0.55, 0.95, 1.0) * caustic * (0.35 * (1.0 - uNight) + 0.15 * uNight);
        // And the sun sparkling where the ripples tilt it toward the eye.
        totalEmissiveRadiance += vec3(1.0, 0.97, 0.9) * ubGlint(vPropWorld, normalize(vec3(c1 * 0.18, 1.0, c2 * 0.18)), 70.0) * 2.5;
      } else if (anim > 0.5 && anim < 1.5) {
        // Colour cycle: the hue turns through its channel rotations.
        float t = fract(uTime * 0.11 + seed) * 3.0;
        neon = t < 1.0 ? mix(vColor.rgb, vColor.gbr, smoothstep(0.6, 1.0, t))
          : t < 2.0 ? mix(vColor.gbr, vColor.brg, smoothstep(1.6, 2.0, t))
          : mix(vColor.brg, vColor.rgb, smoothstep(2.6, 3.0, t));
      } else if (anim > 1.5 && anim < 2.5) {
        // Chase lights: bright bands running along the tube.
        glowK *= 0.3 + 0.7 * step(0.5, fract(along * 1.1 - uTime * 1.6 + seed));
      } else if (anim > 2.5 && anim < 3.5) {
        // Sweep: lights up along its length, holds, goes out, starts again.
        float t = fract(uTime * 0.22 + seed) * 1.5;
        float at = fract(along * 0.11);
        glowK *= t < 1.25 && at < t ? 1.0 : 0.12;
      }
      if (painted > 0.5) {
        vec3 ad = billboard(vPropLocal, vPropScale, vColor.rgb, vPropSeed);
        float day = 1.0 - smoothstep(0.25, 0.75, uNight);
        // BILLBOARDS BY DAY: how much of the advert shows over the sign, and above 100% how bright.
        diffuseColor.rgb = mix(diffuseColor.rgb, ad * max(LK_BILLBOARD, 1.0) * ubCloudShade(vPropWorld.xz), day * min(LK_BILLBOARD, 1.0));
        glowK *= 1.0 - day;
      }
      totalEmissiveRadiance += neon * glowK * LK_NEON * (0.12 + uNight)
        + diffuseColor.rgb * ${listed ? 'ubListedLight' : 'ubStreetLight'}(vPropWorld, normalize(vPropNormal));`,
    );
  };
  mat.customProgramCacheKey = () => (listed ? 'curbside-props-listed' : 'curbside-props') + seeThroughKey();
  return mat;
}

/** Additive light pools and halos, faded in with the night. */
function glowMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uNight: worldUniforms.uNight, uLook: worldUniforms.uLook },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vTint;
      void main() {
        vUv = uv;
        vTint = instanceColor;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      ${shaderLookGlsl()}
      varying vec2 vUv;
      varying vec3 vTint;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float a = max(1.0 - d, 0.0);
        gl_FragColor = vec4(vTint * (a * a * uNight * LK_HALOS), 1.0);
      }`,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
}

/**
 * Lambert material that draws each building from its instance's size and
 * attributes: walls with windows fitted to the corners (lit at night), floor
 * ledges, a parapet cap and, on shop sides, a glazed ground floor with a
 * fascia; roofs by type with parapet rims and inner shadow, fake-pitched tile
 * roofs and ribbed metal (perturbed normals catch the sun), helipads.
 */
function buildingMaterial(): MeshLambertMaterial {
  const mat = new MeshLambertMaterial();
  mat.defines = {};
  const uDistWin = {
    value: DISTRICTS.map((d, i) => {
      const s = DISTRICT_STYLES[d];
      return new Vector4(s.floorHeight, s.window[0], s.window[1], i);
    }),
  };
  const uDistGlass = { value: DISTRICTS.map((d) => new Color(DISTRICT_STYLES[d].glass)) };
  mat.onBeforeCompile = (shader) => {
    useWorldUniforms(shader);
    shader.uniforms.uDistWin = uDistWin;
    shader.uniforms.uDistGlass = uDistGlass;
    // Inactive (and skipped by three) unless CURBSIDE_BREACH is defined.
    Object.assign(shader.uniforms, breachUniforms);
    shader.vertexShader = after(
      shader.vertexShader,
      '#include <common>',
      `attribute vec3 aRoofColor;
      attribute vec4 aInfo;
      varying vec3 vLocal;
      varying vec3 vSize;
      varying vec3 vBN;
      varying vec3 vRoof;
      varying vec4 vInfo;
      varying vec3 vWorldB;
      ${BREACH_VERTEX_GLSL}`,
    );
    shader.vertexShader = after(
      shader.vertexShader,
      '#include <project_vertex>',
      `vLocal = position;
      vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      vBN = normal;
      vRoof = aRoofColor;
      vInfo = aInfo;
      vWorldB = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
      #ifdef CURBSIDE_BREACH
      vBreachMask = breachMask(instanceMatrix[3].xyz, vSize); // the chunks sit at the origin
      #endif`,
    );
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <common>',
      `varying vec3 vLocal;
      varying vec3 vSize;
      varying vec3 vBN;
      varying vec3 vRoof;
      varying vec4 vInfo;
      varying vec3 vWorldB;
      uniform vec4 uDistWin[${DISTRICTS.length}];
      uniform vec3 uDistGlass[${DISTRICTS.length}];
      ${UB_COMMON}
      ${UB_STREET_LIGHT}
      ${BUILDING_GLSL}
      ${BREACH_FRAGMENT_GLSL}
      ${UB_SEE_THROUGH}`,
    );
    shader.fragmentShader = replace(shader.fragmentShader, 'void main() {', `void main() {\n  ${seeThroughCut('vWorldB')}`);
    shader.fragmentShader = replace(
      shader.fragmentShader,
      '#include <color_fragment>',
      `#include <color_fragment>
      vec3 bGlow = vec3(0.0);
      vec3 bNormal = vBN;
      vec3 bl = vLocal * vSize;
      vec3 bd = fwidth(bl);
      float bpx = max(max(bd.x, bd.y), bd.z);
      if (vBN.y > 0.5) roofSurface(diffuseColor.rgb, bGlow, bNormal, bl, bpx);
      else if (vBN.y > -0.5) wallSurface(diffuseColor.rgb, bGlow, bl, bpx);
      #ifdef CURBSIDE_BREACH
      if (vBreachMask != 0u && abs(vBN.y) < 0.5) breachSurface(diffuseColor.rgb, bGlow, bNormal, vWorldB, bpx);
      #endif
      diffuseColor.rgb *= ubCloudShade(vWorldB.xz);
      float bMistW = (abs(vInfo.w - ${DISTRICTS.indexOf('oldtown')}.0) < 0.5 || abs(vInfo.w - ${DISTRICTS.indexOf('residential')}.0) < 0.5) ? 1.0 : min(0.2 * LK_MIST_SPREAD, 1.0);
      float bMist = ubMist(vWorldB.xz, vWorldB.y, bMistW);
      diffuseColor.rgb = mix(diffuseColor.rgb, ubMistColour(), bMist * 0.42);
      bGlow += ubMistColour() * bMist * 0.06;`,
    );
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <normal_fragment_maps>',
      'normal = normalize((viewMatrix * vec4(bNormal, 0.0)).xyz);',
    );
    shader.fragmentShader = after(
      shader.fragmentShader,
      '#include <emissivemap_fragment>',
      'totalEmissiveRadiance += bGlow + diffuseColor.rgb * (ubStreetLight(vWorldB, bNormal) + ubSirenWash(vWorldB, bNormal) + ubBlastFlash(vWorldB, bNormal));',
    );
  };
  mat.customProgramCacheKey = () => 'curbside-buildings' + seeThroughKey();
  return mat;
}

const ROOF = Object.fromEntries(ROOF_TYPES.map((t, i) => [t, `${i}.0`])) as Record<RoofType, string>;
const STYLE = Object.fromEntries(DISTRICTS.map((d, i) => [d, `${i}.0`])) as Record<District, string>;

const BUILDING_GLSL = /* glsl */ `
vec3 bSrgb(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }

/** Walls. l = metric local position (x, z centred; y up from the ground). */
void wallSurface(inout vec3 col, inout vec3 glow, vec3 l, float px) {
  vec3 n = vBN;
  bool xFace = abs(n.x) > 0.5;
  float W = xFace ? vSize.z : vSize.x;
  float u = (xFace ? l.z : l.x) + W * 0.5;
  float y = l.y;
  float H = vSize.y;
  int d = int(vInfo.w + 0.5);
  float style = vInfo.w;
  vec4 dw = uDistWin[d];
  float floorH = dw.x;
  int side = n.z < -0.5 ? 0 : (n.x > 0.5 ? 1 : (n.z > 0.5 ? 2 : 3));
  bool shop = ((int(vInfo.z + 0.5) >> side) & 1) == 1;
  float seed = vInfo.y;
  vec3 wallC = col;

  // Weathering: darker toward the ground, faint vertical streaks.
  col *= (0.86 + 0.14 * smoothstep(0.0, 2.5, y)) * (0.94 + 0.09 * ubNoise(vec2(u * 0.7 + seed * 91.0, y * 0.12)));
  if (abs(style - ${STYLE.industrial}) < 0.5) {
    // Corrugated cladding.
    col *= 0.93 + 0.07 * sin(u * 17.95) * (1.0 - smoothstep(0.03, 0.08, px));
  }

  float base = shop ? 3.6 : 0.0;
  float yy = y - base;
  float usable = H - 0.6 - base;
  float rows = max(0.0, floor(usable / floorH + 0.15));
  float fl = floor(yy / floorH);
  float fy = fract(yy / floorH);
  // Columns fitted to the face so windows never get cut at a corner.
  float spacing = floorH * (abs(style - ${STYLE.industrial}) < 0.5 ? 1.6 : 0.85);
  float span = max(W - 0.7, 0.5);
  float cols = max(1.0, floor(span / spacing));
  float cw = span / cols;
  float uc = u - 0.35;
  float ci = floor(uc / cw);
  float fu = fract(uc / cw);
  float inGrid = step(0.0, uc) * step(uc, span) * step(0.0, yy) * step(fl, rows - 1.0);
  float hw = dw.y * 0.5;
  float hh = dw.z * 0.5;
  float cy = abs(style - ${STYLE.industrial}) < 0.5 ? 0.66 : 0.54;
  float winX = ubLine(fu - 0.5, hw, px / cw);
  float winY = ubLine(fy - cy, hh, px / floorH);
  float win = winX * winY * inGrid;

  // Floor ledges with a soft shadow under them.
  float ledgeY = fy * floorH;
  float ledge = ubBand(ledgeY, floorH - 0.14, floorH, px) * step(0.0, yy) * step(yy, usable);
  float under = ubBand(ledgeY, 0.0, 0.22, px) * step(floorH * 0.5, yy) * step(yy, usable + floorH);
  col *= 1.0 - 0.12 * under;
  col = mix(col, wallC * 1.16, ledge);

  if (abs(style - ${STYLE.downtown}) < 0.5) {
    // Curtain wall: glassy spandrels between the window rows.
    col = mix(col, mix(wallC, uDistGlass[d], 0.45) * 0.8, ubBand(fy, cy + hh, 1.0, px / floorH) * inGrid * 0.6);
  }
  if (abs(style - ${STYLE.oldtown}) < 0.5 || abs(style - ${STYLE.residential}) < 0.5) {
    // Light stone sills and lintels.
    float trim = ubLine(fu - 0.5, hw + 0.06, px / cw) * (ubBand(fy, cy - hh - 0.07, cy - hh, px / floorH) + ubBand(fy, cy + hh, cy + hh + 0.05, px / floorH));
    col = mix(col, bSrgb(0.85, 0.82, 0.76), trim * inGrid);
  }

  // Glass: reflects a little sky by day; some windows lit at night.
  float h = ubHash3(vec3(seed * 977.0 + float(side) * 13.0, fl, ci));
  vec3 glass = uDistGlass[d] * (0.55 + 0.7 * smoothstep(cy - hh, cy + hh, fy)) + uSkyTint * 0.035;
  // Living windows: each lit one has its own bedtime, and goes out as the night wears on (uLate).
  float lit = step(h, 0.1 + 0.32 * uNight) * step(uLate * 0.85, fract(h * 57.0));
  vec3 warm = mix(vec3(1.0, 0.56, 0.24), vec3(1.0, 0.8, 0.5), fract(h * 7.0));
  vec3 lamp = fract(h * 13.0) < 0.2 ? vec3(0.5, 0.72, 1.0) : warm;
  float level = 0.35 + 0.65 * fract(h * 31.0);
  float kind = fract(h * 91.0);
  if (kind < 0.13) {
    // Someone watching TV: a cold flicker.
    lamp = vec3(0.45, 0.62, 1.0);
    level = 0.45 + 0.35 * sin(uTime * 9.0 + h * 40.0) * sin(uTime * 3.7 + h * 11.0) + 0.2 * step(0.92, fract(uTime * 0.7 + h * 5.0));
  } else if (kind < 0.3 && abs(style - ${STYLE.arts}) < 0.5) {
    // The arts quarter's flats: pink or cyan neon inside.
    lamp = fract(h * 17.0) < 0.5 ? vec3(1.0, 0.18, 0.55) : vec3(0.15, 0.85, 1.0);
    level = 0.8;
  }
  col = mix(col, glass, win);
  glow += win * lit * lamp * level * uNight * 0.75 * LK_WINDOWS;

  // Ground floor.
  if (shop && y < base) {
    float nb = max(1.0, floor(W / 2.6));
    float bw = W / nb;
    float bi = floor(u / bw);
    float bu = fract(u / bw);
    float pane = ubLine(bu - 0.5, 0.43, px / bw) * ubBand(y, 0.35, 2.5, px);
    float door = step(fract(bi * 0.37 + seed * 3.1), 0.28) * ubLine(bu - 0.5, 0.22, px / bw) * ubBand(y, 0.0, 2.3, px);
    float glazed = max(pane, door);
    vec3 shopGlass = mix(bSrgb(0.09, 0.1, 0.11), uSkyTint * 0.22, smoothstep(0.4, 2.5, y) * 0.7);
    col = mix(col * 0.9, shopGlass, glazed);
    float sh = ubHash3(vec3(seed * 311.0, bi, float(side)));
    vec3 shopLight = sh > 0.7 ? vec3(0.8, 0.92, 1.0) : vec3(1.0, 0.74, 0.45);
    glow += glazed * shopLight * (0.25 + 0.75 * step(sh, 0.85)) * uNight * 0.6;
    // Fascia (sign band) and a cornice over the shop.
    vec3 fascia = mix(bSrgb(0.12, 0.13, 0.15), wallC * 0.5, step(0.5, fract(sh * 5.0)));
    col = mix(col, fascia, ubBand(y, 2.7, 3.4, px));
    col = mix(col, wallC * 1.2, ubBand(y, 3.4, 3.6, px));
  } else if (!shop) {
    col *= 1.0 - 0.25 * (1.0 - smoothstep(0.45 - px, 0.45 + px, y)); // plinth
    if (abs(style - ${STYLE.industrial}) < 0.5 && y < 4.0) {
      // Roller doors on the sheds.
      float nd = max(1.0, floor(W / 9.0));
      float du = fract(u / (W / nd)) * (W / nd);
      float doorM = ubBand(du, W / nd * 0.5 - 1.8, W / nd * 0.5 + 1.8, px) * ubBand(y, 0.0, 3.4, px);
      vec3 doorC = bSrgb(0.5, 0.52, 0.53) * (0.9 + 0.1 * sin(y * 40.0) * (1.0 - smoothstep(0.02, 0.05, px)));
      col = mix(col, doorC, doorM);
    }
  }
  // The police station / the hospital (world/civic.ts), as Low Key's: a band round it (blue / red), glass double doors in the middle of the front.
  int civ = (int(vInfo.z + 0.5) >> 4) & 3;
  if (civ > 0) {
    col = mix(col, civ == 2 ? vec3(0.72, 0.08, 0.1) : vec3(0.1, 0.22, 0.55), ubBand(y, 3.13, 3.57, px));
    if (side == ((int(vInfo.z + 0.5) >> 6) & 3)) {
      float doors = ubLine(u - W * 0.5, 1.25, px) * ubBand(y, 0.0, 2.5, px);
      float split = ubLine(u - W * 0.5, 0.05, px);
      vec3 dg = mix(bSrgb(0.09, 0.12, 0.14), uSkyTint * 0.25, smoothstep(0.3, 2.4, y) * 0.6);
      col = mix(col, mix(dg, wallC * 0.6, split), doors);
      glow += doors * (1.0 - split) * vec3(0.85, 0.95, 1.0) * uNight * 0.7;
    }
  }
  // Parapet cap.
  col = mix(col, wallC * 1.2, smoothstep(H - 0.4 - px, H - 0.4 + px, y));
}

/** Roofs by type, with a parapet rim and its shadow (except pitched tiles). */
/** A seven-segment digit d (0-9) at p, the digit filling [0,1] x [0,2]: 1 on a lit segment (painted warehouse numbers). */
float sevenSeg(vec2 p, int d) {
  const int SEG[10] = int[10](0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F);
  int m = SEG[clamp(d, 0, 9)];
  float t = 0.13;
  float s = 0.0;
  // a (top), g (middle), d (bottom): bars across.
  if ((m & 1) != 0) s = max(s, step(abs(p.x - 0.5), 0.42) * step(abs(p.y - 1.88), t));
  if ((m & 64) != 0) s = max(s, step(abs(p.x - 0.5), 0.42) * step(abs(p.y - 1.0), t));
  if ((m & 8) != 0) s = max(s, step(abs(p.x - 0.5), 0.42) * step(abs(p.y - 0.12), t));
  // f, b (upper left, right), e, c (lower left, right): bars down.
  if ((m & 32) != 0) s = max(s, step(abs(p.x - 0.1), t) * step(abs(p.y - 1.45), 0.5));
  if ((m & 2) != 0) s = max(s, step(abs(p.x - 0.9), t) * step(abs(p.y - 1.45), 0.5));
  if ((m & 16) != 0) s = max(s, step(abs(p.x - 0.1), t) * step(abs(p.y - 0.55), 0.5));
  if ((m & 4) != 0) s = max(s, step(abs(p.x - 0.9), t) * step(abs(p.y - 0.55), 0.5));
  return s;
}

void roofSurface(inout vec3 col, inout vec3 glow, inout vec3 nW, vec3 l, float px) {
  vec3 wallC = col;
  vec2 rp = l.xz;
  vec2 hs = vSize.xz * 0.5;
  vec2 eD = hs - abs(rp);
  float e = min(eD.x, eD.y);
  float type = vInfo.x;
  float seed = vInfo.y;
  vec2 sp = rp + seed * 173.0;
  bool longX = vSize.x >= vSize.z;
  float along = longX ? rp.x : rp.y;
  float across = longX ? rp.y : rp.x;
  float fine = 1.0 - smoothstep(0.03, 0.09, px);
  vec3 c = vRoof;

  if (type < ${ROOF.tar} + 0.5) {
    float seam = ubLine(fract(across / 0.95) - 0.5, 0.47, px / 0.95);
    c *= (0.9 + 0.18 * ubNoise(sp * 0.5)) * (1.0 - (1.0 - seam) * 0.25 * fine);
    float patchH = ubHash(floor(sp / 3.2));
    c *= patchH > 0.86 ? 0.8 : (patchH < 0.06 ? 1.15 : 1.0);
  } else if (type < ${ROOF.gravel} + 0.5) {
    c *= 0.86 + 0.2 * ubNoise(sp * 0.8) + 0.14 * (ubHash(floor(sp * 14.0)) - 0.5) * fine;
  } else if (type < ${ROOF.metal} + 0.5) {
    // Standing-seam ribs: bend the normal so the sun picks them out.
    float rib = sin(fract(across / 0.55) * 6.2832) * 0.4 * (1.0 - smoothstep(0.04, 0.12, px));
    nW = normalize(vec3(longX ? 0.0 : rib, 1.0, longX ? rib : 0.0));
    c *= 1.0 - 0.3 * (1.0 - ubLine(fract(along / 6.0) - 0.5, 0.49, px / 6.0));
    // Skylights.
    vec2 cell = vec2(floor(along / 6.0), floor(across / 4.0));
    vec2 f = vec2(fract(along / 6.0), fract(across / 4.0)) - 0.5;
    float sky = ubLine(f.x, 0.17, px / 6.0) * ubLine(f.y, 0.22, px / 4.0) * step(0.45, ubHash(cell + seed * 40.0)) * step(1.5, e);
    c = mix(c, bSrgb(0.62, 0.72, 0.78), sky);
    glow += sky * vec3(0.9, 0.95, 1.0) * 0.18 * uNight;
    // The sun glinting off the panels (each 6 m panel a touch off true) and the skylights, seen from above.
    float ph = ubHash(cell + seed * 17.0);
    vec3 panel = normalize(nW + vec3(ph - 0.5, 0.0, fract(ph * 7.3) - 0.5) * 0.35);
    glow += vec3(1.0, 0.96, 0.88) * (ubGlint(vWorldB, panel, 40.0) * 0.7 + sky * ubGlint(vWorldB, normalize(vec3(ph - 0.5, 4.0, fract(ph * 3.7) - 0.5)), 90.0) * 2.0);
  } else if (type < ${ROOF.garden} + 0.5) {
    // Roof garden: a timber deck down the middle, rows of raised planter
    // beds either side (shrubs, some in flower), pale gravel between.
    vec3 leafC = c;
    c = bSrgb(0.6, 0.58, 0.54) * (0.92 + 0.08 * ubNoise(sp) + 0.1 * (ubHash(floor(sp * 10.0)) - 0.5) * fine);
    float hA = longX ? hs.x : hs.y;
    float hC = longX ? hs.y : hs.x;
    float rowI = floor((abs(across) - 1.3) / 3.0);
    vec2 gi = vec2(floor(along / 4.0), (rowI + 1.0) * sign(across));
    vec2 gf = vec2(along - (gi.x + 0.5) * 4.0, abs(across) - 1.3 - (rowI + 0.5) * 3.0);
    float fits = step(abs((gi.x + 0.5) * 4.0) + 1.6, hA - 0.7) * step(1.3 + (rowI + 1.0) * 3.0 - 0.5, hC - 0.7) * step(0.0, rowI);
    float bed = ubLine(gf.x, 1.55, px) * ubLine(gf.y, 0.95, px) * fits;
    float soilIn = ubLine(gf.x, 1.42, px) * ubLine(gf.y, 0.82, px) * fits;
    float bh = ubHash(gi + seed * 30.0);
    vec3 leaves = leafC * (0.6 + 0.55 * ubNoise(sp * 2.7 + bh * 9.0));
    float flower = step(0.8, ubHash(floor(sp * 5.0))) * step(0.5, bh) * fine;
    leaves = mix(leaves, bh > 0.78 ? bSrgb(0.92, 0.32, 0.42) : bSrgb(0.95, 0.8, 0.26), flower);
    c = mix(c, bSrgb(0.46, 0.33, 0.22), bed);
    c = mix(c, leaves, soilIn);
    float deck = ubLine(across, 1.0, px) * step(1.0, e);
    vec3 wood = bSrgb(0.55, 0.38, 0.24) * (0.85 + 0.15 * ubLine(fract(along / 0.16) - 0.5, 0.42, px / 0.16));
    c = mix(c, wood, deck);
  } else if (type < ${ROOF.membrane} + 0.5) {
    // Single-ply sheets 2 m wide laid along the roof, each a shade off its
    // neighbours, with welded lap seams, and a dashed line of grey walkway
    // pads down the spine: big flat roofs (spawn is beside one) get structure.
    float sheet = floor(across / 2.0);
    float seam = ubLine(fract(across / 2.0) - 0.5, 0.465, px / 2.0);
    c *= (0.95 + 0.06 * ubNoise(sp * 0.4)) * (0.95 + 0.08 * ubHash(vec2(sheet, seed * 97.0)));
    c *= 1.0 - (1.0 - seam) * 0.2 * (1.0 - smoothstep(0.06, 0.16, px));
    float pad = ubLine(fract(along / 1.5) - 0.5, 0.36, px / 1.5) * ubLine(across, 0.5, px) * step(1.4, e);
    c = mix(c, c * 0.74, pad);
  } else if (type < ${ROOF.terracotta} + 0.5) {
    // Hipped tile roof faked on the flat top: each side slopes toward its eave.
    bool xSide = eD.x < eD.y;
    vec2 toEdge = xSide ? vec2(sign(rp.x), 0.0) : vec2(0.0, sign(rp.y));
    nW = normalize(vec3(toEdge.x * 0.8, 1.0, toEdge.y * 0.8));
    float row = e / 0.34;
    float tileAlong = (xSide ? rp.y : rp.x) / 0.3 + 0.5 * mod(floor(row), 2.0);
    c *= (0.8 + 0.28 * fract(row) * fine + 0.14 * (1.0 - fine)) * (0.9 + 0.16 * ubHash(floor(vec2(row, tileAlong)) + seed * 50.0));
    c = mix(c, c * 1.35, ubLine(eD.x - eD.y, 0.07, px) * step(0.2, e)); // hip ridges
  } else {
    // Helipad: pale concrete deck, a dark landing circle with a yellow ring
    // and a white H (floodlit at night), blinking lights round the edge.
    c *= 0.9 + 0.12 * ubNoise(sp * 0.6);
    // Poured panels with joints, and a dashed white safety line inside the
    // parapet: the deck reads as a deck even when only a corner is on screen.
    vec2 jf = fract((rp + hs) / 3.0) - 0.5;
    float joints = ubLine(jf.x, 0.485, px / 3.0) * ubLine(jf.y, 0.485, px / 3.0);
    c *= 1.0 - (1.0 - joints) * 0.2 * (1.0 - smoothstep(0.05, 0.15, px));
    float edgeAlong = eD.x < eD.y ? rp.y : rp.x;
    float safety = ubLine(e - 1.0, 0.1, px) * step(fract(edgeAlong / 2.0), 0.6);
    c = mix(c, bSrgb(0.9, 0.9, 0.86), safety);
    float rr = length(rp);
    float R = min(hs.x, hs.y) * 0.72;
    float pad = 1.0 - smoothstep(R + 0.45 - px, R + 0.45 + px, rr);
    c = mix(c, bSrgb(0.19, 0.21, 0.23) * (0.9 + 0.12 * ubNoise(sp * 1.3)), pad);
    float ring = ubLine(rr - R, 0.22, px);
    c = mix(c, bSrgb(0.95, 0.74, 0.12), ring);
    vec2 hp = rp / (R * 0.5);
    float hpx = px / (R * 0.5);
    float hbar = max(ubBand(abs(hp.x), 0.42, 0.66, hpx) * step(abs(hp.y), 0.85), ubLine(hp.y, 0.11, hpx) * step(abs(hp.x), 0.6));
    c = mix(c, bSrgb(0.93, 0.93, 0.9), hbar);
    glow += (ring * vec3(1.0, 0.72, 0.12) + hbar * vec3(0.9) + pad * vec3(0.02, 0.025, 0.035)) * 0.16 * uNight;
    float k = floor(atan(rp.y, rp.x) / 0.7854 + 0.5) * 0.7854;
    float spot = 1.0 - smoothstep(0.12, 0.22, length(rp - (R + 0.95) * vec2(cos(k), sin(k))));
    float blink = 0.35 + 0.65 * step(0.5, fract(uTime * 0.7 + k * 0.1));
    glow += spot * vec3(1.0, 0.3, 0.15) * blink * (0.4 + 2.0 * uNight);
  }

  // Arts quarter: one flat roof in nine carries a faded mural, seen from above.
  bool flatRoof = type < ${ROOF.gravel} + 0.5 || abs(type - ${ROOF.membrane}) < 0.5;
  int civ = (int(vInfo.z + 0.5) >> 4) & 3;
  if (civ == 2) {
    // The hospital: a red cross on its white roof.
    float s = min(hs.x, hs.y) * 0.6;
    float bar = s * 0.32;
    float cross = max(ubBand(rp.x, -bar, bar, px) * ubBand(rp.y, -s, s, px), ubBand(rp.y, -bar, bar, px) * ubBand(rp.x, -s, s, px));
    c = mix(c, vec3(0.72, 0.08, 0.1), cross);
  } else if (civ == 1) {
    // The police station: a blue band round the roof.
    c = mix(c, vec3(0.1, 0.22, 0.55), ubBand(e, 0.6, 1.4, px));
  } else if (flatRoof && abs(vInfo.w - ${DISTRICTS.indexOf('arts')}.0) < 0.5 && fract(seed * 13.7) < 0.11 && e > 1.0) {
    float pick = fract(seed * 5.3);
    vec3 pinkM = bSrgb(1.0, 0.31, 0.63);
    vec3 cyanM = bSrgb(0.18, 0.83, 0.9);
    vec3 yellowM = bSrgb(1.0, 0.82, 0.25);
    vec3 violetM = bSrgb(0.54, 0.36, 1.0);
    vec3 mural;
    if (pick < 0.34) {
      // Bold diagonal stripes in three colours.
      float k = mod(floor((rp.x + rp.y) / 2.2), 3.0);
      mural = k < 0.5 ? pinkM : k < 1.5 ? cyanM : yellowM;
    } else if (pick < 0.67) {
      // A sunburst: rings out from the middle.
      float k = mod(floor(length(rp) / 1.6), 4.0);
      mural = k < 0.5 ? yellowM : k < 1.5 ? pinkM : k < 2.5 ? violetM : cyanM;
    } else {
      // A zigzag band across a cyan field.
      float zz = abs(fract(along / 4.0) - 0.5) * 4.0 - 1.0;
      mural = abs(across - zz * 1.4) < 1.1 ? pinkM : abs(across - zz * 1.4) < 1.6 ? yellowM : cyanM;
    }
    float inset = smoothstep(0.9, 1.1, e);
    mural = mix(mural, vec3(dot(mural, vec3(0.2126, 0.7152, 0.0722))), 0.3) * (0.82 + 0.18 * ubNoise(sp * 0.7));
    c = mix(c, mural, min(inset * 0.42 * LK_ART, 1.0)); // sun-faded, the roof showing through
  } else if (flatRoof && abs(vInfo.w - ${DISTRICTS.indexOf('downtown')}.0) < 0.5 && fract(seed * 13.7) < 0.12 && e > 1.0) {
    // Downtown: a company's logo on the roof, a ring round a chevron, in cool colours.
    float r = min(hs.x, hs.y) * 0.62;
    float d = length(rp);
    float ring = step(abs(d - r * 0.82), r * 0.12);
    vec2 q = rp / r;
    float chev = step(abs(q.y + abs(q.x) * 0.9 - 0.15), 0.16) * step(abs(q.x), 0.55);
    vec3 logoA = fract(seed * 3.7) < 0.5 ? bSrgb(0.18, 0.83, 0.9) : bSrgb(0.54, 0.36, 1.0);
    c = mix(c, logoA, min(ring * 0.6 * LK_ART, 1.0));
    c = mix(c, bSrgb(0.95, 0.95, 0.97), min(chev * 0.6 * LK_ART, 1.0));
  } else if (abs(vInfo.w - ${DISTRICTS.indexOf('industrial')}.0) < 0.5 && abs(type - ${ROOF.terracotta}) > 0.5 && type < ${ROOF.helipad} - 0.5 && fract(seed * 13.7) < 0.35 && e > 1.2) {
    // The docks: a big yellow bay number painted on the shed roof, and a border line.
    int n = 10 + int(fract(seed * 91.3) * 89.0);
    float sz = min(hs.x, hs.y) * 0.42;
    vec2 q = vec2(longX ? rp.x : rp.y, longX ? -rp.y : rp.x) / sz;
    float digits = sevenSeg(q - vec2(-1.15, -1.0), n / 10) + sevenSeg(q - vec2(0.15, -1.0), n - (n / 10) * 10);
    float border = ubBand(e, 1.2, 1.45, px);
    c = mix(c, bSrgb(0.9, 0.74, 0.2), min(min(1.0, digits + border) * 0.6 * LK_ART, 1.0));
  }
  if (type < ${ROOF.helipad} - 0.5) c *= 0.88 + 0.14 * smoothstep(0.25, 0.75, ubFbm(sp * 0.16)); // water stains
  if (abs(type - ${ROOF.terracotta}) > 0.5) {
    float rim = 1.0 - smoothstep(0.34 - px, 0.34 + px, e);
    float ao = mix(0.6, 1.0, smoothstep(0.34, 1.9, e));
    c = mix(c * ao, wallC * 1.12, rim);
    nW = mix(nW, vec3(0.0, 1.0, 0.0), rim);
  } else {
    c *= mix(0.7, 1.0, smoothstep(0.0, 0.3, e)); // eaves
  }
  col = c;
}
`;

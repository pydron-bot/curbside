import { glintOf, type Glint } from './neonReflect';
import { Color, type Object3D } from 'three';
import type { BuildingPlan, RoofProp } from '../world/buildingPlans';
import { LANDMARK_KNOCK_ID } from '../world/dressing';
import { signalAt } from '../world/signals';
import type { Rect } from '../world/city';
import type { Landmarks } from '../world/landmarkProps';
import type { StreetProps } from '../world/streetProps';
import { GLOW, type GlowSprites } from './glowSprites';
import { look } from './lookLive';
import { PropBatch, propUniforms } from './propBatch';
import { PropModels } from './propModels';
import { addStandIns } from './propStandIns';
import { addCritterModels } from './critterModels';
import { addForestModels } from './forestModels';
import { FOREST_FAR, FOREST_KINDS, UNDER_KINDS, type Forest } from '../world/forest';
import { COUNTRY_LANDMARK_KINDS, COUNTRY_STREET_KINDS } from '../world/countryProps';
import { worldUniforms } from './shaderLib';
import { publicUrl } from '../core/paths';
import { WILDLIFE_ROOTS } from './wildlifeLook';

/** The rooftop kit's models by plan kind (chimneys and solar panels stay boxes in the city mesh). */
const ROOF_MODEL: Partial<Record<RoofProp['kind'], string>> = {
  ac: 'ac_unit',
  vent: 'vent',
  tank: 'water_tank',
  dish: 'satellite_dish',
  antenna: 'antenna',
  housing: 'rooftop_door',
};


/** A booth or garage roof opens while the player is this close to its middle, m. */
const ROOF_CUT_RADIUS = 7.5;
/** ...and the signs on it above this height go with it, m. */
const ROOF_SIGN_HEIGHT = 4.4;
/** The landmarks with a roof to open. */
const ROOFED = new Set(['spray_booth', 'export_bay']);

/** How far in off the kerb a signal's night spill lands (on the lanes it governs), m. */
const SPILL_IN = 4.5;
/** Lens heights on the traffic_light model (red, amber, green), m. */
const LENS_Y = [3.85, 3.55, 3.25] as const;
/** Lens colours (linear) for the glow beside each lit lens. */
const LENS_RGB = [
  [1.0, 0.08, 0.04],
  [1.0, 0.5, 0.04],
  [0.1, 1.0, 0.35],
] as const;

/** Something with a clock for the traffic lights (world/graphSignals.ts GraphSignals). */
export interface SignalClock {
  readonly time: number;
}

const LANDMARK_SET: ReadonlySet<string> = new Set(COUNTRY_LANDMARK_KINDS);

/** The street family's models: every street prop kind but the lamps and trees (a kind left out doesn't draw). */
export const STREET_FAMILY = [
  'traffic_light',
  'hydrant',
  'bench',
  'trash_bin',
  'bollard',
  'newspaper_box',
  'mailbox',
  'dumpster',
  'payphone',
  'road_barrier_long',
  'traffic_cone',
  // Street props, round 2 (box stand-ins until props.glb has them: propStandIns.ts).
  'parking_meter',
  // Low Key's (BLENDER_TODO §16; island.glb has the buoy).
  'power_pole',
  'power_pole_transformer',
  'pier_lamp',
  'buoy',
  'beach_umbrella',
  'beach_lounger',
  'traffic_signal_island',
  'flag_string',
  'planter',
  'bike_rack',
  'recycling_bin',
  'shopping_cart',
  'cafe_table',
  'vending_machine',
  'atm',
  'bus_shelter',
  'food_cart_hotdog',
  'food_cart_coffee',
  'fruit_stand',
  'traffic_barrel',
  'work_barrier',
  'roadwork_sign',
  'steel_plate',
  'work_trench',
  'skip',
  'mini_digger',
  'portable_toilet',
  // Lived-in clutter (world/clutter.ts, world/islandClutter.ts).
  'shrub',
  'shrub_flower',
  'hedge',
  'palmetto',
  'agave',
  'potted_plant',
  'trash_bags',
  'cardboard_boxes',
  'pallets',
  'lawn_flamingo',
  'cooler',
  'surfboards',
  'kayak',
  'lawn_chairs',
  'lobster_traps',
  'bicycle',
  'stop_sign',
  'street_sign',
  'mailbox_post',
  'yard_sign',
  'garden_gnome',
  'bird_bath',
  'wishing_well',
  'tyres',
  'mattress',
  'milk_crates',
  'old_sofa',
  'loose_litter',
  'old_fridge',
  // Northridge's undergrowth, logs and rocks (world/forest.ts; stand-ins on that map only: forestModels.ts), and its kerbside (world/countryProps.ts).
  ...new Set<string>([...UNDER_KINDS, ...COUNTRY_STREET_KINDS].filter((k) => !LANDMARK_SET.has(k))),
];
export const TREE_FAMILY = ['tree_round', 'tree_tall', 'palm', 'flame_tree'];
/** Northridge's trees and their far versions (world/forest.ts). */
export const FOREST_FAMILY = [...FOREST_KINDS, 'fir_far', 'pine_far', 'stand_far'];
/** Trees in view at most (the worst spot measures ~X; past it they'd drop silently: PropBatch.dropped). */
const FOREST_CAPACITY = 1600;

/**
 * Every props.glb model in the world, drawn as seven instanced families
 * (PropBatch): street lamps; street furniture, traffic lights, road works,
 * bus shelters and food carts (box stand-ins where props.glb has no model
 * yet, propStandIns.ts); rooftop
 * kit; trees; landmarks (spray booths, the export garage, the station sign,
 * the safehouse door, payphones, race gantries, ramps); and `things`, the
 * small models that move or come and go each frame (pickup crates, hidden
 * packages, frenzy gems, roadblock barriers and cones), which other
 * presenters add through `things` every frame; and blown-up cars' parts
 * (debris.glb, written by the fx debris). Each family is one draw call
 * (plus one in the shadow pass) while any of it is in view, so the whole
 * street scene adds about a dozen calls whatever is on screen, and the
 * city's per-chunk stand-ins for lamps, rooftop boxes and trees go away.
 *
 * Until pickups.glb / props.glb arrive (or if they fail) nothing here draws
 * and the stand-ins stay: `loaded` tells the presenters which to use.
 */
export class WorldProps {
  readonly lamps = new PropBatch('lamps', ['streetlamp'], 700);
  readonly street = new PropBatch('street', STREET_FAMILY, 1400);
  readonly roofs = new PropBatch('roofs', ['ac_unit', 'vent', 'water_tank', 'satellite_dish', 'rooftop_door', 'antenna'], 1400);
  readonly trees = new PropBatch('trees', TREE_FAMILY, 400, { receiveShadows: false, sway: true });
  readonly landmarks: PropBatch;
  /** Dynamic: refilled every frame by whoever draws pickups, packages, gems and roadblocks. */
  readonly things = new PropBatch(
    'things',
    [
      'crate_pistol',
      'crate_smg',
      'crate_shotgun',
      'crate_grenade',
      'crate_molotov',
      'crate_rocket',
      'crate_horn',
      'crate_taser',
      'crate_stinger',
      'crate_smoke',
      'health_kit',
      'armour',
      'ammo_box',
      'package',
      'cash',
      'frenzy_token',
      'barrier',
      'traffic_cone',
      'road_barrier_long',
      // Stand-ins built in code unless props.glb has them (critterModels.ts).
      'dog',
      'dog_stride',
      'umbrella',
      'dog_lead',
      'placard',
      // Northridge's wildlife (forest.glb, §17.8; render/wildlifeLook.ts): no geometry on the other maps.
      ...WILDLIFE_ROOTS,
      // Bigfoot (render/northridgeLook.ts): a rare dusk on Northridge.
      'bigfoot',
      'bigfoot_look',
    ],
    192,
    { snow: false },
  );
  /** Car parts thrown by explosions (fx debris writes them per frame), tinted with the car's paint; no shadows. */
  readonly debris = new PropBatch('debris', ['door', 'hood', 'bumper', 'wheel', 'panel_a', 'panel_b', 'panel_c'], 96, { shadows: false, snow: false });
  /** A country map's trees (one more draw, and one in the shadow pass), or null. */
  readonly forest: PropBatch | null;
  /** The traffic lights' clock (set by main.ts); the lenses follow it. */
  signals: SignalClock | null = null;
  models: PropModels | null = null;
  private readonly families: PropBatch[];
  private landmarkData: Landmarks | null = null;
  /** Knockable id → [family, handle], once the statics are in. */
  private readonly handles = new Map<number, [PropBatch, number]>();
  private readonly loadedHooks: Array<() => void> = [];
  /** The traffic lights, for their lens glows (signalData). */
  private signalData: Float32Array;
  /** Traffic lights knocked down (1 per signalData entry): no lens glows. */
  private signalDown: Uint8Array;
  /** Scratch for the signals' reflections. */
  private readonly glint: Glint = { x: 0, z: 0, heading: 0, length: 0 };
  /** Wall lamps on landmarks (the station's blue lamp, the safehouse's light): x, y, z, kind (0 police, 1 warm). */
  private wallLamps = new Float32Array(0);

  /** `extra`: more files of models (Low Key's island.glb). `forestData`: a country map's trees and undergrowth (world/forest.ts). */
  constructor(
    private streetProps: StreetProps,
    private plans: readonly BuildingPlan[],
    extra: readonly string[] = [],
    private readonly forestData: Forest | null = null,
  ) {
    this.forest = forestData ? new PropBatch('forest', FOREST_FAMILY, FOREST_CAPACITY, { receiveShadows: false, sway: true, far: FOREST_FAR }) : null;
    this.landmarks = new PropBatch(
      'landmarks',
      // Then Low Key's: its boats (island.glb), lighthouse, lifeguard towers and the pier's jump; the firehouse (all maps); Northridge's big pieces (forest.glb).
      ['spray_booth', 'export_bay', 'police_sign', 'safehouse_door', 'start_gantry', 'ramp', 'kicker', 'boat_skiff', 'boat_cruiser', 'lighthouse', 'lifeguard_tower', 'pier_ramp', 'fire_station', ...COUNTRY_LANDMARK_KINDS],
      // A country map has its junkyard, cliffs and rocks in view too.
      forestData ? 256 : 128,
    );
    this.families = [this.lamps, this.street, this.roofs, this.trees, this.landmarks, this.things, this.debris];
    if (this.forest) this.families.push(this.forest);
    this.signalData = signalData(streetProps);
    this.signalDown = new Uint8Array(this.signalData.length / SIGNAL_STRIDE);
    PropModels.load(publicUrl('assets/props.glb'), publicUrl('assets/pickups.glb'), publicUrl('assets/debris.glb'), ...extra).then(
      (models) => this.useModels(models),
      (err) => console.error('Failed to load the props models', err),
    );
  }

  /** The meshes to put in the scene. */
  get objects(): Object3D[] {
    return this.families.map((f) => f.mesh);
  }

  /** props.glb is in and drawing (until then the city's stand-ins show). */
  get loaded(): boolean {
    return this.models !== null;
  }

  /** Run `fn` once the models are in (now, if they already are). */
  onLoaded(fn: () => void): void {
    if (this.loaded) fn();
    else this.loadedHooks.push(fn);
  }

  /** The landmark models (placed when the models arrive, or now if they're in). */
  setLandmarks(l: Landmarks): void {
    this.landmarkData = l;
    const lamps: number[] = [];
    for (const p of l.props) {
      if (p.kind !== 'police_sign' && p.kind !== 'safehouse_door') continue;
      // The lamp hangs out from the wall (the model's +Z) at its height.
      const out = p.kind === 'police_sign' ? 0.7 : 0.4;
      lamps.push(p.x + Math.sin(p.heading) * out, 3.4, p.z + Math.cos(p.heading) * out, p.kind === 'police_sign' ? 0 : 1);
    }
    this.wallLamps = new Float32Array(lamps);
    if (this.loaded) this.addLandmarks();
  }

  /** A street prop (or a landmark's cone) knocked flying: hide it until restore(). */
  knock(id: number): void {
    const h = this.handles.get(id);
    if (h) h[0].setHidden(h[1], true);
  }

  restore(id: number): void {
    const h = this.handles.get(id);
    if (h) h[0].setHidden(h[1], false);
  }

  /** A traffic light (street prop `id`) knocked down or stood back up: its lenses' glows go out or come back. */
  setSignalDown(id: number, down: boolean): void {
    const d = this.signalData;
    for (let o = 0, n = 0; o < d.length; o += SIGNAL_STRIDE, n++) if (d[o + 5] === id) this.signalDown[n] = down ? 1 : 0;
  }


  /**
   * Start a frame (before anything adds `things`): the static families follow
   * the view; (focusX, focusZ) is the player, whose booth roof opens up.
   */
  begin(view: Rect, focusX = 0, focusZ = 0, focusActive = false, canopy = 0, far = false): void {
    propUniforms.uSignalTime.value = this.signals?.time ?? 0;
    propUniforms.uFocus.value.set(focusX, focusZ, focusActive ? ROOF_CUT_RADIUS : 0);
    // The forest: its crowns open `canopy` m round the player; the far trees while the camera is high.
    const c = propUniforms.uCanopy.value;
    c.set(focusX, focusZ, focusActive && this.forest ? canopy : 0, c.w);
    this.forest?.setFar(far);
    for (const f of this.families) f.begin(view);
  }

  /** The lowest the camera sits on foot (m): no tree reaches past half way up to it. */
  setTreeEye(height: number): void {
    propUniforms.uCanopy.value.w = height;
  }

  /** The low tier draws half the forest. */
  setForestThin(on: boolean): void {
    this.forest?.setThin(on);
  }

  /** Finish the frame (after every presenter has added its things). */
  end(): void {
    for (const f of this.families) f.end();
  }

  /**
   * The lit lens of every traffic light in view, as a coloured glow just in
   * front of it (seen from above the lenses face sideways, so the glow is
   * what reads), and its colour on the road at night. Shared glow batch: free.
   */
  drawGlows(glows: GlowSprites, view: { minX: number; minZ: number; maxX: number; maxZ: number }): void {
    if (!this.loaded) return;
    const time = this.signals?.time ?? 0;
    const night = worldUniforms.uNight.value;
    const d = this.signalData;
    for (let o = 0, n = 0; o < d.length; o += SIGNAL_STRIDE, n++) {
      const x = d[o];
      const z = d[o + 1];
      if (this.signalDown[n] || x < view.minX - 4 || x > view.maxX + 4 || z < view.minZ - 4 || z > view.maxZ + 4) continue;
      const light = signalAt(d[o + 4] > 0.5, time + d[o + 3]);
      const k = light === 'red' ? 0 : light === 'amber' ? 1 : 2;
      const [r, g, b] = LENS_RGB[k];
      const fx = Math.sin(d[o + 2]);
      const fz = Math.cos(d[o + 2]);
      const a = 0.9 + 0.6 * night;
      glows.addFlat(x + fx * 0.45, LENS_Y[k], z + fz * 0.45, d[o + 2], 1.1, 1.1, r * a, g * a, b * a, GLOW.disc);
      if (night > 0.05) {
        // On the lanes it governs: ahead of the pole and in off the kerb (the pole stands right of them).
        const w = 0.35 * night;
        glows.addFlat(x + fx * 3.2 - fz * SPILL_IN, 0.06, z + fz * 3.2 + fx * SPILL_IN, d[o + 2], 4.5, 5.5, r * w, g * w, b * w, GLOW.disc);
        // Its colour streaking in the wet road toward the viewer (neonReflect.ts).
        const e = glows.eye;
        glintOf(x + fx * 0.45, z + fz * 0.45, LENS_Y[k], e.x, e.y, e.z, this.glint);
        const s = this.glint.length;
        const q = (0.3 + 0.35 * worldUniforms.uWetness.value) * night * look.neonReflect;
        glows.addFlat(this.glint.x + Math.sin(this.glint.heading) * s * 0.5, 0.05, this.glint.z + Math.cos(this.glint.heading) * s * 0.5, this.glint.heading, 1.3, s, r * q, g * q, b * q, GLOW.beam);
      }
    }
    // The station's blue lamp (a slow pulse) and the safehouse's light: a halo and a pool below, at night.
    const w = this.wallLamps;
    if (night > 0.05) {
      const t = worldUniforms.uTime.value;
      for (let o = 0; o < w.length; o += 4) {
        const x = w[o];
        const z = w[o + 2];
        if (x < view.minX - 6 || x > view.maxX + 6 || z < view.minZ - 6 || z > view.maxZ + 6) continue;
        const police = w[o + 3] < 0.5;
        const k = night * (police ? 0.75 + 0.25 * Math.sin(t * 2.6) : 1);
        const r = police ? 0.15 : 1.0;
        const g = police ? 0.35 : 0.72;
        const b = police ? 1.0 : 0.4;
        glows.addFlat(x, w[o + 1], z, 0, 1.6, 1.6, r * 1.4 * k, g * 1.4 * k, b * 1.4 * k, GLOW.disc);
        glows.addFlat(x, 0.06, z, 0, 5.5, 5.5, r * 0.4 * k, g * 0.4 * k, b * 0.4 * k, GLOW.disc);
      }
    }
  }

  private useModels(models: PropModels): void {
    this.models = models;
    addStandIns(models);
    addCritterModels(models);
    if (this.forestData) addForestModels(models);
    for (const f of this.families) f.setModels(models);
    this.addStreet();
    if (this.forestData) this.addForest(this.forestData);
    this.addRoofs(models);
    if (this.landmarkData) this.addLandmarks();
    for (const fn of this.loadedHooks) fn();
    this.loadedHooks.length = 0;
  }

  private addStreet(): void {
    const tint = new Color();
    this.streetProps.props.forEach((p, i) => {
      // A map's big country pieces go in with the landmarks (addLandmarks); its own ramps with the rest (islandExtras.ts).
      if (LANDMARK_SET.has(p.kind) || p.kind === 'ramp' || p.kind === 'kicker') return;
      const f = p.kind === 'streetlamp' ? this.lamps : this.trees.kindOf(p.kind) >= 0 ? this.trees : this.street;
      if (p.tint) tint.set(p.tint);
      else tint.setRGB(1, 1, 1);
      const h = f.addStatic(p.kind, p.x, 0, p.z, p.heading, p.scale, p.scale, p.scale, p.phase, p.eastWest ? 1 : 0, 0, tint.r, tint.g, tint.b);
      this.handles.set(i, [f, h]);
    });
  }

  /** The forest's trees (scale across, height its own) and its undergrowth, logs and rocks in the street family. */
  private addForest(f: Forest): void {
    const forest = this.forest!;
    const t = f.trees;
    forest.reserve(t.count);
    for (let i = 0; i < t.count; i++) forest.addStatic(FOREST_KINDS[t.kind[i]], t.x[i], t.y[i], t.z[i], t.heading[i], t.scale[i], t.height[i], t.scale[i]);
    const u = f.under;
    for (let i = 0; i < u.count; i++) {
      const kind = UNDER_KINDS[u.kind[i]];
      // The big rocks go in with the landmarks (addLandmarks).
      if (!LANDMARK_SET.has(kind)) this.street.addStatic(kind, u.x[i], u.y[i], u.z[i], u.heading[i], u.scale[i], u.height[i], u.scale[i]);
    }
  }

  private addLandmarks(): void {
    const l = this.landmarkData!;
    this.landmarks.clearStatic();
    // The forest's big rocks (cleared with the rest) and the map's big country pieces (barns, car stacks, the mill).
    const u = this.forestData?.under;
    for (let i = 0; u && i < u.count; i++) {
      const kind = UNDER_KINDS[u.kind[i]];
      if (LANDMARK_SET.has(kind)) this.landmarks.addStatic(kind, u.x[i], u.y[i], u.z[i], u.heading[i], u.scale[i], u.height[i], u.scale[i]);
    }
    const tint = new Color();
    this.streetProps.props.forEach((p, i) => {
      if (!LANDMARK_SET.has(p.kind)) return;
      if (p.tint) tint.set(p.tint);
      else tint.setRGB(1, 1, 1);
      // The sawmill's roof opens while you're under it (booth_roof).
      this.handles.set(i, [this.landmarks, this.landmarks.addStatic(p.kind, p.x, p.y ?? 0, p.z, p.heading, p.scale, p.scale, p.scale, p.phase, p.kind === 'sawmill' ? ROOF_SIGN_HEIGHT : 0, 0, tint.r, tint.g, tint.b)]);
    });
    l.props.forEach((p, i) => {
      const f = this.landmarks.kindOf(p.kind) >= 0 ? this.landmarks : this.street;
      const h = f.addStatic(p.kind, p.x, p.y, p.z, p.heading, p.sx, p.sy, p.sz, 0, ROOFED.has(p.kind) ? ROOF_SIGN_HEIGHT : 0);
      this.handles.set(LANDMARK_KNOCK_ID + i, [f, h]);
    });
  }

  /**
   * The rooftop kit, fitted to the footprints the building plans gave them:
   * scaled to fill the rect (the stair hut to fit its housing, long side
   * along the long side), the model's own off-centre bounds allowed for.
   */
  private addRoofs(models: PropModels): void {
    for (const plan of this.plans) {
      for (const p of plan.props) {
        const name = ROOF_MODEL[p.kind];
        const d = name ? models.dims(name) : undefined;
        if (!name || !d) continue;
        const mw = d.max.x - d.min.x;
        const md = d.max.z - d.min.z;
        const w = p.maxX - p.minX;
        const depth = p.maxZ - p.minZ;
        let yaw = p.yaw;
        let s: number;
        if (p.kind === 'housing') {
          yaw = w > depth ? Math.PI / 2 : 0;
          const turned = w > depth;
          s = Math.max(0.75, Math.min(1.4, Math.min((turned ? depth : w) / mw, (turned ? w : depth) / md)));
        } else {
          const turned = Math.abs(Math.sin(yaw)) > 0.5;
          s = ((turned ? depth : w) / mw + (turned ? w : depth) / md) / 2;
        }
        // Centre the model's bounds (not its origin) on the footprint.
        const cx = ((d.min.x + d.max.x) / 2) * s;
        const cz = ((d.min.z + d.max.z) / 2) * s;
        const c = Math.cos(yaw);
        const sn = Math.sin(yaw);
        const x = (p.minX + p.maxX) / 2 - (cx * c + cz * sn);
        const z = (p.minZ + p.maxZ) / 2 - (-cx * sn + cz * c);
        this.roofs.addStatic(name, x, p.y0, z, yaw, s, s, s, (x * 0.37 + z * 0.11) % 1);
      }
    }
  }
}

/** Floats per traffic light in signalData. */
const SIGNAL_STRIDE = 6;

/** The traffic lights, for their lens glows: x, z, heading, cycle offset, east-west (1/0), street prop index each. */
function signalData(streetProps: StreetProps): Float32Array {
  const out: number[] = [];
  streetProps.props.forEach((p, i) => {
    if (p.kind === 'traffic_light') out.push(p.x, p.z, p.heading, p.phase, p.eastWest ? 1 : 0, i);
  });
  return new Float32Array(out);
}

import { Object3D, Vector3, type Camera, type DataTexture, type Mesh, type Scene, type WebGLRenderer } from 'three';
import { planBuildings, type BuildingPlan } from '../world/buildingPlans';
import type { City, Rect } from '../world/city';
import { createCityMesh, graphLayout, type CityMesh } from '../world/cityMesh';
import type { StreetProps } from '../world/streetProps';
import type { Pickup } from '../world/pickups';
import type { CameraRig } from './cameraRig';
import { CharacterBodies } from './characterBodies';
import { ContactShadows } from './contactShadows';
import { Flyovers } from './flyovers';
import { GLOW, GlowSprites } from './glowSprites';
import { SOURCE_STRIDE, glintOf, inView, neonSources, onRoad, type Glint } from './neonReflect';
import { planSearchlights, searchlightHeading } from '../world/searchlights';
import { COUNTRY_PROP_KINDS } from '../world/countryProps';

const COUNTRY_KIND: ReadonlySet<string> = new Set(COUNTRY_PROP_KINDS);

/** A searchlight's beam reaches this far, m. */
const SEARCH_REACH = 60;

/** Adds faked lights for one frame (muzzle flashes, beacons, ...); `view` is the visible ground. */
export type GlowSource = (glows: GlowSprites, view: Rect) => void;
import { LowResFx, type LowResSource } from './lowResFx';
import { PickupMesh } from './pickupMesh';
import { PostEffects, getExposure, mountNeonFilter, mountVignette, precompile, setExposure } from './post';
import { getQuality, onQualityChange } from './quality';
import { look } from './lookLive';
import { SceneLighting, rainShadow } from './sceneLighting';
import { setSeeThrough, worldUniforms } from './shaderLib';
import { SEE_THROUGH_AIM_CAR, SEE_THROUGH_AIM_FOOT, seeThroughRadius } from './seeThrough';
import { driveMarker, type DriveMarker } from './playerMarker';
import { SunShadow } from './sunShadow';
import { TimeOfDay } from './timeOfDay';
import { CarBatch } from './vehicleBatch';
import { WorldProps } from './worldProps';
import { publicUrl } from '../core/paths';
import type { IslandWorld } from '../world/islandWorld';
import { createIslandGround } from './island/islandGround';
import { DECK_HOLE, createIslandPaving } from './island/islandPaving';
import { createIslandDecks } from './island/islandDecks';
import { createIslandBuildings } from './island/islandBuildings';
import { createSky, type Sky } from './island/sky';
import { createPowerLines } from './island/powerLines';
import { createReliefMesh } from './island/reliefMesh';
import { useLampField } from './shaderLib';

/** Where the player is, for the marker that keeps them findable. */
export interface PlayerView {
  x: number;
  z: number;
  /** Game heading: facing (sin h, cos h). */
  heading: number;
  driving: boolean;
  /** Ground speed, m/s. */
  speed: number;
  alive: boolean;
  /** Driving: how far the vehicle's body reaches (CarBody.reach), sizing the ring. */
  reach: number;
  /** The ground under them, m: on foot a pier's deck, on foot or driving a bridge's; 0 elsewhere. */
  y?: number;
  /** Under a bridge or an overpass: a hole opens in its deck over them. */
  under?: boolean;
}

/** The forest's far trees swap in above this camera height and back below the other, m. */
const FAR_TREES_ABOVE = 42;
const FAR_TREES_BELOW = 36;

/** How far round the player the forest's crowns open: ~7 m on foot, 10–14 m driving (more at speed), m. */
function canopyRadius(p: PlayerView | null): number {
  if (!p) return 0;
  return p.driving ? 10 + Math.min(4, p.speed / 6) : 7;
}

/** Marker colour (linear): a warm gold that reads on asphalt, paving and grass. */
const MARKER = [1.0, 0.62, 0.08] as const;

/**
 * The world's look in one place: renderer-facing setup (lights, time of
 * day, sun shadows, bloom, vignette), the ground and city meshes, and the
 * batched renderers every person and car is drawn by. main.ts creates it,
 * calls update() each frame and render() to draw.
 *
 * Per-frame draw calls stay low because everything repeated is instanced:
 * all people 1 per body on screen (+1 for the weapons in hand), all cars ~1 per model, all glows 1, all contact shadows 1,
 * the city ~4–5 per visible 256 m chunk.
 */
export class Look {
  readonly time = new TimeOfDay();
  /** Planes and blimps passing over by day, as shadows (render/flyovers.ts). */
  readonly flyovers = new Flyovers();
  readonly lighting: SceneLighting;
  /** Everyone, by body (one batch each), and what they hold. */
  readonly characters: CharacterBodies;
  readonly cars: CarBatch;
  readonly glows = new GlowSprites();
  readonly contactShadows = new ContactShadows();
  readonly pickups: PickupMesh;
  /** props.glb / pickups.glb models: street furniture, rooftop kit, trees, landmarks, and per-frame `things`. */
  readonly props: WorldProps;
  /** Settings → Neon filter's layer over the view (hidden while the setting is off). */
  readonly neonFilter: HTMLElement;
  /** The camera's world position, for the glows' reflections. */
  private readonly eyeAt = new Vector3();
  readonly post: PostEffects;
  /** Smoke and dust drawn at the tier's fxScale when that saves fill (see useLowResFx). */
  readonly lowFx: LowResFx;
  /** Every building's dressing (roof, props, shopfronts), in city.buildings order. */
  readonly plans: readonly BuildingPlan[];
  private readonly sunShadow: SunShadow;
  /** The grid city's buildings (null on Low Key, whose scenery is `island`). */
  private readonly city: CityMesh | null;
  private readonly ground: Mesh;
  /** Low Key's paving, buildings and waterfront (null in the city). */
  private readonly island: Object3D | null = null;
  /** The sky dome (Low Key: its low views see the horizon). */
  private readonly sky: Sky | null = null;
  private searchlights: ReturnType<typeof planSearchlights>;
  private neon: ReturnType<typeof neonSources>;
  private readonly view: Rect = { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };
  private dt = 0;
  private player: PlayerView | null = null;
  private readonly markerSize: DriveMarker = { ring: 0, ahead: 0, chevron: 0 };
  private warmedUp = false;
  /** Every city chunk's buffers are on the GPU (see uploadCity). */
  private uploaded = false;
  private readonly glowSources: GlowSource[] = [];
  /**
   * Multiplier on the sky's exposure, for flashes (e.g. an explosion kicking
   * it to 1.8 and easing back). The sky sets exposure every frame, so set
   * this rather than the exposure (post.ts setExposure).
   */
  exposureBoost = 1;
  /** Cut a hole round the player in the tilted view (Observe's free camera turns it off). */
  seeThrough = true;
  /** The forest draws its far trees (the camera is high). */
  private farTrees = false;
  /** Metres added to the fog's near and far each frame (Observe mode's high camera; 0 in play). */
  fogPush = 0;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly scene: Scene,
    city: City,
    private readonly rig: CameraRig,
    pickups: Pickup[],
    overlayParent: HTMLElement,
    streetProps: StreetProps,
    /** The map's world (world/islandWorld.ts): its ground, buildings and scenery. */
    islandWorld: IslandWorld,
  ) {
    this.lighting = new SceneLighting(scene);
    this.sunShadow = new SunShadow(renderer, this.lighting.sun);
    useLampField(islandWorld.lamps);
    const u = islandWorld.urban;
    this.ground = createIslandGround(islandWorld.field, u && { zones: u.zones, cells: u.cells, buildings: city.buildings });
    scene.add(this.ground);
    // A map's city buildings (world/cityLots.ts): the City's meshes and plans, laid out over their extent.
    this.plans = planBuildings(city);
    this.city = city.buildings.length ? createCityMesh(city, this.plans, graphLayout(city.buildings)) : null;
    if (this.city) scene.add(this.city.root);
    const root = new Object3D();
    root.name = 'island';
    const field = islandWorld.field;
    const zones = this.ground.userData.urbanZones as DataTexture | undefined;
    const paving = zones
      ? { zones, origin: [field.minX, field.minZ] as [number, number], cell: field.cell, size: [field.cols, field.rows] as [number, number], ao: this.ground.userData.urbanAo, aoInfo: this.ground.userData.urbanAoInfo }
      : null;
    // On its own in the scene, so the GPU breakdown counts it with the ground.
    scene.add(createIslandPaving(islandWorld.island, paving));
    // Bridges and overpasses: their decks, and their shadows on what's under them (two draws, none without).
    const decks = createIslandDecks(islandWorld.island);
    if (decks) root.add(decks.deck, decks.shadow);
    // A mountain map (a forest or rural grounds) builds like a mountain town.
    const buildings = createIslandBuildings(islandWorld.island, islandWorld.forest !== null || islandWorld.field.rural !== null);
    root.add(buildings.root);
    root.add(createPowerLines(islandWorld.power));
    // A valley's mountains and gorges (world/relief.ts).
    if (islandWorld.relief) root.add(createReliefMesh(islandWorld.relief, islandWorld.island.bounds));
    this.addGlowSource((g, view) => buildings.drawGlows(g, view));
    scene.add(root);
    this.island = root;
    this.sky = createSky();
    scene.add(this.sky.mesh);
    const plans = this.plans;
    // forest.glb only where its models are used (a country map, or a map placing its pieces): the others never fetch it.
    const country = islandWorld.forest !== null || streetProps.props.some((p) => COUNTRY_KIND.has(p.kind));
    const files = [publicUrl('assets/island.glb'), ...(country ? [publicUrl('assets/forest.glb')] : [])];
    this.props = new WorldProps(streetProps, plans, files, islandWorld.forest);
    scene.add(...this.props.objects);
    // The models replace the city's box stand-ins for lamps, rooftop kit and trees.
    // PropBatch swaps only its vertex texture (same compiled shaders), so no full-scene recompile is needed.
    this.props.onLoaded(() => {
      this.city?.hideStandIns();
    });
    this.addGlowSource((g, view) => this.props.drawGlows(g, view));
    // Searchlights sweeping from downtown's tallest roofs at night (world/searchlights.ts).
    this.searchlights = planSearchlights(city.buildings, this.plans);
    this.addGlowSource((g) => {
      const night = worldUniforms.uNight.value;
      if (night < 0.05) return;
      const t = worldUniforms.uTime.value;
      for (const s of this.searchlights) {
        const h = searchlightHeading(s, t);
        const k = 0.3 * night * look.searchlights;
        g.addFlat(s.x + Math.sin(h) * SEARCH_REACH * 0.5, s.y + 2, s.z + Math.cos(h) * SEARCH_REACH * 0.5, h, 16, SEARCH_REACH, 0.55 * k, 0.62 * k, 0.75 * k, GLOW.search);
        const f = night * look.searchlights;
        g.addFlat(s.x, s.y + 0.6, s.z, 0, 2.4, 2.4, 1.2 * f, 1.25 * f, 1.35 * f, GLOW.disc);
      }
    });
    // Neon in the wet road at night (render/neonReflect.ts).
    this.neon = neonSources(city.buildings, this.plans);
    const glint: Glint = { x: 0, z: 0, heading: 0, length: 0 };
    this.addGlowSource((g, view) => {
      const neon = this.neon;
      const night = worldUniforms.uNight.value;
      if (night < 0.05) return;
      const k = night * (0.13 + 0.25 * worldUniforms.uWetness.value) * look.neonReflect;
      const e = g.eye;
      for (let o = 0; o < neon.length; o += SOURCE_STRIDE) {
        if (!inView(view, neon[o], neon[o + 1], 8)) continue;
        glintOf(neon[o], neon[o + 1], neon[o + 2], e.x, e.y, e.z, glint);
        const w = Math.min(2.4, Math.max(1, neon[o + 3] * 0.3));
        const s = glint.length;
        const mx = glint.x + Math.sin(glint.heading) * s * 0.5;
        const mz = glint.z + Math.cos(glint.heading) * s * 0.5;
        if (!onRoad(mx, mz)) continue;
        g.addFlat(mx, 0.05, mz, glint.heading, w, s, neon[o + 4] * k, neon[o + 5] * k, neon[o + 6] * k, GLOW.beam);
      }
    });
    this.characters = new CharacterBodies();
    this.cars = new CarBatch(renderer);
    this.pickups = new PickupMesh(pickups, this.props);
    scene.add(...this.characters.meshes, this.cars.root, this.pickups.mesh, this.contactShadows.mesh, this.glows.mesh);
    this.post = new PostEffects(renderer);
    this.lowFx = new LowResFx(renderer, city.buildings);
    scene.add(this.lowFx.composite);
    renderer.info.autoReset = false; // reset once per frame in render()
    mountVignette(overlayParent);
    this.neonFilter = mountNeonFilter(overlayParent);
    onQualityChange(() => this.applyTier());
    this.applyTier();
    // Lost GPU state is rebuilt by three.js, except what was rendered into a
    // target; programs come back lazily, so warm them all up again too.
    renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.cars.buildEnvironment();
      this.warmedUp = false;
      this.uploaded = false;
    });
    this.update(0, null);
  }

  /** Advance the clock and the sky; `player` places the marker (null hides it). */
  update(dt: number, player: PlayerView | null): void {
    this.dt = dt;
    this.player = player;
    this.time.update(dt);
    worldUniforms.uTime.value += dt;
    this.flyovers.update(dt, this.time.hour, player?.x ?? 0, player?.z ?? 0);
    const rain = worldUniforms.uRain.value;
    const sky = this.lighting.apply(this.time.hour, rain);
    setExposure(getExposure() * this.exposureBoost);
    // Observe mode's wide zoom: the haze starts as far over the street as it does from play height.
    const fog = this.lighting.fog;
    fog.near += this.fogPush;
    fog.far += this.fogPush;
    this.sunShadow.setStrength(Math.min(1, sky.shadowStrength * look.shadowDarkness * rainShadow(rain)));
    this.cars.setTimeOfDay(this.time.hour, sky.night, sky.envIntensity);
    this.post.setNight(sky.night, look.bloom);
    this.city?.update(sky.night);
  }

  /** Draw a frame: fill the batched renderers for this view, fit the shadows, render. */
  render(camera: Camera): void {
    if (!this.warmedUp) this.warmUp(camera);
    this.sky?.update(camera, this.lighting.fog);
    const view = this.rig.visibleGround(this.view);
    this.contactShadows.begin();
    this.glows.begin();
    const p = this.player;
    camera.getWorldPosition(this.eyeAt);
    this.props.begin(view, p?.x ?? 0, p?.z ?? 0, p !== null && p.alive, canopyRadius(p), this.forestFar(p));
    this.characters.flush(this.contactShadows, view);
    this.cars.flush(view, this.dt, this.contactShadows, this.glows);
    // A redraw without update() (resized while paused) must not read as motion.
    this.dt = 0;
    this.pickups.update(worldUniforms.uTime.value, this.glows, view);
    this.aimSeeThrough(p);
    const hole = DECK_HOLE.value;
    if (p && p.alive && p.under) hole.set(p.x, p.y ?? 0, p.z, p.driving ? 3 + p.reach : 3.2);
    else hole.w = 0;
    this.glows.eye.x = this.eyeAt.x;
    this.glows.eye.y = this.eyeAt.y;
    this.glows.eye.z = this.eyeAt.z;
    this.addMarker();
    for (let i = 0; i < this.glowSources.length; i++) this.glowSources[i](this.glows, view);
    this.props.end();
    this.contactShadows.end();
    this.glows.end();
    this.sunShadow.update(view, this.lighting.toLight);
    if (!this.uploaded) this.uploadCity(camera);
    // Count the whole frame (offscreen smoke, shadow pass, scene, bloom), not just the last pass.
    this.renderer.info.reset();
    this.lowFx.render(camera);
    this.renderer.render(this.scene, camera);
  }

  /**
   * Hand the soft particles (Effects.lowRes) to the offscreen path: on tiers
   * with fxScale under 1 they're drawn small and composited when that saves
   * fill. Call before the first frame (the warm-up compiles its programs).
   */
  useLowResFx(source: LowResSource): void {
    this.lowFx.attach(source);
    this.warmedUp = false;
  }

  /**
   * Compile every program now: the scene's for the pass it really draws
   * into, the cars' depth variants and the offscreen smoke passes. Behind
   * the title or a pause card, never mid-play.
   */
  precompile(camera: Camera): void {
    // What's hidden now is compiled all the same: the sky (hidden from the steep play
    // camera, sky.ts), and whatever hides while it has nothing to draw (the shark, rods, batches).
    const hidden: Object3D[] = [];
    this.scene.traverse((o) => {
      if (o.visible) return;
      hidden.push(o);
      o.visible = true;
    });
    precompile(this.renderer, this.scene, camera);
    for (const o of hidden) o.visible = false;
    this.cars.precompileDepth(this.scene, camera);
    this.lowFx.precompile(camera);
  }

  /**
   * Settings → View: turn the see-through cut on or off. Materials that cut
   * key their programs on it, so they rebuild here; precompile afterwards,
   * behind the menu.
   */
  setSeeThrough(on: boolean): void {
    if (!setSeeThrough(on)) return;
    this.scene.traverse((o) => {
      const m = (o as Mesh).material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) mat.needsUpdate = true;
    });
  }

  /**
   * The destruction test's craters in the building shader (on while the test
   * is). Switching on compiles one program variant: do it before the first
   * frame or while paused, then warm the shaders.
   */
  setBreaches(on: boolean): void {
    this.city?.setBreaches(on);
  }

  /**
   * Have `source` add faked lights every frame, drawn with all the other
   * glows (no extra draw call). Returns a function that removes it.
   */
  addGlowSource(source: GlowSource): () => void {
    this.glowSources.push(source);
    return () => {
      const i = this.glowSources.indexOf(source);
      if (i >= 0) this.glowSources.splice(i, 1);
    };
  }

  /**
   * Compile every program before play, including the night-only glow meshes
   * that are hidden by day (compile() walks hidden objects too): otherwise
   * the first dusk would stall a frame compiling them mid-drive.
   */
  private warmUp(camera: Camera): void {
    this.warmedUp = true;
    this.precompile(camera);
  }

  /**
   * Draw the whole city once with culling off (night-only meshes too), so
   * every chunk's instanced buffers go up to the GPU now, behind the title
   * or the pause card: renderer.compile builds programs but uploads nothing,
   * so otherwise each chunk uploaded on the first frame it came into view (a
   * small hitch driving fast into a new district, or a Chaos Run's random
   * start). The real render straight after overwrites this one.
   */
  private uploadCity(camera: Camera): void {
    this.uploaded = true;
    const touched: Object3D[] = [];
    const state: boolean[] = [];
    const visit = (o: Object3D) => {
      if (!('isMesh' in o)) return;
      touched.push(o);
      state.push(o.frustumCulled, o.visible);
      o.frustumCulled = false;
      o.visible = true;
    };
    this.city?.root.traverse(visit);
    this.island?.traverse(visit);
    this.renderer.render(this.scene, camera);
    for (let i = 0; i < touched.length; i++) {
      touched[i].frustumCulled = state[i * 2];
      touched[i].visible = state[i * 2 + 1];
    }
  }

  /** The tilted view: open a hole round the player through whatever stands between them and the eye. */
  private aimSeeThrough(p: PlayerView | null): void {
    const u = worldUniforms.uSeeThrough.value;
    if (!this.seeThrough || !this.rig.angled || !p || !p.alive) {
      u.w = 0;
      return;
    }
    const y = p.driving ? SEE_THROUGH_AIM_CAR : SEE_THROUGH_AIM_FOOT;
    const e = this.eyeAt;
    const dist = Math.hypot(e.x - p.x, e.y - y, e.z - p.z);
    u.set(p.x, y, p.z, seeThroughRadius(dist, p.driving ? p.reach : 0));
  }

  /** On foot: a pulsing ring and a heading chevron; driving: a ring round the car that dims at speed, and a chevron ahead. */
  private addMarker(): void {
    const p = this.player;
    if (!p || !p.alive) return;
    const t = worldUniforms.uTime.value;
    const pulse = 0.5 + 0.5 * Math.sin(t * 4);
    const [r, g, b] = MARKER;
    if (!p.driving) {
      const k = 0.55 + 0.35 * pulse;
      const size = 1.7 + 0.25 * pulse;
      const y = p.y ?? 0;
      this.glows.addFlat(p.x, y + 0.05, p.z, 0, size, size, r * k, g * k, b * k, GLOW.ring);
      const fx = Math.sin(p.heading);
      const fz = Math.cos(p.heading);
      this.glows.addFlat(p.x + fx * 1.25, y + 0.06, p.z + fz * 1.25, p.heading, 0.7, 0.55, r * 0.9, g * 0.9, b * 0.9, GLOW.chevron);
    } else {
      // The ring fades as the car picks up speed, but not out: among
      // same-coloured traffic you'd lose your own car. At speed a chevron
      // just ahead of the bumper takes over (both in the glow batch: free).
      const fast = Math.min(1, Math.max(0, (p.speed - 4) / 10));
      const k = (0.35 + 0.2 * pulse) * Math.max(0.3, 1 - fast);
      const m = driveMarker(p.reach, this.markerSize);
      // On the road's floor (a bridge's deck), not the ground under it.
      const y = p.y ?? 0;
      this.glows.addFlat(p.x, y + 0.05, p.z, p.heading, m.ring, m.ring, r * k, g * k, b * k, GLOW.ring);
      if (fast > 0.05) {
        const kc = 0.8 * fast;
        const ahead = m.ahead;
        this.glows.addFlat(p.x + Math.sin(p.heading) * ahead, y + 0.06, p.z + Math.cos(p.heading) * ahead, p.heading, 1.5 * m.chevron, 1.1 * m.chevron, r * kc, g * kc, b * kc, GLOW.chevron);
      }
    }
  }

  private applyTier(): void {
    // Without a shadow map the contact shadows do all the grounding.
    this.contactShadows.strength = getQuality().shadowMapSize > 0 ? 1 : 1.35;
    this.props.setForestThin(getQuality().name === 'low');
  }

  /** The forest's far trees while the camera is high over the player (with a margin, so it doesn't flicker). */
  private forestFar(p: PlayerView | null): boolean {
    const h = this.eyeAt.y - (p?.y ?? 0);
    this.farTrees = h > (this.farTrees ? FAR_TREES_BELOW : FAR_TREES_ABOVE);
    return this.farTrees;
  }
}

/**
 * Keeps the streets populated around the player: AI traffic and a sidewalk
 * crowd spawn just out of view and are recycled once far away and off-screen,
 * so density stays constant wherever you go and nothing pops in or out in
 * front of the camera.
 *
 * Everything is recycled rather than rebuilt: retired cars wait in a spare
 * pool (hidden) and come back as new traffic, ped models are pooled, and the
 * number of live cars is bounded however many get carjacked or abandoned.
 * Pure logic (three.js only as types), so it's tested with fakes.
 */
import type { ColorRepresentation } from 'three';
import type { PedState } from '../entities/pedestrian';
import { createVehicleState, isEmergency, type VehicleArchetype, type VehicleControls, type VehicleState } from '../entities/vehicle';
import type { CarMesh } from '../render/carMesh';
import type { CharacterModel, Outfit } from '../render/characterModel';
import { type IslanderRoster, outfitAt } from './islanders';
import { HAIR, PANTS, SHIRTS, SKIN, randomCrowdLook } from './crowdLook';
import { CAP_COLOURS, STORY_BODIES, pickCrowdBody, type BodyKind } from './bodies';
import { activeWalks, cornerPoint, spawnPed, type PedAgent } from '../systems/crowd';
import { faceAlong, nearestWalk, type Walks } from '../systems/sidewalks';
import type { DamageState } from '../systems/damage';
import type { PursuitDriver } from '../systems/pursuit';
import type { WeaponKind } from '../systems/weapons';
import { isHopeless, onLanes, spawnAi, spawnAiAt, type AiDriver, type Obstacle } from '../systems/traffic';
import { newSimClock, type SimClock } from '../systems/simLod';
import { rollTrait } from '../systems/driverTraits';
import { BLOCKS_PER_SIDE, BLOCK_SIZE, HALF_EXTENT, ROAD_WIDTH, SIDEWALK, type Rect } from '../world/city';
import { DIRS, MAX_NODE } from '../world/roads';
import { len2 } from '../core/len';

export interface Vehicle {
  archetype: VehicleArchetype;
  paint: ColorRepresentation;
  sim: VehicleState;
  prev: VehicleState;
  mesh: CarMesh;
  /** Set while an NPC is driving it. */
  ai: AiDriver | null;
  damage: DamageState;
  /** Seconds since it blew up (for lingering smoke). */
  wreckAge: number;
  /** Showing the burnt-out look; must be restored before the car is reused. */
  charred: boolean;
  /**
   * A police unit's car: the police system spawns, drives and retires it,
   * and Population neither recycles it nor counts it as traffic.
   */
  police?: boolean;
  /** Chasing the player (a police unit, or a driver in a road rage): drives with this instead of `ai`. */
  pursuit?: PursuitDriver | null;
  /** Sold at the docks and waiting for the crane: nobody can get back in. */
  exported?: boolean;
  /** A bike lying on its side after a crash threw its rider (stood up again by whoever gets on). */
  tipped?: boolean;
  /** An ambulance or fire truck on a call: lights and siren, in a hurry, and traffic gives way. */
  emergency?: boolean;
  /**
   * Brought in by a city scene (game/cityLife.ts: an ambulance, a chase, a
   * race): the scene retires it, and Population neither recycles it nor
   * counts it as traffic.
   */
  ambient?: boolean;
  /** A city scene steering it this step (instead of traffic's driveAi); null controls hand it back to traffic for the step. */
  scene?: SceneDriver | null;
  /** Parked at the kerb by upkeep: counted apart from abandoned cars and wrecks. */
  parked?: boolean;
  /** Parked at a station's bay (a cruiser, an engine): `parked`, but outside PARKED_COUNT. */
  bay?: boolean;
  /** Left in the road by a city scene (a crash, a getaway): a tow truck may take it (scenes/accidents.ts). */
  towable?: boolean;
  /** Its driver's tick clock (systems/simLod.ts); without one it thinks every step. */
  lod?: SimClock;
}

/** Something that drives a vehicle for a city scene (allocation-free: returns a reused object). */
export interface SceneDriver {
  drive(v: Vehicle, obstacles: Obstacle[], dt: number): VehicleControls | null;
}

export interface CrowdPed {
  agent: PedAgent;
  prev: PedState;
  model: CharacterModel;
  /** The gun this person draws when they shoot (a pistol if unset; SWAT carry SMGs). */
  gun?: WeaponKind;
  /** On their phone (a witness calling or filming, game/scenes/witnesses.ts): held up in the one-handed aim pose. */
  phone?: boolean;
  /** Their tick clock (systems/simLod.ts); without one they think every step. */
  lod?: SimClock;
  /** Which of the townsfolk this is (game/islanders.ts, game/citizens.ts), if one. */
  islander?: number;
  /** Where their feet are drawn, eased (render/peoplePose.ts: up on a pier, down in the sea), m. */
  standY?: number;
}

// --- Tunables -------------------------------------------------------------
/** AI cars kept around the player (scaled by the quality tier). */
export const TRAFFIC_COUNT = 24;
/** Sidewalk peds kept around the player (scaled by the quality tier). */
export const CROWD_COUNT = 22;
/** Traffic appears this far from the player, m (always off-screen). */
export const TRAFFIC_SPAWN = [70, 160] as const;
/** First fill: closer, so the opening screen already has cars about. */
export const TRAFFIC_SEED_SPAWN = [40, 160] as const;
/** Cars further than this (and off-screen) are recycled, m. */
export const TRAFFIC_DESPAWN = 200;
/** Share of traffic spawns placed ahead of the player's direction of travel. */
export const TRAFFIC_AHEAD_BIAS = 0.7;
/** Half-angle of the "ahead" cone, radians. */
const AHEAD_SPREAD = Math.PI / 3;
/** Crowd appears this far from the player, m (always off-screen). */
export const CROWD_SPAWN = [20, 60] as const;
export const CROWD_SEED_SPAWN = [16, 60] as const;
/** Peds further than this (and off-screen) are recycled, m. */
export const CROWD_DESPAWN = 80;
/** Peds spawn in little groups... */
export const CROWD_CLUSTER = [2, 4] as const;
/** ...about half of them gathered at street corners... */
export const CORNER_SHARE = 0.5;
/** ...and most heading the player's way, so they walk into view. */
export const TOWARD_PLAYER_SHARE = 0.75;
/** Parked, abandoned and wrecked cars kept at most; older ones are recycled off-screen. */
export const MAX_IDLE_VEHICLES = 8;
/** Cars parked at the kerbs around the player (scaled by the quality tier), on top of the idle ones. */
export const PARKED_COUNT = 10;
/**
 * Spawns stay this far outside the visible ground rectangle, m. The camera
 * moves well under a metre per frame even at top speed, so this is plenty.
 */
export const VIEW_MARGIN = 4;
/** New traffic placed per maintain() call (outside the seed pass), to spread the cost. */
const TRAFFIC_SPAWNS_PER_CALL = 4;
const CROWD_TRIES_PER_CALL = 24;
/** Pooled ped models kept for reuse; past this the longest-waiting one is disposed. */
const MAX_SPARE_MODELS = 40;
/**
 * Every outfit slot back to the model's own colour: a pooled model is dressed
 * over this, so nothing of its last outfit (an officer's black shoes, the
 * Collector's white suit on Deacon Pike) carries over to whoever wears it next.
 */
const BARE: Outfit = { skin: undefined, hair: undefined, shirt: undefined, pants: undefined, shoes: undefined, accent: undefined, look: undefined };
/** Minimum gap between a new car and any other, m. */
const SPAWN_GAP = 10;
/** A parking spot counts as taken when a car is this close to it (each axis), m. */
const PARK_CLEAR = 4;

/**
 * What traffic is made of (weights sum to 1): mostly saloons, now and then a
 * special (a bus, a muscle car, a limo, a garbage truck, an ice cream van,
 * an ambulance on a call...) and a scooter weaving through.
 */
export const TRAFFIC_MIX: Array<[VehicleArchetype, number]> = [
  ['sedan', 0.24],
  ['compact', 0.19],
  ['taxi', 0.12],
  ['pickup', 0.1],
  ['van', 0.1],
  ['sports', 0.07],
  ['muscle', 0.04],
  ['scooter', 0.025],
  ['bus', 0.025],
  ['limo', 0.02],
  ['garbage_truck', 0.015],
  ['tow_truck', 0.015],
  ['ice_cream_van', 0.015],
  ['ambulance', 0.015],
  ['firetruck', 0.01],
];
/** Share of ambulances and fire trucks in traffic that are on a call. */
export const EMERGENCY_SHARE = 0.5;
/** How fast one on a call cruises, m/s. */
const EMERGENCY_CRUISE = 17;
/** Archetypes with a fixed livery rather than a random paint job. */
const LIVERY: Partial<Record<VehicleArchetype, string>> = {
  taxi: '#f2c12e',
  ambulance: '#f4f4f0',
  firetruck: '#c3191c',
  bus: '#e8a21e',
  garbage_truck: '#3f7a3a',
  tow_truck: '#e8b923',
  police_suv: '#f2f2f2',
  swat: '#1b1f27',
};
/** Some models come in a few colours of their own rather than the street palette. */
const LIVERIES: Partial<Record<VehicleArchetype, readonly string[]>> = {
  limo: ['#121316', '#f2f2ee', '#1c1c24'],
  ice_cream_van: ['#f7c6d9', '#bfe8d8', '#f5ead0', '#c9dcf5'],
};

/** A traffic paint job for `archetype`: its livery, one of its own colours, or the street palette. */
export function trafficPaint(archetype: VehicleArchetype, rand: () => number): string {
  const own = LIVERIES[archetype];
  return LIVERY[archetype] ?? (own ? pick(own, rand) : pick(PAINTS, rand));
}
const PAINTS = ['#c8342b', '#2f6fc0', '#d9d6cc', '#e8b923', '#3d7a4a', '#1f2328', '#8a8f96', '#7a2f5a', '#c86a2b'];

/** Sidewalk path inset from the road centreline, as in crowd.ts. */
const WALK_INSET = ROAD_WIDTH / 2 + SIDEWALK / 2;
const EDGE_LENGTH = BLOCK_SIZE - 2 * WALK_INSET;

const pick = <T>(list: readonly T[], rand: () => number): T => list[Math.floor(rand() * list.length)];

function pickWeighted<T>(list: Array<[T, number]>, rand: () => number): T {
  let r = rand();
  for (const [v, w] of list) if ((r -= w) <= 0) return v;
  return list[list.length - 1][0];
}

/** Is (x, z) inside `r` grown by `margin`? */
export function inRect(x: number, z: number, r: Rect, margin = 0): boolean {
  return x > r.minX - margin && x < r.maxX + margin && z > r.minZ - margin && z < r.maxZ + margin;
}

export interface PopulationHooks {
  /** Build a car (meshes added to the scene). Population puts it in the list. */
  createVehicle(archetype: VehicleArchetype, paint: ColorRepresentation): Vehicle;
  /**
   * Ready a recycled car for traffic: restore health, and its looks if it was
   * charred or `restyled` (archetype/paint changed).
   */
  resetVehicle(v: Vehicle, restyled: boolean): void;
  /** Build a ped model wearing `body` (added to the scene). */
  createPedModel(outfit: Outfit, body: BodyKind): CharacterModel;
}

/** A kerbside spot that should have a particular parked car (e.g. at the spawn point). */
export interface ParkingSpot {
  archetype: VehicleArchetype;
  paint: ColorRepresentation;
  x: number;
  z: number;
  heading: number;
}

export interface MaintainContext {
  /** Player position: the centre of the spawn rings. */
  x: number;
  z: number;
  /** Player velocity, to put traffic where they're heading. */
  vx: number;
  vz: number;
  /** Ground rectangle the camera sees: nothing spawns or vanishes inside it. */
  view: Rect;
  /**
   * Where nothing spawns, if not all of `view` (Observe mode's wide zoom,
   * where the spawn rings lie inside the view: game/observe.ts spawnShield).
   * Nothing vanishes inside `view` either way.
   */
  spawnView?: Rect;
  /** Never recycled: the player's car and the one they just left. */
  keep: ReadonlyArray<Vehicle | null>;
  /** Quality-tier multipliers on TRAFFIC_COUNT / CROWD_COUNT. */
  trafficScale?: number;
  crowdScale?: number;
  /** Share of crowd spawns kept at (x, z), 0..1 (game/cityMood.ts: busier districts get more); unset keeps all. */
  spawnWeight?: (x: number, z: number) => number;
  /** First fill (game start, respawn): closer rings, no per-call limits. */
  seed?: boolean;
  /** The game hour, 0..24: Low Key's islanders go out by their day (game/islanders.ts). */
  hour?: number;
  /**
   * Spots to fill with parked cars this call (game start, respawn), so the
   * spawn point always has cars to grab even after the originals were
   * recycled. A spot with any car on it is left alone.
   */
  parked?: readonly ParkingSpot[];
}

/** Scratch for spawnWalkers' nearest sidewalk point. */
const WALK_AT = { walk: 0, i: 0, dir: 1 as 1 | -1 };

export class Population {
  readonly crowd: CrowdPed[] = [];
  private roster: IslanderRoster | null = null;
  /** Retired cars waiting to come back as traffic (hidden, not in `vehicles`). */
  private readonly spareVehicles: Vehicle[] = [];
  private readonly spareModels: CharacterModel[] = [];
  private readonly idle: Vehicle[] = [];
  /** The map's own parking spots and their cars, both ways (parkSpot). */
  private readonly spotCar = new Map<ParkingSpot, Vehicle>();
  private readonly carSpot = new Map<Vehicle, ParkingSpot>();
  private created = 0;

  constructor(
    private readonly vehicles: Vehicle[],
    private readonly hooks: PopulationHooks,
    private readonly rand: () => number,
  ) {}

  /** Counts for debugging and tests. */
  get stats() {
    return {
      vehicles: this.vehicles.length,
      spareVehicles: this.spareVehicles.length,
      vehiclesCreated: this.created,
      crowd: this.crowd.length,
      spareModels: this.spareModels.length,
    };
  }

  /** Retired cars waiting in the pool (hidden; they still need dressing when models load). */
  get spares(): readonly Vehicle[] {
    return this.spareVehicles;
  }

  /** Hard ceiling on live cars for a given traffic target. */
  static maxVehicles(trafficTarget = TRAFFIC_COUNT, parked = 0): number {
    return trafficTarget + MAX_IDLE_VEHICLES + parked + 4;
  }

  /** Cars parked by upkeep right now. */
  get parkedCount(): number {
    let n = 0;
    for (const v of this.vehicles) if (v.parked && !v.bay) n++;
    return n;
  }

  /**
   * Park a station's own car in its bay (world/landmarks.ts ParkBay), flagged
   * `parked` and `bay`: outside PARKED_COUNT, recycled like any parked car.
   * Null when something stands in the bay.
   */
  parkAtBay(spot: ParkingSpot): Vehicle | null {
    const scratch = this.idle;
    scratch.length = 0;
    const v = this.park(spot, scratch);
    if (v) v.parked = v.bay = true;
    return v;
  }

  /**
   * Park a car in one of the map's own spots (Low Key's), flagged `parked`;
   * null when something's on it, or the spot's last car is still about,
   * wherever it's been shoved (else a car pushed off its spot, by a bump or
   * a wall, has another put there, and another: a pile of the same car).
   */
  parkSpot(spot: ParkingSpot): Vehicle | null {
    if (this.spotTaken(spot)) return null;
    const scratch = this.idle;
    scratch.length = 0;
    const v = this.park(spot, scratch);
    if (v) this.claimSpot(spot, v);
    return v;
  }

  /** Is the car last parked at `spot` still that spot's, and parked (not taken, recycled or reused)? */
  private spotTaken(spot: ParkingSpot): boolean {
    const v = this.spotCar.get(spot);
    return v !== undefined && v.parked === true && this.carSpot.get(v) === spot;
  }

  private claimSpot(spot: ParkingSpot, v: Vehicle): void {
    this.spotCar.set(spot, v);
    this.carSpot.set(v, spot);
  }

  /**
   * Park a car at the kerb (spot from world/streetSpots.ts), flagged
   * `parked`: a spare of any model restyled, else a new one. Null when the
   * spot is taken, PARKED_COUNT (scaled) are parked already, or the
   * live-car ceiling for `trafficScale` is reached.
   */
  parkCar(spot: ParkingSpot, trafficScale = 1): Vehicle | null {
    const parked = Math.round(PARKED_COUNT * trafficScale);
    if (this.parkedCount >= parked) return null;
    let owned = 0;
    for (const v of this.vehicles) if (v.police || v.ambient) owned++;
    if (this.vehicles.length >= Population.maxVehicles(Math.round(TRAFFIC_COUNT * trafficScale), parked) + owned) return null;
    const scratch = this.idle;
    scratch.length = 0;
    const v = this.park(spot, scratch);
    if (v) v.parked = true;
    return v;
  }

  /** Call a few times a second: recycles far cars/peds and tops both back up. */
  maintain(ctx: MaintainContext): void {
    this.maintainTraffic(ctx);
    this.maintainCrowd(ctx);
  }

  /**
   * Put an NPC on the pavement, e.g. a driver thrown out of their car, or
   * (with an outfit) a police officer. `body` picks the GLB they're drawn
   * with (a random crowd body if left out); a pooled model of that body is
   * reused when one is waiting.
   */
  addPed(agent: PedAgent, outfit?: Outfit, body: BodyKind = pickCrowdBody(this.rand)): CrowdPed {
    const spares = this.spareModels;
    let i = spares.length - 1;
    while (i >= 0 && spares[i].bodyKind !== body) i--;
    let model: CharacterModel;
    if (i >= 0) {
      model = spares.splice(i, 1)[0];
      model.reset();
      model.root.visible = true;
      model.setOutfit({ ...BARE, ...(outfit ?? this.randomOutfit(body)) });
    } else model = this.hooks.createPedModel(outfit ?? this.randomOutfit(body), body);
    // An islander's height and build (addIslander) don't stay with a pooled model. (Test stand-ins have no scale.)
    model.root.scale?.set(1, 1, 1);
    const ped: CrowdPed = { agent, prev: { ...agent.s }, model, lod: newSimClock() };
    this.crowd.push(ped);
    return ped;
  }

  /** Take a ped out of the street now (e.g. an officer getting back in their car). */
  removePed(ped: CrowdPed): void {
    const i = this.crowd.indexOf(ped);
    if (i >= 0) this.removePedAt(i);
  }

  /**
   * Someone gets in the player's car (a lift: modes/liftMode.ts): off the
   * street, but still out (the roster won't put them on another pavement
   * meanwhile). Their roster id, if they have one: dropOff puts them back.
   */
  pickUp(ped: CrowdPed): number | undefined {
    const id = ped.islander;
    this.removePed(ped);
    if (id !== undefined) this.roster?.take(id);
    return id;
  }

  /** Someone picked up back on the street where `agent` stands, in their own clothes (a stranger without an id). */
  dropOff(agent: PedAgent, id: number | undefined, hour: number): CrowdPed {
    const roster = this.roster;
    if (!roster || id === undefined) return this.addPed(agent);
    const p = roster.people[id];
    const ped = this.addPed(agent, outfitAt(p, hour, roster.day), p.body);
    ped.islander = id;
    roster.take(id);
    ped.model.root.scale?.set(p.build, p.height, p.build);
    return ped;
  }

  /** Someone picked up who won't be dropped off (the run was dropped): free for the roster again. */
  letOut(id: number | undefined): void {
    if (id !== undefined) this.roster?.release(id);
  }

  /**
   * A car for another system (a police unit): a retired one restyled if any
   * are waiting, else a new one. It joins `vehicles`, shown, flagged `police`
   * so traffic upkeep leaves it alone; place it before the next render.
   */
  takeVehicle(archetype: VehicleArchetype, paint: ColorRepresentation): Vehicle {
    const reused = this.spareVehicles.pop();
    let v: Vehicle;
    if (reused) {
      v = reused;
      const restyle = v.archetype !== archetype || v.paint !== paint || v.charred;
      v.archetype = archetype;
      v.paint = paint;
      this.hooks.resetVehicle(v, restyle);
    } else {
      v = this.newVehicle(archetype, paint);
    }
    v.ai = null;
    v.pursuit = null;
    v.police = true;
    v.mesh.root.visible = true;
    this.vehicles.push(v);
    return v;
  }

  /** Hide a car and put it back in the spare pool (police units leaving, off-screen). */
  retireVehicle(v: Vehicle): void {
    const i = this.vehicles.indexOf(v);
    if (i >= 0) this.retire(i);
  }

  // --- Traffic ------------------------------------------------------------

  private maintainTraffic(ctx: MaintainContext): void {
    const vehicles = this.vehicles;
    const target = Math.round(TRAFFIC_COUNT * (ctx.trafficScale ?? 1));
    const idle = this.idle;
    idle.length = 0;
    let aiCount = 0;
    let policeCount = 0;
    let parkedCount = 0;
    for (let i = vehicles.length - 1; i >= 0; i--) {
      const v = vehicles[i];
      if (v.police || v.ambient) {
        policeCount++;
        continue;
      }
      if (ctx.keep.includes(v)) continue;
      const visible = inRect(v.sim.x, v.sim.z, ctx.view, 2);
      const far = len2(v.sim.x - ctx.x, v.sim.z - ctx.z) > TRAFFIC_DESPAWN;
      if (!visible && (far || (v.ai !== null && isHopeless(v.ai)))) {
        this.retire(i);
        continue;
      }
      if (v.ai) aiCount++;
      else if (v.parked) parkedCount++;
      else idle.push(v);
    }
    // After retiring (so far-off cars are free to reuse), before the idle cap.
    if (ctx.parked)
      for (const spot of ctx.parked) {
        if (this.spotTaken(spot)) continue;
        const v = this.park(spot, idle);
        if (v) this.claimSpot(spot, v);
      }

    // Too many parked / abandoned / wrecked cars: recycle the furthest unseen ones.
    if (idle.length > MAX_IDLE_VEHICLES) {
      idle.sort((a, b) => dist2(b.sim, ctx) - dist2(a.sim, ctx));
      let excess = idle.length - MAX_IDLE_VEHICLES;
      for (const v of idle) {
        if (excess <= 0) break;
        if (inRect(v.sim.x, v.sim.z, ctx.view, 2)) continue;
        this.retire(vehicles.indexOf(v));
        excess--;
      }
    }

    // Top up traffic, reusing retired cars before building new ones.
    // (Police and scene cars come on top of the traffic budget, parked ones beside it.)
    const max = Population.maxVehicles(target) + policeCount + parkedCount;
    let budget = ctx.seed ? Infinity : TRAFFIC_SPAWNS_PER_CALL;
    let failures = 0;
    while (aiCount < target && vehicles.length < max && budget > 0 && failures < 3) {
      const reused = this.spareVehicles.pop();
      const v = reused ?? this.newVehicle();
      if (!this.placeAi(v, ctx)) {
        this.spareVehicles.push(v); // try again next time
        failures++;
        continue;
      }
      if (reused) this.refresh(v);
      v.mesh.root.visible = true;
      vehicles.push(v);
      aiCount++;
      budget--;
    }
  }

  private newVehicle(
    archetype: VehicleArchetype = pickWeighted(TRAFFIC_MIX, this.rand),
    paint: ColorRepresentation = trafficPaint(archetype, this.rand),
  ): Vehicle {
    const v = this.hooks.createVehicle(archetype, paint);
    v.mesh.root.visible = false;
    this.created++;
    return v;
  }

  /**
   * Put the spot's car there unless something already stands on it: a spare
   * of the same model and paint if one is waiting, else any spare restyled,
   * else a new car.
   */
  private park(spot: ParkingSpot, idle: Vehicle[]): Vehicle | null {
    for (const o of this.vehicles) {
      if (Math.abs(o.sim.x - spot.x) < PARK_CLEAR && Math.abs(o.sim.z - spot.z) < PARK_CLEAR) return null;
    }
    const spares = this.spareVehicles;
    let i = spares.findIndex((v) => v.archetype === spot.archetype && v.paint === spot.paint && !v.charred);
    const restyle = i < 0;
    if (restyle) i = spares.length - 1;
    let v: Vehicle;
    if (i >= 0) {
      v = spares.splice(i, 1)[0];
      v.archetype = spot.archetype;
      v.paint = spot.paint;
      this.hooks.resetVehicle(v, restyle);
    } else {
      v = this.newVehicle(spot.archetype, spot.paint);
    }
    Object.assign(v.sim, createVehicleState(spot.x, spot.z, spot.heading));
    Object.assign(v.prev, v.sim);
    v.ai = null;
    v.tipped = false;
    v.emergency = false;
    v.mesh.siren = false;
    v.mesh.root.visible = true;
    // Flagged parked: alarms, tows and onlookers treat it as a parked car.
    v.parked = true;
    this.vehicles.push(v);
    idle.push(v);
    return v;
  }

  /** Take a car out of play: hidden, driverless, waiting in the spare pool. */
  private retire(index: number): void {
    const v = this.vehicles[index];
    this.vehicles.splice(index, 1);
    // Its spot (if it had one) may have a car again.
    this.carSpot.delete(v);
    v.ai = null;
    v.pursuit = null;
    v.police = false;
    v.exported = false;
    v.tipped = false;
    v.emergency = false;
    v.ambient = false;
    v.scene = null;
    v.parked = false;
    v.bay = false;
    v.towable = false;
    v.mesh.siren = false;
    v.mesh.root.visible = false;
    v.sim.vx = v.sim.vz = v.sim.yawRate = 0;
    // Whoever borrows it next (police) places it by x/z/heading only: no jump or drift may carry over.
    v.sim.y = v.sim.floor = v.sim.vy = v.sim.slide = v.sim.burnout = v.sim.launchTime = v.sim.spin = 0;
    v.sim.airborne = false;
    this.spareVehicles.push(v);
  }

  /** A retired car rejoining traffic: wrecks and odd ones (police) come back as a different car. */
  private refresh(v: Vehicle): void {
    const restyle = v.charred || !TRAFFIC_MIX.some(([a]) => a === v.archetype);
    if (restyle) {
      v.archetype = pickWeighted(TRAFFIC_MIX, this.rand);
      v.paint = trafficPaint(v.archetype, this.rand);
    }
    this.hooks.resetVehicle(v, restyle);
  }

  private placeAi(v: Vehicle, ctx: MaintainContext): boolean {
    const [lo, hi] = ctx.seed ? TRAFFIC_SEED_SPAWN : TRAFFIC_SPAWN;
    const speed = len2(ctx.vx, ctx.vz);
    const heading = Math.atan2(ctx.vz, ctx.vx);
    for (let attempt = 0; attempt < 25; attempt++) {
      const ahead = speed > 3 && this.rand() < TRAFFIC_AHEAD_BIAS;
      const a = ahead ? heading + (this.rand() * 2 - 1) * AHEAD_SPREAD : this.rand() * Math.PI * 2;
      const r = lo + this.rand() * (hi - lo);
      const sx = ctx.x + Math.cos(a) * r;
      const sz = ctx.z + Math.sin(a) * r;
      const ix = Math.round(sx / BLOCK_SIZE);
      const iz = Math.round(sz / BLOCK_SIZE);
      // A road graph: the lane nearest the point, anywhere on the map; the grid: a lattice segment on it.
      if (!onLanes() && (Math.abs(ix) > MAX_NODE || Math.abs(iz) > MAX_NODE)) continue;
      const spawned = onLanes() ? spawnAiAt(sx, sz, this.rand() * Math.PI * 2, this.rand) : spawnAi(ix, iz, pick(DIRS, this.rand), this.rand(), this.rand);
      if (!spawned) continue;
      const d = len2(spawned.x - ctx.x, spawned.z - ctx.z);
      if (d < lo || d > hi) continue;
      if (inRect(spawned.x, spawned.z, ctx.spawnView ?? ctx.view, VIEW_MARGIN)) continue;
      if (this.crowded(spawned.x, spawned.z, v)) continue;
      Object.assign(v.sim, createVehicleState(spawned.x, spawned.z, spawned.heading));
      Object.assign(v.prev, v.sim);
      v.ai = spawned.driver;
      // Who's driving: most ordinary, some speeders, Sunday drivers, hotheads, on their phones.
      v.ai.trait = rollTrait(this.rand());
      v.tipped = false;
      // Ambulances and fire trucks are on a call half the time: lights, siren, in a hurry.
      v.emergency = isEmergency(v.archetype) && this.rand() < EMERGENCY_SHARE;
      v.mesh.siren = v.emergency;
      if (v.emergency) {
        v.ai.urgent = true;
        v.ai.cruise = EMERGENCY_CRUISE;
      }
      return true;
    }
    return false;
  }

  private crowded(x: number, z: number, self: Vehicle): boolean {
    for (const o of this.vehicles) {
      if (o !== self && Math.abs(o.sim.x - x) < SPAWN_GAP && Math.abs(o.sim.z - z) < SPAWN_GAP) return true;
    }
    return false;
  }

  // --- Crowd --------------------------------------------------------------

  private maintainCrowd(ctx: MaintainContext): void {
    // Officers belong to the police system, which takes them off the street itself.
    let cops = 0;
    for (let i = this.crowd.length - 1; i >= 0; i--) {
      const a = this.crowd[i].agent;
      // ...and the city's scenes take the people they borrow off themselves.
      if (a.role === 'cop' || a.scene) {
        cops++;
        continue;
      }
      if (len2(a.s.x - ctx.x, a.s.z - ctx.z) > CROWD_DESPAWN && !inRect(a.s.x, a.s.z, ctx.view, 2)) this.removePedAt(i);
    }
    const target = Math.round(CROWD_COUNT * (ctx.crowdScale ?? 1)) + cops;
    const tries = ctx.seed ? 200 : CROWD_TRIES_PER_CALL;
    for (let t = 0; this.crowd.length < target && t < tries; t++) this.trySpawnCluster(ctx, target);
  }

  private removePedAt(index: number): void {
    const { model, islander } = this.crowd[index];
    if (islander !== undefined) this.roster?.release(islander);
    this.crowd.splice(index, 1);
    model.root.visible = false;
    // Full: the longest-waiting spare goes, so the pool follows the bodies in
    // demand (a chase's worth of officers can't crowd out the street bodies).
    if (this.spareModels.length >= MAX_SPARE_MODELS) this.spareModels.shift()!.dispose();
    this.spareModels.push(model);
  }

  /**
   * A little group (2–4) on a sidewalk somewhere in the spawn ring, out of
   * view: at a street corner about half the time, else mid-block.
   */
  private trySpawnCluster(ctx: MaintainContext, target: number): void {
    const [lo, hi] = ctx.seed ? CROWD_SEED_SPAWN : CROWD_SPAWN;
    const a = this.rand() * Math.PI * 2;
    // Favour the near end of the ring: the far end has far more pavement,
    // so uniform picks would leave the streets right around you empty.
    const r = lo + this.rand() ** 2 * (hi - lo);
    const tx = ctx.x + Math.cos(a) * r;
    const tz = ctx.z + Math.sin(a) * r;
    const walks = activeWalks();
    if (walks) return this.spawnWalkers(ctx, target, walks, tx, tz, lo, hi);
    const bx = Math.floor((tx + HALF_EXTENT) / BLOCK_SIZE);
    const bz = Math.floor((tz + HALF_EXTENT) / BLOCK_SIZE);
    if (bx < 0 || bz < 0 || bx >= BLOCKS_PER_SIDE || bz >= BLOCKS_PER_SIDE) return;

    // Nearest point on the block's sidewalk loop, as (edge, t along it).
    const nw = cornerPoint(bx, bz, 0);
    const se = cornerPoint(bx, bz, 2);
    const cx = Math.max(nw.x, Math.min(se.x, tx));
    const cz = Math.max(nw.z, Math.min(se.z, tz));
    const gaps = [cz - nw.z, se.x - cx, se.z - cz, cx - nw.x]; // top, right, bottom, left
    let edge = 0;
    for (let e = 1; e < 4; e++) if (gaps[e] < gaps[edge]) edge = e;
    // Edges run clockwise: 0 NW→NE, 1 NE→SE, 2 SE→SW, 3 SW→NW.
    // (A merged block's edges are longer: round 3.)
    const edgeLength = edge % 2 === 0 ? se.x - nw.x : se.z - nw.z;
    let t = [cx - nw.x, cz - nw.z, se.x - cx, se.z - cz][edge] / edgeLength;
    if (this.rand() < CORNER_SHARE) t = t < 0.5 ? 0.04 : 0.96; // gather at the corner
    const from = cornerPoint(bx, bz, edge);
    const to = cornerPoint(bx, bz, edge + 1);
    const ax = from.x + (to.x - from.x) * t;
    const az = from.z + (to.z - from.z) * t;
    const d = len2(ax - ctx.x, az - ctx.z);
    if (d < lo - 2 || d > hi + 4) return;
    // The group spreads up to ~2.5 m either way.
    if (inRect(ax, az, ctx.spawnView ?? ctx.view, VIEW_MARGIN + 3)) return;
    if (ctx.spawnWeight && this.rand() > ctx.spawnWeight(ax, az)) return;

    const [cmin, cmax] = CROWD_CLUSTER;
    const n = Math.min(target - this.crowd.length, cmin + Math.floor(this.rand() * (cmax - cmin + 1)));
    const runsAlongZ = edge === 1 || edge === 3;
    // Which way round the block leads toward the player (so most walk into view).
    const towardPlayer = (to.x - from.x) * (ctx.x - ax) + (to.z - from.z) * (ctx.z - az) > 0;
    for (let i = 0; i < n; i++) {
      // A pace or so apart along the sidewalk...
      const along = ((i - (n - 1) / 2) * 1.3 + (this.rand() - 0.5) * 0.6) / EDGE_LENGTH;
      const agent = spawnPed(bx, bz, edge, Math.max(0.01, Math.min(0.99, t + along)), this.rand);
      const clockwise = this.rand() < TOWARD_PLAYER_SHARE ? towardPlayer : !towardPlayer;
      if (!clockwise) {
        // ...walking either way round the block...
        agent.corner = edge;
        agent.clockwise = false;
      }
      // ...and spread across it so they don't walk in single file.
      const jitter = (this.rand() * 2 - 1) * 0.6;
      if (runsAlongZ) agent.s.x += jitter;
      else agent.s.z += jitter;
      agent.street = true;
      this.addIslander(agent, ctx.hour ?? 12, ax, az);
    }
  }

  /** Low Key: a little group on the island's sidewalk nearest (tx, tz) (systems/sidewalks.ts). */
  /** The townsfolk (Low Key's islanders, the city's people): the crowd is them, picked by who's out now near the spot. */
  useRoster(roster: IslanderRoster | null): void {
    this.roster = roster;
  }

  private spawnWalkers(ctx: MaintainContext, target: number, walks: Walks, tx: number, tz: number, lo: number, hi: number): void {
    const at = nearestWalk(walks, tx, tz, 25, this.rand, WALK_AT);
    if (!at) return;
    const k = walks.walks[at.walk];
    const ax = k.xs[at.i];
    const az = k.zs[at.i];
    const d = len2(ax - ctx.x, az - ctx.z);
    if (d < lo - 2 || d > hi + 4) return;
    if (inRect(ax, az, ctx.spawnView ?? ctx.view, VIEW_MARGIN + 3)) return;
    if (ctx.spawnWeight && this.rand() > ctx.spawnWeight(ax, az)) return;
    // The sidewalk's direction here.
    const j = at.i + 1 < k.xs.length ? at.i + 1 : at.i - 1;
    const sx = (k.xs[j] - ax) * (j > at.i ? 1 : -1);
    const sz = (k.zs[j] - az) * (j > at.i ? 1 : -1);
    const sl = len2(sx, sz) || 1;
    const towardPlayer = sx * (ctx.x - ax) + sz * (ctx.z - az) > 0 ? 1 : -1;
    const [cmin, cmax] = CROWD_CLUSTER;
    const n = Math.min(target - this.crowd.length, cmin + Math.floor(this.rand() * (cmax - cmin + 1)));
    for (let i = 0; i < n; i++) {
      const agent = spawnPed(0, 0, 0, 0.5, this.rand);
      // A pace or so apart along the sidewalk, spread across it.
      const along = (i - (n - 1) / 2) * 1.3 + (this.rand() - 0.5) * 0.6;
      const across = (this.rand() * 2 - 1) * 0.6;
      agent.s.x = ax + (sx / sl) * along + (sz / sl) * across;
      agent.s.z = az + (sz / sl) * along - (sx / sl) * across;
      const dir = (this.rand() < TOWARD_PLAYER_SHARE ? towardPlayer : -towardPlayer) as 1 | -1;
      agent.walk = { walk: at.walk, i: at.i, dir };
      // Facing the way they'll walk, then on to the point past the one they're beside.
      agent.s.heading = Math.atan2((sx / sl) * dir, (sz / sl) * dir);
      faceAlong(walks, agent.walk, agent.s.heading);
      agent.street = true;
      this.addIslander(agent, ctx.hour ?? 12, ax, az);
    }
  }

  /** On the street as the islander out at this hour likeliest here, or an anonymous day tripper if nobody is. */
  private addIslander(agent: PedAgent, hour: number, x: number, z: number): CrowdPed {
    const roster = this.roster;
    const id = roster ? roster.pickOut(hour, roster.clock(hour), x, z, this.rand) : -1;
    if (!roster || id < 0) return this.addPed(agent);
    const p = roster.people[id];
    const ped = this.addPed(agent, outfitAt(p, hour, roster.day), p.body);
    ped.islander = id;
    roster.take(id);
    ped.model.root.scale.set(p.build, p.height, p.build);
    return ped;
  }

  /**
   * Street clothes, hair, hats and bags (crowdLook.ts); the stocky body's
   * ball cap (its `hair` slot) gets a cap colour. Story characters keep the
   * colours they were built with.
   */
  private randomOutfit(body: BodyKind): Outfit {
    if (STORY_BODIES.includes(body)) return {};
    const r = this.rand;
    const { look, accent } = randomCrowdLook(body, r);
    // The stocky body's own hair is its ball cap: a cap colour unless it's swapped for real hair.
    const capped = body === 'ped_stocky' && look.hair === 0;
    return { shirt: pick(SHIRTS, r), pants: pick(PANTS, r), skin: pick(SKIN, r), hair: pick(capped ? CAP_COLOURS : HAIR, r), accent, look };
  }
}

function dist2(s: { x: number; z: number }, c: { x: number; z: number }): number {
  return (s.x - c.x) ** 2 + (s.z - c.z) ** 2;
}

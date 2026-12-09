/**
 * The police response: units (a car and its officers) that spawn just out of
 * view as the wanted level rises, chase with the pursuit controller, box the
 * player in, get out and run them down on foot, set up roadblocks, and a
 * helicopter at 5 stars (and its door gunner: systems/heliGunner.ts). Also
 * what the police can see: line of sight from every car, officer and the
 * helicopter, shared over the radio. A smoke
 * grenade's cloud (systems/smoke.ts) blinds them and confuses the cars that
 * drive into it.
 *
 * Cars and officers are ordinary vehicles and crowd peds lent by Population
 * (flagged so its upkeep leaves them alone), so they collide, get shot, run
 * over, blown up and stolen like anything else. A unit whose car is wrecked
 * or stolen carries on with what it has left; units the heat no longer calls
 * for collect their officers and go back to patrolling as traffic.
 *
 * No three.js: presentation (sirens, light bars, radar, helicopter) reads
 * the state each frame.
 */
import { roadRules } from '../world/roadRules';
import type { BodyKind } from '../game/bodies';
import type { Outfit } from '../render/characterModel';
import { VEHICLE_HEALTH, speed, type VehicleArchetype, type VehicleControls, type VehicleState } from '../entities/vehicle';
import type { CrowdPed, Vehicle } from '../game/population';
import { BLOCK_SIZE, HALF_EXTENT, ROAD_WIDTH, type Rect } from '../world/city';
import type { StaticGrid } from '../world/collision';
import { DIR_VEC, MAX_NODE, type Dir } from '../world/roads';
import { carsTouching } from './arrest';
import { HELI_FROM, HELI_GONE, HELI_REFUEL, HELI_SHIFT, HELI_SPAWN, stepHelicopter, type Helicopter } from './helicopter';
import { GUNNER_FROM, createGunner, resetGunner, stepGunner, type GunnerView, type HeliGunner } from './heliGunner';
import { lineOfSight, sees } from './sight';
import { createDaze, driveDazed, stepDaze, type Daze, type SmokeView } from './smoke';
import { knockDown, resumeWalking, spawnPed, type PedRole } from './crowd';
import { createPursuit, drivePursuit, isPursuitHopeless, type PursuitDriver, type PursuitTarget } from './pursuit';
import { CRUISE_SPEED, TURN_SPEED, createDriver, onLanes, rerouteAi, spawnAi, spawnAiAt, type AiDriver, type Obstacle } from './traffic';
import { len2 } from '../core/len';
import { searchRadius } from './wanted';

// --- Tunables -------------------------------------------------------------
/** Units chasing at each wanted level (index = stars). */
export const UNITS_BY_STARS = [0, 2, 3, 4, 6, 7] as const;
/** Of those, dark SWAT trucks. */
export const SWAT_BY_STARS = [0, 0, 0, 0, 2, 3] as const;
/** At 1–2 stars a unit may come on a police bike (fast, fragile, one officer): this share of new units, at most one. */
export const BIKE_SHARE = 0.5;
export const BIKES_FROM = 1;
export const BIKES_UNTIL = 2;
/** From this many stars, patrols come in SUVs this share of the time. */
export const SUV_FROM = 3;
const SUV_SHARE = 0.5;
/** Police bikes chase this much faster than the cars' top speed for the level. */
const BIKE_PACE = 1.1;
/** Seconds between new units arriving, by stars (the first comes quicker). */
const SPAWN_EVERY = [0, 5, 3, 2, 1.6, 1.2] as const;
const FIRST_SPAWN = 0.6;
/** New units appear this far away, m (off-screen, see VIEW_MARGIN). */
export const SPAWN_RANGE = [75, 140] as const;
/** New units arrive already doing this, m/s... */
const SPAWN_SPEED = 16;
/** ...or, from the station, pull out at this. */
const LEAVE_SPEED = 8;
/** Out of sight and further than the station is from the player by this much: swapped for a fresh unit from the station, m. */
const STATION_SWAP = 60;
/** Spawns stay this far outside the visible ground, m. */
const VIEW_MARGIN = 8;
/** A unit this far away and out of sight is recycled (it fell behind), m. */
export const DESPAWN_RANGE = 210;
/** Seeing the player: always this close, m... */
export const CAR_PROXIMITY = 20;
/** ...and with a clear line of sight this close. */
export const CAR_SIGHT = 62;
export const OFFICER_PROXIMITY = 15;
export const OFFICER_SIGHT = 40;
/** Line-of-sight checks per unit per second (staggered). */
const SIGHT_HZ = 4;
/** Officers get out when their stopped car is this close to the player, m. */
const DEPLOY_RANGE = 18;
/**
 * Someone on foot where no car can follow (a beach, the sea, a park): a car stopped this long (s) within
 * FOOT_CHASE_RANGE (m) lets its crew out to go after them on foot, however far.
 */
const STALL_SECONDS = 2.5;
const FOOT_CHASE_RANGE = 140;
/** Slower than this counts as stopped for that, m/s. */
const STALL_SPEED = 1.5;
/** Combing the search area: a car this close to its spot (m) or this long on it (s) picks another. */
const SEARCH_REACHED = 15;
const SEARCH_LEG = 20;
/** Officers run back to their car when the player drives off this far, m... */
const RECALL_RANGE = 14;
/** ...unless they're further than this from it: then they stay on foot. */
const ABANDON_RANGE = 30;
/** Officers on foot this far away (and off-screen) are taken off the street, m. */
const OFFICER_DESPAWN = 90;
/** Officers shoot (from 2 stars) at someone on foot further than this, m (closer: they grab). */
const SHOOT_FROM = 7;
/** On foot, unarmed and slower than this: giving up (officers hold fire and come to cuff), m/s. */
const SURRENDER_SPEED = 1;
/** From 4 stars, passengers shoot at the player's car from this close, m, this often, s. */
const CAR_SHOT_RANGE = 20;
const CAR_SHOT_EVERY = 2.2;
/** Pursuit speeds by stars: cruise when following roads, top when chasing, m/s. */
const CRUISE_BY_STARS = [0, 20, 22, 25, 26, 27] as const;
const TOP_BY_STARS = [0, 30, 32, 36, 38, 40] as const;
/** Ramming and PITs from this many stars. */
export const RAM_FROM = 3;
/** Roadblocks from this many stars, this often (when driving fast), s. */
export const ROADBLOCK_FROM = 3;
const ROADBLOCK_EVERY = 25;
/** A roadblock this far behind the player (or this old) packs up and gives chase, m / s. */
const ROADBLOCK_PASSED = 45;
const ROADBLOCK_LIFE = 35;
/** A dismissed unit waits this long for its officers to get back in, then leaves them, s. */
const CREW_WAIT = 12;
const POLICE_PAINT = '#f2f2f2';
const SWAT_PAINT = '#1b1f27';
/**
 * Officers on foot (cop.glb): a police-blue shirt and a navy peaked cap (its
 * `hair` slot) light enough to tell from hair and asphalt at 20-60 m up;
 * brim, cap band, duty belt and holster are in `shoes` (black).
 */
export const COP_OUTFIT: Outfit = { shirt: '#2c4a8a', pants: '#151d33', shoes: '#0b0b0d', hair: '#203469' };
export const SWAT_OUTFIT: Outfit = { shirt: '#22262d', pants: '#1a1d22', shoes: '#0b0b0d', hair: '#15171b' };
const SKIN = ['#e0ac84', '#c68e63', '#8d5a3b', '#f1c9a5', '#5e3b26'];

export type UnitKind = 'patrol' | 'swat' | 'bike';
export type UnitRole = 'pursuit' | 'roadblock';

export interface PoliceUnit {
  id: number;
  /** "cop-<id>", e.g. for a radar blip. */
  label: string;
  kind: UnitKind;
  role: UnitRole;
  /** Null once the car is lost (wrecked, stolen). */
  vehicle: Vehicle | null;
  driver: PursuitDriver;
  /** Officers still in the car. */
  aboard: number;
  /** Officers out on foot. */
  officers: CrowdPed[];
  /** Can see the player (car or officers). */
  seesPlayer: boolean;
  /** A clear straight line from the car to the player: chase directly (else follow the roads). */
  direct: boolean;
  /** Seconds to the next line-of-sight check. */
  sightIn: number;
  /** Seconds to the next shot from the car (4 stars and up). */
  shootIn: number;
  /** The heat no longer calls for it: collect the officers, then go back to patrol. */
  dismissed: boolean;
  /** Seconds this roadblock has stood (or, dismissed, waited for its crew). */
  age: number;
  /** Lost in a smoke cloud (systems/smoke.ts): crawling, stopped with hazards on, or off on a wrong turn. */
  daze: Daze;
  /** Seconds stopped short of someone on foot (STALL_SECONDS). */
  stalled: number;
  /** Combing the search area (the player lost): where this car's looking now, and for how much longer, s. */
  searchX: number;
  searchZ: number;
  searchIn: number;
}

/** Population's lending desk, as the police use it. */
export interface PoliceDepot {
  takeVehicle(archetype: VehicleArchetype, paint: string): Vehicle;
  retireVehicle(v: Vehicle): void;
  addPed(agent: CrowdPed['agent'], outfit?: Outfit, body?: BodyKind): CrowdPed;
  removePed(ped: CrowdPed): void;
}

/** The player as the police see them this step. */
export interface Suspect {
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  inCar: boolean;
  /** On foot with a gun out. */
  armed: boolean;
  /** Lying knocked down: officers go in to cuff them rather than shoot. */
  down: boolean;
  /** Their car, if driving. */
  car: VehicleState | null;
  /** The floor they're on (a deck's height; 0 or left out on the ground). */
  floor?: number;
  /** In play (alive, free, not behind the title): otherwise nobody chases. */
  active: boolean;
}

export interface PoliceContext {
  stars: number;
  /** Dispatch is tracking the player (a fresh call): units know where to go without seeing them. */
  tracked: boolean;
  suspect: Suspect;
  /** Visible ground rectangle (spawns and despawns stay outside it). */
  view: Rect;
  grid: StaticGrid;
  rand: () => number;
  /** Smoke grenades' clouds: nobody sees through them, and cars in them get lost. */
  smoke?: SmokeView;
  /** The police station: every unit drives out of it (its door on the pavement, heading out to the road). Unset: units arrive off-screen near the player. */
  station?: StationDoor | null;
  /** Is a car already on the road at (x, z)? (A unit waits to pull out.) */
  occupied?(x: number, z: number): boolean;
}

/** A station's door: on its pavement, `heading` pointing out to the road. */
export interface StationDoor {
  x: number;
  z: number;
  heading: number;
}

/** Fire a shot from (x, z) along unit (dx, dz) (the game traces and resolves it). */
export type ShootHook = (x: number, z: number, dx: number, dz: number) => void;

/**
 * The helicopter's door gunner: `aim` as an aim starts (the warning), or a
 * `round` fired from above the helicopter's ground position (hx, hz) landing at (x, z).
 */
export type HeliGunHook = (cue: 'aim' | 'round', hx: number, hz: number, x: number, z: number) => void;

const PARKED: VehicleControls = { throttle: 0, steer: 0, handbrake: true };

export class PoliceForce {
  readonly units: PoliceUnit[] = [];
  /** Officers whose unit is gone (car lost, or left behind): they carry on alone until out of sight. */
  readonly strays: CrowdPed[] = [];
  readonly heli: Helicopter = {
    active: false,
    leaving: false,
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    heading: 0,
    spotX: 0,
    spotZ: 0,
    sweep: 0,
    sees: false,
    shift: 0,
    refuelling: false,
  };
  /** The helicopter's door gunner (5 stars). */
  readonly gunner: HeliGunner = createGunner();
  /** Somebody (any unit, officer or the helicopter) can see the player now. */
  seen = false;
  /** Where the police believe the player is: shared over the radio. */
  readonly target: PursuitTarget = { x: 0, z: 0, vx: 0, vz: 0, heading: 0, inCar: false, seen: false, known: false };
  private readonly byVehicle = new Map<Vehicle, PoliceUnit>();
  private readonly gunView: GunnerView = { clear: false, hx: 0, hz: 0, x: 0, z: 0, vx: 0, vz: 0 };
  private nextId = 1;
  private spawnIn = FIRST_SPAWN;
  private roadblockIn = ROADBLOCK_EVERY / 2;
  private stars = 0;

  constructor(
    private readonly depot: PoliceDepot,
    private readonly shoot: ShootHook,
    private readonly heliGun?: HeliGunHook,
  ) {}

  /** The unit driving `v`, if it's a police car on duty. */
  unitOf(v: Vehicle): PoliceUnit | undefined {
    return this.byVehicle.get(v);
  }

  /** Units actually chasing (not dismissed). */
  get activeUnits(): number {
    let n = 0;
    for (const u of this.units) if (!u.dismissed && u.role === 'pursuit') n++;
    return n;
  }

  /** Advance one sim step: sight, spawning, roadblocks, officers, the helicopter. */
  step(dt: number, ctx: PoliceContext): void {
    const s = ctx.suspect;
    this.stars = s.active ? ctx.stars : 0;
    this.checkUnits(s, ctx);
    this.updateSight(dt, ctx);
    const known = this.seen || (ctx.tracked && s.active);
    if (known) this.report(s);
    this.target.seen = this.seen;
    this.target.known = known;
    this.staff(dt, ctx);
    if (this.stars >= ROADBLOCK_FROM) this.maybeRoadblock(dt, ctx);
    for (let i = this.units.length - 1; i >= 0; i--) this.stepUnit(this.units[i], dt, ctx);
    for (let i = this.strays.length - 1; i >= 0; i--) this.stepStray(i, ctx);
    this.stepHeli(dt, ctx);
  }

  /** Controls for a police car this step, or null if `v` isn't one on duty. */
  drive(v: Vehicle, obstacles: Obstacle[], rand: () => number, dt: number): VehicleControls | null {
    const u = this.byVehicle.get(v);
    if (!u) return null;
    // Parked: a roadblock, or officers out on foot (nobody at the wheel).
    if (u.role === 'roadblock' || u.officers.length > 0 || u.aboard === 0) return PARKED;
    if (u.daze.confused !== 'none') return driveDazed(u.daze, u.driver, v.sim, this.target, obstacles, rand, dt);
    // The shared picture comes over the radio, but only a clear view lets a car
    // drive straight at them: otherwise it follows the roads there.
    const t = this.target;
    // Lost them: each car combs the search area round the last sighting, a spot at a time.
    if (!t.known && this.stars > 0) return drivePursuit(u.driver, v.sim, this.searchSpot(u, v, rand, dt), obstacles, rand, dt);
    const radio = t.seen;
    t.seen = radio && u.direct;
    const c = drivePursuit(u.driver, v.sim, t, obstacles, rand, dt);
    t.seen = radio;
    return c;
  }

  /** Where unit `u` searches next: somewhere in the area, a new spot once there (or after a while). */
  private searchSpot(u: PoliceUnit, v: Vehicle, rand: () => number, dt: number): PursuitTarget {
    const t = this.target;
    const r = searchRadius(this.stars);
    u.searchIn -= dt;
    const off = len2(u.searchX - t.x, u.searchZ - t.z) > r;
    if (u.searchIn <= 0 || off || len2(v.sim.x - u.searchX, v.sim.z - u.searchZ) < SEARCH_REACHED) {
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * r * 0.85;
      u.searchX = t.x + Math.cos(a) * d;
      u.searchZ = t.z + Math.sin(a) * d;
      u.searchIn = SEARCH_LEG;
    }
    const q = this.searching;
    q.x = u.searchX;
    q.z = u.searchZ;
    q.vx = q.vz = 0;
    q.heading = t.heading;
    q.inCar = t.inCar;
    q.floor = t.floor;
    q.seen = q.known = false;
    return q;
  }

  private readonly searching: PursuitTarget = { x: 0, z: 0, vx: 0, vz: 0, heading: 0, inCar: false, seen: false, known: false };

  /**
   * Take on a police car another system was driving (a city chase's: TAKE
   * THE HEAT) as a pursuit unit with `aboard` officers, within the unit cap
   * for `stars` (the level now: this step's may not have caught up). Null
   * if the force is at strength or the car has no driver to hand over.
   */
  adopt(v: Vehicle, aboard: number, stars: number): PoliceUnit | null {
    const road = v.ai;
    if (!road || this.byVehicle.has(v) || v.damage.wrecked) return null;
    if (this.activeUnits >= UNITS_BY_STARS[Math.max(0, Math.min(5, Math.max(this.stars, stars)))]) return null;
    const kind: UnitKind = v.archetype === 'swat' ? 'swat' : v.archetype === 'cop_bike' ? 'bike' : 'patrol';
    v.police = true;
    v.ambient = false;
    v.scene = null;
    v.emergency = false;
    v.mesh.siren = true;
    const u = this.addUnit(v, kind, 'pursuit', road);
    u.aboard = Math.max(0, Math.min(u.aboard, aboard));
    u.driver.mode = 'chase';
    return u;
  }

  /** Distance from (x, z) to the nearest officer on their feet, m. */
  nearestOfficer(x: number, z: number): number {
    let best = Infinity;
    for (const u of this.units) best = nearestIn(u.officers, x, z, best);
    return nearestIn(this.strays, x, z, best);
  }

  /** Is an officer on their feet within `range` of (x, z)? */
  officerWithin(x: number, z: number, range: number): boolean {
    return this.nearestOfficer(x, z) < range;
  }

  /** Is any police car on duty touching this car? */
  carTouching(car: VehicleState): boolean {
    for (const u of this.units) if (u.vehicle && carsTouching(u.vehicle.sim, car)) return true;
    return false;
  }

  /** Any police (car, officer, helicopter) within `range` of (x, z)? For witnessing crimes. */
  copWithin(x: number, z: number, range: number): boolean {
    for (const u of this.units) {
      const v = u.vehicle;
      if (v && Math.abs(v.sim.x - x) < range && Math.abs(v.sim.z - z) < range && len2(v.sim.x - x, v.sim.z - z) < range) return true;
    }
    if (this.heli.active && len2(this.heli.x - x, this.heli.z - z) < range) return true;
    return this.officerWithin(x, z, range);
  }

  /**
   * A crime was reported at the suspect's position (witnessed, or a new
   * star): units that can't see them head there.
   */
  report(s: Suspect): void {
    const t = this.target;
    t.x = s.x;
    t.z = s.z;
    t.vx = s.vx;
    t.vz = s.vz;
    t.heading = s.heading;
    t.inCar = s.inCar;
    t.floor = s.floor;
  }

  /** Call `fn` with each officer's current mode (tests, debugging). */
  forEachOfficerMode(fn: (mode: CrowdPed['agent']['mode']) => void): void {
    for (const u of this.units) for (const p of u.officers) fn(p.agent.mode);
    for (const p of this.strays) fn(p.agent.mode);
  }

  /** Everyone stands down at once (busted, died, a fresh run): units go back to patrol. */
  standDown(): void {
    for (const u of this.units) dismiss(u);
    this.heli.leaving = this.heli.active;
    this.seen = false;
    this.target.seen = this.target.known = false;
  }

  /** Clear the street of police now (back to the title, a fresh run far away). */
  reset(): void {
    for (let i = this.units.length - 1; i >= 0; i--) this.removeUnit(this.units[i], true);
    for (const p of this.strays) this.depot.removePed(p);
    this.strays.length = 0;
    this.heli.active = this.heli.leaving = this.heli.sees = this.heli.refuelling = false;
    this.heli.shift = 0;
    resetGunner(this.gunner);
    this.seen = false;
    this.target.seen = this.target.known = false;
    this.spawnIn = FIRST_SPAWN;
    this.roadblockIn = ROADBLOCK_EVERY / 2;
  }

  // --- Units ----------------------------------------------------------------

  /** Cars lost (wrecked or stolen) and units the heat no longer calls for. */
  private checkUnits(s: Suspect, ctx: PoliceContext): void {
    for (const u of this.units) {
      const v = u.vehicle;
      if (!v) continue;
      if (v.damage.wrecked) {
        // Whoever was inside didn't make it out.
        u.aboard = 0;
        this.loseCar(u);
      } else if (v.damage.burning) {
        // On fire: everyone out, and the car is left to burn.
        this.deploy(u, ctx.rand, u.aboard);
        this.loseCar(u);
      } else if (v.tipped) {
        // A police bike down: the officer was thrown off and lies in the road.
        this.deploy(u, ctx.rand, u.aboard);
        for (const o of u.officers) knockDown(o.agent, v.sim.x, v.sim.z, 3, 2.5);
        this.loseCar(u);
      } else if (s.car === v.sim) {
        // The player took it: the crew bails out first.
        this.deploy(u, ctx.rand, u.aboard);
        this.loseCar(u);
      }
    }
    // Too many units for the level: the furthest (preferably unseen) stand down.
    let excess = this.activeUnits - UNITS_BY_STARS[this.stars];
    while (excess > 0) {
      let pick: PoliceUnit | null = null;
      let pickScore = -Infinity;
      for (const u of this.units) {
        if (u.dismissed || u.role !== 'pursuit') continue;
        const at = u.vehicle?.sim ?? u.officers[0]?.agent.s;
        const d = at ? len2(at.x - s.x, at.z - s.z) : Infinity;
        const score = d + (u.seesPlayer ? 0 : 1000);
        if (score > pickScore) {
          pickScore = score;
          pick = u;
        }
      }
      if (!pick) break;
      dismiss(pick);
      excess--;
    }
    if (this.stars === 0) for (const u of this.units) dismiss(u);
  }

  private loseCar(u: PoliceUnit): void {
    const v = u.vehicle;
    if (!v) return;
    this.byVehicle.delete(v);
    v.police = false;
    v.pursuit = null;
    v.mesh.siren = false;
    u.vehicle = null;
  }

  /** Top the force up to the level's strength, one unit at a time. */
  private staff(dt: number, ctx: PoliceContext): void {
    const want = UNITS_BY_STARS[this.stars];
    if (this.activeUnits >= want) {
      this.spawnIn = Math.min(this.spawnIn, FIRST_SPAWN);
      return;
    }
    if ((this.spawnIn -= dt) > 0) return;
    this.spawnIn = SPAWN_EVERY[this.stars];
    let swat = 0;
    let bikes = 0;
    for (const u of this.units) {
      if (u.dismissed) continue;
      if (u.kind === 'swat') swat++;
      if (u.kind === 'bike') bikes++;
    }
    const bike = this.stars >= BIKES_FROM && this.stars <= BIKES_UNTIL && bikes === 0 && ctx.rand() < BIKE_SHARE;
    const kind: UnitKind = swat < SWAT_BY_STARS[this.stars] ? 'swat' : bike ? 'bike' : 'patrol';
    this.spawnUnit(kind, ctx);
  }

  private spawnUnit(kind: UnitKind, ctx: PoliceContext): PoliceUnit | null {
    // Reinforcements are sent to where the police believe the player is:
    // spawning round the real position while they're lost would hand the
    // chase straight back. Mid-chase they come from all round (not always
    // waiting ahead, or outrunning them would be hopeless); on a fresh call,
    // mostly ahead.
    const t = this.target;
    const ahead = this.seen ? 0.3 : 0.65;
    const crowded = (x: number, z: number) => this.crowded(x, z) || (ctx.occupied?.(x, z) ?? false);
    // With a station, every unit pulls out of it (the next try comes with the next spawn tick).
    const spot = ctx.station ? stationSpawnPoint(ctx.station, ctx.rand, crowded) : policeSpawnPoint(t.x, t.z, t.vx, t.vz, ctx.view, ctx.rand, crowded, ahead);
    if (!spot) return null;
    const v = this.borrowCar(kind, spot.x, spot.z, spot.heading, ctx.station ? LEAVE_SPEED : SPAWN_SPEED, ctx.rand);
    return this.addUnit(v, kind, 'pursuit', spot.driver);
  }

  /**
   * A car for a unit at (x, z), already rolling at `rolling` m/s (they arrive
   * on the scene at speed): the SWAT truck, a police bike, or a patrol car
   * (an SUV half the time from SUV_FROM stars).
   */
  private borrowCar(kind: UnitKind, x: number, z: number, heading: number, rolling = 0, rand: () => number = Math.random): Vehicle {
    const archetype: VehicleArchetype =
      kind === 'swat' ? 'swat' : kind === 'bike' ? 'cop_bike' : this.stars >= SUV_FROM && rand() < SUV_SHARE ? 'police_suv' : 'police';
    const v = this.depot.takeVehicle(archetype, kind === 'swat' ? SWAT_PAINT : POLICE_PAINT);
    const sim = v.sim;
    sim.x = x;
    sim.z = z;
    sim.heading = heading;
    sim.vx = Math.sin(heading) * rolling;
    sim.vz = Math.cos(heading) * rolling;
    sim.yawRate = 0;
    Object.assign(v.prev, sim);
    v.damage.health = v.damage.maxHealth = VEHICLE_HEALTH[archetype];
    v.tipped = false;
    v.mesh.siren = true;
    return v;
  }

  private addUnit(v: Vehicle, kind: UnitKind, role: UnitRole, road: AiDriver): PoliceUnit {
    const stars = Math.max(1, this.stars);
    const driver = createPursuit(road, stars >= RAM_FROM ? 1 : 0, CRUISE_BY_STARS[stars], TOP_BY_STARS[stars]);
    driver.slot = this.units.length;
    const id = this.nextId++;
    const u: PoliceUnit = {
      id,
      label: `cop-${id}`,
      kind,
      role,
      vehicle: v,
      driver,
      // A bike carries one officer.
      aboard: kind === 'bike' ? 1 : 2,
      officers: [],
      seesPlayer: false,
      direct: false,
      sightIn: this.units.length / (SIGHT_HZ * 8),
      shootIn: CAR_SHOT_EVERY,
      dismissed: false,
      age: 0,
      daze: createDaze(),
      stalled: 0,
      searchX: 0,
      searchZ: 0,
      searchIn: 0,
    };
    v.pursuit = driver;
    v.ai = null;
    this.units.push(u);
    this.byVehicle.set(v, u);
    return u;
  }

  /** Take a unit off the board: its car retires (if `retireCar`) and its officers leave the street. */
  private removeUnit(u: PoliceUnit, retireCar: boolean): void {
    const i = this.units.indexOf(u);
    if (i >= 0) this.units.splice(i, 1);
    for (const p of u.officers) this.depot.removePed(p);
    u.officers.length = 0;
    const v = u.vehicle;
    if (!v) return;
    this.byVehicle.delete(v);
    if (retireCar) this.depot.retireVehicle(v);
    u.vehicle = null;
  }

  private stepUnit(u: PoliceUnit, dt: number, ctx: PoliceContext): void {
    const s = ctx.suspect;
    const v = u.vehicle;
    // Keep the chase tuned to the level.
    const stars = Math.max(1, this.stars);
    u.driver.aggression = stars >= RAM_FROM ? 1 : 0;
    u.driver.cruise = CRUISE_BY_STARS[stars];
    u.driver.topSpeed = TOP_BY_STARS[stars] * (u.kind === 'swat' ? 0.85 : u.kind === 'bike' ? BIKE_PACE : 1);

    for (let i = u.officers.length - 1; i >= 0; i--) this.stepOfficer(u, i, ctx);

    if (!v) {
      // No car left: once its officers are gone (or stray), the unit is done.
      for (const p of u.officers) this.strays.push(p);
      u.officers.length = 0;
      this.removeUnit(u, false);
      return;
    }
    if (u.aboard === 0 && u.officers.length === 0) {
      // Nobody left to drive it: an abandoned police car (free to steal).
      this.loseCar(u);
      this.removeUnit(u, false);
      return;
    }
    const d = len2(v.sim.x - s.x, v.sim.z - s.z);
    const onScreen = inView(v.sim.x, v.sim.z, ctx.view, 4);

    if (u.dismissed) {
      if (u.officers.length > 0) {
        // Waiting for the crew, but not forever (an officer wedged behind a
        // building would hold the car, siren going, until the next run).
        if ((u.age += dt) < CREW_WAIT) return;
        for (const p of u.officers) this.strays.push(p);
        u.officers.length = 0;
        if (u.aboard === 0) {
          // Nobody left to drive it: an abandoned police car.
          this.loseCar(u);
          this.removeUnit(u, false);
          return;
        }
      }
      if (!onScreen && d > 60) this.removeUnit(u, true);
      else this.backToPatrol(u, ctx.rand);
      return;
    }
    if (u.role === 'roadblock') {
      u.age += dt;
      const fx = Math.sin(s.heading);
      const fz = Math.cos(s.heading);
      const behind = (s.x - v.sim.x) * fx + (s.z - v.sim.z) * fz;
      if ((s.inCar && behind > ROADBLOCK_PASSED) || u.age > ROADBLOCK_LIFE) {
        // Passed or stale: back in and give chase.
        u.role = 'pursuit';
        u.driver.mode = 'chase';
        this.recall(u);
      }
      return;
    }
    // Driving into smoke: lost (a crawl, a stop, a wrong turn) until out of it.
    if (u.aboard > 0) stepDaze(u.daze, ctx.smoke?.hides(v.sim.x, v.sim.z) ?? false, u.driver, v.sim, ctx.rand, dt);
    // Fell far behind out of sight, or wedged for good: recycle it (a fresh one
    // spawns closer). Behind whom: where the police think the player is, so
    // units searching the last sighting aren't swapped out while they look.
    const t = this.target;
    const behind = len2(v.sim.x - t.x, v.sim.z - t.z);
    // Left behind: recycled, unless it all comes from the station and it's still nearer than a fresh one would be.
    const st = ctx.station;
    const farBehind = behind > DESPAWN_RANGE && (!st || behind > len2(st.x - t.x, st.z - t.z) + STATION_SWAP);
    // (Not with its crew out on foot: they're still coming.)
    if (!onScreen && !u.seesPlayer && u.officers.length === 0 && (farBehind || isPursuitHopeless(u.driver))) {
      this.removeUnit(u, true);
      return;
    }
    // Stopped short of someone on foot they know about, nowhere nearer to drive: give it a moment, then the crew goes on foot.
    u.stalled = u.aboard > 0 && s.active && this.target.known && !s.inCar && d < FOOT_CHASE_RANGE && speed(v.sim) < STALL_SPEED ? u.stalled + dt : 0;
    // Stopped near the player (or stuck short of them): the crew gets out.
    const near = d < DEPLOY_RANGE && speed(v.sim) < 2.5 && (!s.inCar || len2(s.vx, s.vz) < 3);
    if (u.aboard > 0 && s.active && (near || u.stalled > STALL_SECONDS)) {
      u.stalled = 0;
      this.deploy(u, ctx.rand, this.stars >= 2 || u.kind === 'swat' ? u.aboard : 1);
    }
    // From 4 stars, passengers shoot at the player's car.
    if (this.stars >= 4 && s.inCar && u.aboard > 0 && u.seesPlayer && d < CAR_SHOT_RANGE) {
      if ((u.shootIn -= dt) <= 0) {
        u.shootIn = CAR_SHOT_EVERY * (0.8 + ctx.rand() * 0.4);
        const dx = (s.x - v.sim.x) / (d || 1);
        const dz = (s.z - v.sim.z) / (d || 1);
        this.shoot(v.sim.x + dx * 1.6, v.sim.z + dz * 1.6, dx, dz);
      }
    }
  }

  /** Dismissed with the crew aboard: an ordinary patrol car in traffic from now on. */
  private backToPatrol(u: PoliceUnit, rand: () => number): void {
    const v = u.vehicle!;
    const road = u.driver.road;
    road.cruise = CRUISE_SPEED;
    road.turnSpeed = TURN_SPEED;
    road.urgent = false;
    road.overtaking = 0;
    road.mood = 'calm';
    rerouteAi(road, v.sim, rand);
    this.loseCar(u);
    v.ai = road;
    this.removeUnit(u, false);
  }

  /** `count` officers climb out by the doors. */
  private deploy(u: PoliceUnit, rand: () => number, count: number): void {
    const v = u.vehicle;
    if (!v) return;
    const n = Math.min(count, u.aboard);
    for (let i = 0; i < n; i++) {
      const side = i === 0 ? 1 : -1;
      const lx = Math.cos(v.sim.heading) * side;
      const lz = -Math.sin(v.sim.heading) * side;
      const agent = spawnPed(0, 0, 0, 0, rand);
      agent.role = 'cop';
      agent.temper = 'armed';
      agent.mode = 'arrest';
      agent.s.x = v.sim.x + lx * 1.7;
      agent.s.z = v.sim.z + lz * 1.7;
      agent.s.heading = v.sim.heading;
      agent.goalX = agent.s.x;
      agent.goalZ = agent.s.z;
      const base = u.kind === 'swat' ? SWAT_OUTFIT : COP_OUTFIT;
      const outfit: Outfit = { ...base, skin: SKIN[Math.floor(rand() * SKIN.length)] };
      const officer = this.depot.addPed(agent, outfit, 'cop');
      // SWAT come out with SMGs; patrol officers draw pistols.
      officer.gun = u.kind === 'swat' ? 'smg' : 'pistol';
      u.officers.push(officer);
      u.aboard--;
    }
  }

  /** Everyone back to the car. */
  private recall(u: PoliceUnit): void {
    for (const p of u.officers) {
      if (p.agent.mode !== 'down') p.agent.mode = 'arrest';
    }
  }

  /**
   * One officer's orders: grab or shoot a player on foot, go for the door of
   * a stopped car, shoot at a fast one (4 stars), else head back to their car
   * and get in. Too far from their car to bother: they stay on foot.
   */
  private stepOfficer(u: PoliceUnit, i: number, ctx: PoliceContext): void {
    const p = u.officers[i];
    const a = p.agent;
    const s = ctx.suspect;
    const v = u.vehicle;
    const d = len2(s.x - a.s.x, s.z - a.s.z);
    const carD = v ? len2(v.sim.x - a.s.x, v.sim.z - a.s.z) : Infinity;
    if (a.mode === 'down' || (a.mode === 'flee' && a.timer > 0)) return;
    a.timer = 5; // keeps 'shoot' from timing out on its own

    const playerFast = s.inCar && len2(s.vx, s.vz) > 4;
    const goHome = u.dismissed || u.role === 'roadblock' ? false : playerFast && d > RECALL_RANGE;
    if (u.dismissed || goHome || this.stars === 0 || !s.active) {
      if (!v || carD > ABANDON_RANGE) {
        // Left behind: carries on alone.
        u.officers.splice(i, 1);
        this.strays.push(p);
        return;
      }
      if (carD < 2.2) {
        // Back in the car.
        this.depot.removePed(p);
        u.officers.splice(i, 1);
        u.aboard++;
        return;
      }
      a.mode = 'arrest';
      a.goalX = v.sim.x + Math.cos(v.sim.heading) * 1.6;
      a.goalZ = v.sim.z - Math.sin(v.sim.heading) * 1.6;
      return;
    }
    if (u.role === 'roadblock' && s.inCar && len2(s.vx, s.vz) > 4) {
      // Holding the line behind the cars: guns up as the car comes.
      a.mode = this.stars >= ROADBLOCK_FROM && d < CAR_SHOT_RANGE ? 'shoot' : 'arrest';
      a.goalX = a.s.x;
      a.goalZ = a.s.z;
      return;
    }
    this.orders(p, d, s);
  }

  /** What an officer on the job does about the suspect. */
  private orders(p: CrowdPed, d: number, s: Suspect): void {
    const a = p.agent;
    if (s.inCar) {
      const fast = len2(s.vx, s.vz) > 4;
      if (fast) {
        a.mode = this.stars >= 4 && d < CAR_SHOT_RANGE ? 'shoot' : 'arrest';
        a.goalX = s.x;
        a.goalZ = s.z;
        return;
      }
      // Stopped: to the driver's door.
      a.mode = 'arrest';
      a.goalX = s.x + Math.cos(s.heading) * 1.6;
      a.goalZ = s.z - Math.sin(s.heading) * 1.6;
      return;
    }
    // On foot: from 3 stars they shoot on sight; at 2 only at someone armed or running.
    // Someone who stops with empty hands and gives up (or is lying on the
    // ground) just gets cuffed: giving up is always a way out that keeps you alive.
    const moving = len2(s.vx, s.vz);
    const surrendering = !s.armed && moving < SURRENDER_SPEED;
    const shoot = !s.down && !surrendering && d > SHOOT_FROM && (this.stars >= 3 || (this.stars >= 2 && (s.armed || moving > 3.5)));
    a.mode = shoot ? 'shoot' : 'arrest';
    a.goalX = s.x;
    a.goalZ = s.z;
  }

  /** An officer with no unit: on the job while there's heat and they're close, else off home. */
  private stepStray(i: number, ctx: PoliceContext): void {
    const p = this.strays[i];
    const a = p.agent;
    const s = ctx.suspect;
    const d = len2(s.x - a.s.x, s.z - a.s.z);
    if (d > OFFICER_DESPAWN && !inView(a.s.x, a.s.z, ctx.view, 2)) {
      this.depot.removePed(p);
      this.strays.splice(i, 1);
      return;
    }
    if (a.mode === 'down' || (a.mode === 'flee' && a.timer > 0)) return;
    if (this.stars > 0 && s.active && d < 60) {
      a.timer = 5;
      this.orders(p, d, s);
    } else if (a.mode !== 'walk') {
      // Off duty: back to walking the pavement (and out of sight).
      resumeWalking(a);
    }
  }

  // --- Sight ----------------------------------------------------------------

  /**
   * Who can see the player: each unit checks SIGHT_HZ times a second,
   * staggered. Smoke hides them from cars and officers inside it or
   * looking through it, however close (bar arm's length).
   */
  private updateSight(dt: number, ctx: PoliceContext): void {
    const s = ctx.suspect;
    let seen = false;
    if (s.active) {
      for (const u of this.units) {
        if ((u.sightIn -= dt) <= 0) {
          u.sightIn += 1 / SIGHT_HZ;
          const v = u.vehicle;
          let carSees = false;
          let direct = false;
          if (!u.dismissed && v) {
            // One ray per car: a clear line within CAR_SIGHT both sees and
            // lets it drive straight there; up close it sees regardless.
            const d = len2(v.sim.x - s.x, v.sim.z - s.z);
            if (!ctx.smoke?.blocks(v.sim.x, v.sim.z, s.x, s.z)) {
              direct = d < 6 || (d <= CAR_SIGHT && lineOfSight(ctx.grid, v.sim.x, v.sim.z, s.x, s.z));
              carSees = direct || d < CAR_PROXIMITY;
            }
          }
          u.seesPlayer = !u.dismissed && (carSees || this.officersSee(u, s, ctx.grid, ctx.smoke));
          u.direct = direct;
        }
        if (u.seesPlayer) seen = true;
      }
      for (const p of this.strays) {
        const d = len2(p.agent.s.x - s.x, p.agent.s.z - s.z);
        if (p.agent.mode !== 'down' && d < OFFICER_PROXIMITY && !ctx.smoke?.blocks(p.agent.s.x, p.agent.s.z, s.x, s.z)) seen = true;
      }
      if (this.heli.active && !this.heli.leaving && this.heli.sees) seen = true;
    } else {
      for (const u of this.units) u.seesPlayer = u.direct = false;
    }
    this.seen = seen;
  }

  /** Can any of the unit's officers on their feet see the player? */
  private officersSee(u: PoliceUnit, s: Suspect, grid: StaticGrid, smoke?: SmokeView): boolean {
    for (const p of u.officers) {
      if (p.agent.mode === 'down') continue;
      if (sees(grid, p.agent.s.x, p.agent.s.z, s.x, s.z, OFFICER_PROXIMITY, OFFICER_SIGHT, smoke)) return true;
    }
    return false;
  }

  // --- Roadblocks -------------------------------------------------------------

  private maybeRoadblock(dt: number, ctx: PoliceContext): void {
    if ((this.roadblockIn -= dt) > 0) return;
    const s = ctx.suspect;
    if (!s.inCar || !this.seen) return;
    const spot = spotRoadblock(s.x, s.z, s.vx, s.vz, ctx.view);
    // Not now (slow, diagonal, near the edge): try again shortly.
    if (!spot) {
      this.roadblockIn = 2;
      return;
    }
    this.roadblockIn = ROADBLOCK_EVERY;
    const cars = this.stars >= 4 ? 3 : 2;
    for (let i = 0; i < cars; i++) {
      const c = spot.cars[i];
      if (this.crowded(c.x, c.z)) continue;
      const v = this.borrowCar('patrol', c.x, c.z, c.heading, 0, ctx.rand);
      const road = createDriver(0, 0, 0, ctx.rand);
      rerouteAi(road, v.sim, ctx.rand);
      const u = this.addUnit(v, 'patrol', 'roadblock', road);
      // The crew stands behind the cars, guns out.
      this.deploy(u, ctx.rand, 1);
      const o = u.officers[0];
      if (o) {
        // Beyond the cars, from where the player's coming.
        o.agent.s.x = c.x + spot.dirX * 3;
        o.agent.s.z = c.z + spot.dirZ * 3;
        o.agent.goalX = o.agent.s.x;
        o.agent.goalZ = o.agent.s.z;
        Object.assign(o.prev, o.agent.s);
      }
    }
  }

  private crowded(x: number, z: number): boolean {
    for (const u of this.units) {
      const v = u.vehicle;
      if (v && Math.abs(v.sim.x - x) < 7 && Math.abs(v.sim.z - z) < 7) return true;
    }
    return false;
  }

  // --- Helicopter -------------------------------------------------------------

  private stepHeli(dt: number, ctx: PoliceContext): void {
    const h = this.heli;
    const s = ctx.suspect;
    // Shifts: on station HELI_SHIFT, then away refuelling HELI_REFUEL.
    h.shift += dt;
    if (!h.refuelling && h.active && !h.leaving && h.shift > HELI_SHIFT) {
      h.refuelling = true;
      h.shift = 0;
    } else if (h.refuelling && h.shift > HELI_REFUEL) {
      h.refuelling = false;
      h.shift = 0;
    }
    const wanted = this.stars >= HELI_FROM && s.active && !h.refuelling;
    if (wanted && (!h.active || h.leaving)) {
      if (!h.active) {
        // In from off-screen, ahead of the player and to one side, so it meets them.
        const a = Math.atan2(s.vz, s.vx) + (ctx.rand() < 0.5 ? 1 : -1) * (0.6 + ctx.rand() * 0.6);
        h.x = s.x + Math.cos(a) * HELI_SPAWN;
        h.z = s.z + Math.sin(a) * HELI_SPAWN;
        h.vx = h.vz = 0;
        h.spotX = h.x;
        h.spotZ = h.z;
        h.shift = 0;
      }
      h.active = true;
      h.leaving = false;
    } else if (!wanted && h.active) h.leaving = true;
    if (!h.active) {
      h.sees = false;
      resetGunner(this.gunner);
      return;
    }
    stepHelicopter(h, this.target.x, this.target.z, this.target.vx, this.target.vz, s.x, s.z, dt);
    // The spotlight finds nothing but smoke.
    if (h.sees && ctx.smoke?.hides(s.x, s.z)) h.sees = false;
    if (h.leaving) {
      h.sees = false;
      if (len2(h.x - s.x, h.z - s.z) > HELI_GONE) h.active = h.leaving = false;
    }
    this.stepGunner(dt, ctx);
  }

  /**
   * The door gunner fires on whoever's in the light at 5 stars, under the
   * officers' rules: never on someone giving up (still, empty hands, on
   * foot) or lying on the ground.
   */
  private stepGunner(dt: number, ctx: PoliceContext): void {
    const h = this.heli;
    const s = ctx.suspect;
    const surrendering = !s.inCar && !s.armed && len2(s.vx, s.vz) < SURRENDER_SPEED;
    const v = this.gunView;
    v.clear = this.stars >= GUNNER_FROM && s.active && h.sees && !s.down && !surrendering;
    v.hx = h.x;
    v.hz = h.z;
    v.x = s.x;
    v.z = s.z;
    v.vx = s.vx;
    v.vz = s.vz;
    const cue = stepGunner(this.gunner, v, dt, ctx.rand);
    if (cue !== 'none') this.heliGun?.(cue, h.x, h.z, this.gunner.shotX, this.gunner.shotZ);
  }
}

/**
 * Officers never fire on a player with no stars. One a city scene set on
 * someone else falls back on the player as a target once that fight is
 * over, so the shot is checked here rather than trusted to every scene.
 */
export function holdsFire(role: PedRole, stars: number): boolean {
  return role === 'cop' && stars <= 0;
}

/**
 * Where a unit pulls out of the station: on the road outside its door, in
 * the near lane (right-hand traffic: the door on its right), heading along
 * the road. Null while a car's in the way there.
 */
export function stationSpawnPoint(
  st: StationDoor,
  rand: () => number,
  crowded: (x: number, z: number) => boolean,
): { x: number; z: number; heading: number; driver: AiDriver } | null {
  const fx = Math.sin(st.heading);
  const fz = Math.cos(st.heading);
  const spot = spawnAiAt(st.x, st.z, Math.atan2(-fz, fx), rand);
  if (!spot || crowded(spot.x, spot.z)) return null;
  return spot;
}

/** Placement for a new unit: on a lane, out of view, heading the player's way. */
export function policeSpawnPoint(
  px: number,
  pz: number,
  vx: number,
  vz: number,
  view: Rect,
  rand: () => number,
  crowded: (x: number, z: number) => boolean,
  aheadShare = 0.65,
): { x: number; z: number; heading: number; driver: AiDriver } | null {
  const [lo, hi] = SPAWN_RANGE;
  const sp = len2(vx, vz);
  const heading = Math.atan2(vz, vx);
  for (let attempt = 0; attempt < 30; attempt++) {
    // Mostly ahead of a moving player, so they come at you rather than trail behind.
    const a = sp > 4 && rand() < aheadShare ? heading + (rand() * 2 - 1) * (Math.PI / 3) : rand() * Math.PI * 2;
    const r = lo + rand() * (hi - lo);
    const sx = px + Math.cos(a) * r;
    const sz = pz + Math.sin(a) * r;
    // Drive toward the player along whichever axis has further to go.
    const dx = px - sx;
    const dz = pz - sz;
    const dir: Dir = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 1 : 3) : dz > 0 ? 2 : 0;
    const v = DIR_VEC[dir];
    const ix = Math.round(sx / BLOCK_SIZE) + v.x;
    const iz = Math.round(sz / BLOCK_SIZE) + v.z;
    // A road graph: the lane nearest the point itself (anywhere on the map), heading the player's way.
    if (!onLanes() && (Math.abs(ix) > MAX_NODE || Math.abs(iz) > MAX_NODE)) continue;
    const spawned = onLanes() ? spawnAiAt(sx, sz, Math.atan2(dx, dz), rand) : spawnAi(ix, iz, dir, 0.2 + rand() * 0.6, rand);
    if (!spawned) continue;
    const d = len2(spawned.x - px, spawned.z - pz);
    if (d < lo * 0.85 || d > hi * 1.15) continue;
    if (inView(spawned.x, spawned.z, view, VIEW_MARGIN)) continue;
    if (crowded(spawned.x, spawned.z)) continue;
    return spawned;
  }
  return null;
}

export interface RoadblockSpot {
  /** Unit vector along the road the way the player is driving (they arrive from the -dir side). */
  dirX: number;
  dirZ: number;
  cars: Array<{ x: number; z: number; heading: number }>;
}

type Spotter = (px: number, pz: number, vx: number, vz: number, view: Rect) => RoadblockSpot | null;
let spotRoadblock: Spotter = roadblockSpot;
/** Another map's roads (Low Key: systems/graphRoadblock.ts); null for the grid's. */
export function useRoadblocks(spotter: Spotter | null): void {
  spotRoadblock = spotter ?? roadblockSpot;
}

/**
 * Where to block the road the player is speeding along: mid-block, 120-170 m
 * ahead (out of view), cars across the lanes in a staggered line. Null when
 * they're slow, not clearly on a road along an axis, or near the city edge.
 */
export function roadblockSpot(px: number, pz: number, vx: number, vz: number, view: Rect): RoadblockSpot | null {
  const sp = len2(vx, vz);
  if (sp < 10) return null;
  const alongX = Math.abs(vx) > 2 * Math.abs(vz);
  const alongZ = Math.abs(vz) > 2 * Math.abs(vx);
  if (!alongX && !alongZ) return null;
  // The road line they're on.
  const line = Math.round((alongX ? pz : px) / BLOCK_SIZE) * BLOCK_SIZE;
  if (Math.abs((alongX ? pz : px) - line) > ROAD_WIDTH / 2 + 1) return null;
  const sign = Math.sign(alongX ? vx : vz);
  const pos = alongX ? px : pz;
  for (const ahead of [140, 170, 120]) {
    const mid = (Math.floor((pos + sign * ahead) / BLOCK_SIZE) + 0.5) * BLOCK_SIZE;
    if (Math.abs(mid) > HALF_EXTENT - BLOCK_SIZE / 2) continue;
    if ((mid - pos) * sign < 90) continue;
    const x = alongX ? mid : line;
    const z = alongX ? line : mid;
    if (inView(x, z, view, 12)) continue;
    // Not on a road the map closed (its barriers are there already).
    const k = Math.floor(mid / BLOCK_SIZE);
    const l = Math.round(line / BLOCK_SIZE);
    if (alongX ? roadRules().isClosed(k, l, k + 1, l) : roadRules().isClosed(l, k, l, k + 1)) continue;
    const dirX = alongX ? sign : 0;
    const dirZ = alongX ? 0 : sign;
    // Across the road (heading along the perpendicular), staggered a little.
    const across = alongX ? 0 : Math.PI / 2;
    const cars = [-2.6, 2.6, 6.4].map((off, i) => ({
      x: x + (alongX ? i * 2.5 * sign : off),
      z: z + (alongX ? off : i * 2.5 * sign),
      heading: across + (i % 2 ? 0.25 : -0.25),
    }));
    return { dirX, dirZ, cars };
  }
  return null;
}

/** The heat no longer calls for this unit (its crew-wait clock starts now). */
function dismiss(u: PoliceUnit): void {
  if (u.dismissed) return;
  u.dismissed = true;
  u.age = 0;
}

/** Nearest officer on their feet in `list` to (x, z), if nearer than `best`. */
function nearestIn(list: readonly CrowdPed[], x: number, z: number, best: number): number {
  for (const p of list) {
    if (p.agent.mode === 'down') continue;
    const d = len2(p.agent.s.x - x, p.agent.s.z - z);
    if (d < best) best = d;
  }
  return best;
}

function inView(x: number, z: number, r: Rect, margin: number): boolean {
  return x > r.minX - margin && x < r.maxX + margin && z > r.minZ - margin && z < r.maxZ + margin;
}

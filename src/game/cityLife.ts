/**
 * The city getting on with its day around the player: the director of the
 * ambient scenes (game/scenes/), plus kerbside and car-park parking and
 * guns dropped by the armed when they go down. Scenes register with add();
 * the base has one, the ambulances (scenes/medics.ts), and the two
 * primitives the rest are built from: a service vehicle's call-out
 * (scenes/service.ts ServiceRun: ambulance, fire truck, tow truck,
 * police) and people gathering in a queue or a crowd
 * (scenes/gathering.ts Gathering: the ice cream van, bus stops, stands,
 * buskers, onlookers).
 *
 * Every scene is bounded: a cap on how many run at once, a cooldown
 * between starts, holds (title, a timed race, the cold open), a slower clock
 * and a per-tier cap on the busy ones while the player is wanted, and a
 * range from the player (systems/cityScenes.ts SceneClock); vehicles they
 * bring in arrive off-screen on a lane like the police do (while wanted,
 * now and then on the road ahead: systems/routeAhead.ts) and are retired
 * once far and out of view. Nothing new is drawn: the cars and people are the
 * usual batches (the ambulance, fire truck, tow truck, ice cream van, bus,
 * police car and bike are all in vehicles.glb). None of it touches the
 * player's heat or score, bar what they join in or wreck (a mugger's bag,
 * the V2 incidents: deps.reward, award, callIn).
 *
 * main.ts calls step(dt) every sim step (after combat), maintain() with
 * population upkeep, reset() for a fresh run, and steers any car with a
 * `scene` through it; peds a scene sets on someone else get their target
 * from targetFor() (and their punches and shots go through punch() and
 * shoot()). What happens goes out on the bus as `street` events; the look
 * (render/cityLifeLook.ts) draws drops, the hospital and anything a scene
 * registers there. No three.js.
 */
import type { EventBus, StreetWhat } from '../core/events';
import {
  createVehicleState,
  driverDoorPosition,
  type VehicleArchetype,
  type VehicleState,
} from '../entities/vehicle';
import type { BodyKind } from './bodies';
import type { Outfit } from '../render/characterModel';
import { SceneClock, busyCap, type SceneWorld } from '../systems/cityScenes';
import { RouteAhead, onRoute, routeAheadSpot, type RouteSpot } from '../systems/routeAhead';
import type { QualityTierName } from '../render/quality';
import { PUNCH_REACH, dropWalkPlans, hurtPed, resumeWalking, spawnPed, type PedAgent, type Target } from '../systems/crowd';
import { policeSpawnPoint, stationSpawnPoint, type StationDoor } from '../systems/police';
import { placeFireStation, placeStation, stationBays, type FireStation, type StationBay } from '../world/landmarks';
import { driverFor } from '../systems/traffic';
import type { Crime } from '../systems/wanted';
import type { WeaponKind } from '../systems/weapons';
import type { Rect } from '../world/city';
import { WeaponDrops } from '../world/drops';
import type { SignalView } from '../world/signals';
import { PARKED_COUNT, inRect, trafficPaint, type CrowdPed, type ParkingSpot, type Population, type Vehicle } from './population';
import {
  carParkBays,
  pickBay,
  pickParkingSpot,
  hospitalDoor,
  placeHospital,
  type Avoid,
  type Bay,
  type Hospital,
  type RoadSpot,
} from '../world/streetSpots';
import type { BusStop, VendorSpot } from '../world/streetStops';
import type { City } from '../world/city';
import type { Player } from './player';
import { Medics } from './scenes/medics';
import type { CityMood } from './cityMood';
import { StreetMood } from './scenes/streetMood';
import { StrayDogs } from './scenes/strayDogs';
import { TurfWar } from './scenes/turfWar';
import { Buses } from './scenes/buses';
import { Buskers } from './scenes/buskers';
import { Fights } from './scenes/fights';
import { IceCream } from './scenes/iceCream';
import { VanNicked } from './scenes/vanNicked';
import { Muggings } from './scenes/muggings';
import { Pavement } from './scenes/pavement';
import { Vendors } from './scenes/vendors';
import { Witnesses } from './scenes/witnesses';
import { FireCrews } from './scenes/fireCrews';
import { ServiceTools } from './scenes/serviceTools';
import { Tows } from './scenes/tows';
import { CarAlarms } from './scenes/alarms';
import { Chases } from './scenes/chases';
import { StreetRaces } from './scenes/streetRaces';
import { Accidents } from './scenes/accidents';
import { DoubleParking } from './scenes/doubleParking';
import { CashRuns } from './scenes/cashRun';
import { Kebabs } from './scenes/kebab';
import { Funerals } from './scenes/funeral';
import { Hydrants } from './scenes/hydrants';
import { Congas } from './scenes/conga';
import { FilmShoots } from './scenes/filmShoot';
import { ShotsFired } from './scenes/shotsFired';
import { RoadRage } from './scenes/roadRage';
import { Breakdowns } from './scenes/breakdowns';
import { Arguments, Chats } from './scenes/chats';
import { Jaywalkers } from './scenes/jaywalkers';
import { Joggers, PhoneZombies } from './scenes/walkers';
import { Reactions } from './scenes/reactions';
import { Shoplifters } from './scenes/shoplifters';
import { DogWalkers } from './scenes/dogWalkers';
import { Deliveries } from './scenes/deliveries';
import { DraggedOut } from './scenes/draggedOut';
import { TownsfolkActs } from './scenes/townsfolkActs';
import { Pickpockets } from './scenes/pickpockets';
import type { Townsfolk } from './townsfolk';
import { follows, rootCause, type Cause, type DominoRoot } from '../systems/mess';
import type { SceneId } from './sceneStarter';
import { len2 } from '../core/len';
import type { LabelSink } from './debugLabels';
import type { SimLod } from '../systems/simLod';
import { InViewMeter } from '../systems/inViewMeter';

/** Scenes work within this distance of the player, m; people and cars they hold are let go beyond SCENE_DROP (out of view). */
export const SCENE_RANGE = 150;
export const SCENE_DROP = 190;
/** Parking fills this ring round the player, m (out of view); a fresh fill comes closer. */
const PARK_RING = [35, 150] as const;
const PARK_SEED_RING = [12, 150] as const;
/** Parking spots tried per maintain() call (more on a fresh fill). */
const PARK_TRIES = 3;
const PARK_SEED_TRIES = 80;
/** Station bays (cruisers, engines) are kept filled within this distance of the player, m, while out of view. */
const BAY_RANGE = 150;
/** Share of picks that try a car-park bay (when one is in range) rather than a kerb. */
const LOT_SHARE = 0.45;
/** What's parked: ordinary cars, the odd van or pickup. */
const PARK_MIX: readonly VehicleArchetype[] = ['sedan', 'sedan', 'compact', 'compact', 'taxi', 'pickup', 'van', 'sports', 'muscle', 'sedan'];
/** The in-view meter samples this often, s (a few times a second is plenty for seconds in view). */
const METER_EVERY = 0.25;
/** The meter's line goes in the session log after every this much play, s. */
const METER_LOG_EVERY = 120;
/** Kinds that count as "an incident in view" (the loud ones and fires; not buses, buskers, vans, dogs). */
const INCIDENTS: ReadonlySet<string> = new Set(['chase', 'race', 'accident', 'fight', 'mugging', 'turf', 'fire', 'tow']);
/** NPC punches (people a scene set on each other), HP; one in this many knocks them over. */
const NPC_PED_PUNCH = 16;
const NPC_PED_KNOCK = 0.2;

export interface CityLifeDeps {
  bus: EventBus;
  vehicles: Vehicle[];
  population: Population;
  player: Player;
  city: City;
  signals: SignalView;
  rand: () => number;
  /** Sim time, s. */
  now(): number;
  /** The ground the camera sees, written into `out`. */
  view(out: Rect): Rect;
  /** In play (false behind the title: the city still lives, nothing waits on the player). */
  playing(): boolean;
  /**
   * Observe mode (ui/observeMode.ts): nobody's playing (playing() is false,
   * nothing waits on the player) but the city lives as in play: no title,
   * opening or activity holds, and people gather (live).
   */
  observing?(): boolean;
  /** An activity that holds the busy scenes off is on (cityScenes activityHolds: a timed race, a mission that asks). */
  activity(): boolean;
  /** The player's wanted stars. */
  stars(): number;
  /** The cold open is on (its staged chase has the street). */
  opening(): boolean;
  /** Cars other systems need left where they are (an activity's): no scene may take them. */
  keep(v: Vehicle): boolean;
  /** Places parked cars keep clear of (landmarks, bays' mouths, ramps, the spawn corner, the bus shelters' bays). */
  avoid: readonly Avoid[];
  /** The bus shelters (dressing.street.busStops): the only bus stops. */
  busStops: readonly BusStop[];
  /** The food carts and fruit stands (dressing.street.vendors). */
  vendors: readonly VendorSpot[];
  /** The quality tier's traffic multiplier. */
  trafficScale(): number;
  /** An NPC fires from (x, z) along unit (dx, dz) (combat's NPC bullet). */
  npcShoot(x: number, z: number, dx: number, dz: number): void;
  /** Hand the player a gun picked up off the street; false if they can't carry more. */
  collect(kind: WeaponKind): boolean;
  /** Who's looking: the focus of the camera (attract cruise or player). */
  focus(): { x: number; z: number; vx: number; vz: number };
  /** The hour, the rain and the nightlife (game/cityMood.ts; main.ts keeps it up to date). */
  mood?: CityMood;
  /** The game hour, 0..24 (render/timeOfDay.ts): the food carts' rushes (13 if left out), street races mostly at night. */
  hour?(): number;
  /** Pay the player a small reward for a good turn (a bag handed back), with its feed label. */
  reward?(cash: number, label: string): void;
  /** A witness's call about the player's `crime` got through (heat.called). */
  callIn?(crime: Crime): void;
  /** A passer-by shouts the player out to the police (heat.ts pointedOut): false when not wanted. */
  pointedOut?(): boolean;
  /** A friend sends the police after (x, z) instead (heat.ts misdirect): false while seen or freshly called in. */
  misdirect?(x: number, z: number): boolean;
  /** Hand a scene's officer to the police (the player turned on them): normal heat rules from there. */
  enlist?(officer: CrowdPed): void;
  /** Hand a scene's police car (with `aboard` officers) to the player's pursuit (heat.adopt); false if the force is full. */
  adopt?(v: Vehicle, aboard: number): boolean;
  /** Score the player's part in a scene (a chase joined, a bag handed back, an incident joined or wrecked). */
  award?(kind: 'takeTheHeat' | 'citizensArrest' | 'haveAGo' | 'raceCrasher' | 'vanNicked' | IncidentAward): void;
  /** The sim's level of detail: off screen, stray dogs think less often (without it, every step). */
  lod?: SimLod;
  /** The quality tier: while wanted, the busy scenes running at once are capped by it (busyCap; uncapped without). */
  tier?(): QualityTierName;
  /** A line in the session log (the in-view meter's, every METER_LOG_EVERY s of play). */
  log?(kind: string, detail: string): void;
  /** Throw a bike's rider off (a burst hydrant's spray), as a hard crash does. */
  throwRider?(v: Vehicle): void;
  /** Is there a wall or street furniture (a lamppost, a bollard) within `r` m of (x, z)? Someone on their phone walks into it. */
  solid?(x: number, z: number, r: number): boolean;
  /** Knock over the standing hydrant nearest (x, z) within `range` m (as a car would), passing over any `skip` rules out: where it stood, or null. */
  knockHydrant?(x: number, z: number, range: number, skip?: (x: number, z: number) => boolean): { x: number; z: number } | null;
  /**
   * Start `id` round (x, z) as the next link of `cause`'s chain, using only
   * what's there (SceneStarter.follow: a crash's tow, the alarm by the
   * shots): the link, or null if it didn't start.
   */
  follow?(id: SceneId, x: number, z: number, cause: Cause): Cause | null;
  /** The townsfolk as the scenes see them (game/townsfolk.ts: moods, tempers, circles, barks); without it, nobody holds a grudge or a soft spot. */
  folk?: Townsfolk;
  /** The player's cash, and taking `amount` of it (a pickpocket): false if they haven't got it. */
  cash?(): number;
  spend?(amount: number, label: string): boolean;
}

/** The score kinds an incident pays out. */
export type IncidentAward = 'cashGrab' | 'wrapped' | 'noRespect' | 'dinnersRuined';

/** A scene's view of the director. */
export type SceneCtx = CityLife;

/** Where a camera watching a scene looks (the title's highlights): a point and its velocity. */
export interface Subject {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

/** Write a subject into `out` (for a scene's subject(): `return watch(out, s.x, s.z, s.vx, s.vz)`). */
export function watch(out: Subject, x: number, z: number, vx = 0, vz = 0): true {
  out.x = x;
  out.z = z;
  out.vx = vx;
  out.vz = vz;
  return true;
}

/**
 * A kind of ambient scene: stepped every sim step, reset for a fresh run.
 * It defines its kind on the clock (life.clock.define) in its constructor,
 * starts one when life.due(kind, running) says so, and life.clock.start()s
 * it (or defer()s, with nowhere to put one).
 */
export interface Scene {
  step(dt: number): void;
  /** Runs on Low Key too (main.ts steps only these there): it finds its places on the island's roads and sidewalks. */
  readonly island?: boolean;
  /** How many are running (the clock's cap). */
  readonly running: number;
  /** Stop everything now (a fresh run, the title): hand back what it holds. */
  reset(): void;
  /** Work out its places again on the city as rebuilt live (the map editor), after reset(). */
  remap?(): void;
  /** Debug labels (settings.debugLabels, ~5 Hz): what its people and cars are doing. */
  describe?(out: LabelSink): void;
  /** The title's highlights (game/attractHighlights.ts): what to watch of it into `out`; false with nothing on. */
  subject?(out: Subject): boolean;
}

export class CityLife {
  readonly d: CityLifeDeps;
  readonly clock: SceneClock;
  hospital: Hospital;
  /** Where the ambulances pull out from (scenes/medics.ts). */
  hospitalDoor: StationDoor;
  /** Where the fire trucks pull out from (world/landmarks.ts; null: none, they come in off-screen). */
  fireStation: FireStation | null;
  /** The police station's and firehouse's bays, each with the car it keeps. */
  stationBays: StationBay[];
  /** The bus shelters (world/streetStops.ts, via deps.busStops); deps.avoid keeps parked cars out of their bays. */
  stops: readonly BusStop[];
  /** The car parks' bays. */
  bays: Bay[];
  readonly drops = new WeaponDrops();
  readonly medics: Medics;
  readonly streetMood: StreetMood;
  readonly dogs: StrayDogs;
  readonly turfWar: TurfWar;
  /** Heat's witnesses hook (scenes/witnesses.ts). */
  readonly witnesses: Witnesses;
  readonly chases: Chases;
  readonly buses: Buses;
  readonly races: StreetRaces;
  readonly accidents: Accidents;
  readonly doubleParking: DoubleParking;
  readonly tows: Tows;
  /** City drivers (docs/systems/city-drivers.md): a row on the road; a car broken down in the lane. */
  readonly roadRage: RoadRage;
  readonly breakdowns: Breakdowns;
  /** The townsfolk acting on what they think of the player (docs/systems/npc-actions.md): hauled out of the car. */
  readonly draggedOut: DraggedOut;
  /** ...a hand up, a tip-off, a grass, a kicking for the car, family wading in. */
  readonly folkActs: TownsfolkActs;
  /** ...and a stranger lifting the player's cash. */
  readonly pickpockets: Pickpockets;
  /** The player's gunfire called in: an alarm, a witness, a patrol (V2-10). */
  readonly shotsFired: ShotsFired;
  /** The player's borrowed service vehicle's tool: hose, chime, winch (V2-09). */
  readonly tools: ServiceTools;
  /** The queue after the player who drove off in its ice cream van (V2-12). */
  readonly vanNicked: VanNicked;
  /** Dog walkers and the runaway dog (W3-C city events): traffic brakes for a dog loose in the road. */
  readonly dogWalks: DogWalkers;
  /** The delivery rush (W3-C): the riders, and the order the player took off one. */
  readonly deliveries: Deliveries;
  readonly scenes: Scene[] = [];
  /** Each scene's name for diagnostics (scenes order). */
  readonly sceneLabels: string[] = [];
  private labelled = 0;
  /** Vehicles the scenes brought in (ambient): retired here once far and unseen. */
  readonly owned: Vehicle[] = [];
  /** People the scenes put on the street or borrowed (scene): handed back or removed here. */
  readonly people: CrowdPed[] = [];
  /** Peds a scene set on someone: their target (another ped), by agent. */
  private readonly targets = new Map<PedAgent, Target>();
  private readonly opponents = new Map<PedAgent, CrowdPed>();
  /** Where people standing about for a scene look (a queue's hatch, down the road for the bus). */
  private readonly looks = new Map<PedAgent, Target>();
  private readonly dropped = new WeakSet<PedAgent>();
  private readonly viewRect: Rect = { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };
  private readonly spot: RoadSpot = { ix: 0, iz: 0, dir: 0, along: 0, x: 0, z: 0, heading: 0 };
  private parkAvoid: readonly Avoid[];
  private readonly world: SceneWorld = { playing: false, activity: false, stars: 0, opening: false };
  private scanTimer = 0;
  private tidyTimer = 0;
  private meterTimer = 0;
  private meterLogAt = METER_LOG_EVERY;
  /** How much of each kind the player sees (scenes with a subject), in play only. */
  readonly inViewMeter: InViewMeter;
  /** The scenes the meter watches (parallel to inViewMeter.kinds). */
  private readonly metered: Scene[] = [];
  private readonly meterOut: Subject = { x: 0, z: 0, vx: 0, vz: 0 };
  /** The busy scenes (a kind with a wanted pace): counted against busyCap while wanted. */
  private readonly busyScenes: Scene[] = [];
  /** While wanted, a car-borne scene now and then goes on the road ahead (RouteAhead throttles it). */
  readonly routeAhead = new RouteAhead();
  /** due() let a car-borne scene go on the road ahead this step: its next spawnCar() looks for a spot there. */
  private armed = false;
  /**
   * The kind the title's show is directing (game/attractHighlights.ts), or
   * a story job's scene (sceneStarter.ts storyScenes, cleared when the job
   * ends): nothing holds it off, and its people gather as in play (lively).
   */
  featured: string | null = null;
  /**
   * Where the title's show is setting its next highlight up, out of view
   * (game/attractHighlights.ts): while set, it's the focus the scenes work
   * round (d.focus()), so a scene started now picks its spots, people and
   * cars there; inView() stays the camera's.
   */
  stage: Subject | null = null;

  constructor(d: CityLifeDeps) {
    this.d = d;
    // Wrapped once, so every scene's d.focus() sees the staging point.
    const focus = d.focus;
    d.focus = () => this.stage ?? focus.call(d);
    this.clock = new SceneClock(d.rand);
    this.hospital = placeHospital(d.city);
    this.hospitalDoor = hospitalDoor(this.hospital);
    this.fireStation = placeFireStation(d.city);
    this.stationBays = stationBays(placeStation(d.city), this.fireStation, d.city.hospital ?? null);
    this.stops = d.busStops;
    this.parkAvoid = [...d.avoid, { x: this.hospital.bayX, z: this.hospital.bayZ, r: 14 }];
    this.bays = carParkBays(d.city);
    // The scenes: one line each.
    this.medics = this.add(new Medics(this));
    this.streetMood = this.add(new StreetMood(this));
    this.dogs = this.add(new StrayDogs(this));
    this.turfWar = this.add(new TurfWar(this));
    this.buses = this.add(new Buses(this));
    const fights = this.add(new Fights(this));
    this.vanNicked = this.add(new VanNicked(this), 'vanNicked');
    this.add(new IceCream(this, fights, this.vanNicked));
    this.add(new Vendors(this, fights));
    this.add(new Buskers(this));
    this.witnesses = this.add(new Witnesses(this, this.add(new Muggings(this))), 'witness');
    this.add(new FireCrews(this));
    this.tows = this.add(new Tows(this));
    this.add(new CarAlarms(this));
    this.chases = this.add(new Chases(this));
    this.races = this.add(new StreetRaces(this, this.chases));
    this.accidents = this.add(new Accidents(this));
    this.doubleParking = this.add(new DoubleParking(this));
    this.roadRage = this.add(new RoadRage(this));
    this.draggedOut = this.add(new DraggedOut(this), 'draggedOut');
    this.folkActs = this.add(new TownsfolkActs(this), 'folkActs');
    this.pickpockets = this.witnesses.pickpockets = this.add(new Pickpockets(this));
    this.breakdowns = this.add(new Breakdowns(this));
    // The V2 incidents.
    this.add(new CashRuns(this));
    this.add(new Kebabs(this, fights));
    this.add(new Funerals(this));
    this.add(new Hydrants(this));
    this.add(new Congas(this, fights));
    this.add(new FilmShoots(this));
    this.shotsFired = this.add(new ShotsFired(this));
    // The passers-by (docs/systems/city-pedestrians.md).
    this.add(new Joggers(this));
    this.add(new PhoneZombies(this));
    this.add(new Chats(this));
    this.add(new Arguments(this, fights));
    this.add(new Jaywalkers(this));
    this.add(new Reactions(this, fights));
    // City events (W3-C).
    this.add(new Shoplifters(this));
    this.dogWalks = this.add(new DogWalkers(this), 'dogWalk');
    this.deliveries = this.add(new Deliveries(this));
    this.add(new Pavement(this), 'pavement');
    this.tools = this.add(new ServiceTools(this), 'tools');
    const kinds: string[] = [];
    for (let i = 0; i < this.scenes.length; i++) {
      if (!this.scenes[i].subject) continue;
      this.metered.push(this.scenes[i]);
      kinds.push(this.sceneLabels[i]);
    }
    this.inViewMeter = new InViewMeter(
      kinds,
      kinds.map((k) => INCIDENTS.has(k)),
    );
  }

  /**
   * Register a scene (stepped, reset with the rest). Its label for
   * diagnostics is the clock kinds its constructor (just run) defined, or
   * `label`.
   */
  add<T extends Scene>(scene: T, label?: string): T {
    const kinds = this.clock.kinds;
    this.scenes.push(scene);
    const own = kinds.slice(this.labelled);
    this.sceneLabels.push(label ?? (own.join('/') || `scene${this.scenes.length}`));
    this.labelled = kinds.length;
    if (own.some((k) => this.clock.busy(k))) this.busyScenes.push(scene);
    return scene;
  }

  /** Each scene's running count into `out` (parallel to sceneLabels; diagnostics). */
  sceneRunning(out: number[]): number[] {
    out.length = this.scenes.length;
    for (let i = 0; i < this.scenes.length; i++) out[i] = this.scenes[i].running;
    return out;
  }

  /** Sim time, s. */
  get now(): number {
    return this.d.now();
  }

  /** The visible ground this step (a shared rect: read it at once). */
  get view(): Rect {
    return this.d.view(this.viewRect);
  }

  /** The city lives as in play: in play, or watched in Observe mode (scenes start and people gather unheld). */
  get live(): boolean {
    return this.d.playing() || (this.d.observing?.() ?? false);
  }

  /** One sim step: every scene, armed people's dropped guns, the player picking them up. */
  /** `only`: step just these scenes (Low Key runs the fire crews alone so far). */
  step(dt: number, only: ReadonlySet<Scene> | null = null): void {
    const now = this.now;
    // Wanted: the busy scenes' clocks run slower (never stop).
    this.clock.tick(dt, this.d.playing() ? this.d.stars() : 0, this.featured);
    for (const s of this.scenes) {
      if (only && !only.has(s)) continue;
      s.step(dt);
      // The road ahead is only for the scene that asked this step.
      this.armed = false;
    }
    if ((this.scanTimer -= dt) <= 0) {
      this.scanTimer = 0.25;
      this.scanDrops(now);
    }
    if ((this.tidyTimer -= dt) <= 0) {
      this.tidyTimer = 1;
      this.tidy();
    }
    if ((this.meterTimer -= dt) <= 0) {
      this.meterTimer = METER_EVERY;
      if (this.d.playing()) this.meter(METER_EVERY);
    }
    this.drops.step(now);
    const p = this.d.player;
    if (!p.driving && p.alive && !p.arrested && this.d.playing()) {
      const drop = this.drops.at(p.ped.x, p.ped.z);
      if (drop && this.d.collect(drop.kind)) {
        this.drops.take(drop);
        this.d.bus.emit({ type: 'pickup', kind: drop.kind, x: drop.x, z: drop.z });
      }
    }
  }

  /**
   * With population upkeep (4×/s), both maps: a station near the player has
   * its cruisers and engines in their bays, put back while out of view (and
   * recycled with the other parked cars once the player is far off).
   */
  maintainBays(): void {
    const at = this.d.focus();
    const view = this.view;
    for (const b of this.stationBays) {
      if (len2(b.x - at.x, b.z - at.z) > BAY_RANGE || inRect(b.x, b.z, view, 6)) continue;
      this.d.population.parkAtBay(b);
    }
  }

  /** With population upkeep (4×/s): keep the kerbs and car parks round the player stocked with parked cars. */
  maintain(seed = false): void {
    const pop = this.d.population;
    const scale = this.d.trafficScale();
    const target = Math.round(PARKED_COUNT * scale);
    let have = pop.parkedCount;
    if (have >= target) return;
    const at = this.d.focus();
    const view = this.view;
    const [lo, hi] = seed ? PARK_SEED_RING : PARK_RING;
    const tries = seed ? PARK_SEED_TRIES : PARK_TRIES;
    const rand = this.d.rand;
    for (let t = 0; t < tries && have < target; t++) {
      let x: number;
      let z: number;
      let heading: number;
      const bay = rand() < LOT_SHARE ? pickBay(this.bays, at.x, at.z, lo, hi, rand, this.parkAvoid) : null;
      if (bay) {
        x = bay.x;
        z = bay.z;
        heading = bay.heading;
      } else {
        const s = pickParkingSpot(at.x, at.z, lo, hi, rand, this.parkAvoid, this.spot);
        if (!s) continue;
        x = s.x;
        z = s.z;
        heading = s.heading;
      }
      if (inRect(x, z, view, 6)) continue;
      const archetype = PARK_MIX[Math.floor(rand() * PARK_MIX.length)];
      const v = pop.parkCar({ archetype, paint: trafficPaint(archetype, rand), x, z, heading }, scale);
      if (v) have++;
    }
  }

  /**
   * Low Key's parking (its fixed spots, world/lowKey.ts `parked`): a few
   * spots tried each call, ones in the PARK_RING round the focus and out
   * of view get their car back (towed, taken, or recycled when the player
   * went off). The grid's kerbs are maintain()'s.
   */
  maintainSpots(spots: readonly ParkingSpot[]): void {
    if (spots.length === 0) return;
    const at = this.d.focus();
    const rand = this.d.rand;
    const [lo, hi] = PARK_RING;
    for (let t = 0; t < PARK_TRIES; t++) {
      const s = spots[Math.floor(rand() * spots.length)];
      const d = Math.hypot(s.x - at.x, s.z - at.z);
      if (d < lo || d > hi || inRect(s.x, s.z, this.view, 6)) continue;
      this.d.population.parkSpot(s);
    }
  }

  /**
   * The map editor rebuilt the city live: stop everything (as reset), take
   * the new dressing's shelters, carts and keep-outs, and work out every
   * place again (the hospital, the car parks' bays, each scene's spots).
   */
  remap(next: Pick<CityLifeDeps, 'avoid' | 'busStops' | 'vendors'>): void {
    this.reset();
    const d = this.d as { -readonly [K in keyof CityLifeDeps]: CityLifeDeps[K] };
    d.avoid = next.avoid;
    d.busStops = next.busStops;
    d.vendors = next.vendors;
    this.hospital = placeHospital(d.city);
    this.hospitalDoor = hospitalDoor(this.hospital);
    this.fireStation = placeFireStation(d.city);
    this.stationBays = stationBays(placeStation(d.city), this.fireStation, d.city.hospital ?? null);
    this.stops = d.busStops;
    this.parkAvoid = [...d.avoid, { x: this.hospital.bayX, z: this.hospital.bayZ, r: 14 }];
    this.bays = carParkBays(d.city);
    for (const s of this.scenes) s.remap?.();
  }

  /** A fresh run (or the title): every scene stops, the drops vanish, the clocks start over. */
  reset(): void {
    for (const s of this.scenes) s.reset();
    for (let i = this.people.length - 1; i >= 0; i--) this.removePed(this.people[i]);
    for (let i = this.owned.length - 1; i >= 0; i--) this.retire(this.owned[i]);
    this.targets.clear();
    this.opponents.clear();
    this.looks.clear();
    this.drops.clear();
    this.clock.reset(this.now);
    this.routeAhead.reset();
    this.armed = false;
    this.inViewMeter.cut();
  }

  /** Debug labels: every scene describes what it holds. */
  describe(out: LabelSink): void {
    for (const s of this.scenes) s.describe?.(out);
  }

  /**
   * May a `kind` start now, with `running` of them going (its clock, cap and
   * holds; while wanted, the tier's cap on busy scenes)? A busy kind that
   * arrives by car (spec `ahead`) may also arm a spot on the road ahead for
   * this step's spawnCar() (it looks for the spot only if a car is wanted).
   */
  due(kind: string, running: number): boolean {
    const w = this.world;
    w.playing = this.d.playing();
    w.activity = this.d.activity();
    w.stars = w.playing ? this.d.stars() : 0;
    w.opening = this.d.opening();
    if (kind === this.featured || (!w.playing && this.live)) {
      // Directed (the title's show, a story job's scene), or watched (Observe): no holds (the cold open's included), nor stars.
      w.playing = true;
      w.activity = w.opening = false;
      w.stars = 0;
    }
    const now = this.now;
    if (!this.clock.due(kind, now, running, w)) return false;
    if (w.stars > 0 && this.clock.busy(kind)) {
      if (this.busyRunning() >= busyCap(this.d.tier?.() ?? 'high', w.stars)) return false;
      if (this.clock.spec(kind).ahead && this.routeAhead.ready(now, w.stars)) this.armed = true;
    }
    return true;
  }

  /** Busy scenes running now (all kinds). */
  busyRunning(): number {
    let n = 0;
    for (let i = 0; i < this.busyScenes.length; i++) n += this.busyScenes[i].running;
    return n;
  }

  /** Should `kind`'s people come and gather (queues, crowds)? In play or Observe, or the title's show is on it. */
  lively(kind: string): boolean {
    return this.live || kind === this.featured;
  }

  /** Is (x, z) close enough to the player for `kind` to start there? */
  near(kind: string, x: number, z: number): boolean {
    return this.clock.near(kind, this.distance(x, z));
  }

  // --- For the scenes -----------------------------------------------------------

  /**
   * A link in a chain of scenes (systems/mess.ts): the first (`by` null,
   * rooted in `root`) or the one after `by`. Emits `domino`; the player's
   * links from the second on pay DOMINO ×depth (main.ts listens).
   */
  chain(by: Cause | null, what: string, x: number, z: number, root: DominoRoot = 'city'): Cause {
    const c = by ? follows(by) : rootCause(root);
    this.d.bus.emit({ type: 'domino', root: c.root, depth: c.depth, what, x, z });
    return c;
  }

  emit(what: StreetWhat, x: number, z: number): void {
    this.d.bus.emit({ type: 'street', what, x, z });
  }

  /** How far (x, z) is from the player (or the attract camera), m. */
  distance(x: number, z: number): number {
    const at = this.d.focus();
    return len2(x - at.x, z - at.z);
  }

  /**
   * May a scene picking among spots that are there anyway (traffic, a turf
   * border) take (x, z)? While the player is wanted and driving, only on
   * their way (within 60° ahead), so the pursuit runs into it; else any.
   */
  onRoute(x: number, z: number): boolean {
    if (!this.d.playing() || this.d.stars() <= 0) return true;
    const at = this.d.focus();
    return onRoute(at.x, at.z, at.vx, at.vz, x, z);
  }

  /** Is (x, z) on screen (with a margin, m)? */
  inView(x: number, z: number, margin = 2): boolean {
    return inRect(x, z, this.view, margin);
  }

  /**
   * While the title stages a highlight (stage): is (x, z) on screen, within
   * `margin` m? A forced scene's "nearest" picks skip it, so nothing's put
   * down where the camera is looking. Always false otherwise.
   */
  inSight(x: number, z: number, margin = 8): boolean {
    return this.stage !== null && this.inView(x, z, margin);
  }

  /**
   * A vehicle for a scene, arriving on a lane 75–140 m off (out of view),
   * heading toward the player (or on the road 60–150 m ahead, when due()
   * armed a route-ahead spot); `ambient` (the director retires it). Null
   * when there's nowhere to put one.
   */
  spawnCar(archetype: VehicleArchetype, paint: string, aheadShare = 0.65): Vehicle | null {
    const at = this.d.focus();
    const crowded = (x: number, z: number) => this.crowded(x, z, 12);
    let spot: RouteSpot | null = null;
    if (this.armed) {
      // On the road ahead of a wanted player (due() armed it): their pursuit runs into it.
      this.armed = false;
      spot = routeAheadSpot(at.x, at.z, at.vx, at.vz, this.view, this.d.rand, crowded);
      if (spot) this.routeAhead.used(this.now);
    }
    spot ??= policeSpawnPoint(at.x, at.z, at.vx, at.vz, this.view, this.d.rand, crowded, aheadShare);
    if (!spot) return null;
    const v = this.d.population.takeVehicle(archetype, paint);
    v.police = false;
    v.ambient = true;
    Object.assign(v.sim, createVehicleState(spot.x, spot.z, spot.heading));
    Object.assign(v.prev, v.sim);
    v.ai = spot.driver;
    this.owned.push(v);
    return v;
  }

  /**
   * A vehicle for a scene pulling out of `station` onto the road outside its
   * door (systems/police.ts stationSpawnPoint), `ambient`; null while
   * something's in the way there (try again later).
   */
  spawnCarAt(station: StationDoor, archetype: VehicleArchetype, paint: string): Vehicle | null {
    const spot = stationSpawnPoint(station, this.d.rand, (x, z) => this.crowded(x, z, 6));
    if (!spot) return null;
    const v = this.d.population.takeVehicle(archetype, paint);
    v.police = false;
    v.ambient = true;
    Object.assign(v.sim, createVehicleState(spot.x, spot.z, spot.heading));
    Object.assign(v.prev, v.sim);
    v.ai = spot.driver;
    this.owned.push(v);
    return v;
  }

  /** A vehicle for a scene put down at an exact spot (behind another, say), `ambient`. */
  placeCar(archetype: VehicleArchetype, paint: string, x: number, z: number, heading: number): Vehicle {
    const v = this.d.population.takeVehicle(archetype, paint);
    v.police = false;
    v.ambient = true;
    Object.assign(v.sim, createVehicleState(x, z, heading));
    Object.assign(v.prev, v.sim);
    v.ai = driverFor(v.sim, this.d.rand);
    this.owned.push(v);
    return v;
  }

  /** Anything within `gap` m (each axis) of (x, z)? */
  crowded(x: number, z: number, gap: number): boolean {
    for (const o of this.d.vehicles) if (Math.abs(o.sim.x - x) < gap && Math.abs(o.sim.z - z) < gap) return true;
    return false;
  }

  /**
   * A scene is done with `v`: lights off, back to ordinary traffic (a calm
   * driver from where it stands). Owned ones stay on the list and are
   * retired once far and out of view.
   */
  release(v: Vehicle): void {
    v.scene = null;
    if (v.emergency) v.emergency = false;
    v.mesh.siren = false;
    if (!v.damage.wrecked && v !== this.d.player.driving && v.ai) {
      // The same driver, routed afresh from where it stands.
      const trait = v.ai.trait;
      v.ai = driverFor(v.sim, this.d.rand);
      v.ai.trait = trait;
    }
  }

  /**
   * Cars no scene may take: an activity's (d.keep), the guard's (the
   * player's borrowed service vehicle and the car on its hook), a race
   * car won off the racers waiting for the player (RACE CRASHER), and a tow
   * truck driving off with a car on its hook (it's traffic again by then).
   */
  keeps(v: Vehicle): boolean {
    return this.d.keep(v) || this.tools.guards(v) || this.races.prized(v) || this.tows.hauling(v);
  }

  /** Has a scene lost `v` (taken by the player, its driver out, wrecked, burning, recycled)? */
  lost(v: Vehicle): boolean {
    return v === this.d.player.driving || v.ai === null || v.damage.wrecked || v.damage.burning || !v.mesh.root.visible;
  }

  /** Is `c` still on the street? */
  present(c: CrowdPed): boolean {
    return this.d.population.crowd.includes(c);
  }

  /** Put someone on the street for a scene (`scene`: the director takes them off). */
  addPed(x: number, z: number, heading: number, outfit?: Outfit, body?: BodyKind): CrowdPed {
    const agent = spawnPed(0, 0, 0, 0, this.d.rand);
    Object.assign(agent.s, { x, z, vx: 0, vz: 0, heading });
    agent.temper = 'calm';
    agent.scene = true;
    const c = this.d.population.addPed(agent, outfit, body);
    this.people.push(c);
    return c;
  }

  /** Borrow a passer-by for a scene (the director hands them back). */
  borrow(c: CrowdPed): void {
    c.agent.scene = true;
    // Whatever they had in mind (a crossing, a look in a window) is off: the scene steers them now.
    dropWalkPlans(c.agent);
    // Put the phone away (a scene that wants it held up, a witness or a photographer, sets it after).
    c.phone = false;
    if (!this.people.includes(c)) this.people.push(c);
  }

  /** Hand someone back to the crowd (walking on, unless down). */
  giveBack(c: CrowdPed): void {
    const a = c.agent;
    a.scene = false;
    this.unfight(c);
    c.model.arrested = false;
    const i = this.people.indexOf(c);
    if (i >= 0) this.people.splice(i, 1);
    // People the scenes made up for themselves (paramedics, officers) have no life of their own.
    if (!a.street && a.role !== 'civilian') return;
    if (a.mode === 'arrest' || a.mode === 'fight' || a.mode === 'shoot') {
      a.provoked = false;
      resumeWalking(a);
    }
  }

  /** Take someone off the street (into an ambulance, a police car, a bus). */
  removePed(c: CrowdPed): void {
    this.unfight(c);
    c.model.arrested = false;
    c.agent.scene = false;
    c.agent.injured = false;
    const i = this.people.indexOf(c);
    if (i >= 0) this.people.splice(i, 1);
    if (this.present(c)) this.d.population.removePed(c);
  }

  /** Off the list and back in the pool. */
  retire(v: Vehicle): void {
    const i = this.owned.indexOf(v);
    if (i >= 0) this.owned.splice(i, 1);
    if (v === this.d.player.driving || v === this.d.player.lastDriven) {
      v.ambient = false;
      v.scene = null;
      return;
    }
    this.d.population.retireVehicle(v);
  }

  /** Walk `c` (in 'arrest' mode: steered to a point) toward (x, z). */
  walkTo(c: CrowdPed, x: number, z: number): void {
    const a = c.agent;
    if (a.mode === 'down') return;
    if (a.mode !== 'arrest' && a.mode !== 'fight' && a.mode !== 'shoot') a.mode = 'arrest';
    a.goalX = x;
    a.goalZ = z;
  }

  /** The point at a vehicle's back doors (`out`). */
  rearOf(s: VehicleState, out: { x: number; z: number }): { x: number; z: number } {
    const back = (s.body?.reach ?? 2.4) + 0.8;
    out.x = s.x - Math.sin(s.heading) * back;
    out.z = s.z - Math.cos(s.heading) * back;
    return out;
  }

  /** Where a driver steps out (`out`). */
  doorOf(s: VehicleState): { x: number; z: number } {
    return driverDoorPosition(s);
  }

  // --- Fights between people ------------------------------------------------------

  /** Set `a` on `b` (punching, or shooting if `gun`): they fight until one is down or it runs out. */
  setOn(a: CrowdPed, b: CrowdPed, gun = false, seconds = 15): void {
    const t = this.targets.get(a.agent) ?? { x: 0, z: 0, inCar: false, alive: true };
    this.targets.set(a.agent, t);
    this.opponents.set(a.agent, b);
    const ag = a.agent;
    ag.cower = 0;
    ag.mode = gun ? 'shoot' : 'fight';
    ag.timer = seconds;
    ag.attackCooldown = gun ? 0.8 : 0.3;
    if (gun) a.gun ??= 'pistol';
  }

  /** Stop `c` fighting anyone (or looking anywhere in particular). */
  unfight(c: CrowdPed): void {
    this.targets.delete(c.agent);
    this.opponents.delete(c.agent);
    this.looks.delete(c.agent);
  }

  /** Someone standing about for a scene faces (x, z) (not the player) once they've got where they're going. */
  lookAt(c: CrowdPed, x: number, z: number): void {
    let t = this.looks.get(c.agent);
    if (!t) this.looks.set(c.agent, (t = { x: 0, z: 0, inCar: false, alive: true }));
    t.x = x;
    t.z = z;
  }

  /** Who `c` is fighting, if a scene set them on someone. */
  opponentOf(c: CrowdPed): CrowdPed | null {
    return this.opponents.get(c.agent) ?? null;
  }

  /**
   * The target for a ped's step: another ped a scene set them on (written
   * fresh from where that ped is now), or null for the usual (the player).
   */
  targetFor(c: CrowdPed): Target | null {
    if (this.targets.size === 0 && this.looks.size === 0) return null;
    const t = this.targets.get(c.agent);
    if (!t) return c.agent.mode === 'arrest' ? (this.looks.get(c.agent) ?? null) : null;
    const o = this.opponents.get(c.agent)!;
    t.x = o.agent.s.x;
    t.z = o.agent.s.z;
    t.alive = o.agent.mode !== 'down' && this.present(o);
    return t;
  }

  /** A ped a scene set on another threw a punch: it lands on that one, not the player. */
  punch(c: CrowdPed): void {
    const o = this.opponents.get(c.agent);
    if (!o) return;
    const a = c.agent.s;
    const hit = len2(o.agent.s.x - a.x, o.agent.s.z - a.z) < PUNCH_REACH + 0.25;
    this.d.bus.emit({ type: 'punch', x: a.x, z: a.z, hit, byPlayer: false });
    c.model.punch();
    if (!hit) return;
    const res = hurtPed(o.agent, NPC_PED_PUNCH, a.x, a.z, this.d.rand() < NPC_PED_KNOCK ? 4 : 0);
    if (res === 'down' || res === 'ko') {
      const s = o.agent.s;
      this.d.bus.emit({ type: 'pedDown', x: s.x, z: s.z, cause: 'punch', byPlayer: false, cop: o.agent.role === 'cop', ko: res === 'ko', gang: o.agent.gang });
    }
  }

  /** A ped a scene set on another fired: the bullet goes their way (and can hit anyone between). */
  shoot(c: CrowdPed, dx: number, dz: number): void {
    c.model.shoot();
    this.d.npcShoot(c.agent.s.x, c.agent.s.z, dx, dz);
  }

  // --- Internals ----------------------------------------------------------------

  /** One in-view sample: each metered scene's count and whether its subject is on screen. */
  private meter(dt: number): void {
    const view = this.view;
    const out = this.meterOut;
    const m = this.inViewMeter;
    for (let i = 0; i < this.metered.length; i++) {
      const s = this.metered[i];
      const running = s.running;
      m.sample(i, running, running > 0 && s.subject!(out) && inRect(out.x, out.z, view, 0), dt);
    }
    m.tick(dt);
    // A harness clear()ed it: count the next line from there.
    if (this.meterLogAt - m.played > METER_LOG_EVERY) this.meterLogAt = m.played + METER_LOG_EVERY;
    if (m.played >= this.meterLogAt) {
      this.meterLogAt = m.played + METER_LOG_EVERY;
      this.d.log?.('inview', m.line());
    }
  }

  /** Armed people knocked out drop their gun (once each); a civilian who lost theirs fights with fists after. */
  private scanDrops(now: number): void {
    for (const c of this.d.population.crowd) {
      const a = c.agent;
      if (a.mode !== 'down' || !a.ko || this.dropped.has(a)) continue;
      const armed = a.temper === 'armed' || a.role === 'cop' || c.gun !== undefined;
      if (!armed) continue;
      this.dropped.add(a);
      const kind: WeaponKind = c.gun ?? 'pistol';
      // A step beside them (not under the body), toward where they fell from.
      const x = a.s.x + Math.sin(a.s.heading) * 0.7;
      const z = a.s.z + Math.cos(a.s.heading) * 0.7;
      this.drops.drop(kind, x, z, now);
      if (a.role !== 'cop' && a.temper === 'armed') a.temper = 'fighter';
      this.emit('weaponDrop', x, z);
    }
  }

  /** Retire owned cars and drop borrowed people once far off and out of view; forget fighters whose fight is over. */
  private tidy(): void {
    for (let i = this.owned.length - 1; i >= 0; i--) {
      const v = this.owned[i];
      if (v === this.d.player.driving) {
        // Taken by the player: theirs now (it'll be an abandoned car when they leave it).
        v.ambient = false;
        v.scene = null;
        this.owned.splice(i, 1);
        continue;
      }
      if (!v.mesh.root.visible) {
        this.owned.splice(i, 1);
        continue;
      }
      if (v.scene) continue;
      if (this.distance(v.sim.x, v.sim.z) > SCENE_RANGE + 20 && !this.inView(v.sim.x, v.sim.z, 4)) this.retire(v);
    }
    for (let i = this.people.length - 1; i >= 0; i--) {
      const c = this.people[i];
      if (!this.present(c) || !c.agent.scene) {
        this.people.splice(i, 1);
        this.unfight(c);
        continue;
      }
      const s = c.agent.s;
      if (this.distance(s.x, s.z) > SCENE_DROP && !this.inView(s.x, s.z, 4)) this.removePed(c);
    }
    for (const [agent, o] of this.opponents) {
      if (agent.mode !== 'fight' && agent.mode !== 'shoot') {
        this.opponents.delete(agent);
        this.targets.delete(agent);
      } else if (!this.present(o)) agent.timer = 0;
    }
  }
}

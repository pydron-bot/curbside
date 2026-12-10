/**
 * Game-wide event bus. The simulation emits what happened (a crash, a shot, an
 * explosion); presentation layers — audio, effects, HUD, heat, missions —
 * subscribe instead of being called from inside main.ts. Synchronous and
 * allocation-light: listeners run immediately, in subscription order.
 */
import type { VehicleArchetype } from '../entities/vehicle';
import type { BlastKind } from '../systems/damage';
import type { ScannerPriority, ScannerTopic } from '../systems/scanner';
import type { Award } from '../systems/score';
import type { ToolKind } from '../systems/serviceTools';
import type { DominoRoot } from '../systems/mess';
import type { StampId } from '../systems/stamps';
import type { WantedReason } from '../systems/wanted';
import type { WeaponKind } from '../systems/weapons';
import type { PickupKind } from '../world/pickups';
import type { AnimalKind } from '../systems/wildlife';

export type GameEvent =
  /**
   * A car hit a wall/obstacle or another car (closing speed above a small
   * threshold). impact = closing speed, m/s; (x, z) is the point of contact.
   */
  | {
      type: 'crash';
      x: number;
      z: number;
      impact: number;
      against: 'static' | 'vehicle';
      involvesPlayer: boolean;
      /** Street furniture knocked flying (its kind: 'hydrant', 'bench'...), if that's what was hit. */
      prop?: string;
    }
  /**
   * A vehicle blew up. byPlayer: the player was driving it or hurt it in the
   * last few seconds (directly or with another blast). ownCar: it was the car
   * the player was in (or bailed out of while it burned).
   */
  | {
      type: 'explosion';
      x: number;
      z: number;
      /** Distance from the camera focus, m. */
      distance: number;
      byPlayer: boolean;
      ownCar?: boolean;
      /** It was a police car (a unit's, or the police model). */
      police?: boolean;
      /** What blew up: a car (the default), a grenade or a rocket. */
      source?: 'vehicle' | 'grenade' | 'rocket';
    }
  /**
   * A blast blew a crater in a building's facade (the destruction test).
   * Emitted from inside the explosion's dispatch (by its `explosion`
   * listener), so onAny listeners see the breach before the explosion
   * itself. Presentation only: collision is unchanged.
   */
  | {
      type: 'breach';
      /** Scar slot 0..MAX_BREACHES-1; a merge reuses its slot. */
      slot: number;
      /** It grew an existing crater rather than starting a new one. */
      merged: boolean;
      /** Crater centre on the facade plane, m. */
      x: number;
      y: number;
      z: number;
      /** Outward face normal (axis-aligned). */
      nx: number;
      nz: number;
      /** 0 north (−Z), 1 east (+X), 2 south (+Z), 3 west (−X): the buildingPlans / shader convention. */
      side: 0 | 1 | 2 | 3;
      /** Crater radius along the face and depth into the wall, m (including earlier hits). */
      radius: number;
      depth: number;
      /** This blast's share, 0..1: it sizes the rubble and the sound. */
      strength: number;
      kind: BlastKind;
      /** Index into city.buildings. */
      building: number;
      /** 0..1 from building, side, position and hit count: the rim noise and the chunk layout. */
      seed: number;
      byPlayer: boolean;
      /** Distance from the camera focus, m (the explosion's). */
      distance: number;
    }
  /**
   * A gun went off at (x, z) (the muzzle). weapon is null for NPC guns;
   * 'rocket' is a rocket leaving the launcher. driveBy: out of a car window.
   * heli: the police helicopter's door gun, (x, z) under its door.
   */
  | { type: 'shot'; x: number; z: number; dirX: number; dirZ: number; weapon: WeaponKind | null; byPlayer: boolean; driveBy?: boolean; heli?: boolean }
  /** The police helicopter's door gunner (5 stars) started aiming from over (x, z) at the player near (toX, toZ): bursts follow. */
  | { type: 'heliAim'; x: number; z: number; toX: number; toZ: number }
  /** A grenade, molotov, stinger, smoke grenade or sticky charge was thrown from (x, z) toward (toX, toZ). */
  | { type: 'throw'; x: number; z: number; toX: number; toZ: number; weapon: 'grenade' | 'molotov' | 'stinger' | 'smoke' | 'charge'; byPlayer: boolean }
  /**
   * A sticky charge (W3-B, systems/charges.ts) `stuck` to a car or `laid` on
   * the road at (x, z); `full`: a throw refused, MAX_CHARGES are out already.
   */
  | { type: 'charge'; what: 'stuck' | 'laid' | 'full'; x: number; z: number; byPlayer: boolean }
  /** DETONATE set `count` charges off; (x, z) is the player (the detonator's click). */
  | { type: 'detonate'; x: number; z: number; count: number }
  /**
   * One charge went up at (x, z): `onCar` its car's explosion follows (an
   * `explosion`, source 'vehicle'), else a grenade's. `gift`: it earns
   * PARTING GIFT (systems/charges.ts partingGift).
   */
  | { type: 'chargeBlast'; x: number; z: number; onCar: boolean; gift: boolean; byPlayer: boolean }
  /** A smoke grenade (W3-B) started pouring at (x, z): a cloud of up to `radius` m, thick for `seconds` (systems/smoke.ts). */
  | { type: 'smoke'; x: number; z: number; radius: number; seconds: number; byPlayer: boolean }
  /** Someone in the smoke started coughing at (x, z) (an officer: `cop`). */
  | { type: 'cough'; x: number; z: number; cop: boolean }
  /**
   * An air horn blast from (x, z) along (dirX, dirZ) (systems/airHorn.ts's
   * cone, `reach` m). startled: people it sent running; stalled: drivers it
   * made brake.
   */
  | { type: 'airHorn'; x: number; z: number; dirX: number; dirZ: number; reach: number; byPlayer: boolean; startled: number; stalled: number }
  /**
   * A taser's darts from (x, z) along (dirX, dirZ), stopping at (toX, toZ)
   * (systems/taser.ts): `hit` someone (their pedDown, cause 'taser',
   * follows), or missed into a wall, a car or thin air.
   */
  | { type: 'taser'; x: number; z: number; dirX: number; dirZ: number; toX: number; toZ: number; hit: boolean; byPlayer: boolean }
  /**
   * A stinger (systems/stinger.ts) went down across the road: its middle
   * (x, z), lying along unit (ax, az), `length` m; `dropped` out of a car
   * rather than thrown.
   */
  | { type: 'stinger'; x: number; z: number; ax: number; az: number; length: number; byPlayer: boolean; dropped: boolean }
  /**
   * A car ran over a stinger at (x, z) going `speed` m/s and burst its tyres.
   * police: a police car; chasing: it was after the player; own: the
   * player's own car; byPlayer: the player's strip.
   */
  | { type: 'tyresBurst'; x: number; z: number; speed: number; police: boolean; chasing: boolean; own: boolean; byPlayer: boolean }
  /** A molotov burst: a patch of fire of `radius` m at (x, z). */
  | { type: 'ignite'; x: number; z: number; radius: number; byPlayer: boolean }
  /**
   * Where a bullet (one pellet) stopped and what it hit; (fromX, fromZ) is the
   * muzzle it left, for tracers.
   */
  | {
      type: 'bulletHit';
      x: number;
      z: number;
      target: 'ped' | 'vehicle' | 'player' | 'wall' | 'none';
      fromX?: number;
      fromZ?: number;
      byPlayer?: boolean;
      /** The vehicle hit was a police car. */
      police?: boolean;
    }
  /**
   * A punch was thrown from (x, z); hit = it connected. combo: the player's
   * combo step (0, 1 jabs, 2 the knock-down hook).
   */
  | { type: 'punch'; x: number; z: number; hit: boolean; byPlayer: boolean; combo?: number }
  /** A pedestrian (or the player, isPlayer) was knocked over. */
  | {
      type: 'pedDown';
      x: number;
      z: number;
      cause: 'vehicle' | 'punch' | 'shot' | 'blast' | 'fire' | 'water' | 'taser';
      /** Knocked out (0 HP: down for long, then they run), not just knocked over. */
      ko?: boolean;
      byPlayer: boolean;
      isPlayer?: boolean;
      /** The one knocked over was a police officer. */
      cop?: boolean;
      /** The one knocked over was a gang member: the gang's id. */
      gang?: string;
      /** The one knocked over was fleeing a crime (a chase's suspect, a mugger): not an assault. */
      suspect?: boolean;
    }
  | { type: 'carjack'; x: number; z: number }
  /** Someone dragged the player out of their car (game/scenes/draggedOut.ts); `stolen`: and drove off in it. */
  | { type: 'draggedOut'; x: number; z: number; stolen: boolean }
  /** A pickpocket lifted `amount` from the player (game/scenes/pickpockets.ts); `back`: the player floored them and got it back. */
  | { type: 'pickpocketed'; x: number; z: number; amount: number; back: boolean }
  /** Someone who likes the player pointed out the police at (x, z) (game/scenes/townsfolkActs.ts): the radar marks it a moment. */
  | { type: 'tipOff'; x: number; z: number }
  /** Low Key: the player threatened an islander for their cash (game/islandTalk.ts); `robbed`: they handed it over (else they ran or squared up). */
  | { type: 'mugging'; x: number; z: number; robbed: boolean }
  /** police: the car belongs to the police (a unit's, or the police model). */
  | { type: 'enterVehicle'; archetype: VehicleArchetype; police?: boolean }
  | { type: 'exitVehicle'; archetype: VehicleArchetype }
  | { type: 'pickup'; kind: PickupKind; x: number; z: number }
  /** Points scored (every award, including banked drifts). */
  | { type: 'award'; award: Award }
  /** The player's selected weapon changed (null = fists), for any reason. */
  | { type: 'weaponSwitch'; weapon: WeaponKind | null }
  /**
   * The player took `amount` damage: `absorbed` of it went into body armour
   * (`armour` left), the rest off `health`.
   */
  | { type: 'playerHurt'; amount: number; health: number; armour: number; absorbed: number }
  | { type: 'playerDied' }
  /** Low Key: the shark (systems/shark.ts) showed up, turned in to attack, or bit the swimmer. */
  | { type: 'shark'; x: number; z: number; phase: 'circling' | 'charge' | 'bite' }
  | { type: 'respawn' }
  /**
   * Northridge's wildlife (systems/wildlife.ts): an animal knocked over (by a
   * car, a punch or a blast; `impact` the closing speed, m/s; it gets up and
   * bolts), or a herd (a flock, the owl) bolting. Never a crime: nothing that
   * raises heat listens.
   */
  | { type: 'animal'; what: 'hit' | 'flee'; kind: AnimalKind; x: number; z: number; impact: number; byPlayer: boolean }
  /** Northridge's hunters (game/northridgeScenes.ts): a rifle shot far off in the woods at (x, z). Nobody's hit; the wildlife there bolts. */
  | { type: 'huntShot'; x: number; z: number }
  /** Something went into the sea (Low Key): a car off the shore, or someone wading out. */
  | { type: 'splash'; x: number; z: number; car: boolean; byPlayer: boolean }
  /**
   * The wanted level (stars, 0..5) changed: up for a witnessed crime, down one
   * star at a time while evading, or straight to 0 (evaded, resprayed,
   * busted, died, a fresh run).
   */
  | { type: 'wanted'; level: number; prev: number; reason: WantedReason }
  /** The police arrested the player; `fine` points came off the run score. */
  | { type: 'busted'; fine: number }
  /** A driver leant on the horn at (x, z) (blocked by the player, panicking). */
  | { type: 'horn'; x: number; z: number; duration: number }
  /** A car was resprayed at a Pay 'n' Spray; `cleared`: it lost the police too. */
  | { type: 'respray'; x: number; z: number; cleared: boolean }
  /**
   * A car took off from a ramp at (x, z) at `speed` m/s; `airtime` is the
   * flight time to expect (s). involvesPlayer: it's the player's car.
   */
  | { type: 'jump'; x: number; z: number; speed: number; airtime: number; involvesPlayer: boolean }
  /** A car came down at (x, z) at `impact` m/s (vertical). */
  | { type: 'land'; x: number; z: number; impact: number; involvesPlayer: boolean }
  /** The player landed a jump worth a STUNT award (see systems/stunts.ts). */
  | { type: 'stunt'; x: number; z: number; airtime: number; distance: number; spin: number; points: number; label: string }
  /** The player's nitro lit (on) or went out (off), at (x, z). */
  | { type: 'boost'; on: boolean; x: number; z: number }
  /**
   * A gang hangout's boombox (`id`: the hangout's) at (x, z) started or
   * stopped: it plays while the crew stands about calm. `cut`: stopped by
   * trouble (the crew turned on the player or got knocked about), not just
   * gone with the crew.
   */
  | { type: 'boombox'; id: string; x: number; z: number; on: boolean; cut?: boolean }
  /**
   * Something happened in the city's own life at (x, z) (game/cityLife.ts):
   * see StreetWhat. Nothing to do with the player's heat or score.
   */
  | { type: 'street'; what: StreetWhat; x: number; z: number }
  /**
   * Named mayhem (game/stamps.ts): a stamp across the screen for the
   * player's own big moment, at the player's (x, z). One at a time, at most
   * one every few seconds (systems/stamps.ts).
   */
  | { type: 'stamp'; id: StampId; x: number; z: number }
  /**
   * The player's service-vehicle tool (game/scenes/serviceTools.ts) at
   * (x, z): see ToolWhat. A delivery carries the car's `condition` (health
   * share 0..1) and `wrecked`; serviceMode pays for it and for `fireOut`.
   */
  | { type: 'tool'; tool: ToolKind; what: ToolWhat; x: number; z: number; condition?: number; wrecked?: boolean }
  /**
   * The police scanner said a line (game/scanner.ts, V2-11): about a street
   * incident at (x, z), or about the player while wanted. `hold`: seconds
   * the subtitle stays up.
   */
  | { type: 'scanner'; kind: ScannerTopic; text: string; priority: ScannerPriority; x: number; z: number; hold: number }
  /**
   * Someone in the story says something mid-job (a passenger talking, a
   * 'say' action): `who` the speaker's label, as on the call card. Shown on
   * the scanner's subtitle for `hold` seconds; the dispatcher waits for it.
   */
  | { type: 'voice'; who: string; text: string; hold: number }
  /**
   * A link in a chain one thing set off in the city (systems/mess.ts): an
   * adopted crash, its patrol and tow; shots, an alarm, the call, the patrol.
   * `root`: who started it; `depth`: links from the root (the root itself
   * 1, capped at DOMINO_CAP); `what`: the link (the scene's clock kind, or
   * 'crash' / 'shots' / 'call' / 'patrol'). Pays DOMINO ×depth from 2 when
   * the root is the player.
   */
  | { type: 'domino'; root: DominoRoot; depth: number; what: string; x: number; z: number }
  /** The game was paused or resumed (menu, app switch, lost graphics context). */
  | { type: 'pause'; paused: boolean }
  /**
   * Something worth a cheer was won at (x, z): a story mission passed, a
   * Chaos Run with a medal. Whoever is on foot there (the player, the story
   * characters) cheers.
   */
  | { type: 'celebrate'; x: number; z: number }
  /**
   * A race or a Chaos Run ended (finished or failed), for the play log.
   * time: the race time or the run's elapsed seconds; end: 'finish', the
   * Chaos Run's ChaosEnd ('time' / 'wasted' / 'busted'), or the race's fail
   * reason ('WASTED', 'TOO SLOW', ...).
   */
  | {
      type: 'activityEnd';
      kind: 'race' | 'chaosRun';
      id: string;
      time: number;
      medal: 'bronze' | 'silver' | 'gold' | null;
      end: string;
      /** Race: the dev (par) time, s. */
      dev?: number;
      /** Chaos Run: the final score. */
      score?: number;
      /** Chaos Run: seconds of bonus time earned. */
      bonusTime?: number;
    };

/**
 * The city's everyday happenings (`street` events, game/cityLife.ts). The
 * base emits 'ambulance' (one called), 'patientLoaded' and 'weaponDrop'
 * (an armed person knocked out let go of their gun). The rest are
 * reserved for the scenes built on the base, so each can emit its own
 * without touching this file: fires and fire trucks, police chases, street
 * races, the ice cream van, buses, tow trucks, scuffles. Add a member here
 * only for something none of these covers (GameAudio.onStreet's switch
 * has a default, so it keeps compiling).
 */
export type StreetWhat =
  // The base.
  | 'ambulance'
  | 'patientLoaded'
  | 'weaponDrop'
  // Reserved: fires and the fire truck (called, hose on, out).
  | 'fire'
  | 'fireTruck'
  | 'hose'
  | 'fireOut'
  // A parked car's alarm: one cycle of its siren (repeated while it sounds).
  | 'alarm'
  // Reserved: police chases (started, the suspect on foot, cuffed, taken down).
  | 'chase'
  | 'suspectRuns'
  | 'arrest'
  | 'suspectDown'
  // Reserved: street races (started, won).
  | 'race'
  | 'raceWon'
  // Reserved: the ice cream van (open, one served), a bus at a stop, a car hooked by a tow truck, a scuffle.
  | 'iceCream'
  | 'iceCreamServed'
  | 'busStop'
  | 'tow'
  | 'fight'
  // Atmosphere: a stray dog barking (chasing a runner) or yelping (hit, scared off), a gang turf flare-up.
  | 'bark'
  | 'yelp'
  | 'turfWar'
  // People (scenes/buskers.ts, muggings.ts, witnesses.ts): a busker sets up, a bag snatched, handed back, a crime called in.
  | 'busker'
  | 'mugging'
  | 'bagReturned'
  | 'witnessCall'
  // Traffic: two cars collided on their own, a truck double-parked in the lane.
  | 'accident'
  | 'doublePark'
  // The player in a police chase (scenes/chases.ts): took the getaway and its cops, stopped it by a patrol, floored a suspect.
  | 'takeTheHeat'
  | 'citizensArrest'
  | 'haveAGo'
  // Incidents (V2): the cash van's guard out, its cash spilled; chucking-out time at the kebab shop; a funeral's
  // bell; a hydrant gushing (repeated while it goes); a conga's chant (repeated); a film's ACTION and its staged blast.
  | 'cashRun'
  | 'cashSpill'
  | 'kebab'
  | 'funeral'
  | 'hydrant'
  | 'conga'
  | 'action'
  | 'pyro'
  // Your mess (V2-10): a passer-by's call about the player's gunfire got through; a patrol's on its way.
  | 'shotsFired'
  // Gatecrashing (V2-12): the player joined a street race, won it (RACE CRASHER), drove off in an ice cream van from its queue.
  | 'raceJoin'
  | 'raceCrasher'
  | 'vanNicked'
  // The player's air horn (W3-B) went off in someone's face: a noise complaint for the scanner.
  | 'noise'
  // The player's stinger (W3-B) burst a police car's tyres.
  | 'spiked'
  // A PIT (systems/pit.ts): the player spun out a police car; a police car spun out the player.
  | 'pit'
  | 'pitted'
  // The player's smoke grenade (W3-B) started pouring: the scanner's smoke report.
  | 'smoke'
  // City drivers (scenes/roadRage.ts, breakdowns.ts): a driver in a temper on someone's bumper; a car broken down in the lane.
  | 'roadRage'
  | 'breakdown'
  // Passers-by (scenes/chats.ts, jaywalkers.ts, walkers.ts, reactions.ts): an OI! (bumped, a fist shaken at a car),
  // raised voices in an argument, a hand slapped on a bonnet, someone on their phone walking into something, a photo snapped.
  | 'shout'
  | 'argue'
  | 'slap'
  | 'bump'
  | 'photo'
  // City events (scenes/shoplifters.ts, dogWalkers.ts, deliveries.ts): a shoplifter out of the door, the goods handed
  // back; a dog off its lead, caught by the player, brought home by them; a delivery rider at a stop, knocked off (the
  // food everywhere), their moped taken by the player (the order's theirs), the player's order delivered.
  | 'shoplift'
  | 'goodsReturned'
  | 'dogLoose'
  | 'dogCaught'
  | 'dogHome'
  | 'delivery'
  | 'dinnerSpill'
  | 'deliveryTaken'
  | 'delivered'
  // Street scenes (W3-C: scenes/quietMarch.ts, roadCrews.ts, binDay.ts, parcelVans.ts): the march's chant (repeated),
  // its jeer at the player's horn (and the face-off), scattering from a car; a lane closed by roadworks, its cones
  // knocked flying; the bin lorry on its round, a bin tipped into it; a parcel left at a door, one nicked off a step.
  | 'march'
  | 'jeer'
  | 'scatter'
  | 'roadworks'
  | 'cones'
  | 'binDay'
  | 'binTip'
  | 'parcel'
  | 'parcelNicked';

/**
 * What a borrowed service vehicle's tool did: the hose on, still going (the
 * pump's hiss, repeated), off, a fire it put out; the chime playing (each
 * jingle), a queue anchored where the van parked, let go; a car winched on,
 * dropped, delivered to the docks yard, or nothing in reach; the bin
 * lorry's rubbish tipped across the road.
 */
export type ToolWhat = 'hoseOn' | 'spray' | 'hoseOff' | 'fireOut' | 'chime' | 'queue' | 'release' | 'hook' | 'unhook' | 'deliver' | 'noHook' | 'tip' | 'noTip' | 'skid';

export type GameEventType = GameEvent['type'];
export type EventOf<T extends GameEventType> = Extract<GameEvent, { type: T }>;

type Listener<T extends GameEventType> = (e: EventOf<T>) => void;

export class EventBus {
  /**
   * Listener lists are copy-on-write: (un)subscribing swaps in a new array,
   * so a listener that unsubscribes (or subscribes another) mid-emit can't
   * make the current emit skip or double-run anyone, and emit never allocates.
   */
  private readonly byType = new Map<GameEventType, ReadonlyArray<(e: GameEvent) => void>>();
  private any: ReadonlyArray<(e: GameEvent) => void> = [];

  /** Subscribe to one event type. Returns an unsubscribe function. */
  on<T extends GameEventType>(type: T, fn: Listener<T>): () => void {
    const wrapped = fn as (e: GameEvent) => void;
    this.byType.set(type, [...(this.byType.get(type) ?? []), wrapped]);
    return () => {
      const list = this.byType.get(type);
      if (list) this.byType.set(type, list.filter((f) => f !== wrapped));
    };
  }

  /** Subscribe to every event. Returns an unsubscribe function. */
  onAny(fn: (e: GameEvent) => void): () => void {
    this.any = [...this.any, fn];
    return () => {
      this.any = this.any.filter((f) => f !== fn);
    };
  }

  emit(e: GameEvent): void {
    const list = this.byType.get(e.type);
    if (list) for (const fn of list) fn(e);
    for (const fn of this.any) fn(e);
  }

  /** Drop every listener (tests). */
  clear(): void {
    this.byType.clear();
    this.any = [];
  }
}

/** The one bus the game uses. */
export const events = new EventBus();

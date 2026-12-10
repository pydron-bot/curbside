import { citySignals, theCity } from './cityWorld';
/**
 * City drivers' scenes: road rage and breakdowns. The pure rules, then each
 * forced on the real city and played out end to end, with heat and the
 * city's life stepped together as main.ts's simulate() does it.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ColorRepresentation } from 'three';
import { EventBus, type GameEvent } from '../src/core/events';
import { VEHICLE_HEALTH, VEHICLE_SPECS, createVehicleState, stepVehicle, type VehicleArchetype, type VehicleControls } from '../src/entities/vehicle';
import { CityLife } from '../src/game/cityLife';
import { Heat } from '../src/game/heat';
import { Player } from '../src/game/player';
import { Population, type Vehicle } from '../src/game/population';
import { SceneStarter } from '../src/game/sceneStarter';
import { Tows } from '../src/game/scenes/tows';
import type { CarMesh } from '../src/render/carMesh';
import type { CharacterModel } from '../src/render/characterModel';
import { stepCrowdPed } from '../src/systems/crowd';
import { createDamage } from '../src/systems/damage';
import { CHASE_LOSE, TAIL_GAP, chaseOver, rageOutcome, rageScore, tailWant, type RageOutcome } from '../src/systems/roadRage';
import { KICK_AT, STEAM_FOR, breakdownStyle, driverBeat, steamRate } from '../src/systems/breakdowns';
import { Score } from '../src/systems/score';
import { driverFor, type Obstacle } from '../src/systems/traffic';
import type { DriverTrait } from '../src/systems/driverTraits';
import { type Rect } from '../src/world/city';
import { StaticGrid } from '../src/world/collision';
import { dirHeading, lanePoint } from '../src/world/roads';
import { random } from './helpers';

const DT = 1 / 60;

describe('road rage: the rules', () => {
  const share = (trait: DriverTrait, outcome: RageOutcome) => {
    const rand = random(4);
    let n = 0;
    for (let i = 0; i < 5000; i++) if (rageOutcome(trait, rand()) === outcome) n++;
    return n / 5000;
  };

  it('a hothead or a speeder chases or comes to blows more often than an ordinary driver', () => {
    expect(share('hothead', 'chase') + share('hothead', 'blows')).toBeGreaterThan(0.6);
    expect(share('speeder', 'chase')).toBeGreaterThan(share('normal', 'chase'));
    expect(share('normal', 'argue')).toBeGreaterThan(0.6);
    expect(share('cautious', 'chase')).toBe(0);
  });

  it('picks a hothead before a speeder before anyone else, on screen first; never a Sunday driver', () => {
    expect(rageScore('hothead', false, 0.5)).toBeGreaterThan(rageScore('speeder', false, 0.5));
    expect(rageScore('speeder', false, 0.5)).toBeGreaterThan(rageScore('normal', false, 0.5));
    expect(rageScore('normal', true, 0.5)).toBeGreaterThan(rageScore('normal', false, 0.5));
    expect(rageScore('cautious', true, 0.9)).toBe(0);
  });

  it('sits on the bumper: matches the car ahead at the tail gap, closes in from further, never backwards', () => {
    expect(tailWant(TAIL_GAP, 10)).toBeCloseTo(10);
    expect(tailWant(TAIL_GAP + 3, 10)).toBeGreaterThan(10);
    expect(tailWant(30, 10)).toBeLessThanOrEqual(15);
    expect(tailWant(0.5, 0)).toBe(0);
  });

  it('a chase is given up out of time or left behind', () => {
    expect(chaseOver(5, 14, 20)).toBe(false);
    expect(chaseOver(15, 14, 20)).toBe(true);
    expect(chaseOver(5, 14, CHASE_LOSE + 1)).toBe(true);
  });
});

describe('breakdowns: the rules', () => {
  it('half stop dead, half limp in', () => {
    expect(breakdownStyle(0.2)).toBe('dead');
    expect(breakdownStyle(0.7)).toBe('kerb');
  });

  it('the bonnet steams hard at first, easing off, and stops', () => {
    expect(steamRate(-1)).toBe(0);
    expect(steamRate(2)).toBe(12);
    expect(steamRate(30)).toBeLessThan(steamRate(2));
    expect(steamRate(30)).toBeGreaterThan(0);
    expect(steamRate(STEAM_FOR)).toBe(0);
  });

  it('the driver peers in, waves the traffic round, and a kicker kicks a tyre once', () => {
    expect(driverBeat(1, false)).toBe('bonnet');
    expect(driverBeat(5, false)).toBe('wave');
    expect(driverBeat(KICK_AT + 0.5, true)).toBe('kick');
    expect(driverBeat(KICK_AT + 0.5, false)).not.toBe('kick');
    expect(driverBeat(KICK_AT + 9.5, true)).not.toBe('kick');
  });
});

// --- On the real city ---------------------------------------------------------------

const city = theCity();
const grid = new StaticGrid(city.obstacles);

function world(seed = 3, x = 9.5, z = 40) {
  // The lights from the top of their cycle, whatever ran before.
  citySignals().time = 0;
  const bus = new EventBus();
  const log: GameEvent[] = [];
  bus.onAny((e) => log.push(e));
  const rand = random(seed);
  const vehicles: Vehicle[] = [];
  const makeVehicle = (archetype: VehicleArchetype, paint: ColorRepresentation): Vehicle => {
    const sim = createVehicleState();
    return {
      archetype,
      paint,
      sim,
      prev: { ...sim },
      mesh: { root: { visible: true }, frontWheels: [], siren: false } as unknown as CarMesh,
      ai: null,
      damage: createDamage(VEHICLE_HEALTH[archetype]),
      wreckAge: 0,
      charred: false,
    };
  };
  const model = () =>
    ({ root: { visible: true }, dispose: vi.fn(), setOutfit: vi.fn(), reset: vi.fn(), punch: vi.fn(), shoot: vi.fn(), hail: vi.fn(), cheer: vi.fn() }) as unknown as CharacterModel;
  const population = new Population(vehicles, { createVehicle: makeVehicle, resetVehicle: () => {}, createPedModel: model }, rand);
  const player = new Player(bus, x, z);
  const score = new Score();
  let now = 0;
  const viewInto = (out: Rect) => {
    const p = player.position;
    return Object.assign(out, { minX: p.x - 60, maxX: p.x + 60, minZ: p.z - 40, maxZ: p.z + 40 });
  };
  // eslint-disable-next-line prefer-const
  let starter: SceneStarter;
  const heat = new Heat({
    bus,
    city,
    grid,
    vehicles,
    population,
    player,
    score,
    rand,
    view: () => viewInto({ minX: 0, minZ: 0, maxX: 0, maxZ: 0 }),
    playing: () => true,
    award: () => {},
    ejectDriver: (v) => (v.ai = null),
    npcShoot: () => {},
    repaint: () => {},
  });
  const life = new CityLife({
    bus,
    vehicles,
    population,
    player,
    city,
    signals: { at: () => null },
    rand,
    now: () => now,
    view: viewInto,
    playing: () => true,
    // Nothing starts on its own: the tests force what they're about.
    activity: () => true,
    stars: () => heat.wanted.level,
    opening: () => false,
    keep: () => false,
    avoid: [],
    busStops: [],
    vendors: [],
    trafficScale: () => 1,
    npcShoot: () => {},
    collect: () => false,
    focus: () => player.position,
    follow: (id, fx, fz, cause) => starter.follow(id, fx, fz, cause),
  });
  starter = new SceneStarter({ cityLife: life, population, vehicles, player, grids: [grid], rand, explode: () => {} });

  /** A car driving north in the lane toward node (0, -1), `along` m before it, at `speed`. */
  const car = (along: number, trait: DriverTrait = 'normal', speed = 10, archetype: VehicleArchetype = 'sedan'): Vehicle => {
    const v = population.takeVehicle(archetype, '#888');
    v.police = false;
    const p = lanePoint(0, -1, 0, along);
    Object.assign(v.sim, createVehicleState(p.x, p.z, dirHeading(0)));
    v.sim.vx = Math.sin(v.sim.heading) * speed;
    v.sim.vz = Math.cos(v.sim.heading) * speed;
    Object.assign(v.prev, v.sim);
    v.ai = driverFor(v.sim, rand);
    v.ai.trait = trait;
    return v;
  };
  const obstacles: Obstacle[] = [];
  const hold: VehicleControls = { throttle: 0, steer: 0, handbrake: true };
  function step() {
    obstacles.length = 0;
    for (const v of vehicles) if (v.mesh.root.visible) obstacles.push({ x: v.sim.x, z: v.sim.z, halfWidth: 1, player: v === player.driving, owner: v.sim });
    for (const c of population.crowd) obstacles.push({ x: c.agent.s.x, z: c.agent.s.z, halfWidth: 0.4 });
    for (const v of vehicles) {
      if (!v.mesh.root.visible) continue;
      Object.assign(v.prev, v.sim);
      let c: VehicleControls = hold;
      if (v !== player.driving && !v.damage.wrecked && (v.ai || v.pursuit)) c = (v.scene ? v.scene.drive(v, obstacles, DT) : null) ?? heat.drive(v, obstacles, DT);
      stepVehicle(v.sim, c, VEHICLE_SPECS[v.archetype], DT);
    }
    const target = { x: player.position.x, z: player.position.z, inCar: !!player.driving, alive: true };
    for (const c of population.crowd) stepCrowdPed(c.agent, [], rand, DT, life.targetFor(c) ?? target);
    now += DT;
    citySignals().step(DT);
    heat.step(DT);
    life.step(DT);
    player.step(DT);
  }
  function run(seconds: number, until?: () => boolean): boolean {
    for (let t = 0; t < seconds; t += DT) {
      step();
      if (until?.()) return true;
    }
    return false;
  }
  const street = (what: string) => log.filter((e) => e.type === 'street' && e.what === what).length;
  const horns = () => log.filter((e) => e.type === 'horn').length;
  return { bus, log, heat, life, player, vehicles, population, car, run, street, horns };
}

describe('road rage on the street', () => {
  it('words: tailgating and honking, a brake-check, both out arguing, then back in and away', () => {
    const w = world();
    const a = car2(w);
    expect(w.life.roadRage.force()).toBe(true);
    const r = w.life.roadRage.list[0];
    expect(r.a).toBe(a.a);
    expect(r.b).toBe(a.b);
    r.outcome = 'argue';
    r.argue = 6;
    expect(w.street('roadRage')).toBe(1);
    const seen = new Set<string>();
    const done = w.run(80, () => {
      seen.add(r.phase);
      return w.life.roadRage.list.length === 0;
    });
    expect(done).toBe(true);
    for (const p of ['tailgate', 'brake', 'stopped', 'argue', 'back']) expect(seen, p).toContain(p);
    expect(w.horns()).toBeGreaterThan(2);
    // Both back in and driving as traffic again, their drivers as they were.
    expect(a.a.ai?.trait).toBe('hothead');
    expect(a.b.ai).not.toBeNull();
    expect(a.a.scene ?? null).toBeNull();
    expect(a.b.scene ?? null).toBeNull();
    expect(w.life.people.length).toBe(0);
    expect(w.life.roadRage.ended.argued).toBe(1);
  });

  it('blows: the drivers fight, then calm down and go', () => {
    const w = world(5);
    car2(w);
    expect(w.life.roadRage.force()).toBe(true);
    const r = w.life.roadRage.list[0];
    r.outcome = 'blows';
    r.blows = 2;
    const seen = new Set<string>();
    expect(w.run(90, () => (seen.add(r.phase), w.life.roadRage.list.length === 0))).toBe(true);
    expect(seen).toContain('fight');
    expect(w.street('fight')).toBe(1);
  });

  it('a chase: the one in front flees in a panic, the other after it honking, then gives up and calms down', () => {
    const w = world(7);
    const { a, b } = car2(w);
    expect(w.life.roadRage.force()).toBe(true);
    const r = w.life.roadRage.list[0];
    r.outcome = 'chase';
    expect(w.run(20, () => r.phase === 'chase')).toBe(true);
    expect(b.ai!.mood).toBe('panic');
    expect(a.ai!.mood).toBe('rage');
    expect(w.run(40, () => w.life.roadRage.list.length === 0)).toBe(true);
    expect(w.life.roadRage.ended.chased).toBe(1);
    expect(a.ai!.mood).toBe('calm');
    expect(a.ai!.trait).toBe('hothead');
    expect(a.scene ?? null).toBeNull();
  });

  it('no row without a car close ahead in the same lane', () => {
    const w = world();
    w.car(-50, 'hothead');
    expect(w.life.roadRage.force()).toBe(false);
  });
});

/** A hothead with an ordinary car just ahead in its lane, well clear of the player. */
function car2(w: ReturnType<typeof world>) {
  const a = w.car(-54, 'hothead', 10);
  const b = w.car(-43, 'normal', 10);
  return { a, b };
}

describe('a breakdown on the street', () => {
  it('stops, steams, the driver out at the bonnet, the traffic round it, then a tow takes it', () => {
    const w = world(9);
    const v = w.car(-44, 'normal', 9);
    expect(w.life.breakdowns.force()).toBe(true);
    const b = w.life.breakdowns.list[0];
    expect(b.car).toBe(v);
    expect(w.run(15, () => b.phase === 'wait')).toBe(true);
    expect(w.street('breakdown')).toBe(1);
    expect(v.ai).toBeNull();
    expect(b.driver).not.toBeNull();
    expect(w.life.breakdowns.hazards(v)).toBe(true);
    // The driver goes to the bonnet.
    w.run(4);
    const d = b.driver!.agent.s;
    expect(Math.hypot(d.x - v.sim.x, d.z - v.sim.z)).toBeLessThan(4.5);
    // Then the tow's asked for, and takes it.
    expect(w.run(40, () => b.towed)).toBe(true);
    const tows = w.life.scenes.find((s): s is Tows => s instanceof Tows)!;
    expect(tows.tows.some((t) => t.car === v)).toBe(true);
    expect(w.run(90, () => w.life.breakdowns.list.length === 0)).toBe(true);
    expect(w.life.breakdowns.counts.towed).toBe(1);
    expect(w.life.people.length).toBe(0);
  });

  it('driven off in by the player: theirs, the driver left standing', () => {
    const w = world(9);
    const v = w.car(-44, 'normal', 9);
    expect(w.life.breakdowns.force()).toBe(true);
    const b = w.life.breakdowns.list[0];
    expect(w.run(15, () => b.phase === 'wait')).toBe(true);
    const driver = b.driver!;
    w.player.enter(v);
    w.run(0.5);
    expect(w.life.breakdowns.list.length).toBe(0);
    expect(v.scene ?? null).toBeNull();
    expect(w.population.crowd).toContain(driver);
    expect(driver.agent.scene).toBe(false);
  });
});

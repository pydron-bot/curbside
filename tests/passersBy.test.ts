import { citySignals, theCity } from './cityWorld';
/**
 * The passers-by (docs/systems/city-pedestrians.md): the pure rules
 * (systems/passersBy.ts), then each scene end to end on the real city with
 * the crowd, traffic and the city's life stepped together as main.ts's
 * simulate() does: a chat, an argument (and one coming to blows through
 * the scuffles), a jaywalker crossing and the car that stops for them, the
 * player bumping into someone and driving at someone, a flash car
 * photographed, joggers and people on their phone.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ColorRepresentation } from 'three';
import { EventBus, type GameEvent } from '../src/core/events';
import { VEHICLE_HEALTH, VEHICLE_SPECS, createVehicleState, stepVehicle, type VehicleArchetype, type VehicleControls } from '../src/entities/vehicle';
import { CityLife } from '../src/game/cityLife';
import { Heat } from '../src/game/heat';
import { Player } from '../src/game/player';
import { Population, type CrowdPed, type Vehicle } from '../src/game/population';
import { Arguments, Chats } from '../src/game/scenes/chats';
import { Fights } from '../src/game/scenes/fights';
import { Jaywalkers } from '../src/game/scenes/jaywalkers';
import { Reactions } from '../src/game/scenes/reactions';
import { Joggers, PhoneZombies } from '../src/game/scenes/walkers';
import { LabelBoard } from '../src/game/debugLabels';
import type { CarMesh } from '../src/render/carMesh';
import type { CharacterModel } from '../src/render/characterModel';
import { NPC_SPEC, provoke, resumeWalking, stepCrowdPed } from '../src/systems/crowd';
import { createDamage } from '../src/systems/damage';
import {
  CHAT_GAP,
  JAYWALK_CORNER,
  JOG_PACE,
  NEAR_MISS_GAP,
  PHONE_PACE,
  bumpReaction,
  chatSpot,
  flashCar,
  hardStop,
  jaywalkTarget,
  jogShare,
  meets,
  nearMiss,
  photoSpot,
  planArgument,
  threatIn,
  walkOn,
} from '../src/systems/passersBy';
import { BUMP_SPEED, SHOVE_SPEED, barges } from '../src/systems/streetPeople';
import { Score } from '../src/systems/score';
import { spawnAiAt, type Obstacle } from '../src/systems/traffic';
import { type Rect } from '../src/world/city';
import { StaticGrid } from '../src/world/collision';
import { random, pedOnBlock } from './helpers';

const DT = 1 / 60;

describe('passers-by: the rules', () => {
  it('jog in the morning and the evening, hardly at midday, never in the small hours, few in the rain', () => {
    expect(jogShare(7.5, 0)).toBeGreaterThan(0.15);
    expect(jogShare(18.5, 0)).toBeGreaterThan(0.15);
    expect(jogShare(13, 0)).toBeLessThan(0.05);
    expect(jogShare(13, 0)).toBeGreaterThan(0);
    expect(jogShare(2, 0)).toBe(0);
    expect(jogShare(23, 0)).toBe(0);
    expect(jogShare(7.5, 1)).toBeLessThan(jogShare(7.5, 0) * 0.2);
    // A jogger's pace on the NPC run speed: 3.2–3.8 m/s.
    expect(JOG_PACE[0] * NPC_SPEC.runSpeed).toBeCloseTo(3.2, 1);
    expect(JOG_PACE[1] * NPC_SPEC.runSpeed).toBeCloseTo(3.8, 1);
    expect(PHONE_PACE * NPC_SPEC.walkSpeed).toBeLessThan(0.8);
  });

  it('two walkers meet head on; one overtaking, standing, or far off does not', () => {
    expect(meets(0, 0, 0, 1.3, 0.4, 2.5, 0, -1.2)).toBe(true);
    // Already past each other.
    expect(meets(0, 0, 0, -1.3, 0.4, 2.5, 0, 1.2)).toBe(false);
    // The same way.
    expect(meets(0, 0, 0, 1.3, 0.4, 2.5, 0, 1.1)).toBe(false);
    expect(meets(0, 0, 0, 0, 0.4, 2.5, 0, -1.2)).toBe(false);
    expect(meets(0, 0, 0, 1.3, 0.4, 8, 0, -1.2)).toBe(false);
  });

  it('a pair stands face to face, a third to the side facing them', () => {
    const s = { x: 0, z: 0, heading: 0 };
    const a = { ...chatSpot(5, 5, 1, 0, 0, CHAT_GAP, s) };
    const b = { ...chatSpot(5, 5, 1, 0, 1, CHAT_GAP, s) };
    const c = { ...chatSpot(5, 5, 1, 0, 2, CHAT_GAP, s) };
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeCloseTo(CHAT_GAP);
    // a faces +x (toward b), b faces -x.
    expect(Math.sin(a.heading)).toBeCloseTo(1);
    expect(Math.sin(b.heading)).toBeCloseTo(-1);
    expect(Math.hypot(c.x - 5, c.z - 5)).toBeGreaterThan(0.5);
    expect(Math.atan2(5 - c.x, 5 - c.z)).toBeCloseTo(c.heading);
  });

  it('jaywalks straight over the road mid-block, not near a corner or off the walking line', () => {
    const out = { x: 0, z: 0, nx: 0, nz: 0 };
    // A block loop from (9.5, 9.5) to (54.5, 54.5), 9.5 m in from each road's centreline.
    expect(jaywalkTarget(9.5, 32, 9.5, 9.5, 54.5, 54.5, 9.5, out)).toBe(true);
    expect(out).toEqual({ x: -9.5, z: 32, nx: -1, nz: 0 });
    expect(jaywalkTarget(30, 54.5, 9.5, 9.5, 54.5, 54.5, 9.5, out)).toBe(true);
    expect([out.x, out.z, out.nz]).toEqual([30, 73.5, 1]);
    expect(jaywalkTarget(9.5, 9.5 + JAYWALK_CORNER - 1, 9.5, 9.5, 54.5, 54.5, 9.5, out)).toBe(false);
    // Out in a pedestrian street, not on the line.
    expect(jaywalkTarget(4, 32, 9.5, 9.5, 54.5, 54.5, 9.5, out)).toBe(false);
  });

  it('back on the loop, carries on the way they were going', () => {
    const out = { corner: 0, clockwise: true };
    // On the west edge walking north (-z): to the NW corner, clockwise (W edge runs SW→NW clockwise).
    expect(walkOn(9.5, 32, 0, -1, 9.5, 9.5, 54.5, 54.5, out)).toEqual({ corner: 0, clockwise: true });
    // Walking south there: to the SW corner, the other way round.
    expect(walkOn(9.5, 32, 0, 1, 9.5, 9.5, 54.5, 54.5, out)).toEqual({ corner: 3, clockwise: false });
    // North edge, east: NE, clockwise; south edge, east: SE, anticlockwise.
    expect(walkOn(30, 9.5, 1, 0, 9.5, 9.5, 54.5, 54.5, out)).toEqual({ corner: 1, clockwise: true });
    expect(walkOn(30, 54.5, 1, 0, 9.5, 9.5, 54.5, 54.5, out)).toEqual({ corner: 2, clockwise: false });
  });

  it('sees a car coming at them, not one going away, crawling or in another lane', () => {
    expect(threatIn(0, 0, 0, -20, 0, 10, 1)).toBeCloseTo(2);
    expect(threatIn(0, 0, 0, 20, 0, 10, 1)).toBe(Infinity);
    expect(threatIn(0, 0, 0, -20, 0, 1, 1)).toBe(Infinity);
    expect(threatIn(0, 0, 5, -20, 0, 10, 1)).toBe(Infinity);
    // Crossing east with 10 m to go: a car in the far lane counts, one behind them doesn't.
    expect(threatIn(0, 0, 5, -20, 0, 10, 1, 1, 0, 10)).toBeCloseTo(2);
    expect(threatIn(0, 0, -5, -20, 0, 10, 1, 1, 0, 10)).toBe(Infinity);
  });

  it('a near miss is fast and close but not touching; a hard stop is a fast car stopped right there', () => {
    // Level with them, 1.6 m from the car's middle (0.6 m clear of a 1 m half-width).
    expect(nearMiss(1.6, 0, 0, 0, 0, 12, 2.4, 1)).toBe(true);
    expect(nearMiss(1 + NEAR_MISS_GAP + 0.2, 0, 0, 0, 0, 12, 2.4, 1)).toBe(false);
    expect(nearMiss(1.6, 0, 0, 0, 0, 4, 2.4, 1)).toBe(false);
    expect(nearMiss(1.6, 6, 0, 0, 0, 12, 2.4, 1)).toBe(false);
    expect(hardStop(10, 0.5, 5)).toBe(true);
    expect(hardStop(4, 0.5, 5)).toBe(false);
    expect(hardStop(10, 3, 5)).toBe(false);
    expect(hardStop(10, 0.5, 12)).toBe(false);
  });

  it('a temper shoves back more than the calm; a walk into someone is let go more than a barge', () => {
    const tally = (temper: 'calm' | 'fighter', hard: boolean) => {
      const r = random(5);
      const n = { shove: 0, shout: 0, none: 0 };
      for (let i = 0; i < 2000; i++) n[bumpReaction(r, temper, hard)]++;
      return n;
    };
    const calmSoft = tally('calm', false);
    const calmHard = tally('calm', true);
    const fighter = tally('fighter', false);
    expect(fighter.shove).toBeGreaterThan(calmHard.shove);
    expect(calmHard.shove).toBeGreaterThan(calmSoft.shove);
    expect(calmSoft.none).toBeGreaterThan(calmHard.none);
    expect(fighter.none).toBe(0);
  });

  it('a bump at a walk counts only when asked for; flash cars; photographers face the car', () => {
    expect(barges(0, 0, 0, 2, 0, 0.5)).toBe(false);
    expect(barges(0, 0, 0, 2, 0, 0.5, BUMP_SPEED)).toBe(true);
    expect(barges(0, 0, 0, SHOVE_SPEED + 0.5, 0, 0.5)).toBe(true);
    expect(flashCar('sports') && flashCar('limo') && flashCar('muscle')).toBe(true);
    expect(flashCar('sedan') || flashCar('bus')).toBe(false);
    const s = photoSpot(0, 0, 10, 0, 3, { x: 0, z: 0, heading: 0 });
    expect([s.x, s.z]).toEqual([3, 0]);
    expect(Math.sin(s.heading)).toBeCloseTo(-1);
  });

  it('an argument runs 9–15 s and one in four or so comes to blows', () => {
    const r = random(9);
    const plan = { seconds: 0, blows: 0 };
    let blows = 0;
    for (let i = 0; i < 1000; i++) {
      planArgument(r, false, plan);
      expect(plan.seconds).toBeGreaterThanOrEqual(9);
      expect(plan.seconds).toBeLessThanOrEqual(15);
      if (plan.blows > 0) {
        blows++;
        expect(plan.blows).toBeLessThan(plan.seconds);
      }
    }
    expect(blows / 1000).toBeGreaterThan(0.18);
    expect(blows / 1000).toBeLessThan(0.32);
  });
});

// --- On the real city ----------------------------------------------------------------

const city = theCity();
const grid = new StaticGrid(city.obstacles);
/** Block (8, 8) runs from (0, 0) to (64, 64): its west walking line is x = 9.5, the road x = 0 beside it. */
const WEST = 9.5;

function world(seed = 4, px = 13, pz = 32) {
  // The City's lights from the top of their cycle, stepped with the sim (main.ts).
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
    ({
      root: { visible: true },
      dispose: vi.fn(),
      setOutfit: vi.fn(),
      reset: vi.fn(),
      punch: vi.fn(),
      shoot: vi.fn(),
      hail: vi.fn(),
      cheer: vi.fn(),
      bodyKind: 'ped_a',
    }) as unknown as CharacterModel;
  const population = new Population(vehicles, { createVehicle: makeVehicle, resetVehicle: () => {}, createPedModel: model }, rand);
  const player = new Player(bus, px, pz);
  const score = new Score();
  let now = 0;
  const flags = { activity: true };
  const viewInto = (out: Rect) => {
    const p = player.position;
    return Object.assign(out, { minX: p.x - 26, maxX: p.x + 26, minZ: p.z - 12, maxZ: p.z + 12 });
  };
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
  const posts: Array<{ x: number; z: number }> = [];
  const life = new CityLife({
    bus,
    vehicles,
    population,
    player,
    city,
    signals: citySignals(),
    rand,
    now: () => now,
    view: viewInto,
    playing: () => true,
    // The busy scenes held off (nothing else takes our people), unless a test lifts it.
    activity: () => flags.activity,
    stars: () => 0,
    opening: () => false,
    keep: () => false,
    avoid: [],
    busStops: [],
    vendors: [],
    trafficScale: () => 1,
    npcShoot: () => {},
    collect: () => false,
    focus: () => player.position,
    mood: { hour: 13, rain: 0, nightlife: 0 } as unknown as CityLife['d']['mood'],
    solid: (x, z, r) => posts.some((p) => Math.hypot(p.x - x, p.z - z) < r + 0.2),
  });
  const scene = <T>(k: new (...a: never[]) => T): T => life.scenes.find((s) => s instanceof k) as T;
  // Our scenes only: every other scene's clock pushed far off.
  const ours = ['chat', 'argue', 'jaywalk', 'phone', 'jog', 'react', 'photo', 'fight'];
  for (const k of life.clock.kinds) if (!ours.includes(k)) life.clock.defer(k, 0, 1e9);
  const car = (archetype: VehicleArchetype, x: number, z: number, heading = 0): Vehicle => {
    const v = population.takeVehicle(archetype, '#888');
    v.police = false;
    Object.assign(v.sim, createVehicleState(x, z, heading));
    Object.assign(v.prev, v.sim);
    v.ai = null;
    return v;
  };
  /** A passer-by on block (8, 8)'s west pavement at z, walking north (or south). */
  const ped = (z: number, north = true, temper: 'calm' | 'fighter' = 'calm'): CrowdPed => {
    const a = pedOnBlock(8, 8, 3, 0, rand);
    Object.assign(a.s, { x: WEST, z, vx: 0, vz: north ? -1.2 : 1.2, heading: north ? Math.PI : 0 });
    a.street = true;
    a.temper = temper;
    a.mode = 'walk';
    a.pace = 0.55;
    resumeWalking(a);
    return population.addPed(a);
  };
  const obstacles: Obstacle[] = [];
  const states: Vehicle['sim'][] = [];
  const hold: VehicleControls = { throttle: 0, steer: 0, handbrake: true };
  /** The player's car this step, kinematic: its velocity set by `drive`. */
  let drive: ((s: Vehicle['sim']) => void) | null = null;
  function step() {
    obstacles.length = 0;
    states.length = 0;
    for (const v of vehicles) {
      if (!v.mesh.root.visible) continue;
      obstacles.push({ x: v.sim.x, z: v.sim.z, halfWidth: 1, player: v === player.driving, owner: v.sim });
      states.push(v.sim);
    }
    for (const c of population.crowd) obstacles.push({ x: c.agent.s.x, z: c.agent.s.z, halfWidth: 0.4 });
    for (const v of vehicles) {
      if (!v.mesh.root.visible) continue;
      Object.assign(v.prev, v.sim);
      if (v === player.driving && drive) {
        drive(v.sim);
        v.sim.x += v.sim.vx * DT;
        v.sim.z += v.sim.vz * DT;
        continue;
      }
      let c: VehicleControls = hold;
      if (v !== player.driving && !v.damage.wrecked && v.ai) c = (v.scene ? v.scene.drive(v, obstacles, DT) : null) ?? heat.drive(v, obstacles, DT);
      stepVehicle(v.sim, c, VEHICLE_SPECS[v.archetype], DT);
    }
    const target = { x: player.position.x, z: player.position.z, inCar: !!player.driving, alive: true };
    for (const c of population.crowd) {
      Object.assign(c.prev, c.agent.s);
      stepCrowdPed(c.agent, states, rand, DT, life.targetFor(c) ?? target);
    }
    now += DT;
    citySignals().step(DT);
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
  const due = (kind: string) => life.clock.defer(kind, now, 0);
  const labels = () => {
    const b = new LabelBoard();
    b.begin(player.position.x, player.position.z);
    life.describe(b);
    b.finish();
    return b.list.slice(0, b.count).map((r) => r.text);
  };
  return { bus, log, life, player, population, vehicles, car, ped, run, street, due, scene, flags, posts, labels, setDrive: (f: typeof drive) => (drive = f), now: () => now };
}

describe('passers-by on the street', () => {
  it('two walkers meeting stop face to face, wave, chat, and walk on the way they were going', () => {
    const w = world();
    const a = w.ped(40, true);
    const b = w.ped(34, false);
    const ways = [a.agent.walk?.walk, a.agent.walk?.dir, b.agent.walk?.walk, b.agent.walk?.dir];
    w.due('chat');
    const chats = w.scene(Chats);
    expect(w.run(3, () => chats.chats.length > 0)).toBe(true);
    expect(a.agent.scene && b.agent.scene).toBe(true);
    expect(w.labels()).toContain('CHATTING');
    // Face to face a pace apart, and a wave.
    w.run(2);
    expect(Math.hypot(a.agent.s.x - b.agent.s.x, a.agent.s.z - b.agent.s.z)).toBeCloseTo(CHAT_GAP, 0);
    expect(a.model.hail).toHaveBeenCalled();
    expect(w.run(14, () => chats.chats.length === 0)).toBe(true);
    // Walking on, round the block the way they were going.
    expect(a.agent.scene || b.agent.scene).toBe(false);
    expect([a.agent.mode, a.agent.march, b.agent.mode]).toEqual(['walk', false, 'walk']);
    expect([a.agent.walk?.walk, a.agent.walk?.dir, b.agent.walk?.walk, b.agent.walk?.dir]).toEqual(ways);
  });

  it('someone the player hits mid-argument fights back rather than walking off', () => {
    const w = world(6, 13, 20);
    const a = w.ped(30, true, 'fighter');
    w.ped(31.5, false);
    a.agent.temper = 'fighter';
    w.due('argue');
    const args = w.scene(Arguments);
    expect(w.run(1, () => args.args.length > 0)).toBe(true);
    provoke(a.agent, w.player.ped.x, w.player.ped.z);
    w.run(0.5);
    expect(args.args.length).toBe(0);
    expect(a.agent.mode).toBe('fight');
  });

  it('two passers-by argue (voices raised, onlookers, others giving a berth), then part', () => {
    const w = world(6, 13, 20);
    const a = w.ped(30, true);
    const b = w.ped(31.5, false);
    w.due('argue');
    const args = w.scene(Arguments);
    expect(w.run(1, () => args.args.length > 0)).toBe(true);
    args.args[0].plan.blows = 0;
    args.args[0].plan.seconds = 10;
    expect(w.labels()).toContain('ARGUING');
    expect(w.run(12, () => args.args.length === 0)).toBe(true);
    expect(w.street('argue')).toBeGreaterThanOrEqual(3);
    expect(a.model.hail).toHaveBeenCalled();
    expect([a.agent.scene, b.agent.scene, a.agent.mode, b.agent.mode]).toEqual([false, false, 'walk', 'walk']);
  });

  it('an argument that comes to blows goes to the scuffles', () => {
    const w = world(7, 13, 20);
    const a = w.ped(30, true);
    const b = w.ped(31.5, false);
    w.flags.activity = false;
    w.due('argue');
    w.due('fight');
    const args = w.scene(Arguments);
    const fights = w.scene(Fights);
    expect(w.run(1, () => args.args.length > 0)).toBe(true);
    args.args[0].plan.blows = 1.5;
    expect(w.run(3, () => fights.fights.length > 0)).toBe(true);
    expect(args.args.length).toBe(0);
    expect(fights.fighting(a) && fights.fighting(b)).toBe(true);
    expect(w.street('fight')).toBe(1);
  });

  it('a jaywalker crosses mid-block and walks on along the far pavement', () => {
    const w = world(8);
    const p = w.ped(32, true);
    const jays = w.scene(Jaywalkers);
    expect(jays.force()).toBe(true);
    expect(w.labels().some((l) => l.startsWith('JAYWALK'))).toBe(true);
    expect(w.run(20, () => jays.walkers.length === 0)).toBe(true);
    // Over the road (x = 0) on the far pavement's walking line, walking on.
    expect(p.agent.s.x).toBeCloseTo(-WEST, 0);
    expect([p.agent.mode, p.agent.scene]).toEqual(['walk', false]);
    const z = p.agent.s.z;
    w.run(3);
    expect(Math.abs(p.agent.s.x + WEST)).toBeLessThan(1);
    expect(Math.abs(p.agent.s.z - z)).toBeGreaterThan(2);
  });

  it('traffic sees a jaywalker: a honk, a fist or a slap, and nobody is hit', () => {
    let honks = 0;
    let reacts = 0;
    for (let seed = 10; seed < 16; seed++) {
      const w = world(seed);
      const p = w.ped(32, true);
      const jays = w.scene(Jaywalkers);
      expect(jays.force()).toBe(true);
      // A car coming north up the near lane from the junction behind, toward the junction at (0, 0).
      const at = spawnAiAt(4, 58, Math.PI, random(seed))!;
      const v = w.car('sedan', at.x, at.z, at.heading);
      v.sim.vz = -9;
      v.ai = at.driver;
      w.run(16, () => jays.walkers.length === 0);
      expect(jays.walkers.length).toBe(0);
      expect(p.agent.mode).not.toBe('down');
      const horns = w.log.filter((e) => e.type === 'horn').length;
      expect(horns).toBeLessThanOrEqual(1);
      honks += horns;
      reacts += w.street('slap') + w.street('shout');
    }
    expect(honks).toBeGreaterThan(0);
    expect(reacts).toBeGreaterThan(0);
  }, 20_000);

  it('walk into someone on foot: they stop and shout or shove back (once in a while)', () => {
    const w = world(12, WEST, 36);
    const b = w.ped(33, false, 'fighter');
    b.agent.temper = 'fighter';
    // Reactions are held off with the busy scenes (no shoving in the cold open or a quiet activity).
    w.flags.activity = false;
    w.due('react');
    // The player walks north into them.
    let reacted = false;
    w.run(2, () => {
      w.player.ped.vz = -2.2;
      w.player.ped.z += w.player.ped.vz * DT;
      reacted = w.street('shout') > 0;
      return reacted;
    });
    expect(reacted).toBe(true);
    expect(w.labels().some((l) => l === 'SHOVING BACK' || l === 'SHOUTING (OI!)')).toBe(true);
    // Not again straight away.
    const shouts = w.street('shout');
    w.run(3);
    expect(w.street('shout')).toBe(shouts);
    expect(b.agent.scene).toBe(false);
  });

  it('nobody shoves the player about while the busy scenes are held (a quiet activity, the cold open)', () => {
    const w = world(12, WEST, 36);
    const b = w.ped(33, false, 'fighter');
    b.agent.temper = 'fighter';
    w.due('react');
    w.run(2, () => {
      w.player.ped.vz = -2.2;
      w.player.ped.z += w.player.ped.vz * DT;
      return false;
    });
    expect(w.street('shout')).toBe(0);
  });

  it('leap clear of the player driving at them and shake a fist after the car', () => {
    const w = world(13, 0, 20);
    const p = w.ped(32, true);
    const v = w.car('sports', WEST - 0.5, 14, 0);
    w.player.enter(v);
    w.setDrive((s) => {
      s.vx = 0;
      s.vz = 14;
    });
    w.flags.activity = false;
    w.due('react');
    // Several tries' worth of luck: most do.
    const reacts = w.scene(Reactions);
    w.run(4, () => reacts.acts.length > 0);
    expect(p.agent.mode).not.toBe('down');
    expect(reacts.acts.length === 0 || w.labels().includes('SHAKING FIST')).toBe(true);
    expect(w.street('shout')).toBe(reacts.acts.length > 0 ? 1 : 0);
  });

  it("a passer-by stops to photograph the player's flash car, then walks on", () => {
    const w = world(14, 0, 30);
    const p = w.ped(34, true);
    const v = w.car('sports', 4, 30, 0);
    w.player.lastDriven = v;
    w.due('photo');
    const reacts = w.scene(Reactions);
    expect(w.run(3, () => reacts.snaps.length > 0)).toBe(true);
    expect(w.run(10, () => p.phone === true)).toBe(true);
    expect(w.labels()).toContain('PHOTOGRAPHING');
    expect(w.run(12, () => reacts.snaps.length === 0)).toBe(true);
    expect(w.street('photo')).toBeGreaterThan(0);
    expect([p.agent.scene, p.phone, p.agent.mode]).toEqual([false, false, 'walk']);
    // Driven off: nothing to photograph.
    w.due('photo');
    w.run(3, () => reacts.snaps.length > 0);
    v.sim.vz = 8;
    w.run(0.5);
    expect(reacts.snaps.length).toBe(0);
  });

  it('joggers run the loop at 3.2–3.8 m/s; people on their phone dawdle and walk into posts', () => {
    const w = world(15);
    const j = w.ped(40, true);
    const z = w.ped(20, false);
    expect(w.scene(Joggers).force()).toBe(true);
    expect(w.scene(PhoneZombies).force()).toBe(true);
    w.run(1.5);
    const jogger = j.agent.jog ? j : z;
    const phone = jogger === j ? z : j;
    expect(jogger.agent.jog).toBe(true);
    const sp = Math.hypot(jogger.agent.s.vx, jogger.agent.s.vz);
    expect(sp).toBeGreaterThan(3.1);
    expect(sp).toBeLessThan(3.9);
    expect(phone.phone).toBe(true);
    expect(Math.hypot(phone.agent.s.vx, phone.agent.s.vz)).toBeLessThan(0.8);
    expect(w.labels()).toEqual(expect.arrayContaining(['JOGGING', 'ON PHONE']));
    // A post just ahead of them: oops.
    const s = phone.agent.s;
    w.posts.push({ x: s.x + Math.sign(s.vx) * 0.3, z: s.z + Math.sign(s.vz) * 0.6 });
    w.due('phone');
    expect(w.run(2, () => w.street('bump') > 0)).toBe(true);
    expect(phone.phone).toBe(false);
    expect(w.labels()).toContain('OOPS (walked into it)');
    w.run(3);
    expect([phone.agent.scene, phone.phone, phone.agent.mode]).toEqual([false, true, 'walk']);
  });
});

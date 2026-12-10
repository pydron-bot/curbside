import { citySignals, theCity } from './cityWorld';
/**
 * The townsfolk acting on what they think of the player
 * (docs/systems/npc-actions.md): the pure rules (systems/npcActs.ts), then
 * each scene end to end on the real city, stepped as main.ts's simulate()
 * does: dragged out of the car by a road-rager and by someone with a
 * grudge (and getting away), a hand up, a tip-off, a grass, the car kicked
 * in, family wading in, a pickpocket caught, a fan keeping quiet, a wave,
 * cheers and tuts, a gift, a tow call and payback, and (wanted) a foe
 * pointing the player out and a fan sending the police the wrong way.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ColorRepresentation } from 'three';
import { EventBus, type GameEvent } from '../src/core/events';
import { VEHICLE_HEALTH, VEHICLE_SPECS, createVehicleState, stepVehicle, type VehicleArchetype, type VehicleControls } from '../src/entities/vehicle';
import { CityLife } from '../src/game/cityLife';
import { Heat } from '../src/game/heat';
import { Player } from '../src/game/player';
import { Population, type CrowdPed, type Vehicle } from '../src/game/population';
import type { Townsfolk } from '../src/game/townsfolk';
import type { Mood } from '../src/game/islanderMemory';
import type { Temper } from '../src/game/islanders';
import type { BarkCue } from '../src/game/barkTypes';
import type { CarMesh } from '../src/render/carMesh';
import type { CharacterModel } from '../src/render/characterModel';
import { hurtPed, stepCrowdPed } from '../src/systems/crowd';
import { createDamage } from '../src/systems/damage';
import { createPursuit } from '../src/systems/pursuit';
import { driverFor, type Obstacle } from '../src/systems/traffic';
import {
  DRAG_RELIEF,
  HELP_UP_IN,
  PAYBACK_FIGHT,
  TOW_CALL,
  VANDAL_DAMAGE,
  VANDAL_KICKS,
  dragOutcome,
  callsTow,
  giftAmount,
  gives,
  grasses,
  grudgeDragChance,
  helpChance,
  joinsFight,
  keepsQuiet,
  misleads,
  paysBack,
  pointsOut,
  pickpocketTake,
  rageGoesForDoor,
  rageOdds,
  stuntReaction,
  vandal,
  warns,
  waveChance,
} from '../src/systems/npcActs';
import { type Rect } from '../src/world/city';
import { StaticGrid } from '../src/world/collision';
import { random, pedOnBlock } from './helpers';

const DT = 1 / 60;

describe('npc actions: the rules', () => {
  it('rolls steal, fight or shout from the odds; no stealing what can\'t be taken', () => {
    const odds = [0.3, 0.4] as const;
    expect(dragOutcome(odds, true, () => 0.1)).toBe('steal');
    expect(dragOutcome(odds, false, () => 0.1)).toBe('fight');
    expect(dragOutcome(odds, true, () => 0.5)).toBe('fight');
    expect(dragOutcome(odds, true, () => 0.8)).toBe('shout');
    // Hotheads fight more than the cautious, and steal more.
    expect(rageOdds('hothead')[1]).toBeGreaterThan(rageOdds('cautious')[1]);
    expect(rageOdds('hothead')[0]).toBeGreaterThan(rageOdds('cautious')[0]);
  });

  it('hotheads go for the door far more than the cautious', () => {
    const rand = random(3);
    let hot = 0;
    let calm = 0;
    for (let i = 0; i < 2000; i++) {
      if (rageGoesForDoor('hothead', rand)) hot++;
      if (rageGoesForDoor('cautious', rand)) calm++;
    }
    expect(hot / 2000).toBeGreaterThan(0.8);
    expect(calm / 2000).toBeLessThan(0.25);
  });

  it('only the hostile and the cold hold a grudge worth acting on; nobody nervous; strangers never', () => {
    expect(grudgeDragChance('hostile', 'grumpy')).toBeGreaterThan(grudgeDragChance('cold', 'grumpy'));
    expect(grudgeDragChance('cold', 'grumpy')).toBeGreaterThan(0);
    expect(grudgeDragChance('hostile', 'nervous')).toBe(0);
    for (const m of ['neutral', 'warm', 'fan'] as const) expect(grudgeDragChance(m, 'grumpy')).toBe(0);
    expect(grudgeDragChance(null, null)).toBe(0);
  });

  it('friends help, warn and keep quiet; foes grass and kick the car in; family wades in unless fond', () => {
    expect(helpChance('fan', 'grumpy')).toBe(1);
    expect(helpChance('warm', 'nervous')).toBe(1);
    expect(helpChance('cold', 'friendly')).toBe(0);
    expect(helpChance('neutral', 'friendly')).toBeGreaterThan(helpChance('neutral', 'chatty'));
    expect(helpChance('neutral', 'grumpy')).toBe(0);
    expect(warns('fan') && warns('warm') && !warns('neutral')).toBe(true);
    expect(keepsQuiet('fan') && !keepsQuiet('cold') && !keepsQuiet(null)).toBe(true);
    expect(grasses('hostile', 'grumpy')).toBe(true);
    expect(grasses('hostile', 'nervous')).toBe(false);
    expect(grasses('cold', 'grumpy')).toBe(false);
    expect(vandal('hostile', 'friendly')).toBe(true);
    expect(vandal('cold', 'grumpy')).toBe(true);
    expect(vandal('cold', 'laidback')).toBe(false);
    expect(joinsFight('neutral', 'grumpy')).toBe(true);
    expect(joinsFight('fan', 'grumpy')).toBe(false);
    expect(joinsFight('hostile', 'nervous')).toBe(false);
    expect(joinsFight(null, null)).toBe(false);
  });

  it('fans wave, cheer and give; the cold phone a tow; the hostile they put in hospital come back for more', () => {
    expect(waveChance('fan')).toBeGreaterThan(waveChance('warm'));
    expect(waveChance('neutral')).toBe(0);
    expect(stuntReaction('fan', 'grumpy', () => 0.5)).toBe('cheer');
    expect(stuntReaction('hostile', 'chatty', () => 0.5)).toBe('tut');
    expect(stuntReaction('neutral', 'chatty', () => 0.3)).toBe('cheer');
    expect(stuntReaction('neutral', 'grumpy', () => 0.3)).toBe('tut');
    expect(stuntReaction(null, null, () => 0)).toBeNull();
    expect(gives('fan') && !gives('warm') && !gives(null)).toBe(true);
    for (const r of [0, 0.3, 0.99]) {
      const n = giftAmount(() => r);
      expect(n % 5 === 0 && n >= 10 && n <= 40).toBe(true);
    }
    expect(callsTow('cold', 'nervous')).toBe(true);
    expect(callsTow('cold', 'grumpy')).toBe(false); // kicks it in
    expect(callsTow('hostile', 'friendly')).toBe(false); // kicks it in
    expect(callsTow('neutral', 'nervous')).toBe(false);
    expect(paysBack('hostile', 'grumpy') && paysBack('hostile', 'laidback')).toBe(true);
    expect(paysBack('hostile', 'friendly') || paysBack('hostile', 'nervous') || paysBack('cold', 'grumpy')).toBe(false);
    expect(pointsOut('hostile') && pointsOut('cold') && !pointsOut('neutral') && !pointsOut(null)).toBe(true);
    expect(misleads('fan') && misleads('warm') && !misleads('neutral') && !misleads('hostile')).toBe(true);
  });

  it('a pickpocket lifts $15–$80, a quarter at most, nothing from the nearly skint', () => {
    expect(pickpocketTake(10, () => 0.5)).toBe(0);
    expect(pickpocketTake(40, () => 0.99)).toBe(15);
    expect(pickpocketTake(10_000, () => 0.999)).toBe(80);
    expect(pickpocketTake(10_000, () => 0)).toBe(15);
    expect(pickpocketTake(200, () => 0.999)).toBeLessThanOrEqual(50);
  });
});

// --- On the street ------------------------------------------------------------------------

const city = theCity();
const grid = new StaticGrid(city.obstacles);
/** Block (8, 8)'s west walking line (the road x = 0 beside it). */
const WEST = 9.5;

function world(seed = 5) {
  const bus = new EventBus();
  const log: GameEvent[] = [];
  bus.onAny((e) => log.push(e));
  const seeded = random(seed);
  /** A fixed roll for every rand() (the odds' outcomes), or null for the seeded ones. */
  let fixed: number | null = null;
  const rand = () => fixed ?? seeded();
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
    ({ root: { visible: true }, dispose: vi.fn(), setOutfit: vi.fn(), reset: vi.fn(), punch: vi.fn(), shoot: vi.fn(), hail: vi.fn(), cheer: vi.fn(), bodyKind: 'ped_a' }) as unknown as CharacterModel;
  const population = new Population(vehicles, { createVehicle: makeVehicle, resetVehicle: () => {}, createPedModel: model }, rand);
  const player = new Player(bus, 13, 32);
  let now = 0;
  const flags = { stars: 0, cash: 200, seen: false };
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
    score: { award: () => 0 } as never,
    rand,
    view: () => viewInto({ minX: 0, minZ: 0, maxX: 0, maxZ: 0 }),
    playing: () => true,
    award: () => {},
    ejectDriver: (v) => (v.ai = null),
    npcShoot: () => {},
    repaint: () => {},
  });
  // The townsfolk: a mood, a temper and flags per person; one family.
  const moods = new Map<CrowdPed, Mood>();
  const tempers = new Map<CrowdPed, Temper>();
  const flagged = new Set<CrowdPed>();
  const family: CrowdPed[] = [];
  const said: Array<{ c: CrowdPed; cue: BarkCue }> = [];
  const felt: number[] = [];
  const folk: Townsfolk = {
    mood: (c) => (c.islander === undefined ? null : (moods.get(c) ?? 'neutral')),
    temper: (c) => (c.islander === undefined ? null : (tempers.get(c) ?? 'grumpy')),
    has: (c) => flagged.has(c),
    related: (a, b) => a !== b && family.includes(a) && family.includes(b),
    say: (c, cue) => {
      if (c.islander === undefined) return false;
      said.push({ c, cue });
      return true;
    },
    feel: (_c, d) => void felt.push(d),
    placeOf: () => null,
  };
  const calls: string[] = [];
  let pointed = 0;
  const misled: Array<{ x: number; z: number }> = [];
  const rewards: number[] = [];
  const spent: number[] = [];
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
    activity: () => false,
    stars: () => flags.stars,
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
    callIn: (crime) => void calls.push(crime),
    pointedOut: () => flags.stars > 0 && ++pointed > 0,
    misdirect: (x, z) => {
      if (flags.stars === 0 || flags.seen) return false;
      misled.push({ x, z });
      return true;
    },
    reward: (cash) => void rewards.push(cash),
    folk,
    cash: () => flags.cash,
    spend: (amount) => {
      if (amount > flags.cash) return false;
      flags.cash -= amount;
      spent.push(amount);
      return true;
    },
  });
  // Every timed scene's clock pushed far off: only what a test starts runs.
  for (const k of life.clock.kinds) life.clock.defer(k, 0, 1e9);
  const car = (archetype: VehicleArchetype, x: number, z: number, heading = 0): Vehicle => {
    const v = population.takeVehicle(archetype, '#888');
    v.police = false;
    Object.assign(v.sim, createVehicleState(x, z, heading));
    Object.assign(v.prev, v.sim);
    v.ai = null;
    return v;
  };
  let nextId = 1;
  /** A townsperson standing on block (8, 8)'s west pavement at z (or (x, z)). */
  const ped = (z: number, mood: Mood = 'neutral', temper: Temper = 'grumpy', x = WEST): CrowdPed => {
    const a = pedOnBlock(8, 8, 3, 0, rand);
    Object.assign(a.s, { x, z, vx: 0, vz: 0, heading: Math.PI });
    a.street = true;
    a.temper = 'calm';
    a.mode = 'walk';
    a.pace = 0;
    const c = population.addPed(a);
    c.islander = nextId++;
    moods.set(c, mood);
    tempers.set(c, temper);
    return c;
  };
  const obstacles: Obstacle[] = [];
  const states: Vehicle['sim'][] = [];
  const hold: VehicleControls = { throttle: 0, steer: 0, handbrake: true };
  let drive: ((s: Vehicle['sim']) => void) | null = null;
  function step() {
    obstacles.length = 0;
    states.length = 0;
    for (const v of vehicles) {
      if (!v.mesh.root.visible) continue;
      obstacles.push({ x: v.sim.x, z: v.sim.z, halfWidth: 1, player: v === player.driving, owner: v.sim });
      states.push(v.sim);
    }
    for (const v of vehicles) {
      if (!v.mesh.root.visible) continue;
      Object.assign(v.prev, v.sim);
      if (v === player.driving) {
        if (drive) drive(v.sim);
        else v.sim.vx = v.sim.vz = 0;
        v.sim.x += v.sim.vx * DT;
        v.sim.z += v.sim.vz * DT;
        continue;
      }
      let c: VehicleControls = hold;
      if (!v.damage.wrecked && (v.ai || v.scene)) c = (v.scene ? v.scene.drive(v, obstacles, DT) : null) ?? heat.drive(v, obstacles, DT);
      stepVehicle(v.sim, c, VEHICLE_SPECS[v.archetype], DT);
    }
    const target = { x: player.position.x, z: player.position.z, inCar: !!player.driving, alive: true };
    for (const c of population.crowd) {
      Object.assign(c.prev, c.agent.s);
      stepCrowdPed(c.agent, states, rand, DT, life.targetFor(c) ?? target);
    }
    now += DT;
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
  const events = <T extends GameEvent['type']>(type: T) => log.filter((e) => e.type === type) as Extract<GameEvent, { type: T }>[];
  return {
    bus,
    life,
    player,
    population,
    vehicles,
    car,
    ped,
    run,
    events,
    flags,
    flagged,
    family,
    said,
    felt,
    calls,
    misled,
    pointed: () => pointed,
    rewards,
    spent,
    roll: (r: number | null) => (fixed = r),
    setDrive: (f: typeof drive) => (drive = f),
  };
}

/** The player at the wheel of a car stood in the road beside the west pavement (door toward it). */
function atTheWheel(w: ReturnType<typeof world>, z = 32): Vehicle {
  const v = w.car('sedan', 3, z, 0);
  expect(w.player.enter(v)).toBe(true);
  return v;
}

/** A heat road-rager close behind the player's car. */
function rager(w: ReturnType<typeof world>, own: Vehicle): Vehicle {
  const r = w.car('sedan', own.sim.x, own.sim.z - 9, 0);
  r.ai = driverFor(r.sim, () => 0.5);
  r.ai.mood = 'rage';
  r.ai.moodTimer = 30;
  r.ai.trait = 'hothead';
  r.pursuit = createPursuit(r.ai, 1, 10, 14, false);
  r.pursuit.mode = 'chase';
  return r;
}

describe('dragged out of the car', () => {
  it('a road-rager pulls up, gets out, hauls the player out and drives off in their car', () => {
    const w = world();
    const own = atTheWheel(w);
    const r = rager(w, own);
    // Every roll low: they go for the door, and they steal.
    w.roll(0.01);
    expect(w.run(10, () => w.events('draggedOut').length > 0)).toBe(true);
    expect(w.player.driving).toBeNull();
    expect(w.player.down).toBe(true);
    expect(w.events('draggedOut')[0].stolen).toBe(true);
    // Theirs left in the road; the player's is traffic now.
    expect(own.ai).not.toBeNull();
    expect(own.scene ?? null).toBeNull();
    expect(r.ai).toBeNull();
    expect(r.towable).toBe(true);
    expect(w.life.draggedOut.ended.stolen).toBe(1);
    expect(w.life.draggedOut.drag).toBeNull();
  });

  it('a rager who squares up fights the player, then goes back to their car and drives on', () => {
    const w = world();
    const own = atTheWheel(w);
    const r = rager(w, own);
    w.roll(0.5);
    expect(w.run(10, () => w.events('draggedOut').length > 0)).toBe(true);
    w.roll(null);
    expect(w.events('draggedOut')[0].stolen).toBe(false);
    const g = w.life.draggedOut.drag!;
    expect(g.who.agent.mode).toBe('fight');
    // Left alone, the fight runs out and they get back in.
    expect(w.run(40, () => w.life.draggedOut.drag === null)).toBe(true);
    expect(r.ai).not.toBeNull();
    expect(r.scene ?? null).toBeNull();
    expect(w.life.present(g.who)).toBe(false);
    expect(w.life.draggedOut.ended.fought).toBe(1);
  });

  it('floor it while they run for the door and they give up', () => {
    const w = world();
    const own = atTheWheel(w);
    rager(w, own);
    w.roll(0.5);
    // Wait for them to be out and running.
    expect(w.run(8, () => w.life.draggedOut.drag?.phase === 'run')).toBe(true);
    w.roll(null);
    w.setDrive((s) => (s.vz = 8));
    w.run(3);
    expect(w.player.driving).toBe(own);
    expect(w.events('draggedOut')).toHaveLength(0);
    expect(w.life.draggedOut.ended.gaveUp).toBe(1);
  });

  it('someone on the pavement with a grudge storms over when the player sits still; feels better after', () => {
    const w = world();
    atTheWheel(w);
    const foe = w.ped(32, 'hostile', 'grumpy');
    // Low rolls: they come; 0.5 squares up (grumpy: steal .12, fight .6).
    w.roll(0.5);
    expect(w.run(12, () => w.events('draggedOut').length > 0)).toBe(true);
    w.roll(null);
    expect(w.player.driving).toBeNull();
    expect(w.said.some((s) => s.c === foe && s.cue === 'dragOut')).toBe(true);
    expect(w.felt).toContain(DRAG_RELIEF);
    expect(foe.agent.mode).toBe('fight');
  });

  it('nobody friendly comes for the door, and nobody while the player is wanted', () => {
    const w = world();
    atTheWheel(w);
    w.ped(32, 'warm', 'grumpy');
    w.ped(34, 'neutral', 'grumpy');
    w.roll(0.01);
    w.run(6);
    expect(w.events('draggedOut')).toHaveLength(0);
    const v = world();
    atTheWheel(v);
    v.ped(32, 'hostile', 'grumpy');
    v.flags.stars = 1;
    v.roll(0.01);
    v.run(6);
    expect(v.events('draggedOut')).toHaveLength(0);
  });
});

describe('the townsfolk, good and bad', () => {
  it('knocked down, a fan runs over and gives the player a hand up', () => {
    const w = world();
    const fan = w.ped(26, 'fan', 'grumpy');
    w.player.hurt(40);
    const before = w.player.health;
    w.player.knockDown(13, 30, 0, 5, 'punch', false);
    expect(w.run(8, () => w.life.folkActs.done.helped > 0)).toBe(true);
    expect(w.player.stunned).toBeLessThanOrEqual(HELP_UP_IN);
    expect(w.player.health).toBeGreaterThan(before);
    expect(w.said.some((s) => s.c === fan && s.cue === 'helpUp')).toBe(true);
  });

  it('wanted, a friend tips the player off about a police car coming out of view', () => {
    const w = world();
    w.ped(30, 'warm', 'chatty');
    const cop = w.car('police', 13, 32 + 60);
    cop.police = true;
    w.flags.stars = 2;
    expect(w.run(2, () => w.events('tipOff').length > 0)).toBe(true);
    const e = w.events('tipOff')[0];
    expect([e.x, e.z]).toEqual([cop.sim.x, cop.sim.z]);
    expect(w.said.some((s) => s.cue === 'warnCops')).toBe(true);
  });

  it('someone the player hurt sees them and phones the police; knock them down first and the call never comes', () => {
    const w = world();
    // Friendly (a grumpy one would come for them: payback).
    const foe = w.ped(26, 'hostile', 'friendly');
    w.flagged.add(foe);
    w.roll(0.1);
    expect(w.run(10, () => w.calls.length > 0)).toBe(true);
    expect(w.calls).toEqual(['assault']);
    expect(w.said.some((s) => s.c === foe && s.cue === 'snitch')).toBe(true);

    const v = world();
    const foe2 = v.ped(26, 'hostile', 'friendly');
    v.flagged.add(foe2);
    v.roll(0.1);
    expect(v.run(2, () => v.life.folkActs.doing.length > 0)).toBe(true);
    v.roll(null);
    hurtPed(foe2.agent, 200, 13, 32, 4);
    v.run(8);
    expect(v.calls).toHaveLength(0);
  });

  it('nobody grasses on what never happened to them', () => {
    const w = world();
    w.ped(26, 'hostile', 'grumpy');
    w.roll(0.1);
    w.run(6);
    expect(w.calls).toHaveLength(0);
  });

  it('the player\'s car left parked: someone hostile kicks it in', () => {
    const w = world();
    const v = atTheWheel(w);
    w.player.exit();
    Object.assign(w.player.ped, { x: 13, z: 60 });
    const health = v.damage.health;
    w.ped(28, 'hostile', 'friendly');
    w.roll(0.1);
    expect(w.run(14, () => w.life.folkActs.doing.length === 0 && w.life.folkActs.done.kicked > 0)).toBe(true);
    expect(health - v.damage.health).toBeCloseTo(VANDAL_KICKS * VANDAL_DAMAGE);
    expect(w.said.some((s) => s.cue === 'vandal')).toBe(true);
  });

  it('knock someone down and their family nearby wades in', () => {
    const w = world();
    const victim = w.ped(30);
    const brother = w.ped(36, 'neutral', 'grumpy');
    const stranger = w.ped(38, 'neutral', 'grumpy');
    const fond = w.ped(40, 'fan', 'grumpy');
    w.family.push(victim, brother, fond);
    hurtPed(victim.agent, 200, 13, 30, 4);
    w.bus.emit({ type: 'pedDown', x: victim.agent.s.x, z: victim.agent.s.z, cause: 'punch', byPlayer: true });
    expect(brother.agent.mode).toBe('fight');
    expect(stranger.agent.mode).toBe('walk');
    expect(fond.agent.mode).toBe('walk');
    expect(w.said.some((s) => s.c === brother && s.cue === 'joinFight')).toBe(true);
  });

  it('a pickpocket lifts some cash and runs; floor them and it comes back', () => {
    const w = world();
    w.ped(20, 'neutral', 'grumpy');
    w.ped(36, 'neutral', 'chatty');
    const pp = w.life.pickpockets;
    expect(pp.force()).toBe(true);
    expect(w.run(20, () => pp.lift?.phase === 'run')).toBe(true);
    const taken = w.spent[0];
    expect(taken).toBeGreaterThanOrEqual(15);
    expect(w.flags.cash).toBe(200 - taken);
    expect(w.events('pickpocketed')[0]).toMatchObject({ amount: taken, back: false });
    const thief = pp.lift!.thief;
    w.run(0.5);
    hurtPed(thief.agent, 200, w.player.ped.x, w.player.ped.z, 4);
    w.bus.emit({ type: 'pedDown', x: thief.agent.s.x, z: thief.agent.s.z, cause: 'punch', byPlayer: true });
    w.run(0.2);
    expect(w.rewards).toEqual([taken]);
    expect(w.events('pickpocketed')[1]).toMatchObject({ amount: taken, back: true });
    expect(pp.lift).toBeNull();
    // Taking a thief down is nobody's crime.
    expect(w.life.witnesses.report('assault', thief.agent.s.x, thief.agent.s.z)).toBe(true);
  });

  it('a fan who saw the player knock someone down looks the other way', () => {
    const w = world();
    // Facing the spot (south of them).
    const fan = w.ped(26, 'fan', 'grumpy', 13);
    fan.agent.s.heading = 0;
    expect(w.life.witnesses.report('assault', 13, 30)).toBe(true);
    expect(w.life.witnesses.phones).toHaveLength(0);
    // Someone neutral beside them does call.
    const other = w.ped(25, 'neutral', 'grumpy', 13.6);
    other.agent.s.heading = 0;
    expect(w.life.witnesses.report('assault', 13, 30)).toBe(true);
    expect(w.life.witnesses.phones.map((p) => p.ped)).toEqual([other]);
  });

  it('someone fond of the player stops and waves as they walk by', () => {
    const w = world();
    // Warm, not a fan (a fan would come over with a gift first).
    const fan = w.ped(30, 'warm', 'chatty');
    w.roll(0.1);
    expect(w.run(2, () => w.life.folkActs.done.waved > 0)).toBe(true);
    expect(fan.model.hail).toHaveBeenCalled();
    expect(w.said.some((s) => s.c === fan && s.cue === 'wave')).toBe(true);
    // Let go once the wave's done.
    w.run(2.5);
    expect(fan.agent.scene).toBeFalsy();
  });

  it('land a stunt and a fan cheers while a foe tuts', () => {
    const w = world();
    const fan = w.ped(20, 'fan', 'grumpy');
    const foe = w.ped(24, 'hostile', 'chatty');
    w.roll(0.5);
    w.bus.emit({ type: 'stunt', x: 13, z: 30, airtime: 1.2, distance: 20, spin: 0, points: 500, label: 'BIG AIR' });
    expect(w.said.some((s) => s.c === fan && s.cue === 'cheer')).toBe(true);
    expect(w.said.some((s) => s.c === foe && s.cue === 'tut')).toBe(true);
    expect(fan.model.hail).toHaveBeenCalled();
  });

  it('a fan walks up and presses a little cash on the player', () => {
    const w = world();
    const fan = w.ped(24, 'fan', 'friendly');
    w.roll(0.1);
    expect(w.run(10, () => w.life.folkActs.done.gifted > 0)).toBe(true);
    expect(w.rewards).toEqual([giftAmount(() => 0.1)]);
    expect(w.said.some((s) => s.c === fan && s.cue === 'gift')).toBe(true);
  });

  it('the player\'s car left parked: someone cold phones for a tow truck', () => {
    const w = world();
    const v = atTheWheel(w);
    w.player.exit();
    Object.assign(w.player.ped, { x: 13, z: 60 });
    const caller = w.ped(28, 'cold', 'nervous');
    w.roll(0.1);
    expect(w.run(2, () => w.life.folkActs.doing.some((g) => g.act === 'tow'))).toBe(true);
    expect(caller.phone).toBe(true);
    expect(w.said.some((s) => s.c === caller && s.cue === 'towCall')).toBe(true);
    w.roll(null);
    expect(w.run(TOW_CALL + 1, () => w.life.folkActs.done.towCalled > 0)).toBe(true);
    expect(w.life.tows.tows.map((t) => t.car)).toEqual([v]);
  });

  it('someone the player put in hospital comes for them, and family piles in', () => {
    const w = world();
    const foe = w.ped(24, 'hostile', 'grumpy');
    const sister = w.ped(20, 'neutral', 'chatty');
    w.flagged.add(foe);
    w.family.push(foe, sister);
    w.roll(0.1);
    expect(w.run(2, () => w.life.folkActs.doing.some((g) => g.act === 'payback'))).toBe(true);
    expect(w.said.some((s) => s.c === foe && s.cue === 'payback')).toBe(true);
    w.roll(null);
    expect(w.run(12, () => w.life.folkActs.done.paidBack > 0)).toBe(true);
    expect(foe.agent.mode).toBe('fight');
    expect(foe.agent.timer).toBeLessThanOrEqual(PAYBACK_FIGHT);
    expect(sister.agent.mode).toBe('fight');
    // Not a word to the police: they settle it themselves.
    expect(w.calls).toHaveLength(0);
  });

  it('wanted, with a police car about, a foe shouts the player out', () => {
    const w = world();
    const foe = w.ped(28, 'cold', 'nervous');
    const cop = w.car('police', 3, 80);
    cop.police = true;
    w.roll(0.1);
    w.run(1.5);
    // Not wanted: nothing to point out.
    expect(w.pointed()).toBe(0);
    w.flags.stars = 1;
    expect(w.run(2, () => w.pointed() > 0)).toBe(true);
    expect(w.said.some((s) => s.c === foe && s.cue === 'pointOut')).toBe(true);
    expect(w.life.folkActs.done.pointed).toBe(1);
  });

  it('wanted, a fan by a police car sends it off the other way, unless the police can see the player', () => {
    const w = world();
    w.flags.stars = 2;
    w.flags.seen = true;
    const fan = w.ped(20, 'fan', 'laidback');
    const cop = w.car('police', 3, 0);
    cop.police = true;
    w.run(1.5);
    expect(w.misled).toHaveLength(0);
    // Out of their sight (and the fan's turn has come round again).
    const v = world();
    v.flags.stars = 2;
    const fan2 = v.ped(20, 'fan', 'laidback');
    const cop2 = v.car('police', 3, 0);
    cop2.police = true;
    expect(v.run(2, () => v.misled.length > 0)).toBe(true);
    // Away from the player (at z 32), through the fan (z 20): north, past them.
    const to = v.misled[0];
    expect(to.z).toBeLessThan(fan2.agent.s.z - 40);
    expect(v.said.some((s) => s.c === fan2 && s.cue === 'wrongWay')).toBe(true);
    expect(fan2.model.hail).toHaveBeenCalled();
    expect(w.said.some((s) => s.c === fan && s.cue === 'wrongWay')).toBe(false);
  });
});

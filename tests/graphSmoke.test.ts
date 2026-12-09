import { describe, expect, it } from 'vitest';
import { laneHooks } from '../src/systems/laneDriver';
import { spawnAiAt, useLanes } from '../src/systems/traffic';
import { createPursuit } from '../src/systems/pursuit';
import { WRONG_TURN_MAX, createDaze, driveDazed, stepDaze } from '../src/systems/smoke';
import { SEDAN, createVehicleState, stepVehicle } from '../src/entities/vehicle';
import { GraphSignals } from '../src/world/graphSignals';
import { RoadGraph, laneEdge } from '../src/world/roadGraph';
import { mulberry32 } from '../src/world/random';

const DT = 1 / 60;

// The police lost in smoke on a map's roads: the wrong lane out of the next junction, then back on the chase.
describe('smoke on a graph map', () => {
  const g = new RoadGraph(
    [{ x: 0, z: 0 }, { x: 0, z: -200 }, { x: 200, z: 0 }, { x: 0, z: 200 }, { x: -200, z: 0 }],
    [1, 2, 3, 4].map((b) => ({ a: 0, b, kind: 'street' as const, width: 12, lanes: 1, speed: 12 })),
  );
  useLanes(laneHooks(g, new GraphSignals(g)));

  it('a wrong turn goes any way but toward you, and is over once taken', () => {
    const rand = mulberry32(3);
    // On the south arm heading north, the player far up the north arm.
    const s = spawnAiAt(0, 50, Math.PI, rand)!;
    const car = { ...createVehicleState(), x: s.x, z: s.z, heading: s.heading };
    const d = createPursuit(s.driver, 1, 20, 30);
    const z = createDaze();
    const target = { x: 0, z: -190, vx: 0, vz: 0, heading: 0, inCar: true, seen: false, known: true };
    const thirds = [0.9]; // a wrong turn
    stepDaze(z, true, d, car, () => thirds.pop() ?? rand(), DT);
    expect(z.confused).toBe('wrongTurn');
    let took = -1;
    for (let t = 0; t < WRONG_TURN_MAX && z.confused !== 'none'; t += DT) {
      stepVehicle(car, driveDazed(z, d, car, target, [], rand, DT), SEDAN, DT);
      stepDaze(z, false, d, car, rand, DT);
      if ((z.confused as string) === 'none') took = laneEdge(d.road.lanes!.lane);
    }
    expect(took).toBeGreaterThanOrEqual(0);
    expect(took).not.toBe(0); // edge 0 runs to the north arm
    expect(took).not.toBe(2); // and not back the way it came
  });
});

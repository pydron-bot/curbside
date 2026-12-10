import { describe, expect, it } from 'vitest';
import { VEHICLE_BODIES, createVehicleState, type VehicleState } from '../src/entities/vehicle';
import { clearDistance, vehicleObstacles, type Obstacle } from '../src/systems/traffic';

describe('long vehicles in traffic', () => {
  it('are seen along their length: a point per body circle, a car as its middle', () => {
    const pts: Obstacle[] = [];
    const bus: VehicleState = { ...createVehicleState(0, 0, 0), body: VEHICLE_BODIES.bus };
    vehicleObstacles(bus, false, (x, z, halfWidth, player, owner) => pts.push({ x, z, halfWidth, player, owner }));
    expect(pts.length).toBe(VEHICLE_BODIES.bus.offsets.length);
    expect(Math.min(...pts.map((p) => p.z))).toBeLessThan(-4);
    expect(pts.every((p) => p.owner === bus)).toBe(true);
    const sedan: VehicleState = { ...createVehicleState(0, 0, 0), body: VEHICLE_BODIES.sedan };
    pts.length = 0;
    vehicleObstacles(sedan, false, (x, z, halfWidth, player, owner) => pts.push({ x, z, halfWidth, player, owner }));
    expect(pts).toHaveLength(1);
  });

  it('a car behind a bus keeps its distance from the bus\'s tail, and the bus from its own nose', () => {
    const pts: Obstacle[] = [];
    // A bus parked 14 m ahead of a sedan (both facing +z): its tail is ~8 m from the sedan's middle.
    const bus: VehicleState = { ...createVehicleState(0, 14, 0), body: VEHICLE_BODIES.bus };
    const sedan: VehicleState = { ...createVehicleState(0, 0, 0), body: VEHICLE_BODIES.sedan };
    vehicleObstacles(bus, false, (x, z, halfWidth, player, owner) => pts.push({ x, z, halfWidth, player, owner }));
    vehicleObstacles(sedan, false, (x, z, halfWidth, player, owner) => pts.push({ x, z, halfWidth, player, owner }));
    expect(clearDistance(sedan, pts)).toBeLessThan(14 - 4.7 - 2.4);
    // The bus sees nothing of itself.
    expect(clearDistance(bus, pts)).toBe(Infinity);
  });
});

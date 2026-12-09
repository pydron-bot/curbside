import { describe, expect, it } from 'vitest';
import { createVehicleState } from '../src/entities/vehicle';
import { KNOCK_RESPAWN } from '../src/systems/knockables';
import { impactDamage } from '../src/systems/damage';
import { POLE_SPEED, Poles, TOPPLE_REST, TOPPLE_TIME, knocksOver, poleDamage, poleKeep, toppleAngle, toppleDir, type PoleItem } from '../src/systems/poles';
import { StaticGrid } from '../src/world/collision';

const far = { minX: 1000, minZ: 1000, maxX: 1100, maxZ: 1100 };
const near = { minX: -50, minZ: -50, maxX: 50, maxZ: 50 };

/** A lamp post 2 m ahead of a car at the origin facing +z (its box in a grid of its own). */
function lampAhead(): { item: PoleItem; grid: StaticGrid; poles: Poles } {
  const rect = { minX: -0.2, minZ: 1.8, maxX: 0.2, maxZ: 2.2 };
  const item: PoleItem = { id: 7, kind: 'streetlamp', x: 0, z: 2, heading: 0, rect };
  const grid = new StaticGrid([rect]);
  return { item, grid, poles: new Poles([item], grid) };
}

describe('poles a car knocks down', () => {
  it('a lamp snaps only at speed; a traffic light takes more', () => {
    expect(knocksOver('streetlamp', POLE_SPEED.streetlamp - 0.5)).toBe(false);
    expect(knocksOver('streetlamp', POLE_SPEED.streetlamp)).toBe(true);
    expect(POLE_SPEED.traffic_light).toBeGreaterThan(POLE_SPEED.streetlamp);
    // Anything else never does.
    expect(knocksOver('bollard', 60)).toBe(false);
  });

  it('snapping one costs some speed and a little damage, less than a wall', () => {
    expect(poleKeep('streetlamp')).toBeGreaterThan(0.5);
    expect(poleKeep('streetlamp')).toBeLessThan(0.9);
    expect(poleKeep('traffic_light')).toBeLessThan(poleKeep('streetlamp'));
    expect(poleDamage(20)).toBeGreaterThan(0);
    expect(poleDamage(20)).toBeLessThan(impactDamage(20) / 2);
    expect(poleDamage(5)).toBe(0);
  });

  it('falls mostly the way the car went, nudged along the contact', () => {
    const d = toppleDir(0, 20, 1, 0, { x: 0, z: 0 });
    expect(Math.hypot(d.x, d.z)).toBeCloseTo(1, 6);
    expect(d.z).toBeGreaterThan(0.9);
    expect(d.x).toBeGreaterThan(0);
    // Head-on: straight on.
    const h = toppleDir(0, 20, 0, 1, { x: 0, z: 0 });
    expect(h.x).toBeCloseTo(0, 6);
    expect(h.z).toBeCloseTo(1, 6);
    // No speed and no push: still a direction.
    const z = toppleDir(0, 0, 0, 0, { x: 0, z: 0 });
    expect(Math.hypot(z.x, z.z)).toBeCloseTo(1, 6);
  });

  it('tips over faster and faster, bounces once on the ground and lies there', () => {
    expect(toppleAngle(0)).toBe(0);
    let last = 0;
    let lastStep = 0;
    for (let t = 0.05; t < TOPPLE_TIME; t += 0.05) {
      const a = toppleAngle(t);
      expect(a).toBeGreaterThan(last);
      // Quickening, like a fall.
      expect(a - last).toBeGreaterThan(lastStep - 1e-9);
      lastStep = a - last;
      last = a;
    }
    expect(toppleAngle(TOPPLE_TIME)).toBeCloseTo(TOPPLE_REST, 6);
    for (let t = TOPPLE_TIME; t < TOPPLE_TIME + 2; t += 0.02) {
      expect(toppleAngle(t)).toBeLessThanOrEqual(TOPPLE_REST + 1e-9);
      expect(toppleAngle(t)).toBeGreaterThan(TOPPLE_REST - 0.12);
    }
    expect(toppleAngle(TOPPLE_TIME + 0.2)).toBeLessThan(TOPPLE_REST);
    expect(toppleAngle(TOPPLE_TIME + 5)).toBe(TOPPLE_REST);
    expect(TOPPLE_REST).toBeLessThanOrEqual(Math.PI / 2);
  });

  it('a slow car bumps a lamp post (it stays in the grid); a fast one snaps it and goes through, slowed', () => {
    const { item, grid, poles } = lampAhead();
    const hits: number[] = [];
    const slow = createVehicleState(0, 0.5, 0);
    slow.vz = POLE_SPEED.streetlamp * 0.7;
    poles.step([slow], 1 / 60, (k) => hits.push(k.id));
    expect(hits).toHaveLength(0);
    expect(poles.isKnocked(7)).toBe(false);
    expect(grid.touches(0, 2, 0.1)).toBe(true);

    const fast = createVehicleState(0, 0.5, 0);
    fast.vz = 18;
    let dir = { x: 0, z: 0 };
    let closing = 0;
    poles.step([fast], 1 / 60, (k, _car, dx, dz, c) => {
      hits.push(k.id);
      dir = { x: dx, z: dz };
      closing = c;
    });
    expect(hits).toEqual([7]);
    expect(poles.isKnocked(7)).toBe(true);
    expect(closing).toBeCloseTo(18, 3);
    expect(fast.vz).toBeCloseTo(18 * poleKeep('streetlamp'), 6);
    expect(dir.z).toBeGreaterThan(0.95);
    // Its box is gone: nothing stops the car there now.
    expect(grid.touches(0, 2, 0.1)).toBe(false);
    // Down once: not knocked again.
    poles.step([fast], 1 / 60, (k) => hits.push(k.id));
    expect(hits).toHaveLength(1);
    expect(item.rect).toBeDefined();
  });

  it('a car sliding past side-on barely closes on it, so it holds', () => {
    const { poles } = lampAhead();
    const car = createVehicleState(-0.9, 2, Math.PI / 2);
    car.vx = 0;
    car.vz = 20;
    let hit = 0;
    poles.step([car], 1 / 60, () => hit++);
    expect(hit).toBe(0);
  });

  it('a car ruled out (a bike) only bumps it', () => {
    const { poles } = lampAhead();
    const bike = createVehicleState(0, 0.5, 0);
    bike.vz = 20;
    let hit = 0;
    poles.step([bike], 1 / 60, () => hit++, () => false);
    expect(hit).toBe(0);
    expect(poles.isKnocked(7)).toBe(false);
  });

  it('stands back up a minute later once out of view, its box back in the grid; a fresh run puts all back', () => {
    const { item, grid, poles } = lampAhead();
    const car = createVehicleState(0, 0.5, 0);
    car.vz = 18;
    poles.step([car], 1 / 60, () => {});
    const back: number[] = [];
    poles.restore(far, (k) => back.push(k.id));
    expect(back).toHaveLength(0);
    for (let t = 0; t < KNOCK_RESPAWN + 1; t += 1) poles.step([], 1, () => {});
    // In view (lying across the pavement, it reaches past its foot): stays down.
    poles.restore({ minX: 10, minZ: -10, maxX: 30, maxZ: 10 }, (k) => back.push(k.id));
    expect(back).toHaveLength(0);
    poles.restore(far, (k) => back.push(k.id));
    expect(back).toEqual([7]);
    expect(poles.isKnocked(7)).toBe(false);
    expect(grid.touches(0, 2, 0.1)).toBe(true);

    expect(poles.knock(item)).toBe(true);
    expect(poles.knock(item)).toBe(false);
    expect(grid.touches(0, 2, 0.1)).toBe(false);
    poles.reset((k) => back.push(k.id));
    expect(back).toEqual([7, 7]);
    expect(grid.touches(0, 2, 0.1)).toBe(true);
    poles.restore(near, () => back.push(-1));
    expect(back).toHaveLength(2);
  });

  it('finds the nearest standing one', () => {
    const { item, poles } = lampAhead();
    expect(poles.nearest(0, 0, 5)).toBe(item);
    expect(poles.nearest(0, 0, 5, 'traffic_light')).toBeNull();
    poles.knock(item);
    expect(poles.nearest(0, 0, 5)).toBeNull();
  });
});

describe('the collision grid takes one obstacle out and puts it back', () => {
  it('remove and add a box spanning cells', () => {
    const a = { minX: 30, minZ: 30, maxX: 34, maxZ: 34 };
    const b = { minX: 0, minZ: 0, maxX: 1, maxZ: 1 };
    const grid = new StaticGrid([a, b]);
    expect(grid.touches(32, 32, 0.5)).toBe(true);
    grid.remove(a);
    expect(grid.touches(32, 32, 0.5)).toBe(false);
    expect(grid.touches(0.5, 0.5, 0.2)).toBe(true);
    grid.add(a);
    grid.add(a);
    expect(grid.touches(33.5, 33.5, 0.2)).toBe(true);
    grid.remove(a);
    // Added twice, in once: one remove takes it out.
    expect(grid.touches(33.5, 33.5, 0.2)).toBe(false);
  });
});

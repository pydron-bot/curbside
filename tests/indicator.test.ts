import { describe, expect, it } from 'vitest';
import { indicator } from '../src/render/trafficLook';
import { createVehicleState } from '../src/entities/vehicle';
import type { GlowSprites } from '../src/render/glowSprites';
import type { Vehicle } from '../src/game/population';

describe('indicators', () => {
  const at: Array<[number, number]> = [];
  const glows = { addFlat: (x: number, _y: number, z: number) => at.push([x, z]) } as unknown as GlowSprites;
  const view = { minX: -50, minZ: -50, maxX: 50, maxZ: 50 };
  const car = (signal: number) => {
    // Heading east (+x): its right is +z.
    const sim = createVehicleState(0, 0, Math.PI / 2);
    sim.signal = signal;
    return { sim, mesh: { root: { visible: true } } } as unknown as Vehicle;
  };

  it('blink front and back on the side it turns', () => {
    at.length = 0;
    indicator(glows, view, car(1));
    expect(at.length).toBe(2);
    for (const [, z] of at) expect(z).toBeGreaterThan(0.5);
    expect(Math.min(...at.map(([x]) => x))).toBeLessThan(-1);
    expect(Math.max(...at.map(([x]) => x))).toBeGreaterThan(1);
    at.length = 0;
    indicator(glows, view, car(-1));
    for (const [, z] of at) expect(z).toBeLessThan(-0.5);
    at.length = 0;
    indicator(glows, view, car(0));
    expect(at.length).toBe(0);
  });
});

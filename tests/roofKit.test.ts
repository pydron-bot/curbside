import { theCity } from './cityWorld';
import { describe, expect, it } from 'vitest';
import { planBuildings, signFootprint } from '../src/world/buildingPlans';
import { type Rect } from '../src/world/city';

const touches = (a: Rect, b: Rect) => a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ;

describe('rooftop kit', () => {
  const city = theCity();
  const plans = planBuildings(city);

  it('dresses most flat roofs and no pitched roof or helipad', () => {
    let flat = 0;
    let dressed = 0;
    plans.forEach((p) => {
      if (p.roof === 'terracotta' || p.roof === 'helipad') expect(p.roofKit).toEqual([]);
      else {
        flat++;
        if (p.roofKit.length) dressed++;
      }
    });
    expect(dressed / flat).toBeGreaterThan(0.6);
  });

  it('stays on the roof, off the props, the pool deck and the roof sign', () => {
    plans.forEach((p, i) => {
      const b = city.buildings[i];
      const sign = signFootprint(b, p.roofNeon);
      for (const k of p.roofKit) {
        expect(k.minX).toBeGreaterThanOrEqual(b.minX + 0.5 - 1e-9);
        expect(k.maxX).toBeLessThanOrEqual(b.maxX - 0.5 + 1e-9);
        expect(k.minZ).toBeGreaterThanOrEqual(b.minZ + 0.5 - 1e-9);
        expect(k.maxZ).toBeLessThanOrEqual(b.maxZ - 0.5 + 1e-9);
        expect(k.y0).toBeGreaterThanOrEqual(b.height);
        if (p.roofPool) expect(touches(k, p.roofPool)).toBe(false);
        // The rail runs round the edge, so only check the rest against the sign.
        if (sign && k.y0 < b.height + 0.5) expect(touches(k, sign)).toBe(false);
        // Ducts, pads and conduit are fixed to their props; everything else keeps off them.
        if (k.attached) continue;
        for (const prop of p.props) expect(touches(k, prop)).toBe(false);
      }
    });
  });

  it('is the same every time (its own stream)', () => {
    expect(planBuildings(city).map((p) => p.roofKit)).toEqual(plans.map((p) => p.roofKit));
  });
});

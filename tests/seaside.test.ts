import { describe, expect, it } from 'vitest';
import { buildIslandWorld } from '../src/world/islandWorld';
import { lowKeyMap } from '../src/world/shippedMaps';
import { Boats, poseAt } from '../src/systems/boats';
import { LOOP_STEP } from '../src/world/seaside';

describe("Low Key's seaside plan", () => {
  const world = buildIslandWorld(lowKeyMap());
  const { water } = world;
  const plan = world.seaside;

  it('stands anglers on the pier decks, off the lamps', () => {
    expect(plan.anglers.length).toBeGreaterThan(6);
    for (const a of plan.anglers) expect(water.deck(a.x, a.z)).toBe(true);
  });

  it('puts beachgoers on dry sand by the umbrellas, wading out into the shallows', () => {
    expect(plan.beach.length).toBeGreaterThan(4);
    for (const b of plan.beach) {
      expect(water.wet(b.a.x, b.a.z)).toBe(false);
      expect(water.wet(b.b.x, b.b.z)).toBe(false);
      expect(water.wet(b.wade.x, b.wade.z)).toBe(true);
      expect(water.deep(b.wade.x, b.wade.z)).toBe(false);
    }
  });

  it('lays boat loops on open water, clear of the shore, piers, causeways and moored boats, spread apart', () => {
    expect(plan.loops.length).toBeGreaterThanOrEqual(2);
    for (const l of plan.loops) {
      for (let i = 0; i < l.pts.length; i += 2) {
        expect(water.deep(l.pts[i], l.pts[i + 1])).toBe(true);
        expect(water.offshore(l.pts[i], l.pts[i + 1])).toBeGreaterThanOrEqual(10);
      }
      for (const m of plan.loops) if (m !== l) expect(Math.hypot(m.cx - l.cx, m.cz - l.cz)).toBeGreaterThanOrEqual(170);
    }
  });
});

describe('Boats under way', () => {
  const loop = (() => {
    // A square-ish ring of points, radius 40.
    const pts: number[] = [];
    const n = Math.round((2 * Math.PI * 40) / LOOP_STEP);
    for (let k = 0; k < n; k++) pts.push(Math.cos((2 * Math.PI * k) / n) * 40, Math.sin((2 * Math.PI * k) / n) * 40);
    return { pts: Float32Array.from(pts), length: 2 * Math.PI * 40, cx: 0, cz: 0 };
  })();
  const none = () => false;

  it('goes round its loop, staying on it', () => {
    const b = new Boats([loop], () => 0.3);
    const boat = b.list[0];
    const s0 = boat.s;
    for (let i = 0; i < 600; i++) b.step(1 / 60, none);
    expect(Math.abs(Math.hypot(boat.x, boat.z) - 40)).toBeLessThan(0.2);
    expect(boat.s).not.toBeCloseTo(s0, 1);
  });

  it('faces the way it goes', () => {
    for (const r of [0.2, 0.8]) {
      const b = new Boats([loop], () => r);
      const boat = b.list[0];
      const x0 = boat.x, z0 = boat.z;
      b.step(0.5, none);
      const h = Math.atan2(boat.x - x0, boat.z - z0);
      expect(Math.abs(Math.atan2(Math.sin(h - boat.heading), Math.cos(h - boat.heading)))).toBeLessThan(0.2);
    }
  });

  it('stops for a swimmer ahead', () => {
    const b = new Boats([loop], () => 0.3);
    const boat = b.list[0];
    const p = { x: boat.x + Math.sin(boat.heading) * 8, z: boat.z + Math.cos(boat.heading) * 8 };
    const swimmer = (i: number, out: { x: number; z: number }) => {
      if (i > 0) return false;
      out.x = p.x;
      out.z = p.z;
      return true;
    };
    for (let i = 0; i < 240; i++) b.step(1 / 60, swimmer);
    expect(boat.speed).toBe(0);
    expect(Math.hypot(boat.x - p.x, boat.z - p.z)).toBeGreaterThan(3);
  });

  it('poses anywhere along the loop, wrapping', () => {
    const a = poseAt(loop, -5, { x: 0, z: 0, heading: 0 });
    const b = poseAt(loop, loop.length - 5, { x: 0, z: 0, heading: 0 });
    expect(a.x).toBeCloseTo(b.x, 3);
    expect(a.z).toBeCloseTo(b.z, 3);
  });
  it('puts in at the marina now and then, lies there a while, then backs out and goes round again', () => {
    const world = buildIslandWorld(lowKeyMap());
    const docked = world.seaside.loops.filter((l) => l.dock);
    expect(docked.length).toBeGreaterThanOrEqual(1);
    for (const l of docked) {
      const slip = world.island.slips[l.dock!.slip];
      const b = new Boats([l], () => 0.5);
      const boat = b.list[0];
      const seen = new Set<string>();
      let closest = Infinity;
      for (let i = 0; i < 60 * 60 * 12; i++) {
        b.step(1 / 30, none);
        seen.add(boat.mode);
        if (boat.mode === 'moored') closest = Math.min(closest, Math.hypot(boat.x - slip.x, boat.z - slip.z));
        // Never over land or a pier deck.
        expect(world.water.wet(boat.x, boat.z)).toBe(true);
        expect(world.water.deck(boat.x, boat.z)).toBe(false);
        if (seen.has('out') && boat.mode === 'loop') break;
      }
      expect([...seen]).toEqual(['loop', 'in', 'moored', 'out']);
      expect(closest).toBeLessThan(0.1);
      // Back on its loop.
      const at = poseAt(l, boat.s, { x: 0, z: 0, heading: 0 });
      expect(Math.hypot(at.x - boat.x, at.z - boat.z)).toBeLessThan(0.5);
    }
  });

  it('shoves a swimmer off the hull', () => {
    const b = new Boats([loop], () => 0.3);
    const boat = b.list[0];
    const p = { x: boat.x + Math.cos(boat.heading) * 0.5, z: boat.z - Math.sin(boat.heading) * 0.5 };
    expect(Boats.shove(boat, p, 0.4)).toBe(true);
    const across = (p.x - boat.x) * Math.cos(boat.heading) - (p.z - boat.z) * Math.sin(boat.heading);
    expect(across).toBeCloseTo(1.7, 2);
    expect(Boats.shove(boat, p, 0.4)).toBe(false);
    expect(Boats.shove(boat, { x: boat.x + 10, z: boat.z + 10 }, 0.4)).toBe(false);
  });
});

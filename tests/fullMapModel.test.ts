import { describe, expect, test } from 'vitest';
import { toScreen, toWorld } from '../src/game/mapView';
import { FULL_MAP_SCALE_MAX, OPEN_SCALE_MIN, OPEN_SPAN, areaLabels, mapKey, openView, panView, polyLabelSpot, sampledLabels, scaleLimits, zoomStep, zoomView } from '../src/ui/fullMapModel';
import { insidePoly } from '../src/world/lowKey';

const BOUNDS = { minX: -600, minZ: -600, maxX: 600, maxZ: 600 };

describe('full map view', () => {
  test('the zoom runs from the whole map to the closest', () => {
    const lim = scaleLimits(852, 300, BOUNDS);
    expect(lim.max).toBe(FULL_MAP_SCALE_MAX);
    // The whole 1200 m fits in 300 px with room to spare.
    expect(1200 * lim.min).toBeLessThan(300);
    expect(1200 * lim.min).toBeGreaterThan(250);
  });

  test('opens on the player, OPEN_SPAN m across the shorter side', () => {
    const v = openView(1254, 643, BOUNDS, 120, -80);
    expect(v.cx).toBe(120);
    expect(v.cz).toBe(-80);
    expect(v.scale * OPEN_SPAN).toBeCloseTo(643);
    const p = toScreen(v, 120, -80);
    expect(p.sx).toBe(627);
    expect(p.sy).toBeCloseTo(321.5);
  });

  test('a phone opens no further out than OPEN_SCALE_MIN, still on the player', () => {
    const v = openView(732, 262, BOUNDS, 74, -43);
    expect(v.scale).toBe(OPEN_SCALE_MIN);
    expect(v.cx).toBe(74);
  });

  test('a player off the map still opens with the centre over it', () => {
    const v = openView(852, 300, BOUNDS, 5000, 0);
    expect(v.cx).toBe(600);
  });

  test('a small map opens no closer than the closest zoom', () => {
    const v = openView(2000, 1600, { minX: -50, minZ: -50, maxX: 50, maxZ: 50 }, 0, 0);
    expect(v.scale).toBe(FULL_MAP_SCALE_MAX);
  });

  test('zooming keeps the point under the fingers and stays in the limits', () => {
    const v = openView(800, 400, BOUNDS, 0, 0);
    const at = toWorld(v, 600, 100);
    zoomView(v, 600, 100, 1.7, BOUNDS);
    const after = toScreen(v, at.x, at.z);
    expect(after.sx).toBeCloseTo(600);
    expect(after.sy).toBeCloseTo(100);
    zoomView(v, 400, 200, 1000, BOUNDS);
    expect(v.scale).toBe(FULL_MAP_SCALE_MAX);
    zoomView(v, 400, 200, 1e-6, BOUNDS);
    expect(v.scale).toBe(scaleLimits(800, 400, BOUNDS).min);
  });

  test('a drag moves the map with the finger, and no further than the edge', () => {
    const v = openView(800, 400, BOUNDS, 0, 0);
    const s = v.scale;
    panView(v, 50, -20, BOUNDS);
    expect(v.cx).toBeCloseTo(-50 / s);
    expect(v.cz).toBeCloseTo(20 / s);
    panView(v, 1e6, 0, BOUNDS);
    expect(v.cx).toBe(-600);
  });

  test('Enter steps closer, then from the closest back to the whole map', () => {
    const v = openView(800, 400, BOUNDS, 100, 100);
    const start = v.scale;
    zoomStep(v, BOUNDS);
    expect(v.scale).toBeCloseTo(start * 2);
    for (let i = 0; i < 10 && v.scale < FULL_MAP_SCALE_MAX; i++) zoomStep(v, BOUNDS);
    expect(v.scale).toBe(FULL_MAP_SCALE_MAX);
    zoomStep(v, BOUNDS);
    expect(v.scale).toBe(scaleLimits(800, 400, BOUNDS).min);
    expect(v.cx).toBe(0);
    expect(v.cz).toBe(0);
  });
});

describe('area names', () => {
  test('an L-shaped outline gets its name inside, in its widest part', () => {
    // An L: a long bar along x and a short leg down; the corners' mean (≈ 70, 70) is outside it.
    const poly = new Float32Array([0, 0, 300, 0, 300, 60, 60, 60, 60, 300, 0, 300]);
    const p = polyLabelSpot(poly);
    expect(insidePoly(poly, p.x, p.z)).toBe(true);
  });

  test('one label per area', () => {
    const labels = areaLabels([
      { name: 'THE STRIP', poly: [0, 0, 100, 0, 100, 100, 0, 100] },
      { name: 'SUNSET BEACH', poly: [200, 0, 300, 0, 300, 100, 200, 100] },
    ]);
    expect(labels.map((l) => l.name)).toEqual(['THE STRIP', 'SUNSET BEACH']);
    expect(labels[0].x).toBeGreaterThan(20);
    expect(labels[0].x).toBeLessThan(80);
    expect(labels[1].x).toBeGreaterThan(220);
  });

  test("sampled names: each in its own part, a ring's on the ring", () => {
    const nameAt = (x: number, z: number) => (Math.hypot(x, z) < 150 ? 'MIDDLE' : Math.hypot(x, z) < 400 ? 'RING' : x < 0 ? 'WEST' : 'EAST');
    const labels = sampledLabels(nameAt, BOUNDS, 24);
    const by = new Map(labels.map((l) => [l.name, l]));
    expect([...by.keys()].sort()).toEqual(['EAST', 'MIDDLE', 'RING', 'WEST']);
    for (const l of labels) expect(nameAt(l.x, l.z)).toBe(l.name);
    expect(by.get('WEST')!.x).toBeLessThan(0);
    expect(by.get('EAST')!.x).toBeGreaterThan(0);
  });
});

describe('the key', () => {
  test("lists each marker once, in the radar legend's order, after you and the waypoint", () => {
    const key = mapKey(
      [
        { kind: 'shop', icon: 'S', colour: '#2ee6ff' },
        { kind: 'friend', icon: 'H', colour: '#3ddc84' },
        { kind: 'shop', icon: 'S', colour: '#2ee6ff' },
        { kind: 'police', icon: '', colour: '#4f8bff' },
        { kind: 'friend', icon: 'M', colour: '#3ddc84' },
        { kind: 'marker', icon: '~', colour: '#fff' },
      ],
      true,
      '#ffd23f',
      '#fff',
    );
    expect(key.map((e) => e.text)).toEqual(['You', 'Where you are headed', 'Safehouse: the shop', 'Ringing payphone: a job', "Pay 'n' Spray: lose the heat", 'Police']);
  });

  test("one letter, two meanings: told apart by kind or colour", () => {
    const key = mapKey(
      [
        { kind: 'marker', icon: '!', colour: '#c15cff' },
        { kind: 'police', icon: '!', colour: '#4f8bff' },
        { kind: 'marker', icon: '!', colour: '#FF8A3C' },
        { kind: 'race', icon: '3', colour: '#ff2e88' },
        { kind: 'race', icon: '', colour: '#ff2e88' },
      ],
      false,
      '#ffd23f',
      '#fff',
    );
    expect(key.map((e) => e.text)).toEqual(['You', 'Frenzy', 'Tip-off: the police are coming', 'Police scanner: an incident', 'Race checkpoint']);
  });
});

test('zoomed out until the whole map fits, it sits in the middle', () => {
  const v = openView(800, 400, BOUNDS, 300, 300);
  zoomView(v, 700, 350, 1e-6, BOUNDS);
  expect(v.cx).toBe(0);
  expect(v.cz).toBe(0);
});

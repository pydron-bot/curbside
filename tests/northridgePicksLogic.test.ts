import { describe, expect, it } from 'vitest';
import { BIGFOOT_FROM, Bigfoot, DayCount, OPEN_DAYS, SEASON_DAYS, SIGHTING_RANGE, filmFrame, filmShowing, forestEdge, huntersOut, ploughWanted } from '../src/systems/northridgePicks';
import { mulberry32 } from '../src/world/random';

describe('the drive-in', () => {
  it('shows from dusk till the small hours', () => {
    for (const h of [20, 22, 0, 1.5]) expect(filmShowing(h), String(h)).toBe(true);
    for (const h of [3, 9, 13, 18]) expect(filmShowing(h), String(h)).toBe(false);
  });

  it('cuts between shots every few seconds, never dark for long', () => {
    const c = { r: 0, g: 0, b: 0 };
    let cuts = 0;
    let last = '';
    let dark = 0;
    for (let t = 0; t < 120; t += 0.1) {
      const k = filmFrame(t, c);
      expect(k).toBeGreaterThanOrEqual(0);
      expect(k).toBeLessThanOrEqual(1.25);
      if (k < 0.3) dark++;
      const key = `${c.r},${c.g},${c.b}`;
      if (key !== last) cuts++;
      last = key;
    }
    expect(cuts).toBeGreaterThan(12);
    expect(cuts).toBeLessThan(60);
    expect(dark).toBeLessThan(60);
  });
});

describe('the plough and the season', () => {
  it('ploughs while it snows and till the snow is nearly gone', () => {
    expect(ploughWanted(0.6, 0)).toBe(true);
    expect(ploughWanted(0, 0.5)).toBe(true);
    expect(ploughWanted(0, 0.05)).toBe(false);
  });

  it('opens the season for OPEN_DAYS of every SEASON_DAYS, by day only', () => {
    let open = 0;
    for (let d = 0; d < SEASON_DAYS; d++) if (huntersOut(d, 10)) open++;
    expect(open).toBe(OPEN_DAYS);
    expect(huntersOut(0, 10)).toBe(true);
    expect(huntersOut(0, 21)).toBe(false);
    expect(huntersOut(0, 5)).toBe(false);
  });

  it('counts a day each time the clock passes midnight', () => {
    const d = new DayCount();
    for (const h of [10, 18, 23.9, 0.1, 12, 23.5, 0.2]) d.step(h);
    expect(d.day).toBe(2);
  });
});

describe('Bigfoot', () => {
  const edgeAt = (x: number, z: number) => (_px: number, _pz: number, out: { x: number; z: number; heading: number }) => {
    out.x = x;
    out.z = z;
    out.heading = Math.PI / 2;
    return true;
  };

  it('is only seen at dusk, at most once a dusk, and walks off into the trees', () => {
    // Over many dusks some have a sighting and most don't.
    let shown = 0;
    for (let s = 1; s <= 40; s++) {
      const b = new Bigfoot(mulberry32(s));
      for (let h = 12; h < 23; h += 1 / 60) {
        b.step(1, 0, h, 0, 0, edgeAt(20, 0), true);
        if (b.phase !== 'away') {
          expect(h).toBeGreaterThanOrEqual(BIGFOOT_FROM);
          shown++;
          // Stands, then walks out along its heading and is gone.
          const x0 = b.x;
          for (let i = 0; i < 20 && (b.phase as string) !== 'away'; i++) b.step(1, 0, h, 0, 0, edgeAt(20, 0), true);
          expect(b.phase as string).toBe('away');
          expect(b.x).toBeGreaterThan(x0 + 5);
          break;
        }
      }
    }
    expect(shown).toBeGreaterThan(4);
    expect(shown).toBeLessThan(30);
  });

  it('pays SIGHTING once, only to someone who gets close', () => {
    const b = new Bigfoot(() => 0.5);
    b.show(30, 0, Math.PI / 2, 0, 0);
    expect(b.step(0.1, 0, 19.5, 0, 0, edgeAt(0, 0), true)).toBe(false);
    expect(b.step(0.1, 0, 19.5, 30 - SIGHTING_RANGE + 1, 0, edgeAt(0, 0), true)).toBe(true);
    expect(b.step(0.1, 0, 19.5, 30 - SIGHTING_RANGE + 1, 0, edgeAt(0, 0), true)).toBe(false);
  });

  it('finds an edge in view with trees behind it', () => {
    const out = { x: 0, z: 0, heading: 0 };
    // Trees only east of x = 20.
    const ok = forestEdge(0, 0, mulberry32(3), (x) => x < 20, (x) => x >= 20, () => true, out, 200);
    expect(ok).toBe(true);
    expect(out.x).toBeLessThan(20);
    expect(Math.sin(out.heading)).toBeGreaterThan(0);
    expect(forestEdge(0, 0, mulberry32(3), () => true, () => false, () => true, out)).toBe(false);
  });
});

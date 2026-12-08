import { describe, expect, it } from 'vitest';
import { viewAngleFromUrl } from '../src/render/viewAngle';

describe('viewAngleFromUrl', () => {
  it('keeps the shipped view without ?view=tilt', () => {
    expect(viewAngleFromUrl('')).toBeNull();
    expect(viewAngleFromUrl('?view=top&pitch=40')).toBeNull();
  });
  it('defaults to 50° through a 30° lens', () => {
    const a = viewAngleFromUrl('?view=tilt')!;
    expect(a.pitch).toBeCloseTo((50 * Math.PI) / 180);
    expect(a.fov).toBe(30);
  });
  it('takes pitch and fov, clamped', () => {
    const a = viewAngleFromUrl('?view=tilt&pitch=90&fov=20')!;
    expect(a.pitch).toBeCloseTo((75 * Math.PI) / 180);
    expect(a.fov).toBe(20);
    expect(viewAngleFromUrl('?view=tilt&pitch=abc')!.pitch).toBeCloseTo((50 * Math.PI) / 180);
  });
});

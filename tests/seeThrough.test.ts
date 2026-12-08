import { describe, expect, it } from 'vitest';
import { seeThroughRadius } from '../src/render/seeThrough';
import { enableSeeThrough, seeThroughCut } from '../src/render/shaderLib';

describe('seeThroughRadius', () => {
  it('grows with the eye distance, within limits', () => {
    expect(seeThroughRadius(10)).toBe(5);
    expect(seeThroughRadius(40)).toBeCloseTo(6.4);
    expect(seeThroughRadius(500)).toBe(14);
  });
  it('widens for a long vehicle', () => {
    expect(seeThroughRadius(40, 6)).toBeGreaterThan(seeThroughRadius(40, 2));
  });
});

describe('seeThroughCut', () => {
  it('adds nothing to the shaders until the tilted view turns it on', () => {
    expect(seeThroughCut('vWorldB')).toBe('');
    enableSeeThrough();
    expect(seeThroughCut('vWorldB')).toBe('ubSeeThroughCut(vWorldB);');
  });
});

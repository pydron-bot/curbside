import { describe, expect, it } from 'vitest';
import { SIGNAL_CYCLE, signalAt } from '../src/world/signals';

describe('the signal cycle', () => {
  it('gives each road green, amber, then red, and never both green', () => {
    const seen = new Set<string>();
    for (let t = 0; t < SIGNAL_CYCLE * 2; t += 0.1) {
      const ns = signalAt(false, t);
      const ew = signalAt(true, t);
      seen.add(`${ns}/${ew}`);
      expect(ns === 'red' || ew === 'red').toBe(true);
    }
    expect(seen).toContain('green/red');
    expect(seen).toContain('red/green');
    expect(seen).toContain('amber/red');
    // A moment of all-red between them.
    expect(seen).toContain('red/red');
    expect(signalAt(false, 1)).toBe('green');
    expect(signalAt(false, 10)).toBe('amber');
    expect(signalAt(true, 13)).toBe('green');
  });
});

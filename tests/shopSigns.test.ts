import { describe, expect, it } from 'vitest';
import { planBuildings } from '../src/world/buildingPlans';
import { generateCity } from '../src/world/city';
import { SHOP_WORDS, SHOP_WORD_MAX, awningSign } from '../src/world/shopSigns';
import { pixelWordsGlsl } from '../src/render/pixelFont';

describe('shop signs', () => {
  const city = generateCity(1337);
  const plans = planBuildings(city);
  const signs = plans.flatMap((p, i) => p.shopfronts.filter((s) => s.awning).map((s) => ({ s, sign: awningSign(s, city.buildings[i], city.seed) })));

  it('every word has glyphs and fits the shader table', () => {
    expect(() => pixelWordsGlsl('T', SHOP_WORDS, SHOP_WORD_MAX)).not.toThrow();
  });

  it('letters about half the awnings, each word fitting its awning, with a mix of trades', () => {
    const lettered = signs.filter(({ sign }) => sign.word >= 0);
    expect(lettered.length / signs.length).toBeGreaterThan(0.3);
    expect(lettered.length / signs.length).toBeLessThan(0.7);
    for (const { s, sign } of lettered) expect(SHOP_WORDS[sign.word].length * 0.6).toBeLessThanOrEqual(s.to - s.from - 0.4);
    expect(new Set(lettered.map(({ sign }) => sign.word)).size).toBeGreaterThan(15);
    expect(signs.some(({ sign }) => sign.stripes)).toBe(true);
  });

  it('is the same every time', () => {
    const again = plans.flatMap((p, i) => p.shopfronts.filter((s) => s.awning).map((s) => awningSign(s, city.buildings[i], city.seed)));
    expect(again).toEqual(signs.map(({ sign }) => sign));
  });
});

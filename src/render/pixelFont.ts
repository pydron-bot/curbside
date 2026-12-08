/**
 * A 5×7 pixel font for words drawn in shaders (road legends in ground.ts,
 * shop names on awnings in cityMesh.ts): capitals A–Z and a few marks, baked
 * into GLSL const arrays at build time so a word is a table lookup per
 * fragment, no texture.
 */

/** Rows top to bottom, '#' = ink. */
const GLYPHS: Record<string, string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  '&': ['.##..', '#..#.', '#.#..', '.#...', '#.#.#', '#..#.', '.##.#'],
  "'": ['..#..', '..#..', '.#...', '.....', '.....', '.....', '.....'],
};

/** Every glyph's index in the font table. */
const ORDER = Object.keys(GLYPHS);

export const PIXEL_FONT_CHARS: ReadonlySet<string> = new Set([...ORDER, ' ']);

/** A glyph's rows as 5-bit masks, leftmost pixel in bit 4. */
export function glyphRows(ch: string): number[] {
  return GLYPHS[ch].map((row) => [...row].reduce((m, c, i) => m | (c === '#' ? 1 << (4 - i) : 0), 0));
}

/**
 * GLSL for a word table: `<P>_FONT` (7 rows per glyph), `<P>_WORDS` (each
 * word padded to `maxLen` glyph indices, -1 for a space or past the end) and
 * `<P>_WORD_LEN`. Words must use only PIXEL_FONT_CHARS.
 */
export function pixelWordsGlsl(prefix: string, words: readonly string[], maxLen: number): string {
  for (const w of words) {
    if (w.length > maxLen) throw new Error(`pixelFont: "${w}" is longer than ${maxLen}`);
    for (const ch of w) if (!PIXEL_FONT_CHARS.has(ch)) throw new Error(`pixelFont: no glyph for "${ch}" in "${w}"`);
  }
  const font = ORDER.flatMap(glyphRows);
  const table = words.flatMap((w) => Array.from({ length: maxLen }, (_v, i) => (w[i] && w[i] !== ' ' ? ORDER.indexOf(w[i]) : -1)));
  return `const int ${prefix}_FONT[${font.length}] = int[](${font.join(', ')});
const int ${prefix}_WORDS[${table.length}] = int[](${table.join(', ')});
const int ${prefix}_WORD_LEN[${words.length}] = int[](${words.map((w) => w.length).join(', ')});
const int ${prefix}_MAX_LEN = ${maxLen};`;
}

/**
 * GLSL: is pixel (col, row) of word `word` inked? col counts 6 per letter
 * (5 pixels and a gap), row 0 at the top; 0 outside the word.
 */
export function pixelInkGlsl(prefix: string): string {
  return `float ${prefix.toLowerCase()}Ink(int word, int col, int row) {
  int len = ${prefix}_WORD_LEN[word];
  if (col < 0 || row < 0 || row > 6 || col >= len * 6 - 1) return 0.0;
  int letter = col / 6, bit = col - letter * 6;
  if (bit > 4) return 0.0;
  int glyph = ${prefix}_WORDS[word * ${prefix}_MAX_LEN + letter];
  if (glyph < 0) return 0.0;
  return float((${prefix}_FONT[glyph * 7 + row] >> (4 - bit)) & 1);
}`;
}

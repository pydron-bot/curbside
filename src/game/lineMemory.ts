/**
 * What the player has heard lately, for picking what someone says next (game/barks.ts,
 * game/talk.ts): a line heard a moment ago is unlikely to come round again while the
 * speaker has fresh ones. Kept per cue, so a busy street's hellos don't age the
 * conversations' lines. Shared by everyone on the map: one bank's barks, one bank's talk.
 * Pure; nothing allocated once every line has been heard.
 */

/** Cues per bank at most (keys pack a cue into 6 bits). */
const CUES = 64;

export class LineMemory {
  /** Per line (cue and index, packed): the cue's count when it was last heard. */
  private readonly last = new Map<number, number>();
  /** Lines heard so far, per cue. */
  private readonly count = new Float64Array(CUES);

  /** Lines heard for `cue` since `line` was (Infinity if never). */
  age(cue: number, line: number): number {
    const at = this.last.get(pack(cue, line));
    return at === undefined ? Infinity : this.count[cue] - at;
  }

  heard(cue: number, line: number): void {
    this.count[cue]++;
    this.last.set(pack(cue, line), this.count[cue]);
  }

  /**
   * A pick weight for `line` out of `pool` that fit the speaker: 1 if never heard or
   * heard `pool` lines ago or more; next to nothing for the first half of that, then
   * coming back with the square of its age, so the speaker goes through most of what
   * they have before anything repeats, in no fixed order.
   */
  freshness(cue: number, line: number, pool: number): number {
    const a = this.age(cue, line);
    if (a >= pool) return 1;
    const f = a / pool;
    return f < 0.5 ? 0.01 : f * f;
  }
}

const pack = (cue: number, line: number): number => line * CUES + cue;

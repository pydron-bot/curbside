/**
 * The title screen's show (pure, tested in tests/attractShow.test.ts): when
 * to cut away from cruising traffic to a city scene and back, which scene
 * comes next, where to set one up out of view first, when to end one it
 * moved on from, the fade for a long cut, and where to put the camera so the subject sits in the open screen
 * to the right of the menu column.
 *
 * The runtime (game/attractHighlights.ts) starts the scenes and says when
 * one has something to watch; ui/attract.ts flies the camera.
 */

import type { Rect } from '../world/city';
import { len2 } from '../core/len';

// --- Rotation ------------------------------------------------------------------

/** Every item once in a shuffled round, then a fresh shuffle; never the same twice running. */
export class Rotation<T> {
  private bag: T[] = [];
  private last: T | null = null;

  constructor(
    private readonly items: readonly T[],
    private readonly rand: () => number,
  ) {}

  next(): T {
    if (this.bag.length === 0) this.refill();
    const t = this.bag.pop()!;
    this.last = t;
    return t;
  }

  private refill(): void {
    const b = this.bag;
    b.push(...this.items);
    for (let i = b.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [b[i], b[j]] = [b[j], b[i]];
    }
    // Drawn from the end: don't open the round with the one that closed the last.
    if (b.length > 1 && b[b.length - 1] === this.last) [b[0], b[b.length - 1]] = [b[b.length - 1], b[0]];
  }
}

// --- Timing ----------------------------------------------------------------------

export interface ShowTiming {
  /** Cruising between highlights, s. */
  cruise: readonly [number, number];
  /** Cruising before the first one after the title opens, s. */
  first: readonly [number, number];
  /** A started scene has this long to show something before the next is tried, s. */
  settle: number;
  /** It's been showing something this long before the camera goes (it's under way when we arrive), s. */
  preroll: number;
  /** Most time on one highlight, s. */
  watch: readonly [number, number];
  /** Stay on a resolved one this long before cruising on, s. */
  linger: number;
  /** Highlights tried in a row (none would start) before cruising again. */
  tries: number;
  /** Not ready (the title's closed): look again in this long, s. */
  recheck: number;
}

export const SHOW_TIMING: ShowTiming = {
  cruise: [15, 25],
  first: [10, 14],
  settle: 8,
  preroll: 2,
  watch: [25, 40],
  linger: 3,
  tries: 4,
  recheck: 2,
};

/** What the show asks of the city. */
export interface ShowStage<Id> {
  /** May a highlight start now (the title is up)? */
  ready(): boolean;
  /** Start one; false if it can't (no cars, no room). */
  start(id: Id): boolean;
  /** Does it have something to watch right now? False once it's resolved. */
  live(id: Id): boolean;
  /** The show is done with it. */
  stop(id: Id): void;
}

export type ShowPhase = 'cruise' | 'cue' | 'watch' | 'linger';
/** 'cut': a highlight just came live (take the camera there); 'release': back to cruising. */
export type ShowCue = 'cut' | 'release' | null;

/**
 * Cruise → (start a scene, out of view) cue → (it's shown something for
 * `preroll` s) watch → (resolved) linger → cruise; watch also ends after its
 * time. A scene that won't start or never shows anything is skipped for the
 * next.
 */
export class AttractShow<Id> {
  phase: ShowPhase = 'cruise';
  current: Id | null = null;
  /** Seconds into the phase. */
  age = 0;
  private timer = 0;
  /** Seconds the cued scene has had something to show. */
  private shown = 0;
  private failed = 0;
  private readonly rotation: Rotation<Id>;

  constructor(
    ids: readonly Id[],
    private readonly rand: () => number,
    readonly timing: ShowTiming = SHOW_TIMING,
  ) {
    this.rotation = new Rotation(ids, rand);
    this.reset();
  }

  /** Back to cruising, the first highlight a short wait off (the caller stops any scene). */
  reset(): void {
    this.phase = 'cruise';
    this.current = null;
    this.failed = 0;
    this.age = 0;
    this.timer = this.pick(this.timing.first);
  }

  step(dt: number, stage: ShowStage<Id>): ShowCue {
    const t = this.timing;
    this.age += dt;
    this.timer -= dt;
    switch (this.phase) {
      case 'cruise':
        if (this.timer > 0) return null;
        if (!stage.ready()) {
          this.timer = t.recheck;
          return null;
        }
        this.tryNext(stage);
        return null;
      case 'cue': {
        const id = this.current!;
        if (stage.live(id)) {
          // Not till it's under way: the camera arrives mid-action, not as it's set up.
          if ((this.shown += dt) < t.preroll) return null;
          this.to('watch', this.pick(t.watch));
          this.failed = 0;
          return 'cut';
        }
        this.shown = 0;
        if (this.timer > 0) return null;
        // Started but nothing to see: skip it.
        stage.stop(id);
        this.current = null;
        this.failed++;
        this.to('cruise', 0);
        if (this.failed >= t.tries) this.rest();
        return null;
      }
      case 'watch':
        if (!stage.live(this.current!)) this.to('linger', t.linger);
        else if (this.timer <= 0) return this.release(stage);
        return null;
      case 'linger':
        return this.timer <= 0 ? this.release(stage) : null;
    }
  }

  /** Start the next in the rotation that will; after `tries` refusals, cruise a while. */
  private tryNext(stage: ShowStage<Id>): void {
    while (this.failed < this.timing.tries) {
      const id = this.rotation.next();
      if (stage.start(id)) {
        this.current = id;
        this.shown = 0;
        this.to('cue', this.timing.settle);
        return;
      }
      this.failed++;
    }
    this.rest();
  }

  private release(stage: ShowStage<Id>): ShowCue {
    stage.stop(this.current!);
    this.current = null;
    this.to('cruise', this.pick(this.timing.cruise));
    return 'release';
  }

  /** Nothing would start: cruise a full wait. */
  private rest(): void {
    this.failed = 0;
    this.to('cruise', this.pick(this.timing.cruise));
  }

  private to(phase: ShowPhase, timer: number): void {
    this.phase = phase;
    this.timer = timer;
    this.age = 0;
  }

  private pick([lo, hi]: readonly [number, number]): number {
    return lo + this.rand() * (hi - lo);
  }
}

// --- Staging ---------------------------------------------------------------------

/** A highlight is set up at least this far outside the ground in view, m (its spots, people and cars round there stay out of it)... */
export const STAGE_MARGIN = 45;
/** ...and within this of the camera, m (the streets' life is kept up round it). */
export const STAGE_REACH = 120;

/** How far (x, z) is outside `r`, m, on the axis it's furthest out on (0 or less: inside). */
export function outside(x: number, z: number, r: Rect): number {
  return Math.max(r.minX - x, x - r.maxX, r.minZ - z, z - r.maxZ);
}

/**
 * Where to set the next highlight up: one of `points` (where the traffic and
 * the passers-by are, so on a street with life about) at least `margin` m
 * outside the ground in view and within `reach` m of the camera at (x, z),
 * at random; into `out`, false if none is.
 */
export function stagingSpot(
  x: number,
  z: number,
  view: Rect,
  points: readonly { x: number; z: number }[],
  rand: () => number,
  out: { x: number; z: number },
  margin = STAGE_MARGIN,
  reach = STAGE_REACH,
): boolean {
  let seen = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (outside(p.x, p.z, view) < margin || len2(p.x - x, p.z - z) > reach) continue;
    // One pass, each fit equally likely.
    if (rand() * ++seen < 1) {
      out.x = p.x;
      out.z = p.z;
    }
  }
  return seen > 0;
}

// --- Leftovers -------------------------------------------------------------------

/** What the show asks of the city about a highlight it moved on from. */
export interface LeftoverStage<Id> {
  /** Is it still going (anything for end() to stop)? */
  going(id: Id): boolean;
  /** Would ending it now show (anything of it in view)? */
  seen(id: Id): boolean;
  /** End it (out of sight). */
  end(id: Id): void;
}

/**
 * Highlights the show moved on from before they were over: each ended as
 * soon as nothing of it is in view, else kept till then or the dark of the
 * cut to the next (endAll), so two never play on screen at once and
 * nothing vanishes in view.
 */
export class Leftovers<Id> {
  readonly ids: Id[] = [];

  constructor(private readonly stage: LeftoverStage<Id>) {}

  /** The show's done with `id`: ended now if it's out of view. */
  add(id: Id): void {
    const st = this.stage;
    if (this.ids.includes(id) || !st.going(id)) return;
    if (st.seen(id)) this.ids.push(id);
    else st.end(id);
  }

  /** Those over are let go, those out of view ended. */
  tidy(): void {
    const st = this.stage;
    const l = this.ids;
    for (let i = l.length - 1; i >= 0; i--) {
      if (!st.going(l[i])) l.splice(i, 1);
      else if (!st.seen(l[i])) {
        st.end(l[i]);
        l.splice(i, 1);
      }
    }
  }

  /** About to start `id` again: ended first if it's left over; false if that would show (not yet). */
  clear(id: Id): boolean {
    const i = this.ids.indexOf(id);
    if (i < 0) return true;
    if (this.stage.seen(id)) return false;
    this.stage.end(id);
    this.ids.splice(i, 1);
    return true;
  }

  /** In the dark of a cut: the lot. */
  endAll(): void {
    for (const id of this.ids) this.stage.end(id);
    this.ids.length = 0;
  }
}

// --- Cuts ----------------------------------------------------------------------------

/** A long cut: fade the city out over FADE_OUT, move the camera, fade back in over FADE_IN, s. */
export const FADE_OUT = 0.3;
export const FADE_IN = 0.5;
/** Closer than this (m) and on screen, the camera glides over instead of cutting. */
export const GLIDE_RANGE = 45;

/** Glide to a highlight `dist` m off (close by and on screen, nothing left over in view to end in the dark), or fade across? */
export function glides(dist: number, onScreen: boolean, leftovers: number): boolean {
  return leftovers === 0 && onScreen && dist <= GLIDE_RANGE;
}

/** How dark the city is `t` s into a cut (0 clear, 1 black); smooth at both ends. */
export function fadeAlpha(t: number): number {
  if (t < 0) return 0;
  if (t < FADE_OUT) return smooth(t / FADE_OUT);
  const u = (t - FADE_OUT) / FADE_IN;
  return u >= 1 ? 0 : 1 - smooth(u);
}

function smooth(u: number): number {
  return u * u * (3 - 2 * u);
}

// --- Framing -----------------------------------------------------------------------

/** The menu never takes more than this share of the width for framing (a narrow window). */
const MENU_SHARE_MAX = 0.7;

/**
 * Screen px from the centre to the middle of the free area right of the
 * menu column (its right edge `menuRight` px, in a `viewW` px wide view).
 */
export function freeCentreOffsetPx(menuRight: number, viewW: number): number {
  const m = Math.max(0, Math.min(menuRight, viewW * MENU_SHARE_MAX));
  return m / 2;
}

/**
 * Ground metres per screen px across the middle of the view, for the rig's
 * near-overhead camera: `height` m up, sat `tilt` × height back, vertical
 * FOV `fovDeg`, `aspect` width / height, `viewW` px wide. The ground line
 * through the look point is all at one depth, so this is exact there.
 */
export function groundPerPx(height: number, tilt: number, fovDeg: number, aspect: number, viewW: number): number {
  const depth = height * Math.sqrt(1 + tilt * tilt);
  const halfW = depth * Math.tan((fovDeg * Math.PI) / 360) * aspect;
  return viewW > 0 ? (2 * halfW) / viewW : 0;
}

/**
 * The camera's sideways shift for the title (px, eased so a layout change
 * or the menu closing doesn't jump the view); world() turns it into metres
 * to take off the camera's x (screen right is world +x).
 */
export class TitleFraming {
  px = 0;

  constructor(private readonly rate = 2.5) {}

  update(dt: number, menuRight: number, viewW: number): number {
    const want = freeCentreOffsetPx(menuRight, viewW);
    this.px += (want - this.px) * (1 - Math.exp(-this.rate * dt));
    return this.px;
  }

  snap(menuRight: number, viewW: number): void {
    this.px = freeCentreOffsetPx(menuRight, viewW);
  }

  /** The shift in metres for a camera `height` m up (see groundPerPx). */
  world(height: number, tilt: number, fovDeg: number, aspect: number, viewW: number): number {
    return this.px * groundPerPx(height, tilt, fovDeg, aspect, viewW);
  }
}

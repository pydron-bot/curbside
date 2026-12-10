/**
 * The title's highlights: now and then the attract camera leaves the
 * traffic it cruises with for something happening in the city (a police
 * chase, a street race, a fire and its truck, a turf war, an accident, the
 * ice cream van, a bus stop, a busker, a mugging, stray dogs after a
 * runner, and the V2 incidents: the cash van, chucking-out time, a funeral,
 * a burst hydrant, a conga, a film shoot; the street events: a
 * shoplifter, a runaway dog, a delivery rider; the street scenes: the
 * QUIET PLEASE march, roadworks, bin day, a parcel van; the night's only
 * at night, the day's by day),
 * follows it while it plays out and goes back to cruising. When
 * and which is ui/attractShow.ts (pure); this starts the scenes
 * (game/sceneStarter.ts, shared with the TEST menu) round a spot well out
 * of view (CityLife.stage), so nothing of one appears on screen, asks each
 * for its subject (Scene.subject) and fades a long cut once it's under way.
 *
 * The scene directed is CityLife.featured (nothing holds it off, its people
 * gather), everything else stays held by the title. One the show moves on
 * from before it's over (and any it set off) is ended (Highlight.end) as
 * soon as nothing of it is in view, else in the dark of the cut to the
 * next (a glide becomes a fade for it), so two never play on screen at
 * once and nothing vanishes in view; PLAY clears the lot (reset(), then
 * CityLife.reset with the run).
 */
import { areaNameAt } from '../world/districts';
import { AttractShow, FADE_IN, FADE_OUT, Leftovers, fadeAlpha, glides, stagingSpot, type ShowStage } from '../ui/attractShow';
import type { CityLife, Scene, Subject } from './cityLife';
import { DogWalkers } from './scenes/dogWalkers';
import { FireCrews } from './scenes/fireCrews';
import { TurfWar } from './scenes/turfWar';
import type { SceneId, SceneStarter } from './sceneStarter';
import { len2 } from '../core/len';
import { CASH_HOURS, FILM_HOURS, FUNERAL_HOURS, inHours } from '../systems/incidents';
import { BIN_HOURS, MARCH_HOURS, WORKS_HOURS } from '../systems/streetScenes';

export type HighlightId =
  | 'chase'
  | 'race'
  | 'fire'
  | 'turf'
  | 'accident'
  | 'iceCream'
  | 'bus'
  | 'busker'
  | 'mugging'
  | 'dogs'
  | 'cashRun'
  | 'kebab'
  | 'funeral'
  | 'hydrant'
  | 'conga'
  | 'filmShoot'
  | 'shoplift'
  | 'runaway'
  | 'delivery'
  | 'march'
  | 'roadworks'
  | 'binDay'
  | 'parcels';

interface Highlight {
  /** The caption's first half ("POLICE CHASE · NEON MILE"). */
  caption: string;
  /** Its scene's clock kind (CityLife.featured). */
  kind: string;
  /** What starts it (SceneStarter). */
  start: SceneId;
  /**
   * How it's ended if the show moves on before it's over: 'reset' its
   * scene; 'callOff' just this one (the turf war's crews walk off, the
   * runaway's walker goes: those scenes are more than the highlight);
   * null: it's always over by then (the dogs' runner flees for 9 s).
   */
  end: 'reset' | 'callOff' | null;
  /** Only shown at these hours (the title's clock), wrapping past midnight: the night's incidents at night. */
  hours?: readonly [number, number];
}

export const HIGHLIGHTS: Readonly<Record<HighlightId, Highlight>> = {
  chase: { caption: 'POLICE CHASE', kind: 'chase', start: 'chaseCar', end: 'reset' },
  race: { caption: 'STREET RACE', kind: 'race', start: 'race', end: 'reset' },
  fire: { caption: 'FIRE CALL', kind: 'fire', start: 'fire', end: 'reset' },
  turf: { caption: 'TURF WAR', kind: 'turf', start: 'turf', end: 'callOff' },
  accident: { caption: 'FENDER BENDER', kind: 'accident', start: 'accident', end: 'reset' },
  iceCream: { caption: 'ICE CREAM', kind: 'iceCream', start: 'iceCream', end: 'reset' },
  bus: { caption: 'NEXT BUS', kind: 'bus', start: 'bus', end: 'reset' },
  busker: { caption: 'STREET SHOW', kind: 'busker', start: 'busker', end: 'reset' },
  mugging: { caption: 'MUGGING', kind: 'mugging', start: 'mugging', end: 'reset' },
  dogs: { caption: 'STRAY DOGS', kind: 'dog', start: 'dogChase', end: null },
  cashRun: { caption: 'CASH RUN', kind: 'cashRun', start: 'cashRun', end: 'reset', hours: CASH_HOURS },
  kebab: { caption: 'CHUCKING-OUT TIME', kind: 'kebab', start: 'kebab', end: 'reset', hours: [22, 5] },
  funeral: { caption: 'FUNERAL', kind: 'funeral', start: 'funeral', end: 'reset', hours: FUNERAL_HOURS },
  hydrant: { caption: 'BURST MAIN', kind: 'hydrant', start: 'hydrant', end: 'reset' },
  conga: { caption: 'CONGA', kind: 'conga', start: 'conga', end: 'reset', hours: [19, 4] },
  filmShoot: { caption: 'ON SET', kind: 'filmShoot', start: 'filmShoot', end: 'reset', hours: FILM_HOURS },
  shoplift: { caption: 'SHOPLIFTER', kind: 'shoplift', start: 'shoplift', end: 'reset', hours: [9, 20] },
  runaway: { caption: 'RUNAWAY DOG', kind: 'dogBolt', start: 'dogBolt', end: 'callOff', hours: [6, 22] },
  delivery: { caption: 'DINNER RUSH', kind: 'delivery', start: 'delivery', end: 'reset', hours: [11, 22] },
  march: { caption: 'QUIET PLEASE', kind: 'march', start: 'march', end: 'reset', hours: MARCH_HOURS },
  roadworks: { caption: 'ROADWORKS', kind: 'roadworks', start: 'roadworks', end: 'reset', hours: WORKS_HOURS },
  binDay: { caption: 'BIN DAY', kind: 'binDay', start: 'binDay', end: 'reset', hours: BIN_HOURS },
  parcels: { caption: 'PARCEL RUSH', kind: 'parcels', start: 'parcels', end: 'reset', hours: [9, 19] },
};
const IDS = Object.keys(HIGHLIGHTS) as HighlightId[];
/** A chase is the scooter this share of the time. */
const BIKE_CHASE = 0.25;

export interface AttractHighlightsDeps {
  life: CityLife;
  starter: SceneStarter;
  rand: () => number;
  /** May one start now (the title is up)? */
  ready(): boolean;
  /** The title's hour, 0..24 (a night's incident only shows at night). */
  hour?(): number;
}

/** What the title camera should do this frame (step's answer). */
export type HighlightCue = 'cut' | 'jump' | 'release' | null;

export class AttractHighlights implements ShowStage<HighlightId> {
  readonly show: AttractShow<HighlightId>;
  /** What to watch (while watching): the scene's subject, kept still while the show lingers on it. */
  readonly subject: Subject = { x: 0, z: 0, vx: 0, vz: 0 };
  /** The caption for the highlight just cut to ("POLICE CHASE · NEON MILE"). */
  caption = '';
  /** How dark the title's fade is (0..1). */
  fade = 0;
  private cutT = -1;
  /** Highlights the show moved on from before they were over, still in view: ended once out of it, or in the dark of the next cut. */
  private readonly leftovers = new Leftovers<HighlightId>({
    going: (id) => this.going(id),
    seen: (id) => this.seen(id),
    end: (id) => this.end(id),
  });
  private tidy = 0;
  /** Highlights going on their own behind the title (the City's buses and ice cream van): not the show's to end. */
  private readonly ambient = new Set<HighlightId>();
  /** Since the show last had nothing going: anything else going is its doing (a race's police chase). */
  private busy = false;
  private readonly tmp: Subject = { x: 0, z: 0, vx: 0, vz: 0 };
  /** Where the next highlight is set up (CityLife.stage while it's cued). */
  private readonly staged: Subject = { x: 0, z: 0, vx: 0, vz: 0 };
  /** Where the traffic and the passers-by are (stagingSpot's candidates; reused). */
  private readonly points: { x: number; z: number }[] = [];

  constructor(private readonly d: AttractHighlightsDeps) {
    this.show = new AttractShow(IDS, d.rand);
  }

  /** Fading across to a highlight? */
  get cutting(): boolean {
    return this.cutT >= 0;
  }

  /** Following a highlight (the camera watches `subject`)? */
  get watching(): boolean {
    return this.show.phase === 'watch' || this.show.phase === 'linger';
  }

  /**
   * One frame behind the title (before the sim step: what a start puts down
   * is drawn where it is). 'cut': a highlight is under way close by (the
   * camera glides over); 'jump': mid-fade, put the camera on `subject`
   * now; 'release': back to cruising.
   */
  step(dt: number): HighlightCue {
    let cue: HighlightCue = this.show.step(dt, this);
    const life = this.d.life;
    if (cue === 'cut') {
      const staged = life.stage;
      life.stage = null;
      const s = this.subject;
      const id = this.show.current!;
      this.caption = `${HIGHLIGHTS[id].caption} · ${areaNameAt(s.x, s.z)}`;
      const at = life.d.focus();
      // What the last left running ends now if it's out of view; if not, in the dark of a fade (never two on screen).
      this.leftovers.tidy();
      // Far or off screen: fade across rather than fly (the scenes work round the stage till the camera's there).
      if (!glides(len2(s.x - at.x, s.z - at.z), life.inView(s.x, s.z, 4), this.leftovers.ids.length)) {
        this.cutT = 0;
        life.stage = staged;
      }
    }
    if (this.show.phase === 'linger') this.subject.vx = this.subject.vz = 0;
    if (this.cutT >= 0) {
      const was = this.cutT;
      this.cutT += dt;
      if (was < FADE_OUT && this.cutT >= FADE_OUT) {
        cue = 'jump';
        life.stage = null;
        // In the dark: whatever the last left running ends now.
        this.leftovers.endAll();
      }
      this.fade = fadeAlpha(this.cutT);
      if (this.cutT >= FADE_OUT + FADE_IN) {
        this.cutT = -1;
        this.fade = 0;
      }
    }
    if ((this.tidy -= dt) <= 0) {
      this.tidy = 1;
      this.tidyUp();
    }
    return cue;
  }

  /** Stop the show (PLAY, quit to title): no scene directed, back to a fresh wait. The run's CityLife.reset clears the scenes. */
  reset(): void {
    this.show.reset();
    this.d.life.featured = null;
    this.d.life.stage = null;
    this.leftovers.ids.length = 0;
    this.ambient.clear();
    this.busy = false;
    this.cutT = -1;
    this.fade = 0;
    this.caption = '';
  }

  // --- ShowStage ---

  ready(): boolean {
    return this.d.ready();
  }

  start(id: HighlightId): boolean {
    const { life, starter } = this.d;
    const h = HIGHLIGHTS[id];
    if (h.hours && !inHours(this.d.hour?.() ?? 13, h.hours)) return false;
    // Still going from last time, in view: not yet (ending it would show).
    if (!this.leftovers.clear(id)) return false;
    // Set up out of view, where the streets have life; the camera cuts there once it's under way.
    const at = life.d.focus();
    if (!this.stageSpot(at.x, at.z)) return false;
    const kind = id === 'chase' && this.d.rand() < BIKE_CHASE ? 'chaseBike' : h.start;
    life.featured = h.kind;
    life.stage = this.staged;
    this.busy = true;
    starter.start(kind, this.staged.x, this.staged.z, Math.atan2(at.vx, at.vz));
    if (!starter.ok) life.featured = life.stage = null;
    return starter.ok;
  }

  live(id: HighlightId): boolean {
    return this.sceneOf(id)?.subject?.(this.subject) ?? false;
  }

  stop(id: HighlightId): void {
    const life = this.d.life;
    life.featured = life.stage = null;
    // Out of view (one that never showed, set up out of it): ended now; else once it is, or in the dark of the next cut.
    this.leftovers.add(id);
    this.claim();
  }

  // --- Internals ---

  /** A staging spot (stagingSpot) for the camera at (x, z) into `staged`; false if there's none. */
  private stageSpot(x: number, z: number): boolean {
    const life = this.d.life;
    const pts = this.points;
    pts.length = 0;
    for (const c of life.d.population.crowd) if (c.agent.street && !c.agent.scene) pts.push(c.agent.s);
    for (const v of life.d.vehicles) if (v.ai && !v.scene && v.mesh.root.visible) pts.push(v.sim);
    return stagingSpot(x, z, life.view, pts, this.d.rand, this.staged);
  }

  private sceneOf(id: HighlightId): Scene | null {
    const { life, starter } = this.d;
    switch (id) {
      case 'chase':
        return life.chases;
      case 'race':
        return life.races;
      case 'fire':
        return FireCrews.of(life);
      case 'turf':
        return life.turfWar;
      case 'accident':
        return life.accidents;
      case 'dogs':
        return life.dogs;
      case 'runaway':
        return life.dogWalks;
      default:
        return starter.people(HIGHLIGHTS[id].start);
    }
  }

  /** Every second: what the show set off while cruising is claimed, leftovers out of view end; with nothing of the show's going, what's going is the city's own. */
  private tidyUp(): void {
    const show = this.show;
    if (this.busy && show.current === null) this.claim();
    this.leftovers.tidy();
    if (show.current !== null || this.leftovers.ids.length > 0) return;
    this.busy = false;
    this.ambient.clear();
    for (const id of IDS) if (this.going(id)) this.ambient.add(id);
  }

  /** Anything going that isn't the city's own or the current highlight is left over (what the show set off: a race's chase). */
  private claim(): void {
    for (const id of IDS) if (id !== this.show.current && !this.ambient.has(id)) this.leftovers.add(id);
  }

  /** Is `id` still going (anything for its end to stop)? */
  private going(id: HighlightId): boolean {
    const end = HIGHLIGHTS[id].end;
    const scene = this.sceneOf(id);
    if (!scene || !end) return false;
    // Called off: while it has something to show (its scene runs on without it).
    return end === 'callOff' ? (scene.subject?.(this.tmp) ?? false) : scene.running > 0;
  }

  /** End `id` (out of sight: what it had out goes, or walks on). */
  private end(id: HighlightId): void {
    const scene = this.sceneOf(id);
    if (HIGHLIGHTS[id].end === 'reset') scene?.reset();
    else if (scene instanceof TurfWar || scene instanceof DogWalkers) scene.callOff();
  }

  /** Might ending `id` now show something vanish: what it shows, a fire of its, or anyone or any car the scenes have out, in view? */
  private seen(id: HighlightId): boolean {
    const life = this.d.life;
    const s = this.sceneOf(id);
    if (s?.subject?.(this.tmp) && life.inView(this.tmp.x, this.tmp.z, 20)) return true;
    if (s instanceof FireCrews) for (const f of s.board.fires) if (f.alive && life.inView(f.x, f.z, 10)) return true;
    for (const c of life.people) if (life.inView(c.agent.s.x, c.agent.s.z, 4)) return true;
    for (const v of life.owned) if (v.mesh.root.visible && life.inView(v.sim.x, v.sim.z, 6)) return true;
    return false;
  }
}

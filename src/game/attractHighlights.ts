/**
 * The title's highlights: now and then the attract camera leaves the
 * traffic it cruises with for something happening in the city (a police
 * chase, a street race, a fire and its truck, a turf war, an accident, the
 * ice cream van, a bus stop, a busker, a mugging, stray dogs after a
 * runner, and the V2 incidents: the cash van, chucking-out time, a funeral,
 * a burst hydrant, a conga, a film shoot; the street events: a
 * shoplifter, a runaway dog, a delivery rider; the night's only at night),
 * follows it while it plays out and goes back to cruising. When
 * and which is ui/attractShow.ts (pure); this starts the scenes
 * (game/sceneStarter.ts, shared with the TEST menu) round a spot well out
 * of view (CityLife.stage), so nothing of one appears on screen, asks each
 * for its subject (Scene.subject) and fades a long cut once it's under way.
 *
 * The scene directed is CityLife.featured (nothing holds it off, its people
 * gather), everything else stays held by the title. A scene left running
 * when the show moves on is reset once nothing of it is in view, or in the
 * dark of the next cut; PLAY clears the lot (reset(), then CityLife.reset
 * with the run).
 */
import { areaNameAt } from '../world/districts';
import { AttractShow, FADE_IN, FADE_OUT, GLIDE_RANGE, fadeAlpha, stagingSpot, type ShowStage } from '../ui/attractShow';
import type { CityLife, Scene, Subject } from './cityLife';
import { FireCrews } from './scenes/fireCrews';
import type { SceneId, SceneStarter } from './sceneStarter';
import { len2 } from '../core/len';
import { CASH_HOURS, FILM_HOURS, FUNERAL_HOURS, inHours } from '../systems/incidents';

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
  | 'delivery';

interface Highlight {
  /** The caption's first half ("POLICE CHASE · NEON MILE"). */
  caption: string;
  /** Its scene's clock kind (CityLife.featured). */
  kind: string;
  /** What starts it (SceneStarter). */
  start: SceneId;
  /** Reset it once out of view if the show moves on before it's over (false: it winds down by itself). */
  clear: boolean;
  /** Only shown at these hours (the title's clock), wrapping past midnight: the night's incidents at night. */
  hours?: readonly [number, number];
}

export const HIGHLIGHTS: Readonly<Record<HighlightId, Highlight>> = {
  chase: { caption: 'POLICE CHASE', kind: 'chase', start: 'chaseCar', clear: true },
  race: { caption: 'STREET RACE', kind: 'race', start: 'race', clear: true },
  fire: { caption: 'FIRE CALL', kind: 'fire', start: 'fire', clear: false },
  turf: { caption: 'TURF WAR', kind: 'turf', start: 'turf', clear: false },
  accident: { caption: 'FENDER BENDER', kind: 'accident', start: 'accident', clear: true },
  iceCream: { caption: 'ICE CREAM', kind: 'iceCream', start: 'iceCream', clear: true },
  bus: { caption: 'NEXT BUS', kind: 'bus', start: 'bus', clear: true },
  busker: { caption: 'STREET SHOW', kind: 'busker', start: 'busker', clear: true },
  mugging: { caption: 'MUGGING', kind: 'mugging', start: 'mugging', clear: true },
  dogs: { caption: 'STRAY DOGS', kind: 'dog', start: 'dogChase', clear: false },
  cashRun: { caption: 'CASH RUN', kind: 'cashRun', start: 'cashRun', clear: true, hours: CASH_HOURS },
  kebab: { caption: 'CHUCKING-OUT TIME', kind: 'kebab', start: 'kebab', clear: true, hours: [22, 5] },
  funeral: { caption: 'FUNERAL', kind: 'funeral', start: 'funeral', clear: true, hours: FUNERAL_HOURS },
  hydrant: { caption: 'BURST MAIN', kind: 'hydrant', start: 'hydrant', clear: true },
  conga: { caption: 'CONGA', kind: 'conga', start: 'conga', clear: true, hours: [19, 4] },
  filmShoot: { caption: 'ON SET', kind: 'filmShoot', start: 'filmShoot', clear: true, hours: FILM_HOURS },
  shoplift: { caption: 'SHOPLIFTER', kind: 'shoplift', start: 'shoplift', clear: true, hours: [9, 20] },
  runaway: { caption: 'RUNAWAY DOG', kind: 'dogBolt', start: 'dogBolt', clear: false, hours: [6, 22] },
  delivery: { caption: 'DINNER RUSH', kind: 'delivery', start: 'delivery', clear: true, hours: [11, 22] },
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
  /** Scenes the show moved on from, still running: reset once out of view. */
  private readonly leftovers: Scene[] = [];
  private tidy = 0;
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
      // Far or off screen: fade across rather than fly (the scenes work round the stage till the camera's there).
      if (len2(s.x - at.x, s.z - at.z) > GLIDE_RANGE || !life.inView(s.x, s.z, 4)) {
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
        // In the dark: whatever the last left running goes now.
        for (const s of this.leftovers) s.reset();
        this.leftovers.length = 0;
      }
      this.fade = fadeAlpha(this.cutT);
      if (this.cutT >= FADE_OUT + FADE_IN) {
        this.cutT = -1;
        this.fade = 0;
      }
    }
    if ((this.tidy -= dt) <= 0) {
      this.tidy = 1;
      this.tidyLeftovers();
    }
    return cue;
  }

  /** Stop the show (PLAY, quit to title): no scene directed, back to a fresh wait. The run's CityLife.reset clears the scenes. */
  reset(): void {
    this.show.reset();
    this.d.life.featured = null;
    this.d.life.stage = null;
    this.leftovers.length = 0;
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
    // Its scene still winding down from last time, in view: not yet (resetting it would show).
    const scene = this.sceneOf(id);
    const left = scene ? this.leftovers.indexOf(scene) : -1;
    if (left >= 0) {
      if (this.seen(scene!)) return false;
      scene!.reset();
      this.leftovers.splice(left, 1);
    }
    // Set up out of view, where the streets have life; the camera cuts there once it's under way.
    const at = life.d.focus();
    if (!this.stageSpot(at.x, at.z)) return false;
    const kind = id === 'chase' && this.d.rand() < BIKE_CHASE ? 'chaseBike' : h.start;
    life.featured = h.kind;
    life.stage = this.staged;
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
    const scene = this.sceneOf(id);
    if (scene && HIGHLIGHTS[id].clear && scene.running > 0 && !this.leftovers.includes(scene)) this.leftovers.push(scene);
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

  /** Scenes the show moved on from: reset once nothing of them is in view (else in the dark of the next cut). */
  private tidyLeftovers(): void {
    const l = this.leftovers;
    for (let i = l.length - 1; i >= 0; i--) {
      if (l[i].running > 0 && this.seen(l[i])) continue;
      if (l[i].running > 0) l[i].reset();
      l.splice(i, 1);
    }
  }

  /** Might resetting `s` now show something vanish: what it shows, or anyone or any car the scenes have out, in view? */
  private seen(s: Scene): boolean {
    const life = this.d.life;
    if (s.subject?.(this.tmp) && life.inView(this.tmp.x, this.tmp.z, 20)) return true;
    for (const c of life.people) if (life.inView(c.agent.s.x, c.agent.s.z, 4)) return true;
    for (const v of life.owned) if (v.mesh.root.visible && life.inView(v.sim.x, v.sim.z, 6)) return true;
    return false;
  }
}

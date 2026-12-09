import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Rect } from '../world/city';
import { LAMP_ARM } from '../world/streetLamps';
import type { PoleItem } from '../systems/poles';
import { TOPPLE_TIME, toppleAngle } from '../systems/poles';
import type { Effects } from './effects';
import { PHASE_DARK, type PropBatch } from './propBatch';
import { OUT_LAMP_SLOTS, setLampsOut, worldUniforms } from './shaderLib';
import type { WorldProps } from './worldProps';

/** How long each pole is from foot to tip, m (a lamp's head at 5.9 m, a signal's top at 4.2). */
const LENGTH: Readonly<Record<string, number>> = { streetlamp: 6, traffic_light: 4.4 };
/** The snapped foot slides on this far the way it falls, m. */
const SLIDE = 0.5;

interface Fallen {
  item: PoleItem;
  family: PropBatch;
  dx: number;
  dz: number;
  /** How far it turns about itself as it falls (so an arm lands on its side, not pointing at the sky), radians. */
  twist: number;
  age: number;
  landed: boolean;
  /** A lamp: where its head hung (its light is out). */
  lamp: boolean;
  hx: number;
  hz: number;
}

/**
 * Poles a car knocked down (systems/poles.ts), drawn: the standing prop is
 * hidden and a copy of it topples about its foot the way it was hit, lands
 * with a puff of dust (a lamp's head popping in sparks) and lies there,
 * dark (PHASE_DARK: no lamp glow, no lit lenses), until the pole stands
 * back up. A lamp's light goes out with it: its head is put out in the
 * shaders' street light (setLampsOut, a uniform) and, in the city, its halo
 * squashed (Look.setLampHalo); a traffic light's lens glows go. The copies
 * are dynamic instances in their own family (no extra draw call).
 */
export class PoleFx {
  private readonly down: Fallen[] = [];
  private readonly m = new Matrix4();
  private readonly qYaw = new Quaternion();
  private readonly qTilt = new Quaternion();
  private readonly axis = new Vector3();
  private readonly up = new Vector3(0, 1, 0);
  private readonly p = new Vector3();
  private readonly s = new Vector3(1, 1, 1);
  /** Heads whose light is out, x, z pairs (setLampsOut). */
  private readonly out = new Float32Array(OUT_LAMP_SLOTS * 2);
  /** Lamps lying: more than OUT_LAMP_SLOTS, and the ones nearest the view are put out each frame. */
  private lamps = 0;
  /** lightsOut's scratch: the slot farthest from the view and how far (squared). */
  private worst = 0;
  private worstD = -1;
  private lastTime = -1;

  constructor(
    private readonly props: WorldProps,
    private readonly effects: Effects,
    private readonly halo: { setLampHalo(x: number, z: number, on: boolean): void },
  ) {}

  /** `item` was knocked down, falling toward (dx, dz) (a unit vector). */
  topple(item: PoleItem, dx: number, dz: number): void {
    this.props.knock(item.id);
    const lamp = item.kind === 'streetlamp';
    const family = lamp ? this.props.lamps : this.props.street;
    const hx = item.x + Math.sin(item.heading) * LAMP_ARM;
    const hz = item.z + Math.cos(item.heading) * LAMP_ARM;
    // The arm ends up across the fall, whichever way round is nearer.
    let twist = wrapAngle(Math.atan2(dz, -dx) - item.heading);
    if (Math.abs(twist) > Math.PI / 2) twist = wrapAngle(twist + Math.PI);
    this.down.push({ item, family, dx, dz, twist, age: 0, landed: false, lamp, hx, hz });
    // Snapped at the foot: metal shearing, a little dust.
    this.effects.sparks(item.x, 0.5, item.z, 10, 3, 9, dx, dz);
    this.effects.dustRing(item.x, item.z, 6, 0.4, 2);
    if (lamp) {
      this.halo.setLampHalo(hx, hz, false);
      this.lamps++;
      this.lightsOut(item.x, item.z);
    } else if (item.kind === 'traffic_light') this.props.setSignalDown(item.id, true);
  }

  /** `item` stands back up (out of view a while, or a fresh run). */
  lift(item: PoleItem): void {
    const i = this.down.findIndex((f) => f.item.id === item.id);
    if (i < 0) return;
    const f = this.down[i];
    this.down.splice(i, 1);
    this.props.restore(item.id);
    this.relight(f);
  }

  /** Forget every fallen pole, lights back on (the map editor's live rebuild has stood the props back up). */
  clear(): void {
    for (const f of this.down) this.relight(f);
    this.down.length = 0;
    this.lamps = 0;
    setLampsOut(this.out, 0);
  }

  /** Per frame, between the props' begin() and end() (a Look glow source): the falls and the lying copies. */
  update(view: Rect): void {
    const now = worldUniforms.uTime.value;
    const dt = this.lastTime < 0 ? 0 : Math.min(0.1, Math.max(0, now - this.lastTime));
    this.lastTime = now;
    if (this.lamps > OUT_LAMP_SLOTS) this.lightsOut((view.minX + view.maxX) / 2, (view.minZ + view.maxZ) / 2);
    for (let i = 0; i < this.down.length; i++) {
      const f = this.down[i];
      const k = f.item;
      f.age += dt;
      const len = LENGTH[k.kind] ?? 5;
      if (!f.landed && f.age >= TOPPLE_TIME) {
        f.landed = true;
        const tx = k.x + f.dx * (len + SLIDE);
        const tz = k.z + f.dz * (len + SLIDE);
        this.effects.dustRing(tx, tz, 8, 0.6, 2.8);
        if (f.lamp) this.effects.sparks(tx, 0.3, tz, 12, 2, 6, 0, 0);
      }
      if (k.x < view.minX - len - 4 || k.x > view.maxX + len + 4 || k.z < view.minZ - len - 4 || k.z > view.maxZ + len + 4) continue;
      // Turned to its heading, then tipped about its foot toward (dx, dz): about up × (dx, 0, dz).
      const fall = Math.min(1, f.age / TOPPLE_TIME);
      const slide = SLIDE * fall;
      this.qYaw.setFromAxisAngle(this.up, k.heading + f.twist * fall);
      this.qTilt.setFromAxisAngle(this.axis.set(f.dz, 0, -f.dx), toppleAngle(f.age));
      this.qTilt.multiply(this.qYaw);
      this.m.compose(this.p.set(k.x + f.dx * slide, 0, k.z + f.dz * slide), this.qTilt, this.s);
      f.family.addMatrix(k.kind, this.m, PHASE_DARK);
    }
  }

  private relight(f: Fallen): void {
    if (f.lamp) {
      this.halo.setLampHalo(f.hx, f.hz, true);
      this.lamps--;
      this.lightsOut(f.item.x, f.item.z);
    } else if (f.item.kind === 'traffic_light') this.props.setSignalDown(f.item.id, false);
  }

  /** Put out the lying lamps' heads: all of them, or past OUT_LAMP_SLOTS the ones nearest (x, z). Allocates nothing. */
  private lightsOut(x: number, z: number): void {
    const out = this.out;
    let n = 0;
    for (const f of this.down) {
      if (!f.lamp) continue;
      if (n < OUT_LAMP_SLOTS) {
        out[n * 2] = f.hx;
        out[n * 2 + 1] = f.hz;
        if (++n === OUT_LAMP_SLOTS) this.findFarthest(x, z);
        continue;
      }
      if ((f.hx - x) ** 2 + (f.hz - z) ** 2 >= this.worstD) continue;
      out[this.worst * 2] = f.hx;
      out[this.worst * 2 + 1] = f.hz;
      this.findFarthest(x, z);
    }
    setLampsOut(out, n);
  }

  /** The slot in `out` farthest from (x, z) into worst / worstD (its distance squared). */
  private findFarthest(x: number, z: number): void {
    this.worst = 0;
    this.worstD = -1;
    for (let i = 0; i < OUT_LAMP_SLOTS; i++) {
      const d = (this.out[i * 2] - x) ** 2 + (this.out[i * 2 + 1] - z) ** 2;
      if (d > this.worstD) {
        this.worstD = d;
        this.worst = i;
      }
    }
  }
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

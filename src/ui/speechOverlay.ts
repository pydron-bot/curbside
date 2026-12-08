/**
 * Speech bubbles over Low Key's islanders (game/barks.ts): their first name
 * and the line, hung over their head and following them. A fixed pool of
 * MAX_BUBBLES elements over the canvas, the same way as the playtest labels
 * (ui/labelsOverlay.ts): text written only when a bubble starts, every
 * frame a projection and a transform from a per-pixel string cache, so
 * steady play allocates nothing.
 */
import './speech.css';
import { Vector3, type Camera } from 'three';
import { MAX_BUBBLES, type Barks, type Bubble } from '../game/barks';
import type { Islander } from '../game/islanders';
import type { CrowdPed } from '../game/population';

/** Over a person's feet, m (above the playtest labels' 2.05). */
const UP = 2.35;
/** Fades in and out over this long, s. */
const FADE = 0.18;
/** Hidden past the screen's edges by this, px. */
const EDGE = 60;
const OFF = 256;
/** Size estimates (speech.css): widest bubble, per character of 11.5 px type, padding, the name row, a line, px. */
const MAX_W = 190;
const CHAR_W = 6.4;
const PAD_W = 16;
const PAD_H = 7;
const NAME_H = 11;
const LINE_H = 14.5;
/** Between stacked bubbles (their tails included), px. */
const STACK_GAP = 8;
const LIMIT = 4096;

const TX: string[] = [];
const TY: string[] = [];
/** Across on the outer box, down on the inner one: two small caches, not one per (x, y). */
const tx = (px: number): string => (TX[px + OFF] ??= `translate3d(${px}px,0,0)`);
const ty = (py: number): string => (TY[py + OFF] ??= `translateY(${py}px)`);
const OPACITY: string[] = Array.from({ length: 11 }, (_, i) => String(i / 10));

interface Slot {
  readonly el: HTMLElement;
  readonly box: HTMLElement;
  readonly name: HTMLElement;
  readonly text: HTMLElement;
  bubble: Bubble | null;
  shown: boolean;
  /** Its size, estimated from the text (nothing is measured), and where it's drawn this frame, px. */
  half: number;
  tall: number;
  x: number;
  y: number;
  opacity: number;
}

export interface SpeechDeps {
  camera(): Camera;
  barks: Barks;
  people: readonly Islander[];
  crowd: readonly CrowdPed[];
}

export class SpeechOverlay {
  private readonly slots: Slot[] = [];
  private readonly p = new Vector3();

  constructor(
    parent: HTMLElement,
    private readonly d: SpeechDeps,
  ) {
    const layer = document.createElement('div');
    layer.id = 'speech';
    for (let i = 0; i < MAX_BUBBLES; i++) {
      const el = document.createElement('div');
      el.className = 'say';
      el.hidden = true;
      const box = document.createElement('div');
      const name = document.createElement('b');
      const text = document.createElement('span');
      box.append(name, text);
      el.append(box);
      layer.append(el);
      this.slots.push({ el, box, name, text, bubble: null, shown: false, half: 0, tall: 0, x: 0, y: 0, opacity: -1 });
    }
    parent.append(layer);
  }

  /** Every frame after the render: `w`×`h` px; `active` false (the title, a menu) hides them. */
  update(w: number, h: number, active: boolean): void {
    const bubbles = this.d.barks.bubbles;
    const cam = this.d.camera();
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      const b = active && i < bubbles.length ? bubbles[i] : null;
      if (b !== s.bubble) {
        s.bubble = b;
        if (b) {
          s.name.textContent = this.d.people[b.id].first;
          s.text.textContent = b.text;
          const wide = Math.min(MAX_W, b.text.length * CHAR_W + PAD_W);
          s.half = wide / 2;
          s.tall = NAME_H + Math.ceil((b.text.length * CHAR_W) / (MAX_W - PAD_W)) * LINE_H + PAD_H;
        }
      }
      const ped = b ? this.pedOf(b.id) : null;
      let visible = ped !== null && ped.model.root.visible;
      if (visible) {
        const at = ped!.model.root.position;
        const p = this.p.set(at.x, UP, at.z).project(cam);
        const x = Math.round((p.x + 1) * 0.5 * w);
        let y = Math.round((1 - p.y) * 0.5 * h);
        // Two people talking side by side: the later bubble goes up over the earlier one.
        for (let j = 0; j < i; j++) {
          const o = this.slots[j];
          if (o.shown && Math.abs(x - o.x) < s.half + o.half && y > o.y - o.tall && y - s.tall < o.y) y = o.y - o.tall - STACK_GAP;
        }
        s.x = x;
        s.y = y;
        visible = p.z < 1 && x > -EDGE && x < w + EDGE && y > -EDGE && y < h + EDGE && x < LIMIT && y < LIMIT;
        if (visible) {
          s.el.style.transform = tx(x);
          s.box.style.transform = ty(y);
        }
      }
      if (visible !== s.shown) {
        s.shown = visible;
        s.el.hidden = !visible;
      }
      if (visible) {
        const k = Math.min(1, b!.age / FADE, (b!.life - b!.age) / FADE);
        const o = Math.max(0, Math.round(k * 10));
        if (o !== s.opacity) {
          s.opacity = o;
          s.el.style.opacity = OPACITY[o];
        }
      }
    }
  }

  private pedOf(id: number): CrowdPed | null {
    for (const c of this.d.crowd) if (c.islander === id) return c;
    return null;
  }
}

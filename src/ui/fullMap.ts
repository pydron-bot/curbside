import type { GameAudio } from '../audio/gameAudio';
import type { InputDevice, NavCommand } from '../core/input';
import type { MapView } from '../game/mapView';
import type { Area } from '../world/areas';
import { areaNameAt } from '../world/districts';
import { WORLD_BOUNDS } from '../world/worldBounds';
import type { FrontDoor } from './frontDoor';
import { MAP_EXTENT, MAP_PX_PER_M } from './cityMap';
import { areaLabels, mapKey, openView, panView, sampledLabels, zoomStep, zoomView, type MapLabel } from './fullMapModel';
import { ICONS } from './icons';
import { MenuNav, overlay, type Panel } from './menu';
import { WAYPOINT, blipMark, dot, flag, playerArrow, type Radar } from './radar';
import { roadRoute } from './radarRoute';
import './fullMap.css';

export interface FullMapHooks {
  /** Where the player is and which way they face (vehicle convention). */
  player(): { x: number; z: number; heading: number };
  /** The areas' names and where they go (asked as the map opens). */
  labels(): readonly MapLabel[];
  /** The area's name at (x, z), '' on a map without names. */
  areaName(x: number, z: number): string;
}

/** Most canvas px per CSS px (as the radar). */
const MAX_DPR = 2;
/** Arrow keys / the stick move the view this share of its shorter side. */
const NUDGE = 0.18;
/** One wheel notch (100 px of deltaY) zooms by this. */
const WHEEL_ZOOM = 1.25;
const OUTSIDE = '#090b10';

/** Arrows pan and Enter zooms; the buttons are for pointers. */
class MapNav extends MenuNav {
  constructor(
    root: HTMLElement,
    private readonly onCmd: (cmd: NavCommand) => void,
  ) {
    super(root);
  }

  override handle(cmd: NavCommand): void {
    this.onCmd(cmd);
  }
}

/**
 * MAP in the pause menu: the whole map (the radar's own picture of it,
 * cityMap.ts / islandMap.ts), the areas' names, the radar's markers, the
 * waypoint and its route, and the player, full screen. Drag or arrows to
 * move, pinch, wheel, +/- or Enter to zoom; it opens on the player. Not a
 * teleport. Drawn only when the view changes (the game is paused): no
 * draw calls, nothing per frame.
 */
export class FullMap implements Panel {
  readonly root: HTMLElement;
  readonly nav: MenuNav;
  readonly sheet = true;
  private readonly canvas: HTMLCanvasElement;
  private readonly where: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly keyEl: HTMLElement;
  private readonly keyBtn: HTMLButtonElement;
  private view: MapView = { cx: 0, cz: 0, scale: 1, width: 1, height: 1 };
  private dpr = 1;
  private labels: readonly MapLabel[] = [];
  private onClose: () => void = () => {};
  private frame = 0;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private readonly route: number[] = [];
  private keyShown: boolean | null = null;
  private readonly offs: Array<() => void> = [];

  constructor(
    parent: HTMLElement,
    private readonly audio: GameAudio,
    private readonly radar: Radar,
    private readonly hooks: FullMapHooks,
  ) {
    const { root, card } = overlay('fullmap', 'ui-sheet');
    this.root = root;
    this.nav = new MapNav(root, (cmd) => this.command(cmd));
    card.innerHTML = `
      <header class="sheet-head fullmap-head"><h2>MAP</h2><span class="fullmap-where"></span><span class="fullmap-hint"></span></header>
      <div class="fullmap-body"><canvas></canvas><div class="fullmap-key" hidden></div></div>`;
    const head = card.querySelector('.sheet-head')!;
    this.where = card.querySelector('.fullmap-where')!;
    this.hint = card.querySelector('.fullmap-hint')!;
    this.canvas = card.querySelector('canvas')!;
    this.keyEl = card.querySelector('.fullmap-key')!;
    const button = (label: string, svg: string, cls: string, activate: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.className = cls;
      b.setAttribute('aria-label', label);
      b.title = label;
      b.innerHTML = svg;
      head.append(b);
      this.nav.add({ el: b, activate });
      return b;
    };
    button('Zoom out', ICONS.zoomOut, 'fullmap-btn', () => this.zoomBy(1 / 1.6));
    button('Zoom in', ICONS.zoomIn, 'fullmap-btn', () => this.zoomBy(1.6));
    button('Back to you', ICONS.target, 'fullmap-btn', () => this.centre());
    this.keyBtn = button('Key', '<b>KEY</b>', 'fullmap-btn fullmap-keybtn', () => this.showKey(!this.keyShown));
    button('Close', ICONS.close, 'sheet-close', () => this.back());

    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture?.(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      c.classList.add('dragging');
    });
    c.addEventListener('pointermove', (e) => this.move(e));
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size === 0) c.classList.remove('dragging');
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    // No click from a touch on the map (it would land on whatever is under the sheet once it closes).
    c.addEventListener('touchend', (e) => e.preventDefault());
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const r = c.getBoundingClientRect();
        const lines = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
        this.zoomAt(e.clientX - r.left, e.clientY - r.top, WHEEL_ZOOM ** (-(e.deltaY * lines) / 100));
      },
      { passive: false },
    );
    parent.append(root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(onClose: () => void, device: InputDevice): void {
    this.onClose = onClose;
    this.root.hidden = false;
    this.labels = this.hooks.labels();
    this.hint.textContent = device === 'touch' ? 'DRAG TO MOVE · PINCH TO ZOOM' : device === 'gamepad' ? 'STICK MOVES · Ⓐ ZOOMS · Ⓑ BACK' : 'DRAG OR ARROWS · WHEEL OR +/− · ESC BACK';
    this.fillKey();
    // The key starts open where there's room for it beside the map.
    if (this.keyShown === null) this.keyShown = window.innerWidth >= 1000;
    this.showKey(this.keyShown);
    this.nav.showFocus(false);
    const p = this.hooks.player();
    this.where.textContent = this.hooks.areaName(p.x, p.z);
    this.resize();
    this.view = openView(this.view.width, this.view.height, WORLD_BOUNDS, p.x, p.z);
    this.listen(window, 'resize', () => {
      this.resize();
      this.redraw();
    });
    this.listen(window, 'keydown', (e) => this.key(e as KeyboardEvent));
    this.audio.ui('click');
    this.draw();
  }

  hide(): void {
    if (this.root.hidden) return;
    this.root.hidden = true;
    this.pointers.clear();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    for (const off of this.offs.splice(0)) off();
  }

  back(): void {
    if (this.root.hidden) return;
    this.hide();
    this.audio.ui('back');
    this.onClose();
  }

  /** For tests: the view (CSS px, world m). */
  get state(): Readonly<MapView> {
    return this.view;
  }

  private listen(t: EventTarget, type: string, fn: (e: Event) => void): void {
    t.addEventListener(type, fn);
    this.offs.push(() => t.removeEventListener(type, fn));
  }

  private command(cmd: NavCommand): void {
    const step = Math.min(this.view.width, this.view.height) * NUDGE;
    if (cmd === 'confirm') zoomStep(this.view, WORLD_BOUNDS);
    else if (cmd === 'left') panView(this.view, step, 0, WORLD_BOUNDS);
    else if (cmd === 'right') panView(this.view, -step, 0, WORLD_BOUNDS);
    else if (cmd === 'up') panView(this.view, 0, step, WORLD_BOUNDS);
    else if (cmd === 'down') panView(this.view, 0, -step, WORLD_BOUNDS);
    this.redraw();
  }

  /** + / − zoom, 0 or C back to the player (arrows, Enter and Esc come through FrontDoor). */
  private key(e: KeyboardEvent): void {
    if (e.code === 'Equal' || e.code === 'NumpadAdd') this.zoomBy(1.6);
    else if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.zoomBy(1 / 1.6);
    else if (e.code === 'Digit0' || e.code === 'Numpad0' || e.code === 'KeyC') this.centre();
  }

  private zoomBy(f: number): void {
    this.zoomAt(this.view.width / 2, this.view.height / 2, f);
  }

  private zoomAt(sx: number, sy: number, f: number): void {
    zoomView(this.view, sx, sy, f, WORLD_BOUNDS);
    this.redraw();
  }

  private centre(): void {
    const p = this.hooks.player();
    this.view = openView(this.view.width, this.view.height, WORLD_BOUNDS, p.x, p.z);
    this.redraw();
  }

  /** One finger or the mouse drags; two pinch (zoom about their middle) and drag together. */
  private move(e: PointerEvent): void {
    const was = this.pointers.get(e.pointerId);
    if (!was) return;
    const r = this.canvas.getBoundingClientRect();
    if (this.pointers.size === 1) {
      panView(this.view, e.clientX - was.x, e.clientY - was.y, WORLD_BOUNDS);
    } else if (this.pointers.size === 2) {
      let other = was;
      for (const [id, p] of this.pointers) if (id !== e.pointerId) other = p;
      const before = Math.hypot(was.x - other.x, was.y - other.y);
      const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      const mx = (e.clientX + other.x) / 2 - r.left;
      const my = (e.clientY + other.y) / 2 - r.top;
      panView(this.view, (e.clientX - was.x) / 2, (e.clientY - was.y) / 2, WORLD_BOUNDS);
      if (before > 8) zoomView(this.view, mx, my, after / before, WORLD_BOUNDS);
    }
    was.x = e.clientX;
    was.y = e.clientY;
    this.redraw();
  }

  private showKey(on: boolean): void {
    this.keyShown = on;
    this.keyEl.hidden = !on;
    this.keyBtn.classList.toggle('on', on);
  }

  /** The key: what's on the map now. */
  private fillKey(): void {
    const entries = mapKey(this.radar.allBlips, this.radar.waypointAt !== null, WAYPOINT, '#ffffff');
    this.keyEl.textContent = '';
    for (const e of entries) {
      const row = document.createElement('div');
      const mark = document.createElement('i');
      mark.style.background = e.colour;
      mark.textContent = e.icon;
      const text = document.createElement('span');
      text.textContent = e.text;
      row.append(mark, text);
      this.keyEl.append(row);
    }
  }

  private resize(): void {
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    this.dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    const v = this.view;
    v.width = w;
    v.height = h;
    zoomView(v, w / 2, h / 2, 1, WORLD_BOUNDS);
  }

  private redraw(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (!this.root.hidden) this.draw();
    });
  }

  private draw(): void {
    const g = this.canvas.getContext('2d');
    if (!g) return;
    const v = this.view;
    const d = this.dpr;
    const k = v.scale * d; // canvas px per m
    const ox = (v.width / 2) * d - v.cx * k;
    const oy = (v.height / 2) * d - v.cz * k;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = OUTSIDE;
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    // The radar's picture of the map, ±MAP_EXTENT m at MAP_PX_PER_M.
    const s = k / MAP_PX_PER_M;
    g.imageSmoothingEnabled = true;
    g.setTransform(s, 0, 0, s, ox - MAP_EXTENT * k, oy - MAP_EXTENT * k);
    g.drawImage(this.radar.mapImage(), 0, 0);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const X = (x: number) => ox + x * k;
    const Y = (z: number) => oy + z * k;

    const search = this.radar.searchArea;
    if (search) {
      g.beginPath();
      g.arc(X(search.x), Y(search.z), search.r * k, 0, Math.PI * 2);
      g.globalAlpha = 0.18;
      g.fillStyle = '#ff3b4f';
      g.fill();
      g.globalAlpha = 0.8;
      g.lineWidth = 1.5 * d;
      g.strokeStyle = '#ff3b4f';
      g.stroke();
      g.globalAlpha = 1;
    }

    // The areas' names, under the markers.
    g.font = `italic 900 ${Math.round(13 * d)}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = 3.5 * d;
    g.strokeStyle = 'rgba(4, 4, 10, 0.85)';
    g.fillStyle = 'rgba(236, 232, 255, 0.92)';
    for (const l of this.labels) {
      g.strokeText(l.name, X(l.x), Y(l.z));
      g.fillText(l.name, X(l.x), Y(l.z));
    }

    const p = this.hooks.player();
    const w = this.radar.waypointAt;
    if (w) {
      const n = roadRoute(p.x, p.z, w.x, w.z, this.route);
      const r = this.route;
      g.beginPath();
      for (let i = 0; i < n; i++) (i === 0 ? g.moveTo : g.lineTo).call(g, X(r[2 * i]), Y(r[2 * i + 1]));
      g.lineCap = 'round';
      g.strokeStyle = 'rgba(0, 0, 0, 0.55)';
      g.lineWidth = 5 * d;
      g.stroke();
      g.strokeStyle = WAYPOINT;
      g.lineWidth = 2.6 * d;
      g.setLineDash([5 * d, 4 * d]);
      g.stroke();
      g.setLineDash([]);
    }

    for (const b of this.radar.allBlips) blipMark(g, X(b.x), Y(b.z), b.size * 1.2 * d, b.colour, b.icon, d);
    if (w) flag(g, X(w.x), Y(w.z), d * 1.2);

    // The player: a halo so the arrow is found at a glance, then the radar's arrow.
    dot(g, X(p.x), Y(p.z), 13 * d, 'rgba(46, 230, 255, 0.28)', d * 0.6);
    playerArrow(g, X(p.x), Y(p.z), p.heading, d * 1.5);
  }
}

/** The City's district names are placed by sampling them this far apart, m. */
const DISTRICT_STEP = 24;

/**
 * MAP in the pause menu. `areas`: a map file's named areas (a graph world),
 * or null on the grid City (its districts are named instead).
 */
export function mountFullMap(frontDoor: FrontDoor, audio: GameAudio, radar: Radar, areas: readonly Area[] | null, player: FullMapHooks['player'], device: () => InputDevice): FullMap {
  let placed: readonly MapLabel[] | null = null;
  const map = new FullMap(document.body, audio, radar, {
    player,
    // A map file's areas don't change in play; the City's districts can (the grid editor paints them).
    labels: () => (areas ? (placed ??= areaLabels(areas)) : sampledLabels(areaNameAt, WORLD_BOUNDS, DISTRICT_STEP)),
    areaName: (x, z) => (areas && areas.length === 0 ? '' : areaNameAt(x, z)),
  });
  frontDoor.pause.setMap(() => {
    frontDoor.openPanel(map);
    map.open(() => frontDoor.closePanel(map), device());
  });
  return map;
}

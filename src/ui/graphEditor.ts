/**
 * TEST → MAP → MAP EDITOR on a road-graph world (desktop): the map file's
 * editor (docs/systems/map-editor.md). Opens the map this page plays (Low
 * Key, the test lake, or a player's map), or a NEW MAP, top-down on a
 * canvas: roads (junctions, curves, an edge's and a junction's panel),
 * shapes (land, sand, water, named areas), lots, pads, piers, boats,
 * parking, props and fills, the spawn and stations, and the content
 * (places, payphones, frenzies, packages, races). CHECKS lists what the
 * reader would drop and what would play badly, CHANGES what's different
 * from the map as opened; IMPORT / EXPORT the file; PLAY ON boots the game
 * on it (a player's map kept on this device, world/customMaps.ts).
 *
 * The logic is game/graphEditor.ts (edits), graphEditorPick.ts (geometry,
 * hit-testing) and graphEditorChecks.ts; this draws and wires it.
 */
import type { GameAudio } from '../audio/gameAudio';
import { History } from '../game/editHistory';
import {
  LOT_KINDS,
  PLACE_ROLES,
  ROAD_STYLES,
  SURFACE_KINDS,
  addArea,
  addEdge,
  addNode,
  addRace,
  addSurface,
  canTurn,
  clearProps,
  controlPoints,
  deleteSelection,
  edgeById,
  edgesAt,
  fillProps,
  insertRacePointAt,
  insertVertexAt,
  insertViaAt,
  itemAt,
  itemMovable,
  mapIdFrom,
  mergeNodes,
  moveSelection,
  newMap,
  nodeById,
  oneWayOf,
  place,
  reorderShape,
  reverseRace,
  sameSel,
  selectionExists,
  selectionPoint,
  setArea,
  setDeck,
  setEdge,
  setEdgeStyle,
  setItem,
  setLanes,
  setMeta,
  setNode,
  setRace,
  setSurfaceKind,
  shapeById,
  splitEdge,
  straighten,
  translateShape,
  turnSelection,
  usersOf,
  type GraphSel,
  type ItemList,
  type NewMapStart,
  type OneWay,
  type Placeable,
  type Point,
} from '../game/graphEditor';
import { checkMap, mapChanges, revertChange, type MapCheck, type MapChange } from '../game/graphEditorChecks';
import { CurveCache, PROPS_FROM_SCALE, RoadIndex, ghostAt, ghostsOf, groundAt, handlesOf, inRect, isWet, nextPick, nodeNear, picksAt, pierRect, rectCorners, roadPointAt, type Ghost } from '../game/graphEditorPick';
import { fitBox, panBy, toWorld, zoomAt, type MapView } from '../game/mapView';
import { CUSTOM_MAP_KEY, customMapId, customWorldId, listCustomMaps, readCustomMapText, removeCustomMap, writeCustomMapText } from '../world/customMaps';
import { DISTRICTS, DISTRICT_NAMES, type District } from '../world/districts';
import { SIGNS, WALLS, ROOFS, type LotKind } from '../world/lowKey';
import type { ContentFrenzy, ContentPlace, PlaceRole } from '../world/mapContent';
import { MAP_MAX_EXTENT, mapExtent, parseMapFile, serializeMapFile, type MapEdge, type MapFile, type MapLot, type SurfaceKind } from '../world/mapFile';
import type { RoadKind } from '../world/roadGraph';
import { lowKeyMap, testLakeMap, shippedMap } from '../world/shippedMaps';
import { STREET_PROP_KINDS, type StreetPropKind } from '../world/streetProps';
import { FRENZY_GIFTS, FRENZY_GOALS, FRENZY_LIMITS } from '../game/modes/frenzyLimits';
import type { FrenzyGoal } from '../game/modes/frenzies';
import { DISTRICT_HUE } from './cityMap';
import { ICONS } from './icons';
import { MenuNav, type Panel } from './menu';
import './mapEditor.css';
import './graphEditor.css';

/** A press that moves less than this is a click, px. */
const CLICK_SLOP = 4;
/** A destructive button's first press arms it for this long, ms. */
const CONFIRM_MS = 3000;
const TOAST_MS = 3200;
/** The checks run this long after the last edit (they take ~0.1 s on Low Key), ms. */
const CHECK_MS = 250;
const TURN = Math.PI / 8;
/** Room round the map the view can pan into, m. */
const PAN_ROOM = 400;
/** The shipped maps the editor opens (read when it asks). */
const editorMaps = (): readonly MapFile[] => [lowKeyMap(), testLakeMap()];

type Tool = 'select' | 'road' | 'shape' | 'area' | 'race';
type Side = 'map' | 'new' | 'open';

const TOOLS: ReadonlyArray<{ id: Tool; label: string; key: string; hint: string }> = [
  { id: 'select', label: 'SELECT', key: '1', hint: 'Click to select, drag to move' },
  { id: 'road', label: 'ROAD', key: '2', hint: 'Click to lay junctions joined by road; click a road to put a junction on it' },
  { id: 'shape', label: 'SHAPE', key: '3', hint: 'Land, sand or water: click the corners, Enter or the first corner closes' },
  { id: 'area', label: 'AREA', key: '4', hint: 'A named area: click the corners, Enter closes' },
  { id: 'race', label: 'RACE', key: '5', hint: 'Click the start, then each checkpoint; Enter finishes' },
];

/** What PLACE offers: `group:value` → what it puts down. */
const PLACE_OPTIONS: ReadonlyArray<{ group: string; items: ReadonlyArray<{ value: string; label: string; what: Placeable }> }> = [
  {
    group: 'CONTENT',
    items: [
      { value: 'payphone', label: 'PAYPHONE', what: { what: 'payphone' } },
      { value: 'frenzy', label: 'FRENZY', what: { what: 'frenzy' } },
      { value: 'package', label: 'HIDDEN PACKAGE', what: { what: 'package' } },
      ...PLACE_ROLES.map((role) => ({ value: `place:${role}`, label: role === 'exports' ? 'EXPORT GARAGE' : role === 'yard' ? 'TOW YARD' : 'SAFEHOUSE', what: { what: 'place', role } as Placeable })),
      { value: 'place', label: 'NAMED PLACE', what: { what: 'place' } },
    ],
  },
  { group: 'BUILDINGS', items: LOT_KINDS.map((kind) => ({ value: `lot:${kind}`, label: kind.toUpperCase(), what: { what: 'lot', kind } as Placeable })) },
  {
    group: 'GROUND',
    items: [
      { value: 'pad', label: 'CAR PARK PAD', what: { what: 'pad' } },
      { value: 'parking', label: 'PARKING SPOT', what: { what: 'parking' } },
      { value: 'pier', label: 'PIER', what: { what: 'pier' } },
      { value: 'boat', label: 'BOAT', what: { what: 'boat' } },
      { value: 'fountain', label: 'FOUNTAIN (IN A PLAZA)', what: { what: 'fountain' } },
      { value: 'sprinkler', label: 'LAWN SPRINKLER', what: { what: 'sprinkler' } },
    ],
  },
  { group: 'PROPS', items: STREET_PROP_KINDS.map((kind) => ({ value: `prop:${kind}`, label: kind.replace(/_/g, ' ').toUpperCase(), what: { what: 'prop', kind } as Placeable })) },
];
const PLACEABLE = new Map(PLACE_OPTIONS.flatMap((g) => g.items.map((i) => [i.value, i] as const)));

const LIST_LABEL: Readonly<Record<ItemList, string>> = {
  lots: 'LOT',
  pads: 'CAR PARK PAD',
  piers: 'PIER',
  boats: 'BOAT',
  slips: 'BOAT SLIP',
  parking: 'PARKING SPOT',
  props: 'PROP',
  fountains: 'FOUNTAIN',
  sprinklers: 'SPRINKLER',
  places: 'PLACE',
  payphones: 'PAYPHONE',
  frenzies: 'FRENZY',
  packages: 'HIDDEN PACKAGE',
};
const STYLE_LABEL: Readonly<Record<RoadKind, string>> = { boulevard: 'BOULEVARD', street: 'STREET', lane: 'LANE', causeway: 'CAUSEWAY', highway: 'HIGHWAY', gravel: 'GRAVEL', dirt: 'DIRT' };
const GROUND: Readonly<Record<SurfaceKind | 'sea', string>> = { land: '#2f4a31', sand: '#a89463', water: '#1d4b6c', sea: '#143450', paved: '#4a4946', park: '#3c6a35', plaza: '#7a746a', carpark: '#3a3b3e', waste: '#5a5040', woods: '#2a4a2c', meadow: '#5a7a3a', gravel: '#7a7468', dirt: '#6a5038', mountain: '#5a5a66', gorge: '#1a1612' };
const ROLE_COLOR: Readonly<Record<PlaceRole, string>> = { safehouse: '#5dff9a', yard: '#ff9a3c', exports: '#c77dff' };
const RACE_COLORS = ['#ffd23f', '#3fe0ff', '#ff5ad1', '#9dff5d', '#ff8a5c'];
const STATION_LABEL = { spawn: 'SPAWN', police: 'POLICE', fire: 'FIRE', hospital: 'HOSPITAL' } as const;

export interface GraphEditorDeps {
  audio: GameAudio;
  /** The world this page plays (its map opens first). */
  world: string;
  /** Load this URL (PLAY ON, VIEW IN 3D): the save is flushed first. */
  navigate(url: string): void;
}

type Drag =
  | { mode: 'pan'; id: number; x: number; y: number; moved: boolean }
  | { mode: 'move'; id: number; x: number; y: number; moved: boolean; sel: GraphSel; from: Point; at: Point; whole?: boolean }
  | { mode: 'ghost'; id: number; x: number; y: number; moved: boolean; ghost: Ghost; at: Point };

/** The map being edited: where it came from decides CHANGES and whether it's kept. */
interface Doc {
  /** What CHANGES are against: the shipped map of its id, or the map as opened. */
  base: MapFile;
  /** A shipped map's id (unchanged, it isn't kept), or null. */
  shipped: string | null;
}

export class GraphEditor implements Panel {
  readonly root: HTMLElement;
  readonly nav: MenuNav;
  readonly sheet = true;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly docEl: HTMLElement;
  private readonly selEl: HTMLElement;
  private readonly checksEl: HTMLElement;
  private readonly changesEl: HTMLElement;
  private readonly statusEl: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly optsEl: HTMLElement;
  private readonly exportEl: HTMLTextAreaElement;
  private readonly fileEl: HTMLInputElement;
  private readonly placeEl: HTMLSelectElement;
  private readonly undoBtn: HTMLButtonElement;
  private readonly redoBtn: HTMLButtonElement;
  private history: History<MapFile> | null = null;
  private doc: Doc | null = null;
  private sel: GraphSel | null = null;
  private tool: Tool = 'select';
  private placing: string | null = null;
  private roadStyle: RoadKind = 'street';
  private shapeKind: SurfaceKind = 'water';
  /** ROAD: the junction the next road starts from. */
  private chain: string | null = null;
  /** SHAPE, AREA, RACE: the points so far. */
  private draft: Point[] = [];
  /** A drag in progress, previewed and not yet an undo step. */
  private pending: MapFile | null = null;
  private drag: Drag | null = null;
  private hover: Point | null = null;
  private lastClick: Point | null = null;
  private sideMode: Side = 'map';
  private checks: MapCheck[] = [];
  private changes: MapChange[] = [];
  private readonly curves = new CurveCache();
  private readonly view: MapView = { cx: 0, cz: 0, scale: 1, width: 1, height: 1 };
  private fitted = false;
  private dpr = 1;
  private redrawQueued = false;
  private checkTimer = 0;
  private toastTimer = 0;
  private armed: HTMLElement | null = null;
  private armTimer = 0;
  private onClose: () => void = () => {};
  private readonly listeners: Array<[EventTarget, string, EventListener, AddEventListenerOptions | boolean]> = [];

  constructor(
    parent: HTMLElement,
    private readonly d: GraphEditorDeps,
  ) {
    const root = document.createElement('div');
    root.id = 'grapheditor';
    root.className = 'map-editor-root';
    root.hidden = true;
    this.root = root;
    this.nav = new MenuNav(root);
    root.innerHTML = `
      <header class="me-head">
        <h2>MAP EDITOR</h2>
        <span class="me-badge ge-docname"></span>
        <div class="me-bar">
          <button type="button" class="me-btn" data-act="undo" title="Undo (Ctrl+Z)">UNDO</button>
          <button type="button" class="me-btn" data-act="redo" title="Redo (Ctrl+Shift+Z)">REDO</button>
          <label class="me-place" title="Pick something, then click the map to put it there (Esc stops)">PLACE
            <select><option value="">—</option>${PLACE_OPTIONS.map((g) => `<optgroup label="${g.group}">${g.items.map((i) => `<option value="${i.value}">${i.label}</option>`).join('')}</optgroup>`).join('')}</select>
          </label>
          <button type="button" class="me-btn" data-act="import" title="Load a map file (or drop one on the editor)">IMPORT</button>
          <button type="button" class="me-btn" data-act="export" title="Download the map file and copy it">EXPORT</button>
          <button type="button" class="me-btn" data-act="view3d" title="Reload the game on this map and look at the selection in observe mode">VIEW IN 3D</button>
          <button type="button" class="me-btn hot" data-act="play" title="Reload the game on this map, to play it">PLAY ON</button>
        </div>
        <button type="button" class="sheet-close" aria-label="Close">${ICONS.close}</button>
      </header>
      <div class="me-main">
        <div class="me-mapwrap">
          <canvas></canvas>
          <div class="ge-toolbar"><span class="ge-tools">${TOOLS.map((t) => `<button type="button" class="me-btn ge-tool" data-act="tool" data-arg="${t.id}" title="${t.hint} (${t.key})">${t.label}<small>${t.key}</small></button>`).join('')}</span><div class="ge-opts"></div></div>
          <div class="me-status"></div>
        </div>
        <aside class="me-side">
          <section class="me-sec ge-doc"></section>
          <section class="me-sec me-sel"></section>
          <section class="me-sec ge-checks"></section>
          <section class="me-sec me-changes"></section>
          <section class="me-sec me-import-sec" hidden>
            <h3>IMPORT: SKIPPED</h3>
            <p class="me-note">The file had entries this game can't read; the rest loaded.</p>
            <ul class="me-import-list"></ul>
          </section>
          <section class="me-sec me-export-sec" hidden>
            <h3>EXPORTED</h3>
            <p class="me-note ge-export-note"></p>
            <textarea class="me-export" readonly spellcheck="false"></textarea>
          </section>
        </aside>
      </div>
      <div class="me-toast" hidden></div>
      <input type="file" class="me-file" accept=".json,application/json" hidden>`;
    this.canvas = root.querySelector('canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.docEl = root.querySelector('.ge-doc')!;
    this.selEl = root.querySelector('.me-sel')!;
    this.checksEl = root.querySelector('.ge-checks')!;
    this.changesEl = root.querySelector('.me-changes')!;
    this.statusEl = root.querySelector('.me-status')!;
    this.toastEl = root.querySelector('.me-toast')!;
    this.optsEl = root.querySelector('.ge-opts')!;
    this.exportEl = root.querySelector('.me-export')!;
    this.fileEl = root.querySelector('.me-file')!;
    this.placeEl = root.querySelector('.me-place select')!;
    this.undoBtn = root.querySelector('[data-act="undo"]')!;
    this.redoBtn = root.querySelector('[data-act="redo"]')!;
    this.fileEl.addEventListener('change', () => {
      const f = this.fileEl.files?.[0];
      this.fileEl.value = '';
      if (f) void this.importFile(f);
    });
    root.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    });
    root.addEventListener('drop', (e) => {
      const f = e.dataTransfer?.files[0];
      if (!f) return;
      e.preventDefault();
      void this.importFile(f);
    });
    root.querySelector('.sheet-close')!.addEventListener('click', () => this.back());
    // Every button acts through data-act (the side panel is rebuilt as the selection changes).
    root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (b && root.contains(b) && !(b as HTMLButtonElement).disabled) this.act(b);
    });
    // Fields: one undo step each, on change.
    root.addEventListener('change', (e) => {
      const t = e.target as HTMLInputElement | HTMLSelectElement;
      if (t.dataset.input) this.input(t);
    });
    this.placeEl.addEventListener('change', () => {
      this.placing = this.placeEl.value || null;
      if (this.placing) this.setTool('select');
      this.placeEl.blur();
      this.syncTools();
      this.redraw();
    });
    parent.append(root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** The map now (null while closed). */
  get map(): MapFile | null {
    return this.history?.current ?? null;
  }

  /** What CHECKS lists (after the latest edit). */
  get problems(): readonly MapCheck[] {
    this.flushChecks();
    return this.checks;
  }

  /** What CHANGES lists. */
  get changeList(): readonly MapChange[] {
    return this.doc && this.map ? mapChanges(this.doc.base, this.map) : [];
  }

  /** The canonical file text now (EXPORT's). */
  get text(): string {
    return this.map ? serializeMapFile(this.map) : '';
  }

  get selection(): GraphSel | null {
    return this.sel;
  }

  open(onClose: () => void): void {
    this.onClose = onClose;
    this.root.hidden = false;
    if (!this.history) this.openWorld(this.d.world);
    this.listen(window, 'keydown', (e) => this.key(e as KeyboardEvent), true);
    this.listen(window, 'keyup', (e) => e.stopImmediatePropagation(), true);
    this.listen(window, 'resize', () => this.resize());
    this.listen(this.canvas, 'pointerdown', (e) => this.down(e as PointerEvent));
    this.listen(this.canvas, 'pointermove', (e) => this.move(e as PointerEvent));
    this.listen(this.canvas, 'pointerup', (e) => this.up(e as PointerEvent));
    this.listen(this.canvas, 'pointercancel', () => {
      this.drag = null;
      this.pending = null;
    });
    this.listen(this.canvas, 'pointerleave', () => {
      this.hover = null;
      this.status();
      this.redraw();
    });
    this.listen(this.canvas, 'wheel', (e) => this.wheel(e as WheelEvent), { passive: false });
    this.listen(this.canvas, 'contextmenu', (e) => {
      e.preventDefault();
      this.endChain();
    });
    this.resize();
    this.refresh();
  }

  back(): void {
    if (this.root.hidden) return;
    this.hide();
    this.d.audio.ui('back');
    this.onClose();
  }

  hide(): void {
    if (this.root.hidden) return;
    this.flushChecks();
    this.root.hidden = true;
    for (const [t, type, fn, opt] of this.listeners) t.removeEventListener(type, fn, opt);
    this.listeners.length = 0;
    window.clearTimeout(this.toastTimer);
    this.drag = null;
    this.pending = null;
    this.placing = null;
    this.placeEl.value = '';
    this.draft = [];
    this.chain = null;
    // The map stays open (and kept): the editor opens on it again.
  }

  // --- Opening and keeping maps ---

  /** Open the map a world plays: a player's map, or a shipped one (your kept edits of it if there are some). */
  openWorld(world: string): void {
    const mapId = customMapId(world);
    const id = mapId ?? world;
    const kept = this.readKept(id);
    const shipped = shippedMap(id);
    if (kept) this.openMap(kept, { base: shipped ?? kept, shipped: shipped ? id : null });
    else if (shipped) this.openMap(shipped, { base: shipped, shipped: id });
    else this.openMap(lowKeyMap(), { base: lowKeyMap(), shipped: lowKeyMap().id });
  }

  /** A kept map, read (null if it isn't kept or doesn't read). */
  private readKept(id: string): MapFile | null {
    const text = readCustomMapText(id);
    return text ? parseMapFile(text).map : null;
  }

  /** Make `map` the one being edited (a new history). */
  openMap(map: MapFile, doc: Doc): void {
    this.history = new History<MapFile>(map);
    this.doc = doc;
    this.sel = null;
    this.chain = null;
    this.draft = [];
    this.pending = null;
    this.sideMode = 'map';
    this.root.querySelector<HTMLElement>('.me-import-sec')!.hidden = true;
    this.root.querySelector<HTMLElement>('.me-export-sec')!.hidden = true;
    this.fitted = false;
    if (this.isOpen) this.resize();
    this.runChecks();
    this.refresh();
  }

  /** NEW MAP: start one and keep it. */
  newMap(name: string, width: number, depth: number, start: NewMapStart): MapFile {
    const taken = [...editorMaps().map((m) => m.id), ...listCustomMaps()];
    const id = mapIdFrom(name, taken);
    const map = newMap({ id, name: name.trim() || 'My Map', width, depth, start, seed: (Date.now() % 100000) + 1 });
    this.openMap(map, { base: map, shipped: null });
    this.save();
    return map;
  }

  /** Keep the map on this device (a shipped map with no changes isn't kept). */
  private save(): boolean {
    const map = this.map;
    const doc = this.doc;
    if (!map || !doc) return false;
    const text = serializeMapFile(map);
    if (doc.shipped && doc.shipped === map.id && text === serializeMapFile(doc.base)) {
      removeCustomMap(map.id);
      return true;
    }
    return writeCustomMapText(map.id, text);
  }

  // --- Edits ---

  /** Make `next` the map (one undo step), keep it, and check it soon. */
  private commit(next: MapFile): boolean {
    const h = this.history;
    this.pending = null;
    if (!h || !h.apply(next)) return false;
    this.changed();
    return true;
  }

  private changed(): void {
    const map = this.map;
    if (map && this.sel && !selectionExists(map, this.sel)) this.sel = null;
    if (map && this.chain && !nodeById(map, this.chain)) this.chain = null;
    this.save();
    this.scheduleChecks();
    this.refresh();
  }

  undo(): void {
    if (this.history?.undo()) {
      this.changed();
    }
  }

  redo(): void {
    if (this.history?.redo()) {
      this.changed();
    }
  }

  /** Apply an edit that may be refused; says why if it is. */
  private tryCommit(r: MapFile | { error: string }): boolean {
    if ('error' in r) {
      this.say(r.error);
      return false;
    }
    return this.commit(r);
  }

  private scheduleChecks(): void {
    window.clearTimeout(this.checkTimer);
    this.checkTimer = window.setTimeout(() => {
      this.checkTimer = 0;
      this.runChecks();
      this.refreshLists();
      this.redraw();
    }, CHECK_MS);
  }

  private flushChecks(): void {
    if (!this.checkTimer) return;
    window.clearTimeout(this.checkTimer);
    this.checkTimer = 0;
    this.runChecks();
    this.refreshLists();
  }

  private runChecks(): void {
    const map = this.map;
    this.checks = map ? checkMap(map, this.curves) : [];
  }

  // --- Buttons and fields ---

  private act(b: HTMLElement): void {
    const act = b.dataset.act!;
    const arg = b.dataset.arg ?? '';
    const map = this.map;
    if (!map) return;
    if (b.dataset.confirm !== undefined && this.armed !== b) {
      this.arm(b);
      return;
    }
    this.disarm();
    const sel = this.sel;
    switch (act) {
      case 'undo':
        return this.undo();
      case 'redo':
        return this.redo();
      case 'tool':
        return this.setTool(arg as Tool);
      case 'import':
        return this.fileEl.click();
      case 'export':
        return this.exportFile();
      case 'play':
        return this.play(false);
      case 'view3d':
        return this.play(true);
      case 'side':
        this.sideMode = arg as Side;
        this.select(null);
        return;
      case 'create': {
        const v = (name: string) => this.selEl.querySelector<HTMLInputElement>(`[name="${name}"]`)?.value ?? '';
        const w = Math.round(Number(v('width')) || 800);
        const dpt = Math.round(Number(v('depth')) || 800);
        const m = this.newMap(v('name'), w, dpt, (arg as NewMapStart) || 'island');
        this.say(`NEW MAP ${m.name.toUpperCase()} · ${Math.max(200, Math.min(MAP_MAX_EXTENT, w))} × ${Math.max(200, Math.min(MAP_MAX_EXTENT, dpt))} M`);
        return;
      }
      case 'openShipped': {
        const m = shippedMap(arg);
        if (!m) return;
        removeCustomMap(m.id);
        this.openMap(m, { base: m, shipped: m.id });
        this.say(`OPENED ${m.name.toUpperCase()} AS SHIPPED`);
        return;
      }
      case 'openKept': {
        const m = this.readKept(arg);
        if (!m) return this.say("THAT MAP DOESN'T READ");
        const shipped = shippedMap(m.id);
        this.openMap(m, { base: shipped ?? m, shipped: shipped ? m.id : null });
        this.say(`OPENED ${m.name.toUpperCase()}`);
        return;
      }
      case 'deleteKept': {
        removeCustomMap(arg);
        if (map.id === arg && !this.doc?.shipped) this.openWorld('lowkey');
        this.refresh();
        return;
      }
      case 'select': {
        const s = JSON.parse(arg) as GraphSel;
        return this.select(s, true);
      }
      case 'check': {
        const c = this.checks[Number(arg)];
        if (!c) return;
        if (c.sel && selectionExists(map, c.sel)) this.select(c.sel, true);
        if (c.at) {
          this.view.cx = c.at.x;
          this.view.cz = c.at.z;
        }
        this.redraw();
        return;
      }
      case 'change': {
        const c = this.changes[Number(arg)];
        if (c?.sel && selectionExists(map, c.sel)) this.select(c.sel, true);
        return;
      }
      case 'revert': {
        const c = this.changes[Number(arg)];
        if (c && this.doc) this.commit(revertChange(this.doc.base, map, c.key));
        return;
      }
      case 'resetAll':
        if (this.doc) this.commit(this.doc.base);
        return;
      case 'delete':
        if (sel) this.deleteSelected();
        return;
      case 'turn':
        if (sel) this.commit(turnSelection(map, sel, Number(arg)));
        return;
      case 'control':
        if (sel?.kind === 'node') this.commit(setNode(map, sel.id, { control: (arg || null) as 'signal' | 'stop' | null }));
        return;
      case 'barrier':
        if (sel?.kind === 'node') this.commit(setNode(map, sel.id, { barrier: arg === '1' }));
        return;
      case 'style':
        if (sel?.kind === 'edge') this.commit(setEdgeStyle(map, sel.id, arg as RoadKind));
        return;
      case 'lanes':
      case 'way': {
        if (sel?.kind !== 'edge') return;
        const e = edgeById(map, sel.id);
        if (!e) return;
        const n = act === 'lanes' ? Number(arg) : Math.max(e.lanes[0], e.lanes[1]);
        const way = act === 'way' ? (arg as OneWay) : oneWayOf(e);
        this.commit(setLanes(map, sel.id, n, way));
        return;
      }
      case 'flip': {
        const e = sel?.kind === 'edge' ? edgeById(map, sel.id) : undefined;
        if (e) this.commit(setEdge(map, e.id, { lanes: [e.lanes[1], e.lanes[0]] }));
        return;
      }
      case 'access':
        if (sel?.kind === 'edge') this.commit(setEdge(map, sel.id, { access: (arg || null) as MapEdge['access'] | null }));
        return;
      case 'major':
        if (sel?.kind === 'edge') this.commit(setEdge(map, sel.id, { major: arg === '1' }));
        return;
      case 'deck':
        if (sel?.kind === 'edge') this.commit(setDeck(map, sel.id, arg ? Number(arg) : null));
        return;
      case 'straighten':
        if (sel?.kind === 'edge') this.commit(straighten(map, sel.id));
        return;
      case 'surfaceKind':
        if (sel?.kind === 'shape') this.commit(setSurfaceKind(map, sel.id, arg as SurfaceKind));
        return;
      case 'areaStyle':
        if (sel?.kind === 'shape') this.commit(setArea(map, sel.id, { style: arg as District }));
        return;
      case 'order':
        if (sel?.kind === 'shape') this.commit(reorderShape(map, sel.of, sel.id, Number(arg) as -1 | 1));
        return;
      case 'fill':
      case 'clearFill': {
        if (sel?.kind !== 'shape') return;
        const s = shapeById(map, sel.of, sel.id);
        if (!s) return;
        const kind = (this.selEl.querySelector<HTMLSelectElement>('[name="fillKind"]')?.value ?? 'palm') as StreetPropKind;
        const spacing = Number(this.selEl.querySelector<HTMLInputElement>('[name="fillSpacing"]')?.value) || 14;
        if (act === 'clearFill') {
          const r = clearProps(map, s.poly, kind);
          this.commit(r.map);
          this.say(`${r.removed} ${kind.replace(/_/g, ' ').toUpperCase()} TAKEN OUT`);
        } else {
          const roads = new RoadIndex(map, this.curves);
          const lots = map.lots;
          const r = fillProps(map, s.poly, kind, spacing, (x, z) => !isWet(groundAt(map, x, z)) && !roads.onRoad(x, z, 3) && !lots.some((l) => inRect(l.x, l.z, l.rot, l.w, l.d, { x, z }, 2)));
          this.commit(r.map);
          this.say(`${r.added} ${kind.replace(/_/g, ' ').toUpperCase()} PUT IN`);
        }
        return;
      }
      case 'lotKind':
        if (sel?.kind === 'item' && sel.list === 'lots') this.commit(setItem(map, 'lots', sel.i, { kind: arg as LotKind }));
        return;
      case 'wall':
      case 'roof':
        if (sel?.kind === 'item' && sel.list === 'lots') this.commit(setItem(map, 'lots', sel.i, { [act]: Number(arg) }));
        return;
      case 'toggle': {
        // An item's boolean field (a pad's bays, a pier's lamp, a place's shelter).
        if (sel?.kind !== 'item') return;
        const it = itemAt(map, sel.list, sel.i) as unknown as Record<string, unknown>;
        if (!it) return;
        const on = !it[arg];
        this.commit(setItem(map, sel.list, sel.i, { [arg]: sel.list === 'places' && !on ? null : on }));
        return;
      }
      case 'reverse':
        if (sel?.kind === 'race') this.commit(reverseRace(map, sel.i));
        return;
      case 'endChain':
        return this.endChain();
      case 'finishDraft':
        return this.finishDraft();
      case 'cancelDraft':
        this.draft = [];
        this.refresh();
        return;
    }
  }

  /** A field changed (data-input names what it sets). */
  private input(t: HTMLInputElement | HTMLSelectElement): void {
    const map = this.map;
    const sel = this.sel;
    if (!map) return;
    const f = t.dataset.input!;
    const v = t.value;
    const n = Number(v);
    const ok = Number.isFinite(n);
    switch (f) {
      case 'roadStyle':
        this.roadStyle = v as RoadKind;
        return;
      case 'shapeKind':
        this.shapeKind = v as SurfaceKind;
        return;
      case 'name':
      case 'author':
        this.commit(setMeta(map, { [f]: v }));
        return;
      case 'seed':
        if (ok) this.commit(setMeta(map, { seed: n }));
        return;
      case 'id': {
        const id = v.trim();
        if (!/^[A-Za-z0-9_.-]{1,40}$/.test(id)) {
          this.say('AN ID IS LETTERS, DIGITS, - _ . (UP TO 40)');
          return this.refresh();
        }
        if (id === map.id) return;
        if (readCustomMapText(id) !== null || (shippedMap(id) && id !== this.doc?.shipped)) {
          this.say(`THERE'S A MAP ${id.toUpperCase()} ALREADY`);
          return this.refresh();
        }
        const old = map.id;
        if (this.commit(setMeta(map, { id }))) {
          // Kept under its new id only (a shipped map's own id keeps the shipped file).
          if (this.doc && this.doc.shipped === old) this.doc = { base: this.doc.base, shipped: null };
          removeCustomMap(old);
          this.save();
        }
        return;
      }
      case 'width':
        if (sel?.kind === 'edge' && ok) this.commit(setEdge(map, sel.id, { width: n }));
        return;
      case 'median':
        if (sel?.kind === 'edge' && ok) this.commit(setEdge(map, sel.id, { median: n > 0 ? n : null }));
        return;
      case 'speed':
        if (sel?.kind === 'edge' && ok) this.commit(setEdge(map, sel.id, { speed: n > 0 ? n / 3.6 : null }));
        return;
      case 'deckHeight':
      case 'rampA':
      case 'rampB': {
        const e = sel?.kind === 'edge' ? edgeById(map, sel.id) : undefined;
        if (!e?.deck || !ok) return;
        const h = f === 'deckHeight' ? n : e.deck.height;
        const ramp: [number, number] = f === 'deckHeight' ? [h * 7, h * 7] : f === 'rampA' ? [n, e.deck.ramp[1]] : [e.deck.ramp[0], n];
        this.commit(setDeck(map, e.id, h, ramp));
        return;
      }
      case 'areaName':
        if (sel?.kind === 'shape') this.commit(setArea(map, sel.id, { name: v }));
        return;
      case 'raceName':
        if (sel?.kind === 'race') this.commit(setRace(map, sel.i, { name: v }));
        return;
      case 'racePar':
        if (sel?.kind === 'race') this.commit(setRace(map, sel.i, { par: ok && n > 0 ? n : null }));
        return;
    }
    // An item's field: `item:<key>` (numbers) or `itemText:<key>` (text, '' clears).
    if (sel?.kind !== 'item') return;
    const [kind, key] = f.split(':');
    if (kind === 'item' && ok) {
      let val: number = n;
      if (sel.list === 'frenzies' && (key === 'target' || key === 'seconds')) {
        const fz = itemAt(map, 'frenzies', sel.i) as ContentFrenzy;
        const lim = FRENZY_LIMITS[fz.goal];
        val = key === 'target' ? Math.max(lim.target[0], Math.min(lim.target[1], Math.round(n / lim.step) * lim.step)) : Math.max(lim.seconds[0], Math.min(lim.seconds[1], Math.round(n / 5) * 5));
      }
      if (key === 'bayW' || key === 'bayD') {
        const p = itemAt(map, 'places', sel.i) as ContentPlace;
        const bay: [number, number] = [...(p.bay ?? [3.6, 4.6])] as [number, number];
        bay[key === 'bayW' ? 0 : 1] = Math.max(1, n);
        this.commit(setItem(map, sel.list, sel.i, { bay }));
        return;
      }
      if (key === 'scale' || key === 'seed') val = Math.round(Math.max(0.05, n) * 1e4) / 1e4;
      this.commit(setItem(map, sel.list, sel.i, { [key]: val }));
    } else if (kind === 'itemText') {
      if (sel.list === 'frenzies' && key === 'goal') {
        const goal = v as FrenzyGoal;
        const lim = FRENZY_LIMITS[goal];
        const fz = itemAt(map, 'frenzies', sel.i) as ContentFrenzy;
        this.commit(
          setItem(map, 'frenzies', sel.i, {
            goal,
            target: Math.max(lim.target[0], Math.min(lim.target[1], fz.target)),
            seconds: Math.max(lim.seconds[0], Math.min(lim.seconds[1], fz.seconds)),
          }),
        );
        return;
      }
      this.commit(setItem(map, sel.list, sel.i, { [key]: v || null }));
    }
  }

  private arm(b: HTMLElement): void {
    this.disarm();
    this.armed = b;
    b.classList.add('armed');
    b.dataset.label = b.textContent ?? '';
    b.textContent = 'PRESS AGAIN';
    this.armTimer = window.setTimeout(() => this.disarm(), CONFIRM_MS);
  }

  private disarm(): void {
    window.clearTimeout(this.armTimer);
    const b = this.armed;
    if (!b) return;
    this.armed = null;
    b.classList.remove('armed');
    b.textContent = b.dataset.label ?? '';
  }

  private deleteSelected(): void {
    const map = this.map;
    const sel = this.sel;
    if (!map || !sel) return;
    // A curve handle or a corner goes back to its road or shape.
    const parent: GraphSel | null = sel.kind === 'via' ? { kind: 'edge', id: sel.edge } : sel.kind === 'vertex' ? { kind: 'shape', of: sel.of, id: sel.id } : sel.kind === 'racePoint' ? { kind: 'race', i: sel.race } : null;
    if (this.tryCommit(deleteSelection(map, sel))) {
      this.select(parent && this.map && selectionExists(this.map, parent) ? parent : null);
    }
  }

  private setTool(t: Tool): void {
    this.tool = t;
    this.chain = null;
    this.draft = [];
    if (t !== 'select') {
      this.placing = null;
      this.placeEl.value = '';
    }
    this.syncTools();
    this.refresh();
  }

  private syncTools(): void {
    for (const b of this.root.querySelectorAll<HTMLElement>('.ge-tool')) b.classList.toggle('on', b.dataset.arg === this.tool && !this.placing);
    this.canvas.classList.toggle('placing', this.tool !== 'select' || this.placing !== null);
    const style = `<label class="me-field">NEW ROADS <select data-input="roadStyle">${ROAD_STYLES.map((s) => `<option value="${s}"${s === this.roadStyle ? ' selected' : ''}>${STYLE_LABEL[s]}</option>`).join('')}</select></label>`;
    const kind = `<label class="me-field">KIND <select data-input="shapeKind">${SURFACE_KINDS.map((s) => `<option value="${s}"${s === this.shapeKind ? ' selected' : ''}>${s.toUpperCase()}</option>`).join('')}</select></label>`;
    const drafting = this.draft.length > 0;
    const draftBtns = `<button type="button" class="me-mini" data-act="finishDraft"${drafting ? '' : ' disabled'}>FINISH ⏎</button><button type="button" class="me-mini" data-act="cancelDraft"${drafting ? '' : ' disabled'}>CANCEL</button>`;
    const html =
      this.tool === 'road'
        ? `${style}${this.chain ? `<button type="button" class="me-mini" data-act="endChain">END ROAD (ESC)</button>` : ''}`
        : this.tool === 'shape'
          ? `${kind}${draftBtns}`
          : this.tool === 'area' || this.tool === 'race'
            ? draftBtns
            : '';
    this.optsEl.innerHTML = html;
    this.optsEl.hidden = html === '';
  }

  private endChain(): void {
    if (this.chain) {
      this.chain = null;
      this.syncTools();
      this.redraw();
    } else if (this.draft.length) {
      this.draft.pop();
      this.syncTools();
      this.redraw();
    }
  }

  /** SHAPE, AREA, RACE: make what's drawn. */
  private finishDraft(): void {
    const map = this.map;
    if (!map || !this.draft.length) return;
    const pts = this.draft;
    let r: { map: MapFile; sel: GraphSel } | { error: string };
    if (this.tool === 'shape') {
      const a = addSurface(map, this.shapeKind, pts);
      r = 'error' in a ? a : { map: a.map, sel: { kind: 'shape', of: 'surface', id: a.id } };
    } else if (this.tool === 'area') {
      const a = addArea(map, pts);
      r = 'error' in a ? a : { map: a.map, sel: { kind: 'shape', of: 'area', id: a.id } };
    } else {
      const a = addRace(map, pts);
      r = 'error' in a ? a : { map: a.map, sel: { kind: 'race', i: a.i } };
    }
    if ('error' in r) {
      this.say(r.error);
      return;
    }
    this.draft = [];
    this.commit(r.map);
    this.tool = 'select';
    this.syncTools();
    this.select(r.sel);
  }

  private exportFile(): void {
    const map = this.map;
    if (!map) return;
    this.flushChecks();
    const text = serializeMapFile(map);
    const name = `${map.id}.json`;
    try {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // No download: the box has it.
    }
    navigator.clipboard?.writeText(text).catch(() => {});
    this.exportEl.value = text;
    const shipped = shippedMap(map.id);
    this.root.querySelector('.ge-export-note')!.textContent = shipped ? `Commit as src/world/maps/${name} (it replaces the shipped ${shipped.name}).` : `Share ${name}: IMPORT in the map editor reads it.`;
    this.exportEl.closest<HTMLElement>('section')!.hidden = false;
    const errors = this.checks.filter((c) => c.level === 'error').length;
    this.say(`${name.toUpperCase()} SAVED & COPIED${errors ? ` · ${errors} CHECK${errors === 1 ? '' : 'S'} TO FIX` : ''}`);
  }

  /** A map file picked or dropped: the same map's id is one undo step; another map opens. */
  private async importFile(f: File): Promise<void> {
    let text: string;
    try {
      text = await f.text();
    } catch {
      return this.importFailed(`couldn't read ${f.name}`);
    }
    this.importText(text, f.name);
  }

  /** Read a map file's text into the editor (IMPORT). */
  importText(text: string, name = 'the file'): boolean {
    const r = parseMapFile(text);
    if (!r.map) {
      this.importFailed(`${name}: ${r.problems[r.problems.length - 1] ?? "it isn't a map"}`);
      return false;
    }
    const map = r.map;
    if (this.map && map.id === this.map.id) this.commit(map);
    else {
      const shipped = shippedMap(map.id);
      this.openMap(map, { base: shipped ?? map, shipped: shipped ? map.id : null });
      this.save();
    }
    const sec = this.root.querySelector<HTMLElement>('.me-import-sec')!;
    sec.querySelector('.me-import-list')!.innerHTML = r.problems.map((s) => `<li>${esc(s)}</li>`).join('');
    sec.hidden = r.problems.length === 0;
    this.say(`IMPORTED ${name.toUpperCase()}${r.problems.length ? ` · ${r.problems.length} SKIPPED` : ''}`);
    return true;
  }

  private importFailed(why: string): void {
    this.say(`NOT IMPORTED · ${why}`);
  }

  /** PLAY ON (VIEW IN 3D: in observe mode over the selection): reload the game on this map. */
  private play(look: boolean): void {
    const map = this.map;
    const doc = this.doc;
    if (!map || !doc) return;
    this.flushChecks();
    if (!parseMapFile(serializeMapFile(map)).map) return this.say("THE MAP DOESN'T READ: SEE CHECKS");
    if (!map.roads.edges.some((e) => !e.access)) return this.say('ADD A ROAD FIRST (THE ROAD TOOL)');
    if (!this.save()) return this.say("THIS BROWSER WON'T KEEP THE MAP: EXPORT IT");
    const unchanged = doc.shipped === map.id && readCustomMapText(map.id) === null;
    const url = new URL(location.href);
    url.searchParams.set('world', unchanged ? map.id : customWorldId(map.id));
    url.searchParams.delete('map');
    url.searchParams.delete('look');
    url.searchParams.delete('edit');
    if (look) {
      const at = (this.sel && selectionPoint(map, this.sel)) ?? { x: this.view.cx, z: this.view.cz };
      url.searchParams.set('edit', '1');
      url.searchParams.set('look', `${Math.round(at.x)},${Math.round(at.z)}`);
    }
    this.d.audio.ui('confirm');
    this.d.navigate(url.toString());
  }

  // --- Selection ---

  select(sel: GraphSel | null, centre = false): void {
    this.sel = sel;
    const map = this.map;
    if (sel && centre && map) {
      const at = selectionPoint(map, sel);
      if (at) {
        this.view.cx = at.x;
        this.view.cz = at.z;
      }
    }
    this.refresh();
  }

  // --- Input ---

  private listen(t: EventTarget, type: string, fn: EventListener, opt: AddEventListenerOptions | boolean = false): void {
    t.addEventListener(type, fn, opt);
    this.listeners.push([t, type, fn, opt]);
  }

  private key(e: KeyboardEvent): void {
    e.stopImmediatePropagation();
    const t = e.target as HTMLElement;
    const typing = t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && t.type !== 'range');
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.code === 'KeyZ' && !typing) {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (mod && e.code === 'KeyY' && !typing) {
      e.preventDefault();
      this.redo();
      return;
    }
    if (e.code === 'Escape') {
      e.preventDefault();
      if (typing) return t.blur();
      if (this.draft.length) {
        this.draft = [];
        this.syncTools();
      } else if (this.chain) this.chain = null;
      else if (this.placing) {
        this.placing = null;
        this.placeEl.value = '';
        this.syncTools();
      } else if (this.tool !== 'select') this.setTool('select');
      else if (this.sel) this.select(null);
      else if (this.sideMode !== 'map') {
        this.sideMode = 'map';
        this.refresh();
      } else this.back();
      this.redraw();
      return;
    }
    if (typing || mod || e.altKey) return;
    const step = 90;
    let handled = true;
    switch (e.code) {
      case 'ArrowLeft':
      case 'KeyA':
        this.pan(step, 0);
        break;
      case 'ArrowRight':
      case 'KeyD':
        this.pan(-step, 0);
        break;
      case 'ArrowUp':
      case 'KeyW':
        this.pan(0, step);
        break;
      case 'ArrowDown':
      case 'KeyS':
        this.pan(0, -step);
        break;
      case 'Equal':
      case 'NumpadAdd':
        zoomAt(this.view, this.view.width / 2, this.view.height / 2, 1.4);
        break;
      case 'Minus':
      case 'NumpadSubtract':
        zoomAt(this.view, this.view.width / 2, this.view.height / 2, 1 / 1.4);
        break;
      case 'Digit0':
      case 'Home':
        this.fit();
        break;
      case 'Enter':
      case 'NumpadEnter':
        this.finishDraft();
        break;
      case 'Delete':
      case 'Backspace':
        if (this.draft.length) {
          this.draft.pop();
          this.syncTools();
        } else this.deleteSelected();
        break;
      case 'KeyR':
        if (this.map && canTurn(this.map, this.sel)) this.commit(turnSelection(this.map, this.sel!, e.shiftKey ? -TURN : TURN));
        break;
      default: {
        const tool = TOOLS.find((x) => `Digit${x.key}` === e.code);
        if (tool) this.setTool(tool.id);
        else handled = false;
      }
    }
    if (handled) {
      e.preventDefault();
      this.redraw();
    }
  }

  private pan(dx: number, dy: number): void {
    const map = this.map;
    if (!map) return;
    const ext = mapExtent(map);
    const half = Math.max(ext.maxX - ext.minX, ext.maxZ - ext.minZ) / 2 + PAN_ROOM;
    panBy(this.view, dx, dy, half, (ext.minX + ext.maxX) / 2, (ext.minZ + ext.maxZ) / 2);
  }

  private fit(): void {
    const map = this.map;
    if (map) fitBox(this.view, mapExtent(map), 60);
  }

  private local(e: PointerEvent | WheelEvent): { sx: number; sy: number } {
    const r = this.canvas.getBoundingClientRect();
    return { sx: e.clientX - r.left, sy: e.clientY - r.top };
  }

  private down(e: PointerEvent): void {
    const map = this.map;
    if (this.drag || !map) return;
    const { sx, sy } = this.local(e);
    this.canvas.setPointerCapture?.(e.pointerId);
    const w = toWorld(this.view, sx, sy);
    if (e.button === 0 && !this.placing && (this.tool === 'select' || this.tool === 'road')) {
      // A "+" on the selection adds a handle, a corner or a checkpoint where it's dropped.
      const g = this.tool === 'select' ? ghostAt(ghostsOf(map, this.sel, this.curves), w, this.view.scale) : null;
      const handle = handlesOf(map, this.sel).find((h) => Math.hypot(h.x - w.x, h.z - w.z) <= 9 / this.view.scale);
      if (handle) {
        this.drag = { mode: 'move', id: e.pointerId, x: sx, y: sy, moved: false, sel: handle.sel, from: w, at: w };
        return;
      }
      if (g) {
        this.drag = { mode: 'ghost', id: e.pointerId, x: sx, y: sy, moved: false, ghost: g, at: w };
        return;
      }
      // Press on the selection (or, with ROAD, any junction) to drag it; Shift drags a whole shape.
      const stack = picksAt(map, w, this.view.scale, this.sel, this.curves);
      const sel = this.sel;
      if (sel && stack.some((s) => sameSel(s, sel)) && this.draggable(sel, e.shiftKey)) {
        this.drag = { mode: 'move', id: e.pointerId, x: sx, y: sy, moved: false, sel, from: w, at: w, whole: sel.kind === 'shape' };
        return;
      }
      if (this.tool === 'road') {
        const n = nodeNear(map, w, 9 / this.view.scale);
        if (n) {
          this.drag = { mode: 'move', id: e.pointerId, x: sx, y: sy, moved: false, sel: { kind: 'node', id: n }, from: w, at: w };
          return;
        }
      }
    }
    this.drag = { mode: 'pan', id: e.pointerId, x: sx, y: sy, moved: false };
  }

  private draggable(s: GraphSel, shift: boolean): boolean {
    const map = this.map!;
    if (s.kind === 'shape') return shift;
    if (s.kind === 'item') return itemMovable(map, s.list, s.i);
    return s.kind === 'node' || s.kind === 'via' || s.kind === 'vertex' || s.kind === 'place' || s.kind === 'racePoint';
  }

  private move(e: PointerEvent): void {
    const { sx, sy } = this.local(e);
    this.hover = toWorld(this.view, sx, sy);
    const g = this.drag;
    const map = this.map;
    if (g && g.id === e.pointerId && map) {
      if (!g.moved && Math.hypot(sx - g.x, sy - g.y) > CLICK_SLOP) g.moved = true;
      if (g.moved) {
        if (g.mode === 'pan') {
          this.pan(sx - g.x, sy - g.y);
          g.x = sx;
          g.y = sy;
        } else {
          g.at = this.hover;
          this.pending = this.dragged(map, g);
        }
        this.redraw();
      }
    } else if (this.tool !== 'select' || this.placing) this.redraw();
    this.status();
  }

  /** The map with a drag dropped where it is now. */
  private dragged(map: MapFile, g: Drag): MapFile {
    if (g.mode === 'ghost') {
      const gh = g.ghost;
      const s = this.sel;
      if (gh.what === 'via' && (s?.kind === 'edge' || s?.kind === 'via')) return insertViaAt(map, s.kind === 'edge' ? s.id : s.edge, gh.j, g.at);
      if (gh.what === 'vertex' && (s?.kind === 'shape' || s?.kind === 'vertex')) return insertVertexAt(map, s.of, s.id, gh.j, g.at);
      if (gh.what === 'racePoint' && (s?.kind === 'race' || s?.kind === 'racePoint')) return insertRacePointAt(map, s.kind === 'race' ? s.i : s.race, gh.j, g.at);
      return map;
    }
    if (g.mode !== 'move') return map;
    if (g.whole && g.sel.kind === 'shape') return translateShape(map, g.sel.of, g.sel.id, g.at.x - g.from.x, g.at.z - g.from.z);
    return moveSelection(map, g.sel, g.at);
  }

  private up(e: PointerEvent): void {
    const g = this.drag;
    if (!g || g.id !== e.pointerId) return;
    this.drag = null;
    const map = this.map;
    if (!map) return;
    if (g.mode !== 'pan' && g.moved) {
      let next = this.dragged(map, g);
      this.pending = null;
      // A junction dropped on another joins them.
      if (g.mode === 'move' && g.sel.kind === 'node') {
        const onto = nodeNear(next, g.at, 7 / this.view.scale + 1, g.sel.id);
        if (onto) {
          next = mergeNodes(next, g.sel.id, onto);
          this.say(`JOINED TO ${onto}`);
          this.commit(next);
          this.select({ kind: 'node', id: onto });
          return;
        }
      }
      this.commit(next);
      if (g.mode === 'ghost') {
        const s = this.sel;
        const gh = g.ghost;
        if (gh.what === 'via' && (s?.kind === 'edge' || s?.kind === 'via')) this.select({ kind: 'via', edge: s.kind === 'edge' ? s.id : s.edge, i: gh.j });
        else if (gh.what === 'vertex' && (s?.kind === 'shape' || s?.kind === 'vertex')) this.select({ kind: 'vertex', of: s.of, id: s.id, i: gh.j });
        else if (gh.what === 'racePoint' && (s?.kind === 'race' || s?.kind === 'racePoint')) this.select({ kind: 'racePoint', race: s.kind === 'race' ? s.i : s.race, i: gh.j });
      } else if (g.mode === 'move' && !sameSel(g.sel, this.sel)) this.select(g.sel);
      this.redraw();
      return;
    }
    if (g.moved || e.button !== 0) {
      this.pending = null;
      return;
    }
    const w = toWorld(this.view, g.x, g.y);
    if (this.placing) return this.placeAt(w);
    if (this.tool === 'road') return this.roadClick(w);
    if (this.tool !== 'select') return this.draftClick(w);
    // A click again where the last landed steps through what's stacked there.
    const stack = picksAt(map, w, this.view.scale, this.sel, this.curves);
    const last = this.lastClick;
    const again = last !== null && Math.hypot(w.x - last.x, w.z - last.z) * this.view.scale <= CLICK_SLOP * 2;
    this.lastClick = w;
    const hit = again ? nextPick(stack, this.sel) : (stack[0] ?? null);
    if (hit) this.sideMode = 'map';
    this.select(hit);
    const n = stack.findIndex((x) => sameSel(x, hit));
    if (stack.length > 1 && n >= 0) this.say(`${n + 1} OF ${stack.length} HERE · CLICK AGAIN FOR THE NEXT`);
  }

  private placeAt(w: Point): void {
    const map = this.map;
    const opt = this.placing ? PLACEABLE.get(this.placing) : undefined;
    if (!map || !opt) return;
    const r = place(map, opt.what, w);
    if ('error' in r) {
      this.say(r.error);
      return;
    }
    this.commit(r.map);
    this.select(r.sel);
  }

  /** ROAD: a click on a junction, on a road (a junction put on it) or on open ground (a new one), joined to the last. */
  private roadClick(w: Point): void {
    const map = this.map;
    if (!map) return;
    const reach = 9 / this.view.scale;
    let next = map;
    let node = nodeNear(map, w, reach);
    if (!node) {
      const on = roadPointAt(map, w, reach, this.curves);
      if (on) {
        const r = splitEdge(map, on.edge, on);
        if ('error' in r) return this.say(r.error);
        next = r.map;
        node = r.node;
      } else {
        const r = addNode(map, w);
        next = r.map;
        node = r.id;
      }
    }
    if (this.chain && this.chain !== node && nodeById(next, this.chain)) {
      const like = this.roadStyle;
      const r = addEdge(next, this.chain, node, like);
      if ('error' in r) this.say(r.error);
      else {
        next = r.map;
        this.sel = { kind: 'edge', id: r.id };
      }
    } else this.sel = { kind: 'node', id: node };
    this.chain = node;
    this.commit(next);
    this.syncTools();
    this.refresh();
  }

  private draftClick(w: Point): void {
    const first = this.draft[0];
    // Back on the first corner: close the shape.
    if (first && this.draft.length >= 3 && this.tool !== 'race' && Math.hypot(first.x - w.x, first.z - w.z) * this.view.scale <= 10) return this.finishDraft();
    this.draft.push(w);
    this.syncTools();
    this.redraw();
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    const { sx, sy } = this.local(e);
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomAt(this.view, sx, sy, Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0018)));
    this.redraw();
  }

  private resize(): void {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(r.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * this.dpr));
    this.view.width = Math.max(1, r.width);
    this.view.height = Math.max(1, r.height);
    if (!this.fitted && r.width > 1) {
      this.fit();
      this.fitted = true;
    }
    this.draw();
  }

  // --- The side panel ---

  private status(): void {
    const w = this.hover;
    const opt = this.placing ? PLACEABLE.get(this.placing) : undefined;
    const hint = opt
      ? `PLACING ${opt.label} · CLICK THE MAP · R TURNS THE LAST · ESC STOPS`
      : this.tool === 'road'
        ? `ROAD: CLICK TO LAY JUNCTIONS JOINED BY ROAD · CLICK A ROAD TO PUT A JUNCTION ON IT · RIGHT-CLICK OR ESC ENDS · DRAG A JUNCTION TO MOVE IT`
        : this.tool !== 'select'
          ? `${this.tool.toUpperCase()}: CLICK THE ${this.tool === 'race' ? 'START, THEN EACH CHECKPOINT' : 'CORNERS'} · ENTER FINISHES · BACKSPACE UNDOES A POINT · ESC CANCELS`
          : 'DRAG OR ARROWS TO PAN · WHEEL ZOOMS · CLICK SELECTS · DRAG THE SELECTION OR ITS HANDLES · + ADDS A HANDLE · DEL REMOVES · R TURNS · CTRL+Z UNDO';
    const ground = w && this.map ? groundAt(this.map, w.x, w.z) : null;
    this.statusEl.textContent = w ? `${w.x.toFixed(1)}, ${w.z.toFixed(1)} m ${ground ? `(${ground.toUpperCase()})` : ''} · ${hint}` : hint;
  }

  /** Rebuild the side panel and the bar. */
  private refresh(): void {
    const h = this.history;
    const map = this.map;
    if (!h || !map || this.root.hidden) return;
    this.undoBtn.disabled = !h.canUndo;
    this.redoBtn.disabled = !h.canRedo;
    const kept = readCustomMapText(map.id) !== null;
    this.root.querySelector('.ge-docname')!.textContent = `${map.name.toUpperCase()} · ${this.doc?.shipped && !kept ? 'AS SHIPPED' : kept ? (this.doc?.shipped ? 'YOUR EDITS (KEPT HERE)' : 'YOUR MAP (KEPT HERE)') : 'NOT KEPT'}`;
    this.docEl.innerHTML = this.docHtml();
    this.selEl.innerHTML = this.sel ? this.selectionHtml(map, this.sel) : this.mapHtml(map);
    this.syncTools();
    this.refreshLists();
    this.status();
    this.redraw();
  }

  private refreshLists(): void {
    const map = this.map;
    if (!map || !this.doc) return;
    const checks = this.checks;
    const errors = checks.filter((c) => c.level === 'error').length;
    this.checksEl.innerHTML = `<h3 class="${errors ? 'bad' : ''}">CHECKS <b>${checks.length}</b></h3>${
      checks.length
        ? `<ul class="me-list">${checks
            .map((c, i) => `<li><button type="button" class="me-item${c.level === 'error' ? ' bad' : ' ge-warn'}" data-act="check" data-arg="${i}"><i></i><span>${esc(c.text)}</span></button></li>`)
            .join('')}</ul>`
        : '<p class="me-note">None: the map reads cleanly and the roads join up.</p>'
    }`;
    this.changes = mapChanges(this.doc.base, map);
    const ch = this.changes;
    this.changesEl.innerHTML = `<h3>CHANGES <b>${ch.length}</b>${ch.length ? '<button type="button" class="me-mini risky" data-act="resetAll" data-confirm>RESET ALL</button>' : ''}</h3>${
      ch.length
        ? `<ul class="me-list me-changes-list">${ch
            .slice(0, 300)
            .map(
              (c, i) =>
                `<li><button type="button" class="me-item" data-act="change" data-arg="${i}">${esc(c.text)}</button><button type="button" class="me-mini" data-act="revert" data-arg="${i}">REVERT</button></li>`,
            )
            .join('')}</ul>${ch.length > 300 ? `<p class="me-note">…and ${ch.length - 300} more.</p>` : ''}`
        : `<p class="me-note">No changes from ${this.doc.shipped ? 'the shipped map' : 'the map as opened'}.</p>`
    }`;
  }

  /** The top of the side panel: the map's own fields, NEW MAP or OPEN. */
  private docHtml(): string {
    return `<div class="me-row">${(['map', 'new', 'open'] as Side[]).map((s) => `<button type="button" class="me-btn${this.sideMode === s && !this.sel ? ' on' : ''}" data-act="side" data-arg="${s}">${s === 'map' ? 'THIS MAP' : s === 'new' ? 'NEW MAP' : 'OPEN'}</button>`).join('')}</div>`;
  }

  /** Nothing selected: the map (or NEW MAP, OPEN). */
  private mapHtml(map: MapFile): string {
    if (this.sideMode === 'new') {
      return `<h3>NEW MAP</h3>
        <label class="me-field">NAME <input name="name" value="My Town" maxlength="40"></label>
        <label class="me-field">SIZE <input name="width" type="number" min="200" max="${MAP_MAX_EXTENT}" step="50" value="800"> × <input name="depth" type="number" min="200" max="${MAP_MAX_EXTENT}" step="50" value="800"> M</label>
        <p class="me-note">Up to ${MAP_MAX_EXTENT} × ${MAP_MAX_EXTENT} m. It starts with one street and the spawn on it; it's kept on this device as you edit.</p>
        <div class="me-row"><button type="button" class="me-btn" data-act="create" data-arg="island">ISLAND<small>LAND IN THE SEA</small></button><button type="button" class="me-btn" data-act="create" data-arg="land">LAND<small>ALL GROUND</small></button></div>`;
    }
    if (this.sideMode === 'open') {
      const kept = listCustomMaps();
      return `<h3>OPEN</h3><h4>SHIPPED</h4><ul class="me-list">${editorMaps().map((m) => {
        const has = kept.includes(m.id);
        return `<li><button type="button" class="me-item" data-act="openShipped" data-arg="${m.id}"${has ? ' data-confirm' : ''}>${esc(m.name.toUpperCase())}${has ? ' <em>replaces your edits</em>' : ''}</button></li>`;
      }).join('')}</ul>
        <h4>KEPT ON THIS DEVICE</h4>${
          kept.length
            ? `<ul class="me-list">${kept
                .map((id) => {
                  const m = this.readKept(id);
                  return `<li><button type="button" class="me-item" data-act="openKept" data-arg="${esc(id)}">${esc((m?.name ?? id).toUpperCase())} <em>${esc(id)}${shippedMap(id) ? ' · edits' : ''}</em></button><button type="button" class="me-mini risky" data-act="deleteKept" data-arg="${esc(id)}" data-confirm>DELETE</button></li>`;
                })
                .join('')}</ul>`
            : '<p class="me-note">None yet: edit a map, or make a NEW MAP.</p>'
        }<p class="me-note">Maps are kept in this browser under <code>${CUSTOM_MAP_KEY}&lt;id&gt;</code>; EXPORT to share one.</p>`;
    }
    const ext = mapExtent(map);
    const c = map.content;
    const roads = map.roads.edges.reduce((s, e) => s + (this.curves.get(map, e).length > 2 ? polyLength(this.curves.get(map, e)) : 0), 0);
    const tool = TOOLS.find((t) => t.id === this.tool)!;
    return `<h3>${esc(map.name.toUpperCase())}</h3>
      <label class="me-field">NAME <input data-input="name" value="${esc(map.name)}" maxlength="40"></label>
      <label class="me-field">ID <input data-input="id" value="${esc(map.id)}" maxlength="40"><small>saves &amp; file</small></label>
      <label class="me-field">AUTHOR <input data-input="author" value="${esc(map.author)}" maxlength="60"></label>
      <label class="me-field">SEED <input data-input="seed" type="number" value="${map.seed}"><small>scatter</small></label>
      <p class="me-note">${Math.round(ext.maxX - ext.minX)} × ${Math.round(ext.maxZ - ext.minZ)} m · ${map.roads.nodes.length} junctions · ${map.roads.edges.length} roads (${(roads / 1000).toFixed(1)} km) · ${map.surfaces.length} shapes · ${map.areas.length} areas · ${map.lots.length} lots · ${map.props.length} props · ${map.parking.length} parking</p>
      <h4>CONTENT</h4>
      <p class="me-note">${c.places.length} places · ${c.payphones.length} payphones · ${c.frenzies.length} frenzies · ${c.packages.length} packages · ${c.races.length} races · ${c.gangs.length} gangs · ${c.jobs.length} jobs</p>
      ${c.jobs.length ? `<ul class="me-hosts">${c.jobs.map((j) => `<li><b>${esc(j.title)}</b> ${j.direct ? 'direct' : `rings ${esc(j.phone)}`}, ${j.steps.length} steps</li>`).join('')}</ul>` : ''}
      <p class="me-note">Jobs, gangs and arcs are edited as text: EXPORT, edit the <code>content</code> section, IMPORT (docs/systems/map-files.md).</p>
      <h4>${tool.label}</h4><p class="me-note">${tool.hint}. Keys 1–5 pick a tool; 0 fits the map.</p>`;
  }

  private selectionHtml(map: MapFile, s: GraphSel): string {
    const btn = (act: string, label: string, o: { arg?: string | number; on?: boolean; sub?: string; disabled?: boolean; confirm?: boolean } = {}) =>
      `<button type="button" class="me-btn${o.on ? ' on' : ''}" data-act="${act}"${o.arg !== undefined ? ` data-arg="${esc(String(o.arg))}"` : ''}${o.disabled ? ' disabled' : ''}${o.confirm ? ' data-confirm' : ''}>${label}${o.sub ? `<small>${o.sub}</small>` : ''}</button>`;
    const num = (input: string, label: string, value: number, o: { min?: number; max?: number; step?: number; unit?: string } = {}) =>
      `<label class="me-field">${label} <input type="number" data-input="${input}" value="${Number(value.toFixed(2))}"${o.min !== undefined ? ` min="${o.min}"` : ''}${o.max !== undefined ? ` max="${o.max}"` : ''} step="${o.step ?? 0.5}">${o.unit ? `<small>${o.unit}</small>` : ''}</label>`;
    const sel = (input: string, label: string, value: string, options: ReadonlyArray<readonly [string, string]>) =>
      `<label class="me-field">${label} <select data-input="${input}">${options.map(([v, l]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
    const del = btn('delete', 'DELETE', { sub: 'Del' });
    const turn = `${btn('turn', 'TURN ⟲', { arg: -TURN, sub: 'Shift+R' })}${btn('turn', 'TURN ⟳', { arg: TURN, sub: 'R' })}`;
    const pick = (label: string, target: GraphSel) => `<button type="button" class="me-mini" data-act="select" data-arg="${esc(JSON.stringify(target))}">${label}</button>`;
    const here = this.checks.filter((c) => c.sel && sameSel(c.sel, s));
    const notes = here.map((c) => `<p class="me-note bad">${esc(c.text)}</p>`).join('');
    switch (s.kind) {
      case 'node': {
        const n = nodeById(map, s.id);
        if (!n) return '';
        const roads = edgesAt(map, s.id);
        return `<h3>JUNCTION ${esc(n.id)} <span class="me-sub">${n.x.toFixed(1)}, ${n.z.toFixed(1)}</span></h3>${notes}
          <p class="me-note">Drag it to move it; drop it on another junction to join them. With ROAD, click it to start a road from here.</p>
          <h4>CONTROL</h4><div class="me-row">${btn('control', 'NONE', { arg: '', on: !n.control, sub: 'give way to main roads' })}${btn('control', 'LIGHTS', { arg: 'signal', on: n.control === 'signal' })}${btn('control', 'STOP', { arg: 'stop', on: n.control === 'stop', sub: 'minor roads stop' })}</div>
          ${roads.length === 1 ? `<h4>DEAD END</h4><div class="me-row">${btn('barrier', 'OPEN', { arg: '0', on: !n.barrier })}${btn('barrier', 'BARRIER', { arg: '1', on: !!n.barrier, sub: 'across the road' })}</div>` : ''}
          <h4>ROADS HERE <b>${roads.length}</b></h4><div class="me-row">${roads.map((e) => pick(`${e.id} · ${e.style}`, { kind: 'edge', id: e.id })).join('')}</div>
          <div class="me-row">${del}</div>`;
      }
      case 'edge':
      case 'via': {
        const id = s.kind === 'edge' ? s.id : s.edge;
        const e = edgeById(map, id);
        if (!e) return '';
        const way = oneWayOf(e);
        const lanes = Math.max(e.lanes[0], e.lanes[1]);
        const pts = this.curves.get(map, e);
        const a = nodeById(map, e.a);
        const b = nodeById(map, e.b);
        const dir = (from: typeof a, to: typeof b) => (from && to ? compass(to.x - from.x, to.z - from.z) : '');
        const head =
          s.kind === 'via'
            ? `<h3>CURVE HANDLE ${s.i + 1} <span class="me-sub">of ${esc(e.id)}</span></h3><p class="me-note">Drag it to bend the road; Del takes it out.</p><div class="me-row">${del}${pick('THE ROAD', { kind: 'edge', id })}</div>`
            : '';
        return `${head}<h3>ROAD ${esc(e.id)} <span class="me-sub">${STYLE_LABEL[e.style]} · ${Math.round(polyLength(pts))} M</span></h3>${s.kind === 'edge' ? notes : ''}
          <div class="me-row">${ROAD_STYLES.map((st) => btn('style', STYLE_LABEL[st], { arg: st, on: e.style === st })).join('')}</div>
          <h4>LANES EACH WAY</h4><div class="me-row">${[1, 2, 3, 4].map((k) => btn('lanes', String(k), { arg: k, on: lanes === k })).join('')}</div>
          <h4>DIRECTION</h4><div class="me-row">${btn('way', 'TWO-WAY', { arg: 'both', on: way === 'both' })}${btn('way', `ONE-WAY ${dir(a, b)}`, { arg: 'ab', on: way === 'ab', sub: `${e.a} → ${e.b}` })}${btn('way', `ONE-WAY ${dir(b, a)}`, { arg: 'ba', on: way === 'ba', sub: `${e.b} → ${e.a}` })}${way !== 'both' ? btn('flip', 'FLIP') : ''}</div>
          ${num('width', 'WIDTH', e.width, { min: 5, max: 40, unit: 'm kerb to kerb' })}
          ${num('median', 'MEDIAN', e.median ?? 0, { min: 0, max: Math.max(0, e.width - 6), unit: 'm planted' })}
          ${num('speed', 'LIMIT', (e.speed ?? (e.style === 'boulevard' || e.style === 'causeway' ? 17 : 12)) * 3.6, { min: 10, max: 130, step: 5, unit: 'km/h' })}
          <h4>ACCESS</h4><div class="me-row">${btn('access', 'OPEN', { arg: '', on: !e.access })}${btn('access', 'CLOSED', { arg: 'closed', on: e.access === 'closed', sub: 'barriers both ends' })}${btn('access', 'PEDESTRIAN', { arg: 'pedestrian', on: e.access === 'pedestrian', sub: 'paved, no cars' })}</div>
          <div class="me-row">${btn('major', 'MAIN ROAD', { arg: e.major ? '0' : '1', on: !!e.major, sub: 'others give way to it' })}</div>
          <h4>LEVEL</h4><div class="me-row">${btn('deck', 'ON THE GROUND', { arg: '', on: !e.deck })}${btn('deck', 'RAISED', { arg: e.deck ? e.deck.height : 6, on: !!e.deck, sub: 'a bridge or an overpass' })}</div>
          ${e.deck ? `${num('deckHeight', 'HEIGHT', e.deck.height, { min: 1, max: 12, unit: 'm' })}${num('rampA', `RAMP AT ${esc(e.a)}`, e.deck.ramp[0], { min: e.deck.height * 4, step: 1, unit: 'm' })}${num('rampB', `RAMP AT ${esc(e.b)}`, e.deck.ramp[1], { min: e.deck.height * 4, step: 1, unit: 'm' })}` : ''}
          <h4>CURVE <b>${e.via?.length ?? 0}</b></h4><p class="me-note">Drag a + on the road to bend it there; drag a handle to move it.</p>
          <div class="me-row">${e.via?.length ? btn('straighten', 'STRAIGHTEN') : ''}${pick(`END ${e.a}`, { kind: 'node', id: e.a })}${pick(`END ${e.b}`, { kind: 'node', id: e.b })}</div>
          ${s.kind === 'edge' ? `<div class="me-row">${del}</div>` : ''}`;
      }
      case 'shape':
      case 'vertex': {
        const sh = shapeById(map, s.of, s.id);
        if (!sh) return '';
        const list = s.of === 'surface' ? map.surfaces : map.areas;
        const idx = list.findIndex((x) => x.id === s.id);
        const head = s.kind === 'vertex' ? `<h3>CORNER ${s.i + 1} <span class="me-sub">of ${esc(sh.id)}</span></h3><p class="me-note">Drag it to move it.</p><div class="me-row">${del}${pick('THE SHAPE', { kind: 'shape', of: s.of, id: s.id })}</div>` : '';
        const fill = `<h4>FILL</h4><div class="me-row"><label class="me-field">${'' /* */}<select name="fillKind">${STREET_PROP_KINDS.map((k) => `<option value="${k}"${k === 'palm' ? ' selected' : ''}>${k.replace(/_/g, ' ').toUpperCase()}</option>`).join('')}</select></label><label class="me-field">EVERY <input name="fillSpacing" type="number" min="3" max="80" value="14"><small>m</small></label></div><div class="me-row">${btn('fill', 'FILL', { sub: 'off roads, water, lots' })}${btn('clearFill', 'CLEAR', { sub: 'that kind, inside' })}</div>`;
        if (s.of === 'surface') {
          const surf = map.surfaces[idx];
          return `${head}<h3>${surf.kind.toUpperCase()} ${esc(surf.id)} <span class="me-sub">${sh.poly.length} corners</span></h3>${s.kind === 'shape' ? notes : ''}
            <div class="me-row">${SURFACE_KINDS.map((k) => btn('surfaceKind', k.toUpperCase(), { arg: k, on: surf.kind === k })).join('')}</div>
            <h4>ORDER <span class="me-sub">painted ${idx + 1} of ${list.length}; later paints over earlier</span></h4><div class="me-row">${btn('order', 'EARLIER', { arg: -1, disabled: idx === 0 })}${btn('order', 'LATER', { arg: 1, disabled: idx === list.length - 1 })}</div>
            <p class="me-note">Drag a corner to move it, a + to add one; Shift-drag moves the whole shape.</p>${fill}
            ${s.kind === 'shape' ? `<div class="me-row">${del}</div>` : ''}`;
        }
        const area = map.areas[idx];
        return `${head}<h3>AREA ${esc(area.name)} <span class="me-sub">${sh.poly.length} corners</span></h3>
          <label class="me-field">NAME <input data-input="areaName" value="${esc(area.name)}" maxlength="30"></label>
          <h4>STYLE <span class="me-sub">how it behaves (crowds, buildings)</span></h4>
          <div class="me-row">${DISTRICTS.map((dn) => `<button type="button" class="me-btn me-dist${area.style === dn ? ' on' : ''}" data-act="areaStyle" data-arg="${dn}" style="--hue:${DISTRICT_HUE[dn]}">${DISTRICT_NAMES[dn]}</button>`).join('')}</div>
          <p class="me-note">The first area holding a point names it; outside them all, the nearest. Shift-drag moves it.</p>${fill}
          ${s.kind === 'shape' ? `<div class="me-row">${del}</div>` : ''}`;
      }
      case 'place': {
        const p = map.places[s.which];
        if (!p) return '';
        const bays = 'bays' in p ? (p as { bays: unknown[] }).bays.length : 0;
        return `<h3>${STATION_LABEL[s.which]}${s.which === 'spawn' ? '' : ' STATION'} <span class="me-sub">${p.x.toFixed(1)}, ${p.z.toFixed(1)}</span></h3>${notes}
          <p class="me-note">${s.which === 'spawn' ? 'Where a life starts. Drag it; R turns it.' : `Its door, with ${bays} bay${bays === 1 ? '' : 's'}: they move and turn with it. Its building is a lot of its kind.`}</p>
          <div class="me-row">${turn}${s.which === 'spawn' ? '' : del}</div>`;
      }
      case 'race':
      case 'racePoint': {
        const ri = s.kind === 'race' ? s.i : s.race;
        const r = map.content.races[ri];
        if (!r) return '';
        const head =
          s.kind === 'racePoint'
            ? `<h3>${s.i === 0 ? 'START' : s.i === r.points.length - 1 ? 'FINISH' : `CHECKPOINT ${s.i}`} <span class="me-sub">of ${esc(r.name)}</span></h3>${notes}<div class="me-row">${del}${pick('THE RACE', { kind: 'race', i: ri })}</div>`
            : '';
        return `${head}<h3>RACE ${esc(r.name)} <span class="me-sub">${r.points.length - 1} checkpoints</span></h3>
          <label class="me-field">NAME <input data-input="raceName" value="${esc(r.name)}" maxlength="40"></label>
          ${num('racePar', 'PAR', r.par ?? 0, { min: 0, step: 1, unit: 's (0: worked out)' })}
          <p class="me-note">Points snap to the roads' centrelines at load. Drag them; drag a + to add one.</p>
          <div class="me-row">${btn('reverse', 'REVERSE')}${s.kind === 'race' ? del : ''}</div>`;
      }
      case 'item':
        return this.itemHtml(map, s.list, s.i, { btn, num, sel, del, turn, notes });
    }
  }

  private itemHtml(
    map: MapFile,
    list: ItemList,
    i: number,
    h: {
      btn: (act: string, label: string, o?: { arg?: string | number; on?: boolean; sub?: string; disabled?: boolean }) => string;
      num: (input: string, label: string, value: number, o?: { min?: number; max?: number; step?: number; unit?: string }) => string;
      sel: (input: string, label: string, value: string, options: ReadonlyArray<readonly [string, string]>) => string;
      del: string;
      turn: string;
      notes: string;
    },
  ): string {
    const it = itemAt(map, list, i) as unknown as Record<string, unknown> & { x: number; z: number };
    if (!it) return '';
    const { btn, num, sel, del, turn, notes } = h;
    const title = `<h3>${LIST_LABEL[list]} ${typeof it.id === 'string' ? esc(it.id) : i + 1} <span class="me-sub">${it.x.toFixed(1)}, ${it.z.toFixed(1)}</span></h3>${notes}`;
    const snaps: ReadonlyArray<readonly [string, string]> = [
      ['', 'WHERE IT IS'],
      ['pavement', 'PAVEMENT'],
      ['kerb', 'KERB (A CAR)'],
      ['lane', 'LANE'],
    ];
    switch (list) {
      case 'lots': {
        const l = it as unknown as MapLot;
        return `${title}<div class="me-row">${LOT_KINDS.map((k) => btn('lotKind', k.toUpperCase(), { arg: k, on: l.kind === k })).join('')}</div>
          ${num('item:w', 'WIDTH', l.w, { min: 2, max: 80 })}${num('item:d', 'DEPTH', l.d, { min: 2, max: 80 })}${num('item:h', 'HEIGHT', l.h, { min: 2, max: 40 })}
          <h4>WALLS</h4><div class="me-row ge-swatches">${WALLS.map((c, k) => `<button type="button" class="ge-swatch${l.wall === k ? ' on' : ''}" data-act="wall" data-arg="${k}" style="background:${c}"></button>`).join('')}</div>
          <h4>ROOF</h4><div class="me-row ge-swatches">${ROOFS.map((c, k) => `<button type="button" class="ge-swatch${l.roof === k ? ' on' : ''}" data-act="roof" data-arg="${k}" style="background:${c}"></button>`).join('')}</div>
          ${sel('itemText:sign', 'SIGN', l.sign ?? '', [['', 'NONE'], ...SIGNS.map((g) => [g.name, g.name] as const)])}
          <p class="me-note">The front faces the arrow. Drag to move; R turns.</p><div class="me-row">${turn}${del}</div>`;
      }
      case 'pads':
        return `${title}${num('item:w', 'WIDTH', it.w as number, { min: 4, max: 80 })}${num('item:d', 'DEPTH', it.d as number, { min: 4, max: 80 })}<div class="me-row">${btn('toggle', 'PAINTED BAYS', { arg: 'bays', on: !!it.bays })}</div><div class="me-row">${turn}${del}</div>`;
      case 'piers':
        return `${title}${num('item:length', 'LENGTH', it.length as number, { min: 4, max: 120 })}${num('item:width', 'WIDTH', it.width as number, { min: 1, max: 10 })}<div class="me-row">${btn('toggle', 'LAMP AT THE END', { arg: 'lamp', on: !!it.lamp })}</div><p class="me-note">From where it leaves the shore, out along the arrow. Its boat slips move with it.</p><div class="me-row">${turn}${del}</div>`;
      case 'boats':
        return `${title}${num('item:length', 'LENGTH', it.length as number, { min: 3, max: 30 })}${num('item:paint', 'PAINT', it.paint as number, { min: 0, max: 11, step: 1 })}<div class="me-row">${turn}${del}</div>`;
      case 'slips':
      case 'parking':
        return `${title}<p class="me-note">${list === 'parking' ? 'A parked car (some are filled at the start of a life).' : `A boat's berth by pier ${esc(String(it.pier))}.`}</p><div class="me-row">${turn}${del}</div>`;
      case 'fountains':
        return `${title}<p class="me-note">Its basin is drawn round it on the plaza it stands in (one to a plaza; anywhere else it's left out).</p><div class="me-row">${del}</div>`;
      case 'sprinklers':
        return `${title}<p class="me-note">Sweeps its fan either side of the arrow by day while it's dry, on and off.</p><div class="me-row">${turn}${del}</div>`;
      case 'props':
        return `${title}${sel('itemText:kind', 'KIND', it.kind as string, STREET_PROP_KINDS.map((k) => [k, k.replace(/_/g, ' ').toUpperCase()] as const))}${num('item:scale', 'SCALE', it.scale as number, { min: 0.3, max: 3, step: 0.05 })}<div class="me-row">${turn}${del}</div>`;
      case 'payphones': {
        const jobs = map.content.jobs.filter((j) => !j.direct && j.phone === it.id);
        return `${title}${sel('itemText:snap', 'SNAP', (it.snap as string) ?? '', snaps)}<h4>RINGS FOR <b>${jobs.length}</b></h4>${jobs.length ? `<ul class="me-hosts">${jobs.map((j) => `<li><b>${esc(j.title)}</b></li>`).join('')}</ul>` : '<p class="me-note">No job rings here yet (jobs name their phone in the file).</p>'}<div class="me-row">${del}</div>`;
      }
      case 'frenzies': {
        const f = it as unknown as ContentFrenzy;
        const lim = FRENZY_LIMITS[f.goal];
        return `${title}${sel('itemText:goal', 'GOAL', f.goal, FRENZY_GOALS.map((g) => [g, FRENZY_LIMITS[g].label] as const))}
          ${num('item:target', 'TARGET', f.target, { min: lim.target[0], max: lim.target[1], step: lim.step })}${num('item:seconds', 'SECONDS', f.seconds, { min: lim.seconds[0], max: lim.seconds[1], step: 5 })}
          ${sel('itemText:gift', 'GIFT', f.gift ?? '', [['', 'NONE'], ...FRENZY_GIFTS.map((g) => [g, g.toUpperCase()] as const)])}
          ${sel('itemText:snap', 'SNAP', f.snap ?? '', snaps)}<div class="me-row">${del}</div>`;
      }
      case 'packages':
        return `${title}${sel('itemText:where', 'WHERE', (it.where as string) ?? '', [['', '—'], ['alley', 'ALLEY'], ['park', 'PARK'], ['plaza', 'PLAZA']])}<p class="me-note">Its place in the list is its number in the save.</p><div class="me-row">${del}</div>`;
      case 'places': {
        const p = it as unknown as ContentPlace;
        const users = usersOf(map, 'places', i);
        return `<h3>${p.role ? p.role.toUpperCase() : 'PLACE'} ${esc(p.id)} <span class="me-sub">${p.at ? `by ${esc(p.at)}` : `${p.x.toFixed(1)}, ${p.z.toFixed(1)}`}</span></h3>${notes}
          ${p.at ? `<p class="me-note">It stands by ${esc(p.at)} (moves with it).</p>` : sel('itemText:snap', 'SNAP', p.snap ?? '', snaps)}
          ${p.role === 'exports' ? `${num('item:bayW', 'BAY ½ WIDTH', p.bay?.[0] ?? 3.6, { min: 1, max: 10, step: 0.1 })}${num('item:bayD', 'BAY ½ LENGTH', p.bay?.[1] ?? 4.6, { min: 1, max: 10, step: 0.1 })}` : ''}
          <div class="me-row">${btn('toggle', 'BUS SHELTER', { arg: 'shelter', on: !!p.shelter })}</div>
          ${users.length ? `<h4>USED BY</h4><ul class="me-hosts">${users.map((u) => `<li>${esc(u)}</li>`).join('')}</ul>` : ''}
          <div class="me-row">${p.heading !== undefined ? turn : ''}${del}</div>`;
      }
    }
  }

  private say(text: string): void {
    window.clearTimeout(this.toastTimer);
    this.toastEl.textContent = text;
    this.toastEl.hidden = false;
    this.toastTimer = window.setTimeout(() => (this.toastEl.hidden = true), TOAST_MS);
  }

  // --- Drawing ---

  private redraw(): void {
    if (this.redrawQueued || this.root.hidden) return;
    this.redrawQueued = true;
    requestAnimationFrame(() => {
      this.redrawQueued = false;
      this.draw();
    });
  }

  private draw(): void {
    const map = this.pending ?? this.map;
    if (!map || this.root.hidden) return;
    const ctx = this.ctx;
    const v = this.view;
    const k = this.dpr;
    const s = v.scale;
    const px = 1 / s;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.fillStyle = GROUND.sea;
    ctx.fillRect(0, 0, v.width, v.height);
    ctx.setTransform(k * s, 0, 0, k * s, k * (v.width / 2 - v.cx * s), k * (v.height / 2 - v.cz * s));
    const x0 = v.cx - v.width / 2 / s;
    const x1 = v.cx + v.width / 2 / s;
    const z0 = v.cz - v.height / 2 / s;
    const z1 = v.cz + v.height / 2 / s;
    const seen = (x: number, z: number, r: number) => x + r >= x0 && x - r <= x1 && z + r >= z0 && z - r <= z1;
    const sel = this.sel;
    const cyan = '#2ee6ff';

    // The cap: 2 km round the map's middle.
    const ext = mapExtent(map);
    const mx = (ext.minX + ext.maxX) / 2;
    const mz = (ext.minZ + ext.maxZ) / 2;
    ctx.strokeStyle = 'rgb(255 255 255 / 0.12)';
    ctx.lineWidth = px;
    ctx.setLineDash([8 * px, 8 * px]);
    ctx.strokeRect(mx - MAP_MAX_EXTENT / 2, mz - MAP_MAX_EXTENT / 2, MAP_MAX_EXTENT, MAP_MAX_EXTENT);
    ctx.setLineDash([]);

    // Ground: shapes in paint order.
    for (const sh of map.surfaces) {
      ctx.fillStyle = GROUND[sh.kind];
      polyPath(ctx, sh.poly);
      ctx.fill();
    }
    // Pads, piers, lots.
    for (const p of map.pads) {
      if (!seen(p.x, p.z, Math.max(p.w, p.d))) continue;
      ctx.fillStyle = '#4a4d55';
      polyPath(ctx, rectCorners(p.x, p.z, p.rot, p.w, p.d));
      ctx.fill();
    }
    for (const p of map.piers) {
      const r = pierRect(p);
      if (!seen(r.x, r.z, p.length)) continue;
      ctx.fillStyle = '#8a6a48';
      polyPath(ctx, rectCorners(r.x, r.z, r.rot, r.w, r.d));
      ctx.fill();
    }

    // Roads: kerb to kerb, then the markings.
    const edges = map.roads.edges;
    const drawEdge = (e: MapEdge, color: string, extra = 0) => {
      const pts = this.curves.get(map, e);
      if (pts.length < 4) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(e.width + extra, 2 * px);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      linePath(ctx, pts);
      ctx.stroke();
    };
    for (const e of edges) if (e.deck) drawEdge(e, 'rgb(0 0 0 / 0.35)', 4);
    for (const e of edges) drawEdge(e, e.access === 'pedestrian' ? '#8f8170' : e.access === 'closed' ? '#4b3b3e' : e.style === 'boulevard' ? '#454852' : '#3a3d45');
    for (const e of edges) {
      const pts = this.curves.get(map, e);
      if (pts.length < 4) continue;
      if (e.deck) {
        ctx.strokeStyle = '#c9c4b8';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([]);
        for (const side of [-1, 1]) {
          linePath(ctx, offsetLine(pts, (side * e.width) / 2));
          ctx.stroke();
        }
      }
      if (e.median) {
        ctx.strokeStyle = '#3f6b40';
        ctx.lineWidth = e.median;
        linePath(ctx, pts);
        ctx.stroke();
      } else if (e.access !== 'pedestrian' && e.lanes[0] === e.lanes[1] && s > 0.6) {
        ctx.strokeStyle = 'rgb(255 210 63 / 0.7)';
        ctx.lineWidth = Math.max(0.3, px);
        ctx.setLineDash([3, 3]);
        linePath(ctx, pts);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (e.lanes[0] !== e.lanes[1]) this.arrows(pts, e.lanes[1] === 0 ? 1 : -1, px);
      if (e.access === 'closed') {
        ctx.strokeStyle = '#ff3b4f';
        ctx.lineWidth = 2 * px;
        ctx.setLineDash([6 * px, 6 * px]);
        linePath(ctx, pts);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    // Junction discs and dots.
    const degree = new Map<string, number>();
    for (const e of edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
    for (const n of map.roads.nodes) {
      if (!seen(n.x, n.z, 20)) continue;
      const deg = degree.get(n.id) ?? 0;
      if (deg > 1) {
        let r = 0;
        for (const e of edges) if (e.a === n.id || e.b === n.id) r = Math.max(r, e.width / 2);
        ctx.fillStyle = '#3d4049';
        ctx.beginPath();
        ctx.arc(n.x, n.z, r + 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Lots over the roads' edges (a lot on a road shows).
    for (const l of map.lots) {
      if (!seen(l.x, l.z, Math.max(l.w, l.d))) continue;
      const c = rectCorners(l.x, l.z, l.rot, l.w, l.d);
      ctx.fillStyle = WALLS[l.wall] ?? '#ccc';
      ctx.globalAlpha = 0.75;
      polyPath(ctx, c);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = ROOFS[l.roof] ?? '#666';
      ctx.lineWidth = Math.max(0.6, px);
      ctx.stroke();
      if (s > 1.2) {
        // The front: a tick on the face it opens on.
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 2 * px;
        ctx.beginPath();
        ctx.moveTo(l.x, l.z);
        ctx.lineTo(l.x + (Math.sin(l.rot) * l.d) / 2, l.z + (Math.cos(l.rot) * l.d) / 2);
        ctx.stroke();
      }
    }
    // Small things zoomed in: boats, slips, parking, props.
    if (s > 0.8) {
      for (const b of map.boats) {
        ctx.fillStyle = '#e8e4da';
        polyPath(ctx, rectCorners(b.x, b.z, b.rot, b.length * 0.38, b.length));
        ctx.fill();
      }
      ctx.strokeStyle = 'rgb(255 255 255 / 0.55)';
      ctx.lineWidth = Math.max(0.15, px);
      for (const p of map.parking) {
        if (!seen(p.x, p.z, 4)) continue;
        polyPath(ctx, rectCorners(p.x, p.z, p.heading, 2.2, 4.6));
        ctx.stroke();
      }
      for (const p of map.slips) {
        polyPath(ctx, rectCorners(p.x, p.z, p.rot, 3, 8));
        ctx.stroke();
      }
      // Park water: a fountain's basin, a sprinkler's dot.
      ctx.fillStyle = '#3fa9d6';
      for (const f of map.fountains) {
        ctx.beginPath();
        ctx.arc(f.x, f.z, 4.4, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const q of map.sprinklers) {
        ctx.beginPath();
        ctx.arc(q.x, q.z, 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (s >= PROPS_FROM_SCALE) {
      for (const p of map.props) {
        if (!seen(p.x, p.z, 3)) continue;
        const tree = p.kind === 'palm' || p.kind.startsWith('tree') || p.kind === 'flame_tree';
        ctx.fillStyle = tree ? '#3f8a3f' : p.kind === 'streetlamp' ? '#ffd23f' : '#b8bcc6';
        ctx.beginPath();
        ctx.arc(p.x, p.z, tree ? 1.6 * p.scale : 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Junction markers.
    for (const n of map.roads.nodes) {
      if (!seen(n.x, n.z, 20)) continue;
      const deg = degree.get(n.id) ?? 0;
      const r = 4 * px;
      ctx.fillStyle = deg === 0 ? '#ff3b4f' : '#e8ecf5';
      ctx.beginPath();
      ctx.arc(n.x, n.z, r, 0, Math.PI * 2);
      ctx.fill();
      if (n.control) {
        ctx.strokeStyle = n.control === 'signal' ? '#5dff9a' : '#ff3b4f';
        ctx.lineWidth = 2 * px;
        ctx.beginPath();
        ctx.arc(n.x, n.z, r + 3 * px, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (n.barrier) {
        ctx.fillStyle = '#ff3b4f';
        ctx.fillRect(n.x - 6 * px, n.z - 1.5 * px, 12 * px, 3 * px);
      }
      if (n.id === this.chain) {
        ctx.strokeStyle = '#ffd23f';
        ctx.lineWidth = 2.5 * px;
        ctx.beginPath();
        ctx.arc(n.x, n.z, r + 6 * px, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    // Areas: outlines and names.
    ctx.font = `700 ${11 * px}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const a of map.areas) {
      const on = (sel?.kind === 'shape' || sel?.kind === 'vertex') && sel.of === 'area' && sel.id === a.id;
      ctx.strokeStyle = `hsl(${DISTRICT_HUE[a.style]} 80% 65% / ${on ? 1 : 0.55})`;
      ctx.lineWidth = (on ? 2.5 : 1.5) * px;
      ctx.setLineDash([10 * px, 6 * px]);
      polyPath(ctx, a.poly);
      ctx.stroke();
      ctx.setLineDash([]);
      let cx = 0;
      let cz = 0;
      for (const [x, z] of a.poly) {
        cx += x;
        cz += z;
      }
      ctx.fillStyle = `hsl(${DISTRICT_HUE[a.style]} 80% 75% / 0.8)`;
      ctx.fillText(a.name, cx / a.poly.length, cz / a.poly.length);
    }
    // Races: dashed courses, numbered.
    map.content.races.forEach((r, ri) => {
      const col = RACE_COLORS[ri % RACE_COLORS.length];
      const on = (sel?.kind === 'race' && sel.i === ri) || (sel?.kind === 'racePoint' && sel.race === ri);
      ctx.strokeStyle = col;
      ctx.globalAlpha = on ? 1 : 0.6;
      ctx.lineWidth = (on ? 2.5 : 1.5) * px;
      ctx.setLineDash([6 * px, 4 * px]);
      ctx.beginPath();
      r.points.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
      ctx.stroke();
      ctx.setLineDash([]);
      r.points.forEach(([x, z], i) => this.badge(x, z, i === 0 ? 'S' : i === r.points.length - 1 ? 'F' : String(i), col, px, 7));
      ctx.globalAlpha = 1;
    });
    // Content and places as badges.
    const c = map.content;
    c.places.forEach((p) => p.at === undefined && this.badge(p.x, p.z, p.role ? p.role[0].toUpperCase() : '•', p.role ? ROLE_COLOR[p.role] : '#c8ccd6', px));
    c.payphones.forEach((p) => this.badge(p.x, p.z, 'P', '#2ee6ff', px));
    c.frenzies.forEach((p) => this.badge(p.x, p.z, 'F', '#ff5ad1', px));
    c.packages.forEach((p) => this.badge(p.x, p.z, '$', '#ffd23f', px, 6));
    for (const g of c.gangs) for (const hgo of g.hangouts) this.badge(hgo.x, hgo.z, 'G', '#ff8a5c', px, 6);
    for (const which of ['police', 'fire', 'hospital'] as const) {
      const p = map.places[which];
      if (p) this.badge(p.x, p.z, which === 'police' ? 'PD' : which === 'fire' ? 'FD' : 'H', which === 'police' ? '#4fa8ff' : which === 'fire' ? '#ff5a3c' : '#ffffff', px, 9);
    }
    const sp = map.places.spawn;
    this.arrow(sp.x, sp.z, sp.heading, '#5dff9a', px);

    // Checks: red rings where they are.
    ctx.strokeStyle = '#ff3b4f';
    ctx.lineWidth = 2 * px;
    for (const ch of this.checks) {
      const at = ch.at ?? (ch.sel && selectionPoint(map, ch.sel));
      if (!at || !seen(at.x, at.z, 20)) continue;
      ctx.beginPath();
      ctx.arc(at.x, at.z, 12 * px, 0, Math.PI * 2);
      ctx.stroke();
    }

    // The selection.
    if (sel) this.drawSelection(map, sel, px, cyan);

    // Drawing in progress: a road from the last junction, a shape's corners.
    const hv = this.hover;
    if (this.tool === 'road' && this.chain && hv) {
      const n = nodeById(map, this.chain);
      if (n) {
        ctx.strokeStyle = 'rgb(255 210 63 / 0.8)';
        ctx.lineWidth = Math.max(px * 2, 2);
        ctx.setLineDash([6 * px, 4 * px]);
        ctx.beginPath();
        ctx.moveTo(n.x, n.z);
        ctx.lineTo(hv.x, hv.z);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    if (this.draft.length) {
      const pts = hv ? [...this.draft, hv] : this.draft;
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 2 * px;
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
      if (this.tool !== 'race' && pts.length > 2) ctx.closePath();
      ctx.stroke();
      if (this.tool === 'shape' && pts.length > 2) {
        ctx.fillStyle = GROUND[this.shapeKind];
        ctx.globalAlpha = 0.5;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      for (const p of this.draft) this.dot(p.x, p.z, '#ffd23f', px, 4);
    }
    if (this.placing && hv) this.dot(hv.x, hv.z, '#ffd23f', px, 5);
  }

  private drawSelection(map: MapFile, sel: GraphSel, px: number, cyan: string): void {
    const ctx = this.ctx;
    ctx.strokeStyle = cyan;
    ctx.lineWidth = 2.5 * px;
    switch (sel.kind) {
      case 'node': {
        const n = nodeById(map, sel.id);
        if (n) {
          ctx.beginPath();
          ctx.arc(n.x, n.z, 9 * px, 0, Math.PI * 2);
          ctx.stroke();
        }
        break;
      }
      case 'edge':
      case 'via': {
        const e = edgeById(map, sel.kind === 'edge' ? sel.id : sel.edge);
        if (!e) break;
        const pts = this.curves.get(map, e);
        ctx.globalAlpha = 0.9;
        for (const side of [-1, 1]) {
          linePath(ctx, offsetLine(pts, (side * e.width) / 2));
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        // The curve's control polygon, faint.
        const ctrl = controlPoints(map, e);
        if (ctrl && ctrl.length > 2) {
          ctx.strokeStyle = 'rgb(46 230 255 / 0.35)';
          ctx.lineWidth = px;
          ctx.setLineDash([4 * px, 4 * px]);
          ctx.beginPath();
          ctrl.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
          ctx.stroke();
          ctx.setLineDash([]);
        }
        break;
      }
      case 'shape':
      case 'vertex': {
        const sh = shapeById(map, sel.of, sel.id);
        if (!sh) break;
        polyPath(ctx, sh.poly);
        ctx.stroke();
        break;
      }
      case 'item': {
        const it = itemAt(map, sel.list, sel.i) as unknown as Record<string, number>;
        if (!it) break;
        if (sel.list === 'lots' || sel.list === 'pads') polyPath(ctx, rectCorners(it.x, it.z, it.rot, it.w + 2, it.d + 2));
        else if (sel.list === 'piers') {
          const r = pierRect(it as never);
          polyPath(ctx, rectCorners(r.x, r.z, r.rot, r.w + 2, r.d + 2));
        } else {
          ctx.beginPath();
          ctx.arc(it.x, it.z, 11 * px, 0, Math.PI * 2);
        }
        ctx.stroke();
        const ang = sel.list === 'parking' || sel.list === 'props' || sel.list === 'sprinklers' ? it.heading : it.rot ?? it.heading;
        if (typeof ang === 'number') this.arrow(it.x, it.z, ang, cyan, px);
        break;
      }
      case 'place': {
        const p = map.places[sel.which];
        if (!p) break;
        ctx.beginPath();
        ctx.arc(p.x, p.z, 13 * px, 0, Math.PI * 2);
        ctx.stroke();
        this.arrow(p.x, p.z, p.heading, cyan, px);
        if ('bays' in p) for (const b of (p as { bays: Array<{ x: number; z: number; heading: number }> }).bays) this.arrow(b.x, b.z, b.heading, 'rgb(46 230 255 / 0.6)', px);
        break;
      }
      case 'race':
      case 'racePoint': {
        const r = map.content.races[sel.kind === 'race' ? sel.i : sel.race];
        if (!r) break;
        if (sel.kind === 'racePoint') {
          const p = r.points[sel.i];
          if (p) {
            ctx.beginPath();
            ctx.arc(p[0], p[1], 11 * px, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
        break;
      }
    }
    // Handles and "+"s.
    for (const h of handlesOf(map, sel)) this.dot(h.x, h.z, sameSel(h.sel, sel) ? '#ffffff' : cyan, px, 5);
    if (!this.drag || this.drag.mode === 'pan') for (const g of ghostsOf(map, sel, this.curves)) this.plus(g.x, g.z, px);
  }

  /** One-way arrows along a road (+1 a→b, −1 b→a). */
  private arrows(pts: number[], dir: 1 | -1, px: number): void {
    const ctx = this.ctx;
    const spacing = Math.max(30, 80 * px);
    let acc = spacing / 2;
    ctx.fillStyle = 'rgb(255 255 255 / 0.85)';
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const dx = pts[i + 2] - pts[i];
      const dz = pts[i + 3] - pts[i + 1];
      const l = Math.hypot(dx, dz);
      acc += l;
      if (acc < spacing || l === 0) continue;
      acc = 0;
      const ux = (dx / l) * dir;
      const uz = (dz / l) * dir;
      const x = pts[i];
      const z = pts[i + 1];
      const a = Math.max(2.5, 6 * px);
      ctx.beginPath();
      ctx.moveTo(x + ux * a, z + uz * a);
      ctx.lineTo(x - ux * a - uz * a * 0.7, z - uz * a + ux * a * 0.7);
      ctx.lineTo(x - ux * a + uz * a * 0.7, z - uz * a - ux * a * 0.7);
      ctx.closePath();
      ctx.fill();
    }
  }

  private badge(x: number, z: number, text: string, color: string, px: number, r = 8): void {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, z, r * px, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#090b10';
    ctx.lineWidth = 1.5 * px;
    ctx.stroke();
    ctx.fillStyle = '#090b10';
    ctx.font = `900 ${(text.length > 1 ? 7 : 10) * px}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, z + 0.5 * px);
  }

  private dot(x: number, z: number, color: string, px: number, r: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    ctx.strokeStyle = '#090b10';
    ctx.lineWidth = 1.5 * px;
    ctx.beginPath();
    ctx.arc(x, z, r * px, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  private plus(x: number, z: number, px: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgb(9 11 16 / 0.75)';
    ctx.beginPath();
    ctx.arc(x, z, 6 * px, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#2ee6ff';
    ctx.lineWidth = 1.5 * px;
    ctx.beginPath();
    ctx.moveTo(x - 3.5 * px, z);
    ctx.lineTo(x + 3.5 * px, z);
    ctx.moveTo(x, z - 3.5 * px);
    ctx.lineTo(x, z + 3.5 * px);
    ctx.stroke();
  }

  /** A heading as an arrow (facing (sin h, cos h)). */
  private arrow(x: number, z: number, h: number, color: string, px: number): void {
    const ctx = this.ctx;
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    const L = 14 * px;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2 * px;
    ctx.beginPath();
    ctx.moveTo(x, z);
    ctx.lineTo(x + fx * L, z + fz * L);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + fx * (L + 5 * px), z + fz * (L + 5 * px));
    ctx.lineTo(x + fx * L - fz * 4 * px, z + fz * L + fx * 4 * px);
    ctx.lineTo(x + fx * L + fz * 4 * px, z + fz * L - fx * 4 * px);
    ctx.closePath();
    ctx.fill();
  }
}

function polyPath(ctx: CanvasRenderingContext2D, poly: ReadonlyArray<readonly [number, number]>): void {
  ctx.beginPath();
  poly.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
  ctx.closePath();
}

function linePath(ctx: CanvasRenderingContext2D, pts: ArrayLike<number>): void {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i + 1 < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
}

/** A polyline moved `d` m to its right (a kerb line). */
function offsetLine(pts: ArrayLike<number>, d: number): number[] {
  const out: number[] = [];
  const n = pts.length / 2;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, i + 1);
    const dx = pts[b * 2] - pts[a * 2];
    const dz = pts[b * 2 + 1] - pts[a * 2 + 1];
    const l = Math.hypot(dx, dz) || 1;
    out.push(pts[i * 2] - (dz / l) * d, pts[i * 2 + 1] + (dx / l) * d);
  }
  return out;
}

function polyLength(pts: ArrayLike<number>): number {
  let len = 0;
  for (let i = 2; i + 1 < pts.length; i += 2) len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  return len;
}

/** A direction on the map in words (north up: −z). */
function compass(dx: number, dz: number): string {
  const a = Math.atan2(dx, -dz);
  const names = ['NORTH', 'NORTH-EAST', 'EAST', 'SOUTH-EAST', 'SOUTH', 'SOUTH-WEST', 'WEST', 'NORTH-WEST'];
  return names[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
}


const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);


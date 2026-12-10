/**
 * MY MAPS on the title: the player's maps kept on this device
 * (world/customMaps.ts), each with PLAY, RENAME, EXPORT and DELETE, and
 * IMPORT for a map file (picked, or dropped on the title or the sheet on
 * a desktop). The map editor makes them on a desktop (MAP EDITOR here when
 * there's a fine pointer); playing and importing work on a phone too. The
 * pure parts (lines, id clashes, the reader's reasons, renaming) are
 * ui/myMapsModel.ts. A sheet on FrontDoor's stack: touch, mouse, keyboard
 * and pad as the other menus. docs/systems/ui.md *MY MAPS*.
 */
import type { GameAudio } from '../audio/gameAudio';
import { customWorldId, customMapId, listCustomMaps, readCustomMapText, removeCustomMap, writeCustomMapText } from '../world/customMaps';
import { WORLDS, worldSaveKey } from '../world/mapChoice';
import { parseMapFile, serializeMapFile } from '../world/mapFile';
import { ICONS } from './icons';
import { MenuNav, menuButton, overlay, type Panel } from './menu';
import { NAME_MAX, keptMap, keptMeta, planImport, problemLines, renamed, sizeText, sortKept, withId, type KeptMap } from './myMapsModel';
import type { TitleScreen } from './titleScreen';
import './myMaps.css';

export interface MyMapsDeps {
  audio: GameAudio;
  /** The world this page plays (`custom:<id>` on a kept map). */
  world: string;
  /** Reload into a world (the save written first); `play`: straight into a run there, not its title. */
  switchTo(world: string, play?: boolean): void;
  /** Start a run on the map this page already plays (PLAY on it, unchanged). */
  playHere(): void;
  /** Open the map editor over the title (desktop); `closed` runs when it shuts. Absent: no editor here. */
  openEditor?(closed: () => void): void;
  /** Does this screen have the editor now (a fine pointer: desktop)? */
  editorHere(): boolean;
  /** This page's map's progress was deleted: write no more of it. */
  forgetSave(): void;
  /** Show the keyboard / pad highlight on open. */
  showFocus(): boolean;
}

type Store = Pick<Storage, 'getItem' | 'removeItem'>;
const storage = (): Store | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/** The shipped maps a kept one can be a copy of: id → name. */
const SHIPPED: Readonly<Record<string, string>> = Object.fromEntries(WORLDS.map((w) => [w.id, w.name]));

interface DialogButton {
  label: string;
  sub?: string;
  primary?: boolean;
  risky?: boolean;
  act(): void;
}

export class MyMapsSheet implements Panel {
  readonly sheet = true;
  readonly root: HTMLElement;
  readonly nav: MenuNav;
  private readonly listEl: HTMLElement;
  private readonly dialogEl: HTMLElement;
  private readonly statusEl: HTMLElement;
  private readonly fileEl: HTMLInputElement;
  private readonly editorBtn: HTMLButtonElement;
  private readonly importBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;
  /** The list's and the dialog's buttons, dropped from the nav when redrawn. */
  private listItems: HTMLElement[] = [];
  private dialogItems: HTMLElement[] = [];
  private dialogBack: (() => void) | null = null;
  /** Each kept map's line, by id, while its text is the same. */
  private readonly lines = new Map<string, { text: string; line: KeptMap }>();
  private onClose: () => void = () => {};
  /** This page's kept map (null on a shipped one) and its text at boot: PLAY reloads only if it changed. */
  private readonly hereId: string | null;
  private readonly hereText: string | null;

  constructor(
    parent: HTMLElement,
    private readonly d: MyMapsDeps,
  ) {
    const { root, card } = overlay('my-maps', 'ui-sheet');
    this.root = root;
    this.nav = new MenuNav(root);
    this.hereId = customMapId(d.world);
    this.hereText = this.hereId ? readCustomMapText(this.hereId) : null;
    card.classList.add('mm-card');
    card.innerHTML = `
      <header class="sheet-head"><h2>MY MAPS</h2><div class="mm-head-btns"></div></header>
      <div class="sheet-body mm-body" data-scroll>
        <div class="mm-list"></div>
        <div class="mm-dialog" hidden></div>
      </div>
      <footer class="mm-status" aria-live="polite"></footer>
      <input type="file" class="mm-file" accept=".json,application/json" hidden>`;
    this.listEl = card.querySelector('.mm-list')!;
    this.dialogEl = card.querySelector('.mm-dialog')!;
    this.statusEl = card.querySelector('.mm-status')!;
    this.fileEl = card.querySelector('.mm-file')!;
    const head = card.querySelector('.mm-head-btns')!;
    this.importBtn = menuButton('IMPORT', { icon: 'plusSquare', className: 'small mm-head-btn' });
    this.editorBtn = menuButton('MAP EDITOR', { icon: 'map', className: 'small mm-head-btn' });
    head.append(this.importBtn, this.editorBtn);
    this.nav.add({ el: this.importBtn, activate: () => this.pickFile() });
    this.nav.add({ el: this.editorBtn, activate: () => this.openEditor() });
    this.closeBtn = document.createElement('button');
    this.closeBtn.type = 'button';
    this.closeBtn.tabIndex = -1;
    this.closeBtn.className = 'sheet-close';
    this.closeBtn.setAttribute('aria-label', 'Close');
    this.closeBtn.innerHTML = ICONS.close;
    card.querySelector('.sheet-head')!.append(this.closeBtn);
    this.nav.add({ el: this.closeBtn, activate: () => this.back() });
    this.fileEl.addEventListener('change', () => {
      const f = this.fileEl.files?.[0];
      this.fileEl.value = '';
      if (f) void this.importFile(f);
    });
    acceptDrops(root, (f) => void this.importFile(f));
    parent.append(root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(onClose: () => void): void {
    this.onClose = onClose;
    this.root.hidden = false;
    this.closeDialog();
    this.say('');
    this.render();
    this.focusFirst();
    this.nav.showFocus(this.d.showFocus());
  }

  hide(): void {
    this.root.hidden = true;
  }

  back(): void {
    if (this.root.hidden) return;
    if (!this.dialogEl.hidden) {
      this.d.audio.ui('back');
      const back = this.dialogBack;
      this.closeDialog();
      back?.();
      return;
    }
    this.root.hidden = true;
    this.d.audio.ui('back');
    this.onClose();
  }

  /** The kept maps' lines, in the list's order. */
  kept(): KeptMap[] {
    const out: KeptMap[] = [];
    for (const id of listCustomMaps()) {
      const text = readCustomMapText(id);
      if (text === null) continue;
      let c = this.lines.get(id);
      if (!c || c.text !== text) {
        c = { text, line: keptMap(id, text, SHIPPED[id] ?? null) };
        this.lines.set(id, c);
      }
      out.push(c.line);
    }
    return sortKept(out, this.hereId);
  }

  /** A map file's text (IMPORT, a drop, or a test): reads it, asks about a taken id, keeps it. */
  importText(text: string, fileName = 'the file'): void {
    const r = parseMapFile(text);
    if (!r.map) {
      this.d.audio.ui('fail');
      this.dialog('NOT IMPORTED', `${fileName} isn't a map this game reads:`, problemLines(r.problems), [{ label: 'OK', primary: true, act: () => this.closeDialog() }]);
      return;
    }
    const map = r.map;
    const canonical = serializeMapFile(map);
    const saved = this.savedIds();
    const plan = planImport(map, canonical, {
      keptText: (id) => readCustomMapText(id),
      kept: listCustomMaps(),
      shipped: SHIPPED,
      saved,
      keptName: (id) => this.kept().find((m) => m.id === id)?.name ?? id,
    });
    const keep = (id: string, text: string) => {
      this.closeDialog();
      if (!writeCustomMapText(id, text)) {
        this.d.audio.ui('fail');
        this.dialog('NOT KEPT', "This browser won't keep it (storage full, or private browsing).", [], [{ label: 'OK', primary: true, act: () => this.closeDialog() }]);
        return;
      }
      this.d.audio.ui('success');
      this.render();
      const name = this.kept().find((m) => m.id === id)?.name ?? id;
      if (r.problems.length) {
        this.dialog(
          `IMPORTED ${name.toUpperCase()}`,
          `${r.problems.length} entr${r.problems.length === 1 ? 'y' : 'ies'} in ${fileName} didn't read and ${r.problems.length === 1 ? 'was' : 'were'} left out:`,
          problemLines(r.problems),
          [
            { label: 'PLAY IT', primary: true, act: () => this.play(id) },
            { label: 'OK', act: () => (this.closeDialog(), this.focusRow(id)) },
          ],
          () => this.focusRow(id),
        );
      } else {
        this.say(`IMPORTED ${name.toUpperCase()}`);
        this.focusRow(id);
      }
    };
    if (plan.kind === 'same') {
      this.say(`${map.name.toUpperCase()} IS HERE ALREADY`);
      this.focusRow(plan.id);
      return;
    }
    if (plan.kind === 'new') return keep(plan.id, canonical);
    this.d.audio.ui('click');
    const here = plan.id === this.hereId;
    this.dialog(
      `${plan.id.toUpperCase()} IS TAKEN`,
      plan.by === 'kept'
        ? `“${plan.name}” is kept here under the same id${here ? ', and you’re on it now' : ''}.`
        : `${plan.id} is ${plan.name}'s id. Kept under it, it's your copy of ${plan.name} (the map editor opens it for ${plan.name}); ${plan.name} itself stays as it is.`,
      [],
      [
        plan.by === 'kept'
          ? { label: 'REPLACE IT', sub: saved.includes(plan.id) ? 'Its progress stays' : 'With this file', risky: true, act: () => keep(plan.id, canonical) }
          : { label: `AS YOUR ${plan.name}`, sub: `Kept as ${plan.id}`, act: () => keep(plan.id, canonical) },
        { label: 'KEEP BOTH', sub: `This one as ${plan.keepBothId}`, primary: true, act: () => keep(plan.keepBothId, withId(map, plan.keepBothId)) },
        { label: 'CANCEL', act: () => this.closeDialog() },
      ],
    );
  }

  // --- Actions ---

  private play(id: string): void {
    const line = this.kept().find((m) => m.id === id);
    if (!line?.playable) return this.say(line ? `CAN'T PLAY IT · ${line.why.toUpperCase()}` : '');
    this.d.audio.ui('confirm');
    this.closeDialog();
    if (id === this.hereId && readCustomMapText(id) === this.hereText) {
      // The map this page plays, as it was at boot: straight into a run.
      this.root.hidden = true;
      this.onClose();
      this.d.playHere();
      return;
    }
    this.say(`LOADING ${line.name.toUpperCase()}…`);
    this.d.switchTo(customWorldId(id), true);
  }

  private rename(m: KeptMap): void {
    this.d.audio.ui('click');
    const input = document.createElement('input');
    input.className = 'mm-input';
    input.value = m.name;
    input.maxLength = NAME_MAX;
    input.setAttribute('aria-label', 'Name');
    input.autocomplete = 'off';
    input.spellcheck = false;
    const save = () => {
      const text = readCustomMapText(m.id);
      const r = text === null ? { error: 'IT ISN’T HERE NOW' } : renamed(text, input.value);
      if ('error' in r) return this.say(r.error);
      if (!writeCustomMapText(m.id, r.text)) return this.say("THIS BROWSER WON'T KEEP IT");
      this.d.audio.ui('confirm');
      this.closeDialog();
      this.render();
      this.say(`RENAMED ${input.value.trim().toUpperCase()}`);
      this.focusRow(m.id);
    };
    // Typing is text, not the game's keys (WASD, Backspace, Space, Enter): Enter saves, Esc cancels.
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        save();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.back();
      }
    });
    input.addEventListener('keyup', (e) => e.stopPropagation());
    this.dialog(`RENAME ${m.name.toUpperCase()}`, `Its id (${m.id}) and its progress stay the same.`, [], [
      { label: 'SAVE', primary: true, act: save },
      { label: 'CANCEL', act: () => this.closeDialog() },
    ], () => this.focusRow(m.id), input);
    input.focus();
    input.select();
  }

  private exportMap(m: KeptMap): void {
    const text = readCustomMapText(m.id);
    if (text === null || !m.readable) return this.say("IT DOESN'T READ: NOTHING TO EXPORT");
    this.d.audio.ui('click');
    const name = `${m.id}.json`;
    const canonical = serializeMapFile(parseMapFile(text).map!);
    const blob = new Blob([canonical], { type: 'application/json' });
    // A phone hands it to the share sheet (save to Files, AirDrop); a desktop downloads it.
    const nav = navigator as Navigator & { canShare?(d: ShareData): boolean };
    let file: File | null = null;
    try {
      file = new File([blob], name, { type: 'application/json' });
    } catch {
      file = null;
    }
    if (!this.d.editorHere() && file && nav.share && nav.canShare?.({ files: [file] })) {
      nav.share({ files: [file], title: m.name }).then(
        () => this.say(`SHARED ${name.toUpperCase()}`),
        () => this.say(''),
      );
      return;
    }
    try {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.say(`SAVED ${name.toUpperCase()} · IMPORT READS IT`);
    } catch {
      this.say("THIS BROWSER WON'T SAVE FILES");
    }
  }

  private confirmDelete(m: KeptMap): void {
    this.d.audio.ui('click');
    const saveKey = worldSaveKey(customWorldId(m.id));
    const hasSave = this.hasItem(saveKey);
    const here = m.id === this.hereId;
    const gone = (progressToo: boolean) => {
      if (here && progressToo) this.d.forgetSave();
      removeCustomMap(m.id);
      if (progressToo) {
        const s = storage();
        try {
          s?.removeItem(saveKey);
          s?.removeItem(`${saveKey}.corrupt`);
        } catch {
          // Nothing kept.
        }
      }
      this.lines.delete(m.id);
      this.d.audio.ui('back');
      this.closeDialog();
      if (here) {
        // This page plays it: back to the City (the map file it was built from is gone).
        this.say('BACK TO THE CITY…');
        this.d.switchTo('city');
        return;
      }
      this.render();
      this.say(`DELETED ${m.name.toUpperCase()}${hasSave && !progressToo ? ' · ITS PROGRESS KEPT' : ''}`);
      this.focusFirst();
    };
    const lines = [
      ...(hasSave ? ['Its progress here can stay: import the map again and it carries on.'] : []),
      ...(here ? ["You're on this map now: the game goes back to The City."] : []),
    ];
    this.dialog(
      `DELETE ${m.name.toUpperCase()}?`,
      `The map file goes from this device${m.copyOf ? ` (${m.copyOf} itself stays)` : ''}. EXPORT it first to keep a copy.`,
      lines,
      hasSave
        ? [
            { label: 'DELETE MAP', sub: 'Keep its progress', risky: true, act: () => gone(false) },
            { label: 'DELETE BOTH', sub: 'Map and progress', risky: true, act: () => gone(true) },
            { label: 'CANCEL', primary: true, act: () => (this.closeDialog(), this.focusRow(m.id)) },
          ]
        : [
            { label: 'DELETE', risky: true, act: () => gone(false) },
            { label: 'CANCEL', primary: true, act: () => (this.closeDialog(), this.focusRow(m.id)) },
          ],
      () => this.focusRow(m.id),
      undefined,
      true,
    );
  }

  private pickFile(): void {
    this.d.audio.ui('click');
    this.fileEl.click();
  }

  private openEditor(): void {
    if (!this.d.openEditor) return;
    this.d.audio.ui('click');
    this.d.openEditor(() => {
      // It may have kept new maps.
      if (this.isOpen) {
        this.render();
        this.focusFirst();
      }
    });
  }

  private async importFile(f: File): Promise<void> {
    if (!this.isOpen) return;
    let text: string;
    try {
      text = await f.text();
    } catch {
      return this.say(`COULDN'T READ ${f.name.toUpperCase()}`);
    }
    this.closeDialog();
    this.importText(text, f.name);
  }

  // --- Drawing ---

  private render(): void {
    for (const el of this.listItems) this.nav.remove(el);
    this.listItems = [];
    this.listEl.textContent = '';
    const editor = !!this.d.openEditor && this.d.editorHere();
    this.editorBtn.hidden = !editor;
    const maps = this.kept();
    if (maps.length === 0) {
      const p = document.createElement('div');
      p.className = 'mm-empty';
      p.innerHTML = editor
        ? '<b>No maps on this device yet.</b><span>Make one in the MAP EDITOR (NEW MAP: roads, land and water, buildings, places), or IMPORT a map file (.json) someone shared.</span><span>Or drop a map file here.</span>'
        : '<b>No maps on this device yet.</b><span>Maps are made in the map editor in a desktop browser: EXPORT one there, then IMPORT the file (.json) here.</span><span>IMPORT reads a map file someone shared with you too.</span>';
      this.listEl.append(p);
      return;
    }
    for (const m of maps) this.listEl.append(this.row(m));
    const note = document.createElement('p');
    note.className = 'mm-note';
    note.textContent = `${maps.length} map${maps.length === 1 ? '' : 's'} kept in this browser · each keeps its own progress${editor ? ' · drop a map file here to import it' : ''}`;
    this.listEl.append(note);
  }

  private row(m: KeptMap): HTMLElement {
    const row = document.createElement('div');
    row.className = 'mm-row';
    row.dataset.map = m.id;
    const here = m.id === this.hereId;
    const info = document.createElement('div');
    info.className = 'mm-info';
    const name = document.createElement('b');
    name.textContent = m.name.toUpperCase();
    const tags = [here ? 'PLAYING' : '', m.copyOf ? `YOUR ${m.copyOf}` : ''].filter(Boolean);
    for (const t of tags) {
      const tag = document.createElement('em');
      tag.textContent = t;
      name.append(tag);
    }
    const meta = document.createElement('small');
    meta.textContent = `${keptMeta(m)} · ${sizeText(m.bytes)}`;
    if (!m.readable || !m.playable) meta.classList.add('bad');
    info.append(name, meta);
    const acts = document.createElement('div');
    acts.className = 'mm-acts';
    const add = (label: string, act: () => void, cls = '', off = false) => {
      const b = menuButton(label, { className: `small mm-act ${cls}` });
      if (off) b.setAttribute('disabled', '');
      acts.append(b);
      this.nav.add({ el: b, activate: () => !b.hasAttribute('disabled') && act() });
      this.listItems.push(b);
      return b;
    };
    add('PLAY', () => this.play(m.id), 'primary', !m.playable);
    add('RENAME', () => this.rename(m), '', !m.readable);
    add('EXPORT', () => this.exportMap(m), '', !m.readable);
    add('DELETE', () => this.confirmDelete(m), 'risky');
    row.append(info, acts);
    return row;
  }

  /**
   * A question or a result in place of the list: a title, a line, a few
   * lines more (the reader's reasons), maybe a text field, and buttons.
   * `back` runs when Back closes it.
   */
  private dialog(title: string, text: string, lines: readonly string[], buttons: DialogButton[], back?: () => void, field?: HTMLElement, warn = false): void {
    this.closeDialog();
    this.say('');
    this.dialogBack = back ?? null;
    const el = this.dialogEl;
    el.classList.toggle('warn', warn);
    el.textContent = '';
    const h = document.createElement('h3');
    h.textContent = title;
    const p = document.createElement('p');
    p.textContent = text;
    el.append(h, p);
    if (lines.length) {
      const ul = document.createElement('ul');
      for (const l of lines) {
        const li = document.createElement('li');
        li.textContent = l;
        ul.append(li);
      }
      el.append(ul);
    }
    if (field) el.append(field);
    const row = document.createElement('div');
    row.className = 'mm-dialog-btns';
    for (const b of buttons) {
      const btn = menuButton(b.label, { sub: b.sub, primary: b.primary, className: `small${b.risky ? ' risky' : ''}` });
      row.append(btn);
      this.nav.add({ el: btn, activate: b.act });
      this.dialogItems.push(btn);
    }
    el.append(row);
    this.listEl.hidden = true;
    this.importBtn.hidden = true;
    this.editorBtn.hidden = true;
    el.hidden = false;
    this.nav.focusElement(this.dialogItems.find((_, i) => buttons[i].primary) ?? this.dialogItems[0]);
    el.scrollIntoView?.({ block: 'nearest' });
  }

  private closeDialog(): void {
    for (const el of this.dialogItems) this.nav.remove(el);
    this.dialogItems = [];
    this.dialogBack = null;
    this.dialogEl.hidden = true;
    this.dialogEl.textContent = '';
    this.listEl.hidden = false;
    this.importBtn.hidden = false;
    this.editorBtn.hidden = !(this.d.openEditor && this.d.editorHere());
  }

  private focusFirst(): void {
    this.nav.focusElement(this.listItems.find((b) => !b.hasAttribute('disabled')) ?? this.importBtn);
  }

  private focusRow(id: string): void {
    const row = this.listEl.querySelector<HTMLElement>(`[data-map="${CSS.escape(id)}"]`);
    const b = row?.querySelector<HTMLElement>('.mm-act:not([disabled])');
    if (!row || !b) return this.focusFirst();
    this.nav.focusElement(b);
    row.scrollIntoView?.({ block: 'nearest' });
  }

  private say(text: string): void {
    this.statusEl.textContent = text;
  }

  private hasItem(key: string): boolean {
    try {
      return storage()?.getItem(key) != null;
    } catch {
      return false;
    }
  }

  /** Kept-map ids with a save here, kept maps or not (a deleted map's kept progress). */
  private savedIds(): string[] {
    const out: string[] = [];
    try {
      const s = globalThis.localStorage;
      const prefix = worldSaveKey(customWorldId(''));
      for (let i = 0; s && i < s.length; i++) {
        const k = s.key(i);
        if (k?.startsWith(prefix) && !k.endsWith('.corrupt')) out.push(k.slice(prefix.length));
      }
    } catch {
      // Storage blocked: none.
    }
    return out;
  }
}

/** A file dragged over `el` is taken (not opened by the browser) and handed to `take`. */
function acceptDrops(el: HTMLElement, take: (f: File) => void): void {
  el.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  el.addEventListener('drop', (e) => {
    const f = e.dataTransfer?.files[0];
    if (!f) return;
    e.preventDefault();
    e.stopPropagation();
    take(f);
  });
}

/**
 * MY MAPS on the title (beside the other map), on every save; the sheet is
 * made the first time it's opened. A map file dropped on the title opens it
 * and imports the file.
 */
export function mountMyMaps(
  title: TitleScreen,
  stack: { openPanel(p: Panel): void; closePanel(p: Panel): void },
  d: MyMapsDeps,
): { open(): MyMapsSheet; readonly sheet: MyMapsSheet | null } {
  let sheet: MyMapsSheet | null = null;
  const open = (): MyMapsSheet => {
    sheet ??= new MyMapsSheet(document.body, d);
    const s = sheet;
    if (!s.isOpen) {
      stack.openPanel(s);
      s.open(() => stack.closePanel(s));
    }
    return s;
  };
  title.addEntry('MY MAPS', 'Play & share', 'map', 'title-my-maps', () => void open());
  acceptDrops(title.root, (f) => {
    if (!title.isOpen) return;
    void f.text().then(
      (text) => open().importText(text, f.name),
      () => {},
    );
  });
  return {
    open,
    get sheet() {
      return sheet;
    },
  };
}

/** A mouse or trackpad (the map editor is a desktop tool). */
export function finePointer(): boolean {
  return globalThis.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? false;
}

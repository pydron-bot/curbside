import { BUILD_ID } from '../core/build';
import { VERSION } from '../core/version';
import type { InputDevice } from '../core/input';
import { onSettingsChange } from '../core/settings';
import './core.css';
import { ICONS, type IconName } from './icons';
import { MenuNav, menuButton, type Panel } from './menu';

/**
 * Why the game is paused: the player's pause menu; the WebGL context being
 * rebuilt (nothing can resume until it's back); or the phone turned to
 * portrait (the rotate card covers everything, no menu).
 */
export type PauseReason = 'paused' | 'contextLost' | 'rotate';

export interface PauseActions {
  resume(): void;
  settings(): void;
  howTo(): void;
  /** Respawn and start the run over. */
  restart(): void;
  quit(): void;
  /** Reload into the waiting app update. */
  update(): void;
}

/** Restart and Quit lose the run: the first press arms them for this long, ms. */
const CONFIRM_MS = 3000;

/**
 * The pause screen: a menu (Resume, Settings, How to play, Map, Restart, Quit
 * to title) over the frozen game; it also offers a waiting app update ("restart
 * now") and doubles as the "reloading graphics" notice while the WebGL
 * context is lost. Keyboard / pad navigable via MenuNav; Restart and Quit ask
 * for a second press.
 */
export class PauseOverlay implements Panel {
  readonly nav: MenuNav;
  private readonly title: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly menu: HTMLElement;
  private readonly update: HTMLButtonElement;
  private readonly reload: HTMLButtonElement;
  private onReload: (() => void) | null = null;
  private readonly resumeBtn: HTMLButtonElement;
  private readonly grid: HTMLElement;
  private readonly corner: HTMLElement;
  private readonly mapBtn: HTMLButtonElement;
  private openMap: (() => void) | null = null;
  private reason: PauseReason = 'paused';
  private armed: HTMLButtonElement | null = null;
  private armTimer = 0;
  /** addButton's gated buttons (checked as the menu shows and on a settings change). */
  private readonly gates: Array<{ el: HTMLElement; shown: () => boolean }> = [];

  constructor(
    private readonly el: HTMLElement,
    private readonly actions: PauseActions,
  ) {
    el.textContent = '';
    el.classList.add('ui-overlay');
    const card = document.createElement('div');
    card.className = 'pause-card ui-card';
    // The title with small buttons (testing tools) beside it, in one row: they push the
    // title over rather than sit on it, and cost the menu no height of their own.
    const head = document.createElement('div');
    head.className = 'pause-head';
    this.corner = document.createElement('div');
    this.corner.className = 'pause-corner';
    this.title = document.createElement('div');
    this.title.className = 'pause-title';
    head.append(this.title, this.corner);
    this.hint = document.createElement('div');
    this.hint.className = 'pause-hint';
    this.menu = document.createElement('div');
    this.menu.className = 'pause-menu';
    this.nav = new MenuNav(el);

    this.resumeBtn = menuButton('RESUME', { icon: 'play', primary: true, className: 'pause-resume' });
    const settings = menuButton('SETTINGS', { icon: 'gear' });
    const howTo = menuButton('HOW TO PLAY', { icon: 'help' });
    this.mapBtn = menuButton('MAP', { icon: 'map' });
    this.mapBtn.hidden = true;
    const restart = menuButton('RESTART', { icon: 'restart', className: 'risky' });
    const quit = menuButton('QUIT TO TITLE', { icon: 'exit', className: 'risky' });
    // Three to a row (a short last row's buttons share it); RESTART and QUIT on a row of their own.
    const grid = document.createElement('div');
    grid.className = 'pause-grid';
    grid.append(settings, howTo, this.mapBtn);
    this.grid = grid;
    const risky = document.createElement('div');
    risky.className = 'pause-risky';
    risky.append(restart, quit);
    this.menu.append(this.resumeBtn, grid, risky);

    this.update = menuButton('UPDATE READY — RESTART NOW', { className: 'pause-update' });
    this.update.hidden = true;
    this.reload = menuButton('RELOAD THE GAME', { icon: 'restart', className: 'pause-update' });
    this.reload.hidden = true;
    const build = document.createElement('div');
    build.className = 'build-id';
    build.textContent = `v${VERSION} · Build ${BUILD_ID}`;
    card.append(head, this.hint, this.menu, this.update, this.reload, build);
    el.append(card);

    this.nav.add({ el: this.resumeBtn, activate: () => actions.resume() });
    this.nav.add({ el: settings, activate: () => actions.settings() });
    this.nav.add({ el: howTo, activate: () => actions.howTo() });
    this.nav.add({ el: this.mapBtn, activate: () => this.openMap?.() });
    this.nav.add({ el: restart, activate: () => this.confirm(restart, 'SURE? RESTART', actions.restart) });
    this.nav.add({ el: quit, activate: () => this.confirm(quit, 'SURE? QUIT', actions.quit) });
    this.nav.add({ el: this.update, activate: () => actions.update() });
    // A nav item (not a bare click listener) so keyboard / pad can reach it too.
    this.nav.add({ el: this.reload, activate: () => this.onReload?.() });
  }

  /** Showing the pause menu itself (not the context-lost notice or the rotate pause). */
  get menuOpen(): boolean {
    return !this.el.hidden && this.reason === 'paused';
  }

  show(reason: PauseReason, device: InputDevice): void {
    this.reason = reason;
    this.disarm();
    this.el.classList.toggle('busy', reason === 'contextLost');
    this.el.classList.toggle('rotate', reason === 'rotate');
    if (reason === 'contextLost') {
      this.title.textContent = 'Reloading graphics…';
      this.hint.textContent = 'The game will carry on in a moment';
      this.hint.hidden = false;
      this.menu.hidden = true;
      this.corner.hidden = true;
    } else {
      this.title.textContent = 'PAUSED';
      this.hint.hidden = true;
      this.menu.hidden = false;
      this.corner.hidden = false;
    }
    this.refresh();
    // Opening fresh: Resume is highlighted, ready for Enter / A.
    if (this.el.hidden) this.nav.focusElement(this.resumeBtn);
    this.el.hidden = false;
    this.nav.showFocus(device !== 'touch');
  }

  hide(): void {
    this.el.hidden = true;
    this.disarm();
  }

  back(): void {
    if (this.reason === 'paused') this.actions.resume();
  }

  /** MAP (ui/fullMap.ts): shown once it has something to open. */
  setMap(open: () => void): void {
    this.openMap = open;
    this.mapBtn.hidden = false;
  }

  /**
   * Another system's button in the menu grid, after the built-in ones and
   * before RESTART's row (e.g. PROGRESS, SHOP). Hide it with `hidden`:
   * hidden buttons are skipped by navigation.
   * With `shown`, it shows only while that passes (checked as the menu opens).
   */
  addButton(label: string, icon: IconName, activate: () => void, shown?: () => boolean): HTMLButtonElement {
    const b = menuButton(label, { icon });
    this.grid.append(b);
    this.nav.add({ el: b, activate });
    if (shown) {
      if (this.gates.length === 0) onSettingsChange(() => this.refresh());
      this.gates.push({ el: b, shown });
    }
    return b;
  }

  private refresh(): void {
    for (const g of this.gates) g.el.hidden = !g.shown();
  }

  /**
   * A small button in the card's top corner (TEST): it costs the card no
   * row, so it still fits at 852×340. Hide it with `hidden`.
   */
  addCorner(label: string, icon: IconName, activate: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.tabIndex = -1;
    b.className = 'pause-chip';
    b.innerHTML = `${ICONS[icon]}<b></b>`;
    b.querySelector('b')!.textContent = label;
    this.corner.append(b);
    this.nav.add({ el: b, activate });
    return b;
  }

  /**
   * A small icon button in the card's top corner (shown with the menu, not on
   * the reloading-graphics card). Hide it with `hidden`.
   */
  addCornerButton(label: string, icon: IconName, activate: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.tabIndex = -1;
    b.className = 'pause-corner-btn';
    b.setAttribute('aria-label', label);
    b.title = label;
    b.innerHTML = ICONS[icon];
    this.corner.append(b);
    this.nav.add({ el: b, activate });
    return b;
  }

  /**
   * The graphics never came back: offer a way out on the "Reloading
   * graphics…" card (a home-screen app has no browser reload button).
   * null takes the offer away again.
   */
  offerReload(onReload: (() => void) | null): void {
    this.onReload = onReload;
    this.reload.hidden = onReload === null;
    if (onReload) {
      this.hint.textContent = 'Still waiting for the graphics — your progress is saved';
      this.nav.focusElement(this.reload);
    } else if (this.reload.classList.contains('nav-focus')) {
      // Graphics back to the pause menu: the highlight leaves the hidden button.
      this.nav.focusElement(this.resumeBtn);
    }
  }

  /** Offer the waiting update on the pause screen. */
  setUpdateReady(ready: boolean): void {
    this.update.hidden = !ready;
  }

  /** First press arms a run-losing button; a second within CONFIRM_MS does it. */
  private confirm(btn: HTMLButtonElement, prompt: string, run: () => void): void {
    if (this.armed === btn) {
      this.disarm();
      run();
      return;
    }
    this.disarm();
    this.armed = btn;
    btn.classList.add('armed');
    const label = btn.querySelector('b')!;
    btn.dataset.label = label.textContent ?? '';
    label.textContent = prompt;
    this.armTimer = window.setTimeout(() => this.disarm(), CONFIRM_MS);
  }

  private disarm(): void {
    window.clearTimeout(this.armTimer);
    const btn = this.armed;
    if (!btn) return;
    this.armed = null;
    btn.classList.remove('armed');
    btn.querySelector('b')!.textContent = btn.dataset.label ?? '';
  }
}

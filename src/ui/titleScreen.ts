import './tokens.css';
import { VERSION } from '../core/version';
import './title.css';
import type { GameAudio } from '../audio/gameAudio';
import type { InputDevice } from '../core/input';
import { onSettingsChange } from '../core/settings';
import { ICONS, type IconName } from './icons';
import { onInstallAvailable, promptInstall } from './installPrompt';
import { MenuNav, menuButton, type NavItem, type Panel } from './menu';
import { fmt } from './scoreHud';
import { onTap } from './tap';

/** A way to play, listed on the title screen under PLAY. */
export interface TitleMode {
  id: string;
  label: string;
  /** One line under the label, e.g. "2:00 — score as much as you can". */
  sub?: string;
  onSelect(): void;
}

export interface TitleOptions {
  /** PLAY: free roam. */
  onPlay(): void;
  /** A mode added with addMode() was picked. */
  onMode(mode: TitleMode): void;
  onSettings(): void;
  onHowTo(): void;
  onCharacter(): void;
}

const TIP_KEY = 'curbside.a2hsTip';
/** The deeek.org hub. Absolute: '/' is the game itself wherever base is '/' (dev, hive1). */
const HUB_URL = 'https://deeek.org/';

/**
 * The front door: the CURBSIDE wordmark over the live city (the sim runs
 * behind it in attract mode, see attract.ts), PLAY plus any modes other
 * systems add with addMode(), SETTINGS and HOW TO PLAY, the best score and
 * a small link back to the deeek.org hub (here only, never on the pause
 * menu, where a mis-tap would throw away a run). Buttons can be gated
 * (gateExtras, addEntry's `shown`): a fresh save sees PLAY, the other maps,
 * MY MAPS and SETTINGS.
 * The first tap, click or key also unlocks audio (iOS needs a gesture) and
 * starts the menu music. On iPhone Safari (not installed) a one-time tip
 * explains Add to Home Screen, the only way to get true full screen there.
 */
export class TitleScreen implements Panel {
  readonly root: HTMLElement;
  readonly nav: MenuNav;
  private readonly modes: HTMLElement;
  private readonly bestEl: HTMLElement;
  private readonly hubLink: HTMLAnchorElement;
  private readonly hints: HTMLElement;
  private readonly tip: HTMLElement;
  private readonly modeItems = new Map<string, { el: HTMLElement; item: NavItem }>();
  /** Buttons shown only while their test passes (checked on open and on a settings change). */
  private readonly gates: Array<{ el: HTMLElement; shown: () => boolean }> = [];
  private readonly extras: HTMLElement[];
  private readonly playBtn: HTMLButtonElement;
  private hintDevice: InputDevice | null = null;
  private readonly main: HTMLElement;
  private readonly fadeEl: HTMLElement;
  private readonly captionEl: HTMLElement;
  private fadeShown = 0;
  /** The menu column's right edge, px from the left of the screen (kept up to date on resize). */
  menuRight = 0;

  constructor(
    parent: HTMLElement,
    private readonly audio: GameAudio,
    private readonly opts: TitleOptions,
  ) {
    const root = document.createElement('div');
    root.id = 'title';
    root.className = 'ui-overlay';
    root.hidden = true;
    root.innerHTML = `
      <div class="title-fade"></div>
      <div class="title-scrim"></div>
      <div class="title-main">
        <h1 class="wordmark" aria-label="Curbside"><span class="wm" data-text="CURBSIDE">CURBSIDE</span><i class="wm-drip"></i></h1>
        <div class="tagline">STEAL <i></i> DRIFT <i></i> CAUSE CHAOS</div>
        <div class="title-modes"></div>
        <div class="title-row"></div>
        <div class="title-best" hidden>BEST <b></b></div>
        <a class="title-hub" href="${HUB_URL}" tabindex="-1">MORE AT DEEEK.ORG</a>
      </div>
      <div class="title-hints"></div>
      <div class="title-version">v${VERSION}</div>
      <div class="title-caption" aria-hidden="true"><b></b><span></span></div>
      <div class="a2hs" hidden>
        <span class="a2hs-icon">${ICONS.share}</span>
        <span class="a2hs-text"><b>Play full screen</b>Tap <span class="inline-icon">${ICONS.share}</span> then <em>Add to Home Screen</em></span>
        <button type="button" class="a2hs-close" aria-label="Dismiss">${ICONS.close}</button>
      </div>`;
    parent.append(root);
    this.root = root;
    this.nav = new MenuNav(root);
    this.modes = root.querySelector('.title-modes')!;
    this.bestEl = root.querySelector('.title-best')!;
    this.hubLink = root.querySelector('.title-hub')!;
    this.hints = root.querySelector('.title-hints')!;
    this.tip = root.querySelector('.a2hs')!;
    this.main = root.querySelector('.title-main')!;
    this.fadeEl = root.querySelector('.title-fade')!;
    this.captionEl = root.querySelector('.title-caption')!;
    // Measured on layout changes only, never per frame.
    const measure = () => (this.menuRight = this.root.hidden ? 0 : this.main.getBoundingClientRect().right);
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(root);
      ro.observe(this.main);
    }
    window.addEventListener('resize', measure);

    this.playBtn = menuButton('PLAY', { icon: 'play', primary: true, sub: 'Free roam — cause chaos', className: 'title-play' });
    this.modes.append(this.playBtn);
    this.nav.add({ el: this.playBtn, activate: () => this.select(opts.onPlay) });
    const row = root.querySelector('.title-row')!;
    const character = menuButton('CHARACTER', { icon: 'person', className: 'small' });
    const settings = menuButton('SETTINGS', { icon: 'gear', className: 'small' });
    const howTo = menuButton('HOW TO PLAY', { icon: 'help', className: 'small' });
    row.append(character, settings, howTo);
    this.extras = [character, howTo];
    this.nav.add({
      el: character,
      activate: () => {
        audio.ui('click');
        opts.onCharacter();
      },
    });
    this.nav.add({
      el: settings,
      activate: () => {
        audio.ui('click');
        opts.onSettings();
      },
    });
    this.nav.add({
      el: howTo,
      activate: () => {
        audio.ui('click');
        opts.onHowTo();
      },
    });
    // Only while the browser offers to install (Android, desktop Chrome/Edge).
    const install = menuButton('INSTALL', { icon: 'plusSquare', className: 'small title-install' });
    install.hidden = true;
    row.append(install);
    this.nav.add({
      el: install,
      activate: () => {
        audio.ui('click');
        void promptInstall();
      },
    });
    // Hidden buttons are skipped by the nav.
    onInstallAvailable((available) => (install.hidden = !available));
    // Same tab: the hub's PLAY brings you back.
    this.nav.add({
      el: this.hubLink,
      activate: () => {
        audio.ui('click');
        location.assign(HUB_URL);
      },
    });

    // The first touch anywhere on the title unlocks audio (GameAudio also
    // listens globally; this makes the intent explicit).
    root.addEventListener('pointerdown', () => audio.unlock(), { capture: true });
    onTap(root.querySelector<HTMLElement>('.a2hs-close')!, () => this.dismissTip());
    this.tip.hidden = !shouldOfferInstallTip();
    // Test tools on or off from Settings over the title: OBSERVE comes and goes at once.
    onSettingsChange(() => this.isOpen && this.refresh());
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /**
   * Add a mode under PLAY (e.g. CHAOS RUN). Picking it starts a fresh run
   * exactly as PLAY does, then calls mode.onSelect() to set the mode up on
   * top of it. Re-adding an id replaces it.
   */
  addMode(mode: TitleMode): void {
    this.removeMode(mode.id);
    const el = menuButton(mode.label, { sub: mode.sub ?? '', className: 'title-mode' });
    el.dataset.mode = mode.id;
    this.modes.append(el);
    const item = this.nav.add({ el, activate: () => this.select(() => this.opts.onMode(mode)) });
    this.modeItems.set(mode.id, { el, item });
    this.pairModes();
  }

  /**
   * A button of another system's under PLAY, laid out like a mode (two to a
   * row) but not starting a run: `activate` does what it does (e.g. OBSERVE).
   */
  addEntry(label: string, sub: string, icon: IconName, className: string, activate: () => void, shown?: () => boolean): HTMLButtonElement {
    const b = menuButton(label, { icon, sub, className: `title-mode ${className}` });
    this.modes.append(b);
    this.nav.add({ el: b, activate: () => this.select(activate) });
    if (shown) {
      this.gates.push({ el: b, shown });
      b.hidden = !shown();
    }
    this.pairModes();
    return b;
  }

  /** CHARACTER and HOW TO PLAY show only while `shown()` (not on a fresh save's title). */
  gateExtras(shown: () => boolean): void {
    for (const el of this.extras) this.gates.push({ el, shown });
    if (this.isOpen) this.refresh();
  }

  /** Show or hide the gated buttons for the save and settings as they are now. */
  refresh(): void {
    for (const g of this.gates) g.el.hidden = !g.shown();
    this.pairModes();
  }

  /** The buttons under PLAY pair up; an odd one out, the last shown, takes the whole row (a hidden one leaves no gap). */
  private pairModes(): void {
    let last: Element | null = null;
    let n = 0;
    for (const el of this.modes.children) {
      if (el === this.playBtn || (el as HTMLElement).hidden) continue;
      el.classList.remove('title-wide');
      last = el;
      n++;
    }
    if (last && n % 2 === 1) last.classList.add('title-wide');
  }

  /** A line of another system's under the best score (e.g. cash); the hub link stays last. */
  addInfo(el: HTMLElement): void {
    this.hubLink.before(el);
  }

  removeMode(id: string): void {
    const m = this.modeItems.get(id);
    if (!m) return;
    this.nav.remove(m.el);
    m.el.remove();
    this.modeItems.delete(id);
    this.pairModes();
  }

  open(best: number, device: InputDevice): void {
    this.bestEl.hidden = best <= 0;
    this.bestEl.querySelector('b')!.textContent = fmt(best);
    this.setDevice(device);
    this.refresh();
    this.root.hidden = false;
    this.nav.focusElement(this.playBtn);
    this.nav.showFocus(device !== 'touch');
  }

  close(): void {
    this.root.hidden = true;
  }

  /** Darken the city behind the menu for a cut (0 clear .. 1 black); cheap to call every frame. */
  setFade(alpha: number): void {
    const a = Math.round(alpha * 100) / 100;
    if (a === this.fadeShown) return;
    this.fadeShown = a;
    this.fadeEl.style.opacity = String(a);
  }

  /** A highlight's caption ("POLICE CHASE · NEON MILE") in the free corner, fading in and out. */
  showCaption(text: string): void {
    const [what, where = ''] = text.split(' · ');
    this.captionEl.querySelector('b')!.textContent = what;
    this.captionEl.querySelector('span')!.textContent = where;
    this.captionEl.getAnimations?.().forEach((a) => a.cancel());
    this.captionEl.animate?.(
      [
        { opacity: 0, transform: 'translateX(12px)' },
        { opacity: 1, transform: 'none', offset: 0.1 },
        { opacity: 1, transform: 'none', offset: 0.82 },
        { opacity: 0, transform: 'none' },
      ],
      { duration: 4600, easing: 'ease-out', fill: 'both' },
    );
  }

  /** Key hints follow the device in use (none on touch). Cheap to call every frame. */
  setDevice(device: InputDevice): void {
    if (device === this.hintDevice) return;
    this.hintDevice = device;
    this.hints.innerHTML =
      device === 'gamepad'
        ? '<kbd class="pad">A</kbd> SELECT <kbd class="pad b">B</kbd> BACK'
        : device === 'keyboard'
          ? '<kbd>↑</kbd><kbd>↓</kbd> CHOOSE <kbd>ENTER</kbd> SELECT'
          : '';
  }

  back(): void {
    // Nothing behind the title; Back just dismisses the install tip.
    if (!this.tip.hidden) this.dismissTip();
  }

  private select(run: () => void): void {
    this.audio.unlock();
    this.audio.ui('confirm');
    run();
  }

  private dismissTip(): void {
    this.tip.hidden = true;
    try {
      localStorage.setItem(TIP_KEY, 'dismissed');
    } catch {
      // Blocked storage: it'll be offered again next time.
    }
  }
}

/** iPhone / iPad Safari, not already installed to the home screen, tip not dismissed. */
function shouldOfferInstallTip(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (!ios) return false;
  const standalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    (window.matchMedia?.('(display-mode: standalone)').matches ?? false) ||
    (window.matchMedia?.('(display-mode: fullscreen)').matches ?? false);
  if (standalone) return false;
  try {
    return localStorage.getItem(TIP_KEY) !== 'dismissed';
  } catch {
    return true;
  }
}

/**
 * Android / desktop: go full screen and lock landscape from the PLAY press
 * (iOS Safari has neither API for pages; it gets the install tip instead).
 * Asks the browser to keep our storage (the best score) too. Never throws.
 */
export function enterGameMode(handheld: boolean): void {
  try {
    void navigator.storage?.persist?.().catch(() => {});
  } catch {
    // Not offered.
  }
  if (!handheld) return;
  const el = document.documentElement as HTMLElement & { requestFullscreen?: (o?: FullscreenOptions) => Promise<void> };
  if (document.fullscreenElement || !el.requestFullscreen) return;
  el.requestFullscreen({ navigationUI: 'hide' })
    .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
    .catch(() => {});
}

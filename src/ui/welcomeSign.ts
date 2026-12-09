/**
 * Low Key's welcome sign: a sunset roadside board ("WELCOME TO LOW KEY",
 * the island's head count, a tagline) that slams in over the road the first
 * time a run starts on the island, then drifts off. The Curbside wordmark's
 * slanted black type and neon outline, in beach colours. Once a page load:
 * quitting to the title and back doesn't bring it again.
 */
import './welcomeSign.css';

const HOLD_MS = 4200;
const FADE_MS = 700;

/** A palm's silhouette (viewBox 0 0 60 100), leaning right; mirrored for the other side. */
const PALM =
  '<svg viewBox="0 0 60 100" aria-hidden="true"><path class="ws-trunk" d="M24 100 C26 80 30 58 33 36" />' +
  '<path d="M33 36 Q18 22 2 30 Q18 27 33 38 Z" /><path d="M33 36 Q24 14 8 12 Q24 19 33 37 Z" />' +
  '<path d="M33 36 Q38 14 54 10 Q42 21 34 37 Z" /><path d="M33 36 Q48 24 60 34 Q46 30 34 38 Z" />' +
  '<path d="M33 36 Q40 42 46 56 Q36 45 32 38 Z" /><circle cx="31" cy="38" r="2.4" /><circle cx="35" cy="39" r="2.1" /></svg>';

/** The sun sinking into the sea, cut by the retro stripes (viewBox 0 0 100 50). */
const SUN =
  '<svg viewBox="0 0 100 50" preserveAspectRatio="xMidYMax meet" aria-hidden="true"><defs>' +
  '<linearGradient id="ws-sun-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3a8" />' +
  '<stop offset="0.55" stop-color="#ffb02e" /><stop offset="1" stop-color="#ff2e88" /></linearGradient>' +
  '<mask id="ws-sun-cut"><rect width="100" height="50" fill="#fff" />' +
  '<rect y="27" width="100" height="2" fill="#000" /><rect y="33" width="100" height="2.6" fill="#000" />' +
  '<rect y="39.5" width="100" height="3.2" fill="#000" /><rect y="46" width="100" height="4" fill="#000" /></mask></defs>' +
  '<circle cx="50" cy="50" r="40" fill="url(#ws-sun-fill)" mask="url(#ws-sun-cut)" /></svg>';

/** The swell under the name: a wave line in the sea's turquoise. */
const WAVE =
  '<svg viewBox="0 0 120 10" preserveAspectRatio="none" aria-hidden="true"><path d="M0 5 Q7.5 0 15 5 T30 5 T45 5 T60 5 T75 5 T90 5 T105 5 T120 5" /></svg>';

export class WelcomeSign {
  private readonly el: HTMLElement;
  private shown = false;
  private hideTimer = 0;
  private goneTimer = 0;

  /** `name`: the map's (LOW KEY); `people`: its head count, for the POP. plate. */
  constructor(parent: HTMLElement, name: string, people: number) {
    const el = document.createElement('div');
    el.id = 'welcome-sign';
    el.hidden = true;
    el.setAttribute('role', 'status');
    el.innerHTML =
      `<div class="ws-board"><div class="ws-sky">${SUN}<i class="ws-sea"></i></div>` +
      `<span class="ws-palm l">${PALM}</span><span class="ws-palm r">${PALM}</span>` +
      '<small class="ws-welcome">WELCOME TO</small>' +
      `<b class="ws-name" data-text="${name}">${name}</b>` +
      `<i class="ws-wave">${WAVE}</i>` +
      '<span class="ws-tag">SUN <i></i> SAND <i></i> NO QUESTIONS ASKED</span>' +
      `<span class="ws-pop">POP. ${people.toLocaleString('en-US')}</span></div>`;
    parent.append(el);
    this.el = el;
  }

  /** Put the sign up, the first time only. */
  show(): void {
    if (this.shown) return;
    this.shown = true;
    window.clearTimeout(this.hideTimer);
    window.clearTimeout(this.goneTimer);
    this.el.hidden = false;
    // Next frame, so the slam runs from the hidden pose.
    requestAnimationFrame(() => this.el.classList.add('in'));
    this.hideTimer = window.setTimeout(() => this.hide(), HOLD_MS);
  }

  hide(): void {
    window.clearTimeout(this.hideTimer);
    if (this.el.hidden) return;
    this.el.classList.remove('in');
    this.el.classList.add('out');
    this.goneTimer = window.setTimeout(() => {
      this.el.hidden = true;
      this.el.classList.remove('out');
    }, FADE_MS);
  }
}

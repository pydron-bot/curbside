/**
 * Low Key's welcome sign: a sunset roadside board ("WELCOME TO LOW KEY",
 * the island's head count, a tagline) that slams in over the road the first
 * time a run starts on the island, then drifts off. The Curbside wordmark's
 * slanted black type and neon outline, in beach colours. Once a page load:
 * quitting to the title and back doesn't bring it again. Northridge's is the
 * same board at mountain dusk: peaks for the sun, firs for the palms.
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

/** Peaks against the dusk, snow on the tops (viewBox 0 0 100 50). */
const PEAKS =
  '<svg viewBox="0 0 100 50" preserveAspectRatio="xMidYMax slice" aria-hidden="true">' +
  '<path class="ws-far" d="M0 50 L0 30 L14 18 L24 26 L38 8 L52 24 L62 14 L76 28 L88 16 L100 26 L100 50 Z" />' +
  '<path class="ws-snow" d="M33.5 14 L38 8 L42.6 14.4 L40 13 L38 15 L36 13 Z M58.6 18.4 L62 14 L65.4 18 L63 17 L61 18.6 Z M84.8 19.6 L88 16 L91 19 L89 18.4 L87 19.8 Z" />' +
  '<path class="ws-near" d="M0 50 L0 40 L10 34 L22 42 L34 30 L48 40 L60 32 L74 42 L86 34 L100 40 L100 50 Z" /></svg>';

/** A fir's silhouette (viewBox 0 0 60 100). */
const FIR =
  '<svg viewBox="0 0 60 100" aria-hidden="true"><path d="M30 0 L44 26 L37 26 L50 50 L41 50 L56 78 L34 78 L34 100 L26 100 L26 78 L4 78 L19 50 L10 50 L23 26 L16 26 Z" /></svg>';

/** The ridge line under the name. */
const RIDGE =
  '<svg viewBox="0 0 120 10" preserveAspectRatio="none" aria-hidden="true"><path d="M0 8 L12 4 L20 7 L34 1 L46 7 L58 3 L70 8 L84 2 L96 6 L108 3 L120 8" /></svg>';

/** The look of a map's sign: Low Key's beach or Northridge's mountains. */
export type WelcomeStyle = 'beach' | 'mountain';

export class WelcomeSign {
  private readonly el: HTMLElement;
  private shown = false;
  private hideTimer = 0;
  private goneTimer = 0;

  /** `name`: the map's (LOW KEY); `people`: its head count, for the POP. plate. */
  constructor(parent: HTMLElement, name: string, people: number, style: WelcomeStyle = 'beach') {
    const el = document.createElement('div');
    el.id = 'welcome-sign';
    el.hidden = true;
    el.setAttribute('role', 'status');
    const hills = style === 'mountain';
    el.innerHTML =
      `<div class="ws-board${hills ? ' ws-mountain' : ''}"><div class="ws-sky">${hills ? PEAKS : `${SUN}<i class="ws-sea"></i>`}</div>` +
      `<span class="ws-palm l">${hills ? FIR : PALM}</span><span class="ws-palm r">${hills ? FIR : PALM}</span>` +
      '<small class="ws-welcome">WELCOME TO</small>' +
      `<b class="ws-name" data-text="${name}">${name}</b>` +
      `<i class="ws-wave">${hills ? RIDGE : WAVE}</i>` +
      `<span class="ws-tag">${hills ? 'FIRS <i></i> FOG <i></i> NO QUESTIONS ASKED' : 'SUN <i></i> SAND <i></i> NO QUESTIONS ASKED'}</span>` +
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

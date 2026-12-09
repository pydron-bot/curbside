/**
 * The talk panel (game/islandTalk.ts): who you're talking to (name, job),
 * what they just said, and the choices (game/talk.ts TALK_CHOICES) as
 * buttons, tapped or clicked, or picked with the number keys 1–7. Low at the
 * bottom middle, clear of the sticks and the action buttons. Built once,
 * shown and hidden; the text changes only when a line does.
 */
import './talk.css';
import { TALK_CHOICES, type TalkChoice, type TalkTurn } from '../game/talk';
import type { Islander } from '../game/islanders';
import type { TalkView } from '../game/islandTalk';

export class TalkPanel implements TalkView {
  private readonly el: HTMLElement;
  private readonly name: HTMLElement;
  private readonly title: HTMLElement;
  private readonly line: HTMLElement;
  private readonly buttons = new Map<TalkChoice, HTMLButtonElement>();
  /** Set by the owner: the player picked a choice. */
  onChoose: (choice: TalkChoice) => void = () => {};
  shown = false;

  constructor(parent: HTMLElement) {
    const el = document.createElement('div');
    el.id = 'talk';
    el.hidden = true;
    el.innerHTML = '<div class="talk-who"><b></b><span></span></div><p class="talk-line"></p><div class="talk-choices"></div>';
    this.name = el.querySelector('.talk-who b')!;
    this.title = el.querySelector('.talk-who span')!;
    this.line = el.querySelector('.talk-line')!;
    const list = el.querySelector('.talk-choices')!;
    TALK_CHOICES.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `<kbd>${i + 1}</kbd>${c.label}`;
      // The game's own pointer handlers (aim, fire) never see a press on the panel.
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onChoose(c.id);
      });
      list.append(b);
      this.buttons.set(c.id, b);
    });
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    parent.append(el);
    this.el = el;
    window.addEventListener('keydown', (e) => {
      if (!this.shown || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const n = Number(e.key);
      if (n >= 1 && n <= TALK_CHOICES.length) {
        e.preventDefault();
        const id = TALK_CHOICES[n - 1].id;
        if (!this.buttons.get(id)!.disabled) this.onChoose(id);
      }
    });
  }

  show(who: Islander, turn: TalkTurn, canTip: boolean, ended: boolean): void {
    this.name.textContent = `${who.first} ${who.last}`;
    this.title.textContent = who.title;
    this.line.textContent = turn.text;
    for (const [id, b] of this.buttons) b.disabled = ended || (id === 'tip' && !canTip);
    this.el.classList.toggle('ended', ended);
    if (!this.shown) {
      this.shown = true;
      this.el.hidden = false;
    }
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.el.hidden = true;
  }
}

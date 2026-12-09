/**
 * The talk panel (game/islandTalk.ts): who you're talking to (name, job),
 * what they just said, and the choices (game/talk.ts TALK_CHOICES) as
 * buttons, tapped or clicked, picked with the number keys 1–7, or on a pad
 * with the D-pad (or stick) and A, B for goodbye (`nav`). Low at the
 * bottom middle, clear of the sticks and the action buttons. The choices'
 * words change with the conversation (game/playerLines.ts); what the player
 * last said sits small above the answer. Built once, shown and hidden; the
 * text changes only when a line does.
 */
import './talk.css';
import { TALK_CHOICES, type TalkChoice, type TalkTurn } from '../game/talk';
import type { Islander } from '../game/islanders';
import type { TalkView } from '../game/islandTalk';
import type { NavCommand } from '../core/input';

/** The choices sit in a grid this many wide (talk.css). */
const COLUMNS = 2;

export class TalkPanel implements TalkView {
  private readonly el: HTMLElement;
  private readonly name: HTMLElement;
  private readonly title: HTMLElement;
  private readonly line: HTMLElement;
  private readonly said: HTMLElement;
  /** Each button's words (the text after its key). */
  private readonly words = new Map<TalkChoice, Text>();
  private readonly buttons = new Map<TalkChoice, HTMLButtonElement>();
  /** Set by the owner: the player picked a choice. */
  onChoose: (choice: TalkChoice) => void = () => {};
  shown = false;
  /** The pad's highlighted choice (index into TALK_CHOICES), -1 until the pad is used. */
  private focus = -1;

  constructor(parent: HTMLElement) {
    const el = document.createElement('div');
    el.id = 'talk';
    el.hidden = true;
    el.innerHTML = '<div class="talk-who"><b></b><span></span></div><p class="talk-said"></p><p class="talk-line"></p><div class="talk-choices"></div>';
    this.name = el.querySelector('.talk-who b')!;
    this.title = el.querySelector('.talk-who span')!;
    this.line = el.querySelector('.talk-line')!;
    this.said = el.querySelector('.talk-said')!;
    const list = el.querySelector('.talk-choices')!;
    TALK_CHOICES.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `<kbd>${i + 1}</kbd>`;
      const words = document.createTextNode(c.label);
      b.append(words);
      this.words.set(c.id, words);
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

  /** A menu command from the pad (or the arrow keys) while the panel's up. */
  nav(cmd: NavCommand): void {
    if (!this.shown) return;
    if (cmd === 'back') {
      if (!this.buttons.get('bye')!.disabled) this.onChoose('bye');
      return;
    }
    const n = TALK_CHOICES.length;
    if (cmd === 'confirm') {
      if (this.focus < 0) return this.setFocus(this.firstEnabled(0, 1));
      const id = TALK_CHOICES[this.focus].id;
      if (!this.buttons.get(id)!.disabled) this.onChoose(id);
      return;
    }
    if (this.focus < 0) return this.setFocus(this.firstEnabled(0, 1));
    const step = cmd === 'up' ? -COLUMNS : cmd === 'down' ? COLUMNS : cmd === 'left' ? -1 : 1;
    let i = this.focus;
    for (let k = 0; k < n; k++) {
      i = (i + step + n) % n;
      if (!this.buttons.get(TALK_CHOICES[i].id)!.disabled) break;
    }
    this.setFocus(i);
  }

  private firstEnabled(from: number, step: number): number {
    const n = TALK_CHOICES.length;
    for (let k = 0, i = from; k < n; k++, i = (i + step + n) % n) if (!this.buttons.get(TALK_CHOICES[i].id)!.disabled) return i;
    return from;
  }

  private setFocus(i: number): void {
    if (this.focus >= 0) this.buttons.get(TALK_CHOICES[this.focus].id)!.classList.remove('pad-focus');
    this.focus = i;
    this.buttons.get(TALK_CHOICES[i].id)!.classList.add('pad-focus');
  }

  show(who: Islander, turn: TalkTurn, canTip: boolean, ended: boolean, visiting = false, labels?: Readonly<Record<TalkChoice, string>>): void {
    this.name.textContent = `${who.first} ${who.last}`;
    this.title.textContent = visiting ? `${who.title} · in hospital` : who.title;
    this.line.textContent = turn.text;
    this.said.textContent = turn.said ? `“${turn.said}”` : '';
    if (labels) for (const [id, t] of this.words) if (t.data !== labels[id]) t.data = labels[id];
    for (const [id, b] of this.buttons) b.disabled = ended || (id === 'tip' && !canTip) || (id === 'threaten' && visiting);
    this.el.classList.toggle('ended', ended);
    if (!this.shown) {
      this.shown = true;
      this.el.hidden = false;
    }
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    if (this.focus >= 0) this.buttons.get(TALK_CHOICES[this.focus].id)!.classList.remove('pad-focus');
    this.focus = -1;
    this.el.hidden = true;
  }
}

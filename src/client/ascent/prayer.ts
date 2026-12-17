// The prayer box: say what you want, choose what to offer, and see roughly
// what it's worth to the Mind before it's taken. The Mind never answers in words.

import { h } from '../dom.ts';
import { MATTER, MATTER_COLOR, valueOf, emptyHoldings } from '../../shared/ascent/matter.ts';
import type { Holdings, Matter } from '../../shared/ascent/matter.ts';
import { MAX_PRAYER } from '../../shared/ascent/universe.ts';

export class PrayerBox {
  isOpen = false;
  /** Called when the box opens or closes, so flying can pause. */
  onToggle: (open: boolean) => void = () => {};
  private root: HTMLElement;
  private send: (m: object) => void;
  private held: Holdings = emptyHoldings();
  private closeness = 1;
  private panel: HTMLElement;
  private text: HTMLTextAreaElement;
  private rows: HTMLElement;
  private worth: HTMLElement;
  private status: HTMLElement;
  private offerButton: HTMLButtonElement;
  private boxes = new Map<Matter, HTMLInputElement>();

  constructor(root: HTMLElement, send: (m: object) => void) {
    this.root = root; this.send = send;
    this.text = h('textarea', { id: 'prayer', maxlength: MAX_PRAYER, rows: 3, placeholder: 'What do you ask of the Mind?' });
    this.rows = h('div', { class: 'offer-rows' });
    this.worth = h('p', { class: 'worth' });
    this.status = h('p', { class: 'status-line', role: 'status' });
    this.offerButton = h('button', { class: 'primary', type: 'submit' }, 'Offer');
    this.panel = h('form', { class: 'prayer', hidden: true, 'aria-label': 'Pray to the Mind',
      onsubmit: (e: Event) => { e.preventDefault(); this.offer(); },
      onkeydown: (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); this.close(); } } },
      h('label', { for: 'prayer' }, 'Pray to the Mind'), this.text,
      h('p', { class: 'dim' }, 'Offer what you hold. It will be destroyed.'), this.rows, this.worth, this.status,
      h('div', { class: 'row' }, this.offerButton, h('button', { type: 'button', class: 'link', onclick: () => this.close() }, 'Not now')));
    root.append(this.panel);
  }

  setHeld(held: Holdings) { this.held = { ...held }; if (this.isOpen) this.drawRows(); }
  setCloseness(c: number) { this.closeness = c; if (this.isOpen) this.update(); }
  /** Shows why the Mind's servant refused the prayer (not the Mind speaking). */
  tell(text: string) { this.status.textContent = text; }

  open() {
    if (this.isOpen) return;
    this.isOpen = true;
    this.panel.hidden = false;
    this.status.textContent = '';
    this.drawRows();
    this.onToggle(true);
    this.text.focus();
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.panel.hidden = true;
    this.onToggle(false);
  }

  private drawRows() {
    this.boxes.clear();
    const kinds = MATTER.filter((m) => this.held[m] > 0);
    this.rows.replaceChildren(...(kinds.length ? kinds.map((m) => {
      const box = h('input', { type: 'number', min: 0, max: this.held[m], step: 1, value: this.held[m], id: `give-${m}`, inputmode: 'numeric', oninput: () => this.update() });
      this.boxes.set(m, box);
      return h('div', { class: 'offer-row' },
        h('label', { for: `give-${m}` }, h('span', { class: 'swatch', style: `background:${MATTER_COLOR[m]}` }), m),
        box, h('span', { class: 'dim' }, `of ${this.held[m]}`),
        h('button', { type: 'button', class: 'link', onclick: () => { box.value = String(box.value === '0' ? this.held[m] : 0); this.update(); } }, 'all / none'));
    }) : [h('p', { class: 'dim' }, "You're holding nothing yet. Fly into a cloud to gather some.")]));
    this.update();
  }

  /** What's chosen, or null if any amount isn't a whole number you hold. */
  private chosen(): Partial<Holdings> | null {
    const give: Partial<Holdings> = {};
    for (const [m, box] of this.boxes) {
      const n = Number(box.value);
      if (!Number.isInteger(n) || n < 0 || n > this.held[m]) return null;
      if (n > 0) give[m] = n;
    }
    return give;
  }

  private update() {
    const give = this.chosen();
    for (const [m, box] of this.boxes) {
      const n = Number(box.value);
      box.setAttribute('aria-invalid', String(!Number.isInteger(n) || n < 0 || n > this.held[m]));
    }
    if (!give) { this.worth.textContent = 'Choose whole amounts you hold.'; this.offerButton.disabled = true; return; }
    const value = Math.round(valueOf({ ...emptyHoldings(), ...give }) * this.closeness);
    this.offerButton.disabled = value === 0;
    this.worth.textContent = `Worth about ${value} to the Mind` + (this.closeness < 1 ? ' (closer to the Mind is worth more)' : '');
  }

  private offer() {
    const give = this.chosen();
    if (!give || !Object.keys(give).length) return;
    this.send({ t: 'pray', text: this.text.value.slice(0, MAX_PRAYER), give });
    this.text.value = '';
    this.close();
  }
}

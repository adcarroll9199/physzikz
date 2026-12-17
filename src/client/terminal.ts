import { LAWS, ORES, SLOTS, canAfford } from '../shared/laws.ts';
import type { Cost, Ore, Slot, Value } from '../shared/laws.ts';
import type { LawView } from '../shared/world.ts';
import { h, ORE_COLOR } from './dom.ts';

export const show = (v: Value) => (typeof v === 'number' && Number.isInteger(v) ? v.toFixed(1) : String(v));
const showIn = (slot: Slot, v: Value) => (['suns', 'yield', 'hardness'].includes(slot.key) ? String(v) : show(v));

/** A law as one line of text, for chat and banners. */
export function lineText(slotKey: string, laws: Record<string, number>) {
  const law = LAWS.find((l) => l.line.some((p) => typeof p !== 'string' && p.key === slotKey))!;
  return law.line.map((p) => (typeof p === 'string' ? p : showIn(p, p.options[laws[p.key]].value))).join('');
}

export const oreChip = (ore: Ore, n: number, short = false) =>
  h('span', { class: `ore${short ? ' short' : ''}` }, h('i', { style: `background:${ORE_COLOR[ore]}` }), `${n} ${ore}`);

const GROUPS = { constants: 'constants', matter: 'what things are', rules: 'what happens when' } as const;

export class Terminal {
  readonly el: HTMLElement;
  private body = h('div', { class: 'code' });
  private note = h('div', { class: 'note' });
  private open: string | null = null;
  private view: LawView | null = null;
  private bank: Record<Ore, number> | null = null;
  private near = false;
  private act: { rewrite(slot: string, to: number): void; rollback(slot: string): void; walk(): void };

  constructor(act: Terminal['act'], close: () => void) {
    this.act = act;
    this.el = h('section', { class: 'terminal', 'aria-label': 'Terminal', hidden: true },
      h('header', {}, h('h2', {}, 'world.laws'), h('button', { class: 'x', 'aria-label': 'Close the Terminal', onclick: close }, '×')),
      this.note, this.body);
  }

  update(view: LawView, bank: Record<Ore, number>, near: boolean) {
    const same = this.view === view && this.near === near && this.bank && ORES.every((o) => this.bank![o] === bank[o]);
    this.view = view; this.bank = { ...bank }; this.near = near;
    if (!same && !this.el.hidden) this.render();
  }
  toggle(on: boolean) { this.el.hidden = !on; if (on) this.render(); }

  private render() {
    if (!this.view) return;
    // Keep keyboard focus on the same control when ore arrives mid-decision.
    const focus = (document.activeElement as HTMLElement | null)?.dataset?.k;
    this.note.replaceChildren(...(this.near
      ? ['Pick an amber word to change it. Everyone feels it.']
      : ['You can read the laws here, but rewriting them happens at the Terminal. ', h('button', { class: 'link', 'data-k': 'walk', onclick: this.act.walk }, 'Walk there')]));
    const rows: Node[] = [];
    let group = '', n = 0;
    for (const law of LAWS) {
      if (law.group !== group) { group = law.group; rows.push(h('p', { class: 'comment' }, `// ${GROUPS[law.group]}`)); }
      const slots = law.line.filter((p): p is Slot => typeof p !== 'string');
      const { laws, active, undo } = this.view;
      const undoable = slots.filter((s) => undo.includes(s.key));
      const edited = slots.some((s) => laws[s.key] !== s.initial);
      rows.push(h('div', { class: `line${edited ? ' edited' : ''}` },
        h('span', { class: 'num', 'aria-hidden': 'true' }, String(++n)),
        h('span', { class: 'text' }, ...law.line.map((p) => {
          if (typeof p === 'string') return p;
          const glitching = active[p.key] !== laws[p.key];
          return h('button', {
            class: `slot${glitching ? ' glitching' : ''}`, 'data-k': p.key, 'aria-expanded': String(this.open === p.key),
            onclick: () => { this.open = this.open === p.key ? null : p.key; this.render(); },
          }, showIn(p, p.options[active[p.key]].value));
        })),
        undoable.length > 0 && h('button', {
          class: 'undo', 'data-k': `undo-${law.id}`, title: 'Put back what was here before. Free.',
          onclick: () => this.act.rollback((undoable.find((s) => s.key === this.open) ?? undoable.at(-1)!).key),
        }, 'roll back')));
      const open = slots.find((s) => s.key === this.open);
      if (open) rows.push(this.options(open));
    }
    this.body.replaceChildren(...rows);
    if (focus) this.el.querySelector<HTMLElement>(`[data-k="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  }

  private options(slot: Slot) {
    const { laws } = this.view!, bank = this.bank!;
    return h('ul', { class: 'options' }, ...slot.options.map((o, i) => {
      const current = laws[slot.key] === i, afford = canAfford(bank, o.cost);
      return h('li', { class: current ? 'current' : '' },
        h('button', {
          'data-k': `${slot.key}=${i}`, disabled: current || !afford || !this.near,
          onclick: () => this.act.rewrite(slot.key, i),
        },
        h('b', {}, showIn(slot, o.value)), h('span', { class: 'why' }, o.note),
        h('span', { class: 'cost' }, ...(current ? ['in force'] : this.cost(o.cost)),
          !current && o.chaos > 0 && h('em', {}, `+${o.chaos} instability`))));
    }));
  }
  private cost(cost: Cost): (Node | string)[] {
    const list = ORES.filter((o) => cost[o]);
    return list.length ? list.map((o) => oreChip(o, cost[o]!, this.bank![o] < cost[o]!)) : ['free'];
  }
}
export { SLOTS };

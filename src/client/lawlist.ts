// The click-to-choose list of every law: the Terminal's second tab.

import { LAWS, ORES, canAfford, surcharge } from '../shared/laws.ts';
import type { Cost, LawState, Ore, Slot, Value } from '../shared/laws.ts';
import type { LawView, WrittenView } from '../shared/world.ts';
import { h, ORE_COLOR } from './dom.ts';

export const show = (v: Value) => (typeof v === 'number' && Number.isInteger(v) ? v.toFixed(1) : String(v));
const showIn = (slot: Slot, v: Value) => (['suns', 'yield', 'hardness'].includes(slot.key) ? String(v) : show(v));

/** A law as one line of text, for chat and banners. */
export function lineText(slotKey: string, laws: LawState) {
  const law = LAWS.find((l) => l.line.some((p) => typeof p !== 'string' && p.key === slotKey))!;
  return law.line.map((p) => (typeof p === 'string' ? p : showIn(p, laws[p.key]))).join('');
}

/** The price, with ore the bank is short of marked. */
export function costChips(cost: Cost, bank: Record<Ore, number>): (Node | string)[] {
  const list = ORES.filter((o) => cost[o]);
  return list.length ? list.map((o) => oreChip(o, cost[o]!, bank[o] < cost[o]!)) : ['free'];
}
/** What this player must pay to lift a rule, or null if they can simply erase it. */
export const ransom = (r: WrittenView, me: number, chaos: number) => (r.against.length && r.author !== me ? surcharge(r.cost, chaos) : null);
export const oreChip = (ore: Ore, n: number, short = false) =>
  h('span', { class: `ore${short ? ' short' : ''}` }, h('i', { style: `background:${ORE_COLOR[ore]}` }), `${n} ${ore}`);

const GROUPS = { constants: 'constants', matter: 'what things are', rules: 'what happens when' } as const;

export interface LawActions { rewrite(slot: string, to: Value): void; rollback(slot: string): void; erase(text: string): void; walk(): void }

export class LawList {
  readonly el: HTMLElement;
  private body = h('div', { class: 'code' });
  private note = h('div', { class: 'note' });
  private open: string | null = null;
  private view: LawView | null = null;
  private bank: Record<Ore, number> | null = null;
  private near = false;
  private act: LawActions;
  me = 0;

  constructor(act: LawActions) {
    this.act = act;
    this.el = h('div', { class: 'list', hidden: true }, this.note, this.body);
  }

  update(view: LawView, bank: Record<Ore, number>, near: boolean) {
    const same = this.view === view && this.near === near && this.bank && ORES.every((o) => this.bank![o] === bank[o]);
    this.view = view; this.bank = { ...bank }; this.near = near;
    if (!same && !this.el.hidden) this.render();
  }
  show(on: boolean) { this.el.hidden = !on; if (on) this.render(); }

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
          }, showIn(p, active[p.key]));
        })),
        undoable.length > 0 && h('button', {
          class: 'undo', 'data-k': `undo-${law.id}`, title: 'Put back what was here before. Free.',
          onclick: () => this.act.rollback((undoable.find((s) => s.key === this.open) ?? undoable.at(-1)!).key),
        }, 'roll back')));
      const open = slots.find((s) => s.key === this.open);
      if (open) rows.push(this.options(open));
    }
    rows.push(h('p', { class: 'comment' }, '// written by you'));
    for (const r of this.view.written) {
      const price = ransom(r, this.me, this.view.chaos), mine = r.against.includes(this.me);
      rows.push(h('div', { class: `written${mine ? ' mine' : ''}` }, h('span', {}, r.text, mine && h('em', {}, ' names you')),
        price && h('span', { class: 'cost' }, ...costChips(price, this.bank!)),
        h('button', { class: 'undo', 'data-k': `erase-${r.text}`, disabled: !!price && !canAfford(this.bank!, price), onclick: () => this.act.erase(r.text) }, price ? 'pay to undo' : 'erase')));
    }
    if (!this.view.written.length) rows.push(h('p', { class: 'note' }, 'Nothing yet. Type one in the Write tab.'));
    this.body.replaceChildren(...rows);
    if (focus) this.el.querySelector<HTMLElement>(`[data-k="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  }

  private options(slot: Slot) {
    const { laws, chaos } = this.view!, bank = this.bank!;
    return h('ul', { class: 'options' }, ...slot.options.map((o, i) => {
      const current = laws[slot.key] === o.value, cost = surcharge(o.cost, chaos), afford = canAfford(bank, cost);
      return h('li', { class: current ? 'current' : '' },
        h('button', {
          'data-k': `${slot.key}=${i}`, disabled: current || !afford || !this.near,
          onclick: () => this.act.rewrite(slot.key, o.value),
        },
        h('b', {}, showIn(slot, o.value)), h('span', { class: 'why' }, o.note),
        h('span', { class: 'cost' }, ...(current ? ['in force'] : costChips(cost, bank)),
          !current && o.chaos > 0 && h('em', {}, `+${o.chaos} instability`))));
    }));
  }
}

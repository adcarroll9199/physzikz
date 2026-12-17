// The pop-up Terminal: a small window you can drag, with a prompt for writing
// laws and a tab listing the ones in force.

import { ORES, canAfford, surcharge } from '../shared/laws.ts';
import type { Cost, Ore } from '../shared/laws.ts';
import { MAX_RULES, MAX_TEXT, lawNamed, parse, quote, suggest } from '../shared/lawscript.ts';
import type { Person } from '../shared/lawscript.ts';
import type { LawView, WrittenView } from '../shared/world.ts';
import { LawList, costChips, ransom } from './lawlist.ts';
import type { LawActions } from './lawlist.ts';
import { h } from './dom.ts';

interface Actions extends LawActions { write(text: string): void; close(): void; moved(slide: number): void }

const HELP = `Change a law:   gravity = 0.45
                trees = sideways
Write a rule:   when rock.mined do explode
                when tree.cut at night do launch everyone
                every 30 seconds chance 50% do grow 3 trees
Punish people:  when player.swears do burn player
                when player.says banana do freeze player
Name a player:  when @Bo swears do burn @Bo
                every 60 seconds do launch @Bo
Other words:    laws, rules, undo gravity, erase 1, clear
A rule that names someone is free to erase if you wrote it. Anyone else pays.
Tab completes the first suggestion. Up brings back your last line.`;

export class Terminal {
  readonly el: HTMLElement;
  private list: LawList;
  private out = h('div', { class: 'out', role: 'log', 'aria-label': 'Terminal output' });
  private preview = h('div', { class: 'preview' });
  private next = h('div', { class: 'next', 'aria-label': 'Suggestions' });
  private input = h('input', { maxlength: MAX_TEXT, 'aria-label': 'Write a law', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'go' });
  private shell: HTMLElement;
  private tabs: HTMLElement[];
  private act: Actions;
  private view: LawView | null = null;
  private bank = Object.fromEntries(ORES.map((o) => [o, 0])) as Record<Ore, number>;
  private near = false;
  private me = 0;
  private people: Person[] = [];
  private past: string[] = [];
  private pastAt = 0;
  private at: { x: number; y: number } | null = null;

  constructor(act: Actions) {
    this.act = act;
    this.list = new LawList(act);
    this.shell = h('div', { class: 'shell' }, this.out, this.preview, this.next,
      h('form', { class: 'prompt', onsubmit: (e: Event) => { e.preventDefault(); this.enter(); } }, h('span', { 'aria-hidden': 'true' }, '>'), this.input));
    this.tabs = ['Write', 'Laws'].map((name, i) => h('button', { role: 'tab', 'aria-selected': String(i === 0), onclick: () => this.tab(i) }, name));
    const bar = h('header', {}, h('h2', {}, 'world terminal'), ...this.tabs, h('button', { class: 'x', 'aria-label': 'Close the Terminal', onclick: act.close }, '×'));
    this.el = h('section', { class: 'terminal', 'aria-label': 'Terminal', hidden: true }, bar, this.shell, this.list.el);

    this.input.addEventListener('input', () => this.refresh());
    this.input.addEventListener('keydown', (e) => this.key(e));
    // Clicking anywhere in the window puts you back at the prompt, unless you're selecting text.
    this.shell.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('button') && !getSelection()?.toString()) this.input.focus(); });
    this.drag(bar);
    addEventListener('resize', () => this.place());
    new ResizeObserver(() => this.place()).observe(this.el);
    this.print(`Type a law and press Enter, or type help.`, 'info');
  }

  toggle(on: boolean) {
    this.el.hidden = !on;
    if (!on) { this.input.blur(); this.act.moved(0); return; }
    this.place(); this.tab(0);
  }
  update(view: LawView, bank: Record<Ore, number>, near: boolean) {
    const same = this.view === view && this.near === near && ORES.every((o) => this.bank[o] === bank[o]);
    this.view = view; this.bank = { ...bank }; this.near = near;
    this.list.update(view, bank, near);
    if (!same && !this.el.hidden) this.refresh();
  }
  /** Who is playing as, and who can be named. */
  who(me: number, people: Person[]) {
    const same = this.people.map((p) => p.id).join() === people.map((p) => p.id).join();
    this.me = this.list.me = me; this.people = people;
    if (!same && !this.el.hidden) this.refresh();
  }
  print(text: string, kind: 'typed' | 'info' | 'bad' | 'done') {
    this.out.append(h('p', { class: kind }, text));
    while (this.out.childElementCount > 120) this.out.firstElementChild!.remove();
    this.out.scrollTop = this.out.scrollHeight;
  }

  private tab(i: number) {
    this.tabs.forEach((t, j) => t.setAttribute('aria-selected', String(i === j)));
    this.shell.hidden = i !== 0; this.list.show(i === 1);
    if (i === 0) { this.refresh(); this.input.focus({ preventScroll: true }); }
  }

  // ---- Typing -------------------------------------------------------------

  /** Shows what the line so far would do and cost, and what could come next. */
  private refresh() {
    const text = this.input.value, words = suggest(text, this.people).slice(0, 20);
    this.next.replaceChildren(...words.map((w) => h('button', { type: 'button', tabindex: -1, onclick: () => this.complete(w) }, w)));
    if (!text.trim()) {
      this.preview.replaceChildren(h('p', {}, this.near ? 'The price appears here as you type. Nothing is spent until you press Enter.' : 'You can try lines out here. To make them real, stand next to the Terminal. '),
        !this.near ? h('button', { class: 'link', onclick: this.act.walk }, 'Walk there') : '');
      return;
    }
    const lift = this.lifting(text), price = lift && ransom(lift, this.me, this.view!.chaos);
    if (lift) {
      this.preview.replaceChildren(h('p', {}, price ? `Pay to undo: ${lift.text}` : `Erase for free: ${lift.text}`), price && h('p', { class: 'cost' }, ...costChips(price, this.bank)) || '');
      return;
    }
    const law = parse(text, this.people);
    const walk = !this.near && h('button', { class: 'link', onclick: this.act.walk }, 'Walk to the Terminal');
    if (!law.ok) {
      const name = !/\s$/.test(text) && words.find((x) => x.startsWith('@'));
      this.preview.replaceChildren(h('p', {}, this.command(text, true) ? 'Press Enter.' : name ? `Press Tab for ${name}.` : law.error));
      return;
    }
    const q = quote(law), chaos = this.view?.chaos ?? 0;
    this.preview.replaceChildren(h('p', {}, q.note), h('p', { class: 'cost' }, ...costChips(surcharge(q.cost, chaos), this.bank),
      q.chaos > 0 && h('em', {}, `+${q.chaos} instability`), chaos > 0 && Object.keys(q.cost).length > 0 && h('span', {}, `includes ${chaos}% for instability`), walk));
  }
  private complete(word: string) {
    const v = this.input.value;
    this.input.value = `${/\s$/.test(v) || !v ? v : v.replace(/\S+$/, '')}${word} `;
    this.input.focus(); this.refresh();
    this.input.scrollLeft = this.input.scrollWidth;
  }
  private key(e: KeyboardEvent) {
    if (e.key === 'Tab' && !e.shiftKey) {
      const first = suggest(this.input.value, this.people)[0];
      if (this.input.value) { e.preventDefault(); if (first) this.complete(first); }
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      this.pastAt = Math.min(this.past.length, Math.max(0, this.pastAt + (e.key === 'ArrowUp' ? -1 : 1)));
      this.input.value = this.past[this.pastAt] ?? '';
      this.refresh();
    }
  }
  private enter() {
    const text = this.input.value.trim();
    if (!text) return;
    this.print(text, 'typed');
    if (this.past.at(-1) !== text) this.past.push(text);
    this.pastAt = this.past.length;
    if (this.command(text)) { this.input.value = ''; this.refresh(); return; }
    const law = parse(text, this.people);
    if (!law.ok) { this.print(law.error, 'bad'); return; }
    const cost = surcharge(quote(law).cost, this.view?.chaos ?? 0);
    const short = this.short(cost);
    if (!this.near) { this.print('Stand next to the Terminal to make that real.', 'bad'); return; }
    if (law.kind === 'rule' && (this.view?.written.length ?? 0) >= MAX_RULES) { this.print(`A world holds ${MAX_RULES} written rules. Type rules to see them, then erase one.`, 'bad'); return; }
    if (short) { this.print(`You need ${short}.`, 'bad'); return; }
    this.act.write(law.text);
    this.input.value = ''; this.refresh();
  }
  private short(cost: Cost) {
    return ORES.filter((o) => (cost[o] ?? 0) > this.bank[o]).map((o) => `${cost[o]! - this.bank[o]} more ${o}`).join(', ');
  }
  /** The rule meant by `erase 1`, `pay 1` or `undo 1`. */
  private lifting(text: string): WrittenView | undefined {
    const m = /^\s*(?:erase|pay|undo)\s+(\d+)\s*$/i.exec(text);
    return m ? this.view?.written[Number(m[1]) - 1] : undefined;
  }
  private listed(r: WrittenView) {
    const price = ransom(r, this.me, this.view!.chaos);
    return `${r.text}${r.against.includes(this.me) ? '  (names you)' : ''}${price ? `\n   undo it for ${ORES.filter((o) => price[o]).map((o) => `${price[o]} ${o}`).join(', ')}` : ''}`;
  }
  /** Words for the Terminal itself. Returns whether it was one; with `peek`, does nothing else. */
  private command(text: string, peek = false): boolean {
    const [word, ...rest] = text.trim().toLowerCase().split(/\s+/), arg = rest.join(' '), written = this.view?.written ?? [];
    const run = (f: () => void) => { if (!peek) f(); return true; };
    switch (word) {
      case 'help': return run(() => this.print(HELP, 'info'));
      case 'clear': return run(() => this.out.replaceChildren());
      case 'laws': return run(() => this.tab(1));
      case 'rules': return run(() => this.print(written.length ? written.map((r, i) => `${i + 1}  ${this.listed(r)}`).join('\n') : 'No written rules yet.', 'info'));
      case 'erase': case 'pay': return run(() => {
        const rule = this.lifting(text), price = rule && ransom(rule, this.me, this.view!.chaos), short = price && this.short(price);
        if (short) this.print(`You need ${short} to undo that.`, 'bad');
        else if (rule) this.act.erase(rule.text); else this.print(written.length ? `Which one? Type ${word} and a number from 1 to ${written.length}.` : 'There are no written rules to erase.', 'bad');
      });
      case 'undo': if (/^\d+$/.test(arg)) return this.command(`erase ${arg}`, peek); return run(() => {
        const slot = lawNamed(arg);
        if (!slot) this.print('Undo which law? For example, undo gravity.', 'bad');
        else if (!this.view?.undo.includes(slot.key)) this.print('That law has not been changed.', 'bad');
        else this.act.rollback(slot.key);
      });
    }
    return false;
  }

  // ---- The window ---------------------------------------------------------

  private place() {
    if (this.el.hidden) return;
    const w = this.el.offsetWidth, tall = this.el.offsetHeight, small = innerWidth <= 720;
    // On a phone it sits near the top, clear of the keyboard.
    const x = this.at?.x ?? (small ? 8 : innerWidth - w - 14), y = this.at?.y ?? (small ? 8 : innerHeight - tall - 70);
    const left = Math.min(Math.max(x, 0), Math.max(0, innerWidth - w)), top = Math.min(Math.max(y, 0), Math.max(0, innerHeight - 60));
    this.el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    const middle = left + w / 2;
    this.act.moved(w > innerWidth * 0.75 ? 0 : middle > innerWidth / 2 ? (innerWidth - left) / 2 : -(left + w) / 2);
  }
  private drag(bar: HTMLElement) {
    let grab: { x: number; y: number } | null = null;
    bar.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      const r = this.el.getBoundingClientRect();
      grab = { x: e.clientX - r.left, y: e.clientY - r.top };
      bar.setPointerCapture(e.pointerId);
    });
    bar.addEventListener('pointermove', (e) => { if (grab) { this.at = { x: e.clientX - grab.x, y: e.clientY - grab.y }; this.place(); } });
    for (const t of ['pointerup', 'pointercancel']) bar.addEventListener(t, () => { grab = null; });
  }
}

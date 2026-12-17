// The Ascent in the browser: its join page, and the game screen once joined.

import { Connection } from '../net.ts';
import { h } from '../dom.ts';
import { ASCENT_PROTOCOL } from '../../shared/ascent/universe.ts';
import type { ADelta, AWelcome } from '../../shared/ascent/universe.ts';

const ui = () => document.getElementById('ui')!;
const store = {
  get<T>(key: string, fallback: T): T { try { return JSON.parse(localStorage.getItem(`physzikz:${key}`) ?? '') as T; } catch { return fallback; } },
  set(key: string, v: unknown) { try { localStorage.setItem(`physzikz:${key}`, JSON.stringify(v)); } catch { /* private browsing */ } },
};

export function startUniverse(room: string) {
  const saved = store.get<{ name: string; code: string } | null>(`universe:${room}`, null);
  if (saved?.name) play(room, saved); else joinPage(room);
}

function joinPage(room: string, error = '', name = '', askCode = false) {
  const nameBox = h('input', { id: 'name', maxlength: 16, autocomplete: 'nickname', required: true, value: name });
  const codeBox = h('input', { id: 'code', maxlength: 8, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
  const codeRow = h('div', { hidden: !askCode }, h('label', { for: 'code' }, 'Private code'), codeBox);
  ui().replaceChildren(h('main', { class: 'front ascent' },
    h('h1', {}, 'The Ascent'),
    h('p', { class: 'lead' }, 'You begin as almost nothing, adrift in the dark. Gather what you find, and offer it to the Mind.'),
    h('form', { onsubmit: (e: Event) => { e.preventDefault(); play(room, { name: nameBox.value, code: codeBox.value.trim() || undefined }); } },
      h('label', { for: 'name' }, 'Your name'), nameBox, codeRow,
      error ? h('p', { class: 'error', role: 'alert' }, error) : null,
      h('button', { class: 'primary' }, 'Enter the universe'),
      !askCode && h('button', { type: 'button', class: 'link', onclick: (e: Event) => { codeRow.hidden = false; (e.target as HTMLElement).remove(); codeBox.focus(); } }, 'I already have a being here')),
  ));
  (askCode ? codeBox : nameBox).focus();
}

function play(room: string, who: { name: string; code?: string }) {
  const status = h('p', { class: 'lead' }, 'Reaching the universe…');
  ui().replaceChildren(h('main', { class: 'front ascent' }, h('h1', {}, 'The Ascent'), status));
  new Connection<AWelcome, ADelta>(room, who, {
    welcome(m) {
      store.set(`universe:${room}`, { name: who.name, code: m.code });
      status.textContent = 'Connected to a universe.';
    },
    update() {},
    outdated() { location.reload(); },
    refused(error) { joinPage(room, error, who.name, /code/.test(error)); },
    status(text) { if (text) status.textContent = text; },
    ended(text) { status.textContent = text; },
  }, { path: '/wsu/', protocol: ASCENT_PROTOCOL });
}

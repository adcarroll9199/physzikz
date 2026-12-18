import './style.css';
import { ORES } from '../shared/laws.ts';
import type { Ore, Value } from '../shared/laws.ts';
import { DAY } from '../shared/world.ts';
import type { GameEvent, LawView, Position, Roster } from '../shared/world.ts';
import { Connection } from './net.ts';
import { Scene } from './scene.ts';
import type { Pick } from './scene.ts';
import { lineText, oreChip } from './lawlist.ts';
import { Terminal } from './terminal.ts';
import { at, T } from '../shared/map.ts';
import { h, colorOf, ORE_COLOR } from './dom.ts';
import { roomFrom, universeFrom, placeFrom } from './room.ts';
import { startUniverse } from './ascent/app.ts';

const ui = document.getElementById('ui')!;
const game = document.getElementById('game')!;
const store = {
  get<T>(key: string, fallback: T): T { try { return JSON.parse(localStorage.getItem(`physzikz:${key}`) ?? '') as T; } catch { return fallback; } },
  set(key: string, v: unknown) { try { localStorage.setItem(`physzikz:${key}`, JSON.stringify(v)); } catch { /* private browsing */ } },
};

// ---- Front page and joining -----------------------------------------------

const title = () => h('h1', {}, 'Physzikz');

function frontPage() {
  const letters = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const start = () => {
    const id = [...crypto.getRandomValues(new Uint8Array(10))].map((b) => letters[b % 36]).join('');
    location.href = `/w/${id}`;
  };
  const startUniverseHere = () => {
    const id = [...crypto.getRandomValues(new Uint8Array(10))].map((b) => letters[b % 36]).join('');
    location.href = `/u/${id}`;
  };
  const mine = store.get<{ id: string; name: string; at: number }[]>('worlds', []);
  const link = h('input', { id: 'link', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'Paste the link they sent you' });
  const wrong = h('p', { class: 'error', role: 'alert', hidden: true }, "That isn't a link to a world or universe. It should end in /w/ or /u/ and ten letters or numbers.");
  const join = (e: Event) => {
    e.preventDefault();
    const place = placeFrom(link.value);
    wrong.hidden = !!place;
    if (place) location.href = `/${place.kind === 'universe' ? 'u' : 'w'}/${place.id}`; else link.focus();
  };
  ui.replaceChildren(h('main', { class: 'front' },
    title(),
    h('p', { class: 'lead' }, 'A small island for four people. Mine it, then spend the ore on rewriting the code it runs on.'),
    h('pre', { 'aria-hidden': 'true' }, 'world.gravity = ', h('s', {}, '1.0'), ' ', h('mark', {}, '0.3'), '\nwhen rock.mined do ', h('s', {}, 'nothing'), ' ', h('mark', {}, 'explode')),
    h('form', { onsubmit: join }, h('label', { for: 'link' }, "Join a friend's world or universe"), link, wrong, h('button', { class: 'primary' }, 'Join')),
    h('div', { class: 'start' }, h('p', {}, 'Only one of you needs to make a world. Everyone else joins it with the link.'),
      h('button', { class: 'link', onclick: start }, 'Make a new world')),
    h('div', { class: 'start' }, h('h2', {}, 'New, and early: The Ascent'),
      h('p', {}, 'Start as a speck in a dark universe with your friends. Gather matter, pray to the Mind, and grow. One of you makes the universe; everyone else joins with its link.'),
      h('button', { class: 'link', onclick: startUniverseHere }, 'Make a new universe')),
    mine.length > 0 && h('div', { class: 'worlds' }, h('h2', {}, 'Your worlds'),
      ...mine.slice(0, 6).map((w) => h('a', { href: `/w/${w.id}` }, `${w.name}'s world`, h('span', {}, new Date(w.at).toLocaleDateString())))),
  ));
}

function joinPage(room: string, error = '', name = '', askCode = false) {
  const nameBox = h('input', { id: 'name', maxlength: 16, autocomplete: 'nickname', required: true, value: name });
  const codeBox = h('input', { id: 'code', maxlength: 8, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
  const codeRow = h('div', { hidden: !askCode }, h('label', { for: 'code' }, 'Private code'), codeBox);
  ui.replaceChildren(h('main', { class: 'front' },
    title(),
    h('p', { class: 'lead' }, "You're joining a shared world. Up to four people can be here at once."),
    h('form', { onsubmit: (e: Event) => { e.preventDefault(); play(room, { name: nameBox.value, code: codeBox.value.trim() || undefined }); } },
      h('label', { for: 'name' }, 'Your name'), nameBox, codeRow,
      error ? h('p', { class: 'error', role: 'alert' }, error) : null,
      h('button', { class: 'primary' }, 'Enter the world'),
      !askCode && h('button', { type: 'button', class: 'link', onclick: (e: Event) => { codeRow.hidden = false; (e.target as HTMLElement).remove(); codeBox.focus(); } }, 'I already have a character here')),
  ));
  (askCode ? codeBox : nameBox).focus();
}

// ---- Playing --------------------------------------------------------------

let scene: Scene | null = null;

function play(room: string, who: { name: string; code?: string }) {
  let me = 0, code = '', bank = Object.fromEntries(ORES.map((o) => [o, 0])) as Record<Ore, number>;
  let law: LawView | null = null, roster: Roster = [], terminalOpen = false, approaching = false;
  scene ??= new Scene(game);
  const s = scene;

  const nameOf = (id: unknown) => roster.find((r) => r.id === id)?.name ?? 'Someone';
  const ids = () => roster.map((r) => r.id);
  const color = (id: number) => colorOf(id, ids());

  // Pieces of the screen
  const bankEl = h('div', { class: 'bank', 'aria-label': 'Shared ore' });
  const chaosFill = h('i'), chaosText = h('span');
  const chaosEl = h('div', { class: 'chaos' }, h('label', {}, 'Instability ', chaosText), h('div', { class: 'bar' }, chaosFill));
  const copyLink = async (e: Event) => {
    const b = e.currentTarget as HTMLElement;
    try { await navigator.clipboard.writeText(`${location.origin}/w/${room}`); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy link'; }, 2000); }
    catch { openMenu(); }
  };
  const alone = h('div', { class: 'alone', hidden: true }, "You're the only one in this world. Friends must open your link to join you here. ",
    h('button', { class: 'link', onclick: copyLink }, 'Copy link'));
  const people = h('div', { class: 'people' }), clock = h('span'), needle = h('i', {}, '↑');
  const compass = h('div', { class: 'clock' }, clock, h('span', { title: 'North' }, needle, ' N'));
  const log = h('div', { class: 'log', role: 'log', 'aria-live': 'polite' });
  const say = h('input', { placeholder: 'Say something', maxlength: 120, 'aria-label': 'Chat message', enterkeyhint: 'send' });
  const hint = h('p', { class: 'hint' }), banner = h('div', { class: 'banner', role: 'status' });
  const status = h('div', { class: 'status', role: 'status', hidden: true });
  const labels = h('div', { class: 'labels' }), tip = h('div', { class: 'tip', hidden: true });
  const menu = h('dialog', { class: 'menu' });
  const tags = new Map<number, { el: HTMLElement; bubble: HTMLElement; until: number }>();
  const floats: { el: HTMLElement; x: number; y: number; t: number }[] = [];

  const away = () => {
    const b = s.bodies.get(me), t = s.map?.terminal;
    return b && t ? Math.max(Math.abs(b.x - t[0]), Math.abs(b.y - t[1])) : Infinity;
  };
  const near = () => away() <= 3;
  /** The closest you've been to the Terminal since opening its window. */
  let closest = Infinity;
  const walkToTerminal = () => { approaching = true; net.send({ t: 'walk', x: s.map.terminal[0], y: s.map.terminal[1] + 1 }); };
  const terminal = new Terminal({
    rewrite: (slot, to) => net.send({ t: 'rewrite', slot, to }),
    rollback: (slot) => net.send({ t: 'rollback', slot }),
    write: (text) => net.send({ t: 'write', text }),
    erase: (text) => net.send({ t: 'erase', text }),
    walk: walkToTerminal,
    close: () => showTerminal(false),
    moved: (slide) => { s.slide = slide; },
  });
  const lawsButton = h('button', { onclick: () => showTerminal(!terminalOpen) }, 'Terminal');
  const showTerminal = (on: boolean) => {
    terminalOpen = on; closest = away(); terminal.toggle(on);
    lawsButton.setAttribute('aria-pressed', String(on));
    document.body.classList.toggle('terminal-open', on);
  };

  ui.replaceChildren(labels, h('div', { class: 'glitch', 'aria-hidden': 'true' }),
    h('div', { class: 'top' }, h('div', { class: 'left' }, bankEl, alone, hint), h('div', { class: 'side' }, chaosEl, people, compass)),
    h('div', { class: 'chat' }, log, h('form', { onsubmit: (e: Event) => {
      e.preventDefault();
      if (say.value.trim()) net.send({ t: 'say', text: say.value });
      say.value = ''; say.blur();
    } }, say)),
    h('nav', { class: 'tools' }, lawsButton,
      h('button', { onclick: () => net.send({ t: 'home' }), title: 'Jump back to the village from anywhere' }, 'Go home'),
      h('button', { onclick: () => openMenu() }, 'Invite')),
    banner, terminal.el, status, tip, menu);
  game.hidden = false;

  function openMenu() {
    const link = `${location.origin}/w/${room}`;
    const copy = h('button', { class: 'primary', onclick: async () => {
      try { await navigator.clipboard.writeText(link); copy.textContent = 'Copied'; }
      catch { getSelection()?.selectAllChildren(menu.querySelector('output')!); }
    } }, 'Copy link');
    menu.replaceChildren(
      h('h2', {}, 'Bring your friends'), h('p', {}, 'Everyone needs to open this exact link to be in the same world.'), h('output', {}, link), copy,
      h('h2', {}, 'Your private code'), h('p', {}, `To play as ${nameOf(me)} on another device, open the link there and enter your name with this code.`),
      h('output', { class: 'big' }, code),
      h('button', { class: 'link', onclick: () => menu.close() }, 'Close'));
    menu.showModal();
  }

  const write = (...parts: (Node | string)[]) => {
    log.append(h('p', {}, ...parts));
    while (log.childElementCount > 60) log.firstElementChild!.remove();
    log.scrollTop = log.scrollHeight;
  };
  const person = (id: unknown) => h('b', { style: `color:${color(id as number)}` }, nameOf(id));

  function drawBank() {
    bankEl.replaceChildren(...ORES.filter((o) => bank[o] > 0 || o === 'wood' || o === 'copper' || o === 'iron').map((o) => oreChip(o, bank[o])));
    terminal.update(law!, bank, near());
    drawHint();
  }
  function drawLaws() {
    const c = law!.chaos;
    s.applyLaws(law!.active, c);
    chaosText.textContent = c === 0 ? 'none' : `${c}%`;
    chaosFill.style.width = `${c}%`;
    document.documentElement.style.setProperty('--chaos', String(c / 100));
    document.body.classList.toggle('unstable', c >= 40);
    terminal.update(law!, bank, near());
    drawHint();
  }
  const isAlone = () => roster.filter((r) => r.online).length < 2;
  function drawPeople() {
    terminal.who(me, roster.filter((r) => r.online).map(({ id, name }) => ({ id, name })));
    alone.hidden = !isAlone();
    people.replaceChildren(...roster.filter((r) => r.online).map((r) =>
      h('div', {}, h('i', { style: `background:${color(r.id)}` }), r.name, h('span', {}, `${r.mined} mined${r.deaths ? `, died ${r.deaths}` : ''}`))));
    for (const [id, t] of tags) t.el.querySelector('b')!.textContent = nameOf(id);
    drawHint();
  }
  function drawHint() {
    if (!law) return;
    const v = (k: string) => law!.laws[k];
    const self = roster.find((r) => r.id === me), mined = self?.mined ?? 0;
    hint.textContent =
      mined === 0 && !self?.deaths ? 'Click the ground to walk. Click a rock or tree to mine it. Drag to look around.'
      : mined < 8 && !bank.crystal ? 'Everything anyone mines goes into this one shared bank.'
      : !bank.crystal && (v('gravity') as number) > 0.3 ? 'Crystal glitters on the floating island to the east. The steps up are three blocks high, so gravity has to go.'
      : !bank.crystal && v('stone') && v('water') === 'liquid' ? 'The gravity is low enough now. Find the sandy jetty in the east and jump up to the crystal.'
      : !bank.voidstone && v('stone') ? 'Voidstone is sealed inside the ring of stone in the northwest. Is stone really that solid?'
      : '';
  }

  function showBanner(text: string, what: string) {
    banner.replaceChildren(h('span', {}, what), h('code', {}, text));
    banner.classList.remove('on'); void banner.offsetWidth; banner.classList.add('on');
  }
  function bubble(id: number, text: string) {
    const t = tags.get(id);
    if (t) { t.bubble.textContent = text; t.bubble.hidden = false; t.until = performance.now() + 3500 + text.length * 60; }
  }

  function happen(e: GameEvent) {
    const x = e.x as number, y = e.y as number;
    switch (e.e) {
      case 'hit': s.hit(e.id as number, e.node as number); break;
      case 'gain': {
        const ore = e.ore as Ore;
        s.burst(x, y, ORE_COLOR[ore], 10);
        if (floats.length < 24) {
          const el = h('span', { class: 'float', style: `color:${ORE_COLOR[ore]}` }, `+${e.amount} ${ore}`);
          labels.append(el); floats.push({ el, x, y, t: performance.now() });
        }
        break;
      }
      case 'say': write(person(e.id), ` ${e.text}`); bubble(e.id as number, e.text as string);
        if (isAlone()) write(h('em', {}, 'Nobody else is in this world to hear that. Send them your link.'));
        break;
      case 'law': {
        const text = lineText(e.slot as string, law!.laws);
        write(person(e.id), e.undo ? ' rolled back to ' : ' rewrote ', h('code', {}, text));
        showBanner(text, e.undo ? 'rolled back' : 'rewritten');
        terminal.print(`${nameOf(e.id)}: ${text}`, 'done');
        break;
      }
      case 'wrote': case 'erased': {
        const text = e.text as string, gone = e.e === 'erased';
        const did = e.paid ? 'paid to undo' : gone ? 'erased' : 'wrote', atMe = !gone && e.id !== me && (e.against as number[]).includes(me);
        write(person(e.id), ` ${did} `, h('code', {}, text));
        showBanner(text, atMe ? `${nameOf(e.id)} wrote a law about you` : e.paid ? 'paid off' : gone ? 'erased' : 'a new law');
        terminal.print(`${nameOf(e.id)} ${did}: ${text}`, 'done');
        if (atMe) {
          const n = law!.written.findIndex((r) => r.text === text) + 1;
          write(h('em', {}, `That one names you. Open the Terminal and type pay ${n} to be rid of it.`));
          terminal.print(`That one names you. Type pay ${n} to be rid of it.`, 'bad');
        }
        break;
      }
      case 'flicker': write(h('em', {}, 'The world stutters: '), h('code', {}, lineText(e.slot as string, { ...law!.laws, [e.slot as string]: e.to as Value }))); break;
      case 'joined': write(person(e.id), ' arrived.'); break;
      case 'left': write(person(e.id), ' left.'); break;
      case 'caught': write(person(e.id), ' caught a glitch and shook a shard out of it.'); break;
      case 'fire': write(person(e.id), ' caught fire.'); bubble(e.id as number, 'AAAAAH'); break;
      case 'frozen': write(person(e.id), ' is frozen solid.'); break;
      case 'sinking': s.burst(x, y, '#d5f4f6', 16); bubble(e.id as number, 'glub'); break;
      case 'died':
        s.burst(x, y, e.cause === 'water' ? '#d5f4f6' : '#4b3350', 22);
        if (e.cause !== 'water') s.burst(x, y, '#ff8a3c', 14);
        write(person(e.id), ` ${e.cause === 'water' ? 'walked into the sea and drowned' : 'burned to a crisp'}. Back to the village${e.lost ? `, losing a tally of ${e.lost} mined` : ''}.`);
        if (e.id === me) showBanner('back to the village, back to zero', e.cause === 'water' ? 'you drowned' : 'you died');
        break;
      case 'splash': write(person(e.id), ' lost the ground underfoot and washed up in the village.'); break;
      case 'eaten': s.burst(x, y, ORE_COLOR.glitch, 12); break;
      case 'rule': if (e.action === 'explode') s.burst(x, y, '#ffb547', 18); else if (e.action === 'transmute_rock' || e.action === 'rewind_rocks') s.burst(x, y, ORE_COLOR.voidstone, 10); break;
      case 'tell': terminal.print(e.text as string, 'bad'); hint.textContent = e.text as string; hint.classList.remove('nudge'); void hint.offsetWidth; hint.classList.add('nudge'); break;
    }
  }

  const VERB: Record<string, string> = { tree: 'Cut tree', copper: 'Mine copper', iron: 'Mine iron', crystal: 'Mine crystal', voidstone: 'Mine voidstone' };
  s.onHover = (p, x, y) => {
    // Deep water looks like any other tile, so say what walking in would mean.
    const deep = p?.t === 'tile' && s.map.type[at(p.x, p.y)] === T.water && law?.active.water !== 'ice' && law?.active.gravity !== 0;
    const text = deep ? 'Deep water. Walk in and you drown.' : !p || p.t === 'tile' ? '' : p.t === 'node' ? VERB[p.kind] : p.t === 'creature' ? 'Catch glitch' : 'Open the Terminal';
    tip.hidden = !text; tip.textContent = text;
    tip.style.transform = `translate(${x + 14}px, ${y + 16}px)`;
    s.canvas.style.cursor = text ? 'pointer' : 'default';
  };
  s.onPick = (p: Pick) => {
    approaching = false;
    if (p.t === 'node') net.send({ t: 'use', id: p.id });
    else if (p.t === 'creature') net.send({ t: 'catch', id: p.id });
    else if (p.t === 'terminal') { if (near()) showTerminal(true); else walkToTerminal(); }
    else { s.mark(p.x, p.y); net.send({ t: 'walk', x: p.x, y: p.y }); }
  };

  s.onFrame = () => {
    needle.style.transform = `rotate(${s.heading.toFixed(2)}rad)`;
    const now = performance.now(), size = s.law<number>('size');
    for (const [id, b] of s.bodies) {
      let t = tags.get(id);
      if (!t) {
        const bubbleEl = h('span', { class: 'bubble', hidden: true });
        t = { el: h('div', { class: 'tag' }, bubbleEl, h('b', { style: `color:${color(id)}` }, nameOf(id))), bubble: bubbleEl, until: 0 };
        labels.append(t.el); tags.set(id, t);
      }
      if (now > t.until) t.bubble.hidden = true;
      place(t.el, s.screen(b.group.position, 1.45 * size));
    }
    for (const [id, t] of tags) if (!s.bodies.has(id)) { t.el.remove(); tags.delete(id); }
    for (let i = floats.length - 1; i >= 0; i--) {
      const f = floats[i], age = (now - f.t) / 1100;
      if (age >= 1) { f.el.remove(); floats.splice(i, 1); continue; }
      place(f.el, s.screen(s.tilePoint(f.x, f.y), 1 + age * 1.2));
      f.el.style.opacity = String(1 - age * age);
    }
  };
  const place = (el: HTMLElement, at: [number, number] | null) => {
    el.style.display = at ? '' : 'none';
    if (at) el.style.transform = `translate(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px) translate(-50%, -100%)`;
  };

  function positions(p: Position[], m: [number, number, number][], c: number) {
    s.setPlayers(p, color); s.setCreatures(m); s.clock = c;
    clock.textContent = c < DAY / 2 ? 'day' : 'night';
    const here = near();
    terminal.update(law!, bank, here);
    if (approaching && here) { approaching = false; if (!terminalOpen) showTerminal(true); }
    // Walking off closes the window. It can still be opened from afar, so what counts is getting further away.
    closest = Math.min(closest, away());
    if (terminalOpen && !approaching && away() > Math.max(3, closest) + 1) showTerminal(false);
  }

  let entered = false;
  const net = new Connection(room, who, {
    welcome(m) {
      me = m.you; code = m.code; bank = m.bank; law = m.law; roster = m.who;
      store.set(`world:${room}`, { name: nameOf(me), code });
      const list = store.get<{ id: string; name: string; at: number }[]>('worlds', []).filter((w) => w.id !== room);
      store.set('worlds', [{ id: room, name: roster[0].name, at: Date.now() }, ...list].slice(0, 12));
      s.reset(m.seed, me); s.applyLaws(law.active, law.chaos); s.setNodes(m.nodes, true);
      positions(m.p, m.m, m.c); drawBank(); drawLaws(); drawPeople();
      if (!entered) write(h('em', {}, 'You wake up on the island.'));
      entered = true;
    },
    update(m) {
      if (m.who) { roster = m.who; drawPeople(); }
      if (m.b) bank = m.b;
      if (m.l) { law = m.l; drawLaws(); }
      if (m.r) s.removeNodes(m.r);
      if (m.n) s.setNodes(m.n);
      positions(m.p, m.m, m.c);
      if (m.b) drawBank();
      m.e?.forEach(happen);
    },
    outdated() {
      // Reload once for the new version. If that didn't help, say so instead of looping.
      const last = store.get<number>('reloaded', 0);
      if (Date.now() - last < 30_000) { status.hidden = false; status.textContent = 'The game has been updated. Refresh this page in a minute.'; return; }
      store.set('reloaded', Date.now()); location.reload();
    },
    refused(error) { leave(); joinPage(room, error, who.name, /code/.test(error)); },
    status(text) { status.hidden = !text; status.textContent = text ?? ''; },
    ended(text) {
      status.hidden = false;
      status.replaceChildren(text, ' ', h('button', { class: 'link', onclick: () => location.reload() }, 'Play here instead'));
    },
  });

  const keys = (e: KeyboardEvent) => {
    if (menu.open || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') { if (document.activeElement === say) say.blur(); else showTerminal(false); return; }
    if ((e.target as HTMLElement).closest('input,button')) return;
    if (e.key === 't' || e.key === 'T') { e.preventDefault(); showTerminal(!terminalOpen); }
    else if (e.key === 'Enter') { e.preventDefault(); say.focus(); }
  };
  addEventListener('keydown', keys);
  function leave() {
    removeEventListener('keydown', keys); game.hidden = true; s.onFrame = () => {};
    document.body.classList.remove('terminal-open', 'unstable'); s.slide = 0;
  }
}

const universe = universeFrom(location.pathname), room = roomFrom(location.pathname);
if (universe && location.pathname.startsWith('/u/')) startUniverse(universe);
else if (!room) frontPage();
else {
  const saved = store.get<{ name: string; code: string } | null>(`world:${room}`, null);
  if (saved?.name) play(room, saved); else joinPage(room);
}

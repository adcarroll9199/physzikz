// The Ascent in the browser: its join page, and the game screen once joined.

import { Connection } from '../net.ts';
import { h } from '../dom.ts';
import { ASCENT_PROTOCOL } from '../../shared/ascent/universe.ts';
import type { ADelta, APos, AWelcome, BeingView, MindView, Vec } from '../../shared/ascent/universe.ts';
import type { GameEvent } from '../../shared/world.ts';
import { MATTER, emptyHoldings } from '../../shared/ascent/matter.ts';
import type { Holdings, Matter } from '../../shared/ascent/matter.ts';
import { STAGES } from '../../shared/ascent/mind.ts';
import { PrayerBox } from './prayer.ts';
import { newBody, stats } from '../../shared/ascent/body.ts';
import { SpaceScene } from './scene.ts';
import { Flight } from './controls.ts';
import { Vector3 } from 'three';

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

let scene: SpaceScene | null = null;

function play(room: string, who: { name: string; code?: string }) {
  const game = document.getElementById('game')!;
  const status = h('p', { class: 'status', role: 'status', hidden: true });
  const hint = h('p', { class: 'hint' }, 'Click to look around. W A S D to move, Space to rise, Shift to sink, mouse wheel for speed. Tab or P to pray, Enter to talk.');
  const lookHint = h('p', { class: 'look-hint', hidden: true }, 'Click to look around');
  const holding = h('p', {}), mindLine = h('p', {}), bodyLine = h('p', { class: 'dim' });
  const log = h('ul', { class: 'log', 'aria-live': 'polite' });
  const chatBox = h('input', { maxlength: 120, placeholder: 'Press Enter to talk', 'aria-label': 'Say something' });
  const prayButton = h('button', { class: 'primary pray-button', type: 'button' }, 'Pray');
  const inviteButton = h('button', { class: 'invite-button', type: 'button' }, 'Invite');
  const menu = h('dialog', { class: 'menu' });
  let myCode = '';
  const hud = h('div', { class: 'ascent-hud' }, status, hint, lookHint,
    h('div', { class: 'panel stats' }, holding, mindLine, bodyLine),
    h('form', { class: 'chat', onsubmit: (e: Event) => {
      e.preventDefault();
      const text = chatBox.value.trim();
      if (text) send({ t: 'say', text });
      chatBox.value = ''; chatBox.blur();
    } }, log, chatBox),
    inviteButton, prayButton, menu);
  ui().replaceChildren(hud);
  inviteButton.addEventListener('click', () => {
    const link = `${location.origin}/u/${room}`;
    const copy = h('button', { class: 'primary', type: 'button', onclick: async () => {
      try { await navigator.clipboard.writeText(link); copy.textContent = 'Copied'; }
      catch { getSelection()?.selectAllChildren(menu.querySelector('output')!); }
    } }, 'Copy link');
    menu.replaceChildren(
      h('h2', {}, 'Bring your friends'),
      h('p', {}, 'Everyone needs to open this exact link to be in the same universe. Up to four of you can be here at once.'),
      h('output', {}, link), copy,
      h('h2', {}, 'Your private code'),
      h('p', {}, `To come back as ${who.name} on another device, open the link there and enter your name with this code.`),
      h('output', { class: 'big' }, myCode),
      h('button', { class: 'link', type: 'button', onclick: () => menu.close() }, 'Close'));
    flight?.pause();
    menu.showModal();
  });
  menu.addEventListener('close', () => { if (flight) flight.enabled = true; });

  let me = 0, beings: BeingView[] = [], held: Holdings = emptyHoldings(), mind: MindView | null = null;
  let mine: Vec | null = null, server: Vec | null = null;
  let net: Connection<AWelcome, ADelta> | null = null;
  const send = (m: object) => net?.send(m as Record<string, unknown>);
  let flight: Flight | null = null;
  const prayer = new PrayerBox(hud, send);
  const myView = () => beings.find((b) => b.id === me);
  const speed = () => stats(myView()?.body ?? newBody()).speed;
  const nameOf = (id: number) => { const b = beings.find((q) => q.id === id); return b ? (b.looks.name || b.name) : 'Someone'; };
  const say = (text: string, cls = '') => {
    log.append(h('li', { class: cls }, text));
    while (log.children.length > 6) log.firstChild!.remove();
  };
  // Typing lets go of the mouse; finishing takes it straight back, so you can look around without clicking.
  const typing = (on: boolean) => {
    if (!flight) return;
    if (on) { flight.pause(); return; }
    // If the browser won't hand the mouse back (closing with Escape doesn't count), say a click will.
    lookHint.hidden = document.pointerLockElement === scene?.canvas;
    flight.resume();
  };
  prayer.onToggle = typing;
  prayButton.addEventListener('click', () => prayer.open());
  chatBox.addEventListener('focus', () => typing(true));
  chatBox.addEventListener('blur', () => typing(false));
  addEventListener('keydown', (e) => {
    if (prayer.isOpen || menu.open || document.activeElement === chatBox || e.metaKey || e.ctrlKey || e.altKey) return;
    // Tab would otherwise move the page's focus around and leave the mouse stuck.
    if (e.code === 'KeyP' || e.key === 'Tab') { e.preventDefault(); prayer.open(); }
    if (e.key === 'Enter') { e.preventDefault(); chatBox.focus(); }
  });

  const drawHud = () => {
    const me_ = myView();
    if (!me_) return;
    const s = stats(me_.body), total = MATTER.reduce((a, m) => a + held[m], 0);
    holding.textContent = `Holding ${total} of ${s.hold}` + (total ? `: ${MATTER.filter((m) => held[m]).map((m) => `${held[m]} ${m}`).join(', ')}` : '');
    if (mind) mindLine.textContent = `The Mind is ${STAGES[mind.stage - 1].toLowerCase()}`;
    const pace = flight?.throttle ?? 1;
    bodyLine.textContent = `${s.cells === 1 ? 'One cell' : `${s.cells} cells`} · speed ${(s.speed * pace).toFixed(2)} of ${s.speed.toFixed(2)} · reach ${s.pullReach}`;
    prayer.setHeld(held);
  };

  const onPositions = (p: APos[]) => {
    scene!.setPositions(p, me);
    const own = p.find((q) => q[0] === me);
    if (!own) return;
    server = [own[1], own[2], own[3]];
    // Far off means something happened we didn't predict: jump to where the server says.
    if (!mine || Math.hypot(mine[0] - server[0], mine[1] - server[1], mine[2] - server[2]) > 3) mine = [...server];
  };

  const onEvent = (e: GameEvent) => {
    if (e.e === 'held' && e.to === me) { held = e.held as Holdings; drawHud(); }
    else if (e.e === 'tell' && e.to === me) { prayer.isOpen ? prayer.tell(String(e.text)) : say(String(e.text), 'dim'); }
    else if (e.e === 'spoke' && e.to === me) { say(`The Mind: ${String(e.text)}`, 'mind'); scene!.pulse('#f3d9ff'); }
    else if (e.e === 'say') say(`${nameOf(e.id as number)}: ${String(e.text)}`);
    else if (e.e === 'joined') say(`${nameOf(e.id as number)} is here`, 'dim');
    else if (e.e === 'left') say(`${nameOf(e.id as number)} drifted away`, 'dim');
    else if (e.e === 'prayed') {
      // Your own offering starts just in front of your eyes, so you see it leave.
      const from = e.id === me ? scene!.camera.localToWorld(new Vector3(0, -0.4, -2)) : scene!.positionOf(e.id as number);
      if (from) scene!.stream(from);
    } else if (e.e === 'granted' && e.id === me) scene!.pulse('#fff2c4');
    else if (e.e === 'stage') scene!.pulse('#bcd6ff');
    else if (e.e === 'sign') scene!.flare(e.matter as Matter);
  };

  net = new Connection<AWelcome, ADelta>(room, who, {
    welcome(m) {
      store.set(`universe:${room}`, { name: who.name, code: m.code });
      myCode = m.code;
      me = m.you; beings = m.beings; held = m.held; mind = m.mind; mine = null;
      game.hidden = false;
      scene ??= new SpaceScene(game, m.seed);
      if (!flight) {
        flight = new Flight(scene.canvas, send);
        flight.onThrottle = drawHud;
        flight.onLook = (looking) => { lookHint.hidden = looking || !flight!.enabled; };
        lookHint.hidden = false;
      }
      scene.setClouds(m.clouds); scene.setBeings(beings, me);
      scene.senseRange = stats(myView()!.body).sense;
      onPositions(m.p);
      drawHud();
      scene.onFrame = (dt) => {
        if (!mine || !flight) return;
        flight.update(performance.now());
        mine = flight.predict(mine, speed(), dt);
        if (server) for (let i = 0; i < 3; i++) mine[i] += (server[i] - mine[i]) * 0.02;
        scene!.camera.position.set(...mine);
        scene!.camera.rotation.set(flight.pitch, flight.yaw, 0);
      };
    },
    update(d) {
      if (!scene) return;
      if (d.c) scene.setClouds(d.c);
      if (d.mind) mind = d.mind;
      if (d.b) {
        beings = d.b; scene.setBeings(beings, me);
        const v = myView();
        if (v) scene.senseRange = stats(v.body).sense;
      }
      onPositions(d.p);
      for (const e of d.e ?? []) onEvent(e);
      if (d.b || d.mind) drawHud();
    },
    outdated() { location.reload(); },
    refused(error) { game.hidden = true; joinPage(room, error, who.name, /code/.test(error)); },
    status(text) { status.hidden = !text; status.textContent = text ?? ''; },
    ended(text) { status.hidden = false; status.textContent = text; },
  }, { path: '/wsu/', protocol: ASCENT_PROTOCOL });
}
